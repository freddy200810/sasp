import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db, hashToken } from './db.ts';
import type { DbUser, PermissionLevel } from './db.ts';

export const SESSION_COOKIE_NAME = 'metro_session';
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

export interface SafeUser {
  id: number;
  username: string;
  fullName: string;
  badgeNumber: string;
  saspRank: string;
  metroRole: string;
  permissionLevel: PermissionLevel;
  avatarUrl: string;
  mustChangePassword: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AuthenticatedRequest extends Request {
  user?: SafeUser;
  authSource?: 'bearer' | 'cookie';
}

export function sanitizeUser(row: DbUser): SafeUser {
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    badgeNumber: row.badge_number,
    saspRank: row.sasp_rank,
    metroRole: row.metro_role,
    permissionLevel: row.permission_level,
    avatarUrl: row.avatar_url,
    mustChangePassword: row.must_change_password === 1,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createSession(userId: number): { token: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const now = Date.now();
  const expiresAt = new Date(now + SESSION_DURATION_MS).toISOString();
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, expiresAt, new Date(now).toISOString());
  return { token, expiresAt };
}

export function deleteSession(token: string): void {
  const tokenHash = hashToken(token);
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

export function deleteUserSessions(userId: number): void {
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    maxAge: SESSION_DURATION_MS,
    path: '/',
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  });
}

export function extractToken(req: Request): { token: string | null; source: 'bearer' | 'cookie' | null } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return { token: bearer, source: 'bearer' };
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) return { token: cookieToken, source: 'cookie' };
  return { token: null, source: null };
}

function verifyCsrfForCookie(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  if (req.headers['x-requested-with'] === 'METRO-Portal') return true;
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0]?.trim();
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const { token, source } = extractToken(req);
  if (!token || !source) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }

  if (source === 'cookie' && !verifyCsrfForCookie(req)) {
    res.status(403).json({ error: 'Vérification de sécurité CSRF refusée.' });
    return;
  }

  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT u.*, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as (DbUser & { expires_at: string }) | undefined;

  if (!row) {
    res.status(401).json({ error: 'Session invalide ou expirée.' });
    return;
  }

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    res.status(401).json({ error: 'Session expirée. Veuillez vous reconnecter.' });
    return;
  }

  if (row.is_active !== 1) {
    res.status(403).json({ error: 'Ce compte est désactivé. Contactez l’état-major SASP.' });
    return;
  }

  req.user = sanitizeUser(row);
  req.authSource = source;
  next();
}

export function requireRoles(allowed: PermissionLevel[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }
    if (!allowed.includes(req.user.permissionLevel)) {
      res.status(403).json({ error: 'Permissions insuffisantes pour effectuer cette action.' });
      return;
    }
    if (req.user.mustChangePassword) {
      res.status(403).json({ error: 'Vous devez modifier votre mot de passe temporaire avant d’effectuer cette action.' });
      return;
    }
    next();
  };
}

export function requirePasswordChanged(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  if (req.user.mustChangePassword) {
    res.status(403).json({ error: 'Changement de mot de passe obligatoire requis avant d’accéder au portail.' });
    return;
  }
  next();
}
