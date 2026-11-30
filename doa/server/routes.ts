import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import express from 'express';
import type { Request, Response } from 'express';
import multer from 'multer';
import {
  canAccessInvestigationCase,
  clearSessionCookie,
  createSession,
  deleteSession,
  deleteUserSessions,
  DIRECTION_ROLES,
  extractToken,
  getOptionalSessionUser,
  requireAuth,
  requirePasswordChanged,
  requireRoles,
  sanitizeUser,
  setSessionCookie,
  SUPERVISION_ROLES,
} from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';
import {
  db,
  DOA_BACKUPS_DIR,
  DOA_DB_PATH,
  DOA_UPLOADS_DIR,
  getDefaultSiteConfig,
  hashPassword,
  logAudit,
  logRecordHistory,
  reopenDb,
  verifyPassword,
} from './db.ts';
import type { DbUser, PermissionLevel } from './db.ts';

const VALID_PERMISSIONS: PermissionLevel[] = ['agent', 'supervisor', 'co_director', 'director', 'staff'];
const VALID_DUTY_STATUSES = ['En service', 'Hors service', 'En mission', 'Indisponible'];

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function asString(val: unknown, maxLen = 5000): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function isSafeHttpUrl(url: string): boolean {
  if (!url) return true;
  if (url.startsWith('/uploads/') || url.startsWith('/doa/uploads/') || url.startsWith('/assets/')) return true;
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
  if (!input) return { valid: true, cleanUrl: '', previewUrl: null, provider: null };
  if (input.length > 2000) return { valid: false, cleanUrl: '', previewUrl: null, provider: null };
  try {
    const parsed = new URL(input);
    if (parsed.protocol !== 'https:') return { valid: false, cleanUrl: '', previewUrl: null, provider: null };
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
        const finalPath = cleanPath.endsWith('/embed') ? cleanPath : `${parsed.pathname.replace(/\/$/, '')}/embed`;
        return {
          valid: true,
          cleanUrl: input,
          previewUrl: `${parsed.origin}${finalPath}?start=false&loop=false&delayms=5000`,
          provider: 'google_docs',
        };
      }
      if (parsed.pathname.includes('/document/d/') || parsed.pathname.includes('/spreadsheets/d/')) {
        const cleanPath = parsed.pathname.replace(/\/(edit|view|copy|preview).*$/, '/preview');
        const finalPath = cleanPath.endsWith('/preview') ? cleanPath : `${parsed.pathname.replace(/\/$/, '')}/preview`;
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
      const finalPath = cleanPath.endsWith('/preview') ? cleanPath : `${parsed.pathname.replace(/\/$/, '')}/preview`;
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

function normalizeAgencyText(val: unknown): string {
  if (typeof val !== 'string') return '';
  return val
    .replace(/Drug Operations Administration/g, 'Drug Observation Agency')
    .replace(/DRUG OPERATIONS ADMINISTRATION/g, 'DRUG OBSERVATION AGENCY');
}

function getSiteConfig() {
  const row = db.prepare(`SELECT value, updated_by_name, updated_at FROM site_config WHERE key = 'main'`).get() as
    | { value: string; updated_by_name: string; updated_at: string }
    | undefined;
  const defaults = getDefaultSiteConfig();
  if (!row) return { ...defaults, updatedAt: null, updatedByName: '' };
  const stored = safeJsonParse<Record<string, unknown>>(row.value, {});

  const rawUnitInfo = { ...defaults.unitInfo, ...(stored.unitInfo as Record<string, unknown> || {}) };
  const unitInfo = {
    ...rawUnitInfo,
    unitName: normalizeAgencyText(rawUnitInfo.unitName),
    loginHeadline: normalizeAgencyText(rawUnitInfo.loginHeadline),
    loginDescription: normalizeAgencyText(rawUnitInfo.loginDescription),
    missionStatement: normalizeAgencyText(rawUnitInfo.missionStatement),
  };

  const storedNav = Array.isArray(stored.navigation)
    ? (stored.navigation as Array<Record<string, unknown>>)
    : defaults.navigation;
  const existingNavIds = new Set(storedNav.map((n) => String(n.id || '')));
  const mergedNavigation = [
    ...storedNav.map((n) => ({
      ...n,
      pageSubtitle: normalizeAgencyText(n.pageSubtitle),
    })),
    ...defaults.navigation.filter((d) => !existingNavIds.has(d.id)),
  ];

  const rawDash = { ...defaults.dashboard, ...(stored.dashboard as Record<string, unknown> || {}) };
  const rawPdf = { ...defaults.pdfTemplates, ...(stored.pdfTemplates as Record<string, unknown> || {}) } as Record<
    string,
    Record<string, unknown>
  >;
  const pdfTemplates = Object.fromEntries(
    Object.entries(rawPdf).map(([k, tpl]) => [
      k,
      {
        ...tpl,
        agencyLine: normalizeAgencyText(tpl.agencyLine),
        introText: normalizeAgencyText(tpl.introText),
      },
    ])
  );

  return {
    unitInfo,
    recruitment: { ...defaults.recruitment, ...(stored.recruitment as Record<string, unknown> || {}) },
    dashboard: rawDash,
    navigation: mergedNavigation,
    categories: { ...defaults.categories, ...(stored.categories as Record<string, unknown> || {}) },
    forms: { ...defaults.forms, ...(stored.forms as Record<string, unknown> || {}) },
    pdfTemplates,
    updatedAt: row.updated_at,
    updatedByName: row.updated_by_name,
  };
}

function logRegChange(params: {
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
    `INSERT INTO regulation_history (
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
    targetType: 'Règlement',
    targetLabel: params.targetLabel,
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
    destination: (_req, _file, cb) => cb(null, DOA_UPLOADS_DIR),
    filename: (_req, file, cb) => {
      const ext = ALLOWED_IMAGE_MIMES[file.mimetype] || '.jpg';
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_IMAGE_MIMES[file.mimetype]) cb(null, true);
    else cb(new Error('Format d’image non pris en charge (JPEG, PNG, WEBP ou GIF uniquement).'));
  },
});

const backupUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, DOA_BACKUPS_DIR),
    filename: (_req, _file, cb) => cb(null, `upload_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.db`),
  }),
  limits: { fileSize: 100 * 1024 * 1024 },
});

export function createDoaUploadsHandler() {
  return (req: Request, res: Response): void => {
    const rawName = path.basename(req.params.filename || '');
    if (!rawName || !/^[a-f0-9-]+\.(jpg|jpeg|png|webp|gif)$/i.test(rawName)) {
      res.status(404).end();
      return;
    }
    const resolved = path.resolve(DOA_UPLOADS_DIR, rawName);
    if (!resolved.startsWith(DOA_UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).end();
      return;
    }
    res.sendFile(resolved);
  };
}

export function createDoaApiRouter(uploadUrlPrefix = '/uploads'): express.Router {
  const api = express.Router();

  // ---------------------------------------------------------------------------
  // 1. AUTHENTICATION & BOOTSTRAP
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
        `SELECT u.*, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`
      )
      .get(tokenHash) as (DbUser & { expires_at: string }) | undefined;

    if (!row || new Date(row.expires_at).getTime() <= Date.now() || row.is_active !== 1) {
      res.json({ initialized, user: null });
      return;
    }
    res.json({ initialized, user: sanitizeUser(row) });
  });

  api.post('/auth/bootstrap', (req: Request, res: Response) => {
    const fullName = asString(req.body?.fullName, 120);
    const badgeNumber = asString(req.body?.badgeNumber, 40);
    const saspRank = asString(req.body?.saspRank, 80);
    const doaRole = asString(req.body?.doaRole, 80) || 'Direction État-major';
    const username = asString(req.body?.username, 60).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!fullName || !badgeNumber || !saspRank || !username || password.length < 8) {
      res.status(400).json({ error: 'Veuillez renseigner tous les champs requis (mot de passe de 8 caractères min.).' });
      return;
    }
    if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
      res.status(400).json({ error: 'Nom de code invalide (3–40 caractères: lettres, chiffres, . _ -).' });
      return;
    }

    const tx = db.transaction(() => {
      const existingCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
      if (existingCount > 0) return null;
      const now = new Date().toISOString();
      const info = db
        .prepare(
          `INSERT INTO users (
            username, password_hash, full_name, badge_number, sasp_rank, doa_role, duty_status,
            permission_level, avatar_url, must_change_password, is_active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'Hors service', 'staff', '', 0, 1, ?, ?)`
        )
        .run(username, hashPassword(password), fullName, badgeNumber, saspRank, doaRole, now, now);

      const userId = Number(info.lastInsertRowid);
      const created = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as DbUser;

      logAudit({
        actionType: 'Initialisation système',
        targetType: 'Compte',
        targetLabel: `${fullName} (${badgeNumber})`,
        details: 'Création du premier compte État-major SASP lors de l’initialisation du portail DOA.',
        authorId: userId,
        authorName: fullName,
        authorRole: 'staff',
      });
      return created;
    });

    const createdUser = tx();
    if (!createdUser) {
      res.status(403).json({ error: 'Le portail DOA est déjà initialisé.' });
      return;
    }

    const { token } = createSession(createdUser.id);
    setSessionCookie(res, token);
    res.status(201).json({ token, user: sanitizeUser(createdUser) });
  });

  api.post('/auth/login', (req: Request, res: Response) => {
    const username = asString(req.body?.username, 60).toLowerCase();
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
    if (token) deleteSession(token);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  api.post('/auth/change-password', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!currentPassword || newPassword.length < 8) {
      res.status(400).json({ error: 'Mot de passe actuel et nouveau mot de passe (8 car. min.) requis.' });
      return;
    }
    if (currentPassword === newPassword) {
      res.status(400).json({ error: 'Le nouveau mot de passe doit être différent de l’actuel.' });
      return;
    }
    const dbUser = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as DbUser | undefined;
    if (!dbUser || !verifyPassword(currentPassword, dbUser.password_hash)) {
      res.status(401).json({ error: 'Mot de passe actuel incorrect.' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?').run(
      hashPassword(newPassword),
      now,
      user.id
    );
    logAudit({
      actionType: 'Sécurité',
      targetType: 'Compte',
      targetLabel: `${user.fullName} (${user.badgeNumber})`,
      details: 'Changement de mot de passe effectué par l’utilisateur.',
      authorId: user.id,
      authorName: user.fullName,
      authorRole: user.permissionLevel,
    });
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as DbUser;
    res.json({ user: sanitizeUser(updated) });
  });

  // ---------------------------------------------------------------------------
  // 2. UPLOADS
  // ---------------------------------------------------------------------------
  api.post('/upload', requireAuth, requirePasswordChanged, (req: AuthenticatedRequest, res: Response) => {
    upload.single('image')(req, res, (err: unknown) => {
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur lors du téléversement.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Aucun fichier image fourni.' });
        return;
      }
      res.status(201).json({ url: `${uploadUrlPrefix}/${req.file.filename}` });
    });
  });

  // ---------------------------------------------------------------------------
  // 3. SITE CONFIGURATION (100% Editable by Supervision without touching code)
  // ---------------------------------------------------------------------------
  api.get('/config/public', (_req: Request, res: Response) => {
    const cfg = getSiteConfig();
    res.json({
      unitInfo: cfg.unitInfo,
      recruitment: cfg.recruitment,
      allowPublicRecruitment: Boolean((cfg.recruitment as { allowPublicRecruitment?: boolean }).allowPublicRecruitment ?? true),
    });
  });

  api.get('/config', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    res.json(getSiteConfig());
  });

  api.put(
    '/config',
    requireAuth,
    requireRoles(SUPERVISION_ROLES),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const current = getSiteConfig();
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

      const nextConfig = {
        unitInfo: body.unitInfo && typeof body.unitInfo === 'object' ? body.unitInfo : current.unitInfo,
        recruitment: body.recruitment && typeof body.recruitment === 'object' ? body.recruitment : current.recruitment,
        dashboard: body.dashboard && typeof body.dashboard === 'object' ? body.dashboard : current.dashboard,
        navigation: Array.isArray(body.navigation) ? body.navigation : current.navigation,
        categories: body.categories && typeof body.categories === 'object' ? body.categories : current.categories,
        forms: body.forms && typeof body.forms === 'object' ? body.forms : current.forms,
        pdfTemplates: body.pdfTemplates && typeof body.pdfTemplates === 'object' ? body.pdfTemplates : current.pdfTemplates,
      };

      const now = new Date().toISOString();
      db.prepare('INSERT OR REPLACE INTO site_config (key, value, updated_by_name, updated_at) VALUES (?, ?, ?, ?)').run(
        'main',
        JSON.stringify(nextConfig),
        actor.fullName,
        now
      );

      const sectionChanged = asString(body.changeSectionLabel, 120) || 'Configuration générale DOA';
      logAudit({
        actionType: 'Personnalisation du site',
        targetType: 'Configuration',
        targetLabel: sectionChanged,
        details: `Configuration « ${sectionChanged} » modifiée par ${actor.fullName}.`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.json(getSiteConfig());
    }
  );

  // ---------------------------------------------------------------------------
  // 4. CUSTOM PAGES / RUBRIQUES (Added & managed by Supervision)
  // ---------------------------------------------------------------------------
  api.get('/custom-pages', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    const rows = db.prepare('SELECT * FROM custom_pages ORDER BY sort_order ASC, id ASC').all() as Array<
      Record<string, unknown>
    >;
    res.json(
      rows.map((r) => {
        const parsed = parseEmbedUrl(r.embed_url);
        return {
          ...r,
          is_visible: r.is_visible === 1,
          embed_preview_url: parsed.previewUrl,
          embed_provider: parsed.provider,
        };
      })
    );
  });

  api.post(
    '/custom-pages',
    requireAuth,
    requireRoles(SUPERVISION_ROLES),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const title = asString(req.body?.title, 160);
      const subtitle = asString(req.body?.subtitle, 300);
      const description = asString(req.body?.description, 2000);
      const category = asString(req.body?.category, 80) || 'Général';
      const content = asString(req.body?.content, 20000);
      const embedParsed = parseEmbedUrl(req.body?.embedUrl);
      const isVisible = req.body?.isVisible !== false ? 1 : 0;

      if (!title) {
        res.status(400).json({ error: 'Le titre de la rubrique est obligatoire.' });
        return;
      }
      if (!embedParsed.valid) {
        res.status(400).json({ error: 'Lien intégré Canva ou Google Docs invalide (https:// requis).' });
        return;
      }

      const maxOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM custom_pages').get() as { m: number }).m;
      const slug =
        title
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || `page-${Date.now()}`;
      const now = new Date().toISOString();

      const info = db
        .prepare(
          `INSERT INTO custom_pages (slug, title, subtitle, description, category, content, embed_url, sort_order, is_visible, created_by, updated_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(slug, title, subtitle, description, category, content, embedParsed.cleanUrl, maxOrder + 1, isVisible, actor.fullName, actor.fullName, now, now);

      logAudit({
        actionType: 'Création de rubrique',
        targetType: 'Configuration',
        targetLabel: title,
        details: `Rubrique personnalisée « ${title} » créée.`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.status(201).json({ id: Number(info.lastInsertRowid) });
    }
  );

  api.put(
    '/custom-pages/:id',
    requireAuth,
    requireRoles(SUPERVISION_ROLES),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM custom_pages WHERE id = ?').get(id) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Rubrique introuvable.' });
        return;
      }
      const title = req.body?.title !== undefined ? asString(req.body.title, 160) : String(existing.title);
      const subtitle = req.body?.subtitle !== undefined ? asString(req.body.subtitle, 300) : String(existing.subtitle);
      const description =
        req.body?.description !== undefined ? asString(req.body.description, 2000) : String(existing.description);
      const category = req.body?.category !== undefined ? asString(req.body.category, 80) : String(existing.category);
      const content = req.body?.content !== undefined ? asString(req.body.content, 20000) : String(existing.content);
      const embedRaw = req.body?.embedUrl !== undefined ? req.body.embedUrl : existing.embed_url;
      const embedParsed = parseEmbedUrl(embedRaw);
      const isVisible =
        typeof req.body?.isVisible === 'boolean' ? (req.body.isVisible ? 1 : 0) : Number(existing.is_visible);

      if (!title || !embedParsed.valid) {
        res.status(400).json({ error: 'Titre ou lien intégré invalide.' });
        return;
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE custom_pages SET title = ?, subtitle = ?, description = ?, category = ?, content = ?, embed_url = ?, is_visible = ?, updated_by = ?, updated_at = ?
         WHERE id = ?`
      ).run(title, subtitle, description, category, content, embedParsed.cleanUrl, isVisible, actor.fullName, now, id);

      logAudit({
        actionType: 'Modification de rubrique',
        targetType: 'Configuration',
        targetLabel: title,
        details: `Rubrique personnalisée « ${title} » mise à jour.`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });
      res.json({ ok: true });
    }
  );

  api.delete(
    '/custom-pages/:id',
    requireAuth,
    requireRoles(SUPERVISION_ROLES),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT title FROM custom_pages WHERE id = ?').get(id) as { title: string } | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Rubrique introuvable.' });
        return;
      }
      db.prepare('DELETE FROM custom_pages WHERE id = ?').run(id);
      logAudit({
        actionType: 'Suppression de rubrique',
        targetType: 'Configuration',
        targetLabel: existing.title,
        details: `Rubrique personnalisée « ${existing.title} » supprimée.`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });
      res.json({ ok: true });
    }
  );

  // ---------------------------------------------------------------------------
  // 5. DASHBOARD
  // ---------------------------------------------------------------------------
  api.get('/dashboard', requireAuth, requirePasswordChanged, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const totalAgents = (db.prepare('SELECT COUNT(*) as c FROM users WHERE is_active = 1').get() as { c: number }).c;

    const onDutyAgents = db
      .prepare(
        `SELECT u.id, u.full_name, u.badge_number, u.sasp_rank, u.doa_role, u.duty_status, u.avatar_url,
                COALESCE(d.start_time, u.updated_at) as start_time
         FROM users u
         LEFT JOIN duty_logs d ON d.user_id = u.id AND d.end_time IS NULL
         WHERE u.is_active = 1 AND (d.id IS NOT NULL OR u.duty_status IN ('En service', 'En mission'))
         ORDER BY start_time ASC`
      )
      .all();

    const informantsCount = (db.prepare('SELECT COUNT(*) as c FROM informants').get() as { c: number }).c;
    const wantedActiveCount = (
      db.prepare(`SELECT COUNT(*) as c FROM wanted_notices WHERE status IN ('Actif', 'En cours')`).get() as { c: number }
    ).c;
    const seizuresCount = (db.prepare('SELECT COUNT(*) as c FROM seizures').get() as { c: number }).c;

    // Count open investigation cases accessible to this user
    const allOpenCases = db
      .prepare(
        `SELECT id, confidentiality_level, allowed_user_ids, created_by_id
         FROM investigation_cases WHERE status NOT IN ('Clôturé', 'Archivé')`
      )
      .all() as Array<{
      id: number;
      confidentiality_level: string;
      allowed_user_ids: string;
      created_by_id: number | null;
    }>;
    const openCasesCount = allOpenCases.filter((c) =>
      canAccessInvestigationCase(user, {
        confidentiality_level: c.confidentiality_level,
        allowed_user_ids: safeJsonParse<number[]>(c.allowed_user_ids, []),
        created_by_id: c.created_by_id,
      })
    ).length;

    const pinnedAnnouncements = (
      db.prepare('SELECT * FROM announcements WHERE is_pinned = 1 ORDER BY created_at DESC LIMIT 5').all() as Array<
        Record<string, unknown>
      >
    ).map((a) => ({ ...a, is_pinned: a.is_pinned === 1 }));

    const recentAnnouncements = (
      db.prepare('SELECT * FROM announcements ORDER BY created_at DESC LIMIT 5').all() as Array<Record<string, unknown>>
    ).map((a) => ({ ...a, is_pinned: a.is_pinned === 1 }));

    const myActiveShift = db
      .prepare('SELECT * FROM duty_logs WHERE user_id = ? AND end_time IS NULL LIMIT 1')
      .get(user.id);

    const myTotalRow = db
      .prepare('SELECT COALESCE(SUM(duration_seconds), 0) as total FROM duty_logs WHERE user_id = ? AND end_time IS NOT NULL')
      .get(user.id) as { total: number };

    const recentChanges = SUPERVISION_ROLES.includes(user.permissionLevel)
      ? db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 8').all()
      : db
          .prepare(
            `SELECT id, action_type, target_type, target_label, details, author_name, created_at
             FROM audit_logs
             WHERE target_type IN ('Annonce', 'Règlement', 'Carte', 'Indicateur', 'Avis de recherche', 'Saisie')
             ORDER BY created_at DESC LIMIT 6`
          )
          .all();

    res.json({
      stats: {
        totalAgents,
        onDutyCount: onDutyAgents.length,
        informantsCount,
        wantedActiveCount,
        seizuresCount,
        openCasesCount,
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
  // 6. ACCOUNTS & PERMISSIONS (État-major SASP)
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

    res.json(rows.map((u) => ({ ...sanitizeUser(u), totalSeconds: totalsMap.get(u.id) || 0 })));
  });

  api.post(
    '/users/generate-credentials',
    requireAuth,
    requireRoles(SUPERVISION_ROLES),
    (req: AuthenticatedRequest, res: Response) => {
      const fullName = asString(req.body?.fullName, 120);
      const badgeNumber = asString(req.body?.badgeNumber, 40);
      const cleanParts = fullName
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean);

      let base = 'agent.doa';
      if (cleanParts.length >= 2) base = `${cleanParts[0]![0]}.${cleanParts[cleanParts.length - 1]}`;
      else if (cleanParts.length === 1) base = cleanParts[0]!;

      const cleanBadge = badgeNumber.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      let candidate = (cleanBadge ? `${base}.${cleanBadge}` : base).slice(0, 32);
      let suffix = 1;
      while (db.prepare('SELECT 1 FROM users WHERE username = ?').get(candidate)) {
        candidate = `${base.slice(0, 24)}.${suffix}`;
        suffix += 1;
      }

      const words = ['Doa', 'Sasp', 'Narco', 'Delta', 'Eagle', 'Watch'];
      const symbols = ['!', '#', '@'];
      const tempPassword = `${words[crypto.randomInt(0, words.length)]!}-${crypto.randomInt(1000, 9999)}${
        symbols[crypto.randomInt(0, symbols.length)]!
      }`;
      res.json({ username: candidate, password: tempPassword });
    }
  );

  api.post('/users', requireAuth, requireRoles(['staff']), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const fullName = asString(req.body?.fullName, 120);
    const badgeNumber = asString(req.body?.badgeNumber, 40);
    const saspRank = asString(req.body?.saspRank, 80);
    const doaRole = asString(req.body?.doaRole, 80);
    const username = asString(req.body?.username, 60).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const permissionLevel = req.body?.permissionLevel as PermissionLevel;

    if (!fullName || !badgeNumber || !saspRank || !username || password.length < 6) {
      res.status(400).json({ error: 'Nom complet, matricule, grade SASP, nom de code et mot de passe (6 car. min.) requis.' });
      return;
    }
    if (!VALID_PERMISSIONS.includes(permissionLevel)) {
      res.status(400).json({ error: 'Niveau de permission DOA invalide.' });
      return;
    }
    if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
      res.status(400).json({ error: 'Nom de code invalide (3–40 caractères alphanumériques, . _ -).' });
      return;
    }
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) {
      res.status(409).json({ error: 'Ce nom de code est déjà attribué.' });
      return;
    }

    const now = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO users (
          username, password_hash, full_name, badge_number, sasp_rank, doa_role, duty_status,
          permission_level, avatar_url, must_change_password, is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'Hors service', ?, '', 1, 1, ?, ?)`
      )
      .run(username, hashPassword(password), fullName, badgeNumber, saspRank, doaRole, permissionLevel, now, now);

    const created = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid)) as DbUser;

    logAudit({
      actionType: 'Création de compte',
      targetType: 'Compte',
      targetLabel: `${fullName} (${badgeNumber})`,
      details: `Compte DOA créé (@${username}) — Grade SASP: ${saspRank}, Permission: ${permissionLevel}.`,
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

    const fullName = asString(req.body?.fullName ?? existing.full_name, 120);
    const badgeNumber = asString(req.body?.badgeNumber ?? existing.badge_number, 40);
    const saspRank = asString(req.body?.saspRank ?? existing.sasp_rank, 80);
    const doaRole = typeof req.body?.doaRole === 'string' ? req.body.doaRole.trim().slice(0, 80) : existing.doa_role;
    const dutyStatus =
      typeof req.body?.dutyStatus === 'string' && VALID_DUTY_STATUSES.includes(req.body.dutyStatus)
        ? req.body.dutyStatus
        : existing.duty_status;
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

    if (existing.permission_level === 'staff' && (permissionLevel !== 'staff' || isActive === 0)) {
      const otherStaffCount = (
        db
          .prepare(`SELECT COUNT(*) as c FROM users WHERE permission_level = 'staff' AND is_active = 1 AND id != ?`)
          .get(targetId) as { c: number }
      ).c;
      if (otherStaffCount === 0) {
        res.status(400).json({ error: 'Impossible de rétrograder ou désactiver le dernier compte État-major SASP actif.' });
        return;
      }
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE users SET full_name = ?, badge_number = ?, sasp_rank = ?, doa_role = ?, duty_status = ?,
       permission_level = ?, is_active = ?, avatar_url = ?, updated_at = ? WHERE id = ?`
    ).run(fullName, badgeNumber, saspRank, doaRole, dutyStatus, permissionLevel, isActive, avatarUrl, now, targetId);

    if (isActive === 0) deleteUserSessions(targetId);

    const changes: string[] = [];
    if (existing.sasp_rank !== saspRank) changes.push(`Grade SASP: ${existing.sasp_rank} -> ${saspRank}`);
    if (existing.permission_level !== permissionLevel)
      changes.push(`Permission: ${existing.permission_level} -> ${permissionLevel}`);
    if (existing.is_active !== isActive) changes.push(isActive === 1 ? 'Compte réactivé' : 'Compte désactivé');
    if (existing.doa_role !== doaRole) changes.push(`Fonction DOA: ${doaRole || 'Aucune'}`);

    logAudit({
      actionType: existing.permission_level !== permissionLevel ? 'Modification de permissions' : 'Modification de compte',
      targetType: 'Compte',
      targetLabel: `${fullName} (${badgeNumber})`,
      details: changes.length > 0 ? changes.join(' · ') : 'Mise à jour du profil.',
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUser;
    res.json({ user: sanitizeUser(updated) });
  });

  api.post('/users/:id/reset-password', requireAuth, requireRoles(['staff']), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const targetId = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUser | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Utilisateur introuvable.' });
      return;
    }
    const customPwd = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    const tempPassword = customPwd.length >= 6 ? customPwd : `Doa-${crypto.randomInt(1000, 9999)}!`;
    const now = new Date().toISOString();
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1, updated_at = ? WHERE id = ?').run(
      hashPassword(tempPassword),
      now,
      targetId
    );
    deleteUserSessions(targetId);
    logAudit({
      actionType: 'Réinitialisation mot de passe',
      targetType: 'Compte',
      targetLabel: `${existing.full_name} (${existing.badge_number})`,
      details: 'Mot de passe réinitialisé par l’état-major (changement obligatoire).',
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });
    res.json({ temporaryPassword: tempPassword });
  });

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
        db.prepare(`SELECT COUNT(*) as c FROM users WHERE permission_level = 'staff' AND is_active = 1 AND id != ?`).get(targetId) as {
          c: number;
        }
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
  // 7. AGENTS DIRECTORY & DUTY HOURS
  // ---------------------------------------------------------------------------
  api.get('/agents', requireAuth, requirePasswordChanged, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const includeInactive =
      req.query.includeInactive === 'true' && SUPERVISION_ROLES.includes(actor.permissionLevel);
    const users = (
      includeInactive
        ? db.prepare('SELECT * FROM users ORDER BY is_active DESC, full_name ASC').all()
        : db.prepare('SELECT * FROM users WHERE is_active = 1 ORDER BY full_name ASC').all()
    ) as DbUser[];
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
        isOnDuty: activeMap.has(u.id) || u.duty_status === 'En service' || u.duty_status === 'En mission',
        activeShiftStart: activeMap.get(u.id) || null,
      }))
    );
  });

  api.post(
    '/agents',
    requireAuth,
    requireRoles(SUPERVISION_ROLES),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const fullName = asString(req.body?.fullName, 120);
      const badgeNumber = asString(req.body?.badgeNumber, 40);
      const saspRank = asString(req.body?.saspRank, 80);
      const doaRole = asString(req.body?.doaRole, 80) || 'Agent opérationnel';
      const username = asString(req.body?.username, 60).toLowerCase();
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const avatarUrl =
        typeof req.body?.avatarUrl === 'string' && isSafeHttpUrl(req.body.avatarUrl) ? req.body.avatarUrl.trim() : '';
      const requestedPermission = (req.body?.permissionLevel ?? 'agent') as PermissionLevel;

      if (!fullName || !badgeNumber || !saspRank || !username || password.length < 6) {
        res
          .status(400)
          .json({ error: 'Identité, matricule, grade SASP, nom de code et mot de passe (6 car. min.) requis.' });
        return;
      }
      if (!VALID_PERMISSIONS.includes(requestedPermission)) {
        res.status(400).json({ error: 'Niveau de permission invalide.' });
        return;
      }
      if (actor.permissionLevel !== 'staff' && requestedPermission !== 'agent') {
        res.status(403).json({
          error: 'Seul l’État-major SASP peut attribuer un niveau de permission supérieur à Agent DOA.',
        });
        return;
      }
      if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
        res.status(400).json({ error: 'Nom de code invalide (3–40 caractères alphanumériques, . _ -).' });
        return;
      }
      if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) {
        res.status(409).json({ error: 'Ce nom de code est déjà utilisé.' });
        return;
      }

      const now = new Date().toISOString();
      const info = db
        .prepare(
          `INSERT INTO users (
            username, password_hash, full_name, badge_number, sasp_rank, doa_role, duty_status,
            permission_level, avatar_url, must_change_password, is_active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'Hors service', ?, ?, 1, 1, ?, ?)`
        )
        .run(username, hashPassword(password), fullName, badgeNumber, saspRank, doaRole, requestedPermission, avatarUrl, now, now);

      const created = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid)) as DbUser;

      logAudit({
        actionType: 'Création fiche agent',
        targetType: 'Agent',
        targetLabel: `${fullName} (${badgeNumber})`,
        details: `Agent intégré à l’annuaire DOA (@${username}) — Grade SASP: ${saspRank}, Fonction: ${doaRole}.`,
        authorId: actor.id,
        authorName: actor.fullName,
        authorRole: actor.permissionLevel,
      });

      res.status(201).json({ user: sanitizeUser(created) });
    }
  );

  api.patch(
    '/agents/:id',
    requireAuth,
    requireRoles(SUPERVISION_ROLES),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.user!;
      const targetId = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUser | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Agent introuvable.' });
        return;
      }
      if (existing.permission_level === 'staff' && actor.permissionLevel !== 'staff') {
        res.status(403).json({ error: 'Seul l’État-major SASP peut modifier une fiche État-major.' });
        return;
      }

      const fullName = asString(req.body?.fullName ?? existing.full_name, 120);
      const badgeNumber = asString(req.body?.badgeNumber ?? existing.badge_number, 40);
      const saspRank = asString(req.body?.saspRank ?? existing.sasp_rank, 80);
      const doaRole = typeof req.body?.doaRole === 'string' ? req.body.doaRole.trim().slice(0, 80) : existing.doa_role;
      const dutyStatus =
        typeof req.body?.dutyStatus === 'string' && VALID_DUTY_STATUSES.includes(req.body.dutyStatus)
          ? req.body.dutyStatus
          : existing.duty_status;
      const isActive = typeof req.body?.isActive === 'boolean' ? (req.body.isActive ? 1 : 0) : existing.is_active;
      const avatarUrl =
        typeof req.body?.avatarUrl === 'string' && isSafeHttpUrl(req.body.avatarUrl)
          ? req.body.avatarUrl.trim()
          : existing.avatar_url;

      if (!fullName || !badgeNumber || !saspRank) {
        res.status(400).json({ error: 'Nom, matricule et grade SASP requis.' });
        return;
      }

      if (existing.permission_level === 'staff' && isActive === 0) {
        const otherStaffCount = (
          db
            .prepare(`SELECT COUNT(*) as c FROM users WHERE permission_level = 'staff' AND is_active = 1 AND id != ?`)
            .get(targetId) as { c: number }
        ).c;
        if (otherStaffCount === 0) {
          res.status(400).json({ error: 'Impossible de désactiver le dernier compte État-major SASP actif.' });
          return;
        }
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE users SET full_name = ?, badge_number = ?, sasp_rank = ?, doa_role = ?, duty_status = ?, is_active = ?, avatar_url = ?, updated_at = ?
         WHERE id = ?`
      ).run(fullName, badgeNumber, saspRank, doaRole, dutyStatus, isActive, avatarUrl, now, targetId);

      if (isActive === 0) deleteUserSessions(targetId);

      logAudit({
        actionType: 'Mise à jour fiche agent',
        targetType: 'Agent',
        targetLabel: `${fullName} (${badgeNumber})`,
        details: `Fiche agent mise à jour (Grade: ${saspRank}, Fonction: ${doaRole || 'Aucune'}, Statut: ${dutyStatus}, Compte: ${isActive === 1 ? 'Actif' : 'Inactif'}).`,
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
    const notes = asString(req.body?.notes, 300);

    const tx = db.transaction(() => {
      const open = db.prepare('SELECT id FROM duty_logs WHERE user_id = ? AND end_time IS NULL LIMIT 1').get(user.id);
      if (open) return null;
      const now = new Date().toISOString();
      const info = db
        .prepare('INSERT INTO duty_logs (user_id, start_time, end_time, duration_seconds, notes, created_at) VALUES (?, ?, NULL, 0, ?, ?)')
        .run(user.id, now, notes, now);
      db.prepare(`UPDATE users SET duty_status = 'En service', updated_at = ? WHERE id = ?`).run(now, user.id);
      return db.prepare('SELECT * FROM duty_logs WHERE id = ?').get(Number(info.lastInsertRowid));
    });

    const shift = tx();
    if (!shift) {
      res.status(409).json({ error: 'Une prise de service est déjà en cours.' });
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
      res.status(400).json({ error: 'Aucune prise de service active.' });
      return;
    }
    const endMs = Date.now();
    const startMs = new Date(open.start_time).getTime();
    const durationSeconds = Math.max(0, Math.floor((endMs - startMs) / 1000));
    const endTime = new Date(endMs).toISOString();

    db.transaction(() => {
      db.prepare('UPDATE duty_logs SET end_time = ?, duration_seconds = ?, notes = ? WHERE id = ?').run(
        endTime,
        durationSeconds,
        notes !== null ? notes : open.notes,
        open.id
      );
      db.prepare(`UPDATE users SET duty_status = 'Hors service', updated_at = ? WHERE id = ?`).run(endTime, user.id);
    })();
    res.json({ shift: db.prepare('SELECT * FROM duty_logs WHERE id = ?').get(open.id) });
  });

  api.get('/duty/logs', requireAuth, requirePasswordChanged, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const canViewAll = SUPERVISION_ROLES.includes(user.permissionLevel);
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
      conditions.push('d.start_time >= ?');
      params.push(new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString());
    } else if (period === 'month') {
      conditions.push('d.start_time >= ?');
      params.push(new Date(now.getFullYear(), now.getMonth(), 1).toISOString());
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
         FROM duty_logs d JOIN users u ON u.id = d.user_id ${whereClause} ORDER BY d.start_time DESC LIMIT 250`
      )
      .all(...params);

    const corrections = db
      .prepare(
        `SELECT c.*, u.full_name as target_name, u.badge_number as target_badge
         FROM duty_corrections c JOIN users u ON u.id = c.target_user_id
         ${!canViewAll ? 'WHERE c.target_user_id = ?' : ''}
         ORDER BY c.created_at DESC LIMIT 100`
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
        `SELECT u.id, u.full_name, u.badge_number, u.sasp_rank, u.doa_role, u.avatar_url,
                COALESCE(SUM(CASE WHEN d.end_time IS NOT NULL ${dateFilter} THEN d.duration_seconds ELSE 0 END), 0) as total_seconds,
                COUNT(CASE WHEN d.end_time IS NOT NULL ${dateFilter} THEN 1 END) as shift_count
         FROM users u LEFT JOIN duty_logs d ON d.user_id = u.id
         WHERE u.is_active = 1 GROUP BY u.id ORDER BY total_seconds DESC, u.full_name ASC`
      )
      .all(...params, ...params);
    res.json(rows);
  });

  api.post('/duty/logs/:id/correct', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const logId = Number(req.params.id);
    const newStartRaw = asString(req.body?.newStartTime, 60);
    const newEndRaw = asString(req.body?.newEndTime, 60);
    const reason = asString(req.body?.reason, 500);
    if (!newStartRaw || !newEndRaw || !reason) {
      res.status(400).json({ error: 'Heures et motif de correction obligatoires.' });
      return;
    }
    const startMs = new Date(newStartRaw).getTime();
    const endMs = new Date(newEndRaw).getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
      res.status(400).json({ error: 'Plage horaire invalide.' });
      return;
    }
    const existing = db
      .prepare('SELECT d.*, u.full_name, u.badge_number FROM duty_logs d JOIN users u ON u.id = d.user_id WHERE d.id = ?')
      .get(logId) as { id: number; user_id: number; start_time: string; end_time: string | null; duration_seconds: number; full_name: string; badge_number: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Vacation introuvable.' });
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
      ).run(logId, existing.user_id, actor.id, actor.fullName, existing.start_time, existing.end_time, existing.duration_seconds, newStartIso, newEndIso, newDuration, reason, now);

      db.prepare('UPDATE duty_logs SET start_time = ?, end_time = ?, duration_seconds = ? WHERE id = ?').run(newStartIso, newEndIso, newDuration, logId);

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
  });

  // ---------------------------------------------------------------------------
  // 8. RÈGLEMENT DOA (Sections, Chapters, Articles & History)
  // ---------------------------------------------------------------------------
  api.get('/regulations', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    const sections = db.prepare('SELECT * FROM regulation_sections ORDER BY sort_order ASC, id ASC').all() as Array<Record<string, unknown>>;
    const chapters = db.prepare('SELECT * FROM regulation_chapters ORDER BY sort_order ASC, id ASC').all() as Array<Record<string, unknown>>;
    const articles = db.prepare('SELECT * FROM regulation_articles ORDER BY sort_order ASC, id ASC').all() as Array<Record<string, unknown>>;

    const articlesByChapter = new Map<number, Array<Record<string, unknown>>>();
    for (const art of articles) {
      const chId = Number(art.chapter_id);
      const parsed = parseEmbedUrl(art.embed_url);
      const list = articlesByChapter.get(chId) || [];
      list.push({ ...art, embed_preview_url: parsed.previewUrl, embed_provider: parsed.provider });
      articlesByChapter.set(chId, list);
    }

    const chaptersBySection = new Map<number, Array<Record<string, unknown>>>();
    for (const ch of chapters) {
      const secId = Number(ch.section_id);
      const list = chaptersBySection.get(secId) || [];
      list.push({ ...ch, articles: articlesByChapter.get(Number(ch.id)) || [] });
      chaptersBySection.set(secId, list);
    }

    const tree = sections.map((sec) => {
      const parsed = parseEmbedUrl(sec.embed_url);
      return {
        ...sec,
        embed_preview_url: parsed.previewUrl,
        embed_provider: parsed.provider,
        chapters: chaptersBySection.get(Number(sec.id)) || [],
      };
    });

    res.json({ sections: tree });
  });

  api.get('/regulations/history', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    res.json(db.prepare('SELECT * FROM regulation_history ORDER BY created_at DESC, id DESC LIMIT 200').all());
  });

  api.post('/regulations/sections', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const title = asString(req.body?.title, 160);
    const subtitle = asString(req.body?.subtitle, 300);
    const description = asString(req.body?.description, 3000);
    const sectionType = req.body?.sectionType === 'presentation' ? 'presentation' : 'regulation';
    const embedParsed = parseEmbedUrl(req.body?.embedUrl);
    if (!title) {
      res.status(400).json({ error: 'Le titre de la section est obligatoire.' });
      return;
    }
    if (!embedParsed.valid) {
      res.status(400).json({ error: 'URL Canva ou Google Docs invalide.' });
      return;
    }
    const maxOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM regulation_sections').get() as { m: number }).m;
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `sec-${Date.now()}`;
    const now = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO regulation_sections (slug, title, section_type, subtitle, description, embed_url, sort_order, updated_by_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(slug, title, sectionType, subtitle, description, embedParsed.cleanUrl, maxOrder + 1, actor.fullName, now, now);
    const id = Number(info.lastInsertRowid);
    logRegChange({ sectionId: id, actionType: 'Création', targetType: 'Section', targetLabel: title, details: `Section « ${title} » ajoutée au règlement.`, authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.status(201).json({ id });
  });

  api.put('/regulations/sections/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM regulation_sections WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Section introuvable.' });
      return;
    }
    const title = req.body?.title !== undefined ? asString(req.body.title, 160) : String(existing.title);
    const subtitle = req.body?.subtitle !== undefined ? asString(req.body.subtitle, 300) : String(existing.subtitle);
    const description = req.body?.description !== undefined ? asString(req.body.description, 3000) : String(existing.description);
    const embedRaw = req.body?.embedUrl !== undefined ? req.body.embedUrl : existing.embed_url;
    const embedParsed = parseEmbedUrl(embedRaw);
    if (!title || !embedParsed.valid) {
      res.status(400).json({ error: 'Titre ou lien invalide.' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare('UPDATE regulation_sections SET title = ?, subtitle = ?, description = ?, embed_url = ?, updated_by_name = ?, updated_at = ? WHERE id = ?').run(
      title,
      subtitle,
      description,
      embedParsed.cleanUrl,
      actor.fullName,
      now,
      id
    );
    logRegChange({ sectionId: id, actionType: 'Modification', targetType: 'Section', targetLabel: title, details: `Section « ${title} » modifiée.`, authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.json({ ok: true });
  });

  api.post('/regulations/sections/reorder', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const orderedIds = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds.map(Number) : [];
    const stmt = db.prepare('UPDATE regulation_sections SET sort_order = ? WHERE id = ?');
    db.transaction(() => orderedIds.forEach((id: number, idx: number) => Number.isFinite(id) && stmt.run(idx + 1, id)))();
    res.json({ ok: true });
  });

  api.delete('/regulations/sections/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT title FROM regulation_sections WHERE id = ?').get(id) as { title: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Section introuvable.' });
      return;
    }
    db.prepare('DELETE FROM regulation_sections WHERE id = ?').run(id);
    logRegChange({ sectionId: null, actionType: 'Suppression', targetType: 'Section', targetLabel: existing.title, details: `Section « ${existing.title} » supprimée.`, authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.json({ ok: true });
  });

  api.post('/regulations/chapters', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const sectionId = Number(req.body?.sectionId);
    const title = asString(req.body?.title, 180);
    const category = asString(req.body?.category, 80);
    const subtitle = asString(req.body?.subtitle, 300);
    const description = asString(req.body?.description, 2000);
    if (!Number.isFinite(sectionId) || !title) {
      res.status(400).json({ error: 'Section et titre du chapitre requis.' });
      return;
    }
    const maxOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM regulation_chapters WHERE section_id = ?').get(sectionId) as { m: number }).m;
    const now = new Date().toISOString();
    const info = db
      .prepare('INSERT INTO regulation_chapters (section_id, title, category, subtitle, description, sort_order, updated_by_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(sectionId, title, category, subtitle, description, maxOrder + 1, actor.fullName, now, now);
    logRegChange({ sectionId, actionType: 'Création', targetType: 'Chapitre', targetLabel: title, details: `Chapitre « ${title} » (${category}) ajouté.`, authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  api.put('/regulations/chapters/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM regulation_chapters WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Chapitre introuvable.' });
      return;
    }
    const title = req.body?.title !== undefined ? asString(req.body.title, 180) : String(existing.title);
    const category = req.body?.category !== undefined ? asString(req.body.category, 80) : String(existing.category);
    const subtitle = req.body?.subtitle !== undefined ? asString(req.body.subtitle, 300) : String(existing.subtitle);
    const description = req.body?.description !== undefined ? asString(req.body.description, 2000) : String(existing.description);
    if (!title) {
      res.status(400).json({ error: 'Titre obligatoire.' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare('UPDATE regulation_chapters SET title = ?, category = ?, subtitle = ?, description = ?, updated_by_name = ?, updated_at = ? WHERE id = ?').run(
      title,
      category,
      subtitle,
      description,
      actor.fullName,
      now,
      id
    );
    logRegChange({ sectionId: Number(existing.section_id), actionType: 'Modification', targetType: 'Chapitre', targetLabel: title, details: `Chapitre « ${title} » mis à jour.`, authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.json({ ok: true });
  });

  api.post('/regulations/chapters/reorder', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const orderedIds = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds.map(Number) : [];
    const stmt = db.prepare('UPDATE regulation_chapters SET sort_order = ? WHERE id = ?');
    db.transaction(() => orderedIds.forEach((id: number, idx: number) => Number.isFinite(id) && stmt.run(idx + 1, id)))();
    res.json({ ok: true });
  });

  api.delete('/regulations/chapters/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT section_id, title FROM regulation_chapters WHERE id = ?').get(id) as { section_id: number; title: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Chapitre introuvable.' });
      return;
    }
    db.prepare('DELETE FROM regulation_chapters WHERE id = ?').run(id);
    logRegChange({ sectionId: existing.section_id, actionType: 'Suppression', targetType: 'Chapitre', targetLabel: existing.title, details: `Chapitre « ${existing.title} » supprimé.`, authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.json({ ok: true });
  });

  api.post('/regulations/articles', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const chapterId = Number(req.body?.chapterId);
    const chapter = db.prepare('SELECT section_id, title FROM regulation_chapters WHERE id = ?').get(chapterId) as { section_id: number; title: string } | undefined;
    if (!chapter) {
      res.status(404).json({ error: 'Chapitre introuvable.' });
      return;
    }
    const title = asString(req.body?.title, 200);
    const subtitle = asString(req.body?.subtitle, 300);
    const category = asString(req.body?.category, 80);
    const content = asString(req.body?.content, 15000);
    const embedParsed = parseEmbedUrl(req.body?.embedUrl);
    if (!title || (!content && !embedParsed.cleanUrl) || !embedParsed.valid) {
      res.status(400).json({ error: 'Titre et contenu (ou lien intégré valide) obligatoires.' });
      return;
    }
    const maxOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM regulation_articles WHERE chapter_id = ?').get(chapterId) as { m: number }).m;
    const now = new Date().toISOString();
    const info = db
      .prepare('INSERT INTO regulation_articles (chapter_id, title, subtitle, category, content, embed_url, sort_order, updated_by_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(chapterId, title, subtitle, category, content, embedParsed.cleanUrl, maxOrder + 1, actor.fullName, now, now);
    logRegChange({ sectionId: chapter.section_id, actionType: 'Création', targetType: 'Article', targetLabel: `${chapter.title} > ${title}`, details: `Article « ${title} » ajouté.`, authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  api.put('/regulations/articles/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT a.*, c.title as chapter_title, c.section_id FROM regulation_articles a JOIN regulation_chapters c ON c.id = a.chapter_id WHERE a.id = ?')
      .get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Article introuvable.' });
      return;
    }
    const title = req.body?.title !== undefined ? asString(req.body.title, 200) : String(existing.title);
    const subtitle = req.body?.subtitle !== undefined ? asString(req.body.subtitle, 300) : String(existing.subtitle);
    const category = req.body?.category !== undefined ? asString(req.body.category, 80) : String(existing.category);
    const content = req.body?.content !== undefined ? asString(req.body.content, 15000) : String(existing.content);
    const embedRaw = req.body?.embedUrl !== undefined ? req.body.embedUrl : existing.embed_url;
    const embedParsed = parseEmbedUrl(embedRaw);
    if (!title || (!content && !embedParsed.cleanUrl) || !embedParsed.valid) {
      res.status(400).json({ error: 'Données article invalides.' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare('UPDATE regulation_articles SET title = ?, subtitle = ?, category = ?, content = ?, embed_url = ?, updated_by_name = ?, updated_at = ? WHERE id = ?').run(
      title,
      subtitle,
      category,
      content,
      embedParsed.cleanUrl,
      actor.fullName,
      now,
      id
    );
    logRegChange({ sectionId: Number(existing.section_id), actionType: 'Modification', targetType: 'Article', targetLabel: `${String(existing.chapter_title)} > ${title}`, details: `Article « ${title} » mis à jour.`, authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.json({ ok: true });
  });

  api.post('/regulations/articles/reorder', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const orderedIds = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds.map(Number) : [];
    const stmt = db.prepare('UPDATE regulation_articles SET sort_order = ? WHERE id = ?');
    db.transaction(() => orderedIds.forEach((id: number, idx: number) => Number.isFinite(id) && stmt.run(idx + 1, id)))();
    res.json({ ok: true });
  });

  api.delete('/regulations/articles/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT a.title, c.title as chapter_title, c.section_id FROM regulation_articles a JOIN regulation_chapters c ON c.id = a.chapter_id WHERE a.id = ?')
      .get(id) as { title: string; chapter_title: string; section_id: number } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Article introuvable.' });
      return;
    }
    db.prepare('DELETE FROM regulation_articles WHERE id = ?').run(id);
    logRegChange({ sectionId: existing.section_id, actionType: 'Suppression', targetType: 'Article', targetLabel: `${existing.chapter_title} > ${existing.title}`, details: `Article « ${existing.title} » supprimé.`, authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 9. INTERACTIVE MAP (High-precision decimal coordinates & custom categories)
  // ---------------------------------------------------------------------------
  api.get('/map-locations', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    const rows = db.prepare('SELECT * FROM map_locations ORDER BY name ASC').all() as Array<Record<string, unknown>>;
    res.json(rows.map((r) => ({ ...r, images: safeJsonParse<string[]>(r.images, []) })));
  });

  api.post('/map-locations', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const name = asString(req.body?.name, 160);
    const category = asString(req.body?.category, 60) || 'other';
    const icon = asString(req.body?.icon, 60) || category;
    const posX = Number(req.body?.posX);
    const posY = Number(req.body?.posY);
    const description = asString(req.body?.description, 3000);
    const sector = asString(req.body?.sector, 200);
    const riskLevel = asString(req.body?.riskLevel, 80);
    const instructions = asString(req.body?.instructions, 2000);
    const additionalInfo = asString(req.body?.additionalInfo, 2000);
    const images = Array.isArray(req.body?.images)
      ? req.body.images.filter((u: unknown) => typeof u === 'string' && isSafeHttpUrl(u))
      : [];

    if (!name || !description || !Number.isFinite(posX) || !Number.isFinite(posY) || posX < 0 || posX > 100 || posY < 0 || posY > 100) {
      res.status(400).json({ error: 'Nom, description et coordonnées décimales valides (0–100) requis.' });
      return;
    }

    const now = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO map_locations (name, category, icon, pos_x, pos_y, description, sector, risk_level, instructions, additional_info, images, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(name, category, icon, posX, posY, description, sector, riskLevel, instructions, additionalInfo, JSON.stringify(images), actor.fullName, now, now);

    logAudit({
      actionType: 'Ajout de point carte',
      targetType: 'Carte',
      targetLabel: name,
      details: `Point (${posX.toFixed(4)}%, ${posY.toFixed(4)}%) ajouté dans la catégorie « ${category} ».`,
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  api.put('/map-locations/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM map_locations WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Point introuvable.' });
      return;
    }

    const name = req.body?.name !== undefined ? asString(req.body.name, 160) : String(existing.name);
    const category = req.body?.category !== undefined ? asString(req.body.category, 60) : String(existing.category);
    const icon = req.body?.icon !== undefined ? asString(req.body.icon, 60) : String(existing.icon);
    const posX = req.body?.posX !== undefined ? Number(req.body.posX) : Number(existing.pos_x);
    const posY = req.body?.posY !== undefined ? Number(req.body.posY) : Number(existing.pos_y);
    const description = req.body?.description !== undefined ? asString(req.body.description, 3000) : String(existing.description);
    const sector = req.body?.sector !== undefined ? asString(req.body.sector, 200) : String(existing.sector);
    const riskLevel = req.body?.riskLevel !== undefined ? asString(req.body.riskLevel, 80) : String(existing.risk_level);
    const instructions = req.body?.instructions !== undefined ? asString(req.body.instructions, 2000) : String(existing.instructions);
    const additionalInfo = req.body?.additionalInfo !== undefined ? asString(req.body.additionalInfo, 2000) : String(existing.additional_info);
    const images = Array.isArray(req.body?.images)
      ? req.body.images.filter((u: unknown) => typeof u === 'string' && isSafeHttpUrl(u))
      : safeJsonParse<string[]>(existing.images, []);

    if (!name || !description || !Number.isFinite(posX) || !Number.isFinite(posY) || posX < 0 || posX > 100 || posY < 0 || posY > 100) {
      res.status(400).json({ error: 'Données du point invalides.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE map_locations SET name = ?, category = ?, icon = ?, pos_x = ?, pos_y = ?, description = ?, sector = ?, risk_level = ?, instructions = ?, additional_info = ?, images = ?, updated_at = ?
       WHERE id = ?`
    ).run(name, category, icon, posX, posY, description, sector, riskLevel, instructions, additionalInfo, JSON.stringify(images), now, id);

    logAudit({
      actionType: 'Modification de point carte',
      targetType: 'Carte',
      targetLabel: name,
      details: `Point carte mis à jour (${posX.toFixed(4)}%, ${posY.toFixed(4)}%).`,
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });
    res.json({ ok: true });
  });

  api.delete('/map-locations/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT name FROM map_locations WHERE id = ?').get(id) as { name: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Point introuvable.' });
      return;
    }
    db.prepare('DELETE FROM map_locations WHERE id = ?').run(id);
    logAudit({
      actionType: 'Suppression de point carte',
      targetType: 'Carte',
      targetLabel: existing.name,
      details: `Point « ${existing.name} » retiré de la carte.`,
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 10. INFORMANTS REGISTRY (Registre des indicateurs)
  // ---------------------------------------------------------------------------
  api.get('/informants', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    const rows = db.prepare('SELECT * FROM informants ORDER BY updated_at DESC').all() as Array<Record<string, unknown>>;
    const historyRows = db
      .prepare(`SELECT * FROM record_history WHERE entity_type = 'informant' ORDER BY created_at DESC`)
      .all() as Array<Record<string, unknown>>;
    const histMap = new Map<number, Array<Record<string, unknown>>>();
    for (const h of historyRows) {
      const eid = Number(h.entity_id);
      const list = histMap.get(eid) || [];
      list.push(h);
      histMap.set(eid, list);
    }

    res.json(
      rows.map((r) => ({
        ...r,
        custom_fields: safeJsonParse<Record<string, unknown>>(r.custom_fields, {}),
        history: histMap.get(Number(r.id)) || [],
      }))
    );
  });

  api.post('/informants', requireAuth, requirePasswordChanged, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const codeName = asString(req.body?.code_name, 120);
    const fullName = asString(req.body?.full_name, 160);
    const contactInfo = asString(req.body?.contact_info, 500);
    const photoUrl = asString(req.body?.photo_url, 500);
    const organization = asString(req.body?.organization, 200);
    const roleInOrg = asString(req.body?.role_in_org, 200);
    const category = asString(req.body?.category, 100) || 'Source humaine régulière';
    const referentAgent = asString(req.body?.referent_agent, 160) || actor.fullName;
    const reliability = Math.min(5, Math.max(1, Math.round(Number(req.body?.reliability) || 3)));
    const status = asString(req.body?.status, 80) || 'Actif';
    const intelSummary = asString(req.body?.intel_summary, 8000);
    const compensation = asString(req.body?.compensation, 2000);
    const observations = asString(req.body?.observations, 4000);
    const customFields = req.body?.custom_fields && typeof req.body.custom_fields === 'object' ? req.body.custom_fields : {};

    if (!codeName || !fullName || !isSafeHttpUrl(photoUrl)) {
      res.status(400).json({ error: 'Nom de code, identité et URL photo valide requis.' });
      return;
    }

    const now = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO informants (
          code_name, full_name, contact_info, photo_url, organization, role_in_org, category,
          referent_agent, reliability, status, intel_summary, compensation, observations,
          custom_fields, created_by, updated_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        codeName,
        fullName,
        contactInfo,
        photoUrl,
        organization,
        roleInOrg,
        category,
        referentAgent,
        reliability,
        status,
        intelSummary,
        compensation,
        observations,
        JSON.stringify(customFields),
        actor.fullName,
        actor.fullName,
        now,
        now
      );
    const id = Number(info.lastInsertRowid);
    logRecordHistory({ entityType: 'informant', entityId: id, actionType: 'Création', authorName: actor.fullName, details: `Fiche indicateur « ${codeName} » créée (Fiabilité ${reliability}/5, Statut ${status}).` });
    logAudit({ actionType: 'Création fiche indicateur', targetType: 'Indicateur', targetLabel: `${codeName} (${fullName})`, details: `Référent: ${referentAgent} · Statut: ${status}`, authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.status(201).json({ id });
  });

  api.put('/informants/:id', requireAuth, requirePasswordChanged, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM informants WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Indicateur introuvable.' });
      return;
    }
    const codeName = req.body?.code_name !== undefined ? asString(req.body.code_name, 120) : String(existing.code_name);
    const fullName = req.body?.full_name !== undefined ? asString(req.body.full_name, 160) : String(existing.full_name);
    const contactInfo = req.body?.contact_info !== undefined ? asString(req.body.contact_info, 500) : String(existing.contact_info);
    const photoUrl = req.body?.photo_url !== undefined ? asString(req.body.photo_url, 500) : String(existing.photo_url);
    const organization = req.body?.organization !== undefined ? asString(req.body.organization, 200) : String(existing.organization);
    const roleInOrg = req.body?.role_in_org !== undefined ? asString(req.body.role_in_org, 200) : String(existing.role_in_org);
    const category = req.body?.category !== undefined ? asString(req.body.category, 100) : String(existing.category);
    const referentAgent = req.body?.referent_agent !== undefined ? asString(req.body.referent_agent, 160) : String(existing.referent_agent);
    const reliability = req.body?.reliability !== undefined ? Math.min(5, Math.max(1, Math.round(Number(req.body.reliability) || 3))) : Number(existing.reliability);
    const status = req.body?.status !== undefined ? asString(req.body.status, 80) : String(existing.status);
    const intelSummary = req.body?.intel_summary !== undefined ? asString(req.body.intel_summary, 8000) : String(existing.intel_summary);
    const compensation = req.body?.compensation !== undefined ? asString(req.body.compensation, 2000) : String(existing.compensation);
    const observations = req.body?.observations !== undefined ? asString(req.body.observations, 4000) : String(existing.observations);
    const customFields =
      req.body?.custom_fields && typeof req.body.custom_fields === 'object'
        ? req.body.custom_fields
        : safeJsonParse(existing.custom_fields, {});

    if (!codeName || !fullName || !isSafeHttpUrl(photoUrl)) {
      res.status(400).json({ error: 'Paramètres de fiche invalides.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE informants SET
        code_name = ?, full_name = ?, contact_info = ?, photo_url = ?, organization = ?, role_in_org = ?,
        category = ?, referent_agent = ?, reliability = ?, status = ?, intel_summary = ?, compensation = ?,
        observations = ?, custom_fields = ?, updated_by = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      codeName,
      fullName,
      contactInfo,
      photoUrl,
      organization,
      roleInOrg,
      category,
      referentAgent,
      reliability,
      status,
      intelSummary,
      compensation,
      observations,
      JSON.stringify(customFields),
      actor.fullName,
      now,
      id
    );

    const statusChanged = String(existing.status) !== status;
    logRecordHistory({
      entityType: 'informant',
      entityId: id,
      actionType: statusChanged ? 'Changement de statut' : 'Modification',
      authorName: actor.fullName,
      details: statusChanged ? `Statut : ${String(existing.status)} → ${status} · Fiabilité ${reliability}/5` : `Fiche mise à jour par ${actor.fullName}.`,
    });
    logAudit({
      actionType: statusChanged ? 'Changement de statut indicateur' : 'Modification indicateur',
      targetType: 'Indicateur',
      targetLabel: `${codeName} (${fullName})`,
      details: statusChanged ? `Statut modifié: ${String(existing.status)} -> ${status}` : 'Fiche indicateur mise à jour.',
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });
    res.json({ ok: true });
  });

  api.delete('/informants/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT code_name, full_name FROM informants WHERE id = ?').get(id) as { code_name: string; full_name: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Indicateur introuvable.' });
      return;
    }
    db.prepare('DELETE FROM informants WHERE id = ?').run(id);
    logAudit({ actionType: 'Suppression indicateur', targetType: 'Indicateur', targetLabel: `${existing.code_name} (${existing.full_name})`, details: 'Fiche supprimée du registre des indicateurs.', authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 11. WANTED NOTICES (Registre des avis de recherche)
  // ---------------------------------------------------------------------------
  api.get('/wanted', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    const rows = db.prepare('SELECT * FROM wanted_notices ORDER BY updated_at DESC').all() as Array<Record<string, unknown>>;
    const historyRows = db
      .prepare(`SELECT * FROM record_history WHERE entity_type = 'wanted' ORDER BY created_at DESC`)
      .all() as Array<Record<string, unknown>>;
    const histMap = new Map<number, Array<Record<string, unknown>>>();
    for (const h of historyRows) {
      const eid = Number(h.entity_id);
      const list = histMap.get(eid) || [];
      list.push(h);
      histMap.set(eid, list);
    }

    res.json(
      rows.map((r) => ({
        ...r,
        custom_fields: safeJsonParse<Record<string, unknown>>(r.custom_fields, {}),
        history: histMap.get(Number(r.id)) || [],
      }))
    );
  });

  api.post('/wanted', requireAuth, requirePasswordChanged, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const noticeNumber = asString(req.body?.notice_number, 60) || `BOLO-${Date.now().toString().slice(-6)}`;
    const suspectName = asString(req.body?.suspect_name, 160);
    const photoUrl = asString(req.body?.photo_url, 500);
    const physicalDescription = asString(req.body?.physical_description, 3000);
    const searchReason = asString(req.body?.search_reason, 3000);
    const offenses = asString(req.body?.offenses, 3000);
    const dangerLevel = asString(req.body?.danger_level, 80) || 'Modéré';
    const lastKnownLocation = asString(req.body?.last_known_location, 300);
    const vehicleInfo = asString(req.body?.vehicle_info, 300);
    const responsibleAgent = asString(req.body?.responsible_agent, 160) || actor.fullName;
    const status = asString(req.body?.status, 80) || 'Actif';
    const customFields = req.body?.custom_fields && typeof req.body.custom_fields === 'object' ? req.body.custom_fields : {};

    if (!suspectName || !searchReason || !isSafeHttpUrl(photoUrl)) {
      res.status(400).json({ error: 'Identité du suspect et motif de recherche requis.' });
      return;
    }

    const now = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO wanted_notices (
          notice_number, suspect_name, photo_url, physical_description, search_reason, offenses,
          danger_level, last_known_location, vehicle_info, responsible_agent, status,
          custom_fields, created_by, updated_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        noticeNumber,
        suspectName,
        photoUrl,
        physicalDescription,
        searchReason,
        offenses,
        dangerLevel,
        lastKnownLocation,
        vehicleInfo,
        responsibleAgent,
        status,
        JSON.stringify(customFields),
        actor.fullName,
        actor.fullName,
        now,
        now
      );
    const id = Number(info.lastInsertRowid);
    logRecordHistory({ entityType: 'wanted', entityId: id, actionType: 'Création', authorName: actor.fullName, details: `Avis de recherche ${noticeNumber} publié (Dangerosité : ${dangerLevel}, Statut : ${status}).` });
    logAudit({ actionType: 'Création avis de recherche', targetType: 'Avis de recherche', targetLabel: `${noticeNumber} — ${suspectName}`, details: `Dangerosité: ${dangerLevel} · Statut: ${status}`, authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.status(201).json({ id });
  });

  api.put('/wanted/:id', requireAuth, requirePasswordChanged, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM wanted_notices WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Avis de recherche introuvable.' });
      return;
    }

    const noticeNumber = req.body?.notice_number !== undefined ? asString(req.body.notice_number, 60) : String(existing.notice_number);
    const suspectName = req.body?.suspect_name !== undefined ? asString(req.body.suspect_name, 160) : String(existing.suspect_name);
    const photoUrl = req.body?.photo_url !== undefined ? asString(req.body.photo_url, 500) : String(existing.photo_url);
    const physicalDescription = req.body?.physical_description !== undefined ? asString(req.body.physical_description, 3000) : String(existing.physical_description);
    const searchReason = req.body?.search_reason !== undefined ? asString(req.body.search_reason, 3000) : String(existing.search_reason);
    const offenses = req.body?.offenses !== undefined ? asString(req.body.offenses, 3000) : String(existing.offenses);
    const dangerLevel = req.body?.danger_level !== undefined ? asString(req.body.danger_level, 80) : String(existing.danger_level);
    const lastKnownLocation = req.body?.last_known_location !== undefined ? asString(req.body.last_known_location, 300) : String(existing.last_known_location);
    const vehicleInfo = req.body?.vehicle_info !== undefined ? asString(req.body.vehicle_info, 300) : String(existing.vehicle_info);
    const responsibleAgent = req.body?.responsible_agent !== undefined ? asString(req.body.responsible_agent, 160) : String(existing.responsible_agent);
    const status = req.body?.status !== undefined ? asString(req.body.status, 80) : String(existing.status);
    const customFields =
      req.body?.custom_fields && typeof req.body.custom_fields === 'object'
        ? req.body.custom_fields
        : safeJsonParse(existing.custom_fields, {});

    if (!suspectName || !searchReason || !isSafeHttpUrl(photoUrl)) {
      res.status(400).json({ error: 'Données invalides.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE wanted_notices SET
        notice_number = ?, suspect_name = ?, photo_url = ?, physical_description = ?, search_reason = ?, offenses = ?,
        danger_level = ?, last_known_location = ?, vehicle_info = ?, responsible_agent = ?, status = ?,
        custom_fields = ?, updated_by = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      noticeNumber,
      suspectName,
      photoUrl,
      physicalDescription,
      searchReason,
      offenses,
      dangerLevel,
      lastKnownLocation,
      vehicleInfo,
      responsibleAgent,
      status,
      JSON.stringify(customFields),
      actor.fullName,
      now,
      id
    );

    const statusChanged = String(existing.status) !== status;
    logRecordHistory({
      entityType: 'wanted',
      entityId: id,
      actionType: statusChanged ? 'Changement de statut' : 'Modification',
      authorName: actor.fullName,
      details: statusChanged ? `Statut : ${String(existing.status)} → ${status}` : `Avis de recherche mis à jour.`,
    });
    logAudit({
      actionType: statusChanged ? 'Changement statut avis de recherche' : 'Modification avis de recherche',
      targetType: 'Avis de recherche',
      targetLabel: `${noticeNumber} — ${suspectName}`,
      details: statusChanged ? `Statut: ${String(existing.status)} -> ${status}` : 'Fiche mise à jour.',
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });
    res.json({ ok: true });
  });

  api.delete('/wanted/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT notice_number, suspect_name FROM wanted_notices WHERE id = ?').get(id) as { notice_number: string; suspect_name: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Avis de recherche introuvable.' });
      return;
    }
    db.prepare('DELETE FROM wanted_notices WHERE id = ?').run(id);
    logAudit({ actionType: 'Suppression avis de recherche', targetType: 'Avis de recherche', targetLabel: `${existing.notice_number} — ${existing.suspect_name}`, details: 'Avis supprimé du registre.', authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 12. SEIZURES REGISTRY (Registre des saisies — multi-items)
  // ---------------------------------------------------------------------------
  api.get('/seizures', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    const rows = db.prepare('SELECT * FROM seizures ORDER BY seizure_date DESC, updated_at DESC').all() as Array<Record<string, unknown>>;
    const historyRows = db
      .prepare(`SELECT * FROM record_history WHERE entity_type = 'seizure' ORDER BY created_at DESC`)
      .all() as Array<Record<string, unknown>>;
    const histMap = new Map<number, Array<Record<string, unknown>>>();
    for (const h of historyRows) {
      const eid = Number(h.entity_id);
      const list = histMap.get(eid) || [];
      list.push(h);
      histMap.set(eid, list);
    }

    res.json(
      rows.map((r) => ({
        ...r,
        items: safeJsonParse(r.items, []),
        photos: safeJsonParse<string[]>(r.photos, []),
        custom_fields: safeJsonParse<Record<string, unknown>>(r.custom_fields, {}),
        history: histMap.get(Number(r.id)) || [],
      }))
    );
  });

  api.post('/seizures', requireAuth, requirePasswordChanged, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const fileNumber = asString(req.body?.file_number, 80) || `SZ-${Date.now().toString().slice(-6)}`;
    const seizureDate = asString(req.body?.seizure_date, 40) || new Date().toISOString().slice(0, 10);
    const responsibleAgent = asString(req.body?.responsible_agent, 160) || actor.fullName;
    const participatingAgents = asString(req.body?.participating_agents, 500);
    const location = asString(req.body?.location, 300);
    const concernedEntity = asString(req.body?.concerned_entity, 300);
    const nature = asString(req.body?.nature, 120) || 'Stupéfiants';
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const photos = Array.isArray(req.body?.photos)
      ? req.body.photos.filter((u: unknown) => typeof u === 'string' && isSafeHttpUrl(u))
      : [];
    const observations = asString(req.body?.observations, 4000);
    const associatedCaseId = req.body?.associated_case_id ? Number(req.body.associated_case_id) : null;
    const associatedCaseRef = asString(req.body?.associated_case_ref, 160);
    const customFields = req.body?.custom_fields && typeof req.body.custom_fields === 'object' ? req.body.custom_fields : {};

    if (!location || !concernedEntity || items.length === 0) {
      res.status(400).json({ error: 'Lieu, personne/organisation concernée et au moins un élément saisi sont requis.' });
      return;
    }

    const now = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO seizures (
          file_number, seizure_date, responsible_agent, participating_agents, location, concerned_entity,
          nature, items, photos, observations, associated_case_id, associated_case_ref,
          custom_fields, created_by, updated_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        fileNumber,
        seizureDate,
        responsibleAgent,
        participatingAgents,
        location,
        concernedEntity,
        nature,
        JSON.stringify(items),
        JSON.stringify(photos),
        observations,
        associatedCaseId,
        associatedCaseRef,
        JSON.stringify(customFields),
        actor.fullName,
        actor.fullName,
        now,
        now
      );
    const id = Number(info.lastInsertRowid);
    logRecordHistory({ entityType: 'seizure', entityId: id, actionType: 'Création', authorName: actor.fullName, details: `Saisie ${fileNumber} enregistrée (${items.length} élément(s), nature: ${nature}).` });
    logAudit({ actionType: 'Enregistrement de saisie', targetType: 'Saisie', targetLabel: `${fileNumber} — ${concernedEntity}`, details: `${items.length} élément(s) · Lieu: ${location}`, authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.status(201).json({ id });
  });

  api.put('/seizures/:id', requireAuth, requirePasswordChanged, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM seizures WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Fiche de saisie introuvable.' });
      return;
    }

    const fileNumber = req.body?.file_number !== undefined ? asString(req.body.file_number, 80) : String(existing.file_number);
    const seizureDate = req.body?.seizure_date !== undefined ? asString(req.body.seizure_date, 40) : String(existing.seizure_date);
    const responsibleAgent = req.body?.responsible_agent !== undefined ? asString(req.body.responsible_agent, 160) : String(existing.responsible_agent);
    const participatingAgents = req.body?.participating_agents !== undefined ? asString(req.body.participating_agents, 500) : String(existing.participating_agents);
    const location = req.body?.location !== undefined ? asString(req.body.location, 300) : String(existing.location);
    const concernedEntity = req.body?.concerned_entity !== undefined ? asString(req.body.concerned_entity, 300) : String(existing.concerned_entity);
    const nature = req.body?.nature !== undefined ? asString(req.body.nature, 120) : String(existing.nature);
    const items = Array.isArray(req.body?.items) ? req.body.items : safeJsonParse(existing.items, []);
    const photos = Array.isArray(req.body?.photos)
      ? req.body.photos.filter((u: unknown) => typeof u === 'string' && isSafeHttpUrl(u))
      : safeJsonParse<string[]>(existing.photos, []);
    const observations = req.body?.observations !== undefined ? asString(req.body.observations, 4000) : String(existing.observations);
    const associatedCaseId =
      req.body?.associated_case_id !== undefined
        ? req.body.associated_case_id ? Number(req.body.associated_case_id) : null
        : existing.associated_case_id !== null ? Number(existing.associated_case_id) : null;
    const associatedCaseRef = req.body?.associated_case_ref !== undefined ? asString(req.body.associated_case_ref, 160) : String(existing.associated_case_ref);
    const customFields =
      req.body?.custom_fields && typeof req.body.custom_fields === 'object'
        ? req.body.custom_fields
        : safeJsonParse(existing.custom_fields, {});

    if (!location || !concernedEntity) {
      res.status(400).json({ error: 'Données invalides.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE seizures SET
        file_number = ?, seizure_date = ?, responsible_agent = ?, participating_agents = ?, location = ?,
        concerned_entity = ?, nature = ?, items = ?, photos = ?, observations = ?,
        associated_case_id = ?, associated_case_ref = ?, custom_fields = ?, updated_by = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      fileNumber,
      seizureDate,
      responsibleAgent,
      participatingAgents,
      location,
      concernedEntity,
      nature,
      JSON.stringify(items),
      JSON.stringify(photos),
      observations,
      associatedCaseId,
      associatedCaseRef,
      JSON.stringify(customFields),
      actor.fullName,
      now,
      id
    );

    logRecordHistory({ entityType: 'seizure', entityId: id, actionType: 'Modification', authorName: actor.fullName, details: `Fiche de saisie mise à jour (${items.length} élément(s)).` });
    logAudit({ actionType: 'Modification de saisie', targetType: 'Saisie', targetLabel: `${fileNumber} — ${concernedEntity}`, details: 'Fiche de saisie mise à jour.', authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.json({ ok: true });
  });

  api.delete('/seizures/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT file_number, concerned_entity FROM seizures WHERE id = ?').get(id) as { file_number: string; concerned_entity: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Saisie introuvable.' });
      return;
    }
    db.prepare('DELETE FROM seizures WHERE id = ?').run(id);
    logAudit({ actionType: 'Suppression de saisie', targetType: 'Saisie', targetLabel: `${existing.file_number} — ${existing.concerned_entity}`, details: 'Fiche de saisie supprimée.', authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 13. INVESTIGATION CASES (Dossiers d'enquête avec confidentialité stricte)
  // ---------------------------------------------------------------------------
  function formatCaseRow(r: Record<string, unknown>) {
    return {
      ...r,
      timeline: safeJsonParse(r.timeline, []),
      reports: safeJsonParse(r.reports, []),
      photos: safeJsonParse<string[]>(r.photos, []),
      documents: safeJsonParse(r.documents, []),
      linked_informant_ids: safeJsonParse<number[]>(r.linked_informant_ids, []),
      linked_seizure_ids: safeJsonParse<number[]>(r.linked_seizure_ids, []),
      linked_wanted_ids: safeJsonParse<number[]>(r.linked_wanted_ids, []),
      allowed_user_ids: safeJsonParse<number[]>(r.allowed_user_ids, []),
      custom_fields: safeJsonParse<Record<string, unknown>>(r.custom_fields, {}),
    };
  }

  api.get('/cases', requireAuth, requirePasswordChanged, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const rows = db.prepare('SELECT * FROM investigation_cases ORDER BY updated_at DESC').all() as Array<Record<string, unknown>>;
    const historyRows = db
      .prepare(`SELECT * FROM record_history WHERE entity_type = 'case' ORDER BY created_at DESC`)
      .all() as Array<Record<string, unknown>>;
    const histMap = new Map<number, Array<Record<string, unknown>>>();
    for (const h of historyRows) {
      const eid = Number(h.entity_id);
      const list = histMap.get(eid) || [];
      list.push(h);
      histMap.set(eid, list);
    }

    const visible = rows
      .map(formatCaseRow)
      .filter((c: Record<string, unknown>) =>
        canAccessInvestigationCase(user, {
          confidentiality_level: String(c.confidentiality_level || 'Standard'),
          allowed_user_ids: c.allowed_user_ids as number[],
          created_by_id: c.created_by_id !== null && c.created_by_id !== undefined ? Number(c.created_by_id) : null,
        })
      )
      .map((c: Record<string, unknown>) => ({
        ...c,
        history: histMap.get(Number(c.id)) || [],
      }));

    res.json(visible);
  });

  api.post('/cases', requireAuth, requirePasswordChanged, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const caseNumber = asString(req.body?.case_number, 80) || `DOA-${Date.now().toString().slice(-6)}`;
    const title = asString(req.body?.title, 220);
    const openedDate = asString(req.body?.opened_date, 40) || new Date().toISOString().slice(0, 10);
    const responsibleAgent = asString(req.body?.responsible_agent, 160) || actor.fullName;
    const participatingAgents = asString(req.body?.participating_agents, 600);
    const concernedPersons = asString(req.body?.concerned_persons, 2000);
    const concernedOrganizations = asString(req.body?.concerned_organizations, 1000);
    const summary = asString(req.body?.summary, 10000);
    const timeline = Array.isArray(req.body?.timeline) ? req.body.timeline : [];
    const gatheredIntel = asString(req.body?.gathered_intel, 10000);
    const reports = Array.isArray(req.body?.reports) ? req.body.reports : [];
    const photos = Array.isArray(req.body?.photos)
      ? req.body.photos.filter((u: unknown) => typeof u === 'string' && isSafeHttpUrl(u))
      : [];
    const documents = Array.isArray(req.body?.documents) ? req.body.documents : [];
    const linkedInformantIds = Array.isArray(req.body?.linked_informant_ids) ? req.body.linked_informant_ids.map(Number).filter(Number.isFinite) : [];
    const linkedSeizureIds = Array.isArray(req.body?.linked_seizure_ids) ? req.body.linked_seizure_ids.map(Number).filter(Number.isFinite) : [];
    const linkedWantedIds = Array.isArray(req.body?.linked_wanted_ids) ? req.body.linked_wanted_ids.map(Number).filter(Number.isFinite) : [];
    const conclusion = asString(req.body?.conclusion, 6000);
    const status = asString(req.body?.status, 80) || 'Nouveau';
    const confidentialityLevel = asString(req.body?.confidentiality_level, 80) || 'Standard';
    const allowedUserIds = Array.isArray(req.body?.allowed_user_ids) ? req.body.allowed_user_ids.map(Number).filter(Number.isFinite) : [];
    const customFields = req.body?.custom_fields && typeof req.body.custom_fields === 'object' ? req.body.custom_fields : {};

    if (!title || !summary) {
      res.status(400).json({ error: 'Intitulé et résumé de l’enquête requis.' });
      return;
    }

    // Only Supervision/Direction can create Top Secret or Confidentiel Direction cases unless creator is in allowed
    if (!SUPERVISION_ROLES.includes(actor.permissionLevel) && !allowedUserIds.includes(actor.id)) {
      allowedUserIds.push(actor.id);
    }

    const now = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO investigation_cases (
          case_number, title, opened_date, responsible_agent, participating_agents, concerned_persons, concerned_organizations,
          summary, timeline, gathered_intel, reports, photos, documents,
          linked_informant_ids, linked_seizure_ids, linked_wanted_ids, conclusion, status,
          confidentiality_level, allowed_user_ids, custom_fields, created_by_id, created_by, updated_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        caseNumber,
        title,
        openedDate,
        responsibleAgent,
        participatingAgents,
        concernedPersons,
        concernedOrganizations,
        summary,
        JSON.stringify(timeline),
        gatheredIntel,
        JSON.stringify(reports),
        JSON.stringify(photos),
        JSON.stringify(documents),
        JSON.stringify(linkedInformantIds),
        JSON.stringify(linkedSeizureIds),
        JSON.stringify(linkedWantedIds),
        conclusion,
        status,
        confidentialityLevel,
        JSON.stringify(allowedUserIds),
        JSON.stringify(customFields),
        actor.id,
        actor.fullName,
        actor.fullName,
        now,
        now
      );
    const id = Number(info.lastInsertRowid);
    logRecordHistory({ entityType: 'case', entityId: id, actionType: 'Création', authorName: actor.fullName, details: `Dossier ${caseNumber} ouvert (Statut : ${status}, Confidentialité : ${confidentialityLevel}).` });
    logAudit({ actionType: 'Ouverture dossier d’enquête', targetType: 'Dossier', targetLabel: `${caseNumber} — ${title}`, details: `Statut: ${status} · Confidentialité: ${confidentialityLevel}`, authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.status(201).json({ id });
  });

  api.put('/cases/:id', requireAuth, requirePasswordChanged, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM investigation_cases WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Dossier d’enquête introuvable.' });
      return;
    }

    const existingAllowed = safeJsonParse<number[]>(existing.allowed_user_ids, []);
    const hasAccess = canAccessInvestigationCase(actor, {
      confidentiality_level: String(existing.confidentiality_level || 'Standard'),
      allowed_user_ids: existingAllowed,
      created_by_id: existing.created_by_id !== null ? Number(existing.created_by_id) : null,
    });
    if (!hasAccess) {
      res.status(403).json({ error: 'Accès refusé : votre habilitation ne permet pas de consulter ou modifier ce dossier confidentiel.' });
      return;
    }

    const canChangePermissions = DIRECTION_ROLES.includes(actor.permissionLevel) || actor.permissionLevel === 'supervisor';
    const caseNumber = req.body?.case_number !== undefined ? asString(req.body.case_number, 80) : String(existing.case_number);
    const title = req.body?.title !== undefined ? asString(req.body.title, 220) : String(existing.title);
    const openedDate = req.body?.opened_date !== undefined ? asString(req.body.opened_date, 40) : String(existing.opened_date);
    const responsibleAgent = req.body?.responsible_agent !== undefined ? asString(req.body.responsible_agent, 160) : String(existing.responsible_agent);
    const participatingAgents = req.body?.participating_agents !== undefined ? asString(req.body.participating_agents, 600) : String(existing.participating_agents);
    const concernedPersons = req.body?.concerned_persons !== undefined ? asString(req.body.concerned_persons, 2000) : String(existing.concerned_persons);
    const concernedOrganizations = req.body?.concerned_organizations !== undefined ? asString(req.body.concerned_organizations, 1000) : String(existing.concerned_organizations);
    const summary = req.body?.summary !== undefined ? asString(req.body.summary, 10000) : String(existing.summary);
    const timeline = Array.isArray(req.body?.timeline) ? req.body.timeline : safeJsonParse(existing.timeline, []);
    const gatheredIntel = req.body?.gathered_intel !== undefined ? asString(req.body.gathered_intel, 10000) : String(existing.gathered_intel);
    const reports = Array.isArray(req.body?.reports) ? req.body.reports : safeJsonParse(existing.reports, []);
    const photos = Array.isArray(req.body?.photos)
      ? req.body.photos.filter((u: unknown) => typeof u === 'string' && isSafeHttpUrl(u))
      : safeJsonParse<string[]>(existing.photos, []);
    const documents = Array.isArray(req.body?.documents) ? req.body.documents : safeJsonParse(existing.documents, []);
    const linkedInformantIds = Array.isArray(req.body?.linked_informant_ids) ? req.body.linked_informant_ids.map(Number).filter(Number.isFinite) : safeJsonParse<number[]>(existing.linked_informant_ids, []);
    const linkedSeizureIds = Array.isArray(req.body?.linked_seizure_ids) ? req.body.linked_seizure_ids.map(Number).filter(Number.isFinite) : safeJsonParse<number[]>(existing.linked_seizure_ids, []);
    const linkedWantedIds = Array.isArray(req.body?.linked_wanted_ids) ? req.body.linked_wanted_ids.map(Number).filter(Number.isFinite) : safeJsonParse<number[]>(existing.linked_wanted_ids, []);
    const conclusion = req.body?.conclusion !== undefined ? asString(req.body.conclusion, 6000) : String(existing.conclusion);
    const status = req.body?.status !== undefined ? asString(req.body.status, 80) : String(existing.status);
    const confidentialityLevel =
      canChangePermissions && req.body?.confidentiality_level !== undefined
        ? asString(req.body.confidentiality_level, 80)
        : String(existing.confidentiality_level);
    const allowedUserIds =
      canChangePermissions && Array.isArray(req.body?.allowed_user_ids)
        ? req.body.allowed_user_ids.map(Number).filter(Number.isFinite)
        : existingAllowed;
    const customFields =
      req.body?.custom_fields && typeof req.body.custom_fields === 'object'
        ? req.body.custom_fields
        : safeJsonParse(existing.custom_fields, {});

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE investigation_cases SET
        case_number = ?, title = ?, opened_date = ?, responsible_agent = ?, participating_agents = ?,
        concerned_persons = ?, concerned_organizations = ?, summary = ?, timeline = ?, gathered_intel = ?,
        reports = ?, photos = ?, documents = ?, linked_informant_ids = ?, linked_seizure_ids = ?, linked_wanted_ids = ?,
        conclusion = ?, status = ?, confidentiality_level = ?, allowed_user_ids = ?, custom_fields = ?,
        updated_by = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      caseNumber,
      title,
      openedDate,
      responsibleAgent,
      participatingAgents,
      concernedPersons,
      concernedOrganizations,
      summary,
      JSON.stringify(timeline),
      gatheredIntel,
      JSON.stringify(reports),
      JSON.stringify(photos),
      JSON.stringify(documents),
      JSON.stringify(linkedInformantIds),
      JSON.stringify(linkedSeizureIds),
      JSON.stringify(linkedWantedIds),
      conclusion,
      status,
      confidentialityLevel,
      JSON.stringify(allowedUserIds),
      JSON.stringify(customFields),
      actor.fullName,
      now,
      id
    );

    const statusChanged = String(existing.status) !== status;
    logRecordHistory({
      entityType: 'case',
      entityId: id,
      actionType: statusChanged ? 'Changement de statut' : 'Modification',
      authorName: actor.fullName,
      details: statusChanged ? `Statut : ${String(existing.status)} → ${status}` : `Dossier mis à jour par ${actor.fullName}.`,
    });
    logAudit({
      actionType: statusChanged ? 'Changement statut dossier' : 'Modification dossier d’enquête',
      targetType: 'Dossier',
      targetLabel: `${caseNumber} — ${title}`,
      details: statusChanged ? `Statut: ${String(existing.status)} -> ${status}` : `Confidentialité: ${confidentialityLevel}`,
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });
    res.json({ ok: true });
  });

  api.delete('/cases/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT case_number, title FROM investigation_cases WHERE id = ?').get(id) as { case_number: string; title: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Dossier introuvable.' });
      return;
    }
    db.prepare('DELETE FROM investigation_cases WHERE id = ?').run(id);
    logAudit({ actionType: 'Suppression dossier d’enquête', targetType: 'Dossier', targetLabel: `${existing.case_number} — ${existing.title}`, details: 'Dossier supprimé.', authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 14. ANNOUNCEMENTS
  // ---------------------------------------------------------------------------
  api.get('/announcements', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    const rows = db.prepare('SELECT * FROM announcements ORDER BY is_pinned DESC, created_at DESC').all() as Array<Record<string, unknown>>;
    res.json(rows.map((r) => ({ ...r, is_pinned: r.is_pinned === 1 })));
  });

  api.post('/announcements', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const title = asString(req.body?.title, 180);
    const category = asString(req.body?.category, 80);
    const content = asString(req.body?.content, 5000);
    const isPinned = req.body?.isPinned ? 1 : 0;
    if (!title || !category || !content) {
      res.status(400).json({ error: 'Titre, catégorie et contenu obligatoires.' });
      return;
    }
    const now = new Date().toISOString();
    const info = db
      .prepare('INSERT INTO announcements (title, category, content, is_pinned, author_name, author_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(title, category, content, isPinned, actor.fullName, actor.id, now, now);
    logAudit({ actionType: 'Publication d’annonce', targetType: 'Annonce', targetLabel: title, details: `Annonce publiée (${category})${isPinned ? ' — Épinglée' : ''}.`, authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  api.put('/announcements/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM announcements WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Annonce introuvable.' });
      return;
    }
    const title = req.body?.title !== undefined ? asString(req.body.title, 180) : String(existing.title);
    const category = req.body?.category !== undefined ? asString(req.body.category, 80) : String(existing.category);
    const content = req.body?.content !== undefined ? asString(req.body.content, 5000) : String(existing.content);
    const isPinned = typeof req.body?.isPinned === 'boolean' ? (req.body.isPinned ? 1 : 0) : Number(existing.is_pinned);
    if (!title || !category || !content) {
      res.status(400).json({ error: 'Champs invalides.' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare('UPDATE announcements SET title = ?, category = ?, content = ?, is_pinned = ?, updated_at = ? WHERE id = ?').run(title, category, content, isPinned, now, id);
    logAudit({ actionType: 'Modification d’annonce', targetType: 'Annonce', targetLabel: title, details: 'Annonce mise à jour.', authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.json({ ok: true });
  });

  api.delete('/announcements/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT title FROM announcements WHERE id = ?').get(id) as { title: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Annonce introuvable.' });
      return;
    }
    db.prepare('DELETE FROM announcements WHERE id = ?').run(id);
    logAudit({ actionType: 'Suppression d’annonce', targetType: 'Annonce', targetLabel: existing.title, details: 'Annonce supprimée.', authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 15. AUDIT LOGS (Immutable history)
  // ---------------------------------------------------------------------------
  api.get('/audit-logs', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const targetType = asString(req.query.targetType, 60);
    const search = asString(req.query.search, 120);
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
    res.json(db.prepare(`SELECT * FROM audit_logs ${whereClause} ORDER BY created_at DESC LIMIT 400`).all(...params));
  });

  // ---------------------------------------------------------------------------
  // 16. BACKUPS & RESTORATION (Staff & Director)
  // ---------------------------------------------------------------------------
  api.get('/backups', requireAuth, requireRoles(['director', 'staff']), (_req: AuthenticatedRequest, res: Response) => {
    const files = fs.readdirSync(DOA_BACKUPS_DIR).filter((f) => f.endsWith('.db'));
    const list = files
      .map((name) => {
        const stat = fs.statSync(path.join(DOA_BACKUPS_DIR, name));
        return { name, sizeBytes: stat.size, createdAt: stat.mtime.toISOString() };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json(list);
  });

  api.post('/backups', requireAuth, requireRoles(['director', 'staff']), async (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const fileName = `doa_backup_${stamp}.db`;
    const targetPath = path.resolve(DOA_BACKUPS_DIR, fileName);
    if (!targetPath.startsWith(DOA_BACKUPS_DIR + path.sep)) {
      res.status(400).json({ error: 'Chemin invalide.' });
      return;
    }
    await db.backup(targetPath);
    logAudit({ actionType: 'Sauvegarde base de données', targetType: 'Sauvegarde', targetLabel: fileName, details: 'Instantané SQLite créé manuellement.', authorId: actor.id, authorName: actor.fullName, authorRole: actor.permissionLevel });
    res.status(201).json({ name: fileName });
  });

  api.get('/backups/export-json', requireAuth, requireRoles(['director', 'staff']), (_req: AuthenticatedRequest, res: Response) => {
    const tables = [
      'site_config',
      'custom_pages',
      'regulation_sections',
      'regulation_chapters',
      'regulation_articles',
      'map_locations',
      'informants',
      'wanted_notices',
      'seizures',
      'investigation_cases',
      'announcements',
      'trainings',
      'uniforms',
      'vehicles',
      'recruitment_questions',
      'applications',
      'application_history',
      'duty_logs',
      'audit_logs',
    ];
    const dump: Record<string, unknown> = { exportedAt: new Date().toISOString(), source: 'SASP DOA' };
    for (const t of tables) {
      dump[t] = db.prepare(`SELECT * FROM ${t}`).all();
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="doa_export_${new Date().toISOString().slice(0, 10)}.json"`);
    res.send(JSON.stringify(dump, null, 2));
  });

  api.get('/backups/:filename/download', requireAuth, requireRoles(['director', 'staff']), (req: AuthenticatedRequest, res: Response) => {
    const rawName = path.basename(req.params.filename || '');
    if (!/^[a-zA-Z0-9._-]+\.db$/.test(rawName)) {
      res.status(400).json({ error: 'Nom de fichier invalide.' });
      return;
    }
    const target = path.resolve(DOA_BACKUPS_DIR, rawName);
    if (!target.startsWith(DOA_BACKUPS_DIR + path.sep) || !fs.existsSync(target)) {
      res.status(404).json({ error: 'Sauvegarde introuvable.' });
      return;
    }
    res.download(target, rawName);
  });

  function performDbRestore(sourcePath: string, actor: { id: number; fullName: string; permissionLevel: PermissionLevel }, label: string) {
    // Validate SQLite file has expected DOA tables
    const checkDb = new Database(sourcePath, { readonly: true });
    try {
      const tables = checkDb
        .prepare(`SELECT name FROM sqlite_master WHERE type='table'`)
        .all() as Array<{ name: string }>;
      const names = new Set(tables.map((t) => t.name));
      if (!names.has('users') || !names.has('site_config')) {
        throw new Error('Ce fichier ne correspond pas à une base de données DOA valide.');
      }
    } finally {
      checkDb.close();
    }

    // Create automatic safety snapshot before replacing
    const safetyName = `pre_restore_${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}.db`;
    const safetyPath = path.join(DOA_BACKUPS_DIR, safetyName);
    db.pragma('wal_checkpoint(TRUNCATE)');
    fs.copyFileSync(DOA_DB_PATH, safetyPath);

    try {
      db.close();
    } catch {
      // ignore
    }
    for (const ext of ['-wal', '-shm']) {
      if (fs.existsSync(DOA_DB_PATH + ext)) fs.unlinkSync(DOA_DB_PATH + ext);
    }
    fs.copyFileSync(sourcePath, DOA_DB_PATH);
    reopenDb();

    logAudit({
      actionType: 'Restauration base de données',
      targetType: 'Sauvegarde',
      targetLabel: label,
      details: `Base DOA restaurée depuis « ${label} » (sauvegarde de sécurité : ${safetyName}).`,
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });
  }

  api.post('/backups/:filename/restore', requireAuth, requireRoles(['staff']), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const rawName = path.basename(req.params.filename || '');
    if (!/^[a-zA-Z0-9._-]+\.db$/.test(rawName)) {
      res.status(400).json({ error: 'Nom de sauvegarde invalide.' });
      return;
    }
    const target = path.resolve(DOA_BACKUPS_DIR, rawName);
    if (!target.startsWith(DOA_BACKUPS_DIR + path.sep) || !fs.existsSync(target)) {
      res.status(404).json({ error: 'Sauvegarde introuvable.' });
      return;
    }
    try {
      performDbRestore(target, actor, rawName);
      res.json({ ok: true });
    } catch (err) {
      reopenDb();
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur lors de la restauration.' });
    }
  });

  api.post('/backups/upload-restore', requireAuth, requireRoles(['staff']), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    backupUpload.single('backup')(req, res, (err: unknown) => {
      if (err || !req.file) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Fichier .db requis.' });
        return;
      }
      const uploadedPath = req.file.path;
      try {
        performDbRestore(uploadedPath, actor, req.file.originalname || req.file.filename);
        res.json({ ok: true });
      } catch (restoreErr) {
        reopenDb();
        res.status(400).json({ error: restoreErr instanceof Error ? restoreErr.message : 'Fichier .db invalide.' });
      }
    });
  });

  // ---------------------------------------------------------------------------
  // 17. TRAININGS (Bibliothèque de formations DOA)
  // ---------------------------------------------------------------------------
  api.get('/trainings', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    const rows = db.prepare('SELECT * FROM trainings ORDER BY updated_at DESC').all() as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        ...r,
        steps: safeJsonParse<string[]>(r.steps, []),
        resources: safeJsonParse<Array<{ title: string; url: string; type: string }>>(r.resources, []),
        images: safeJsonParse<string[]>(r.images, []),
      }))
    );
  });

  api.post('/trainings', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const title = asString(req.body?.title, 180);
    const category = asString(req.body?.category, 80);
    const shortDescription = asString(req.body?.shortDescription, 500);
    const objectives = asString(req.body?.objectives, 3000);
    const prerequisites = asString(req.body?.prerequisites, 2000);
    const detailedFlow = asString(req.body?.detailedFlow, 5000);
    const steps = Array.isArray(req.body?.steps)
      ? req.body.steps.map((s: unknown) => asString(s, 300)).filter(Boolean)
      : [];
    const instructions = asString(req.body?.instructions, 3000);
    const evaluationCriteria = asString(req.body?.evaluationCriteria, 3000);
    const locationsText = asString(req.body?.locationsText, 500);
    const googleDocsUrl = asString(req.body?.googleDocsUrl, 1000);
    const resources = Array.isArray(req.body?.resources) ? req.body.resources : [];
    const images = Array.isArray(req.body?.images)
      ? req.body.images.filter((u: unknown) => typeof u === 'string' && isSafeHttpUrl(u))
      : [];

    if (!title || !category || !shortDescription) {
      res.status(400).json({ error: 'Nom, catégorie et courte description obligatoires.' });
      return;
    }
    if (!isSafeHttpUrl(googleDocsUrl)) {
      res.status(400).json({ error: 'Lien Google Docs / Canva invalide.' });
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
      details: `Nouvelle formation DOA ajoutée (${category}).`,
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });

    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  api.put('/trainings/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM trainings WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Formation introuvable.' });
      return;
    }

    const title = req.body?.title !== undefined ? asString(req.body.title, 180) : String(existing.title);
    const category = req.body?.category !== undefined ? asString(req.body.category, 80) : String(existing.category);
    const shortDescription =
      req.body?.shortDescription !== undefined ? asString(req.body.shortDescription, 500) : String(existing.short_description);
    const objectives = req.body?.objectives !== undefined ? asString(req.body.objectives, 3000) : String(existing.objectives);
    const prerequisites =
      req.body?.prerequisites !== undefined ? asString(req.body.prerequisites, 2000) : String(existing.prerequisites);
    const detailedFlow =
      req.body?.detailedFlow !== undefined ? asString(req.body.detailedFlow, 5000) : String(existing.detailed_flow);
    const steps = Array.isArray(req.body?.steps)
      ? req.body.steps.map((s: unknown) => asString(s, 300)).filter(Boolean)
      : safeJsonParse<string[]>(existing.steps, []);
    const instructions =
      req.body?.instructions !== undefined ? asString(req.body.instructions, 3000) : String(existing.instructions);
    const evaluationCriteria =
      req.body?.evaluationCriteria !== undefined
        ? asString(req.body.evaluationCriteria, 3000)
        : String(existing.evaluation_criteria);
    const locationsText =
      req.body?.locationsText !== undefined ? asString(req.body.locationsText, 500) : String(existing.locations_text);
    const googleDocsUrl =
      typeof req.body?.googleDocsUrl === 'string'
        ? req.body.googleDocsUrl.trim().slice(0, 1000)
        : String(existing.google_docs_url || '');
    const resources = Array.isArray(req.body?.resources) ? req.body.resources : safeJsonParse(existing.resources, []);
    const images = Array.isArray(req.body?.images)
      ? req.body.images.filter((u: unknown) => typeof u === 'string' && isSafeHttpUrl(u))
      : safeJsonParse<string[]>(existing.images, []);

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
      details: `Fiche formation mise à jour (${category}).`,
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });

    res.json({ ok: true });
  });

  api.delete('/trainings/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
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
      details: 'Formation retirée de la bibliothèque pédagogique DOA.',
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 18. UNIFORMS (Tenues DOA)
  // ---------------------------------------------------------------------------
  api.get('/uniforms', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    res.json(db.prepare('SELECT * FROM uniforms ORDER BY created_at DESC').all());
  });

  api.post('/uniforms', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const name = asString(req.body?.name, 160);
    const imageUrl = asString(req.body?.imageUrl, 500);
    const description = asString(req.body?.description, 2000);
    const usageConditions = asString(req.body?.usageConditions, 1500);
    const situations = asString(req.body?.situations, 1500);
    const additionalInfo = asString(req.body?.additionalInfo, 1500);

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
      details: 'Nouvelle tenue réglementaire DOA ajoutée.',
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });

    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  api.put('/uniforms/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM uniforms WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Tenue introuvable.' });
      return;
    }

    const name = req.body?.name !== undefined ? asString(req.body.name, 160) : String(existing.name);
    const imageUrl =
      typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : String(existing.image_url || '');
    const description =
      req.body?.description !== undefined ? asString(req.body.description, 2000) : String(existing.description);
    const usageConditions =
      req.body?.usageConditions !== undefined
        ? asString(req.body.usageConditions, 1500)
        : String(existing.usage_conditions);
    const situations =
      req.body?.situations !== undefined ? asString(req.body.situations, 1500) : String(existing.situations);
    const additionalInfo =
      req.body?.additionalInfo !== undefined
        ? asString(req.body.additionalInfo, 1500)
        : String(existing.additional_info);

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
      details: 'Fiche de tenue réglementaire DOA mise à jour.',
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });

    res.json({ ok: true });
  });

  api.delete('/uniforms/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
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
      details: 'Tenue retirée du catalogue DOA.',
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 19. VEHICLES (Flotte et véhicules DOA)
  // ---------------------------------------------------------------------------
  api.get('/vehicles', requireAuth, requirePasswordChanged, (_req: AuthenticatedRequest, res: Response) => {
    const rows = db.prepare('SELECT * FROM vehicles ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        ...r,
        images: safeJsonParse<string[]>(r.images, []),
      }))
    );
  });

  api.post('/vehicles', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const name = asString(req.body?.name, 160);
    const authorizedRank = asString(req.body?.authorizedRank, 120);
    const images = Array.isArray(req.body?.images)
      ? req.body.images.filter((u: unknown) => typeof u === 'string' && isSafeHttpUrl(u))
      : [];
    const description = asString(req.body?.description, 2000);
    const restrictions = asString(req.body?.restrictions, 1500);
    const additionalInfo = asString(req.body?.additionalInfo, 1500);

    if (!name || !authorizedRank || !description) {
      res.status(400).json({ error: 'Nom, habilitation requise et description obligatoires.' });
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
      details: `Véhicule ajouté au parc DOA (Habilitation : ${authorizedRank}).`,
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });

    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  api.put('/vehicles/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Véhicule introuvable.' });
      return;
    }

    const name = req.body?.name !== undefined ? asString(req.body.name, 160) : String(existing.name);
    const authorizedRank =
      req.body?.authorizedRank !== undefined ? asString(req.body.authorizedRank, 120) : String(existing.authorized_rank);
    const images = Array.isArray(req.body?.images)
      ? req.body.images.filter((u: unknown) => typeof u === 'string' && isSafeHttpUrl(u))
      : safeJsonParse<string[]>(existing.images, []);
    const description =
      req.body?.description !== undefined ? asString(req.body.description, 2000) : String(existing.description);
    const restrictions =
      req.body?.restrictions !== undefined ? asString(req.body.restrictions, 1500) : String(existing.restrictions);
    const additionalInfo =
      req.body?.additionalInfo !== undefined
        ? asString(req.body.additionalInfo, 1500)
        : String(existing.additional_info);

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
      details: 'Fiche véhicule DOA mise à jour.',
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });

    res.json({ ok: true });
  });

  api.delete('/vehicles/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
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
      details: 'Véhicule retiré du catalogue DOA.',
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 20. RECRUITMENT (Public Form & Applications Management)
  // ---------------------------------------------------------------------------
  api.get('/recruitment/questions', (req: Request, res: Response) => {
    const includeInactive = req.query.includeInactive === 'true';
    const sessionUser = getOptionalSessionUser(req);
    const isSup = sessionUser !== null && SUPERVISION_ROLES.includes(sessionUser.permissionLevel);

    if (sessionUser && !isSup) {
      res.status(403).json({
        error: 'Les agents déjà membres de la DOA n’ont pas accès au formulaire de candidature externe.',
      });
      return;
    }

    if (includeInactive && !isSup) {
      res.status(403).json({ error: 'Accès réservé à la supervision DOA.' });
      return;
    }

    const sql =
      includeInactive && isSup
        ? 'SELECT * FROM recruitment_questions ORDER BY sort_order ASC, id ASC'
        : 'SELECT * FROM recruitment_questions WHERE is_active = 1 ORDER BY sort_order ASC, id ASC';

    const rows = db.prepare(sql).all() as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        ...r,
        options: safeJsonParse<string[]>(r.options, []),
        is_required: r.is_required === 1,
        is_active: r.is_active === 1,
      }))
    );
  });

  api.post('/recruitment/apply', (req: Request, res: Response) => {
    const sessionUser = getOptionalSessionUser(req);
    if (sessionUser) {
      res.status(403).json({
        error: 'Les agents déjà titulaires d’un compte DOA ne peuvent pas déposer de candidature.',
      });
      return;
    }

    const cfg = getSiteConfig();
    if ((cfg.recruitment as { allowPublicRecruitment?: boolean }).allowPublicRecruitment === false) {
      res.status(403).json({ error: 'Les recrutements DOA sont actuellement fermés.' });
      return;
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

    let candidateName = asString(req.body?.candidateName, 120);
    let badgeNumber = asString(req.body?.badgeNumber, 40);
    let currentRank = asString(req.body?.currentRank, 80);

    for (const q of activeQuestions) {
      const val = asString(rawAnswers[String(q.id)], 4000);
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
    const appId = db.transaction(() => {
      const resInsert = db
        .prepare(
          `INSERT INTO applications (
            candidate_name, badge_number, current_rank, answers, status,
            score, internal_comment, observations, strengths, weaknesses,
            is_archived, submitted_at, updated_at
          ) VALUES (?, ?, ?, ?, 'Nouvelle candidature', NULL, '', '', '', '', 0, ?, ?)`
        )
        .run(candidateName, badgeNumber, currentRank, JSON.stringify(formattedAnswers), now, now);

      const newId = Number(resInsert.lastInsertRowid);
      db.prepare(
        `INSERT INTO application_history (application_id, old_status, new_status, author_name, note, created_at)
         VALUES (?, 'Dépôt public', 'Nouvelle candidature', ?, 'Dossier soumis depuis l’espace candidat.', ?)`
      ).run(newId, candidateName, now);

      return newId;
    })();

    res.status(201).json({ id: appId, submittedAt: now });
  });

  api.post('/recruitment/questions', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const questionText = asString(req.body?.questionText, 400);
    const questionType = asString(req.body?.questionType, 40);
    const options = Array.isArray(req.body?.options)
      ? req.body.options.map((o: unknown) => asString(o, 120)).filter(Boolean)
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
      details: 'Nouvelle question ajoutée au formulaire de candidature DOA.',
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });

    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  api.put('/recruitment/questions/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM recruitment_questions WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Question introuvable.' });
      return;
    }

    const questionText =
      req.body?.questionText !== undefined ? asString(req.body.questionText, 400) : String(existing.question_text);
    const questionType =
      req.body?.questionType !== undefined ? asString(req.body.questionType, 40) : String(existing.question_type);
    const options = Array.isArray(req.body?.options)
      ? req.body.options.map((o: unknown) => asString(o, 120)).filter(Boolean)
      : safeJsonParse<string[]>(existing.options, []);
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
  });

  api.post('/recruitment/questions/reorder', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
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
  });

  api.delete('/recruitment/questions/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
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
      details: 'Question supprimée du formulaire de recrutement DOA.',
      authorId: actor.id,
      authorName: actor.fullName,
      authorRole: actor.permissionLevel,
    });
    res.json({ ok: true });
  });

  api.get('/recruitment/applications', requireAuth, requireRoles(SUPERVISION_ROLES), (_req: AuthenticatedRequest, res: Response) => {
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
        answers: safeJsonParse(a.answers, []),
        is_archived: a.is_archived === 1,
        history: historyByApp.get(Number(a.id)) || [],
      }))
    );
  });

  api.patch('/recruitment/applications/:id', requireAuth, requireRoles(SUPERVISION_ROLES), (req: AuthenticatedRequest, res: Response) => {
    const actor = req.user!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM applications WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Candidature introuvable.' });
      return;
    }

    const cfg = getSiteConfig();
    const validStatuses = (cfg.categories as { applicationStatuses?: string[] }).applicationStatuses || [
      'Nouvelle candidature',
      'En cours d’examen',
      'Entretien à prévoir',
      'Acceptée',
      'Refusée',
    ];

    const status = req.body?.status !== undefined ? asString(req.body.status, 80) : String(existing.status);
    if (!status || !validStatuses.includes(status)) {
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

    const internalComment =
      req.body?.internalComment !== undefined
        ? asString(req.body.internalComment, 3000)
        : String(existing.internal_comment || '');
    const observations =
      req.body?.observations !== undefined ? asString(req.body.observations, 3000) : String(existing.observations || '');
    const strengths =
      req.body?.strengths !== undefined ? asString(req.body.strengths, 2000) : String(existing.strengths || '');
    const weaknesses =
      req.body?.weaknesses !== undefined ? asString(req.body.weaknesses, 2000) : String(existing.weaknesses || '');
    const isArchived =
      typeof req.body?.isArchived === 'boolean' ? (req.body.isArchived ? 1 : 0) : Number(existing.is_archived);
    const statusNote = asString(req.body?.statusNote, 400);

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
  });

  return api;
}
