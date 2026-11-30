import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  Edit3,
  Eye,
  FileText,
  History,
  Plus,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, formatDateTime, isSupervision, uploadImage } from '../lib/api.ts';
import { generateInformantPdf } from '../lib/pdfGenerator.ts';
import type { Informant, SiteConfig, User } from '../types.ts';
import { ImageWithFallback } from './TacticalIllustrations.tsx';

export const InformantsView: React.FC<{
  user: User;
  siteConfig: SiteConfig;
  pageTitle?: string;
  pageSubtitle?: string;
}> = ({
  user,
  siteConfig,
  pageTitle = 'Registre des indicateurs',
  pageSubtitle = 'Fiches individuelles des sources humaines, fiabilité, référents et renseignements.',
}) => {
  const canSupervise = isSupervision(user.permissionLevel);
  const statuses = siteConfig.categories.informantStatuses || ['Actif', 'Clôturé'];
  const categories = siteConfig.categories.informantCategories || ['Source humaine régulière'];
  const formCfg = siteConfig.forms.informant;

  const [items, setItems] = useState<Informant[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [catFilter, setCatFilter] = useState('all');
  const [reliabilityFilter, setReliabilityFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selected, setSelected] = useState<Informant | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Informant | null>(null);
  const [uploading, setUploading] = useState(false);

  const [form, setForm] = useState({
    code_name: '',
    full_name: '',
    contact_info: '',
    photo_url: '',
    organization: '',
    role_in_org: '',
    category: categories[0] || 'Source humaine régulière',
    referent_agent: user.fullName,
    reliability: 3,
    status: statuses[0] || 'Actif',
    intel_summary: '',
    compensation: '',
    observations: '',
    custom_fields: {} as Record<string, string>,
  });

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<Informant[]>('/api/informants');
      setItems(data);
      if (selected) {
        setSelected(data.find((i) => i.id === selected.id) || null);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement des indicateurs.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (catFilter !== 'all' && item.category !== catFilter) return false;
      if (reliabilityFilter !== 'all' && item.reliability < Number(reliabilityFilter)) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        item.code_name.toLowerCase().includes(q) ||
        item.full_name.toLowerCase().includes(q) ||
        item.organization.toLowerCase().includes(q) ||
        item.referent_agent.toLowerCase().includes(q) ||
        item.intel_summary.toLowerCase().includes(q)
      );
    });
  }, [items, search, statusFilter, catFilter, reliabilityFilter]);

  const visibleColumns = useMemo(
    () =>
      [...formCfg.fields]
        .filter((f) => f.visible && f.showInTable)
        .sort((a, b) => a.order - b.order),
    [formCfg.fields]
  );

  const customExtraFields = useMemo(
    () => formCfg.fields.filter((f) => !f.isSystem && f.visible).sort((a, b) => a.order - b.order),
    [formCfg.fields]
  );

  const getFieldLabel = (key: string, fallback: string) =>
    formCfg.fields.find((f) => f.key === key)?.label || fallback;

  const isFieldVisible = (key: string) => {
    const f = formCfg.fields.find((x) => x.key === key);
    return f ? f.visible : true;
  };

  const openModal = (item?: Informant) => {
    if (item) {
      setEditing(item);
      const cf: Record<string, string> = {};
      Object.entries(item.custom_fields || {}).forEach(([k, v]) => {
        cf[k] = String(v ?? '');
      });
      setForm({
        code_name: item.code_name,
        full_name: item.full_name,
        contact_info: item.contact_info,
        photo_url: item.photo_url,
        organization: item.organization,
        role_in_org: item.role_in_org,
        category: item.category || categories[0] || '',
        referent_agent: item.referent_agent,
        reliability: item.reliability,
        status: item.status,
        intel_summary: item.intel_summary,
        compensation: item.compensation,
        observations: item.observations,
        custom_fields: cf,
      });
    } else {
      setEditing(null);
      setForm({
        code_name: '',
        full_name: '',
        contact_info: '',
        photo_url: '',
        organization: '',
        role_in_org: '',
        category: categories[0] || 'Source humaine régulière',
        referent_agent: user.fullName,
        reliability: 3,
        status: statuses[0] || 'Actif',
        intel_summary: '',
        compensation: '',
        observations: '',
        custom_fields: {},
      });
    }
    setModalOpen(true);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadImage(file);
      setForm((p) => ({ ...p, photo_url: url }));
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
        await apiFetch(`/api/informants/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
      } else {
        await apiFetch('/api/informants', {
          method: 'POST',
          body: JSON.stringify(form),
        });
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    }
  };

  const handleDelete = async (item: Informant) => {
    await apiFetch(`/api/informants/${item.id}`, { method: 'DELETE' });
    if (selected?.id === item.id) setSelected(null);
    await load();
  };

  const renderCell = (item: Informant, key: string) => {
    switch (key) {
      case 'code_name':
        return <span className="font-mono font-semibold text-slate-900">{item.code_name}</span>;
      case 'full_name':
        return <span className="font-medium text-slate-900">{item.full_name}</span>;
      case 'organization':
        return <span className="text-slate-600">{item.organization || '—'}</span>;
      case 'referent_agent':
        return <span className="text-slate-700">{item.referent_agent}</span>;
      case 'reliability':
        return (
          <span className="inline-flex items-center gap-0.5 font-mono font-semibold text-amber-600 tabular-nums">
            {item.reliability}/5 <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
          </span>
        );
      case 'status':
        return (
          <span
            className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${
              item.status === 'Actif'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : item.status === 'Compromis'
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            {item.status}
          </span>
        );
      default:
        return (
          <span className="text-slate-600">
            {String(item.custom_fields?.[key] ?? (item as unknown as Record<string, unknown>)[key] ?? '—')}
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{pageTitle}</h1>
          <p className="text-sm text-slate-600 mt-1">{pageSubtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => openModal()}
          className="px-4 py-2.5 bg-[#0B192C] text-white text-sm font-medium rounded-lg hover:bg-slate-800 flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Nouvel indicateur
        </button>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
      )}

      {/* Search & Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="md:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par nom de code, identité, organisation, référent..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
        >
          <option value="all">Tous les statuts</option>
          {statuses.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <div className="flex gap-2">
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="all">Toutes catégories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={reliabilityFilter}
            onChange={(e) => setReliabilityFilter(e.target.value)}
            className="px-2.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="all">Fiab. min</option>
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                ≥ {n}/5
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Chargement du registre...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">Aucun indicateur enregistré pour ces critères.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Photo</th>
                  {visibleColumns.map((col) => (
                    <th key={col.key} className="py-3 px-4 font-semibold">
                      {col.label}
                    </th>
                  ))}
                  <th className="py-3 px-4 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4">
                      <ImageWithFallback
                        src={item.photo_url}
                        alt={item.full_name}
                        kind="avatar"
                        className="w-9 h-9 rounded-full object-cover border border-slate-200 text-[10px]"
                      />
                    </td>
                    {visibleColumns.map((col) => (
                      <td key={col.key} className="py-2.5 px-4">
                        {renderCell(item, col.key)}
                      </td>
                    ))}
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setSelected(item)}
                          className="p-1.5 border border-slate-200 rounded text-slate-700 hover:bg-slate-100 cursor-pointer"
                          title="Consulter la fiche"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void generateInformantPdf(item, siteConfig, 'download')}
                          className="p-1.5 border border-slate-200 rounded text-slate-700 hover:bg-slate-100 cursor-pointer"
                          title="Télécharger PDF"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openModal(item)}
                          className="p-1.5 border border-slate-200 rounded text-slate-700 hover:bg-slate-100 cursor-pointer"
                          title="Modifier"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {canSupervise && (
                          <button
                            type="button"
                            onClick={() => void handleDelete(item)}
                            className="p-1.5 border border-red-200 rounded text-red-700 hover:bg-red-50 cursor-pointer"
                            title="Supprimer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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
      </div>

      {/* Detail Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between border-b border-slate-200 pb-4">
              <div className="flex items-center gap-4">
                <ImageWithFallback
                  src={selected.photo_url}
                  alt={selected.full_name}
                  kind="avatar"
                  className="w-16 h-16 rounded-lg object-cover border border-slate-200 shrink-0"
                />
                <div>
                  <div className="font-mono text-xs font-semibold text-blue-700">{selected.code_name}</div>
                  <h2 className="text-xl font-bold text-slate-900">{selected.full_name}</h2>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {selected.category} · Référent : {selected.referent_agent} · Fiabilité {selected.reliability}/5
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void generateInformantPdf(selected, siteConfig, 'download')}
                  className="px-3 py-1.5 text-xs font-semibold bg-[#0B192C] text-white rounded-md hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  PDF Discord
                </button>
                <button type="button" onClick={() => setSelected(null)} className="p-1 text-slate-500 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-slate-500">Coordonnées</div>
                <div className="font-semibold text-slate-900 mt-0.5">{selected.contact_info || 'Non renseigné'}</div>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-slate-500">Organisation / Rôle</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  {selected.organization || '—'} {selected.role_in_org ? `(${selected.role_in_org})` : ''}
                </div>
              </div>
            </div>

            <div className="space-y-3 text-sm">
              <div>
                <h3 className="text-xs font-semibold text-slate-500 uppercase">Informations communiquées</h3>
                <p className="mt-1 p-3 bg-slate-50 border border-slate-200 rounded-lg whitespace-pre-wrap text-slate-800">
                  {selected.intel_summary || 'Aucun renseignement enregistré.'}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 uppercase">Rémunération / Arrangement</h3>
                  <p className="mt-1 p-3 bg-slate-50 border border-slate-200 rounded-lg whitespace-pre-wrap text-slate-800">
                    {selected.compensation || 'Aucun arrangement.'}
                  </p>
                </div>
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 uppercase">Observations</h3>
                  <p className="mt-1 p-3 bg-slate-50 border border-slate-200 rounded-lg whitespace-pre-wrap text-slate-800">
                    {selected.observations || 'Aucune observation.'}
                  </p>
                </div>
              </div>
            </div>

            {customExtraFields.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {customExtraFields.map((f) => (
                  <div key={f.key} className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className="text-slate-500">{f.label}</div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {String(selected.custom_fields?.[f.key] || '—')}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {selected.history && selected.history.length > 0 && (
              <div className="pt-3 border-t border-slate-200 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <History className="w-3.5 h-3.5" />
                  Historique de la fiche
                </div>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {selected.history.map((h) => (
                    <div key={h.id} className="text-xs text-slate-600 flex justify-between bg-slate-50 px-3 py-1.5 rounded border border-slate-200">
                      <span>
                        <strong>{h.action_type}</strong> · {h.details}
                      </span>
                      <span className="text-slate-400 shrink-0 ml-2">
                        {h.author_name} · {formatDateTime(h.created_at)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-3xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                {editing ? `Modifier ${formCfg.titleLabel}` : `Nouvelle ${formCfg.titleLabel}`}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="flex items-center gap-4">
                <ImageWithFallback
                  src={form.photo_url}
                  alt={form.full_name || 'Source'}
                  kind="avatar"
                  className="w-16 h-16 rounded-lg object-cover border border-slate-200 shrink-0"
                />
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  {uploading ? 'Téléversement...' : 'Téléverser une photographie'}
                  <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {getFieldLabel('code_name', 'Nom de code / Alias')}
                  </label>
                  <input
                    type="text"
                    required
                    value={form.code_name}
                    onChange={(e) => setForm((p) => ({ ...p, code_name: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {getFieldLabel('full_name', 'Identité complète')}
                  </label>
                  <input
                    type="text"
                    required
                    value={form.full_name}
                    onChange={(e) => setForm((p) => ({ ...p, full_name: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {isFieldVisible('contact_info') && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {getFieldLabel('contact_info', 'Coordonnées')}
                    </label>
                    <input
                      type="text"
                      value={form.contact_info}
                      onChange={(e) => setForm((p) => ({ ...p, contact_info: e.target.value }))}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                )}
                {isFieldVisible('category') && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {getFieldLabel('category', 'Catégorie')}
                    </label>
                    <select
                      value={form.category}
                      onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {categories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {getFieldLabel('status', 'Statut')}
                  </label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {statuses.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                {isFieldVisible('organization') && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {getFieldLabel('organization', 'Groupe / Organisation')}
                    </label>
                    <input
                      type="text"
                      value={form.organization}
                      onChange={(e) => setForm((p) => ({ ...p, organization: e.target.value }))}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                )}
                {isFieldVisible('role_in_org') && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {getFieldLabel('role_in_org', 'Fonction ou rôle')}
                    </label>
                    <input
                      type="text"
                      value={form.role_in_org}
                      onChange={(e) => setForm((p) => ({ ...p, role_in_org: e.target.value }))}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {getFieldLabel('referent_agent', 'Agent référent')}
                  </label>
                  <input
                    type="text"
                    required
                    value={form.referent_agent}
                    onChange={(e) => setForm((p) => ({ ...p, referent_agent: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {getFieldLabel('reliability', 'Fiabilité (/5)')}
                  </label>
                  <select
                    value={form.reliability}
                    onChange={(e) => setForm((p) => ({ ...p, reliability: Number(e.target.value) }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>
                        {n} / 5
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {isFieldVisible('intel_summary') && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {getFieldLabel('intel_summary', 'Informations communiquées')}
                  </label>
                  <textarea
                    rows={3}
                    value={form.intel_summary}
                    onChange={(e) => setForm((p) => ({ ...p, intel_summary: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {isFieldVisible('compensation') && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {getFieldLabel('compensation', 'Rémunération ou arrangement')}
                    </label>
                    <textarea
                      rows={2}
                      value={form.compensation}
                      onChange={(e) => setForm((p) => ({ ...p, compensation: e.target.value }))}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                )}
                {isFieldVisible('observations') && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {getFieldLabel('observations', 'Observations')}
                    </label>
                    <textarea
                      rows={2}
                      value={form.observations}
                      onChange={(e) => setForm((p) => ({ ...p, observations: e.target.value }))}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                )}
              </div>

              {customExtraFields.length > 0 && (
                <div className="pt-2 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {customExtraFields.map((f) => (
                    <div key={f.key}>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{f.label}</label>
                      {f.type === 'textarea' ? (
                        <textarea
                          rows={2}
                          required={f.required}
                          value={form.custom_fields[f.key] || ''}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              custom_fields: { ...p.custom_fields, [f.key]: e.target.value },
                            }))
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      ) : (
                        <input
                          type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}
                          required={f.required}
                          value={form.custom_fields[f.key] || ''}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              custom_fields: { ...p.custom_fields, [f.key]: e.target.value },
                            }))
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}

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
                  Enregistrer la fiche
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
