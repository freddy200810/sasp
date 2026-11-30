import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Compass,
  Crosshair,
  Edit3,
  Eye,
  Flag,
  FlaskConical,
  Landmark,
  MapPin,
  Move,
  PackageCheck,
  Plus,
  RotateCcw,
  Settings,
  ShieldAlert,
  Target,
  Trash2,
  Upload,
  Users,
  Warehouse,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiFetch, isSupervision, resolveAssetUrl, uploadImage } from '../lib/api.ts';
import type { MapCategoryDef, MapLocation, SiteConfig, User } from '../types.ts';

const ICON_CHOICES = [
  { key: 'lab', label: 'Laboratoire / Chimie' },
  { key: 'deal_zone', label: 'Point de deal / Alerte' },
  { key: 'stash', label: 'Planque / Entrepôt' },
  { key: 'surveillance', label: 'Surveillance' },
  { key: 'seizure_site', label: 'Site de saisie' },
  { key: 'meeting', label: 'Contact / Rencontre' },
  { key: 'hq', label: 'Base / QG DOA' },
  { key: 'target', label: 'Cible tactique' },
  { key: 'building', label: 'Bâtiment' },
  { key: 'bank', label: 'Établissement financier' },
  { key: 'other', label: 'Marqueur standard' },
];

const COLOR_CHOICES = [
  { label: 'Rouge', colorClass: 'text-red-700', markerBg: 'bg-red-700' },
  { label: 'Ambre', colorClass: 'text-amber-700', markerBg: 'bg-amber-700' },
  { label: 'Bleu', colorClass: 'text-blue-700', markerBg: 'bg-blue-700' },
  { label: 'Indigo', colorClass: 'text-indigo-700', markerBg: 'bg-indigo-700' },
  { label: 'Émeraude', colorClass: 'text-emerald-700', markerBg: 'bg-emerald-700' },
  { label: 'Turquoise', colorClass: 'text-teal-700', markerBg: 'bg-teal-700' },
  { label: 'Marine DOA', colorClass: 'text-slate-900', markerBg: 'bg-slate-900' },
  { label: 'Ardoise', colorClass: 'text-slate-700', markerBg: 'bg-slate-700' },
];

function renderCategoryIcon(iconKey: string, className = 'w-4 h-4') {
  switch (iconKey) {
    case 'lab':
      return <FlaskConical className={className} />;
    case 'deal_zone':
      return <AlertTriangle className={className} />;
    case 'stash':
      return <Warehouse className={className} />;
    case 'surveillance':
      return <Eye className={className} />;
    case 'seizure_site':
      return <PackageCheck className={className} />;
    case 'meeting':
      return <Users className={className} />;
    case 'hq':
      return <Flag className={className} />;
    case 'target':
      return <Target className={className} />;
    case 'building':
      return <Building2 className={className} />;
    case 'bank':
      return <Landmark className={className} />;
    case 'intervention':
      return <ShieldAlert className={className} />;
    case 'compass':
      return <Compass className={className} />;
    case 'crosshair':
      return <Crosshair className={className} />;
    default:
      return <MapPin className={className} />;
  }
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 100;
const MAP_ASPECT_RATIO = 8075 / 5944;

type TileEntry =
  | { status: 'loading' }
  | { status: 'ready'; img: HTMLImageElement }
  | { status: 'error' };

function formatZoomLabel(zoom: number): string {
  if (zoom < 10) return `x${zoom.toFixed(2)}`;
  if (zoom < 100) return `x${zoom.toFixed(1)}`;
  return `x${Math.round(zoom)}`;
}

function getBaseMapSize(viewportWidth: number): { width: number; height: number } {
  const baseW = Math.min(Math.max(viewportWidth * 0.86, 260), 560);
  return { width: baseW, height: baseW * MAP_ASPECT_RATIO };
}

function chooseTileLevel(mapCssWidth: number, dpr: number): number {
  const targetPx = mapCssWidth * dpr;
  if (targetPx <= 850) return 0;
  if (targetPx <= 1700) return 1;
  if (targetPx <= 3400) return 2;
  if (targetPx <= 6800) return 3;
  return 4;
}

export const InteractiveMapView: React.FC<{
  user: User;
  siteConfig: SiteConfig;
  onConfigUpdated: (cfg: SiteConfig) => void;
  pageTitle?: string;
  pageSubtitle?: string;
}> = ({
  user,
  siteConfig,
  onConfigUpdated,
  pageTitle = 'Carte tactique DOA — San Andreas',
  pageSubtitle = 'Points d’intérêt, laboratoires, points de trafic, zones de surveillance et coordonnées haute précision.',
}) => {
  const canSupervise = isSupervision(user.permissionLevel);
  const mapCategories = siteConfig.categories.mapCategories || [];
  const categoryMap = useMemo(() => {
    const m = new Map<string, MapCategoryDef>();
    mapCategories.forEach((c) => m.set(c.key, c));
    return m;
  }, [mapCategories]);

  const [locations, setLocations] = useState<MapLocation[]>([]);
  const [selected, setSelected] = useState<MapLocation | null>(null);
  const [catFilter, setCatFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Pan & Zoom state
  const [zoom, setZoomState] = useState(1.25);
  const [pan, setPanState] = useState({ x: 0, y: -180 });
  const zoomRef = useRef(1.25);
  const panRef = useRef({ x: 0, y: -180 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0, moved: false });

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const viewportSizeRef = useRef({ width: 0, height: 0 });
  const tileCacheRef = useRef<Map<string, TileEntry>>(new Map());
  const rafRef = useRef<number | null>(null);

  const [placementMode, setPlacementMode] = useState<'none' | 'add' | 'move'>('none');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MapLocation | null>(null);
  const [uploading, setUploading] = useState(false);
  const [form, setForm] = useState({
    name: '',
    category: mapCategories[0]?.key || 'other',
    icon: mapCategories[0]?.icon || 'other',
    posX: 50,
    posY: 50,
    description: '',
    sector: '',
    riskLevel: 'Modéré',
    instructions: '',
    additionalInfo: '',
    images: [] as string[],
  });

  // Category & Icon Manager Modal
  const [catManagerOpen, setCatManagerOpen] = useState(false);
  const [draftCats, setDraftCats] = useState<MapCategoryDef[]>(mapCategories);
  const [savingCats, setSavingCats] = useState(false);

  useEffect(() => {
    setDraftCats(mapCategories);
  }, [mapCategories]);

  const drawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const { width: vpW, height: vpH } = viewportSizeRef.current;
    if (!canvas || vpW <= 0 || vpH <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const targetCanvasW = Math.round(vpW * dpr);
    const targetCanvasH = Math.round(vpH * dpr);
    if (canvas.width !== targetCanvasW || canvas.height !== targetCanvasH) {
      canvas.width = targetCanvasW;
      canvas.height = targetCanvasH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0B1F3A';
    ctx.fillRect(0, 0, vpW, vpH);

    const z = zoomRef.current;
    const p = panRef.current;
    const base = getBaseMapSize(vpW);
    const mapW = base.width * z;
    const mapH = base.height * z;
    const mapLeft = vpW / 2 + p.x - mapW / 2;
    const mapTop = vpH / 2 + p.y - mapH / 2;

    const level = chooseTileLevel(mapW, dpr);
    const cols = 1 << level;
    const rows = 1 << level;
    const tileW = mapW / cols;
    const tileH = mapH / rows;

    const colStart = Math.max(0, Math.floor((0 - mapLeft) / tileW));
    const colEnd = Math.min(cols - 1, Math.floor((vpW - mapLeft) / tileW));
    const rowStart = Math.max(0, Math.floor((0 - mapTop) / tileH));
    const rowEnd = Math.min(rows - 1, Math.floor((vpH - mapTop) / tileH));

    const requestTile = (tz: number, tcol: number, trow: number): HTMLImageElement | null => {
      const tcols = 1 << tz;
      const idx = trow * tcols + tcol;
      const key = `${tz}/${idx}`;
      const existing = tileCacheRef.current.get(key);
      if (existing) return existing.status === 'ready' ? existing.img : null;

      tileCacheRef.current.set(key, { status: 'loading' });
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        tileCacheRef.current.set(key, { status: 'ready', img });
        if (rafRef.current === null) {
          rafRef.current = window.requestAnimationFrame(() => {
            rafRef.current = null;
            drawCanvas();
          });
        }
      };
      img.onerror = () => {
        tileCacheRef.current.set(key, { status: 'error' });
      };
      img.src = resolveAssetUrl(`/map-tiles/${tz}/tile_${idx}.webp`);
      return null;
    };

    const rootImg = requestTile(0, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (colEnd >= colStart && rowEnd >= rowStart) {
      for (let r = rowStart; r <= rowEnd; r += 1) {
        for (let c = colStart; c <= colEnd; c += 1) {
          const dx = mapLeft + c * tileW;
          const dy = mapTop + r * tileH;
          const drawW = tileW + 0.6;
          const drawH = tileH + 0.6;

          const exactImg = requestTile(level, c, r);
          if (exactImg) {
            ctx.drawImage(exactImg, dx, dy, drawW, drawH);
            continue;
          }

          let drawn = false;
          for (let pz = level - 1; pz >= 0; pz -= 1) {
            const shift = level - pz;
            const pCol = c >> shift;
            const pRow = r >> shift;
            const pCols = 1 << pz;
            const pEntry = tileCacheRef.current.get(`${pz}/${pRow * pCols + pCol}`);
            if (pEntry && pEntry.status === 'ready') {
              const scale = 1 << shift;
              const subCol = c % scale;
              const subRow = r % scale;
              const sw = pEntry.img.naturalWidth / scale;
              const sh = pEntry.img.naturalHeight / scale;
              ctx.drawImage(pEntry.img, subCol * sw, subRow * sh, sw, sh, dx, dy, drawW, drawH);
              drawn = true;
              break;
            }
          }

          if (!drawn && rootImg) {
            const sw = rootImg.naturalWidth / cols;
            const sh = rootImg.naturalHeight / rows;
            ctx.drawImage(rootImg, c * sw, r * sh, sw, sh, dx, dy, drawW, drawH);
          }
        }
      }
    }

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.strokeRect(mapLeft, mapTop, mapW, mapH);

    if (z >= 4) {
      const stepPct = z >= 35 ? 1 : z >= 12 ? 2 : 5;
      const startXPct = Math.max(0, Math.ceil(((0 - mapLeft) / mapW) * 100 / stepPct) * stepPct);
      const endXPct = Math.min(100, Math.floor(((vpW - mapLeft) / mapW) * 100 / stepPct) * stepPct);
      const startYPct = Math.max(0, Math.ceil(((0 - mapTop) / mapH) * 100 / stepPct) * stepPct);
      const endYPct = Math.min(100, Math.floor(((vpH - mapTop) / mapH) * 100 / stepPct) * stepPct);

      ctx.save();
      ctx.beginPath();
      ctx.rect(mapLeft, mapTop, mapW, mapH);
      ctx.clip();
      ctx.lineWidth = 1 / dpr;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';

      for (let xp = startXPct; xp <= endXPct; xp += stepPct) {
        const x = mapLeft + (xp / 100) * mapW;
        ctx.beginPath();
        ctx.moveTo(x, Math.max(0, mapTop));
        ctx.lineTo(x, Math.min(vpH, mapTop + mapH));
        ctx.stroke();
      }
      for (let yp = startYPct; yp <= endYPct; yp += stepPct) {
        const y = mapTop + (yp / 100) * mapH;
        ctx.beginPath();
        ctx.moveTo(Math.max(0, mapLeft), y);
        ctx.lineTo(Math.min(vpW, mapLeft + mapW), y);
        ctx.stroke();
      }

      if (z >= 10) {
        ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
        for (let xp = startXPct; xp <= endXPct; xp += stepPct) {
          const x = mapLeft + (xp / 100) * mapW;
          const labelY = Math.max(14, Math.min(vpH - 8, mapTop + 14));
          ctx.fillText(`X ${xp}%`, x + 4, labelY);
        }
        for (let yp = startYPct; yp <= endYPct; yp += stepPct) {
          const y = mapTop + (yp / 100) * mapH;
          const labelX = Math.max(6, Math.min(vpW - 50, mapLeft + 6));
          ctx.fillText(`Y ${yp}%`, labelX, y - 4);
        }
      }
      ctx.restore();
    }
  }, []);

  const scheduleDraw = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      drawCanvas();
    });
  }, [drawCanvas]);

  const updateTransform = useCallback(
    (nextZoom: number, nextPan: { x: number; y: number }) => {
      const clampedZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoom));
      zoomRef.current = clampedZoom;
      panRef.current = nextPan;
      setZoomState(clampedZoom);
      setPanState(nextPan);
      scheduleDraw();
    },
    [scheduleDraw]
  );

  const zoomByFactor = (factor: number) => {
    const zOld = zoomRef.current;
    const zNew = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zOld * factor));
    if (Math.abs(zNew - zOld) < 1e-6) return;
    const ratio = zNew / zOld;
    const pOld = panRef.current;
    updateTransform(zNew, { x: pOld.x * ratio, y: pOld.y * ratio });
  };

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<MapLocation[]>('/api/map-locations');
      setLocations(data);
      if (selected) {
        const refreshed = data.find((l) => l.id === selected.id) || null;
        setSelected(refreshed);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement de la carte.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const measure = () => {
      const next = { width: vp.clientWidth, height: vp.clientHeight };
      viewportSizeRef.current = next;
      setViewportSize(next);
      drawCanvas();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(vp);
    return () => observer.disconnect();
  }, [Boolean(selected), drawCanvas]);

  useEffect(() => {
    scheduleDraw();
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, [scheduleDraw]);

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const handleWheelNative = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const rawDelta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 120 : e.deltaY;
      if (rawDelta === 0) return;
      const clampedDelta = Math.max(-240, Math.min(240, rawDelta));
      const factor = Math.pow(1.0025, -clampedDelta);
      const zOld = zoomRef.current;
      const zNew = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zOld * factor));
      if (Math.abs(zNew - zOld) < 1e-6) return;
      const rect = vp.getBoundingClientRect();
      const mx = e.clientX - (rect.left + rect.width / 2);
      const my = e.clientY - (rect.top + rect.height / 2);
      const ratio = zNew / zOld;
      const pOld = panRef.current;
      updateTransform(zNew, {
        x: mx - (mx - pOld.x) * ratio,
        y: my - (my - pOld.y) * ratio,
      });
    };
    vp.addEventListener('wheel', handleWheelNative, { passive: false });
    return () => vp.removeEventListener('wheel', handleWheelNative);
  }, [updateTransform]);

  const openModal = (loc?: MapLocation, coords?: { x: number; y: number }) => {
    const defaultCat = mapCategories[0] || { key: 'other', icon: 'other' };
    if (loc) {
      setEditing(loc);
      setForm({
        name: loc.name,
        category: loc.category,
        icon: loc.icon,
        posX: Number(loc.pos_x.toFixed(4)),
        posY: Number(loc.pos_y.toFixed(4)),
        description: loc.description,
        sector: loc.sector || '',
        riskLevel: loc.risk_level || 'Modéré',
        instructions: loc.instructions || '',
        additionalInfo: loc.additional_info || '',
        images: loc.images || [],
      });
    } else {
      setEditing(null);
      setForm({
        name: '',
        category: defaultCat.key,
        icon: defaultCat.icon,
        posX: coords?.x ?? 50,
        posY: coords?.y ?? 50,
        description: '',
        sector: '',
        riskLevel: 'Modéré',
        instructions: '',
        additionalInfo: '',
        images: [],
      });
    }
    setModalOpen(true);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadImage(file);
      setForm((p) => ({ ...p, images: [...p.images, url] }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur téléversement.');
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await apiFetch(`/api/map-locations/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
      } else {
        await apiFetch('/api/map-locations', {
          method: 'POST',
          body: JSON.stringify(form),
        });
      }
      setModalOpen(false);
      setPlacementMode('none');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur sauvegarde point.');
    }
  };

  const handleDelete = async (loc: MapLocation) => {
    try {
      await apiFetch(`/api/map-locations/${loc.id}`, { method: 'DELETE' });
      if (selected?.id === loc.id) setSelected(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur suppression.');
    }
  };

  const handleSaveCategories = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCats(true);
    try {
      const updated = await apiFetch<SiteConfig>('/api/config', {
        method: 'PUT',
        body: JSON.stringify({
          categories: { ...siteConfig.categories, mapCategories: draftCats },
          changeSectionLabel: 'Catégories et icônes de la carte interactive',
        }),
      });
      onConfigUpdated(updated);
      setCatManagerOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur sauvegarde catégories.');
    } finally {
      setSavingCats(false);
    }
  };

  const handleMapPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-marker="true"]')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, panX: panRef.current.x, panY: panRef.current.y, moved: false };
  };

  const handleMapPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragStartRef.current.moved = true;
    const nextPan = { x: dragStartRef.current.panX + dx, y: dragStartRef.current.panY + dy };
    panRef.current = nextPan;
    setPanState(nextPan);
    scheduleDraw();
  };

  const handleMapPointerUp = async (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    setIsDragging(false);
    if (dragStartRef.current.moved) return;
    if (placementMode === 'none' || !viewportRef.current) return;

    const vpRect = viewportRef.current.getBoundingClientRect();
    const base = getBaseMapSize(vpRect.width);
    const mapW = base.width * zoomRef.current;
    const mapH = base.height * zoomRef.current;
    const mapLeft = vpRect.width / 2 + panRef.current.x - mapW / 2;
    const mapTop = vpRect.height / 2 + panRef.current.y - mapH / 2;
    const clickX = e.clientX - vpRect.left;
    const clickY = e.clientY - vpRect.top;
    const xPct = Math.min(100, Math.max(0, ((clickX - mapLeft) / mapW) * 100));
    const yPct = Math.min(100, Math.max(0, ((clickY - mapTop) / mapH) * 100));

    if (placementMode === 'add') {
      setPlacementMode('none');
      openModal(undefined, { x: Number(xPct.toFixed(4)), y: Number(yPct.toFixed(4)) });
    } else if (placementMode === 'move' && selected) {
      setPlacementMode('none');
      try {
        await apiFetch(`/api/map-locations/${selected.id}`, {
          method: 'PUT',
          body: JSON.stringify({ posX: Number(xPct.toFixed(4)), posY: Number(yPct.toFixed(4)) }),
        });
        await load();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erreur déplacement.');
      }
    }
  };

  const filteredLocations = useMemo(
    () => (catFilter === 'all' ? locations : locations.filter((l) => l.category === catFilter)),
    [locations, catFilter]
  );

  const baseSize = getBaseMapSize(viewportSize.width);
  const currentMapW = baseSize.width * zoom;
  const currentMapH = baseSize.height * zoom;
  const currentMapLeft = viewportSize.width / 2 + pan.x - currentMapW / 2;
  const currentMapTop = viewportSize.height / 2 + pan.y - currentMapH / 2;

  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{pageTitle}</h1>
          <p className="text-sm text-slate-600 mt-1">{pageSubtitle}</p>
        </div>

        {canSupervise && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCatManagerOpen(true)}
              className="px-3.5 py-2 text-xs font-semibold border border-slate-300 bg-white text-slate-800 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
            >
              <Settings className="w-4 h-4" />
              Catégories & icônes
            </button>

            {placementMode === 'add' ? (
              <button
                type="button"
                onClick={() => setPlacementMode('none')}
                className="px-4 py-2 bg-amber-600 text-white text-xs font-semibold rounded-lg flex items-center gap-2 cursor-pointer"
              >
                <X className="w-4 h-4" />
                Annuler le placement
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setPlacementMode('add');
                  setSelected(null);
                }}
                className="px-4 py-2 bg-[#0B192C] text-white text-xs font-semibold rounded-lg hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Ajouter un point DOA
              </button>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
      )}

      {placementMode !== 'none' && (
        <div className="p-3 bg-blue-50 border border-blue-200 text-blue-900 text-xs font-medium rounded-lg">
          {placementMode === 'add'
            ? 'Mode ajout actif : cliquez sur l’emplacement exact sur la carte (précision 4 décimales).'
            : `Mode déplacement actif pour « ${selected?.name} » : cliquez sur la nouvelle position.`}
        </div>
      )}

      {/* Category Filter + Zoom Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg p-2.5">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setCatFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              catFilter === 'all' ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Tous ({locations.length})
          </button>
          {mapCategories.map((cat) => (
            <button
              key={cat.key}
              type="button"
              onClick={() => setCatFilter(cat.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer ${
                catFilter === cat.key ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {renderCategoryIcon(cat.icon, 'w-3.5 h-3.5')}
              {cat.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => zoomByFactor(1 / 1.5)}
            disabled={zoom <= MIN_ZOOM + 1e-4}
            className="p-1.5 border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="font-mono text-xs text-slate-700 px-1.5 tabular-nums min-w-[54px] text-center">
            {formatZoomLabel(zoom)}
          </span>
          <button
            type="button"
            onClick={() => zoomByFactor(1.5)}
            disabled={zoom >= MAX_ZOOM - 1e-4}
            className="p-1.5 border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => updateTransform(1.25, { x: 0, y: -180 })}
            className="p-1.5 border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Map + Detail Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div
          ref={viewportRef}
          className={`${
            selected ? 'xl:col-span-8' : 'xl:col-span-12'
          } relative h-[620px] bg-[#0B1F3A] border border-slate-300 rounded-lg overflow-hidden overscroll-contain touch-none select-none ${
            placementMode !== 'none' ? 'cursor-crosshair' : isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
          onPointerDown={handleMapPointerDown}
          onPointerMove={handleMapPointerMove}
          onPointerUp={handleMapPointerUp}
          onPointerCancel={() => setIsDragging(false)}
        >
          <canvas ref={canvasRef} aria-label="Carte tactique DOA" className="block w-full h-full pointer-events-none" />

          {!loading && viewportSize.width > 0 && (
            <div className="absolute inset-0 pointer-events-none overflow-hidden">
              {filteredLocations.map((loc) => {
                const catMeta = categoryMap.get(loc.category);
                const isSelected = selected?.id === loc.id;
                const vx = currentMapLeft + (loc.pos_x / 100) * currentMapW;
                const vy = currentMapTop + (loc.pos_y / 100) * currentMapH;
                if (vx < -40 || vx > viewportSize.width + 40 || vy < -40 || vy > viewportSize.height + 40) {
                  return null;
                }
                return (
                  <button
                    key={loc.id}
                    type="button"
                    data-marker="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelected(loc);
                      setPlacementMode('none');
                    }}
                    style={{ left: `${vx}px`, top: `${vy}px`, transform: 'translate(-50%, -50%)' }}
                    className={`pointer-events-auto absolute group w-5 h-5 flex items-center justify-center cursor-pointer ${
                      isSelected ? 'z-20' : 'z-10 hover:z-20'
                    }`}
                    title={loc.name}
                  >
                    <span
                      className={`flex items-center justify-center w-3 h-3 rounded-full border border-white/90 shadow-sm transition-transform ${
                        catMeta?.markerBg || 'bg-slate-700'
                      } ${isSelected ? 'ring-2 ring-white/90 scale-125' : 'group-hover:scale-125'}`}
                    >
                      <span className="text-white">{renderCategoryIcon(loc.icon || catMeta?.icon || 'other', 'w-1.5 h-1.5')}</span>
                    </span>
                    <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full mb-1 px-2 py-0.5 bg-[#0B192C] text-white text-[11px] font-medium rounded whitespace-nowrap shadow">
                      {loc.name}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="absolute bottom-3 left-3 bg-[#0B192C]/90 text-white text-[11px] px-3 py-1.5 rounded-md border border-white/15 pointer-events-none">
            Glisser pour déplacer · Molette pour zoomer (jusqu’à x100) · Précision 4 décimales
          </div>
        </div>

        {selected && (
          <aside className="xl:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-4 max-h-[620px] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-700">
                  {renderCategoryIcon(selected.icon, 'w-3.5 h-3.5')}
                  <span>{categoryMap.get(selected.category)?.label || selected.category}</span>
                </div>
                <h2 className="text-lg font-bold text-slate-900">{selected.name}</h2>
                <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                  X {selected.pos_x.toFixed(4)}% · Y {selected.pos_y.toFixed(4)}%
                </div>
              </div>
              <button type="button" onClick={() => setSelected(null)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            {canSupervise && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => openModal(selected)}
                  className="px-3 py-1.5 text-xs font-medium bg-[#0B192C] text-white rounded-md hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Modifier
                </button>
                <button
                  type="button"
                  onClick={() => setPlacementMode('move')}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
                >
                  <Move className="w-3.5 h-3.5" />
                  Déplacer
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(selected)}
                  className="px-3 py-1.5 text-xs font-medium border border-red-200 text-red-700 rounded-md hover:bg-red-50 flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Supprimer
                </button>
              </div>
            )}

            {selected.images.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {selected.images.map((url, idx) => (
                  <img
                    key={idx}
                    src={resolveAssetUrl(url)}
                    alt={`${selected.name} ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-28 object-cover rounded-md border border-slate-200"
                  />
                ))}
              </div>
            )}

            <div className="space-y-3 text-sm">
              <div>
                <h3 className="text-xs font-semibold text-slate-500">Description</h3>
                <p className="text-slate-800 mt-0.5 whitespace-pre-wrap">{selected.description}</p>
              </div>
              {selected.sector && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-500">Secteur / Quartier</h3>
                  <p className="text-slate-800 mt-0.5">{selected.sector}</p>
                </div>
              )}
              {selected.risk_level && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-500">Niveau de risque</h3>
                  <p className="text-slate-800 mt-0.5">{selected.risk_level}</p>
                </div>
              )}
              {selected.instructions && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-500">Consignes opérationnelles</h3>
                  <p className="text-slate-800 mt-0.5 whitespace-pre-wrap">{selected.instructions}</p>
                </div>
              )}
              {selected.additional_info && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-500">Informations complémentaires</h3>
                  <p className="text-slate-800 mt-0.5 whitespace-pre-wrap">{selected.additional_info}</p>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Directory Below Map */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">Points répertoriés ({filteredLocations.length})</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredLocations.map((loc) => {
            const catMeta = categoryMap.get(loc.category);
            return (
              <button
                key={loc.id}
                type="button"
                onClick={() => setSelected(loc)}
                className={`p-3 border rounded-lg text-left transition-colors flex items-start gap-3 cursor-pointer ${
                  selected?.id === loc.id ? 'border-[#0B192C] bg-slate-50' : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-md text-white flex items-center justify-center shrink-0 ${
                    catMeta?.markerBg || 'bg-slate-700'
                  }`}
                >
                  {renderCategoryIcon(loc.icon || catMeta?.icon || 'other', 'w-4 h-4')}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-medium text-blue-700">{catMeta?.label || loc.category}</div>
                  <div className="text-sm font-semibold text-slate-900 truncate">{loc.name}</div>
                  <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                    {loc.pos_x.toFixed(4)}%, {loc.pos_y.toFixed(4)}%
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Add/Edit Location Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                {editing ? 'Modifier le point DOA' : 'Nouveau point sur la carte'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nom du point</label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Catégorie</label>
                  <select
                    value={form.category}
                    onChange={(e) => {
                      const cat = categoryMap.get(e.target.value);
                      setForm((p) => ({
                        ...p,
                        category: e.target.value,
                        icon: cat?.icon || e.target.value,
                      }));
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {mapCategories.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Coordonnée X (%) — jusqu’à 4 décimales
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    min={0}
                    max={100}
                    required
                    value={form.posX}
                    onChange={(e) => setForm((p) => ({ ...p, posX: Number(e.target.value) }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Coordonnée Y (%) — jusqu’à 4 décimales
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    min={0}
                    max={100}
                    required
                    value={form.posY}
                    onChange={(e) => setForm((p) => ({ ...p, posY: Number(e.target.value) }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  required
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Secteur / Quartier</label>
                  <input
                    type="text"
                    value={form.sector}
                    onChange={(e) => setForm((p) => ({ ...p, sector: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Niveau de risque</label>
                  <input
                    type="text"
                    value={form.riskLevel}
                    onChange={(e) => setForm((p) => ({ ...p, riskLevel: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Consignes particulières</label>
                  <textarea
                    rows={2}
                    value={form.instructions}
                    onChange={(e) => setForm((p) => ({ ...p, instructions: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Informations complémentaires</label>
                  <textarea
                    rows={2}
                    value={form.additionalInfo}
                    onChange={(e) => setForm((p) => ({ ...p, additionalInfo: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700">Photographies</label>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {uploading ? 'Téléversement...' : 'Ajouter une photo'}
                    <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
                  </label>
                </div>
                {form.images.length > 0 && (
                  <div className="flex flex-wrap gap-3">
                    {form.images.map((url, idx) => (
                      <div key={idx} className="relative w-24 h-20 rounded-lg overflow-hidden border border-slate-200">
                        <img src={resolveAssetUrl(url)} alt="" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setForm((p) => ({ ...p, images: p.images.filter((_, i) => i !== idx) }))}
                          className="absolute top-1 right-1 w-5 h-5 bg-slate-900/80 text-white rounded-full flex items-center justify-center text-xs cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg text-slate-700 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-sm bg-[#0B192C] text-white rounded-lg font-semibold hover:bg-slate-800 cursor-pointer"
                >
                  Enregistrer le point
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Supervision Map Categories & Icons Editor Modal */}
      {catManagerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">Gérer les catégories et icônes de la carte</h2>
              <button type="button" onClick={() => setCatManagerOpen(false)} className="p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveCategories} className="space-y-3">
              {draftCats.map((cat, idx) => (
                <div key={cat.key} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 border border-slate-200 rounded-lg">
                  <div className="sm:col-span-4">
                    <input
                      type="text"
                      required
                      value={cat.label}
                      onChange={(e) =>
                        setDraftCats((p) => p.map((c, i) => (i === idx ? { ...c, label: e.target.value } : c)))
                      }
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <select
                      value={cat.icon}
                      onChange={(e) =>
                        setDraftCats((p) => p.map((c, i) => (i === idx ? { ...c, icon: e.target.value } : c)))
                      }
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                    >
                      {ICON_CHOICES.map((ic) => (
                        <option key={ic.key} value={ic.key}>
                          {ic.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <select
                      value={cat.markerBg}
                      onChange={(e) => {
                        const col = COLOR_CHOICES.find((x) => x.markerBg === e.target.value) || COLOR_CHOICES[0]!;
                        setDraftCats((p) =>
                          p.map((c, i) =>
                            i === idx ? { ...c, markerBg: col.markerBg, colorClass: col.colorClass } : c
                          )
                        );
                      }}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                    >
                      {COLOR_CHOICES.map((col) => (
                        <option key={col.markerBg} value={col.markerBg}>
                          {col.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      disabled={draftCats.length <= 1}
                      onClick={() => setDraftCats((p) => p.filter((_, i) => i !== idx))}
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded disabled:opacity-30 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}

              <button
                type="button"
                onClick={() =>
                  setDraftCats((p) => [
                    ...p,
                    {
                      key: `cat_${Date.now().toString(36)}`,
                      label: 'Nouvelle catégorie',
                      icon: 'other',
                      colorClass: 'text-slate-700',
                      markerBg: 'bg-slate-700',
                    },
                  ])
                }
                className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Ajouter une catégorie
              </button>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setCatManagerOpen(false)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingCats}
                  className="px-4 py-2 text-sm bg-[#0B192C] text-white font-semibold rounded-lg cursor-pointer"
                >
                  {savingCats ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
