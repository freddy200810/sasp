import type { PermissionLevel } from '../types.ts';

let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'METRO-Portal');
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }

  const response = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    const message = (data && typeof data.error === 'string' && data.error) || `Erreur serveur (${response.status})`;
    throw new Error(message);
  }

  return data as T;
}

export async function uploadImage(file: File): Promise<string> {
  const formData = new FormData();
  formData.append('image', file);
  const res = await apiFetch<{ url: string }>('/api/upload', {
    method: 'POST',
    body: formData,
  });
  return res.url;
}

export const PERMISSION_LABELS: Record<PermissionLevel, string> = {
  agent: 'Agent METRO',
  supervisor: 'Superviseur METRO',
  commander: 'Commandant METRO',
  staff: 'État-major SASP',
};

export const SASP_RANKS = [
  'Trooper',
  'Officer',
  'SLO',
  'Sergent',
  'Lieutenant',
  'Capitaine',
  'Commandant',
  'Deputy Chief',
  'Assistant Chief',
  'Chief',
  'Staff',
];

export const TRAINING_CATEGORIES = [
  'Tactique & CQB',
  'Tir & Armement',
  'Négociation & Crise',
  'Conduite & Intervention',
  'Secourisme Tactique',
  'Procédures & Commandement',
];

export const MAP_CATEGORY_META: Record<
  string,
  { label: string; colorClass: string; markerBg: string }
> = {
  training: { label: 'Entraînement', colorClass: 'text-blue-700', markerBg: 'bg-blue-700' },
  intervention: { label: 'Intervention', colorClass: 'text-red-700', markerBg: 'bg-red-700' },
  rally: { label: 'Rassemblement', colorClass: 'text-slate-900', markerBg: 'bg-slate-900' },
  shooting_range: { label: 'Stand de tir', colorClass: 'text-amber-700', markerBg: 'bg-amber-700' },
  tactical_zone: { label: 'Zone tactique', colorClass: 'text-indigo-700', markerBg: 'bg-indigo-700' },
  training_center: { label: 'Centre de formation', colorClass: 'text-emerald-700', markerBg: 'bg-emerald-700' },
  bank: { label: 'Banque', colorClass: 'text-teal-700', markerBg: 'bg-teal-700' },
  other: { label: 'Autre lieu', colorClass: 'text-slate-700', markerBg: 'bg-slate-700' },
};

export const APPLICATION_STATUSES = [
  'Nouvelle candidature',
  'En cours d’analyse',
  'Entretien à prévoir',
  'Acceptée',
  'Refusée',
];

export function formatDuration(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

export function formatHoursCompact(totalSeconds: number): string {
  const hours = totalSeconds / 3600;
  return `${hours.toFixed(1)} h`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}

export const INFO_CATEGORIES = [
  'Comportement',
  'Discipline',
  'Procédures',
  'Patrouilles',
  'Équipements',
  'Sanctions',
  'Doctrine',
  'Organisation',
  'Général',
];

export function toGoogleDocsPreviewUrl(url: string): string | null {
  const info = toEmbedPreviewInfo(url);
  return info.provider === 'google_docs' ? info.previewUrl : null;
}

export function toEmbedPreviewInfo(rawUrl: string): {
  provider: 'canva' | 'google_docs' | null;
  previewUrl: string | null;
  label: string | null;
} {
  if (!rawUrl || !rawUrl.trim()) {
    return { provider: null, previewUrl: null, label: null };
  }
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') {
      return { provider: null, previewUrl: null, label: null };
    }
    const host = parsed.hostname.toLowerCase();

    if (host === 'docs.google.com') {
      if (parsed.pathname.includes('/document/d/e/') && parsed.pathname.endsWith('/pub')) {
        return {
          provider: 'google_docs',
          previewUrl: `${parsed.origin}${parsed.pathname}?embedded=true`,
          label: 'Google Docs',
        };
      }
      if (parsed.pathname.includes('/presentation/d/')) {
        const cleanPath = parsed.pathname.replace(/\/(edit|view|copy|preview|embed).*$/, '/embed');
        const finalPath = cleanPath.endsWith('/embed')
          ? cleanPath
          : `${parsed.pathname.replace(/\/$/, '')}/embed`;
        return {
          provider: 'google_docs',
          previewUrl: `${parsed.origin}${finalPath}?start=false&loop=false&delayms=5000`,
          label: 'Google Slides',
        };
      }
      if (parsed.pathname.includes('/document/d/') || parsed.pathname.includes('/spreadsheets/d/')) {
        const cleanPath = parsed.pathname.replace(/\/(edit|view|copy|preview).*$/, '/preview');
        const finalPath = cleanPath.endsWith('/preview')
          ? cleanPath
          : `${parsed.pathname.replace(/\/$/, '')}/preview`;
        return {
          provider: 'google_docs',
          previewUrl: `${parsed.origin}${finalPath}`,
          label: parsed.pathname.includes('/spreadsheets/d/') ? 'Google Sheets' : 'Google Docs',
        };
      }
    }

    if (host === 'drive.google.com' && parsed.pathname.includes('/file/d/')) {
      const cleanPath = parsed.pathname.replace(/\/(view|edit|preview).*$/, '/preview');
      const finalPath = cleanPath.endsWith('/preview')
        ? cleanPath
        : `${parsed.pathname.replace(/\/$/, '')}/preview`;
      return {
        provider: 'google_docs',
        previewUrl: `${parsed.origin}${finalPath}`,
        label: 'Google Drive',
      };
    }

    if ((host === 'www.canva.com' || host === 'canva.com') && parsed.pathname.startsWith('/design/')) {
      const basePath = parsed.pathname.replace(/\/(edit|view|watch).*$/, '');
      const modeSegment = parsed.pathname.endsWith('/watch') ? '/watch' : '/view';
      return {
        provider: 'canva',
        previewUrl: `https://www.canva.com${basePath}${modeSegment}?embed`,
        label: 'Canva',
      };
    }

    return { provider: null, previewUrl: null, label: null };
  } catch {
    return { provider: null, previewUrl: null, label: null };
  }
}

export function isManager(level?: PermissionLevel | null): boolean {
  return level === 'supervisor' || level === 'commander' || level === 'staff';
}

export function isCommanderOrStaff(level?: PermissionLevel | null): boolean {
  return level === 'commander' || level === 'staff';
}
