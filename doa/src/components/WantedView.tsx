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
import { apiFetch, formatDateTime, isSupervision, uploadImage } from '../lib/api.ts';
import { generateWantedPdf } from '../lib/pdfGenerator.ts';
import type { SiteConfig, User, WantedNotice } from '../types.ts';
import { ImageWithFallback } from './TacticalIllustrations.tsx';

export const WantedView: React.FC<{
  user: User;
  siteConfig: SiteConfig;
  pageTitle?: string;
  pageSubtitle?: string;
}> = ({
  user,
  siteConfig,
  pageTitle = 'Registre des avis de recherche',
  pageSubtitle = 'Suspects recherchés, signalements, infractions, dangerosité et suivi opérationnel.',
}) => {
  const canSupervise = isSupervision(user.permissionLevel);
  const statuses = siteConfig.categories.wantedStatuses || ['Actif', 'En cours', 'Clôturé'];
  const dangerLevels = siteConfig.categories.wantedDangerLevels || ['Faible', 'Modéré', 'Élevé', 'Critique'];
  const formCfg = siteConfig.forms.wanted;

  const [items, setItems] = useState<WantedNotice[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dangerFilter, setDangerFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selected, setSelected] = useState<WantedNotice | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<WantedNotice | null>(null);
  const [uploading, setUploading] = useState(false);

  const [form, setForm] = useState({
    notice_number: '',
    suspect_name: '',
    photo_url: '',
    physical_description: '',
    search_reason: '',
    offenses: '',
    danger_level: dangerLevels[1] || 'Modéré',
    last_known_location: '',
    vehicle_info: '',
    responsible_agent: user.fullName,
    status: statuses[0] || 'Actif',
    custom_fields: {} as Record<string, string>,
  });

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<WantedNotice[]>('/api/wanted');
      setItems(data);
      if (selected) {
        setSelected(data.find((w) => w.id === selected.id) || null);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement des avis de recherche.');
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
      if (dangerFilter !== 'all' && item.danger_level !== dangerFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        item.notice_number.toLowerCase().includes(q) ||
        item.suspect_name.toLowerCase().includes(q) ||
        item.search_reason.toLowerCase().includes(q) ||
        item.offenses.toLowerCase().includes(q) ||
        item.last_known_location.toLowerCase().includes(q) ||
        item.vehicle_info.toLowerCase().includes(q)
      );
    });
  }, [items, search, statusFilter, dangerFilter]);

  const visibleColumns = useMemo(
    () => [...formCfg.fields].filter((f) => f.visible && f.showInTable).sort((a, b) => a.order - b.order),
    [formCfg.fields]
  );

  const customExtraFields = useMemo(
    () => formCfg.fields.filter((f) => !f.isSystem && f.visible).sort((a, b) => a.order - b.order),
    [formCfg.fields]
  );

  const openModal = (item?: WantedNotice) => {
    if (item) {
      setEditing(item);
      const cf: Record<string, string> = {};
      Object.entries(item.custom_fields || {}).forEach(([k, v]) => {
        cf[k] = String(v ?? '');
      });
      setForm({
        notice_number: item.notice_number,
        suspect_name: item.suspect_name,
        photo_url: item.photo_url,
        physical_description: item.physical_description,
        search_reason: item.search_reason,
        offenses: item.offenses,
        danger_level: item.danger_level,
        last_known_location: item.last_known_location,
        vehicle_info: item.vehicle_info,
        responsible_agent: item.responsible_agent,
        status: item.status,
        custom_fields: cf,
      });
    } else {
      setEditing(null);
      setForm({
        notice_number: `BOLO-DOA-${new Date().getFullYear()}-${String(items.length + 1).padStart(3, '0')}`,
        suspect_name: '',
        photo_url: '',
        physical_description: '',
        search_reason: '',
        offenses: '',
        danger_level: dangerLevels[1] || 'Modéré',
        last_known_location: '',
        vehicle_info: '',
        responsible_agent: user.fullName,
        status: statuses[0] || 'Actif',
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
        await apiFetch(`/api/wanted/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
      } else {
        await apiFetch('/api/wanted', {
          method: 'POST',
          body: JSON.stringify(form),
        });
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur sauvegarde.');
    }
  };

  const handleDelete = async (item: WantedNotice) => {
    await apiFetch(`/api/wanted/${item.id}`, { method: 'DELETE' });
    if (selected?.id === item.id) setSelected(null);
    await load();
  };

  const getDangerStyle = (lvl: string) => {
    if (lvl === 'Critique') return 'bg-red-50 border-red-200 text-red-800';
    if (lvl === 'Élevé') return 'bg-amber-50 border-amber-200 text-amber-800';
    return 'bg-slate-50 border-slate-200 text-slate-700';
  };

  const renderCell = (item: WantedNotice, key: string) => {
    switch (key) {
      case 'notice_number':
        return <span className="font-mono font-semibold text-blue-700">{item.notice_number}</span>;
      case 'suspect_name':
        return <span className="font-semibold text-slate-900">{item.suspect_name}</span>;
      case 'search_reason':
        return <span className="text-slate-600 line-clamp-1 max-w-[240px]">{item.search_reason}</span>;
      case 'danger_level':
        return <span className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${getDangerStyle(item.danger_level)}`}>{item.danger_level}</span>;
      case 'last_known_location':
        return <span className="text-slate-600">{item.last_known_location || '—'}</span>;
      case 'responsible_agent':
        return <span className="text-slate-700">{item.responsible_agent}</span>;
      case 'status':
        return (
          <span
            className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${
              item.status === 'Actif'
                ? 'bg-red-50 border-red-200 text-red-800'
                : item.status === 'En cours'
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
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
          Nouvel avis de recherche
        </button>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="md:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par numéro d’avis, suspect, infraction, secteur, véhicule..."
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
        <select
          value={dangerFilter}
          onChange={(e) => setDangerFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
        >
          <option value="all">Toute dangerosité</option>
          {dangerLevels.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Chargement des avis de recherche...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">Aucun avis de recherche trouvé.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Suspect</th>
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
                        alt={item.suspect_name}
                        kind="suspect"
                        className="w-9 h-9 rounded-lg object-cover border border-slate-200 text-[10px]"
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
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void generateWantedPdf(item, siteConfig, 'download')}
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
              <div className="flex items-center gap-4">
                <ImageWithFallback
                  src={selected.photo_url}
                  alt={selected.suspect_name}
                  kind="suspect"
                  className="w-16 h-16 rounded-lg object-cover border border-slate-200 shrink-0"
                />
                <div>
                  <div className="font-mono text-xs font-semibold text-red-700">{selected.notice_number}</div>
                  <h2 className="text-xl font-bold text-slate-900">{selected.suspect_name}</h2>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Dangerosité : <strong>{selected.danger_level}</strong> · Statut : <strong>{selected.status}</strong> · Agent : {selected.responsible_agent}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void generateWantedPdf(selected, siteConfig, 'download')}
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
                <div className="text-slate-500">Dernière localisation connue</div>
                <div className="font-semibold text-slate-900 mt-0.5">{selected.last_known_location || 'Non précisée'}</div>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-slate-500">Véhicule éventuel</div>
                <div className="font-semibold text-slate-900 mt-0.5">{selected.vehicle_info || 'Aucun'}</div>
              </div>
            </div>

            <div className="space-y-3 text-sm">
              <div>
                <h3 className="text-xs font-semibold text-slate-500 uppercase">Description physique</h3>
                <p className="mt-1 p-3 bg-slate-50 border border-slate-200 rounded-lg whitespace-pre-wrap text-slate-800">
                  {selected.physical_description || 'Non renseignée.'}
                </p>
              </div>
              <div>
                <h3 className="text-xs font-semibold text-slate-500 uppercase">Motif de recherche</h3>
                <p className="mt-1 p-3 bg-slate-50 border border-slate-200 rounded-lg whitespace-pre-wrap text-slate-800">
                  {selected.search_reason}
                </p>
              </div>
              <div>
                <h3 className="text-xs font-semibold text-slate-500 uppercase">Infractions reprochées</h3>
                <p className="mt-1 p-3 bg-slate-50 border border-slate-200 rounded-lg whitespace-pre-wrap text-slate-800">
                  {selected.offenses || 'Non précisées.'}
                </p>
              </div>
            </div>

            {selected.history && selected.history.length > 0 && (
              <div className="pt-3 border-t border-slate-200 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <History className="w-3.5 h-3.5" />
                  Historique de l’avis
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
                {editing ? 'Modifier l’avis de recherche' : 'Nouvel avis de recherche DOA'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="flex items-center gap-4">
                <ImageWithFallback
                  src={form.photo_url}
                  alt={form.suspect_name || 'Suspect'}
                  kind="suspect"
                  className="w-16 h-16 rounded-lg object-cover border border-slate-200 shrink-0"
                />
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  {uploading ? 'Téléversement...' : 'Photo du suspect'}
                  <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Numéro d’avis</label>
                  <input
                    type="text"
                    required
                    value={form.notice_number}
                    onChange={(e) => setForm((p) => ({ ...p, notice_number: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Identité du suspect</label>
                  <input
                    type="text"
                    required
                    value={form.suspect_name}
                    onChange={(e) => setForm((p) => ({ ...p, suspect_name: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Niveau de dangerosité</label>
                  <select
                    value={form.danger_level}
                    onChange={(e) => setForm((p) => ({ ...p, danger_level: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {dangerLevels.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Statut</label>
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
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description physique</label>
                <textarea
                  rows={2}
                  value={form.physical_description}
                  onChange={(e) => setForm((p) => ({ ...p, physical_description: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Motif de recherche</label>
                  <textarea
                    rows={3}
                    required
                    value={form.search_reason}
                    onChange={(e) => setForm((p) => ({ ...p, search_reason: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Infractions reprochées</label>
                  <textarea
                    rows={3}
                    value={form.offenses}
                    onChange={(e) => setForm((p) => ({ ...p, offenses: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Dernière localisation connue</label>
                  <input
                    type="text"
                    value={form.last_known_location}
                    onChange={(e) => setForm((p) => ({ ...p, last_known_location: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Véhicule éventuel</label>
                  <input
                    type="text"
                    value={form.vehicle_info}
                    onChange={(e) => setForm((p) => ({ ...p, vehicle_info: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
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
                  Enregistrer l’avis
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
