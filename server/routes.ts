import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Request, Response } from 'express';
import multer from 'multer';
import {
  clearSessionCookie,
  createSession,
  deleteSession,
  deleteUserSessions,
  extractToken,
  requireAuth,
  requirePasswordChanged,
  requireRoles,
  sanitizeUser,
  setSessionCookie,
} from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';
import {
  db,
  hashPassword,
  logAudit,
  UPLOADS_DIR,
  verifyPassword,
} from './db.ts';
import type { DbUser, PermissionLevel } from './db.ts';

const VALID_PERMISSIONS: PermissionLevel[] = ['agent', 'supervisor', 'commander', 'staff'];
const VALID_APPLICATION_STATUSES = [
  'Nouvelle candidature',
  'En cours d’analyse',
  'Entretien à prévoir',
  'Acceptée',
  'Refusée',
];
const VALID_MAP_CATEGORIES = [
  'training',
  'intervention',
  'rally',
  'shooting_range',
  'tactical_zone',
  'training_center',
  'bank',
  'other',
];

function getAuthenticatedSessionUser(
  req: Request
): { id: number; permission_level: PermissionLevel; is_active: number } | null {
  const { token } = extractToken(req);
  if (!token) return null;
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const row = db
    .prepare(
      `SELECT u.id, u.permission_level, u.is_active, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as
    | { id: number; permission_level: PermissionLevel; is_active: number; expires_at: string }
    | undefined;
  if (!row || row.is_active !== 1 || new Date(row.expires_at).getTime() <= Date.now()) {
    return null;
  }
  return { id: row.id, permission_level: row.permission_level, is_active: row.is_active };
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function asNonEmptyString(val: unknown, maxLen = 5000): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function isSafeHttpUrl(url: string): boolean {
  if (!url) return true;
  if (url.startsWith('/uploads/') || url.startsWith('/assets/')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function parseEmbedUrl(raw: unknown): {
  valid: boolean;
  cleanUrl: string;
  previewUrl: string | null;
  provider: 'canva' | 'google_docs' | null;
} {
  const input = typeof raw === 'string' ? raw.trim() : '';
  if (!input) {
    return { valid: true, cleanUrl: '', previewUrl: null, provider: null };
  }
  if (input.length > 2000) {
    return { valid: false, cleanUrl: '', previewUrl: null, provider: null };
  }
  try {
    const parsed = new URL(input);
    if (parsed.protocol !== 'https:') {
      return { valid: false, cleanUrl: '', previewUrl: null, provider: null };
    }
    const host = parsed.hostname.toLowerCase();

    if (host === 'docs.google.com') {
      if (parsed.pathname.includes('/document/d/e/') && parsed.pathname.endsWith('/pub')) {
        return {
          valid: true,
          cleanUrl: input,
          previewUrl: `${parsed.origin}${parsed.pathname}?embedded=true`,
          provider: 'google_docs',
        };
      }
      if (parsed.pathname.includes('/presentation/d/')) {
        const cleanPath = parsed.pathname.replace(/\/(edit|view|copy|preview|embed).*$/, '/embed');
        const finalPath = cleanPath.endsWith('/embed')
          ? cleanPath
          : `${parsed.pathname.replace(/\/$/, '')}/embed`;
        return {
          valid: true,
          cleanUrl: input,
          previewUrl: `${parsed.origin}${finalPath}?start=false&loop=false&delayms=5000`,
          provider: 'google_docs',
        };
      }
      if (parsed.pathname.includes('/document/d/') || parsed.pathname.includes('/spreadsheets/d/')) {
        const cleanPath = parsed.pathname.replace(/\/(edit|view|copy|preview).*$/, '/preview');
        const finalPath = cleanPath.endsWith('/preview')
          ? cleanPath
          : `${parsed.pathname.replace(/\/$/, '')}/preview`;
        return {
          valid: true,
          cleanUrl: input,
          previewUrl: `${parsed.origin}${finalPath}`,
          provider: 'google_docs',
        };
      }
    }

    if (host === 'drive.google.com' && parsed.pathname.includes('/file/d/')) {
      const cleanPath = parsed.pathname.replace(/\/(view|edit|preview).*$/, '/preview');
      const finalPath = cleanPath.endsWith('/preview')
        ? cleanPath
        : `${parsed.pathname.replace(/\/$/, '')}/preview`;
      return {
        valid: true,
        cleanUrl: input,
        previewUrl: `${parsed.origin}${finalPath}`,
        provider: 'google_docs',
      };
    }

    if ((host === 'www.canva.com' || host === 'canva.com') && parsed.pathname.startsWith('/design/')) {
      const basePath = parsed.pathname.replace(/\/(edit|view|watch).*$/, '');
      const modeSegment = parsed.pathname.endsWith('/watch') ? '/watch' : '/view';
      return {
        valid: true,
        cleanUrl: input,
        previewUrl: `https://www.canva.com${basePath}${modeSegment}?embed`,
        provider: 'canva',
      };
    }

    return { valid: false, cleanUrl: '', previewUrl: null, provider: null };
  } catch {
    return { valid: false, cleanUrl: '', previewUrl: null, provider: null };
  }
}

function logInfoChange(params: {
  sectionId: number | null;
  actionType: string;
  targetType: 'Section' | 'Chapitre' | 'Article';
  targetLabel: string;
  details: string;
  authorId: number;
  authorName: string;
  authorRole: PermissionLevel;
}): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO info_history (
      section_id, action_type, target_type, target_label, details, author_id, author_name, author_role, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.sectionId,
    params.actionType,
    params.targetType,
    params.targetLabel,
    params.details,
    params.authorId,
    params.authorName,
    params.authorRole,
    now
  );

  logAudit({
    actionType: `${params.actionType} (${params.targetType})`,
    targetType: 'Paramètres',
    targetLabel: `Informations générales — ${params.targetLabel}`,
    details: params.details,
    authorId: params.authorId,
    authorName: params.authorName,
    authorRole: params.authorRole,
  });
}

const ALLOWED_IMAGE_MIMES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, UPLOADS_DIR);
    },
    filename: (_req, file, cb) => {
      const ext = ALLOWED_IMAGE_MIMES[file.mimetype] || '.jpg';
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: {
    fileSize: 8 * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_IMAGE_MIMES[file.mimetype]) {
      cb(null, true);
    } else {
      cb(new Error('Format d’image non pris en charge (JPEG, PNG, WEBP ou GIF uniquement).'));
    }
  },
});

export function registerApiRoutes(app: express.Express): void {
  const api = express.Router();

  // Serve uploaded files safely with path confinement
  app.get('/uploads/:filename', (req: Request, res: Response) => {
    const rawName = path.basename(req.params.filename || '');
    if (!rawName || !/^[a-f0-9-]+\.(jpg|jpeg|png|webp|gif)$/i.test(rawName)) {
      res.status(404).end();
      return;
    }
    const resolved = path.resolve(UPLOADS_DIR, rawName);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(403).end();
      return;
    }
    if (!fs.existsSync(resolved)) {
      res.status(404).end();
      return;
    }
    res.sendFile(resolved);
  });

  // ---------------------------------------------------------------------------
  // 1. AUTHENTICATION & FIRST-RUN BOOTSTRAP
  // ---------------------------------------------------------------------------

  api.get('/auth/status', (req: Request, res: Response) => {
    const userCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    const initialized = userCount > 0;

    const { token } = extractToken(req);
    if (!token || !initialized) {
      res.json({ initialized, user: null });
      return;
    }

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const row = db
      .prepare(
        `SELECT u.*, s.expires_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`
      )
      .get(tokenHash) as (DbUser & { expires_at: string }) | undefined;

    if (!row || new Date(row.expires_at).getTime() <= Date.now() || row.is_active !== 1) {
      res.json({ initialized, user: null });
      return;
    }

    res.json({ initialized, user: sanitizeUser(row) });
  });

  api.post('/auth/bootstrap', (req: Request, res: Response) => {
    const fullName = asNonEmptyString(req.body?.fullName, 120);
    const badgeNumber = asNonEmptyString(req.body?.badgeNumber, 40);
    const saspRank = asNonEmptyString(req.body?.saspRank, 80);
    const metroRole = asNonEmptyString(req.body?.metroRole, 80) || 'Direction État-major';
    const username = asNonEmptyString(req.body?.username, 60).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!fullName || !badgeNumber || !saspRank || !username || password.length < 8) {
      res.status(400).json({
        error: 'Veuillez renseigner tous les champs requis (mot de passe de 8 caractères minimum).',
      });
      return;
    }
    if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
      res.status(400).json({
        error: 'Le nom de code doit contenir entre 3 et 40 caractères (lettres, chiffres, points, tirets).',
      });
      return;
    }

    const tx = db.transaction(() => {
      const existingCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
      if (existingCount > 0) {
        return null;
      }
      const now = new Date().toISOString();
      const passwordHash = hashPassword(password);
      const info = db
        .prepare(
          `INSERT INTO users (
            username, password_hash, full_name, badge_number, sasp_rank, metro_role,
            permission_level, avatar_url, must_change_password, is_active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'staff', '', 0, 1, ?, ?)`
        )
        .run(username, passwordHash, fullName, badgeNumber, saspRank, metroRole, now, now);

      const userId = Number(info.lastInsertRowid);
      const created = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as DbUser;

      logAudit({
        actionType: 'Initialisation système',
        targetType: 'Compte',
        targetLabel: `${fullName} (${badgeNumber})`,
        details: 'Création du premier compte État-major SASP lors de l’initialisation du portail.',
        authorId: userId,
        authorName: fullName,
        authorRole: 'État-major SASP',
      });

      return created;
    });

    const createdUser = tx();
    if (!createdUser) {
      res.status(403).json({ error: 'Le portail est déjà initialisé. Utilisez la connexion standard.' });
      return;
    }

    const { token } = createSession(createdUser.id);
    setSessionCookie(res, token);
    res.status(201).json({ token, user: sanitizeUser(createdUser) });
  });

  api.post('/auth/login', (req: Request, res: Response) => {
    const username = asNonEmptyString(req.body?.username, 60).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!username || !password) {
      res.status(400).json({ error: 'Nom de code et mot de passe requis.' });
      return;
    }

    const userRow = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as DbUser | undefined;
    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      res.status(401).json({ error: 'Identifiants invalides.' });
      return;
    }

    if (userRow.is_active !== 1) {
      res.status(403).json({ error: 'Ce compte est désactivé. Contactez l’état-major SASP.' });
      return;
    }

    const { token } = createSession(userRow.id);
    setSessionCookie(res, token);
    res.json({ token, user: sanitizeUser(userRow) });
  });

  api.post('/auth/logout', (req: Request, res: Response) => {
    const { token } = extractToken(req);
    if (token) {
      deleteSession(token);
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  api.post('/auth/change-password', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!currentPassword || newPassword.length < 8) {
      res.status(400).json({
        error: 'Le mot de passe actuel et un nouveau mot de passe d’au moins 8 caractères sont requis.',
      });
      return;
    }
    if (currentPassword === newPassword) {
      res.status(400).json({ error: 'Le nouveau mot de passe doit être différent du mot de passe temporaire.' });
      return;
    }

    const dbUser = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as DbUser | undefined;
    if (!dbUser || !verifyPassword(currentPassword, dbUser.password_hash)) {
      res.status(401).json({ error: 'Le mot de passe actuel est incorrect.' });
      return;
    }

    const now = new Date().toISOString();
    const newHash = hashPassword(newPassword);
    db.prepare(
      'UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?'
    ).run(newHash, now, user.id);

    logAudit({
      actionType: 'Sécurité',
      targetType: 'Compte',
      targetLabel: `${user.fullName} (${user.badgeNumber})`,
      details: 'Changement du mot de passe effectué par l’utilisateur.',
      authorId: user.id,
      authorName: user.fullName,
      authorRole: user.permissionLevel,
    });

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as DbUser;
    res.json({ user: sanitizeUser(updated) });
  });

  // ---------------------------------------------------------------------------
  // 2. IMAGE UPLOADS
  // ---------------------------------------------------------------------------

  api.post(
    '/upload',
    requireAuth,
    requirePasswordChanged,
    (req: AuthenticatedRequest, res: Response) => {
      upload.single('image')(req, res, (err: unknown) => {
        if (err) {
          const message = err instanceof Error ? err.message : 'Erreur lors du téléversement.';
          res.status(400).json({ error: message });
          return;
        }
        if (!req.file) {
          res.status(400).json({ error: 'Aucun fichier image fourni.' });
          return;
        }
        res.status(201).json({ url: `/uploads/${req.file.filename}` });
      });
    }
  );

  // ---------------------------------------------------------------------------
  // 3. DASHBOARD
  // ---------------------------------------------------------------------------

  api.get('/dashboard', requireAuth, requirePasswordChanged, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const totalAgents = (db.prepare('SELECT COUNT(*) as c FROM users WHERE is_active = 1').get() as { c: number }).c;

    const onDutyAgents = db
      .prepare(
        `SELECT u.id, u.full_name, u.badge_number, u.sasp_rank, u.metro_role, u.avatar_url, d.start_time
         FROM duty_logs d
         JOIN users u ON u.id = d.user_id
         WHERE d.end_time IS NULL AND u.is_active = 1
         ORDER BY d.start_time ASC`
      )
      .all() as Array<{
      id: number;
      full_name: string;
      badge_number: string;
      sasp_rank: string;
      metro_role: string;
      avatar_url: string;
      start_time: string;
    }>;

    const trainingsCount = (db.prepare('SELECT COUNT(*) as c FROM trainings').get() as { c: number }).c;
    const locationsCount = (db.prepare('SELECT COUNT(*) as c FROM map_locations').get() as { c: number }).c;

    const canManageRecruitment = ['supervisor', 'commander', 'staff'].includes(user.permissionLevel);
    const pendingApplicationsCount = canManageRecruitment
      ? (
          db
            .prepare(
              `SELECT COUNT(*) as c FROM applications
               WHERE is_archived = 0 AND status IN ('Nouvelle candidature', 'En cours d’analyse', 'Entretien à prévoir')`
            )
            .get() as { c: number }
        ).c
      : null;

    const pinnedAnnouncements = db
      .prepare('SELECT * FROM announcements WHERE is_pinned = 1 ORDER BY created_at DESC LIMIT 5')
      .all();

    const recentAnnouncements = db
      .prepare('SELECT * FROM announcements ORDER BY created_at DESC LIMIT 4')
      .all();

    const myActiveShift = db
      .prepare('SELECT * FROM duty_logs WHERE user_id = ? AND end_time IS NULL LIMIT 1')
      .get(user.id);

    const myTotalRow = db
      .prepare('SELECT COALESCE(SUM(duration_seconds), 0) as total FROM duty_logs WHERE user_id = ? AND end_time IS NOT NULL')
      .get(user.id) as { total: number };

    let recentChanges: unknown[] = [];
    if (['commander', 'staff'].includes(user.permissionLevel)) {
      recentChanges = db
        .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 8')
        .all();
    } else if (user.permissionLevel === 'supervisor') {
      recentChanges = db
        .prepare(
          `SELECT * FROM audit_logs
           WHERE target_type IN ('Formation', 'Lieu', 'Tenue', 'Véhicule', 'Équipement', 'Candidature', 'Annonce', 'Vacation')
           ORDER BY created_at DESC LIMIT 6`
        )
        .all();
    } else {
      recentChanges = db
        .prepare(
          `SELECT id, action_type, target_type, target_label, details, author_name, created_at
           FROM audit_logs
           WHERE target_type IN ('Formation', 'Lieu', 'Tenue', 'Véhicule', 'Équipement', 'Annonce')
           ORDER BY created_at DESC LIMIT 6`
        )
        .all();
    }

    res.json({
      stats: {
        totalAgents,
        onDutyCount: onDutyAgents.length,
        trainingsCount,
        locationsCount,
        pendingApplicationsCount,
        myTotalSeconds: myTotalRow.total,
      },
      onDutyAgents,
      pinnedAnnouncements,
      recentAnnouncements,
      recentChanges,
      myActiveShift: myActiveShift || null,
    });
  });

  // ---------------------------------------------------------------------------
  // 4. STAFF ACCOUNT & PERMISSION MANAGEMENT (État-major SASP only)
  // ---------------------------------------------------------------------------

  api.get('/users', requireAuth, requireRoles(['staff']), (_req: AuthenticatedRequest, res: Response) => {
    const rows = db.prepare('SELECT * FROM users ORDER BY created_at DESC').all() as DbUser[];
    const totals = db
      .prepare(
        `SELECT user_id, COALESCE(SUM(duration_seconds), 0) as total_seconds
         FROM duty_logs WHERE end_time IS NOT NULL GROUP BY user_id`
      )
      .all() as Array<{ user_id: number; total_seconds: number }>;
    const totalsMap = new Map(totals.map((t) => [t.user_id, t.total_seconds]));

    res.json(
      rows.map((u) => ({
        ...sanitizeUser(u),
        totalSeconds: totalsMap.get(u.id) || 0,
      }))
    );
  });

  api.post(
    '/users/generate-credentials',
    requireAuth,
    requireRoles(['staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const fullName = asNonEmptyString(req.body?.fullName, 120);
      const badgeNumber = asNonEmptyString(req.body?.badgeNumber, 40);

      const cleanParts = fullName
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean);

      let base = 'agent.metro';
      if (cleanParts.length >= 2) {
        base = `${cleanParts[0]![0]}.${cleanParts[cleanParts.length - 1]}`;
      } else if (cleanParts.length === 1) {
        base = cleanParts[0]!;
      }

      const cleanBadge = badgeNumber.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      let candidate = cleanBadge ? `${base}.${cleanBadge}` : base;
      candidate = candidate.slice(0, 32);

      let suffix = 1;
      while (db.prepare('SELECT 1 FROM users WHERE username = ?').get(candidate)) {
        candidate = `${base.slice(0, 24)}.${suffix}`;
        suffix += 1;
      }

      const digits = crypto.randomInt(1000, 9999);
      const words = ['Metro', 'Sasp', 'Unit', 'Tac', 'Bravo', 'Alpha'];
      const word = words[crypto.randomInt(0, words.length)]!;
      const symbols = ['!', '#', '@'];
      const sym = symbols[crypto.randomInt(0, symbols.length)]!;
      const tempPassword = `${word}-${digits}${sym}`;

      res.json({ username: candidate, password: tempPassword });
    }
  );

  api.post('/users', requireAuth, requireRoles(['staff']), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const fullName = asNonEmptyString(req.body?.fullName, 120);
    const badgeNumber = asNonEmptyString(req.body?.badgeNumber, 40);
    const saspRank = asNonEmptyString(req.body?.saspRank, 80);
    const metroRole = asNonEmptyString(req.body?.metroRole, 80);
    const username = asNonEmptyString(req.body?.username, 60).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const permissionLevel = req.body?.permissionLevel as PermissionLevel;

    if (!fullName || !badgeNumber || !saspRank || !username || password.length < 6) {
      res.status(400).json({
        error: 'Nom complet, matricule, grade SASP, nom de code et mot de passe (6 car. min.) requis.',
      });
      return;
    }
    if (!VALID_PERMISSIONS.includes(permissionLevel)) {
      res.status(400).json({ error: 'Niveau de permission invalide.' });
      return;
    }
    if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
      res.status(400).json({ error: 'Nom de code invalide (3–40 caractères alphanumériques, . _ -).' });
      return;
    }

    const exists = db.prepare('SELECT 1 FROM users WHERE username = ?').get(username);
    if (exists) {
      res.status(409).json({ error: 'Ce nom de code est déjà attribué.' });
      return;
    }

    const now = new Date().toISOString();
    const passwordHash = hashPassword(password);
    const info = db
      .prepare(
        `INSERT INTO users (
          username, password_hash, full_name, badge_number, sasp_rank, metro_role,
          permission_level, avatar_url, must_change_password, is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, '', 1, 1, ?, ?)`
      )
      .run(username, passwordHash, fullName, badgeNumber, saspRank, metroRole, permissionLevel, now, now);

    const created = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid)) as DbUser;

    logAudit({
      actionType: 'Création de compte',
      targetType: 'Compte',
      targetLabel: `${fullName} (${badgeNumber})`,
      details: `Compte créé (@${username}) — Grade SASP: ${saspRank}, Permission: ${permissionLevel}.`,
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });

    res.status(201).json({ user: sanitizeUser(created) });
  });

  api.patch('/users/:id', requireAuth, requireRoles(['staff']), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const targetId = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUser | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Utilisateur introuvable.' });
      return;
    }

    const fullName = asNonEmptyString(req.body?.fullName ?? existing.full_name, 120);
    const badgeNumber = asNonEmptyString(req.body?.badgeNumber ?? existing.badge_number, 40);
    const saspRank = asNonEmptyString(req.body?.saspRank ?? existing.sasp_rank, 80);
    const metroRole =
      typeof req.body?.metroRole === 'string' ? req.body.metroRole.trim().slice(0, 80) : existing.metro_role;
    const permissionLevel = (req.body?.permissionLevel ?? existing.permission_level) as PermissionLevel;
    const isActive = typeof req.body?.isActive === 'boolean' ? (req.body.isActive ? 1 : 0) : existing.is_active;
    const avatarUrl =
      typeof req.body?.avatarUrl === 'string' && isSafeHttpUrl(req.body.avatarUrl)
        ? req.body.avatarUrl.trim()
        : existing.avatar_url;

    if (!fullName || !badgeNumber || !saspRank || !VALID_PERMISSIONS.includes(permissionLevel)) {
      res.status(400).json({ error: 'Paramètres utilisateur invalides.' });
      return;
    }

    // Protect last active staff account
    if (existing.permission_level === 'staff' && (permissionLevel !== 'staff' || isActive === 0)) {
      const otherStaffCount = (
        db
          .prepare(`SELECT COUNT(*) as c FROM users WHERE permission_level = 'staff' AND is_active = 1 AND id != ?`)
          .get(targetId) as { c: number }
      ).c;
      if (otherStaffCount === 0) {
        res.status(400).json({
          error: 'Impossible de rétrograder ou désactiver le dernier compte État-major SASP actif.',
        });
        return;
      }
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE users
       SET full_name = ?, badge_number = ?, sasp_rank = ?, metro_role = ?,
           permission_level = ?, is_active = ?, avatar_url = ?, updated_at = ?
       WHERE id = ?`
    ).run(fullName, badgeNumber, saspRank, metroRole, permissionLevel, isActive, avatarUrl, now, targetId);

    if (isActive === 0) {
      deleteUserSessions(targetId);
    }

    const changes: string[] = [];
    if (existing.sasp_rank !== saspRank) changes.push(`Grade SASP: ${existing.sasp_rank} -> ${saspRank}`);
    if (existing.permission_level !== permissionLevel)
      changes.push(`Permission: ${existing.permission_level} -> ${permissionLevel}`);
    if (existing.is_active !== isActive) changes.push(isActive === 1 ? 'Compte réactivé' : 'Compte désactivé');
    if (existing.metro_role !== metroRole) changes.push(`Fonction METRO: ${metroRole || 'Aucune'}`);

    logAudit({
      actionType: existing.permission_level !== permissionLevel ? 'Modification de permissions' : 'Modification de compte',
      targetType: 'Compte',
      targetLabel: `${fullName} (${badgeNumber})`,
      details: changes.length > 0 ? changes.join(' · ') : 'Mise à jour des informations du profil.',
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUser;
    res.json({ user: sanitizeUser(updated) });
  });

  api.post(
    '/users/:id/reset-password',
    requireAuth,
    requireRoles(['staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const targetId = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUser | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Utilisateur introuvable.' });
        return;
      }

      const customPwd = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
      const tempPassword =
        customPwd.length >= 6
          ? customPwd
          : `Reset-${crypto.randomInt(1000, 9999)}!`;

      const now = new Date().toISOString();
      db.prepare(
        'UPDATE users SET password_hash = ?, must_change_password = 1, updated_at = ? WHERE id = ?'
      ).run(hashPassword(tempPassword), now, targetId);

      deleteUserSessions(targetId);

      logAudit({
        actionType: 'Réinitialisation mot de passe',
        targetType: 'Compte',
        targetLabel: `${existing.full_name} (${existing.badge_number})`,
        details: 'Mot de passe réinitialisé par l’état-major (changement obligatoire à la prochaine connexion).',
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.json({ temporaryPassword: tempPassword });
    }
  );

  api.delete('/users/:id', requireAuth, requireRoles(['staff']), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const targetId = Number(req.params.id);
    if (targetId === actor.id) {
      res.status(400).json({ error: 'Vous ne pouvez pas supprimer votre propre compte connecté.' });
      return;
    }

    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUser | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Utilisateur introuvable.' });
      return;
    }

    if (existing.permission_level === 'staff' && existing.is_active === 1) {
      const otherStaff = (
        db
          .prepare(`SELECT COUNT(*) as c FROM users WHERE permission_level = 'staff' AND is_active = 1 AND id != ?`)
          .get(targetId) as { c: number }
      ).c;
      if (otherStaff === 0) {
        res.status(400).json({ error: 'Impossible de supprimer le dernier compte État-major SASP actif.' });
        return;
      }
    }

    db.prepare('DELETE FROM users WHERE id = ?').run(targetId);

    logAudit({
      actionType: 'Suppression de compte',
      targetType: 'Compte',
      targetLabel: `${existing.full_name} (${existing.badge_number})`,
      details: `Compte @${existing.username} supprimé définitivement.`,
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });

    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 5. AGENTS DIRECTORY & DUTY HOURS
  // ---------------------------------------------------------------------------

  api.get('/agents', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    const users = db.prepare('SELECT * FROM users WHERE is_active = 1 ORDER BY full_name ASC').all() as DbUser[];
    const totals = db
      .prepare(
        `SELECT user_id, COALESCE(SUM(duration_seconds), 0) as total_seconds
         FROM duty_logs WHERE end_time IS NOT NULL GROUP BY user_id`
      )
      .all() as Array<{ user_id: number; total_seconds: number }>;
    const totalsMap = new Map(totals.map((t) => [t.user_id, t.total_seconds]));

    const activeShifts = db
      .prepare('SELECT user_id, start_time FROM duty_logs WHERE end_time IS NULL')
      .all() as Array<{ user_id: number; start_time: string }>;
    const activeMap = new Map(activeShifts.map((s) => [s.user_id, s.start_time]));

    res.json(
      users.map((u) => ({
        ...sanitizeUser(u),
        totalSeconds: totalsMap.get(u.id) || 0,
        isOnDuty: activeMap.has(u.id),
        activeShiftStart: activeMap.get(u.id) || null,
      }))
    );
  });

  api.patch(
    '/agents/:id',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const targetId = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUser | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Agent introuvable.' });
        return;
      }

      const fullName = asNonEmptyString(req.body?.fullName ?? existing.full_name, 120);
      const badgeNumber = asNonEmptyString(req.body?.badgeNumber ?? existing.badge_number, 40);
      const saspRank = asNonEmptyString(req.body?.saspRank ?? existing.sasp_rank, 80);
      const metroRole =
        typeof req.body?.metroRole === 'string' ? req.body.metroRole.trim().slice(0, 80) : existing.metro_role;
      const avatarUrl =
        typeof req.body?.avatarUrl === 'string' && isSafeHttpUrl(req.body.avatarUrl)
          ? req.body.avatarUrl.trim()
          : existing.avatar_url;

      if (!fullName || !badgeNumber || !saspRank) {
        res.status(400).json({ error: 'Nom, matricule et grade SASP requis.' });
        return;
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE users SET full_name = ?, badge_number = ?, sasp_rank = ?, metro_role = ?, avatar_url = ?, updated_at = ?
         WHERE id = ?`
      ).run(fullName, badgeNumber, saspRank, metroRole, avatarUrl, now, targetId);

      logAudit({
        actionType: 'Mise à jour agent',
        targetType: 'Agent',
        targetLabel: `${fullName} (${badgeNumber})`,
        details: `Informations administratives mises à jour (Grade: ${saspRank}, Fonction: ${metroRole || 'Aucune'}).`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUser;
      res.json({ agent: sanitizeUser(updated) });
    }
  );

  api.post('/duty/clock-in', requireAuth, requirePasswordChanged, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const notes = asNonEmptyString(req.body?.notes, 300);

    const tx = db.transaction(() => {
      const open = db
        .prepare('SELECT id FROM duty_logs WHERE user_id = ? AND end_time IS NULL LIMIT 1')
        .get(user.id);
      if (open) return null;

      const now = new Date().toISOString();
      const info = db
        .prepare(
          'INSERT INTO duty_logs (user_id, start_time, end_time, duration_seconds, notes, created_at) VALUES (?, ?, NULL, 0, ?, ?)'
        )
        .run(user.id, now, notes, now);

      return db.prepare('SELECT * FROM duty_logs WHERE id = ?').get(Number(info.lastInsertRowid));
    });

    const shift = tx();
    if (!shift) {
      res.status(409).json({ error: 'Une prise de service est déjà en cours pour votre profil.' });
      return;
    }
    res.status(201).json({ shift });
  });

  api.post('/duty/clock-out', requireAuth, requirePasswordChanged, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 300) : null;

    const open = db
      .prepare('SELECT * FROM duty_logs WHERE user_id = ? AND end_time IS NULL LIMIT 1')
      .get(user.id) as { id: number; start_time: string; notes: string } | undefined;

    if (!open) {
      res.status(400).json({ error: 'Aucune prise de service active à clôturer.' });
      return;
    }

    const endMs = Date.now();
    const startMs = new Date(open.start_time).getTime();
    const durationSeconds = Math.max(0, Math.floor((endMs - startMs) / 1000));
    const endTime = new Date(endMs).toISOString();

    db.prepare(
      'UPDATE duty_logs SET end_time = ?, duration_seconds = ?, notes = ? WHERE id = ?'
    ).run(endTime, durationSeconds, notes !== null ? notes : open.notes, open.id);

    const updated = db.prepare('SELECT * FROM duty_logs WHERE id = ?').get(open.id);
    res.json({ shift: updated });
  });

  api.get('/duty/logs', requireAuth, requirePasswordChanged, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const canViewAll = ['supervisor', 'commander', 'staff'].includes(user.permissionLevel);
    const period = typeof req.query.period === 'string' ? req.query.period : 'all';
    const requestedUserId = req.query.userId ? Number(req.query.userId) : null;
    const fromDate = typeof req.query.from === 'string' ? req.query.from : '';
    const toDate = typeof req.query.to === 'string' ? req.query.to : '';

    const conditions: string[] = [];
    const params: (string | number)[] = [];

    if (!canViewAll) {
      conditions.push('d.user_id = ?');
      params.push(user.id);
    } else if (requestedUserId && Number.isFinite(requestedUserId)) {
      conditions.push('d.user_id = ?');
      params.push(requestedUserId);
    }

    const now = new Date();
    if (period === 'week') {
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
      conditions.push('d.start_time >= ?');
      params.push(weekAgo);
    } else if (period === 'month') {
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
      conditions.push('d.start_time >= ?');
      params.push(monthStart);
    } else if (period === 'custom') {
      if (fromDate) {
        conditions.push('d.start_time >= ?');
        params.push(new Date(fromDate).toISOString());
      }
      if (toDate) {
        const endOfDay = new Date(toDate);
        endOfDay.setHours(23, 59, 59, 999);
        conditions.push('d.start_time <= ?');
        params.push(endOfDay.toISOString());
      }
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const logs = db
      .prepare(
        `SELECT d.*, u.full_name, u.badge_number, u.sasp_rank
         FROM duty_logs d
         JOIN users u ON u.id = d.user_id
         ${whereClause}
         ORDER BY d.start_time DESC
         LIMIT 250`
      )
      .all(...params);

    const correctionsWhere = !canViewAll ? 'WHERE c.target_user_id = ?' : '';
    const corrections = db
      .prepare(
        `SELECT c.*, u.full_name as target_name, u.badge_number as target_badge
         FROM duty_corrections c
         JOIN users u ON u.id = c.target_user_id
         ${correctionsWhere}
         ORDER BY c.created_at DESC
         LIMIT 100`
      )
      .all(...(!canViewAll ? [user.id] : []));

    res.json({ logs, corrections });
  });

  api.get('/duty/leaderboard', requireAuth, requirePasswordChanged, (req: AuthenticatedRequest, res: Response) => {
    const period = typeof req.query.period === 'string' ? req.query.period : 'all';
    const now = new Date();
    let dateFilter = '';
    const params: string[] = [];

    if (period === 'week') {
      dateFilter = 'AND d.start_time >= ?';
      params.push(new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString());
    } else if (period === 'month') {
      dateFilter = 'AND d.start_time >= ?';
      params.push(new Date(now.getFullYear(), now.getMonth(), 1).toISOString());
    }

    const rows = db
      .prepare(
        `SELECT u.id, u.full_name, u.badge_number, u.sasp_rank, u.metro_role, u.avatar_url,
                COALESCE(SUM(CASE WHEN d.end_time IS NOT NULL ${dateFilter} THEN d.duration_seconds ELSE 0 END), 0) as total_seconds,
                COUNT(CASE WHEN d.end_time IS NOT NULL ${dateFilter} THEN 1 END) as shift_count
         FROM users u
         LEFT JOIN duty_logs d ON d.user_id = u.id
         WHERE u.is_active = 1
         GROUP BY u.id
         ORDER BY total_seconds DESC, u.full_name ASC`
      )
      .all(...params, ...params);

    res.json(rows);
  });

  api.post(
    '/duty/logs/:id/correct',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const logId = Number(req.params.id);
      const newStartRaw = asNonEmptyString(req.body?.newStartTime, 60);
      const newEndRaw = asNonEmptyString(req.body?.newEndTime, 60);
      const reason = asNonEmptyString(req.body?.reason, 500);

      if (!newStartRaw || !newEndRaw || !reason) {
        res.status(400).json({ error: 'Heures de début, de fin et motif de correction obligatoires.' });
        return;
      }

      const startMs = new Date(newStartRaw).getTime();
      const endMs = new Date(newEndRaw).getTime();
      if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
        res.status(400).json({ error: 'Plage horaire invalide (la fin doit être postérieure au début).' });
        return;
      }

      const existing = db
        .prepare(
          `SELECT d.*, u.full_name, u.badge_number
           FROM duty_logs d JOIN users u ON u.id = d.user_id
           WHERE d.id = ?`
        )
        .get(logId) as
        | {
            id: number;
            user_id: number;
            start_time: string;
            end_time: string | null;
            duration_seconds: number;
            full_name: string;
            badge_number: string;
          }
        | undefined;

      if (!existing) {
        res.status(404).json({ error: 'Relevé de vacation introuvable.' });
        return;
      }

      const newStartIso = new Date(startMs).toISOString();
      const newEndIso = new Date(endMs).toISOString();
      const newDuration = Math.floor((endMs - startMs) / 1000);
      const now = new Date().toISOString();

      db.transaction(() => {
        db.prepare(
          `INSERT INTO duty_corrections (
            duty_log_id, target_user_id, corrected_by_id, corrected_by_name,
            old_start_time, old_end_time, old_duration_seconds,
            new_start_time, new_end_time, new_duration_seconds, reason, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          logId,
          existing.user_id,
          actor.id,
          actor.fullName,
          existing.start_time,
          existing.end_time,
          existing.duration_seconds,
          newStartIso,
          newEndIso,
          newDuration,
          reason,
          now
        );

        db.prepare('UPDATE duty_logs SET start_time = ?, end_time = ?, duration_seconds = ? WHERE id = ?').run(
          newStartIso,
          newEndIso,
          newDuration,
          logId
        );

        logAudit({
          actionType: 'Correction heures de service',
          targetType: 'Vacation',
          targetLabel: `${existing.full_name} (${existing.badge_number})`,
          details: `Vacation #${logId} ajustée (${Math.round(existing.duration_seconds / 60)} min -> ${Math.round(newDuration / 60)} min). Motif : ${reason}`,
          authorId: actor.id,
          authorName: actor.fullName,
          authorRole: actor.permissionLevel,
        });
      })();

      res.json({ ok: true });
    }
  );

  // ---------------------------------------------------------------------------
  // 6. TRAININGS
  // ---------------------------------------------------------------------------

  api.get('/trainings', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    const rows = db.prepare('SELECT * FROM trainings ORDER BY updated_at DESC').all() as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        ...r,
        steps: safeJsonParse<string[]>(String(r.steps || '[]'), []),
        resources: safeJsonParse<Array<{ title: string; url: string; type: string }>>(String(r.resources || '[]'), []),
        images: safeJsonParse<string[]>(String(r.images || '[]'), []),
      }))
    );
  });

  api.post(
    '/trainings',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const title = asNonEmptyString(req.body?.title, 180);
      const category = asNonEmptyString(req.body?.category, 80);
      const shortDescription = asNonEmptyString(req.body?.shortDescription, 500);
      const objectives = asNonEmptyString(req.body?.objectives, 3000);
      const prerequisites = asNonEmptyString(req.body?.prerequisites, 2000);
      const detailedFlow = asNonEmptyString(req.body?.detailedFlow, 5000);
      const steps = Array.isArray(req.body?.steps)
        ? req.body.steps.map((s: unknown) => asNonEmptyString(s, 300)).filter(Boolean)
        : [];
      const instructions = asNonEmptyString(req.body?.instructions, 3000);
      const evaluationCriteria = asNonEmptyString(req.body?.evaluationCriteria, 3000);
      const locationsText = asNonEmptyString(req.body?.locationsText, 500);
      const googleDocsUrl = asNonEmptyString(req.body?.googleDocsUrl, 500);
      const resources = Array.isArray(req.body?.resources) ? req.body.resources : [];
      const images = Array.isArray(req.body?.images)
        ? req.body.images.filter((u: unknown) => typeof u === 'string' && isSafeHttpUrl(u))
        : [];

      if (!title || !category || !shortDescription) {
        res.status(400).json({ error: 'Nom, catégorie et courte description obligatoires.' });
        return;
      }
      if (!isSafeHttpUrl(googleDocsUrl)) {
        res.status(400).json({ error: 'Lien Google Docs invalide.' });
        return;
      }

      const now = new Date().toISOString();
      const info = db
        .prepare(
          `INSERT INTO trainings (
            title, category, short_description, objectives, prerequisites,
            detailed_flow, steps, instructions, evaluation_criteria,
            locations_text, google_docs_url, resources, images, created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          title,
          category,
          shortDescription,
          objectives,
          prerequisites,
          detailedFlow,
          JSON.stringify(steps),
          instructions,
          evaluationCriteria,
          locationsText,
          googleDocsUrl,
          JSON.stringify(resources),
          JSON.stringify(images),
          actor.fullName,
          now,
          now
        );

      logAudit({
        actionType: 'Ajout de formation',
        targetType: 'Formation',
        targetLabel: title,
        details: `Nouvelle formation ajoutée dans la catégorie « ${category} ».`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.status(201).json({ id: Number(info.lastInsertRowid) });
    }
  );

  api.put(
    '/trainings/:id',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM trainings WHERE id = ?').get(id) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Formation introuvable.' });
        return;
      }

      const title = asNonEmptyString(req.body?.title ?? existing.title, 180);
      const category = asNonEmptyString(req.body?.category ?? existing.category, 80);
      const shortDescription = asNonEmptyString(req.body?.shortDescription ?? existing.short_description, 500);
      const objectives = asNonEmptyString(req.body?.objectives ?? existing.objectives, 3000);
      const prerequisites = asNonEmptyString(req.body?.prerequisites ?? existing.prerequisites, 2000);
      const detailedFlow = asNonEmptyString(req.body?.detailedFlow ?? existing.detailed_flow, 5000);
      const steps = Array.isArray(req.body?.steps)
        ? req.body.steps.map((s: unknown) => asNonEmptyString(s, 300)).filter(Boolean)
        : safeJsonParse<string[]>(String(existing.steps), []);
      const instructions = asNonEmptyString(req.body?.instructions ?? existing.instructions, 3000);
      const evaluationCriteria = asNonEmptyString(req.body?.evaluationCriteria ?? existing.evaluation_criteria, 3000);
      const locationsText = asNonEmptyString(req.body?.locationsText ?? existing.locations_text, 500);
      const googleDocsUrl =
        typeof req.body?.googleDocsUrl === 'string'
          ? req.body.googleDocsUrl.trim()
          : String(existing.google_docs_url || '');
      const resources = Array.isArray(req.body?.resources)
        ? req.body.resources
        : safeJsonParse(String(existing.resources), []);
      const images = Array.isArray(req.body?.images)
        ? req.body.images.filter((u: unknown) => typeof u === 'string' && isSafeHttpUrl(u))
        : safeJsonParse<string[]>(String(existing.images), []);

      if (!title || !category || !shortDescription || !isSafeHttpUrl(googleDocsUrl)) {
        res.status(400).json({ error: 'Données de formation invalides.' });
        return;
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE trainings SET
          title = ?, category = ?, short_description = ?, objectives = ?, prerequisites = ?,
          detailed_flow = ?, steps = ?, instructions = ?, evaluation_criteria = ?,
          locations_text = ?, google_docs_url = ?, resources = ?, images = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        title,
        category,
        shortDescription,
        objectives,
        prerequisites,
        detailedFlow,
        JSON.stringify(steps),
        instructions,
        evaluationCriteria,
        locationsText,
        googleDocsUrl,
        JSON.stringify(resources),
        JSON.stringify(images),
        now,
        id
      );

      logAudit({
        actionType: 'Modification de formation',
        targetType: 'Formation',
        targetLabel: title,
        details: `Fiche pédagogique mise à jour (${category}).`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.json({ ok: true });
    }
  );

  api.delete(
    '/trainings/:id',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT title FROM trainings WHERE id = ?').get(id) as { title: string } | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Formation introuvable.' });
        return;
      }
      db.prepare('DELETE FROM trainings WHERE id = ?').run(id);
      logAudit({
        actionType: 'Suppression de formation',
        targetType: 'Formation',
        targetLabel: existing.title,
        details: 'Formation retirée de la bibliothèque pédagogique.',
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });
      res.json({ ok: true });
    }
  );

  // ---------------------------------------------------------------------------
  // 7. INTERACTIVE MAP LOCATIONS
  // ---------------------------------------------------------------------------

  api.get('/map-locations', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    const rows = db.prepare('SELECT * FROM map_locations ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        ...r,
        images: safeJsonParse<string[]>(String(r.images || '[]'), []),
      }))
    );
  });

  api.post(
    '/map-locations',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const name = asNonEmptyString(req.body?.name, 160);
      const category = asNonEmptyString(req.body?.category, 60);
      const icon = asNonEmptyString(req.body?.icon, 60) || category;
      const posX = Number(req.body?.posX);
      const posY = Number(req.body?.posY);
      const description = asNonEmptyString(req.body?.description, 3000);
      const purpose = asNonEmptyString(req.body?.purpose, 1500);
      const instructions = asNonEmptyString(req.body?.instructions, 2000);
      const trainingsAvailable = asNonEmptyString(req.body?.trainingsAvailable, 1000);
      const additionalInfo = asNonEmptyString(req.body?.additionalInfo, 1500);
      const images = Array.isArray(req.body?.images)
        ? req.body.images.filter((u: unknown) => typeof u === 'string' && isSafeHttpUrl(u))
        : [];

      if (
        !name ||
        !VALID_MAP_CATEGORIES.includes(category) ||
        !description ||
        !Number.isFinite(posX) ||
        !Number.isFinite(posY) ||
        posX < 0 ||
        posX > 100 ||
        posY < 0 ||
        posY > 100
      ) {
        res.status(400).json({ error: 'Données du point cartographique invalides.' });
        return;
      }

      const cleanX = Math.round(posX * 100) / 100;
      const cleanY = Math.round(posY * 100) / 100;

      const now = new Date().toISOString();
      const info = db
        .prepare(
          `INSERT INTO map_locations (
            name, category, icon, pos_x, pos_y, description, purpose,
            instructions, trainings_available, additional_info, images, created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          name,
          category,
          icon,
          cleanX,
          cleanY,
          description,
          purpose,
          instructions,
          trainingsAvailable,
          additionalInfo,
          JSON.stringify(images),
          actor.fullName,
          now,
          now
        );

      logAudit({
        actionType: 'Ajout de lieu',
        targetType: 'Lieu',
        targetLabel: name,
        details: `Nouveau point ajouté sur la carte (${cleanX.toFixed(2)}%, ${cleanY.toFixed(2)}%).`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.status(201).json({ id: Number(info.lastInsertRowid) });
    }
  );

  api.put(
    '/map-locations/:id',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM map_locations WHERE id = ?').get(id) as
        | Record<string, unknown>
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Lieu introuvable.' });
        return;
      }

      const name = asNonEmptyString(req.body?.name ?? existing.name, 160);
      const category = asNonEmptyString(req.body?.category ?? existing.category, 60);
      const icon = asNonEmptyString(req.body?.icon ?? existing.icon, 60);
      const posX = req.body?.posX !== undefined ? Number(req.body.posX) : Number(existing.pos_x);
      const posY = req.body?.posY !== undefined ? Number(req.body.posY) : Number(existing.pos_y);
      const description = asNonEmptyString(req.body?.description ?? existing.description, 3000);
      const purpose = asNonEmptyString(req.body?.purpose ?? existing.purpose, 1500);
      const instructions = asNonEmptyString(req.body?.instructions ?? existing.instructions, 2000);
      const trainingsAvailable = asNonEmptyString(
        req.body?.trainingsAvailable ?? existing.trainings_available,
        1000
      );
      const additionalInfo = asNonEmptyString(req.body?.additionalInfo ?? existing.additional_info, 1500);
      const images = Array.isArray(req.body?.images)
        ? req.body.images.filter((u: unknown) => typeof u === 'string' && isSafeHttpUrl(u))
        : safeJsonParse<string[]>(String(existing.images), []);

      if (
        !name ||
        !VALID_MAP_CATEGORIES.includes(category) ||
        !Number.isFinite(posX) ||
        !Number.isFinite(posY) ||
        posX < 0 ||
        posX > 100 ||
        posY < 0 ||
        posY > 100
      ) {
        res.status(400).json({ error: 'Coordonnées ou champs du lieu invalides.' });
        return;
      }

      const cleanX = Math.round(posX * 100) / 100;
      const cleanY = Math.round(posY * 100) / 100;

      const moved =
        Math.abs(cleanX - Number(existing.pos_x)) > 0.005 || Math.abs(cleanY - Number(existing.pos_y)) > 0.005;
      const now = new Date().toISOString();

      db.prepare(
        `UPDATE map_locations SET
          name = ?, category = ?, icon = ?, pos_x = ?, pos_y = ?, description = ?, purpose = ?,
          instructions = ?, trainings_available = ?, additional_info = ?, images = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        name,
        category,
        icon,
        cleanX,
        cleanY,
        description,
        purpose,
        instructions,
        trainingsAvailable,
        additionalInfo,
        JSON.stringify(images),
        now,
        id
      );

      logAudit({
        actionType: moved ? 'Déplacement de lieu' : 'Modification de lieu',
        targetType: 'Lieu',
        targetLabel: name,
        details: moved
          ? `Position déplacée vers (${cleanX.toFixed(2)}%, ${cleanY.toFixed(2)}%).`
          : 'Fiche du point cartographique mise à jour.',
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.json({ ok: true });
    }
  );

  api.delete(
    '/map-locations/:id',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT name FROM map_locations WHERE id = ?').get(id) as { name: string } | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Lieu introuvable.' });
        return;
      }
      db.prepare('DELETE FROM map_locations WHERE id = ?').run(id);
      logAudit({
        actionType: 'Suppression de lieu',
        targetType: 'Lieu',
        targetLabel: existing.name,
        details: 'Marqueur supprimé de la carte interactive METRO.',
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });
      res.json({ ok: true });
    }
  );

  // ---------------------------------------------------------------------------
  // 8. UNIFORMS, VEHICLES, EQUIPMENT
  // ---------------------------------------------------------------------------

  api.get('/uniforms', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    res.json(db.prepare('SELECT * FROM uniforms ORDER BY created_at DESC').all());
  });

  api.post(
    '/uniforms',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const name = asNonEmptyString(req.body?.name, 160);
      const imageUrl = asNonEmptyString(req.body?.imageUrl, 500);
      const description = asNonEmptyString(req.body?.description, 2000);
      const usageConditions = asNonEmptyString(req.body?.usageConditions, 1500);
      const situations = asNonEmptyString(req.body?.situations, 1500);
      const additionalInfo = asNonEmptyString(req.body?.additionalInfo, 1500);

      if (!name || !description || !isSafeHttpUrl(imageUrl)) {
        res.status(400).json({ error: 'Nom, description et URL d’image valide requis.' });
        return;
      }

      const now = new Date().toISOString();
      const info = db
        .prepare(
          `INSERT INTO uniforms (name, image_url, description, usage_conditions, situations, additional_info, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(name, imageUrl, description, usageConditions, situations, additionalInfo, now, now);

      logAudit({
        actionType: 'Ajout de tenue',
        targetType: 'Tenue',
        targetLabel: name,
        details: 'Nouvelle tenue réglementaire ajoutée au catalogue.',
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.status(201).json({ id: Number(info.lastInsertRowid) });
    }
  );

  api.put(
    '/uniforms/:id',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM uniforms WHERE id = ?').get(id) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Tenue introuvable.' });
        return;
      }
      const name = asNonEmptyString(req.body?.name ?? existing.name, 160);
      const imageUrl =
        typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : String(existing.image_url || '');
      const description = asNonEmptyString(req.body?.description ?? existing.description, 2000);
      const usageConditions = asNonEmptyString(req.body?.usageConditions ?? existing.usage_conditions, 1500);
      const situations = asNonEmptyString(req.body?.situations ?? existing.situations, 1500);
      const additionalInfo = asNonEmptyString(req.body?.additionalInfo ?? existing.additional_info, 1500);

      if (!name || !description || !isSafeHttpUrl(imageUrl)) {
        res.status(400).json({ error: 'Paramètres de tenue invalides.' });
        return;
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE uniforms SET name = ?, image_url = ?, description = ?, usage_conditions = ?, situations = ?, additional_info = ?, updated_at = ?
         WHERE id = ?`
      ).run(name, imageUrl, description, usageConditions, situations, additionalInfo, now, id);

      logAudit({
        actionType: 'Modification de tenue',
        targetType: 'Tenue',
        targetLabel: name,
        details: 'Fiche de tenue réglementaire mise à jour.',
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.json({ ok: true });
    }
  );

  api.delete(
    '/uniforms/:id',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT name FROM uniforms WHERE id = ?').get(id) as { name: string } | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Tenue introuvable.' });
        return;
      }
      db.prepare('DELETE FROM uniforms WHERE id = ?').run(id);
      logAudit({
        actionType: 'Suppression de tenue',
        targetType: 'Tenue',
        targetLabel: existing.name,
        details: 'Tenue retirée du catalogue METRO.',
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });
      res.json({ ok: true });
    }
  );

  // VEHICLES
  api.get('/vehicles', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    const rows = db.prepare('SELECT * FROM vehicles ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        ...r,
        images: safeJsonParse<string[]>(String(r.images || '[]'), []),
      }))
    );
  });

  api.post(
    '/vehicles',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const name = asNonEmptyString(req.body?.name, 160);
      const authorizedRank = asNonEmptyString(req.body?.authorizedRank, 120);
      const images = Array.isArray(req.body?.images)
        ? req.body.images.filter((u: unknown) => typeof u === 'string' && isSafeHttpUrl(u))
        : [];
      const description = asNonEmptyString(req.body?.description, 2000);
      const restrictions = asNonEmptyString(req.body?.restrictions, 1500);
      const additionalInfo = asNonEmptyString(req.body?.additionalInfo, 1500);

      if (!name || !authorizedRank || !description) {
        res.status(400).json({ error: 'Nom, grade autorisé et description obligatoires.' });
        return;
      }

      const now = new Date().toISOString();
      const info = db
        .prepare(
          `INSERT INTO vehicles (name, authorized_rank, images, description, restrictions, additional_info, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(name, authorizedRank, JSON.stringify(images), description, restrictions, additionalInfo, now, now);

      logAudit({
        actionType: 'Ajout de véhicule',
        targetType: 'Véhicule',
        targetLabel: name,
        details: `Véhicule ajouté au parc METRO (Grade requis: ${authorizedRank}).`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.status(201).json({ id: Number(info.lastInsertRowid) });
    }
  );

  api.put(
    '/vehicles/:id',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(id) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Véhicule introuvable.' });
        return;
      }

      const name = asNonEmptyString(req.body?.name ?? existing.name, 160);
      const authorizedRank = asNonEmptyString(req.body?.authorizedRank ?? existing.authorized_rank, 120);
      const images = Array.isArray(req.body?.images)
        ? req.body.images.filter((u: unknown) => typeof u === 'string' && isSafeHttpUrl(u))
        : safeJsonParse<string[]>(String(existing.images), []);
      const description = asNonEmptyString(req.body?.description ?? existing.description, 2000);
      const restrictions = asNonEmptyString(req.body?.restrictions ?? existing.restrictions, 1500);
      const additionalInfo = asNonEmptyString(req.body?.additionalInfo ?? existing.additional_info, 1500);

      if (!name || !authorizedRank || !description) {
        res.status(400).json({ error: 'Données du véhicule invalides.' });
        return;
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE vehicles SET name = ?, authorized_rank = ?, images = ?, description = ?, restrictions = ?, additional_info = ?, updated_at = ?
         WHERE id = ?`
      ).run(name, authorizedRank, JSON.stringify(images), description, restrictions, additionalInfo, now, id);

      logAudit({
        actionType: 'Modification de véhicule',
        targetType: 'Véhicule',
        targetLabel: name,
        details: 'Fiche véhicule mise à jour.',
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.json({ ok: true });
    }
  );

  api.delete(
    '/vehicles/:id',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT name FROM vehicles WHERE id = ?').get(id) as { name: string } | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Véhicule introuvable.' });
        return;
      }
      db.prepare('DELETE FROM vehicles WHERE id = ?').run(id);
      logAudit({
        actionType: 'Suppression de véhicule',
        targetType: 'Véhicule',
        targetLabel: existing.name,
        details: 'Véhicule retiré du catalogue METRO.',
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });
      res.json({ ok: true });
    }
  );

  // EQUIPMENT
  api.get('/equipment', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    res.json(db.prepare('SELECT * FROM equipment ORDER BY category ASC, name ASC').all());
  });

  api.post(
    '/equipment',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const name = asNonEmptyString(req.body?.name, 160);
      const category = asNonEmptyString(req.body?.category, 80) || 'Tactique';
      const imageUrl = asNonEmptyString(req.body?.imageUrl, 500);
      const description = asNonEmptyString(req.body?.description, 2000);
      const purpose = asNonEmptyString(req.body?.purpose, 1500);
      const usageConditions = asNonEmptyString(req.body?.usageConditions, 1500);
      const restrictions = asNonEmptyString(req.body?.restrictions, 1500);

      if (!name || !description || !isSafeHttpUrl(imageUrl)) {
        res.status(400).json({ error: 'Nom, description et image valide requis.' });
        return;
      }

      const now = new Date().toISOString();
      const info = db
        .prepare(
          `INSERT INTO equipment (name, category, image_url, description, purpose, usage_conditions, restrictions, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(name, category, imageUrl, description, purpose, usageConditions, restrictions, now, now);

      logAudit({
        actionType: 'Ajout d’équipement',
        targetType: 'Équipement',
        targetLabel: name,
        details: `Équipement ajouté dans la catégorie « ${category} ».`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.status(201).json({ id: Number(info.lastInsertRowid) });
    }
  );

  api.put(
    '/equipment/:id',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM equipment WHERE id = ?').get(id) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Équipement introuvable.' });
        return;
      }

      const name = asNonEmptyString(req.body?.name ?? existing.name, 160);
      const category = asNonEmptyString(req.body?.category ?? existing.category, 80);
      const imageUrl =
        typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : String(existing.image_url || '');
      const description = asNonEmptyString(req.body?.description ?? existing.description, 2000);
      const purpose = asNonEmptyString(req.body?.purpose ?? existing.purpose, 1500);
      const usageConditions = asNonEmptyString(req.body?.usageConditions ?? existing.usage_conditions, 1500);
      const restrictions = asNonEmptyString(req.body?.restrictions ?? existing.restrictions, 1500);

      if (!name || !description || !isSafeHttpUrl(imageUrl)) {
        res.status(400).json({ error: 'Données équipement invalides.' });
        return;
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE equipment SET name = ?, category = ?, image_url = ?, description = ?, purpose = ?, usage_conditions = ?, restrictions = ?, updated_at = ?
         WHERE id = ?`
      ).run(name, category, imageUrl, description, purpose, usageConditions, restrictions, now, id);

      logAudit({
        actionType: 'Modification d’équipement',
        targetType: 'Équipement',
        targetLabel: name,
        details: 'Fiche d’équipement mise à jour.',
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.json({ ok: true });
    }
  );

  api.delete(
    '/equipment/:id',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT name FROM equipment WHERE id = ?').get(id) as { name: string } | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Équipement introuvable.' });
        return;
      }
      db.prepare('DELETE FROM equipment WHERE id = ?').run(id);
      logAudit({
        actionType: 'Suppression d’équipement',
        targetType: 'Équipement',
        targetLabel: existing.name,
        details: 'Équipement retiré du catalogue METRO.',
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });
      res.json({ ok: true });
    }
  );

  // ---------------------------------------------------------------------------
  // 9. RECRUITMENT (Public Presentation & Application + Private Admin)
  // ---------------------------------------------------------------------------

  api.get('/recruitment/questions', (req: Request, res: Response) => {
    const includeInactive = req.query.includeInactive === 'true';
    const sessionUser = getAuthenticatedSessionUser(req);
    const isManagerUser =
      sessionUser !== null && ['supervisor', 'commander', 'staff'].includes(sessionUser.permission_level);

    if (sessionUser && !isManagerUser) {
      res.status(403).json({
        error: 'Les agents déjà membres de METRO n’ont pas accès au formulaire de candidature externe.',
      });
      return;
    }

    if (includeInactive && !isManagerUser) {
      res.status(403).json({ error: 'Accès réservé à l’encadrement METRO.' });
      return;
    }

    const sql =
      includeInactive && isManagerUser
        ? 'SELECT * FROM recruitment_questions ORDER BY sort_order ASC, id ASC'
        : 'SELECT * FROM recruitment_questions WHERE is_active = 1 ORDER BY sort_order ASC, id ASC';

    const rows = db.prepare(sql).all() as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        ...r,
        options: safeJsonParse<string[]>(String(r.options || '[]'), []),
        is_required: r.is_required === 1,
        is_active: r.is_active === 1,
      }))
    );
  });

  api.post('/recruitment/apply', (req: Request, res: Response) => {
    const sessionUser = getAuthenticatedSessionUser(req);
    if (sessionUser) {
      res.status(403).json({
        error: 'Les agents déjà titulaires d’un compte METRO ne peuvent pas déposer de candidature.',
      });
      return;
    }

    const settingsRow = db.prepare(`SELECT value FROM unit_settings WHERE key = 'general_info'`).get() as
      | { value: string }
      | undefined;
    if (settingsRow) {
      const parsed = safeJsonParse<{ platformConfig?: { allowPublicRecruitment?: boolean } }>(settingsRow.value, {});
      if (parsed.platformConfig?.allowPublicRecruitment === false) {
        res.status(403).json({ error: 'Les recrutements METRO sont actuellement fermés.' });
        return;
      }
    }

    const activeQuestions = db
      .prepare('SELECT * FROM recruitment_questions WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
      .all() as Array<{
      id: number;
      question_text: string;
      question_type: string;
      is_required: number;
      system_key: string;
    }>;

    const rawAnswers = (req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : {}) as Record<
      string,
      unknown
    >;

    const formattedAnswers: Array<{
      questionId: number;
      questionText: string;
      questionType: string;
      answer: string;
    }> = [];

    let candidateName = asNonEmptyString(req.body?.candidateName, 120);
    let badgeNumber = asNonEmptyString(req.body?.badgeNumber, 40);
    let currentRank = asNonEmptyString(req.body?.currentRank, 80);

    for (const q of activeQuestions) {
      const val = asNonEmptyString(rawAnswers[String(q.id)], 4000);
      if (q.is_required === 1 && !val) {
        res.status(400).json({ error: `La question obligatoire « ${q.question_text} » doit être complétée.` });
        return;
      }
      if (q.system_key === 'full_name' && val) candidateName = val;
      if (q.system_key === 'badge_number' && val) badgeNumber = val;
      if (q.system_key === 'sasp_rank' && val) currentRank = val;

      formattedAnswers.push({
        questionId: q.id,
        questionText: q.question_text,
        questionType: q.question_type,
        answer: val,
      });
    }

    if (!candidateName) candidateName = 'Candidat SASP';
    if (!badgeNumber) badgeNumber = 'Non précisé';
    if (!currentRank) currentRank = 'Non précisé';

    const now = new Date().toISOString();
    const info = db.transaction(() => {
      const resInsert = db
        .prepare(
          `INSERT INTO applications (
            candidate_name, badge_number, current_rank, answers, status,
            score, internal_comment, observations, strengths, weaknesses,
            is_archived, submitted_at, updated_at
          ) VALUES (?, ?, ?, ?, 'Nouvelle candidature', NULL, '', '', '', '', 0, ?, ?)`
        )
        .run(candidateName, badgeNumber, currentRank, JSON.stringify(formattedAnswers), now, now);

      const appId = Number(resInsert.lastInsertRowid);
      db.prepare(
        `INSERT INTO application_history (application_id, old_status, new_status, author_name, note, created_at)
         VALUES (?, 'Dépôt public', 'Nouvelle candidature', ?, 'Dossier soumis depuis l’espace candidat.', ?)`
      ).run(appId, candidateName, now);

      return appId;
    })();

    res.status(201).json({ id: info, submittedAt: now });
  });

  api.post(
    '/recruitment/questions',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const questionText = asNonEmptyString(req.body?.questionText, 400);
      const questionType = asNonEmptyString(req.body?.questionType, 40);
      const options = Array.isArray(req.body?.options)
        ? req.body.options.map((o: unknown) => asNonEmptyString(o, 120)).filter(Boolean)
        : [];
      const isRequired = req.body?.isRequired !== false ? 1 : 0;
      const isActive = req.body?.isActive !== false ? 1 : 0;

      if (!questionText || !['short_text', 'long_text', 'multiple_choice'].includes(questionType)) {
        res.status(400).json({ error: 'Intitulé et type de question valides requis.' });
        return;
      }
      if (questionType === 'multiple_choice' && options.length < 2) {
        res.status(400).json({ error: 'Une question à choix multiples doit comporter au moins 2 options.' });
        return;
      }

      const maxOrder = (
        db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM recruitment_questions').get() as { m: number }
      ).m;

      const info = db
        .prepare(
          `INSERT INTO recruitment_questions (question_text, question_type, options, is_required, is_active, sort_order, system_key)
           VALUES (?, ?, ?, ?, ?, ?, '')`
        )
        .run(questionText, questionType, JSON.stringify(options), isRequired, isActive, maxOrder + 1);

      logAudit({
        actionType: 'Modification formulaire recrutement',
        targetType: 'Recrutement',
        targetLabel: questionText.slice(0, 60),
        details: 'Nouvelle question ajoutée au formulaire de candidature.',
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.status(201).json({ id: Number(info.lastInsertRowid) });
    }
  );

  api.put(
    '/recruitment/questions/:id',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM recruitment_questions WHERE id = ?').get(id) as
        | Record<string, unknown>
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Question introuvable.' });
        return;
      }

      const questionText = asNonEmptyString(req.body?.questionText ?? existing.question_text, 400);
      const questionType = asNonEmptyString(req.body?.questionType ?? existing.question_type, 40);
      const options = Array.isArray(req.body?.options)
        ? req.body.options.map((o: unknown) => asNonEmptyString(o, 120)).filter(Boolean)
        : safeJsonParse<string[]>(String(existing.options), []);
      const isRequired =
        typeof req.body?.isRequired === 'boolean' ? (req.body.isRequired ? 1 : 0) : Number(existing.is_required);
      const isActive =
        typeof req.body?.isActive === 'boolean' ? (req.body.isActive ? 1 : 0) : Number(existing.is_active);

      if (!questionText || !['short_text', 'long_text', 'multiple_choice'].includes(questionType)) {
        res.status(400).json({ error: 'Paramètres de question invalides.' });
        return;
      }

      db.prepare(
        `UPDATE recruitment_questions SET question_text = ?, question_type = ?, options = ?, is_required = ?, is_active = ?
         WHERE id = ?`
      ).run(questionText, questionType, JSON.stringify(options), isRequired, isActive, id);

      logAudit({
        actionType: 'Modification formulaire recrutement',
        targetType: 'Recrutement',
        targetLabel: questionText.slice(0, 60),
        details: `Question mise à jour (${isActive === 1 ? 'Active' : 'Désactivée'}).`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.json({ ok: true });
    }
  );

  api.post(
    '/recruitment/questions/reorder',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const orderedIds = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds.map(Number) : [];
      if (orderedIds.length === 0) {
        res.status(400).json({ error: 'Liste d’ordre requise.' });
        return;
      }
      const updateStmt = db.prepare('UPDATE recruitment_questions SET sort_order = ? WHERE id = ?');
      db.transaction(() => {
        orderedIds.forEach((id: number, idx: number) => {
          if (Number.isFinite(id)) updateStmt.run(idx + 1, id);
        });
      })();
      res.json({ ok: true });
    }
  );

  api.delete(
    '/recruitment/questions/:id',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db
        .prepare('SELECT question_text FROM recruitment_questions WHERE id = ?')
        .get(id) as { question_text: string } | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Question introuvable.' });
        return;
      }
      db.prepare('DELETE FROM recruitment_questions WHERE id = ?').run(id);
      logAudit({
        actionType: 'Modification formulaire recrutement',
        targetType: 'Recrutement',
        targetLabel: existing.question_text.slice(0, 60),
        details: 'Question supprimée du formulaire de recrutement.',
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });
      res.json({ ok: true });
    }
  );

  api.get(
    '/recruitment/applications',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (_req: AuthenticatedRequest, res: Response) => {
      const apps = db.prepare('SELECT * FROM applications ORDER BY submitted_at DESC').all() as Array<
        Record<string, unknown>
      >;
      const historyRows = db
        .prepare('SELECT * FROM application_history ORDER BY created_at DESC')
        .all() as Array<Record<string, unknown>>;

      const historyByApp = new Map<number, Array<Record<string, unknown>>>();
      for (const h of historyRows) {
        const appId = Number(h.application_id);
        const list = historyByApp.get(appId) || [];
        list.push(h);
        historyByApp.set(appId, list);
      }

      res.json(
        apps.map((a) => ({
          ...a,
          answers: safeJsonParse(String(a.answers || '[]'), []),
          is_archived: a.is_archived === 1,
          history: historyByApp.get(Number(a.id)) || [],
        }))
      );
    }
  );

  api.patch(
    '/recruitment/applications/:id',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM applications WHERE id = ?').get(id) as
        | Record<string, unknown>
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Candidature introuvable.' });
        return;
      }

      const status = asNonEmptyString(req.body?.status ?? existing.status, 80);
      if (!VALID_APPLICATION_STATUSES.includes(status)) {
        res.status(400).json({ error: 'Statut de candidature invalide.' });
        return;
      }

      let score: number | null = existing.score === null ? null : Number(existing.score);
      if (req.body?.score !== undefined) {
        if (req.body.score === null || req.body.score === '') {
          score = null;
        } else {
          const parsedScore = Number(req.body.score);
          if (!Number.isFinite(parsedScore) || parsedScore < 0 || parsedScore > 20) {
            res.status(400).json({ error: 'La note doit être comprise entre 0 et 20.' });
            return;
          }
          score = Math.round(parsedScore);
        }
      }

      const internalComment = asNonEmptyString(req.body?.internalComment ?? existing.internal_comment, 3000);
      const observations = asNonEmptyString(req.body?.observations ?? existing.observations, 3000);
      const strengths = asNonEmptyString(req.body?.strengths ?? existing.strengths, 2000);
      const weaknesses = asNonEmptyString(req.body?.weaknesses ?? existing.weaknesses, 2000);
      const isArchived =
        typeof req.body?.isArchived === 'boolean' ? (req.body.isArchived ? 1 : 0) : Number(existing.is_archived);
      const statusNote = asNonEmptyString(req.body?.statusNote, 400);

      const now = new Date().toISOString();
      const statusChanged = status !== String(existing.status);

      db.transaction(() => {
        db.prepare(
          `UPDATE applications SET
            status = ?, score = ?, internal_comment = ?, observations = ?,
            strengths = ?, weaknesses = ?, is_archived = ?, updated_at = ?
           WHERE id = ?`
        ).run(status, score, internalComment, observations, strengths, weaknesses, isArchived, now, id);

        if (statusChanged) {
          db.prepare(
            `INSERT INTO application_history (application_id, old_status, new_status, author_name, note, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          ).run(id, String(existing.status), status, actor.fullName, statusNote, now);
        } else if (req.body?.isArchived !== undefined && isArchived !== Number(existing.is_archived)) {
          db.prepare(
            `INSERT INTO application_history (application_id, old_status, new_status, author_name, note, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          ).run(
            id,
            status,
            status,
            actor.fullName,
            isArchived === 1 ? 'Dossier archivé' : 'Dossier désarchivé',
            now
          );
        }

        const scoreLabel = score !== null ? `${score}/20` : 'Non notée';
        logAudit({
          actionType: 'Évaluation candidature',
          targetType: 'Candidature',
          targetLabel: `${existing.candidate_name} (${existing.badge_number})`,
          details: `Statut: ${status} · Note: ${scoreLabel}${isArchived === 1 ? ' · Archivée' : ''}`,
          authorId: actor.id,
          authorName: actor.fullName,
          authorRole: actor.permissionLevel,
        });
      })();

      res.json({ ok: true });
    }
  );

  // ---------------------------------------------------------------------------
  // 10. ANNOUNCEMENTS & GENERAL SETTINGS
  // ---------------------------------------------------------------------------

  api.get('/announcements', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM announcements ORDER BY is_pinned DESC, created_at DESC')
      .all() as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        ...r,
        is_pinned: r.is_pinned === 1,
      }))
    );
  });

  api.post(
    '/announcements',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const title = asNonEmptyString(req.body?.title, 180);
      const category = asNonEmptyString(req.body?.category, 80);
      const content = asNonEmptyString(req.body?.content, 5000);
      const isPinned = req.body?.isPinned ? 1 : 0;

      if (!title || !category || !content) {
        res.status(400).json({ error: 'Titre, catégorie et contenu obligatoires.' });
        return;
      }

      const now = new Date().toISOString();
      const info = db
        .prepare(
          `INSERT INTO announcements (title, category, content, is_pinned, author_name, author_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(title, category, content, isPinned, actor.fullName, actor.id, now, now);

      logAudit({
        actionType: 'Publication d’annonce',
        targetType: 'Annonce',
        targetLabel: title,
        details: `Annonce publiée (${category})${isPinned ? ' — Mise en évidence sur le tableau de bord' : ''}.`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.status(201).json({ id: Number(info.lastInsertRowid) });
    }
  );

  api.put(
    '/announcements/:id',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM announcements WHERE id = ?').get(id) as
        | Record<string, unknown>
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Annonce introuvable.' });
        return;
      }

      const title = asNonEmptyString(req.body?.title ?? existing.title, 180);
      const category = asNonEmptyString(req.body?.category ?? existing.category, 80);
      const content = asNonEmptyString(req.body?.content ?? existing.content, 5000);
      const isPinned =
        typeof req.body?.isPinned === 'boolean' ? (req.body.isPinned ? 1 : 0) : Number(existing.is_pinned);

      if (!title || !category || !content) {
        res.status(400).json({ error: 'Champs de l’annonce invalides.' });
        return;
      }

      const now = new Date().toISOString();
      db.prepare('UPDATE announcements SET title = ?, category = ?, content = ?, is_pinned = ?, updated_at = ? WHERE id = ?').run(
        title,
        category,
        content,
        isPinned,
        now,
        id
      );

      logAudit({
        actionType: 'Modification d’annonce',
        targetType: 'Annonce',
        targetLabel: title,
        details: 'Annonce interne mise à jour.',
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.json({ ok: true });
    }
  );

  api.delete(
    '/announcements/:id',
    requireAuth,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT title FROM announcements WHERE id = ?').get(id) as { title: string } | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Annonce introuvable.' });
        return;
      }
      db.prepare('DELETE FROM announcements WHERE id = ?').run(id);
      logAudit({
        actionType: 'Suppression d’annonce',
        targetType: 'Annonce',
        targetLabel: existing.title,
        details: 'Annonce supprimée.',
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });
      res.json({ ok: true });
    }
  );

  api.get('/settings/public', (_req: Request, res: Response) => {
    const row = db.prepare(`SELECT value FROM unit_settings WHERE key = 'general_info'`).get() as
      | { value: string }
      | undefined;
    const data = safeJsonParse<Record<string, unknown>>(row?.value || '{}', {});
    res.json({
      unitName: data.unitName || 'Métropolitaine Unité d’Intervention (METRO)',
      department: data.department || 'San Andreas State Police (SASP)',
      motto: data.motto || 'Can Do, Will Do',
      recruitmentPresentation: data.recruitmentPresentation || {},
      allowPublicRecruitment:
        (data.platformConfig as { allowPublicRecruitment?: boolean } | undefined)?.allowPublicRecruitment !== false,
    });
  });

  api.get('/settings/general', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    const row = db.prepare(`SELECT value, updated_at FROM unit_settings WHERE key = 'general_info'`).get() as
      | { value: string; updated_at: string }
      | undefined;
    const data = safeJsonParse<Record<string, unknown>>(row?.value || '{}', {});
    res.json({ ...data, updatedAt: row?.updated_at || null });
  });

  api.put(
    '/settings/general',
    requireAuth,
    requireRoles(['commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const row = db.prepare(`SELECT value FROM unit_settings WHERE key = 'general_info'`).get() as
        | { value: string }
        | undefined;
      const current = safeJsonParse<Record<string, unknown>>(row?.value || '{}', {});

      const updated = {
        ...current,
        unitName: asNonEmptyString(req.body?.unitName ?? current.unitName, 160),
        department: asNonEmptyString(req.body?.department ?? current.department, 160),
        motto: asNonEmptyString(req.body?.motto ?? current.motto, 100),
        missionStatement: asNonEmptyString(req.body?.missionStatement ?? current.missionStatement, 4000),
        commandStructure: Array.isArray(req.body?.commandStructure)
          ? req.body.commandStructure
          : current.commandStructure,
        radioProtocols: Array.isArray(req.body?.radioProtocols) ? req.body.radioProtocols : current.radioProtocols,
        recruitmentPresentation:
          req.body?.recruitmentPresentation && typeof req.body.recruitmentPresentation === 'object'
            ? req.body.recruitmentPresentation
            : current.recruitmentPresentation,
      };

      const now = new Date().toISOString();
      db.prepare('INSERT OR REPLACE INTO unit_settings (key, value, updated_at) VALUES (?, ?, ?)').run(
        'general_info',
        JSON.stringify(updated),
        now
      );

      logAudit({
        actionType: 'Informations administratives',
        targetType: 'Paramètres',
        targetLabel: 'Informations générales METRO',
        details: 'Informations générales et directives de l’unité mises à jour.',
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.json({ ok: true });
    }
  );

  api.put(
    '/settings/platform',
    requireAuth,
    requireRoles(['staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const row = db.prepare(`SELECT value FROM unit_settings WHERE key = 'general_info'`).get() as
        | { value: string }
        | undefined;
      const current = safeJsonParse<Record<string, unknown>>(row?.value || '{}', {});
      const prevConfig = (current.platformConfig as Record<string, unknown>) || {};

      const updated = {
        ...current,
        platformConfig: {
          allowPublicRecruitment:
            typeof req.body?.allowPublicRecruitment === 'boolean'
              ? req.body.allowPublicRecruitment
              : prevConfig.allowPublicRecruitment !== false,
          requireDutyNotes:
            typeof req.body?.requireDutyNotes === 'boolean'
              ? req.body.requireDutyNotes
              : Boolean(prevConfig.requireDutyNotes),
          announcementBannerEnabled:
            typeof req.body?.announcementBannerEnabled === 'boolean'
              ? req.body.announcementBannerEnabled
              : prevConfig.announcementBannerEnabled !== false,
        },
      };

      const now = new Date().toISOString();
      db.prepare('INSERT OR REPLACE INTO unit_settings (key, value, updated_at) VALUES (?, ?, ?)').run(
        'general_info',
        JSON.stringify(updated),
        now
      );

      logAudit({
        actionType: 'Paramètres généraux',
        targetType: 'Paramètres',
        targetLabel: 'Configuration plateforme',
        details: 'Paramètres généraux du portail modifiés par l’état-major.',
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.json({ ok: true });
    }
  );

  // ---------------------------------------------------------------------------
  // 10B. STRUCTURED GENERAL INFO (Sections, Chapters, Articles, Embeds & History)
  // ---------------------------------------------------------------------------

  api.get('/general-info', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    const settingsRow = db.prepare(`SELECT value FROM unit_settings WHERE key = 'general_info'`).get() as
      | { value: string }
      | undefined;
    const settingsData = safeJsonParse<Record<string, unknown>>(settingsRow?.value || '{}', {});

    const sections = db
      .prepare('SELECT * FROM info_sections ORDER BY sort_order ASC, id ASC')
      .all() as Array<Record<string, unknown>>;
    const chapters = db
      .prepare('SELECT * FROM info_chapters ORDER BY sort_order ASC, id ASC')
      .all() as Array<Record<string, unknown>>;
    const articles = db
      .prepare('SELECT * FROM info_articles ORDER BY sort_order ASC, id ASC')
      .all() as Array<Record<string, unknown>>;

    const articlesByChapter = new Map<number, Array<Record<string, unknown>>>();
    for (const art of articles) {
      const chId = Number(art.chapter_id);
      const parsedEmbed = parseEmbedUrl(art.embed_url);
      const enriched = {
        ...art,
        embed_preview_url: parsedEmbed.previewUrl,
        embed_provider: parsedEmbed.provider,
      };
      const list = articlesByChapter.get(chId) || [];
      list.push(enriched);
      articlesByChapter.set(chId, list);
    }

    const chaptersBySection = new Map<number, Array<Record<string, unknown>>>();
    for (const ch of chapters) {
      const secId = Number(ch.section_id);
      const enriched = {
        ...ch,
        articles: articlesByChapter.get(Number(ch.id)) || [],
      };
      const list = chaptersBySection.get(secId) || [];
      list.push(enriched);
      chaptersBySection.set(secId, list);
    }

    const tree = sections.map((sec) => {
      const parsedEmbed = parseEmbedUrl(sec.embed_url);
      return {
        ...sec,
        embed_preview_url: parsedEmbed.previewUrl,
        embed_provider: parsedEmbed.provider,
        chapters: chaptersBySection.get(Number(sec.id)) || [],
      };
    });

    res.json({
      unitMeta: {
        unitName: String(settingsData.unitName || 'Métropolitaine Unité d’Intervention (METRO)'),
        department: String(settingsData.department || 'San Andreas State Police (SASP)'),
        motto: String(settingsData.motto || 'Can Do, Will Do'),
      },
      sections: tree,
    });
  });

  api.get(
    '/general-info/history',
    requireAuth,
    requirePasswordChanged,
    requireRoles(['staff']),
    (_req: AuthenticatedRequest, res: Response) => {
      const rows = db
        .prepare('SELECT * FROM info_history ORDER BY created_at DESC, id DESC LIMIT 200')
        .all();
      res.json(rows);
    }
  );

  api.post(
    '/general-info/sections',
    requireAuth,
    requirePasswordChanged,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const title = asNonEmptyString(req.body?.title, 160);
      const subtitle = asNonEmptyString(req.body?.subtitle, 300);
      const description = asNonEmptyString(req.body?.description, 3000);
      const rawType = asNonEmptyString(req.body?.sectionType, 30);
      const sectionType =
        rawType === 'regulation' || rawType === 'presentation' ? rawType : 'custom';
      const embedParsed = parseEmbedUrl(req.body?.embedUrl);

      if (!title) {
        res.status(400).json({ error: 'Le titre de la section est obligatoire.' });
        return;
      }
      if (!embedParsed.valid) {
        res.status(400).json({
          error: 'Lien invalide : veuillez saisir une URL sécurisée (https://) Canva ou Google Docs / Drive valide.',
        });
        return;
      }

      const maxOrder =
        (db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM info_sections').get() as { m: number }).m || 0;
      const slug =
        title
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || `section-${Date.now()}`;
      const now = new Date().toISOString();

      const info = db
        .prepare(
          `INSERT INTO info_sections (
            slug, title, section_type, subtitle, description, embed_url, sort_order, updated_by_name, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          slug,
          title,
          sectionType,
          subtitle,
          description,
          embedParsed.cleanUrl,
          maxOrder + 1,
          actor.fullName,
          now,
          now
        );
      const newId = Number(info.lastInsertRowid);

      logInfoChange({
        sectionId: newId,
        actionType: 'Création',
        targetType: 'Section',
        targetLabel: title,
        details: embedParsed.cleanUrl
          ? `Nouvelle section « ${title} » créée avec lien intégré (${embedParsed.provider === 'canva' ? 'Canva' : 'Google Docs'}).`
          : `Nouvelle section « ${title} » créée.`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.status(201).json({ id: newId });
    }
  );

  api.post(
    '/general-info/sections/reorder',
    requireAuth,
    requirePasswordChanged,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const orderedIds = Array.isArray(req.body?.orderedIds)
        ? req.body.orderedIds.map((v: unknown) => Number(v)).filter((n: number) => Number.isInteger(n) && n > 0)
        : [];
      if (orderedIds.length === 0) {
        res.status(400).json({ error: 'Ordre des sections invalide.' });
        return;
      }

      const stmt = db.prepare('UPDATE info_sections SET sort_order = ? WHERE id = ?');
      const tx = db.transaction(() => {
        orderedIds.forEach((id: number, idx: number) => {
          stmt.run(idx + 1, id);
        });
      });
      tx();

      logInfoChange({
        sectionId: orderedIds[0] ?? null,
        actionType: 'Réorganisation',
        targetType: 'Section',
        targetLabel: 'Ordre des sections',
        details: `Ordre d’affichage des sections mis à jour (${orderedIds.length} sections).`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.json({ ok: true });
    }
  );

  api.put(
    '/general-info/sections/:id',
    requireAuth,
    requirePasswordChanged,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM info_sections WHERE id = ?').get(id) as
        | Record<string, unknown>
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Section introuvable.' });
        return;
      }

      const title =
        req.body?.title !== undefined ? asNonEmptyString(req.body.title, 160) : String(existing.title);
      const subtitle =
        req.body?.subtitle !== undefined ? asNonEmptyString(req.body.subtitle, 300) : String(existing.subtitle);
      const description =
        req.body?.description !== undefined
          ? asNonEmptyString(req.body.description, 3000)
          : String(existing.description);
      const embedRaw = req.body?.embedUrl !== undefined ? req.body.embedUrl : existing.embed_url;
      const embedParsed = parseEmbedUrl(embedRaw);

      if (!title) {
        res.status(400).json({ error: 'Le titre de la section est obligatoire.' });
        return;
      }
      if (!embedParsed.valid) {
        res.status(400).json({
          error: 'Lien invalide : veuillez saisir une URL sécurisée (https://) Canva ou Google Docs / Drive valide.',
        });
        return;
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE info_sections
         SET title = ?, subtitle = ?, description = ?, embed_url = ?, updated_by_name = ?, updated_at = ?
         WHERE id = ?`
      ).run(title, subtitle, description, embedParsed.cleanUrl, actor.fullName, now, id);

      const embedChanged = String(existing.embed_url || '') !== embedParsed.cleanUrl;
      logInfoChange({
        sectionId: id,
        actionType: embedChanged ? 'Lien intégré' : 'Modification',
        targetType: 'Section',
        targetLabel: title,
        details: embedChanged
          ? embedParsed.cleanUrl
            ? `Document intégré mis à jour (${embedParsed.provider === 'canva' ? 'Canva' : 'Google Docs'}).`
            : 'Document intégré retiré de la section.'
          : `Section « ${title} » modifiée.`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.json({ ok: true });
    }
  );

  api.delete(
    '/general-info/sections/:id',
    requireAuth,
    requirePasswordChanged,
    requireRoles(['staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT id, title FROM info_sections WHERE id = ?').get(id) as
        | { id: number; title: string }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Section introuvable.' });
        return;
      }

      db.prepare('DELETE FROM info_sections WHERE id = ?').run(id);

      logInfoChange({
        sectionId: null,
        actionType: 'Suppression',
        targetType: 'Section',
        targetLabel: existing.title,
        details: `Section « ${existing.title} » supprimée définitivement par l’État-major.`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.json({ ok: true });
    }
  );

  api.post(
    '/general-info/chapters',
    requireAuth,
    requirePasswordChanged,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const sectionId = Number(req.body?.sectionId);
      const section = db.prepare('SELECT id, title FROM info_sections WHERE id = ?').get(sectionId) as
        | { id: number; title: string }
        | undefined;
      if (!section) {
        res.status(404).json({ error: 'Section parente introuvable.' });
        return;
      }

      const title = asNonEmptyString(req.body?.title, 180);
      const category = asNonEmptyString(req.body?.category, 80);
      const subtitle = asNonEmptyString(req.body?.subtitle, 300);
      const description = asNonEmptyString(req.body?.description, 2500);
      if (!title) {
        res.status(400).json({ error: 'Le titre du chapitre est obligatoire.' });
        return;
      }

      const maxOrder =
        (
          db
            .prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM info_chapters WHERE section_id = ?')
            .get(sectionId) as { m: number }
        ).m || 0;
      const now = new Date().toISOString();

      const info = db
        .prepare(
          `INSERT INTO info_chapters (
            section_id, title, category, subtitle, description, sort_order, updated_by_name, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(sectionId, title, category, subtitle, description, maxOrder + 1, actor.fullName, now, now);

      db.prepare('UPDATE info_sections SET updated_by_name = ?, updated_at = ? WHERE id = ?').run(
        actor.fullName,
        now,
        sectionId
      );

      logInfoChange({
        sectionId,
        actionType: 'Création',
        targetType: 'Chapitre',
        targetLabel: `${section.title} > ${title}`,
        details: `Nouveau chapitre « ${title} »${category ? ` (${category})` : ''} ajouté à la section « ${section.title} ».`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.status(201).json({ id: Number(info.lastInsertRowid) });
    }
  );

  api.post(
    '/general-info/chapters/reorder',
    requireAuth,
    requirePasswordChanged,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const sectionId = Number(req.body?.sectionId);
      const section = db.prepare('SELECT id, title FROM info_sections WHERE id = ?').get(sectionId) as
        | { id: number; title: string }
        | undefined;
      const orderedIds = Array.isArray(req.body?.orderedIds)
        ? req.body.orderedIds.map((v: unknown) => Number(v)).filter((n: number) => Number.isInteger(n) && n > 0)
        : [];
      if (!section || orderedIds.length === 0) {
        res.status(400).json({ error: 'Paramètres de réorganisation des chapitres invalides.' });
        return;
      }

      const now = new Date().toISOString();
      const stmt = db.prepare('UPDATE info_chapters SET sort_order = ? WHERE id = ? AND section_id = ?');
      const tx = db.transaction(() => {
        orderedIds.forEach((id: number, idx: number) => {
          stmt.run(idx + 1, id, sectionId);
        });
        db.prepare('UPDATE info_sections SET updated_by_name = ?, updated_at = ? WHERE id = ?').run(
          actor.fullName,
          now,
          sectionId
        );
      });
      tx();

      logInfoChange({
        sectionId,
        actionType: 'Réorganisation',
        targetType: 'Chapitre',
        targetLabel: section.title,
        details: `Ordre des chapitres modifié dans « ${section.title} ».`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.json({ ok: true });
    }
  );

  api.put(
    '/general-info/chapters/:id',
    requireAuth,
    requirePasswordChanged,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db
        .prepare(
          `SELECT c.*, s.title as section_title
           FROM info_chapters c JOIN info_sections s ON s.id = c.section_id
           WHERE c.id = ?`
        )
        .get(id) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Chapitre introuvable.' });
        return;
      }

      const title =
        req.body?.title !== undefined ? asNonEmptyString(req.body.title, 180) : String(existing.title);
      const category =
        req.body?.category !== undefined ? asNonEmptyString(req.body.category, 80) : String(existing.category);
      const subtitle =
        req.body?.subtitle !== undefined ? asNonEmptyString(req.body.subtitle, 300) : String(existing.subtitle);
      const description =
        req.body?.description !== undefined
          ? asNonEmptyString(req.body.description, 2500)
          : String(existing.description);

      if (!title) {
        res.status(400).json({ error: 'Le titre du chapitre est obligatoire.' });
        return;
      }

      const now = new Date().toISOString();
      const sectionId = Number(existing.section_id);
      db.prepare(
        `UPDATE info_chapters
         SET title = ?, category = ?, subtitle = ?, description = ?, updated_by_name = ?, updated_at = ?
         WHERE id = ?`
      ).run(title, category, subtitle, description, actor.fullName, now, id);
      db.prepare('UPDATE info_sections SET updated_by_name = ?, updated_at = ? WHERE id = ?').run(
        actor.fullName,
        now,
        sectionId
      );

      logInfoChange({
        sectionId,
        actionType: 'Modification',
        targetType: 'Chapitre',
        targetLabel: `${String(existing.section_title)} > ${title}`,
        details: `Chapitre « ${title} » mis à jour.`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.json({ ok: true });
    }
  );

  api.delete(
    '/general-info/chapters/:id',
    requireAuth,
    requirePasswordChanged,
    requireRoles(['staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db
        .prepare(
          `SELECT c.id, c.title, c.section_id, s.title as section_title
           FROM info_chapters c JOIN info_sections s ON s.id = c.section_id
           WHERE c.id = ?`
        )
        .get(id) as { id: number; title: string; section_id: number; section_title: string } | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Chapitre introuvable.' });
        return;
      }

      const now = new Date().toISOString();
      db.prepare('DELETE FROM info_chapters WHERE id = ?').run(id);
      db.prepare('UPDATE info_sections SET updated_by_name = ?, updated_at = ? WHERE id = ?').run(
        actor.fullName,
        now,
        existing.section_id
      );

      logInfoChange({
        sectionId: existing.section_id,
        actionType: 'Suppression',
        targetType: 'Chapitre',
        targetLabel: `${existing.section_title} > ${existing.title}`,
        details: `Chapitre « ${existing.title} » supprimé de la section « ${existing.section_title} ».`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.json({ ok: true });
    }
  );

  api.post(
    '/general-info/articles',
    requireAuth,
    requirePasswordChanged,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const chapterId = Number(req.body?.chapterId);
      const chapter = db
        .prepare(
          `SELECT c.id, c.title, c.section_id, s.title as section_title
           FROM info_chapters c JOIN info_sections s ON s.id = c.section_id
           WHERE c.id = ?`
        )
        .get(chapterId) as { id: number; title: string; section_id: number; section_title: string } | undefined;
      if (!chapter) {
        res.status(404).json({ error: 'Chapitre parent introuvable.' });
        return;
      }

      const title = asNonEmptyString(req.body?.title, 200);
      const subtitle = asNonEmptyString(req.body?.subtitle, 300);
      const category = asNonEmptyString(req.body?.category, 80);
      const content = asNonEmptyString(req.body?.content, 15000);
      const embedParsed = parseEmbedUrl(req.body?.embedUrl);

      if (!title || (!content && !embedParsed.cleanUrl)) {
        res.status(400).json({ error: 'Le titre et le contenu (ou un lien intégré) sont obligatoires.' });
        return;
      }
      if (!embedParsed.valid) {
        res.status(400).json({
          error: 'Lien invalide : veuillez saisir une URL sécurisée (https://) Canva ou Google Docs / Drive valide.',
        });
        return;
      }

      const maxOrder =
        (
          db
            .prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM info_articles WHERE chapter_id = ?')
            .get(chapterId) as { m: number }
        ).m || 0;
      const now = new Date().toISOString();

      const info = db
        .prepare(
          `INSERT INTO info_articles (
            chapter_id, title, subtitle, category, content, embed_url, sort_order, updated_by_name, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          chapterId,
          title,
          subtitle,
          category,
          content,
          embedParsed.cleanUrl,
          maxOrder + 1,
          actor.fullName,
          now,
          now
        );

      db.prepare('UPDATE info_chapters SET updated_by_name = ?, updated_at = ? WHERE id = ?').run(
        actor.fullName,
        now,
        chapterId
      );
      db.prepare('UPDATE info_sections SET updated_by_name = ?, updated_at = ? WHERE id = ?').run(
        actor.fullName,
        now,
        chapter.section_id
      );

      logInfoChange({
        sectionId: chapter.section_id,
        actionType: 'Création',
        targetType: 'Article',
        targetLabel: `${chapter.title} > ${title}`,
        details: `Nouvel article « ${title} » ajouté dans le chapitre « ${chapter.title} ».`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.status(201).json({ id: Number(info.lastInsertRowid) });
    }
  );

  api.post(
    '/general-info/articles/reorder',
    requireAuth,
    requirePasswordChanged,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const chapterId = Number(req.body?.chapterId);
      const chapter = db
        .prepare('SELECT id, title, section_id FROM info_chapters WHERE id = ?')
        .get(chapterId) as { id: number; title: string; section_id: number } | undefined;
      const orderedIds = Array.isArray(req.body?.orderedIds)
        ? req.body.orderedIds.map((v: unknown) => Number(v)).filter((n: number) => Number.isInteger(n) && n > 0)
        : [];
      if (!chapter || orderedIds.length === 0) {
        res.status(400).json({ error: 'Paramètres de réorganisation des articles invalides.' });
        return;
      }

      const now = new Date().toISOString();
      const stmt = db.prepare('UPDATE info_articles SET sort_order = ? WHERE id = ? AND chapter_id = ?');
      const tx = db.transaction(() => {
        orderedIds.forEach((id: number, idx: number) => {
          stmt.run(idx + 1, id, chapterId);
        });
        db.prepare('UPDATE info_chapters SET updated_by_name = ?, updated_at = ? WHERE id = ?').run(
          actor.fullName,
          now,
          chapterId
        );
        db.prepare('UPDATE info_sections SET updated_by_name = ?, updated_at = ? WHERE id = ?').run(
          actor.fullName,
          now,
          chapter.section_id
        );
      });
      tx();

      logInfoChange({
        sectionId: chapter.section_id,
        actionType: 'Réorganisation',
        targetType: 'Article',
        targetLabel: chapter.title,
        details: `Ordre des articles modifié dans le chapitre « ${chapter.title} ».`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.json({ ok: true });
    }
  );

  api.put(
    '/general-info/articles/:id',
    requireAuth,
    requirePasswordChanged,
    requireRoles(['supervisor', 'commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db
        .prepare(
          `SELECT a.*, c.title as chapter_title, c.section_id
           FROM info_articles a JOIN info_chapters c ON c.id = a.chapter_id
           WHERE a.id = ?`
        )
        .get(id) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Article introuvable.' });
        return;
      }

      const title =
        req.body?.title !== undefined ? asNonEmptyString(req.body.title, 200) : String(existing.title);
      const subtitle =
        req.body?.subtitle !== undefined ? asNonEmptyString(req.body.subtitle, 300) : String(existing.subtitle);
      const category =
        req.body?.category !== undefined ? asNonEmptyString(req.body.category, 80) : String(existing.category);
      const content =
        req.body?.content !== undefined ? asNonEmptyString(req.body.content, 15000) : String(existing.content);
      const embedRaw = req.body?.embedUrl !== undefined ? req.body.embedUrl : existing.embed_url;
      const embedParsed = parseEmbedUrl(embedRaw);

      if (!title || (!content && !embedParsed.cleanUrl)) {
        res.status(400).json({ error: 'Le titre et le contenu (ou un lien intégré) sont obligatoires.' });
        return;
      }
      if (!embedParsed.valid) {
        res.status(400).json({
          error: 'Lien invalide : veuillez saisir une URL sécurisée (https://) Canva ou Google Docs / Drive valide.',
        });
        return;
      }

      const now = new Date().toISOString();
      const chapterId = Number(existing.chapter_id);
      const sectionId = Number(existing.section_id);
      db.prepare(
        `UPDATE info_articles
         SET title = ?, subtitle = ?, category = ?, content = ?, embed_url = ?, updated_by_name = ?, updated_at = ?
         WHERE id = ?`
      ).run(title, subtitle, category, content, embedParsed.cleanUrl, actor.fullName, now, id);
      db.prepare('UPDATE info_chapters SET updated_by_name = ?, updated_at = ? WHERE id = ?').run(
        actor.fullName,
        now,
        chapterId
      );
      db.prepare('UPDATE info_sections SET updated_by_name = ?, updated_at = ? WHERE id = ?').run(
        actor.fullName,
        now,
        sectionId
      );

      logInfoChange({
        sectionId,
        actionType: 'Modification',
        targetType: 'Article',
        targetLabel: `${String(existing.chapter_title)} > ${title}`,
        details: `Article « ${title} » mis à jour.`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.json({ ok: true });
    }
  );

  api.delete(
    '/general-info/articles/:id',
    requireAuth,
    requirePasswordChanged,
    requireRoles(['staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db
        .prepare(
          `SELECT a.id, a.title, a.chapter_id, c.title as chapter_title, c.section_id
           FROM info_articles a JOIN info_chapters c ON c.id = a.chapter_id
           WHERE a.id = ?`
        )
        .get(id) as
        | { id: number; title: string; chapter_id: number; chapter_title: string; section_id: number }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Article introuvable.' });
        return;
      }

      const now = new Date().toISOString();
      db.prepare('DELETE FROM info_articles WHERE id = ?').run(id);
      db.prepare('UPDATE info_chapters SET updated_by_name = ?, updated_at = ? WHERE id = ?').run(
        actor.fullName,
        now,
        existing.chapter_id
      );
      db.prepare('UPDATE info_sections SET updated_by_name = ?, updated_at = ? WHERE id = ?').run(
        actor.fullName,
        now,
        existing.section_id
      );

      logInfoChange({
        sectionId: existing.section_id,
        actionType: 'Suppression',
        targetType: 'Article',
        targetLabel: `${existing.chapter_title} > ${existing.title}`,
        details: `Article « ${existing.title} » supprimé du chapitre « ${existing.chapter_title} ».`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.json({ ok: true });
    }
  );

  // ---------------------------------------------------------------------------
  // 11. IMMUTABLE AUDIT LOGS (Read-only)
  // ---------------------------------------------------------------------------

  api.get(
    '/audit-logs',
    requireAuth,
    requireRoles(['commander', 'staff']),
    (req: AuthenticatedRequest, res: Response) => {
      const targetType = asNonEmptyString(req.query.targetType, 60);
      const search = asNonEmptyString(req.query.search, 120);
      const conditions: string[] = [];
      const params: string[] = [];

      if (targetType && targetType !== 'all') {
        conditions.push('target_type = ?');
        params.push(targetType);
      }
      if (search) {
        conditions.push('(target_label LIKE ? OR details LIKE ? OR author_name LIKE ? OR action_type LIKE ?)');
        const like = `%${search}%`;
        params.push(like, like, like, like);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(`SELECT * FROM audit_logs ${whereClause} ORDER BY created_at DESC LIMIT 300`)
        .all(...params);

      res.json(rows);
    }
  );

  app.use('/api', api);
}
