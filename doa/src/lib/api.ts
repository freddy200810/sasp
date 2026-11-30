import type { PermissionLevel } from '../types.ts';

let memoryToken: string | null = null;

export function getDoaBasePath(): string {
  if (typeof window === 'undefined') return '';
  return window.location.pathname.startsWith('/doa') ? '/doa' : '';
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = getDoaBasePath();
  if (base && path.startsWith(base + '/')) return path;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

export function resolveAssetUrl(url: string | null | undefined): string {
  if (!url) return '';
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  const base = getDoaBasePath();
  if (base && (url.startsWith('/assets/') || url.startsWith('/uploads/') || url.startsWith('/map-tiles/'))) {
    return `${base}${url}`;
  }
  return url;
}

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'DOA-Portal');
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }

  const response = await fetch(resolveApiUrl(url), {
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
  agent: 'Agent DOA',
  supervisor: 'Superviseur DOA',
  co_director: 'CO Directeur DOA',
  director: 'Directeur DOA',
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

export const DUTY_STATUS_OPTIONS = ['En service', 'Hors service', 'En mission', 'Indisponible'];

export function isSupervision(level?: PermissionLevel | null): boolean {
  return level === 'supervisor' || level === 'co_director' || level === 'director' || level === 'staff';
}

export function isDirectionOrStaff(level?: PermissionLevel | null): boolean {
  return level === 'co_director' || level === 'director' || level === 'staff';
}

export function isDirectorOrStaff(level?: PermissionLevel | null): boolean {
  return level === 'director' || level === 'staff';
}

export function isStaff(level?: PermissionLevel | null): boolean {
  return level === 'staff';
}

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
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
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
        const finalPath = cleanPath.endsWith('/embed') ? cleanPath : `${parsed.pathname.replace(/\/$/, '')}/embed`;
        return {
          provider: 'google_docs',
          previewUrl: `${parsed.origin}${finalPath}?start=false&loop=false&delayms=5000`,
          label: 'Google Slides',
        };
      }
      if (parsed.pathname.includes('/document/d/') || parsed.pathname.includes('/spreadsheets/d/')) {
        const cleanPath = parsed.pathname.replace(/\/(edit|view|copy|preview).*$/, '/preview');
        const finalPath = cleanPath.endsWith('/preview') ? cleanPath : `${parsed.pathname.replace(/\/$/, '')}/preview`;
        return {
          provider: 'google_docs',
          previewUrl: `${parsed.origin}${finalPath}`,
          label: parsed.pathname.includes('/spreadsheets/d/') ? 'Google Sheets' : 'Google Docs',
        };
      }
    }

    if (host === 'drive.google.com' && parsed.pathname.includes('/file/d/')) {
      const cleanPath = parsed.pathname.replace(/\/(view|edit|preview).*$/, '/preview');
      const finalPath = cleanPath.endsWith('/preview') ? cleanPath : `${parsed.pathname.replace(/\/$/, '')}/preview`;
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
