import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Car,
  ClipboardList,
  Clock,
  Map as MapIcon,
  Megaphone,
  Play,
  Shield,
  Square,
  Users,
  Wrench,
} from 'lucide-react';
import {
  apiFetch,
  formatDateTime,
  formatDuration,
  formatHoursCompact,
  isManager,
  PERMISSION_LABELS,
} from '../lib/api.ts';
import type { Announcement, DutyLog, NavSection, User } from '../types.ts';
import { ImageWithFallback } from './TacticalIllustrations.tsx';

interface DashboardData {
  stats: {
    totalAgents: number;
    onDutyCount: number;
    trainingsCount: number;
    locationsCount: number;
    pendingApplicationsCount: number | null;
    myTotalSeconds: number;
  };
  onDutyAgents: Array<{
    id: number;
    full_name: string;
    badge_number: string;
    sasp_rank: string;
    metro_role: string;
    avatar_url: string;
    start_time: string;
  }>;
  pinnedAnnouncements: Announcement[];
  recentAnnouncements: Announcement[];
  recentChanges: Array<{
    id: number;
    action_type: string;
    target_type: string;
    target_label: string;
    details: string;
    author_name: string;
    created_at: string;
  }>;
  myActiveShift: DutyLog | null;
}

interface DashboardViewProps {
  user: User;
  onNavigate: (section: NavSection) => void;
  onDutyStatusChanged: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  user,
  onNavigate,
  onDutyStatusChanged,
}) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dutyBusy, setDutyBusy] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const loadDashboard = async () => {
    try {
      const res = await apiFetch<DashboardData>('/api/dashboard');
      setData(res);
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
    try {
      await apiFetch('/api/duty/clock-in', { method: 'POST', body: JSON.stringify({}) });
      await loadDashboard();
      onDutyStatusChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de démarrer le service.');
    } finally {
      setDutyBusy(false);
    }
  };

  const handleClockOut = async () => {
    setDutyBusy(true);
    try {
      await apiFetch('/api/duty/clock-out', { method: 'POST', body: JSON.stringify({}) });
      await loadDashboard();
      onDutyStatusChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de clôturer le service.');
    } finally {
      setDutyBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-24 bg-white border border-slate-200 rounded-lg animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const canManage = isManager(user.permissionLevel);

  const shortcuts: Array<{ id: NavSection; label: string; desc: string; icon: React.ReactNode }> = [
    {
      id: 'trainings',
      label: 'Formations METRO',
      desc: 'Fiches tactiques & Google Docs',
      icon: <BookOpen className="w-5 h-5 text-blue-700" />,
    },
    {
      id: 'map',
      label: 'Carte interactive',
      desc: 'Sites tactiques & entraînements',
      icon: <MapIcon className="w-5 h-5 text-blue-700" />,
    },
    {
      id: 'duty-hours',
      label: 'Heures de service',
      desc: 'Vacations & classement unité',
      icon: <Clock className="w-5 h-5 text-blue-700" />,
    },
    {
      id: 'uniforms',
      label: 'Tenues réglementaires',
      desc: 'Catalogue et conditions de port',
      icon: <Shield className="w-5 h-5 text-blue-700" />,
    },
    {
      id: 'vehicles',
      label: 'Véhicules METRO',
      desc: 'Parc blindé & habilitations',
      icon: <Car className="w-5 h-5 text-blue-700" />,
    },
    {
      id: 'equipment',
      label: 'Équipements',
      desc: 'Armement & matériel tactique',
      icon: <Wrench className="w-5 h-5 text-blue-700" />,
    },
  ];

  if (canManage) {
    shortcuts.push({
      id: 'admin-applications',
      label: 'Gestion candidatures',
      desc: 'Dossiers & notation sur 20',
      icon: <ClipboardList className="w-5 h-5 text-blue-700" />,
    });
  }

  if (user.permissionLevel === 'staff') {
    shortcuts.push({
      id: 'admin-accounts',
      label: 'Comptes & État-major',
      desc: 'Création & permissions',
      icon: <Users className="w-5 h-5 text-blue-700" />,
    });
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
      )}

      {/* Duty Status Banner & Identity */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs text-slate-500">
            Nom de code : <span className="font-mono font-semibold text-slate-700">{user.username}</span> · {user.saspRank} · Matricule {user.badgeNumber} · {PERMISSION_LABELS[user.permissionLevel]}
          </div>
          <h1 className="text-2xl font-bold text-slate-900">
            Bonjour, {user.fullName}
          </h1>
          <p className="text-sm text-slate-600">
            Tableau de bord opérationnel de la Métropolitaine Unité d’Intervention.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {data?.myActiveShift ? (
            <>
              <div className="px-4 py-2 bg-emerald-50 border border-emerald-200 rounded-lg text-sm">
                <span className="text-emerald-800 font-medium">En service · </span>
                <span className="font-mono font-semibold text-emerald-900 tabular-nums">
                  {formatDuration(elapsedSeconds)}
                </span>
              </div>
              <button
                type="button"
                disabled={dutyBusy}
                onClick={handleClockOut}
                className="px-4 py-2.5 bg-red-700 text-white text-sm font-semibold rounded-lg hover:bg-red-800 disabled:opacity-50 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Square className="w-4 h-4" />
                Fin de service
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={dutyBusy}
              onClick={handleClockIn}
              className="px-5 py-2.5 bg-[#0B192C] text-white text-sm font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-4 h-4" />
              Prise de service
            </button>
          )}
        </div>
      </div>

      {/* 4-column KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Agents METRO actifs</div>
          <div className="text-3xl font-bold text-slate-900 font-mono tabular-nums">
            {data?.stats.totalAgents ?? 0}
          </div>
          <div className="text-xs text-slate-500">Effectif accrédité</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Agents en service</div>
          <div className="text-3xl font-bold text-emerald-700 font-mono tabular-nums">
            {data?.stats.onDutyCount ?? 0}
          </div>
          <div className="text-xs text-slate-500">Vacations actives en cours</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Formations disponibles</div>
          <div className="text-3xl font-bold text-slate-900 font-mono tabular-nums">
            {data?.stats.trainingsCount ?? 0}
          </div>
          <div className="text-xs text-slate-500">
            {data?.stats.locationsCount ?? 0} lieux répertoriés sur carte
          </div>
        </div>

        {canManage && data?.stats.pendingApplicationsCount !== null ? (
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-1">
            <div className="text-xs font-medium text-slate-500">Candidatures en attente</div>
            <div className="text-3xl font-bold text-blue-700 font-mono tabular-nums">
              {data?.stats.pendingApplicationsCount ?? 0}
            </div>
            <button
              type="button"
              onClick={() => onNavigate('admin-applications')}
              className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
            >
              Traiter les dossiers →
            </button>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-1">
            <div className="text-xs font-medium text-slate-500">Mes heures METRO</div>
            <div className="text-3xl font-bold text-slate-900 font-mono tabular-nums">
              {formatHoursCompact(data?.stats.myTotalSeconds ?? 0)}
            </div>
            <button
              type="button"
              onClick={() => onNavigate('duty-hours')}
              className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
            >
              Consulter mes vacations →
            </button>
          </div>
        )}
      </div>

      {/* Pinned & Important Announcements + On-Duty Agents */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-[#0B192C]" />
              <h2 className="text-base font-semibold text-slate-900">Annonces importantes</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('announcements')}
              className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
            >
              Toutes les annonces
            </button>
          </div>

          {(data?.pinnedAnnouncements.length ? data.pinnedAnnouncements : data?.recentAnnouncements || []).length === 0 ? (
            <p className="text-sm text-slate-500 py-4">Aucune annonce publiée pour le moment.</p>
          ) : (
            <div className="divide-y divide-slate-200">
              {(data?.pinnedAnnouncements.length ? data.pinnedAnnouncements : data?.recentAnnouncements || []).map(
                (ann) => (
                  <article key={ann.id} className="py-3.5 first:pt-0 last:pb-0 space-y-1.5">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-blue-700">{ann.category}</span>
                      <span>·</span>
                      <span>{ann.author_name}</span>
                      <span>·</span>
                      <span className="font-mono tabular-nums">{formatDateTime(ann.created_at)}</span>
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900">{ann.title}</h3>
                    <p className="text-sm text-slate-600 line-clamp-3 leading-relaxed">{ann.content}</p>
                  </article>
                )
              )}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Effectif en service</h2>
            <span className="font-mono text-xs font-semibold text-emerald-700 tabular-nums">
              {data?.onDutyAgents.length ?? 0} actif(s)
            </span>
          </div>

          {!data?.onDutyAgents.length ? (
            <div className="py-6 text-center text-sm text-slate-500">
              Aucun agent METRO actuellement en vacation.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {data.onDutyAgents.map((ag) => (
                <div key={ag.id} className="py-2.5 flex items-center gap-3">
                  <ImageWithFallback
                    src={ag.avatar_url}
                    alt={ag.full_name}
                    kind="avatar"
                    className="w-9 h-9 rounded-full object-cover shrink-0 text-xs"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-slate-900 truncate">{ag.full_name}</div>
                    <div className="text-xs text-slate-500 truncate">
                      {ag.sasp_rank} · #{ag.badge_number}
                    </div>
                  </div>
                  <div className="text-xs font-mono text-emerald-700 tabular-nums shrink-0">
                    {new Date(ag.start_time).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Shortcuts + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Raccourcis opérationnels</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {shortcuts.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className="flex items-center justify-between gap-3 p-3.5 border border-slate-200 rounded-lg hover:bg-slate-50 hover:border-slate-300 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-md bg-slate-100 flex items-center justify-center shrink-0">
                    {item.icon}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">{item.label}</div>
                    <div className="text-xs text-slate-500 truncate">{item.desc}</div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Dernières modifications</h2>
            {(user.permissionLevel === 'commander' || user.permissionLevel === 'staff') && (
              <button
                type="button"
                onClick={() => onNavigate('admin-audit')}
                className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
              >
                Historique complet
              </button>
            )}
          </div>

          {!data?.recentChanges.length ? (
            <p className="text-sm text-slate-500 py-4">Aucune modification récente enregistrée.</p>
          ) : (
            <div className="divide-y divide-slate-200">
              {data.recentChanges.map((log) => (
                <div key={log.id} className="py-2.5 first:pt-0 last:pb-0 space-y-0.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="font-medium text-slate-700 truncate">{log.action_type}</span>
                    <span className="font-mono tabular-nums shrink-0">
                      {new Date(log.created_at).toLocaleDateString('fr-FR')}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-slate-900 truncate">{log.target_label}</div>
                  <div className="text-xs text-slate-500 truncate">Par {log.author_name}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
