import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Briefcase,
  Car,
  Clock,
  Eye,
  EyeOff,
  FileText,
  FolderSearch,
  GraduationCap,
  Map as MapIcon,
  Megaphone,
  PackageCheck,
  Pin,
  Play,
  Shirt,
  Sliders,
  Square,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  apiFetch,
  formatDateTime,
  formatDuration,
  isSupervision,
  PERMISSION_LABELS,
} from '../lib/api.ts';
import type { DashboardPayload, SiteConfig, User } from '../types.ts';
import { ImageWithFallback } from './TacticalIllustrations.tsx';

interface DashboardViewProps {
  user: User;
  siteConfig: SiteConfig;
  onConfigUpdated: (cfg: SiteConfig) => void;
  onNavigate: (section: string) => void;
  onDutyStatusChanged: () => void;
}

const SHORTCUT_CATALOG: Record<
  string,
  { label: string; desc: string; icon: React.ReactNode }
> = {
  informants: { label: 'Indicateurs', desc: 'Sources & fiabilité', icon: <UserCheck className="w-4 h-4" /> },
  wanted: { label: 'Avis de recherche', desc: 'Mandats & suspects', icon: <FolderSearch className="w-4 h-4" /> },
  seizures: { label: 'Saisies', desc: 'PV & scellés', icon: <PackageCheck className="w-4 h-4" /> },
  cases: { label: 'Dossiers d’enquête', desc: 'Procédures & suivi', icon: <Briefcase className="w-4 h-4" /> },
  trainings: { label: 'Formations DOA', desc: 'Protocoles & cours', icon: <GraduationCap className="w-4 h-4" /> },
  uniforms: { label: 'Tenues DOA', desc: 'Dotations & équipements', icon: <Shirt className="w-4 h-4" /> },
  vehicles: { label: 'Véhicules DOA', desc: 'Flotte & restrictions', icon: <Car className="w-4 h-4" /> },
  map: { label: 'Carte interactive', desc: 'Secteurs & labos', icon: <MapIcon className="w-4 h-4" /> },
  regulations: { label: 'Règlement DOA', desc: 'Chapitres & doctrine', icon: <BookOpen className="w-4 h-4" /> },
  'pdf-center': { label: 'Documents PDF', desc: 'Export Discord & modèles', icon: <FileText className="w-4 h-4" /> },
  agents: { label: 'Annuaire agents', desc: 'Effectifs & statuts', icon: <Users className="w-4 h-4" /> },
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  user,
  siteConfig,
  onConfigUpdated,
  onNavigate,
  onDutyStatusChanged,
}) => {
  const canSupervise = isSupervision(user.permissionLevel);
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dutyBusy, setDutyBusy] = useState(false);
  const [shiftNotes, setShiftNotes] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Dashboard Customization Modal for Supervision
  const [customOpen, setCustomOpen] = useState(false);
  const [draftDash, setDraftDash] = useState(siteConfig.dashboard);
  const [savingCustom, setSavingCustom] = useState(false);

  const loadDashboard = async () => {
    try {
      const payload = await apiFetch<DashboardPayload>('/api/dashboard');
      setData(payload);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement du tableau de bord.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
  }, []);

  useEffect(() => {
    setDraftDash(siteConfig.dashboard);
  }, [siteConfig.dashboard]);

  useEffect(() => {
    if (!data?.myActiveShift) {
      setElapsedSeconds(0);
      return;
    }
    const updateElapsed = () => {
      const startMs = new Date(data.myActiveShift!.start_time).getTime();
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    };
    updateElapsed();
    const timer = window.setInterval(updateElapsed, 1000);
    return () => window.clearInterval(timer);
  }, [data?.myActiveShift]);

  const handleClockIn = async () => {
    setDutyBusy(true);
    setError(null);
    try {
      await apiFetch('/api/duty/clock-in', {
        method: 'POST',
        body: JSON.stringify({ notes: shiftNotes }),
      });
      setShiftNotes('');
      await loadDashboard();
      onDutyStatusChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de prendre votre service.');
    } finally {
      setDutyBusy(false);
    }
  };

  const handleClockOut = async () => {
    setDutyBusy(true);
    setError(null);
    try {
      await apiFetch('/api/duty/clock-out', {
        method: 'POST',
        body: JSON.stringify({ notes: shiftNotes || undefined }),
      });
      setShiftNotes('');
      await loadDashboard();
      onDutyStatusChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de terminer votre service.');
    } finally {
      setDutyBusy(false);
    }
  };

  const saveDashboardCustomization = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCustom(true);
    try {
      const updated = await apiFetch<SiteConfig>('/api/config', {
        method: 'PUT',
        body: JSON.stringify({
          dashboard: draftDash,
          changeSectionLabel: 'Personnalisation du tableau de bord',
        }),
      });
      onConfigUpdated(updated);
      setCustomOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement.');
    } finally {
      setSavingCustom(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-28 bg-white border border-slate-200 rounded-lg animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const stats = data?.stats;
  const dashCfg = siteConfig.dashboard;

  const getKpiValue = (key: string): string | number => {
    if (!stats) return 0;
    switch (key) {
      case 'totalAgents':
        return stats.totalAgents;
      case 'onDutyCount':
        return stats.onDutyCount;
      case 'informantsCount':
        return stats.informantsCount;
      case 'wantedActiveCount':
        return stats.wantedActiveCount;
      case 'seizuresCount':
        return stats.seizuresCount;
      case 'openCasesCount':
        return stats.openCasesCount;
      default:
        return 0;
    }
  };

  const visibleKpis = [...(dashCfg.kpiCards || [])]
    .filter((k) => k.visible)
    .sort((a, b) => a.order - b.order);

  return (
    <div className="space-y-6">
      {/* Header Row with Supervision Customize Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{dashCfg.welcomeTitle}</h1>
          <p className="text-sm text-slate-600 mt-1">{dashCfg.welcomeSubtitle}</p>
        </div>
        {canSupervise && (
          <button
            type="button"
            onClick={() => setCustomOpen(true)}
            className="px-4 py-2 text-xs font-semibold border border-slate-300 bg-white text-slate-800 rounded-lg hover:bg-slate-50 flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sliders className="w-4 h-4" />
            Personnaliser le tableau de bord
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
      )}

      {/* Duty Clock-In Banner */}
      {dashCfg.showDutyBanner && (
        <div className="bg-[#0B192C] text-white rounded-lg p-6 border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <span className="font-mono">Matricule #{user.badgeNumber}</span>
              <span>·</span>
              <span>{user.saspRank}</span>
              <span>·</span>
              <span>{PERMISSION_LABELS[user.permissionLevel]}</span>
            </div>
            <h2 className="text-xl font-bold tracking-tight">Bonjour, {user.fullName}</h2>
            <p className="text-sm text-slate-300">
              {data?.myActiveShift ? (
                <span>
                  En service DOA depuis{' '}
                  <strong className="font-mono text-white tabular-nums">{formatDuration(elapsedSeconds)}</strong>
                </span>
              ) : (
                <span>Vous êtes actuellement hors service. Démarrez votre vacation DOA ci-contre.</span>
              )}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <input
              type="text"
              value={shiftNotes}
              onChange={(e) => setShiftNotes(e.target.value)}
              placeholder="Note de vacation (optionnel)..."
              className="px-3.5 py-2.5 text-sm bg-white/10 border border-white/20 rounded-lg text-white placeholder:text-slate-400 focus:outline-none focus:border-white/50 min-w-[220px]"
            />
            {data?.myActiveShift ? (
              <button
                type="button"
                disabled={dutyBusy}
                onClick={handleClockOut}
                className="px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Square className="w-4 h-4" />
                Fin de service
              </button>
            ) : (
              <button
                type="button"
                disabled={dutyBusy}
                onClick={handleClockIn}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Play className="w-4 h-4" />
                Prise de service
              </button>
            )}
          </div>
        </div>
      )}

      {/* KPI Strip */}
      {visibleKpis.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {visibleKpis.map((kpi) => {
            const targetSection =
              kpi.key === 'totalAgents'
                ? 'agents'
                : kpi.key === 'onDutyCount'
                ? 'duty-hours'
                : kpi.key === 'informantsCount'
                ? 'informants'
                : kpi.key === 'wantedActiveCount'
                ? 'wanted'
                : kpi.key === 'seizuresCount'
                ? 'seizures'
                : 'cases';

            return (
              <button
                key={kpi.key}
                type="button"
                onClick={() => onNavigate(targetSection)}
                className="bg-white border border-slate-200 rounded-lg p-4 text-left hover:border-slate-300 transition-colors cursor-pointer"
              >
                <div className="text-xs font-medium text-slate-500">{kpi.label}</div>
                <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{getKpiValue(kpi.key)}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{kpi.subtitle}</div>
              </button>
            );
          })}
        </div>
      )}

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 cols: Announcements + Shortcuts */}
        <div className="lg:col-span-2 space-y-6">
          {dashCfg.showAnnouncements && (
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div className="flex items-center gap-2">
                  <Megaphone className="w-4 h-4 text-[#0B192C]" />
                  <h2 className="text-base font-semibold text-slate-900">Annonces internes & Notes de service</h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('announcements')}
                  className="text-xs font-semibold text-blue-700 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  Toutes les annonces
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {(data?.recentAnnouncements || []).length === 0 ? (
                <p className="text-sm text-slate-500 py-4 text-center">Aucune annonce publiée pour le moment.</p>
              ) : (
                <div className="space-y-3">
                  {data!.recentAnnouncements.map((a) => (
                    <div key={a.id} className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {a.is_pinned && <Pin className="w-3.5 h-3.5 text-amber-600 shrink-0" />}
                          <span className="text-xs font-semibold text-blue-700">{a.category}</span>
                          <span className="text-sm font-semibold text-slate-900 truncate">{a.title}</span>
                        </div>
                        <span className="text-[11px] text-slate-500 shrink-0">{formatDateTime(a.created_at)}</span>
                      </div>
                      <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">{a.content}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {dashCfg.showShortcuts && (
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <h2 className="text-base font-semibold text-slate-900">Accès rapides DOA</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {(dashCfg.shortcutIds || []).map((sid) => {
                  const meta = SHORTCUT_CATALOG[sid];
                  if (!meta) return null;
                  return (
                    <button
                      key={sid}
                      type="button"
                      onClick={() => onNavigate(sid)}
                      className="p-3.5 border border-slate-200 rounded-lg text-left hover:border-[#0B192C] hover:bg-slate-50 transition-colors space-y-1.5 cursor-pointer"
                    >
                      <div className="w-8 h-8 rounded-md bg-[#0B192C] text-white flex items-center justify-center">
                        {meta.icon}
                      </div>
                      <div className="text-xs font-semibold text-slate-900">{meta.label}</div>
                      <div className="text-[11px] text-slate-500">{meta.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right col: On-duty agents + Recent activity */}
        <div className="space-y-6">
          {dashCfg.showOnDutyAgents && (
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-emerald-700" />
                  <h2 className="text-base font-semibold text-slate-900">Agents en service</h2>
                </div>
                <span className="text-xs font-semibold text-emerald-700 tabular-nums">
                  {data?.onDutyAgents.length || 0} actif(s)
                </span>
              </div>

              {(data?.onDutyAgents || []).length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">Aucun agent DOA en service actuellement.</p>
              ) : (
                <div className="space-y-2.5">
                  {data!.onDutyAgents.map((ag) => (
                    <div key={ag.id} className="flex items-center gap-3 p-2 rounded-lg border border-slate-100 bg-slate-50">
                      <ImageWithFallback
                        src={ag.avatar_url}
                        alt={ag.full_name}
                        kind="avatar"
                        className="w-9 h-9 rounded-full object-cover shrink-0 text-xs"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-slate-900 truncate">{ag.full_name}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          #{ag.badge_number} · {ag.sasp_rank} {ag.doa_role ? `· ${ag.doa_role}` : ''}
                        </div>
                      </div>
                      <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                        {ag.duty_status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {dashCfg.showRecentActivity && (
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-[#0B192C]" />
                  <h2 className="text-base font-semibold text-slate-900">Dernières activités</h2>
                </div>
                {canSupervise && (
                  <button
                    type="button"
                    onClick={() => onNavigate('admin-audit')}
                    className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    Historique
                  </button>
                )}
              </div>

              {(data?.recentChanges || []).length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">Aucune activité récente enregistrée.</p>
              ) : (
                <div className="space-y-2.5">
                  {data!.recentChanges.map((ch) => (
                    <div key={ch.id} className="text-xs border-l-2 border-[#0B192C] pl-3 py-0.5 space-y-0.5">
                      <div className="font-semibold text-slate-900">
                        {ch.action_type} · <span className="text-slate-600">{ch.target_label}</span>
                      </div>
                      <div className="text-slate-500 line-clamp-1">{ch.details}</div>
                      <div className="text-[10px] text-slate-400">
                        {ch.author_name} · {formatDateTime(ch.created_at)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Supervision Dashboard Customization Modal */}
      {customOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">Personnaliser le tableau de bord DOA</h2>
              <button type="button" onClick={() => setCustomOpen(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={saveDashboardCustomization} className="space-y-5">
              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Titre du tableau de bord</label>
                  <input
                    type="text"
                    required
                    value={draftDash.welcomeTitle}
                    onChange={(e) => setDraftDash((p) => ({ ...p, welcomeTitle: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Sous-titre</label>
                  <input
                    type="text"
                    value={draftDash.welcomeSubtitle}
                    onChange={(e) => setDraftDash((p) => ({ ...p, welcomeSubtitle: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">Blocs affichés</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    { key: 'showDutyBanner', label: 'Bannière prise/fin de service' },
                    { key: 'showAnnouncements', label: 'Annonces internes' },
                    { key: 'showOnDutyAgents', label: 'Agents en service' },
                    { key: 'showShortcuts', label: 'Raccourcis rapides' },
                    { key: 'showRecentActivity', label: 'Dernières activités' },
                  ].map((item) => (
                    <label key={item.key} className="flex items-center gap-2 p-2.5 border border-slate-200 rounded-lg text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(draftDash[item.key as keyof typeof draftDash])}
                        onChange={(e) =>
                          setDraftDash((p) => ({ ...p, [item.key]: e.target.checked }))
                        }
                      />
                      <span className="font-medium text-slate-800">{item.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">Indicateurs KPI (libellés & visibilité)</div>
                <div className="space-y-2">
                  {draftDash.kpiCards.map((kpi, idx) => (
                    <div key={kpi.key} className="flex items-center gap-2 p-2 border border-slate-200 rounded-lg">
                      <button
                        type="button"
                        onClick={() =>
                          setDraftDash((p) => ({
                            ...p,
                            kpiCards: p.kpiCards.map((k, i) => (i === idx ? { ...k, visible: !k.visible } : k)),
                          }))
                        }
                        className="p-1.5 border border-slate-200 rounded text-slate-600 hover:bg-slate-50 cursor-pointer"
                        title={kpi.visible ? 'Masquer' : 'Afficher'}
                      >
                        {kpi.visible ? <Eye className="w-3.5 h-3.5 text-emerald-700" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>
                      <input
                        type="text"
                        value={kpi.label}
                        onChange={(e) =>
                          setDraftDash((p) => ({
                            ...p,
                            kpiCards: p.kpiCards.map((k, i) => (i === idx ? { ...k, label: e.target.value } : k)),
                          }))
                        }
                        className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                      />
                      <input
                        type="text"
                        value={kpi.subtitle}
                        onChange={(e) =>
                          setDraftDash((p) => ({
                            ...p,
                            kpiCards: p.kpiCards.map((k, i) => (i === idx ? { ...k, subtitle: e.target.value } : k)),
                          }))
                        }
                        className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">Raccourcis affichés</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {Object.entries(SHORTCUT_CATALOG).map(([sid, meta]) => {
                    const checked = draftDash.shortcutIds.includes(sid);
                    return (
                      <label key={sid} className="flex items-center gap-2 p-2 border border-slate-200 rounded-lg text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setDraftDash((p) => ({
                              ...p,
                              shortcutIds: e.target.checked
                                ? [...p.shortcutIds, sid]
                                : p.shortcutIds.filter((x) => x !== sid),
                            }))
                          }
                        />
                        <span>{meta.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setCustomOpen(false)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg text-slate-700 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingCustom}
                  className="px-5 py-2 text-sm bg-[#0B192C] text-white rounded-lg font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  {savingCustom ? 'Enregistrement...' : 'Enregistrer la personnalisation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
