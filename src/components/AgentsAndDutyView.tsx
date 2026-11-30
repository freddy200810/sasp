import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Clock,
  Edit3,
  History,
  Play,
  Search,
  Square,
  Upload,
  X,
} from 'lucide-react';
import {
  apiFetch,
  formatDateTime,
  formatDuration,
  formatHoursCompact,
  isManager,
  SASP_RANKS,
  uploadImage,
} from '../lib/api.ts';
import type { DutyCorrection, DutyLog, User } from '../types.ts';
import { ImageWithFallback } from './TacticalIllustrations.tsx';

export const AgentsView: React.FC<{ user: User }> = ({ user }) => {
  const canEdit = isManager(user.permissionLevel);
  const [agents, setAgents] = useState<User[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'on' | 'off'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<User | null>(null);
  const [form, setForm] = useState({
    fullName: '',
    badgeNumber: '',
    saspRank: '',
    metroRole: '',
    avatarUrl: '',
  });
  const [uploading, setUploading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<User[]>('/api/agents');
      setAgents(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement des agents.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const openEdit = (ag: User) => {
    setEditing(ag);
    setForm({
      fullName: ag.fullName,
      badgeNumber: ag.badgeNumber,
      saspRank: ag.saspRank,
      metroRole: ag.metroRole,
      avatarUrl: ag.avatarUrl,
    });
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadImage(file);
      setForm((p) => ({ ...p, avatarUrl: url }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du téléversement.');
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    try {
      await apiFetch(`/api/agents/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify(form),
      });
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la mise à jour.');
    }
  };

  const filtered = useMemo(() => {
    return agents.filter((a) => {
      if (statusFilter === 'on' && !a.isOnDuty) return false;
      if (statusFilter === 'off' && a.isOnDuty) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          a.fullName.toLowerCase().includes(q) ||
          a.username.toLowerCase().includes(q) ||
          a.badgeNumber.toLowerCase().includes(q) ||
          a.saspRank.toLowerCase().includes(q) ||
          a.metroRole.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [agents, statusFilter, search]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Effectifs de l’unité METRO</h1>
        <p className="text-sm text-slate-600 mt-1">
          Annuaire opérationnel des agents, grades SASP, statut de service et cumul d’heures.
        </p>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg p-3">
        <div className="flex items-center gap-1">
          {[
            { id: 'all', label: `Tous (${agents.length})` },
            { id: 'on', label: `En service (${agents.filter((a) => a.isOnDuty).length})` },
            { id: 'off', label: `Hors service (${agents.filter((a) => !a.isOnDuty).length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id as 'all' | 'on' | 'off')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                statusFilter === tab.id ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative min-w-[240px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher agent, nom de code ou matricule..."
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg"
          />
        </div>
      </div>

      {loading ? (
        <div className="h-48 bg-white border border-slate-200 rounded-lg animate-pulse" />
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center text-sm text-slate-500">
          Aucun agent ne correspond à votre recherche.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((ag) => (
            <div key={ag.id} className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start gap-4">
                <ImageWithFallback
                  src={ag.avatarUrl}
                  alt={ag.fullName}
                  kind="avatar"
                  className="w-14 h-14 rounded-lg object-cover shrink-0 text-base"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-slate-900 truncate">{ag.fullName}</h2>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => openEdit(ag)}
                        title="Modifier les informations de l’agent"
                        className="p-1.5 border border-slate-200 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-50 cursor-pointer shrink-0"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="text-xs text-slate-600">
                    <span className="font-mono font-semibold text-slate-800">#{ag.badgeNumber}</span> · {ag.saspRank}
                  </div>
                  <div className="text-xs text-slate-500">
                    Nom de code : <span className="font-mono font-semibold text-slate-700">{ag.username}</span>
                  </div>
                  {ag.metroRole && (
                    <div className="text-xs text-blue-700 font-medium">{ag.metroRole}</div>
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className={`font-semibold ${ag.isOnDuty ? 'text-emerald-700' : 'text-slate-500'}`}>
                  {ag.isOnDuty ? 'En service' : 'Hors service'}
                </span>
                <span className="font-mono font-semibold text-slate-800 tabular-nums">
                  {formatHoursCompact(ag.totalSeconds || 0)} effectuées
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Informations de l’agent</h2>
              <button type="button" onClick={() => setEditing(null)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="flex items-center gap-4">
                <ImageWithFallback
                  src={form.avatarUrl}
                  alt={form.fullName}
                  kind="avatar"
                  className="w-16 h-16 rounded-lg object-cover shrink-0 text-lg"
                />
                <div>
                  <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {uploading ? 'Téléversement...' : 'Changer la photo de profil'}
                    <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nom et prénom</label>
                  <input
                    type="text"
                    required
                    value={form.fullName}
                    onChange={(e) => setForm((p) => ({ ...p, fullName: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Matricule</label>
                  <input
                    type="text"
                    required
                    value={form.badgeNumber}
                    onChange={(e) => setForm((p) => ({ ...p, badgeNumber: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Grade SASP</label>
                  <select
                    value={form.saspRank}
                    onChange={(e) => setForm((p) => ({ ...p, saspRank: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {SASP_RANKS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fonction METRO</label>
                  <input
                    type="text"
                    value={form.metroRole}
                    onChange={(e) => setForm((p) => ({ ...p, metroRole: e.target.value }))}
                    placeholder="Ex: Point Man, Marksman, Breacher..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg text-slate-700 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm bg-[#0B192C] text-white rounded-lg font-semibold hover:bg-slate-800 cursor-pointer"
                >
                  Enregistrer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

interface LeaderboardEntry {
  id: number;
  full_name: string;
  badge_number: string;
  sasp_rank: string;
  metro_role: string;
  avatar_url: string;
  total_seconds: number;
  shift_count: number;
}

export const DutyHoursView: React.FC<{ user: User; onDutyStatusChanged: () => void }> = ({
  user,
  onDutyStatusChanged,
}) => {
  const canManage = isManager(user.permissionLevel);
  const [tab, setTab] = useState<'logs' | 'leaderboard' | 'corrections'>('logs');
  const [period, setPeriod] = useState<'all' | 'week' | 'month' | 'custom'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [agents, setAgents] = useState<User[]>([]);

  const [logs, setLogs] = useState<DutyLog[]>([]);
  const [corrections, setCorrections] = useState<DutyCorrection[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [myActiveShift, setMyActiveShift] = useState<DutyLog | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [shiftNote, setShiftNote] = useState('');
  const [dutyBusy, setDutyBusy] = useState(false);

  const [correctingLog, setCorrectingLog] = useState<DutyLog | null>(null);
  const [corrForm, setCorrForm] = useState({
    newStartTime: '',
    newEndTime: '',
    reason: '',
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const toLocalInput = (iso: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ period });
      if (period === 'custom') {
        if (fromDate) qs.set('from', fromDate);
        if (toDate) qs.set('to', toDate);
      }
      if (canManage && selectedUserId) {
        qs.set('userId', selectedUserId);
      }

      const lbPeriod = period === 'custom' ? 'all' : period;
      const [logsRes, lbRes, agentsRes, dashRes] = await Promise.all([
        apiFetch<{ logs: DutyLog[]; corrections: DutyCorrection[] }>(`/api/duty/logs?${qs.toString()}`),
        apiFetch<LeaderboardEntry[]>(`/api/duty/leaderboard?period=${lbPeriod}`),
        canManage ? apiFetch<User[]>('/api/agents') : Promise.resolve([]),
        apiFetch<{ myActiveShift: DutyLog | null }>('/api/dashboard'),
      ]);

      setLogs(logsRes.logs);
      setCorrections(logsRes.corrections);
      setLeaderboard(lbRes);
      if (canManage) setAgents(agentsRes);
      setMyActiveShift(dashRes.myActiveShift);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement des vacations.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [period, selectedUserId, fromDate, toDate]);

  useEffect(() => {
    if (!myActiveShift) {
      setElapsedSeconds(0);
      return;
    }
    const tick = () => {
      const startMs = new Date(myActiveShift.start_time).getTime();
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [myActiveShift]);

  const handleClockIn = async () => {
    setDutyBusy(true);
    try {
      await apiFetch('/api/duty/clock-in', {
        method: 'POST',
        body: JSON.stringify({ notes: shiftNote }),
      });
      setShiftNote('');
      await loadData();
      onDutyStatusChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la prise de service.');
    } finally {
      setDutyBusy(false);
    }
  };

  const handleClockOut = async () => {
    setDutyBusy(true);
    try {
      await apiFetch('/api/duty/clock-out', {
        method: 'POST',
        body: JSON.stringify(shiftNote ? { notes: shiftNote } : {}),
      });
      setShiftNote('');
      await loadData();
      onDutyStatusChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la fin de service.');
    } finally {
      setDutyBusy(false);
    }
  };

  const openCorrection = (log: DutyLog) => {
    setCorrectingLog(log);
    setCorrForm({
      newStartTime: toLocalInput(log.start_time),
      newEndTime: toLocalInput(log.end_time || new Date().toISOString()),
      reason: '',
    });
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctingLog) return;
    try {
      await apiFetch(`/api/duty/logs/${correctingLog.id}/correct`, {
        method: 'POST',
        body: JSON.stringify({
          newStartTime: new Date(corrForm.newStartTime).toISOString(),
          newEndTime: new Date(corrForm.newEndTime).toISOString(),
          reason: corrForm.reason,
        }),
      });
      setCorrectingLog(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la correction.');
    }
  };

  const totalDisplayedSeconds = useMemo(
    () => logs.reduce((acc, l) => acc + (l.end_time ? l.duration_seconds : 0), 0),
    [logs]
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Heures de service METRO</h1>
        <p className="text-sm text-slate-600 mt-1">
          Pointage automatique des prises et fins de service, classement et relevés par période.
        </p>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
      )}

      {/* Clock in / Clock out card */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-medium text-slate-500">Mon poste actuel</div>
          {myActiveShift ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-base font-bold text-emerald-700">En service depuis {formatDateTime(myActiveShift.start_time)}</span>
              <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                {formatDuration(elapsedSeconds)}
              </span>
            </div>
          ) : (
            <div className="text-base font-semibold text-slate-900">Hors service</div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <input
            type="text"
            value={shiftNote}
            onChange={(e) => setShiftNote(e.target.value)}
            placeholder="Note de vacation (optionnel)..."
            className="px-3.5 py-2 text-sm border border-slate-300 rounded-lg min-w-[220px]"
          />
          {myActiveShift ? (
            <button
              type="button"
              disabled={dutyBusy}
              onClick={handleClockOut}
              className="px-5 py-2.5 bg-red-700 text-white text-sm font-semibold rounded-lg hover:bg-red-800 disabled:opacity-50 flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="w-4 h-4" />
              Fin de service
            </button>
          ) : (
            <button
              type="button"
              disabled={dutyBusy}
              onClick={handleClockIn}
              className="px-5 py-2.5 bg-[#0B192C] text-white text-sm font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-50 flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-4 h-4" />
              Prise de service
            </button>
          )}
        </div>
      </div>

      {/* Tabs & Period filters */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg p-3">
        <div className="flex items-center gap-1 flex-wrap">
          <button
            type="button"
            onClick={() => setTab('logs')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer ${
              tab === 'logs' ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            Historique des vacations
          </button>
          <button
            type="button"
            onClick={() => setTab('leaderboard')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer ${
              tab === 'leaderboard' ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Award className="w-3.5 h-3.5" />
            Classement des agents
          </button>
          <button
            type="button"
            onClick={() => setTab('corrections')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer ${
              tab === 'corrections' ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Corrections ({corrections.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value as 'all' | 'week' | 'month' | 'custom')}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="all">Toutes les périodes</option>
            <option value="week">7 derniers jours</option>
            <option value="month">Mois en cours</option>
            <option value="custom">Période personnalisée</option>
          </select>

          {period === 'custom' && (
            <>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg"
              />
            </>
          )}

          {canManage && tab === 'logs' && (
            <select
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Tous les agents</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.fullName} (#{a.badgeNumber})
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {loading ? (
        <div className="h-48 bg-white border border-slate-200 rounded-lg animate-pulse" />
      ) : tab === 'logs' ? (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
            <span>{logs.length} vacation(s) affichée(s)</span>
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              Cumul affiché : {formatDuration(totalDisplayedSeconds)}
            </span>
          </div>

          {logs.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Aucune vacation enregistrée sur cette période.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold text-slate-600 bg-slate-50/50">
                    <th className="py-2.5 px-4">Agent</th>
                    <th className="py-2.5 px-4">Prise de service</th>
                    <th className="py-2.5 px-4">Fin de service</th>
                    <th className="py-2.5 px-4 text-right">Durée</th>
                    <th className="py-2.5 px-4">Note</th>
                    {canManage && <th className="py-2.5 px-4 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {logs.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{l.full_name}</div>
                        <div className="text-xs text-slate-500 font-mono">
                          #{l.badge_number} · {l.sasp_rank}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums">
                        {formatDateTime(l.start_time)}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs tabular-nums">
                        {l.end_time ? (
                          <span className="text-slate-700">{formatDateTime(l.end_time)}</span>
                        ) : (
                          <span className="text-emerald-700 font-semibold">En cours</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {l.end_time ? formatDuration(l.duration_seconds) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 max-w-[200px] truncate">
                        {l.notes || '—'}
                      </td>
                      {canManage && (
                        <td className="py-2.5 px-4 text-right">
                          {l.end_time && (
                            <button
                              type="button"
                              onClick={() => openCorrection(l)}
                              className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded hover:bg-slate-100 text-slate-700 cursor-pointer"
                            >
                              Corriger
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : tab === 'leaderboard' ? (
        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4 w-16">Rang</th>
                <th className="py-3 px-4">Agent METRO</th>
                <th className="py-3 px-4">Grade SASP</th>
                <th className="py-3 px-4 text-right">Vacations</th>
                <th className="py-3 px-4 text-right">Temps total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {leaderboard.map((row, idx) => (
                <tr key={row.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-mono text-xs font-bold text-slate-700 tabular-nums">
                    #{idx + 1}
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-3">
                      <ImageWithFallback
                        src={row.avatar_url}
                        alt={row.full_name}
                        kind="avatar"
                        className="w-8 h-8 rounded-full object-cover text-xs shrink-0"
                      />
                      <div>
                        <div className="font-medium text-slate-900">{row.full_name}</div>
                        <div className="text-xs text-slate-500 font-mono">#{row.badge_number}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-slate-700">{row.sasp_rank}</td>
                  <td className="py-3 px-4 text-right font-mono text-xs text-slate-700 tabular-nums">
                    {row.shift_count}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                    {formatDuration(row.total_seconds)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          {corrections.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Aucune correction horaire enregistrée.
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Agent concerné</th>
                  <th className="py-3 px-4">Ancienne durée</th>
                  <th className="py-3 px-4">Nouvelle durée</th>
                  <th className="py-3 px-4">Motif</th>
                  <th className="py-3 px-4">Corrigé par</th>
                  <th className="py-3 px-4">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {corrections.map((c) => (
                  <tr key={c.id}>
                    <td className="py-3 px-4 font-medium text-slate-900">
                      {c.target_name} <span className="font-mono text-xs text-slate-500">#{c.target_badge}</span>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 tabular-nums">
                      {formatDuration(c.old_duration_seconds)}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-blue-700 tabular-nums">
                      {formatDuration(c.new_duration_seconds)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">{c.reason}</td>
                    <td className="py-3 px-4 text-xs text-slate-700">{c.corrected_by_name}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 tabular-nums">
                      {formatDateTime(c.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {correctingLog && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Corriger une vacation</h2>
              <button
                type="button"
                onClick={() => setCorrectingLog(null)}
                className="p-1 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Agent : <span className="font-semibold text-slate-900">{correctingLog.full_name}</span>. Toute correction
              est conservée dans l’historique administratif.
            </p>
            <form onSubmit={handleSubmitCorrection} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nouvelle prise de service</label>
                <input
                  type="datetime-local"
                  required
                  value={corrForm.newStartTime}
                  onChange={(e) => setCorrForm((p) => ({ ...p, newStartTime: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nouvelle fin de service</label>
                <input
                  type="datetime-local"
                  required
                  value={corrForm.newEndTime}
                  onChange={(e) => setCorrForm((p) => ({ ...p, newEndTime: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Motif de la correction</label>
                <textarea
                  rows={3}
                  required
                  value={corrForm.reason}
                  onChange={(e) => setCorrForm((p) => ({ ...p, reason: e.target.value }))}
                  placeholder="Ex: Oubli de fin de service suite à intervention prolongée..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setCorrectingLog(null)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg text-slate-700 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm bg-[#0B192C] text-white rounded-lg font-semibold hover:bg-slate-800 cursor-pointer"
                >
                  Valider la correction
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
