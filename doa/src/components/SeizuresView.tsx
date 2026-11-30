import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  Edit3,
  Eye,
  FileText,
  History,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, formatDateShort, formatDateTime, isSupervision, resolveAssetUrl, uploadImage } from '../lib/api.ts';
import { generateSeizurePdf } from '../lib/pdfGenerator.ts';
import type { InvestigationCase, Seizure, SeizureItem, SiteConfig, User } from '../types.ts';

export const SeizuresView: React.FC<{
  user: User;
  siteConfig: SiteConfig;
  pageTitle?: string;
  pageSubtitle?: string;
}> = ({
  user,
  siteConfig,
  pageTitle = 'Registre des saisies',
  pageSubtitle = 'Enregistrement détaillé des produits, quantités, scellés, photographies et dossiers associés.',
}) => {
  const canSupervise = isSupervision(user.permissionLevel);
  const natures = siteConfig.categories.seizureNatures || ['Stupéfiants'];
  const formCfg = siteConfig.forms.seizure;

  const [items, setItems] = useState<Seizure[]>([]);
  const [cases, setCases] = useState<InvestigationCase[]>([]);
  const [search, setSearch] = useState('');
  const [natureFilter, setNatureFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selected, setSelected] = useState<Seizure | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Seizure | null>(null);
  const [uploading, setUploading] = useState(false);

  const [form, setForm] = useState({
    file_number: '',
    seizure_date: new Date().toISOString().slice(0, 10),
    responsible_agent: user.fullName,
    participating_agents: '',
    location: '',
    concerned_entity: '',
    nature: natures[0] || 'Stupéfiants',
    items: [{ name: '', quantity: '', unit: 'g', notes: '' }] as SeizureItem[],
    photos: [] as string[],
    observations: '',
    associated_case_id: '' as string,
    associated_case_ref: '',
    custom_fields: {} as Record<string, string>,
  });

  const load = async () => {
    setLoading(true);
    try {
      const [szRes, casesRes] = await Promise.all([
        apiFetch<Seizure[]>('/api/seizures'),
        apiFetch<InvestigationCase[]>('/api/cases').catch(() => [] as InvestigationCase[]),
      ]);
      setItems(szRes);
      setCases(casesRes);
      if (selected) {
        setSelected(szRes.find((s) => s.id === selected.id) || null);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement des saisies.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    return items.filter((item) => {
      if (natureFilter !== 'all' && item.nature !== natureFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        item.file_number.toLowerCase().includes(q) ||
        item.location.toLowerCase().includes(q) ||
        item.concerned_entity.toLowerCase().includes(q) ||
        item.responsible_agent.toLowerCase().includes(q) ||
        item.items.some((it) => it.name.toLowerCase().includes(q))
      );
    });
  }, [items, search, natureFilter]);

  const visibleColumns = useMemo(
    () => [...formCfg.fields].filter((f) => f.visible && f.showInTable).sort((a, b) => a.order - b.order),
    [formCfg.fields]
  );

  const customExtraFields = useMemo(
    () => formCfg.fields.filter((f) => !f.isSystem && f.visible).sort((a, b) => a.order - b.order),
    [formCfg.fields]
  );

  const openModal = (item?: Seizure) => {
    if (item) {
      setEditing(item);
      const cf: Record<string, string> = {};
      Object.entries(item.custom_fields || {}).forEach(([k, v]) => {
        cf[k] = String(v ?? '');
      });
      setForm({
        file_number: item.file_number,
        seizure_date: item.seizure_date,
        responsible_agent: item.responsible_agent,
        participating_agents: item.participating_agents,
        location: item.location,
        concerned_entity: item.concerned_entity,
        nature: item.nature,
        items: item.items.length > 0 ? item.items : [{ name: '', quantity: '', unit: 'g', notes: '' }],
        photos: item.photos || [],
        observations: item.observations,
        associated_case_id: item.associated_case_id ? String(item.associated_case_id) : '',
        associated_case_ref: item.associated_case_ref || '',
        custom_fields: cf,
      });
    } else {
      setEditing(null);
      setForm({
        file_number: `SZ-DOA-${new Date().getFullYear()}-${String(items.length + 1).padStart(3, '0')}`,
        seizure_date: new Date().toISOString().slice(0, 10),
        responsible_agent: user.fullName,
        participating_agents: '',
        location: '',
        concerned_entity: '',
        nature: natures[0] || 'Stupéfiants',
        items: [{ name: '', quantity: '', unit: 'g', notes: '' }],
        photos: [],
        observations: '',
        associated_case_id: '',
        associated_case_ref: '',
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
      setForm((p) => ({ ...p, photos: [...p.photos, url] }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur téléversement.');
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = form.items.filter((it) => it.name.trim() && it.quantity.trim());
    if (validItems.length === 0) {
      setError('Veuillez saisir au moins un élément saisi et sa quantité.');
      return;
    }
    const payload = {
      ...form,
      items: validItems,
      associated_case_id: form.associated_case_id ? Number(form.associated_case_id) : null,
    };
    try {
      if (editing) {
        await apiFetch(`/api/seizures/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/seizures', { method: 'POST', body: JSON.stringify(payload) });
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur sauvegarde saisie.');
    }
  };

  const handleDelete = async (item: Seizure) => {
    await apiFetch(`/api/seizures/${item.id}`, { method: 'DELETE' });
    if (selected?.id === item.id) setSelected(null);
    await load();
  };

  const renderCell = (item: Seizure, key: string) => {
    switch (key) {
      case 'file_number':
        return <span className="font-mono font-semibold text-blue-700">{item.file_number}</span>;
      case 'seizure_date':
        return <span className="tabular-nums text-slate-700">{formatDateShort(item.seizure_date)}</span>;
      case 'responsible_agent':
        return <span className="text-slate-800">{item.responsible_agent}</span>;
      case 'location':
        return <span className="text-slate-700">{item.location}</span>;
      case 'concerned_entity':
        return <span className="font-medium text-slate-900">{item.concerned_entity}</span>;
      case 'nature':
        return <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-800">{item.nature}</span>;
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
          Enregistrer une saisie
        </button>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg p-4 grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="md:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par numéro, lieu, organisation, produit saisi..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <select
          value={natureFilter}
          onChange={(e) => setNatureFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
        >
          <option value="all">Toutes natures de saisie</option>
          {natures.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Chargement des saisies...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">Aucune saisie enregistrée.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  {visibleColumns.map((col) => (
                    <th key={col.key} className="py-3 px-4 font-semibold">
                      {col.label}
                    </th>
                  ))}
                  <th className="py-3 px-4 font-semibold">Éléments</th>
                  <th className="py-3 px-4 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    {visibleColumns.map((col) => (
                      <td key={col.key} className="py-2.5 px-4">
                        {renderCell(item, col.key)}
                      </td>
                    ))}
                    <td className="py-2.5 px-4 text-slate-700 font-medium tabular-nums">
                      {item.items.length} article(s)
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setSelected(item)}
                          className="p-1.5 border border-slate-200 rounded text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void generateSeizurePdf(item, siteConfig, 'download')}
                          className="p-1.5 border border-slate-200 rounded text-slate-700 hover:bg-slate-100 cursor-pointer"
                          title="Télécharger PDF"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openModal(item)}
                          className="p-1.5 border border-slate-200 rounded text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {canSupervise && (
                          <button
                            type="button"
                            onClick={() => void handleDelete(item)}
                            className="p-1.5 border border-red-200 rounded text-red-700 hover:bg-red-50 cursor-pointer"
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
              <div>
                <div className="font-mono text-xs font-semibold text-blue-700">{selected.file_number}</div>
                <h2 className="text-xl font-bold text-slate-900">Saisie — {selected.concerned_entity}</h2>
                <div className="text-xs text-slate-500 mt-0.5">
                  {formatDateShort(selected.seizure_date)} · {selected.location} · Responsable : {selected.responsible_agent}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void generateSeizurePdf(selected, siteConfig, 'download')}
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
                <div className="text-slate-500">Agents participants</div>
                <div className="font-semibold text-slate-900 mt-0.5">{selected.participating_agents || 'Aucun'}</div>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-slate-500">Dossier associé</div>
                <div className="font-semibold text-slate-900 mt-0.5">{selected.associated_case_ref || 'Aucun'}</div>
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-500 uppercase">Liste des éléments saisis</h3>
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2 px-3 font-semibold">Élément</th>
                      <th className="py-2 px-3 font-semibold">Quantité</th>
                      <th className="py-2 px-3 font-semibold">Précisions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selected.items.map((it, idx) => (
                      <tr key={idx}>
                        <td className="py-2 px-3 font-medium text-slate-900">{it.name}</td>
                        <td className="py-2 px-3 font-mono font-semibold text-slate-800">
                          {it.quantity} {it.unit}
                        </td>
                        <td className="py-2 px-3 text-slate-600">{it.notes || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {selected.observations && (
              <div>
                <h3 className="text-xs font-semibold text-slate-500 uppercase">Observations</h3>
                <p className="mt-1 p-3 bg-slate-50 border border-slate-200 rounded-lg text-sm whitespace-pre-wrap text-slate-800">
                  {selected.observations}
                </p>
              </div>
            )}

            {selected.photos.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-500 uppercase">Photographies des scellés</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {selected.photos.map((url, idx) => (
                    <img
                      key={idx}
                      src={resolveAssetUrl(url)}
                      alt={`Saisie ${idx + 1}`}
                      className="w-full h-32 object-cover rounded-lg border border-slate-200"
                    />
                  ))}
                </div>
              </div>
            )}

            {selected.history && selected.history.length > 0 && (
              <div className="pt-3 border-t border-slate-200 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <History className="w-3.5 h-3.5" />
                  Historique
                </div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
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
                {editing ? 'Modifier la saisie' : 'Nouvelle saisie DOA'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Numéro de dossier</label>
                  <input
                    type="text"
                    required
                    value={form.file_number}
                    onChange={(e) => setForm((p) => ({ ...p, file_number: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date de la saisie</label>
                  <input
                    type="date"
                    required
                    value={form.seizure_date}
                    onChange={(e) => setForm((p) => ({ ...p, seizure_date: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nature de la saisie</label>
                  <select
                    value={form.nature}
                    onChange={(e) => setForm((p) => ({ ...p, nature: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {natures.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Agent responsable</label>
                  <input
                    type="text"
                    required
                    value={form.responsible_agent}
                    onChange={(e) => setForm((p) => ({ ...p, responsible_agent: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Agents participants</label>
                  <input
                    type="text"
                    value={form.participating_agents}
                    onChange={(e) => setForm((p) => ({ ...p, participating_agents: e.target.value }))}
                    placeholder="Noms ou matricules..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Lieu de saisie</label>
                  <input
                    type="text"
                    required
                    value={form.location}
                    onChange={(e) => setForm((p) => ({ ...p, location: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Personne ou organisation concernée</label>
                  <input
                    type="text"
                    required
                    value={form.concerned_entity}
                    onChange={(e) => setForm((p) => ({ ...p, concerned_entity: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {/* Multi-Items Section */}
              <div className="space-y-2 border border-slate-200 rounded-lg p-3.5 bg-slate-50/70">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-800">Éléments saisis et quantités</label>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((p) => ({
                        ...p,
                        items: [...p.items, { name: '', quantity: '', unit: 'g', notes: '' }],
                      }))
                    }
                    className="px-2.5 py-1 text-xs font-semibold bg-[#0B192C] text-white rounded flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ajouter un élément
                  </button>
                </div>

                {form.items.map((it, idx) => (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      required
                      placeholder="Produit / Objet saisi"
                      value={it.name}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          items: p.items.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)),
                        }))
                      }
                      className="sm:col-span-5 px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Qté"
                      value={it.quantity}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          items: p.items.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x)),
                        }))
                      }
                      className="sm:col-span-2 px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white font-mono"
                    />
                    <input
                      type="text"
                      placeholder="Unité (g, kg, $, pcs)"
                      value={it.unit}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          items: p.items.map((x, i) => (i === idx ? { ...x, unit: e.target.value } : x)),
                        }))
                      }
                      className="sm:col-span-2 px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Précision"
                      value={it.notes || ''}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          items: p.items.map((x, i) => (i === idx ? { ...x, notes: e.target.value } : x)),
                        }))
                      }
                      className="sm:col-span-2 px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                    />
                    <div className="sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        disabled={form.items.length <= 1}
                        onClick={() => setForm((p) => ({ ...p, items: p.items.filter((_, i) => i !== idx) }))}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Dossier d’enquête associé (optionnel)</label>
                  <select
                    value={form.associated_case_id}
                    onChange={(e) => {
                      const found = cases.find((c) => String(c.id) === e.target.value);
                      setForm((p) => ({
                        ...p,
                        associated_case_id: e.target.value,
                        associated_case_ref: found ? `${found.case_number} — ${found.title}` : '',
                      }));
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Aucun dossier lié</option>
                    {cases.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.case_number} — {c.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Référence dossier (libre si non listé)</label>
                  <input
                    type="text"
                    value={form.associated_case_ref}
                    onChange={(e) => setForm((p) => ({ ...p, associated_case_ref: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Observations & scellés</label>
                <textarea
                  rows={2}
                  value={form.observations}
                  onChange={(e) => setForm((p) => ({ ...p, observations: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              {/* Photos */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700">Photographies des saisies</label>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {uploading ? 'Téléversement...' : 'Ajouter une photo'}
                    <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                  </label>
                </div>
                {form.photos.length > 0 && (
                  <div className="flex flex-wrap gap-3">
                    {form.photos.map((url, idx) => (
                      <div key={idx} className="relative w-24 h-20 rounded-lg overflow-hidden border border-slate-200">
                        <img src={resolveAssetUrl(url)} alt="" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setForm((p) => ({ ...p, photos: p.photos.filter((_, i) => i !== idx) }))}
                          className="absolute top-1 right-1 w-5 h-5 bg-slate-900/80 text-white rounded-full flex items-center justify-center text-xs cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {customExtraFields.length > 0 && (
                <div className="pt-2 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {customExtraFields.map((f) => (
                    <div key={f.key}>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{f.label}</label>
                      <input
                        type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}
                        required={f.required}
                        value={form.custom_fields[f.key] || ''}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, custom_fields: { ...p.custom_fields, [f.key]: e.target.value } }))
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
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
                  Enregistrer la saisie
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
