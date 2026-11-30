import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Check,
  Clock,
  Copy,
  Edit3,
  Eye,
  History,
  Play,
  RefreshCw,
  Search,
  Square,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  apiFetch,
  DUTY_STATUS_OPTIONS,
  formatDateTime,
  formatDuration,
  formatHoursCompact,
  isSupervision,
  PERMISSION_LABELS,
  SASP_RANKS,
  uploadImage,
} from '../lib/api.ts';
import type {
  DutyCorrection,
  DutyLeaderboardEntry,
  DutyLog,
  User,
} from '../types.ts';
import { ImageWithFallback } from './TacticalIllustrations.tsx';

export interface OnboardCandidatePrefill {
  fullName: string;
  badgeNumber: string;
  saspRank: string;
}

export const AgentsView: React.FC<{
  user: User;
  pageTitle?: string;
  pageSubtitle?: string;
  pendingOnboardCandidate?: OnboardCandidatePrefill | null;
  onClearPendingOnboard?: () => void;
}> = ({
  user,
  pageTitle = 'Annuaire des agents DOA',
  pageSubtitle = 'Effectifs accrédités, matricules, grades SASP, fonctions DOA, statuts et heures de service.',
  pendingOnboardCandidate,
  onClearPendingOnboard,
}) => {
  const canSupervise = isSupervision(user.permissionLevel);
  const [agents, setAgents] = useState<User[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [showInactive, setShowInactive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editing, setEditing] = useState<User | null>(null);
  const [uploading, setUploading] = useState(false);
  const [form, setForm] = useState({
    fullName: '',
    badgeNumber: '',
    saspRank: 'Officer',
    doaRole: '',
    dutyStatus: 'Hors service',
    avatarUrl: '',
    isActive: true,
  });

  // Create new agent modal (Supervision)
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createForm, setCreateForm] = useState({
    fullName: '',
    badgeNumber: '',
    saspRank: 'Officer',
    doaRole: 'Agent opérationnel',
    avatarUrl: '',
    username: '',
    password: '',
  });
  const [createdCreds, setCreatedCreds] = useState<{
    fullName: string;
    badgeNumber: string;
    saspRank: string;
    doaRole: string;
    username: string;
    password: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const qs = canSupervise && showInactive ? '?includeInactive=true' : '';
      const data = await apiFetch<User[]>(`/api/agents${qs}`);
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
  }, [showInactive]);

  useEffect(() => {
    if (!pendingOnboardCandidate || !canSupervise) return;
    setCreateError(null);
    setCreateForm({
      fullName: pendingOnboardCandidate.fullName || '',
      badgeNumber: pendingOnboardCandidate.badgeNumber || '',
      saspRank: pendingOnboardCandidate.saspRank || 'Officer',
      doaRole: 'Agent opérationnel',
      avatarUrl: '',
      username: '',
      password: '',
    });
    setCreateOpen(true);
    onClearPendingOnboard?.();
  }, [pendingOnboardCandidate, canSupervise, onClearPendingOnboard]);

  const filtered = useMemo(() => {
    return agents.filter((a) => {
      if (statusFilter !== 'all' && a.dutyStatus !== statusFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        a.fullName.toLowerCase().includes(q) ||
        a.username.toLowerCase().includes(q) ||
        a.badgeNumber.toLowerCase().includes(q) ||
        a.saspRank.toLowerCase().includes(q) ||
        a.doaRole.toLowerCase().includes(q)
      );
    });
  }, [agents, search, statusFilter]);

  const openEdit = (ag: User) => {
    setEditing(ag);
    setForm({
      fullName: ag.fullName,
      badgeNumber: ag.badgeNumber,
      saspRank: ag.saspRank,
      doaRole: ag.doaRole,
      dutyStatus: ag.dutyStatus || 'Hors service',
      avatarUrl: ag.avatarUrl || '',
      isActive: ag.isActive,
    });
  };

  const openCreateModal = () => {
    setCreateError(null);
    setCreateForm({
      fullName: '',
      badgeNumber: '',
      saspRank: 'Officer',
      doaRole: 'Agent opérationnel',
      avatarUrl: '',
      username: '',
      password: '',
    });
    setCreateOpen(true);
  };

  const handleGenerateCredentials = async () => {
    setCreateError(null);
    try {
      const res = await apiFetch<{ username: string; password: string }>('/api/users/generate-credentials', {
        method: 'POST',
        body: JSON.stringify({ fullName: createForm.fullName, badgeNumber: createForm.badgeNumber }),
      });
      setCreateForm((p) => ({ ...p, username: res.username, password: res.password }));
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Erreur génération des accès.');
    }
  };

  const handleCreateAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadImage(file);
      setCreateForm((p) => ({ ...p, avatarUrl: url }));
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Erreur téléversement photo.');
    } finally {
      setUploading(false);
    }
  };

  const handleCreateAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      await apiFetch('/api/agents', {
        method: 'POST',
        body: JSON.stringify({ ...createForm, permissionLevel: 'agent' }),
      });
      setCreatedCreds({
        fullName: createForm.fullName,
        badgeNumber: createForm.badgeNumber,
        saspRank: createForm.saspRank,
        doaRole: createForm.doaRole,
        username: createForm.username,
        password: createForm.password,
      });
      setCreateOpen(false);
      await load();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Impossible de créer la fiche agent.');
    } finally {
      setCreating(false);
    }
  };

  const copySummary = () => {
    if (!createdCreds) return;
    const text = [
      `Accréditation SASP DOA — ${createdCreds.fullName} (#${createdCreds.badgeNumber})`,
      `Grade SASP : ${createdCreds.saspRank} | Fonction : ${createdCreds.doaRole}`,
      `Nom de code : ${createdCreds.username}`,
      `Mot de passe temporaire : ${createdCreds.password}`,
      `(Changement de mot de passe requis dès la première connexion)`,
    ].join('\n');
    void navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadImage(file);
      setForm((p) => ({ ...p, avatarUrl: url }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur téléversement photo.');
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
      setError(err instanceof Error ? err.message : 'Impossible de mettre à jour la fiche agent.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{pageTitle}</h1>
          <p className="text-sm text-slate-600 mt-1">{pageSubtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="text-xs font-semibold text-slate-700 bg-white border border-slate-200 px-3.5 py-2 rounded-lg tabular-nums">
            {agents.filter((a) => a.isActive).length} agent(s) actif(s)
          </div>
          {canSupervise && (
            <>
              <button
                type="button"
                onClick={() => setShowInactive((v) => !v)}
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg border flex items-center gap-1.5 cursor-pointer ${
                  showInactive
                    ? 'bg-[#0B192C] text-white border-[#0B192C]'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                {showInactive ? 'Actifs + Désactivés' : 'Voir les désactivés'}
              </button>
              <button
                type="button"
                onClick={openCreateModal}
                className="px-4 py-2 bg-[#0B192C] text-white text-xs font-semibold rounded-lg hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                Ajouter un agent DOA
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par nom, nom de code, matricule, grade ou fonction..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
        >
          <option value="all">Tous les statuts</option>
          {DUTY_STATUS_OPTIONS.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-500">
          Aucun agent ne correspond à votre recherche.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((ag) => {
            const lockedForNonStaff = ag.permissionLevel === 'staff' && user.permissionLevel !== 'staff';
            return (
              <div
                key={ag.id}
                className={`bg-white border rounded-lg p-5 flex flex-col justify-between gap-4 ${
                  ag.isActive ? 'border-slate-200' : 'border-red-200 bg-red-50/20 opacity-85'
                }`}
              >
                <div className="flex items-start gap-4">
                  <ImageWithFallback
                    src={ag.avatarUrl}
                    alt={ag.fullName}
                    kind="avatar"
                    className="w-16 h-16 rounded-lg object-cover shrink-0 border border-slate-200 text-base"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-blue-700">#{ag.badgeNumber}</span>
                      <div className="flex items-center gap-1.5">
                        {!ag.isActive && (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded border bg-red-50 border-red-200 text-red-700">
                            Compte désactivé
                          </span>
                        )}
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${
                            ag.dutyStatus === 'En service' || ag.dutyStatus === 'En mission'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : ag.dutyStatus === 'Indisponible'
                              ? 'bg-red-50 border-red-200 text-red-700'
                              : 'bg-slate-50 border-slate-200 text-slate-600'
                          }`}
                        >
                          {ag.dutyStatus || 'Hors service'}
                        </span>
                      </div>
                    </div>
                    <h2 className="text-base font-bold text-slate-900 truncate">{ag.fullName}</h2>
                    <div className="text-xs font-mono text-slate-500 truncate">Nom de code : @{ag.username}</div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <div>
                    <div className="text-[11px] text-slate-500">Grade SASP</div>
                    <div className="font-semibold text-slate-900 truncate">{ag.saspRank}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Fonction DOA</div>
                    <div className="font-semibold text-slate-900 truncate">{ag.doaRole || 'Agent opérationnel'}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Habilitation portail</div>
                    <div className="font-medium text-slate-700 truncate">{PERMISSION_LABELS[ag.permissionLevel]}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Heures de service</div>
                    <div className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatHoursCompact(ag.totalSeconds || 0)}
                    </div>
                  </div>
                </div>

                {canSupervise && (
                  <button
                    type="button"
                    disabled={lockedForNonStaff}
                    onClick={() => openEdit(ag)}
                    title={lockedForNonStaff ? 'Modification réservée à l’État-major SASP' : 'Modifier la fiche agent'}
                    className="w-full py-2 text-xs font-semibold border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    {lockedForNonStaff ? 'Fiche État-major (verrouillée)' : 'Modifier la fiche agent'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">Modifier la fiche agent DOA</h2>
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
                  className="w-16 h-16 rounded-lg object-cover border border-slate-200 shrink-0"
                />
                <div className="space-y-1.5">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {uploading ? 'Téléversement...' : 'Changer la photo'}
                    <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
                  </label>
                  <p className="text-[11px] text-slate-500">Formats acceptés : PNG, JPG, WEBP.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Identité</label>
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">Statut</label>
                  <select
                    value={form.dutyStatus}
                    onChange={(e) => setForm((p) => ({ ...p, dutyStatus: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {DUTY_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Fonction DOA</label>
                <input
                  type="text"
                  value={form.doaRole}
                  onChange={(e) => setForm((p) => ({ ...p, doaRole: e.target.value }))}
                  placeholder="Ex: Enquêteur Stupéfiants, Analyste Renseignement..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              {!(editing.permissionLevel === 'staff' && user.permissionLevel !== 'staff') && (
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 p-3 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(e) => setForm((p) => ({ ...p, isActive: e.target.checked }))}
                  />
                  Compte actif (décocher pour retirer l’agent de l’effectif actif et révoquer ses sessions)
                </label>
              )}

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg text-slate-700 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-sm bg-[#0B192C] text-white rounded-lg font-semibold hover:bg-slate-800 cursor-pointer"
                >
                  Enregistrer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Intégrer un nouvel agent DOA</h2>
                <p className="text-xs text-slate-500">
                  Création d’une fiche annuaire avec accès Agent DOA et mot de passe temporaire.
                </p>
              </div>
              <button type="button" onClick={() => setCreateOpen(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            {createError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg">{createError}</div>
            )}

            <form onSubmit={handleCreateAgent} className="space-y-4">
              <div className="flex items-center gap-4">
                <ImageWithFallback
                  src={createForm.avatarUrl}
                  alt={createForm.fullName || 'Agent'}
                  kind="avatar"
                  className="w-14 h-14 rounded-lg object-cover border border-slate-200 shrink-0"
                />
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  {uploading ? 'Téléversement...' : 'Photo de profil (optionnel)'}
                  <input type="file" accept="image/*" onChange={handleCreateAvatarUpload} className="hidden" />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Identité complète</label>
                  <input
                    type="text"
                    required
                    value={createForm.fullName}
                    onChange={(e) => setCreateForm((p) => ({ ...p, fullName: e.target.value }))}
                    placeholder="Ex: Liam Vance"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Matricule SASP</label>
                  <input
                    type="text"
                    required
                    value={createForm.badgeNumber}
                    onChange={(e) => setCreateForm((p) => ({ ...p, badgeNumber: e.target.value }))}
                    placeholder="Ex: DOA-42"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Grade SASP</label>
                  <select
                    value={createForm.saspRank}
                    onChange={(e) => setCreateForm((p) => ({ ...p, saspRank: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {!SASP_RANKS.includes(createForm.saspRank) && createForm.saspRank && (
                      <option value={createForm.saspRank}>{createForm.saspRank}</option>
                    )}
                    {SASP_RANKS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fonction DOA</label>
                  <input
                    type="text"
                    value={createForm.doaRole}
                    onChange={(e) => setCreateForm((p) => ({ ...p, doaRole: e.target.value }))}
                    placeholder="Agent opérationnel"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">Identifiants de connexion DOA</span>
                  <button
                    type="button"
                    onClick={() => void handleGenerateCredentials()}
                    className="px-2.5 py-1 text-xs font-semibold bg-white border border-slate-300 rounded hover:bg-slate-100 flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Générer les accès
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Nom de code</label>
                    <input
                      type="text"
                      required
                      value={createForm.username}
                      onChange={(e) => setCreateForm((p) => ({ ...p, username: e.target.value }))}
                      placeholder="Ex: l.vance.42"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Mot de passe temporaire (6+ car.)</label>
                    <input
                      type="text"
                      required
                      minLength={6}
                      value={createForm.password}
                      onChange={(e) => setCreateForm((p) => ({ ...p, password: e.target.value }))}
                      placeholder="Doa-4821!"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono bg-white"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg text-slate-700 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2 text-sm bg-[#0B192C] text-white rounded-lg font-semibold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {creating ? 'Création...' : 'Créer la fiche agent'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {createdCreds && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">Agent DOA créé avec succès</h2>
              <button type="button" onClick={() => setCreatedCreds(null)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Transmettez ces identifiants temporaires à l’agent. Un changement de mot de passe sera exigé à sa
              première connexion.
            </p>
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5 text-xs font-mono text-slate-800">
              <div>Agent : {createdCreds.fullName} (#{createdCreds.badgeNumber})</div>
              <div>Grade / Fonction : {createdCreds.saspRank} · {createdCreds.doaRole}</div>
              <div>Nom de code : {createdCreds.username}</div>
              <div>Mot de passe : {createdCreds.password}</div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={copySummary}
                className="px-4 py-2 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copié' : 'Copier les accès'}
              </button>
              <button
                type="button"
                onClick={() => setCreatedCreds(null)}
                className="px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg cursor-pointer"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const DutyHoursView: React.FC<{
  user: User;
  onDutyStatusChanged: () => void;
  pageTitle?: string;
  pageSubtitle?: string;
}> = ({
  user,
  onDutyStatusChanged,
  pageTitle = 'Heures de service DOA',
  pageSubtitle = 'Pointage des vacations, suivi du temps opérationnel et classement.',
}) => {
  const canSupervise = isSupervision(user.permissionLevel);
  const [period, setPeriod] = useState<'all' | 'week' | 'month'>('all');
  const [logs, setLogs] = useState<DutyLog[]>([]);
  const [corrections, setCorrections] = useState<DutyCorrection[]>([]);
  const [leaderboard, setLeaderboard] = useState<DutyLeaderboardEntry[]>([]);
  const [activeShift, setActiveShift] = useState<DutyLog | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [correcting, setCorrecting] = useState<DutyLog | null>(null);
  const [corrForm, setCorrForm] = useState({ newStartTime: '', newEndTime: '', reason: '' });

  const loadAll = async () => {
    try {
      const [dash, logsRes, lb] = await Promise.all([
        apiFetch<{ myActiveShift: DutyLog | null }>('/api/dashboard'),
        apiFetch<{ logs: DutyLog[]; corrections: DutyCorrection[] }>(`/api/duty/logs?period=${period}`),
        apiFetch<DutyLeaderboardEntry[]>(`/api/duty/leaderboard?period=${period}`),
      ]);
      setActiveShift(dash.myActiveShift);
      setLogs(logsRes.logs);
      setCorrections(logsRes.corrections);
      setLeaderboard(lb);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement des heures.');
    }
  };

  useEffect(() => {
    void loadAll();
  }, [period]);

  useEffect(() => {
    if (!activeShift) {
      setElapsed(0);
      return;
    }
    const tick = () => {
      setElapsed(Math.max(0, Math.floor((Date.now() - new Date(activeShift.start_time).getTime()) / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [activeShift]);

  const handleClockIn = async () => {
    setBusy(true);
    try {
      await apiFetch('/api/duty/clock-in', { method: 'POST', body: JSON.stringify({ notes }) });
      setNotes('');
      await loadAll();
      onDutyStatusChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur prise de service.');
    } finally {
      setBusy(false);
    }
  };

  const handleClockOut = async () => {
    setBusy(true);
    try {
      await apiFetch('/api/duty/clock-out', { method: 'POST', body: JSON.stringify({ notes: notes || undefined }) });
      setNotes('');
      await loadAll();
      onDutyStatusChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur fin de service.');
    } finally {
      setBusy(false);
    }
  };

  const openCorrection = (log: DutyLog) => {
    const toLocalInput = (iso: string | null) => {
      const d = iso ? new Date(iso) : new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };
    setCorrecting(log);
    setCorrForm({
      newStartTime: toLocalInput(log.start_time),
      newEndTime: toLocalInput(log.end_time),
      reason: '',
    });
  };

  const submitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correcting) return;
    try {
      await apiFetch(`/api/duty/logs/${correcting.id}/correct`, {
        method: 'POST',
        body: JSON.stringify(corrForm),
      });
      setCorrecting(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la correction.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{pageTitle}</h1>
          <p className="text-sm text-slate-600 mt-1">{pageSubtitle}</p>
        </div>
        <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-1">
          {[
            { id: 'all', label: 'Tout' },
            { id: 'month', label: 'Ce mois' },
            { id: 'week', label: '7 jours' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setPeriod(tab.id as 'all' | 'week' | 'month')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                period === tab.id ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
      )}

      {/* Clock Widget */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-lg bg-[#0B192C] text-white flex items-center justify-center shrink-0">
            <Clock className="w-6 h-6" />
          </div>
          <div>
            <div className="text-xs font-medium text-slate-500">Votre statut de vacation DOA</div>
            <div className="text-lg font-bold text-slate-900">
              {activeShift ? (
                <span className="font-mono text-emerald-700 tabular-nums">En service · {formatDuration(elapsed)}</span>
              ) : (
                'Hors service'
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Objet de la vacation (surveillance, enquête...)"
            className="px-3.5 py-2 text-sm border border-slate-300 rounded-lg min-w-[240px]"
          />
          {activeShift ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleClockOut}
              className="px-5 py-2.5 bg-red-600 text-white text-sm font-semibold rounded-lg hover:bg-red-700 flex items-center justify-center gap-2 cursor-pointer"
            >
              <Square className="w-4 h-4" />
              Fin de service
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={handleClockIn}
              className="px-5 py-2.5 bg-[#0B192C] text-white text-sm font-semibold rounded-lg hover:bg-slate-800 flex items-center justify-center gap-2 cursor-pointer"
            >
              <Play className="w-4 h-4" />
              Prise de service
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Leaderboard */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
            <Award className="w-4 h-4 text-[#0B192C]" />
            <h2 className="text-base font-semibold text-slate-900">Classement des heures</h2>
          </div>
          <div className="space-y-2.5">
            {leaderboard.map((row, idx) => (
              <div key={row.id} className="flex items-center justify-between gap-3 p-2.5 rounded-lg border border-slate-100 bg-slate-50">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-6 h-6 rounded-full bg-[#0B192C] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">{row.full_name}</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      #{row.badge_number} · {row.shift_count} vacation(s)
                    </div>
                  </div>
                </div>
                <div className="font-mono text-xs font-bold text-slate-900 tabular-nums shrink-0">
                  {formatHoursCompact(row.total_seconds)}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Duty Logs */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
            <History className="w-4 h-4 text-[#0B192C]" />
            <h2 className="text-base font-semibold text-slate-900">Historique des vacations</h2>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-semibold">Agent</th>
                  <th className="py-2 pr-3 font-semibold">Début</th>
                  <th className="py-2 pr-3 font-semibold">Fin</th>
                  <th className="py-2 pr-3 font-semibold">Durée</th>
                  <th className="py-2 pr-3 font-semibold">Notes</th>
                  {canSupervise && <th className="py-2 text-right font-semibold">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3 font-medium text-slate-900">
                      {log.full_name} <span className="text-slate-400 font-mono">#{log.badge_number}</span>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600 tabular-nums">{formatDateTime(log.start_time)}</td>
                    <td className="py-2.5 pr-3 text-slate-600 tabular-nums">
                      {log.end_time ? formatDateTime(log.end_time) : <span className="text-emerald-700 font-semibold">En cours</span>}
                    </td>
                    <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900 tabular-nums">
                      {log.end_time ? formatDuration(log.duration_seconds) : '—'}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600 max-w-[200px] truncate">{log.notes || '—'}</td>
                    {canSupervise && (
                      <td className="py-2.5 text-right">
                        {log.end_time && (
                          <button
                            type="button"
                            onClick={() => openCorrection(log)}
                            className="px-2.5 py-1 text-[11px] font-medium border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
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

          {corrections.length > 0 && (
            <div className="pt-4 border-t border-slate-200 space-y-2">
              <h3 className="text-xs font-semibold text-slate-700">Journal des corrections manuelles</h3>
              <div className="space-y-1.5">
                {corrections.slice(0, 8).map((c) => (
                  <div key={c.id} className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded p-2.5">
                    <strong>{c.target_name}</strong> ajusté par <strong>{c.corrected_by_name}</strong> ({formatDuration(c.old_duration_seconds)} → {formatDuration(c.new_duration_seconds)}) · Motif : {c.reason}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {correcting && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-base font-bold text-slate-900">Corriger une vacation</h2>
              <button type="button" onClick={() => setCorrecting(null)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={submitCorrection} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nouvelle heure de début</label>
                <input
                  type="datetime-local"
                  required
                  value={corrForm.newStartTime}
                  onChange={(e) => setCorrForm((p) => ({ ...p, newStartTime: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nouvelle heure de fin</label>
                <input
                  type="datetime-local"
                  required
                  value={corrForm.newEndTime}
                  onChange={(e) => setCorrForm((p) => ({ ...p, newEndTime: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Motif obligatoire</label>
                <textarea
                  rows={2}
                  required
                  value={corrForm.reason}
                  onChange={(e) => setCorrForm((p) => ({ ...p, reason: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCorrecting(null)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm bg-[#0B192C] text-white font-semibold rounded-lg cursor-pointer"
                >
                  Enregistrer la correction
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
