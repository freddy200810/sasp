import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  Download,
  Edit3,
  FileJson,
  KeyRound,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  apiFetch,
  formatBytes,
  formatDateTime,
  formatHoursCompact,
  getAuthToken,
  isStaff,
  PERMISSION_LABELS,
  resolveApiUrl,
  SASP_RANKS,
} from '../lib/api.ts';
import type { AuditLog, BackupFile, PermissionLevel, User } from '../types.ts';

interface CreatedSummary {
  fullName: string;
  badgeNumber: string;
  saspRank: string;
  doaRole: string;
  permissionLevel: PermissionLevel;
  username: string;
  password: string;
  title: string;
}

const DOA_PERMISSION_OPTIONS: Array<{ value: PermissionLevel; label: string }> = [
  { value: 'agent', label: 'Agent DOA' },
  { value: 'supervisor', label: 'Superviseur DOA' },
  { value: 'co_director', label: 'CO Directeur DOA' },
  { value: 'director', label: 'Directeur DOA' },
  { value: 'staff', label: 'État-major SASP' },
];

export const AdminAccountsView: React.FC<{
  currentUser: User;
  pageTitle?: string;
  pageSubtitle?: string;
}> = ({
  currentUser,
  pageTitle = 'Comptes agents et permissions',
  pageSubtitle = 'Administration exclusive État-major SASP. Le grade réel SASP reste strictement indépendant des droits informatiques DOA.',
}) => {
  const [users, setUsers] = useState<User[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    fullName: '',
    badgeNumber: '',
    saspRank: 'Officer',
    doaRole: '',
    username: '',
    password: '',
    permissionLevel: 'agent' as PermissionLevel,
  });
  const [generatingCreds, setGeneratingCreds] = useState(false);

  const [summary, setSummary] = useState<CreatedSummary | null>(null);
  const [copied, setCopied] = useState(false);

  const [editing, setEditing] = useState<User | null>(null);
  const [editForm, setEditForm] = useState({
    fullName: '',
    badgeNumber: '',
    saspRank: '',
    doaRole: '',
    permissionLevel: 'agent' as PermissionLevel,
    isActive: true,
  });

  const [confirmDelete, setConfirmDelete] = useState<User | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<User[]>('/api/users');
      setUsers(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement des comptes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleGenerateCredentials = async () => {
    setGeneratingCreds(true);
    try {
      const res = await apiFetch<{ username: string; password: string }>('/api/users/generate-credentials', {
        method: 'POST',
        body: JSON.stringify({
          fullName: createForm.fullName,
          badgeNumber: createForm.badgeNumber,
        }),
      });
      setCreateForm((p) => ({ ...p, username: res.username, password: res.password }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de génération.');
    } finally {
      setGeneratingCreds(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<{ user: User }>('/api/users', {
        method: 'POST',
        body: JSON.stringify(createForm),
      });
      setCreateOpen(false);
      setSummary({
        title: 'Compte DOA créé — Identifiants temporaires',
        fullName: res.user.fullName,
        badgeNumber: res.user.badgeNumber,
        saspRank: res.user.saspRank,
        doaRole: res.user.doaRole,
        permissionLevel: res.user.permissionLevel,
        username: res.user.username,
        password: createForm.password,
      });
      setCopied(false);
      setCreateForm({
        fullName: '',
        badgeNumber: '',
        saspRank: 'Officer',
        doaRole: '',
        username: '',
        password: '',
        permissionLevel: 'agent',
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la création du compte.');
    }
  };

  const openEdit = (u: User) => {
    setEditing(u);
    setEditForm({
      fullName: u.fullName,
      badgeNumber: u.badgeNumber,
      saspRank: u.saspRank,
      doaRole: u.doaRole,
      permissionLevel: u.permissionLevel,
      isActive: u.isActive,
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setError(null);
    try {
      await apiFetch(`/api/users/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la modification.');
    }
  };

  const handleToggleActive = async (u: User) => {
    setError(null);
    try {
      await apiFetch(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de modifier le statut du compte.');
    }
  };

  const handleResetPassword = async (u: User) => {
    setError(null);
    try {
      const res = await apiFetch<{ temporaryPassword: string }>(`/api/users/${u.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setSummary({
        title: 'Mot de passe réinitialisé',
        fullName: u.fullName,
        badgeNumber: u.badgeNumber,
        saspRank: u.saspRank,
        doaRole: u.doaRole,
        permissionLevel: u.permissionLevel,
        username: u.username,
        password: res.temporaryPassword,
      });
      setCopied(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la réinitialisation.');
    }
  };

  const handleDeleteUser = async () => {
    if (!confirmDelete) return;
    setError(null);
    try {
      await apiFetch(`/api/users/${confirmDelete.id}`, { method: 'DELETE' });
      setConfirmDelete(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de supprimer le compte.');
    }
  };

  const copySummaryText = async () => {
    if (!summary) return;
    const text = [
      'PORTAIL SASP DOA — IDENTIFIANTS DE CONNEXION',
      `Agent : ${summary.fullName} (Matricule #${summary.badgeNumber})`,
      `Grade SASP : ${summary.saspRank}`,
      `Accès portail : ${PERMISSION_LABELS[summary.permissionLevel]}`,
      `Nom de code : ${summary.username}`,
      `Mot de passe temporaire : ${summary.password}`,
      '(Changement obligatoire à la première connexion)',
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const filtered = users.filter((u) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      u.fullName.toLowerCase().includes(q) ||
      u.badgeNumber.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      u.saspRank.toLowerCase().includes(q) ||
      (u.doaRole || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{pageTitle}</h1>
          <p className="text-sm text-slate-600 mt-1">{pageSubtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="px-4 py-2.5 bg-[#0B192C] text-white text-sm font-semibold rounded-lg hover:bg-slate-800 flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          Générer un compte
        </button>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-xs text-slate-600">
          <span className="font-semibold text-slate-900 tabular-nums">{users.length}</span> compte(s) enregistré(s) ·{' '}
          <span className="font-semibold text-emerald-700 tabular-nums">
            {users.filter((u) => u.isActive).length}
          </span>{' '}
          actif(s)
        </div>
        <div className="relative min-w-[260px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher nom, matricule, nom de code..."
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg"
          />
        </div>
      </div>

      {loading ? (
        <div className="h-48 bg-white border border-slate-200 rounded-lg animate-pulse" />
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Agent</th>
                <th className="py-3 px-4">Nom de code</th>
                <th className="py-3 px-4">Grade SASP</th>
                <th className="py-3 px-4">Permission DOA</th>
                <th className="py-3 px-4">Statut</th>
                <th className="py-3 px-4 text-right">Heures</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filtered.map((u) => (
                <tr key={u.id} className={!u.isActive ? 'bg-slate-50 opacity-70' : 'hover:bg-slate-50/70'}>
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-900">{u.fullName}</div>
                    <div className="text-xs text-slate-500 font-mono">
                      #{u.badgeNumber}
                      {u.doaRole ? ` · ${u.doaRole}` : ''}
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-700">{u.username}</td>
                  <td className="py-3 px-4 text-slate-700">{u.saspRank}</td>
                  <td className="py-3 px-4">
                    <span className="text-xs font-semibold text-blue-800">
                      {PERMISSION_LABELS[u.permissionLevel]}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs">
                    {!u.isActive ? (
                      <span className="text-red-700 font-medium">Désactivé</span>
                    ) : u.mustChangePassword ? (
                      <span className="text-amber-700 font-medium">Mot de passe temporaire</span>
                    ) : (
                      <span className="text-emerald-700 font-medium">Actif</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                    {formatHoursCompact(u.totalSeconds || 0)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(u)}
                        title="Modifier infos, grade ou permissions"
                        className="p-1.5 border border-slate-200 rounded text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleResetPassword(u)}
                        title="Réinitialiser le mot de passe"
                        className="p-1.5 border border-slate-200 rounded text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                      </button>
                      {u.id !== currentUser.id && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleToggleActive(u)}
                            title={u.isActive ? 'Désactiver le compte' : 'Réactiver le compte'}
                            className="p-1.5 border border-slate-200 rounded text-slate-600 hover:bg-slate-100 cursor-pointer"
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(u)}
                            title="Supprimer le compte"
                            className="p-1.5 border border-red-200 rounded text-red-600 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">Générer un compte agent DOA</h2>
              <button type="button" onClick={() => setCreateOpen(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nom et prénom</label>
                  <input
                    type="text"
                    required
                    value={createForm.fullName}
                    onChange={(e) => setCreateForm((p) => ({ ...p, fullName: e.target.value }))}
                    placeholder="Ex: Lucas Mercer"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Matricule</label>
                  <input
                    type="text"
                    required
                    value={createForm.badgeNumber}
                    onChange={(e) => setCreateForm((p) => ({ ...p, badgeNumber: e.target.value }))}
                    placeholder="Ex: 412"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Grade au sein du SASP</label>
                  <select
                    value={createForm.saspRank}
                    onChange={(e) => setCreateForm((p) => ({ ...p, saspRank: e.target.value }))}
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fonction au sein de la DOA (optionnel)
                  </label>
                  <input
                    type="text"
                    value={createForm.doaRole}
                    onChange={(e) => setCreateForm((p) => ({ ...p, doaRole: e.target.value }))}
                    placeholder="Ex: Enquêteur stupéfiants, Analyste..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Niveau de permission attribué (indépendant du grade SASP)
                </label>
                <select
                  value={createForm.permissionLevel}
                  onChange={(e) =>
                    setCreateForm((p) => ({ ...p, permissionLevel: e.target.value as PermissionLevel }))
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {DOA_PERMISSION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">Accès de connexion</span>
                  <button
                    type="button"
                    disabled={generatingCreds}
                    onClick={handleGenerateCredentials}
                    className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-md hover:bg-slate-100 flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${generatingCreds ? 'animate-spin' : ''}`} />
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
                      placeholder="Ex: ghost-412"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Mot de passe temporaire (6 car. min.)
                    </label>
                    <input
                      type="text"
                      required
                      minLength={6}
                      value={createForm.password}
                      onChange={(e) => setCreateForm((p) => ({ ...p, password: e.target.value }))}
                      placeholder="Doa-4821!"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">
                  Le mot de passe sera chiffré en base de données et devra obligatoirement être remplacé lors de la
                  première connexion de l’agent.
                </p>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg text-slate-700 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-sm bg-[#0B192C] text-white rounded-lg font-semibold hover:bg-slate-800 cursor-pointer"
                >
                  Valider la création
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {summary && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">{summary.title}</h2>
              <button type="button" onClick={() => setSummary(null)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Agent :</span>
                <span className="font-semibold text-slate-900">{summary.fullName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Matricule :</span>
                <span className="font-mono font-semibold text-slate-900">#{summary.badgeNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Grade SASP :</span>
                <span className="text-slate-900">{summary.saspRank}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Permission DOA :</span>
                <span className="font-semibold text-blue-700">{PERMISSION_LABELS[summary.permissionLevel]}</span>
              </div>
              <div className="pt-2 border-t border-slate-200 flex justify-between">
                <span className="text-slate-500">Nom de code :</span>
                <span className="font-mono font-bold text-slate-900">{summary.username}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Mot de passe temporaire :</span>
                <span className="font-mono font-bold text-blue-800">{summary.password}</span>
              </div>
            </div>

            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
              Communiquez ces identifiants maintenant. Par sécurité, le mot de passe ne sera plus consultable en clair
              après fermeture de cette fiche.
            </p>

            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={copySummaryText}
                className="flex-1 py-2.5 px-4 bg-[#0B192C] text-white text-sm font-semibold rounded-lg hover:bg-slate-800 flex items-center justify-center gap-2 cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Identifiants copiés' : 'Copier les identifiants'}
              </button>
              <button
                type="button"
                onClick={() => setSummary(null)}
                className="py-2.5 px-4 border border-slate-300 text-sm rounded-lg text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                Modifier le compte (Nom de code : {editing.username})
              </h2>
              <button type="button" onClick={() => setEditing(null)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nom et prénom</label>
                  <input
                    type="text"
                    required
                    value={editForm.fullName}
                    onChange={(e) => setEditForm((p) => ({ ...p, fullName: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Matricule</label>
                  <input
                    type="text"
                    required
                    value={editForm.badgeNumber}
                    onChange={(e) => setEditForm((p) => ({ ...p, badgeNumber: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Grade SASP</label>
                  <select
                    value={editForm.saspRank}
                    onChange={(e) => setEditForm((p) => ({ ...p, saspRank: e.target.value }))}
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fonction DOA</label>
                  <input
                    type="text"
                    value={editForm.doaRole}
                    onChange={(e) => setEditForm((p) => ({ ...p, doaRole: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Niveau de permission portail DOA
                </label>
                <select
                  value={editForm.permissionLevel}
                  onChange={(e) =>
                    setEditForm((p) => ({ ...p, permissionLevel: e.target.value as PermissionLevel }))
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {DOA_PERMISSION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editForm.isActive}
                  onChange={(e) => setEditForm((p) => ({ ...p, isActive: e.target.checked }))}
                />
                Compte actif
              </label>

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

      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">Supprimer définitivement ce compte ?</h2>
            <p className="text-sm text-slate-600">
              Le compte de <span className="font-semibold text-slate-900">{confirmDelete.fullName}</span> (Nom de code :{' '}
              <span className="font-mono">{confirmDelete.username}</span>) ainsi que ses vacations associées seront
              supprimés. Cette action est irréversible.
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 text-sm border border-slate-300 rounded-lg text-slate-700 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteUser()}
                className="px-4 py-2 text-sm bg-red-700 text-white rounded-lg font-semibold hover:bg-red-800 cursor-pointer"
              >
                Confirmer la suppression
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const AuditLogsView: React.FC<{
  pageTitle?: string;
  pageSubtitle?: string;
}> = ({
  pageTitle = 'Historique et traçabilité DOA',
  pageSubtitle = 'Journal inaltérable des créations, modifications, suppressions et changements de statut (lecture seule).',
}) => {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [targetType, setTargetType] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (targetType !== 'all') qs.set('targetType', targetType);
      if (search.trim()) qs.set('search', search.trim());
      const data = await apiFetch<AuditLog[]>(`/api/audit-logs?${qs.toString()}`);
      setLogs(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement de l’historique.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [targetType, search]);

  const targetTypes = [
    'Indicateur',
    'Avis de recherche',
    'Saisie',
    'Dossier',
    'Formation',
    'Tenue',
    'Véhicule',
    'Recrutement',
    'Candidature',
    'Carte',
    'Règlement',
    'Agent',
    'Vacation',
    'Annonce',
    'Rubrique',
    'Configuration',
    'Compte',
    'Sauvegarde',
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{pageTitle}</h1>
          <p className="text-sm text-slate-600 mt-1">{pageSubtitle}</p>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-slate-600">
          <ShieldAlert className="w-4 h-4 text-slate-500" />
          <span>Journaux protégés contre toute suppression</span>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
      )}

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg p-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setTargetType('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              targetType === 'all' ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Toutes
          </button>
          {targetTypes.map((tt) => (
            <button
              key={tt}
              type="button"
              onClick={() => setTargetType(tt)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                targetType === tt ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tt}
            </button>
          ))}
        </div>

        <div className="relative min-w-[230px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrer auteur ou cible..."
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg"
          />
        </div>
      </div>

      {loading ? (
        <div className="h-48 bg-white border border-slate-200 rounded-lg animate-pulse" />
      ) : logs.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center text-sm text-slate-500">
          Aucune entrée administrative enregistrée pour ces critères.
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Date & heure</th>
                <th className="py-3 px-4">Auteur</th>
                <th className="py-3 px-4">Catégorie</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Élément ciblé</th>
                <th className="py-3 px-4">Détails</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                    {formatDateTime(log.created_at)}
                  </td>
                  <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                    {log.author_name}
                  </td>
                  <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">{log.target_type}</td>
                  <td className="py-2.5 px-4 font-semibold text-blue-800 whitespace-nowrap">
                    {log.action_type}
                  </td>
                  <td className="py-2.5 px-4 font-medium text-slate-900">{log.target_label}</td>
                  <td className="py-2.5 px-4 text-slate-600">{log.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export const BackupsView: React.FC<{
  currentUser: User;
  pageTitle?: string;
  pageSubtitle?: string;
}> = ({
  currentUser,
  pageTitle = 'Sauvegardes et restauration',
  pageSubtitle = 'Création d’instantanés SQLite à chaud, export JSON complet et restauration sécurisée de la base DOA.',
}) => {
  const canRestore = isStaff(currentUser.permissionLevel);
  const [backups, setBackups] = useState<BackupFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [uploadingRestore, setUploadingRestore] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const list = await apiFetch<BackupFile[]>('/api/backups');
      setBackups(list);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement des sauvegardes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCreateBackup = async () => {
    setCreating(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<{ name: string }>('/api/backups', { method: 'POST' });
      setMessage(`Sauvegarde SQLite « ${res.name} » créée avec succès.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de la création de sauvegarde.');
    } finally {
      setCreating(false);
    }
  };

  const downloadWithAuth = async (path: string, fallbackName: string) => {
    setError(null);
    try {
      const headers = new Headers();
      headers.set('X-Requested-With', 'DOA-Portal');
      const token = getAuthToken();
      if (token) headers.set('Authorization', `Bearer ${token}`);

      const res = await fetch(resolveApiUrl(path), {
        method: 'GET',
        headers,
        credentials: 'include',
      });
      if (!res.ok) {
        throw new Error(`Téléchargement impossible (${res.status}).`);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du téléchargement.');
    }
  };

  const handleRestoreSnapshot = async (fileName: string) => {
    setRestoring(fileName);
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/backups/${encodeURIComponent(fileName)}/restore`, {
        method: 'POST',
      });
      setConfirmRestore(null);
      setMessage(`Base DOA restaurée depuis « ${fileName} ». Une sauvegarde de sécurité préalable a été conservée.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de la restauration.');
    } finally {
      setRestoring(null);
    }
  };

  const handleUploadRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingRestore(true);
    setError(null);
    setMessage(null);
    try {
      const formData = new FormData();
      formData.append('backup', file);
      await apiFetch('/api/backups/upload-restore', {
        method: 'POST',
        body: formData,
      });
      setMessage(`Base restaurée depuis le fichier importé « ${file.name} ».`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fichier .db invalide ou restauration refusée.');
    } finally {
      setUploadingRestore(false);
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
          <button
            type="button"
            onClick={() => void downloadWithAuth('/api/backups/export-json', `doa_export_${new Date().toISOString().slice(0, 10)}.json`)}
            className="px-3.5 py-2 bg-white border border-slate-300 text-slate-700 text-xs font-semibold rounded-lg hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
          >
            <FileJson className="w-4 h-4" />
            Exporter JSON
          </button>
          <button
            type="button"
            disabled={creating}
            onClick={() => void handleCreateBackup()}
            className="px-4 py-2 bg-[#0B192C] text-white text-xs font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {creating ? 'Création...' : 'Créer un instantané .db'}
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
      )}
      {message && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm rounded-lg">{message}</div>
      )}

      {canRestore && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Database className="w-4 h-4 text-[#0B192C]" />
              Importer un fichier de sauvegarde SQLite (.db)
            </div>
            <p className="text-xs text-slate-600">
              Réservé à l’État-major SASP. Une copie automatique de sécurité de la base actuelle est créée avant tout
              remplacement.
            </p>
          </div>
          <label className="px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 flex items-center gap-2 whitespace-nowrap cursor-pointer shrink-0">
            <Upload className="w-4 h-4" />
            {uploadingRestore ? 'Restauration...' : 'Restaurer un fichier .db'}
            <input
              type="file"
              accept=".db"
              disabled={uploadingRestore}
              onChange={handleUploadRestore}
              className="hidden"
            />
          </label>
        </div>
      )}

      {loading ? (
        <div className="h-44 bg-white border border-slate-200 rounded-lg animate-pulse" />
      ) : backups.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center text-sm text-slate-500">
          Aucun instantané enregistré. Cliquez sur « Créer un instantané .db » pour générer votre première sauvegarde.
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Fichier de sauvegarde</th>
                <th className="py-3 px-4">Date de création</th>
                <th className="py-3 px-4 text-right">Taille</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {backups.map((b) => (
                <tr key={b.name} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-mono text-xs font-medium text-slate-900">{b.name}</td>
                  <td className="py-3 px-4 text-xs text-slate-600 tabular-nums">{formatDateTime(b.createdAt)}</td>
                  <td className="py-3 px-4 text-right font-mono text-xs text-slate-600 tabular-nums">
                    {formatBytes(b.sizeBytes)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void downloadWithAuth(`/api/backups/${encodeURIComponent(b.name)}/download`, b.name)}
                        className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Télécharger
                      </button>
                      {canRestore && (
                        <button
                          type="button"
                          disabled={restoring === b.name}
                          onClick={() => setConfirmRestore(b.name)}
                          className="px-2.5 py-1.5 text-xs font-medium border border-amber-300 bg-amber-50 rounded-md text-amber-800 hover:bg-amber-100 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Restaurer
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {confirmRestore && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">Restaurer cet instantané ?</h2>
            <p className="text-sm text-slate-600">
              La base DOA actuelle sera remplacée par{' '}
              <span className="font-mono font-semibold text-slate-900">{confirmRestore}</span>. Une sauvegarde
              automatique de sécurité de l’état actuel sera créée juste avant.
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmRestore(null)}
                className="px-4 py-2 text-sm border border-slate-300 rounded-lg text-slate-700 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={Boolean(restoring)}
                onClick={() => void handleRestoreSnapshot(confirmRestore)}
                className="px-4 py-2 text-sm bg-amber-700 text-white rounded-lg font-semibold hover:bg-amber-800 cursor-pointer"
              >
                {restoring ? 'Restauration...' : 'Confirmer la restauration'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
