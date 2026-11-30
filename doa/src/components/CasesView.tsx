import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  Edit3,
  Eye,
  FileText,
  History,
  Link2,
  Lock,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, formatDateShort, formatDateTime, isSupervision, resolveAssetUrl, uploadImage } from '../lib/api.ts';
import { generateCasePdf } from '../lib/pdfGenerator.ts';
import type {
  CaseDocumentEntry,
  CaseReportEntry,
  CaseTimelineEvent,
  Informant,
  InvestigationCase,
  Seizure,
  SiteConfig,
  User,
  WantedNotice,
} from '../types.ts';

export const CasesView: React.FC<{
  user: User;
  siteConfig: SiteConfig;
  pageTitle?: string;
  pageSubtitle?: string;
}> = ({
  user,
  siteConfig,
  pageTitle = 'Dossiers d’enquête DOA',
  pageSubtitle = 'Centralisation des enquêtes, chronologies, comptes rendus, pièces et gestion stricte de la confidentialité.',
}) => {
  const canSupervise = isSupervision(user.permissionLevel);
  const statuses = siteConfig.categories.caseStatuses || [
    'Nouveau',
    'En cours',
    'En attente',
    'À compléter',
    'Clôturé',
    'Archivé',
  ];
  const confLevels = siteConfig.categories.caseConfidentialityLevels || [
    'Standard',
    'Restreint',
    'Confidentiel Direction',
    'Top Secret',
  ];
  const formCfg = siteConfig.forms.case;

  const [cases, setCases] = useState<InvestigationCase[]>([]);
  const [informants, setInformants] = useState<Informant[]>([]);
  const [seizures, setSeizures] = useState<Seizure[]>([]);
  const [wanted, setWanted] = useState<WantedNotice[]>([]);
  const [agents, setAgents] = useState<User[]>([]);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [confFilter, setConfFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selected, setSelected] = useState<InvestigationCase | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<InvestigationCase | null>(null);
  const [uploading, setUploading] = useState(false);

  const [form, setForm] = useState({
    case_number: '',
    title: '',
    opened_date: new Date().toISOString().slice(0, 10),
    responsible_agent: user.fullName,
    participating_agents: '',
    concerned_persons: '',
    concerned_organizations: '',
    summary: '',
    timeline: [] as CaseTimelineEvent[],
    gathered_intel: '',
    reports: [] as CaseReportEntry[],
    photos: [] as string[],
    documents: [] as CaseDocumentEntry[],
    linked_informant_ids: [] as number[],
    linked_seizure_ids: [] as number[],
    linked_wanted_ids: [] as number[],
    conclusion: '',
    status: statuses[0] || 'Nouveau',
    confidentiality_level: confLevels[0] || 'Standard',
    allowed_user_ids: [] as number[],
    custom_fields: {} as Record<string, string>,
  });

  const load = async () => {
    setLoading(true);
    try {
      const [cRes, infRes, szRes, wnRes, agRes] = await Promise.all([
        apiFetch<InvestigationCase[]>('/api/cases'),
        apiFetch<Informant[]>('/api/informants'),
        apiFetch<Seizure[]>('/api/seizures'),
        apiFetch<WantedNotice[]>('/api/wanted'),
        apiFetch<User[]>('/api/agents'),
      ]);
      setCases(cRes);
      setInformants(infRes);
      setSeizures(szRes);
      setWanted(wnRes);
      setAgents(agRes);
      if (selected) {
        setSelected(cRes.find((x) => x.id === selected.id) || null);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement des dossiers.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    return cases.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (confFilter !== 'all' && c.confidentiality_level !== confFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        c.case_number.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.responsible_agent.toLowerCase().includes(q) ||
        c.concerned_persons.toLowerCase().includes(q) ||
        c.concerned_organizations.toLowerCase().includes(q) ||
        c.summary.toLowerCase().includes(q)
      );
    });
  }, [cases, search, statusFilter, confFilter]);

  const visibleColumns = useMemo(
    () => [...formCfg.fields].filter((f) => f.visible && f.showInTable).sort((a, b) => a.order - b.order),
    [formCfg.fields]
  );

  const customExtraFields = useMemo(
    () => formCfg.fields.filter((f) => !f.isSystem && f.visible).sort((a, b) => a.order - b.order),
    [formCfg.fields]
  );

  const openModal = (item?: InvestigationCase) => {
    if (item) {
      setEditing(item);
      const cf: Record<string, string> = {};
      Object.entries(item.custom_fields || {}).forEach(([k, v]) => {
        cf[k] = String(v ?? '');
      });
      setForm({
        case_number: item.case_number,
        title: item.title,
        opened_date: item.opened_date,
        responsible_agent: item.responsible_agent,
        participating_agents: item.participating_agents,
        concerned_persons: item.concerned_persons,
        concerned_organizations: item.concerned_organizations,
        summary: item.summary,
        timeline: item.timeline || [],
        gathered_intel: item.gathered_intel,
        reports: item.reports || [],
        photos: item.photos || [],
        documents: item.documents || [],
        linked_informant_ids: item.linked_informant_ids || [],
        linked_seizure_ids: item.linked_seizure_ids || [],
        linked_wanted_ids: item.linked_wanted_ids || [],
        conclusion: item.conclusion,
        status: item.status,
        confidentiality_level: item.confidentiality_level,
        allowed_user_ids: item.allowed_user_ids || [],
        custom_fields: cf,
      });
    } else {
      setEditing(null);
      setForm({
        case_number: `DOA-${new Date().getFullYear()}-${String(cases.length + 1).padStart(3, '0')}`,
        title: '',
        opened_date: new Date().toISOString().slice(0, 10),
        responsible_agent: user.fullName,
        participating_agents: '',
        concerned_persons: '',
        concerned_organizations: '',
        summary: '',
        timeline: [],
        gathered_intel: '',
        reports: [],
        photos: [],
        documents: [],
        linked_informant_ids: [],
        linked_seizure_ids: [],
        linked_wanted_ids: [],
        conclusion: '',
        status: statuses[0] || 'Nouveau',
        confidentiality_level: confLevels[0] || 'Standard',
        allowed_user_ids: [user.id],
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
    try {
      if (editing) {
        await apiFetch(`/api/cases/${editing.id}`, { method: 'PUT', body: JSON.stringify(form) });
      } else {
        await apiFetch('/api/cases', { method: 'POST', body: JSON.stringify(form) });
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur sauvegarde du dossier.');
    }
  };

  const handleDelete = async (item: InvestigationCase) => {
    await apiFetch(`/api/cases/${item.id}`, { method: 'DELETE' });
    if (selected?.id === item.id) setSelected(null);
    await load();
  };

  const toggleId = (list: number[], id: number) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const getConfBadgeStyle = (lvl: string) => {
    if (lvl === 'Top Secret') return 'bg-red-50 border-red-300 text-red-800';
    if (lvl === 'Confidentiel Direction') return 'bg-amber-50 border-amber-300 text-amber-800';
    if (lvl === 'Restreint') return 'bg-blue-50 border-blue-200 text-blue-800';
    return 'bg-slate-50 border-slate-200 text-slate-700';
  };

  const renderCell = (item: InvestigationCase, key: string) => {
    switch (key) {
      case 'case_number':
        return <span className="font-mono font-semibold text-blue-700">{item.case_number}</span>;
      case 'title':
        return <span className="font-semibold text-slate-900">{item.title}</span>;
      case 'opened_date':
        return <span className="tabular-nums text-slate-700">{formatDateShort(item.opened_date)}</span>;
      case 'responsible_agent':
        return <span className="text-slate-800">{item.responsible_agent}</span>;
      case 'concerned_organizations':
        return <span className="text-slate-600">{item.concerned_organizations || '—'}</span>;
      case 'status':
        return (
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded border bg-slate-50 border-slate-200 text-slate-800">
            {item.status}
          </span>
        );
      case 'confidentiality_level':
        return (
          <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded border ${getConfBadgeStyle(item.confidentiality_level)}`}>
            <Lock className="w-3 h-3" />
            {item.confidentiality_level}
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
          Ouvrir un dossier d’enquête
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
            placeholder="Rechercher par numéro, intitulé, responsable, cible, organisation..."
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
          value={confFilter}
          onChange={(e) => setConfFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
        >
          <option value="all">Toute confidentialité</option>
          {confLevels.map((lvl) => (
            <option key={lvl} value={lvl}>
              {lvl}
            </option>
          ))}
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Chargement des dossiers...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">Aucun dossier d’enquête accessible.</div>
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
                          onClick={() =>
                            void generateCasePdf(item, siteConfig, { informants, seizures, wanted }, 'download')
                          }
                          className="p-1.5 border border-slate-200 rounded text-slate-700 hover:bg-slate-100 cursor-pointer"
                          title="Télécharger PDF complet"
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

      {/* Case Detail Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-4xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between border-b border-slate-200 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-blue-700">{selected.case_number}</span>
                  <span className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${getConfBadgeStyle(selected.confidentiality_level)}`}>
                    {selected.confidentiality_level}
                  </span>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded border bg-slate-50 border-slate-200 text-slate-800">
                    {selected.status}
                  </span>
                </div>
                <h2 className="text-xl font-bold text-slate-900 mt-1">{selected.title}</h2>
                <div className="text-xs text-slate-500 mt-0.5">
                  Ouvert le {formatDateShort(selected.opened_date)} · Responsable : {selected.responsible_agent}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void generateCasePdf(selected, siteConfig, { informants, seizures, wanted }, 'download')
                  }
                  className="px-3 py-1.5 text-xs font-semibold bg-[#0B192C] text-white rounded-md hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  PDF Complet Discord
                </button>
                <button type="button" onClick={() => setSelected(null)} className="p-1 text-slate-500 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-slate-500">Agents participants</div>
                <div className="font-semibold text-slate-900 mt-0.5">{selected.participating_agents || 'Aucun'}</div>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-slate-500">Personnes concernées</div>
                <div className="font-semibold text-slate-900 mt-0.5">{selected.concerned_persons || '—'}</div>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-slate-500">Organisations concernées</div>
                <div className="font-semibold text-slate-900 mt-0.5">{selected.concerned_organizations || '—'}</div>
              </div>
            </div>

            <div className="space-y-4 text-sm">
              <div>
                <h3 className="text-xs font-semibold text-slate-500 uppercase">Résumé de l’enquête</h3>
                <p className="mt-1 p-3 bg-slate-50 border border-slate-200 rounded-lg whitespace-pre-wrap text-slate-800">
                  {selected.summary}
                </p>
              </div>

              {selected.gathered_intel && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 uppercase">Informations recueillies</h3>
                  <p className="mt-1 p-3 bg-slate-50 border border-slate-200 rounded-lg whitespace-pre-wrap text-slate-800">
                    {selected.gathered_intel}
                  </p>
                </div>
              )}

              {selected.timeline.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-slate-500 uppercase">Chronologie des faits</h3>
                  <div className="space-y-2">
                    {selected.timeline.map((ev, idx) => (
                      <div key={idx} className="p-3 bg-slate-50 border-l-4 border-[#0B192C] rounded-r-lg text-xs">
                        <div className="font-bold text-slate-900">
                          {ev.date} — {ev.title}
                        </div>
                        <div className="text-slate-700 mt-0.5 whitespace-pre-wrap">{ev.description}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selected.reports.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-slate-500 uppercase">Comptes rendus</h3>
                  <div className="space-y-2">
                    {selected.reports.map((rep, idx) => (
                      <div key={idx} className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1">
                        <div className="flex justify-between font-bold text-slate-900">
                          <span>{rep.title}</span>
                          <span className="text-slate-500">
                            {rep.author} · {rep.date}
                          </span>
                        </div>
                        <p className="text-slate-700 whitespace-pre-wrap">{rep.content}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(selected.linked_informant_ids.length > 0 ||
                selected.linked_seizure_ids.length > 0 ||
                selected.linked_wanted_ids.length > 0) && (
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <Link2 className="w-3.5 h-3.5" />
                    Éléments associés au dossier
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <div className="text-slate-500">Indicateurs</div>
                      <div className="font-medium text-slate-900 mt-0.5">
                        {informants
                          .filter((i) => selected.linked_informant_ids.includes(i.id))
                          .map((i) => i.code_name)
                          .join(', ') || 'Aucun'}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Saisies</div>
                      <div className="font-medium text-slate-900 mt-0.5">
                        {seizures
                          .filter((s) => selected.linked_seizure_ids.includes(s.id))
                          .map((s) => s.file_number)
                          .join(', ') || 'Aucune'}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Avis de recherche</div>
                      <div className="font-medium text-slate-900 mt-0.5">
                        {wanted
                          .filter((w) => selected.linked_wanted_ids.includes(w.id))
                          .map((w) => `${w.notice_number} (${w.suspect_name})`)
                          .join(', ') || 'Aucun'}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {selected.photos.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {selected.photos.map((url, idx) => (
                    <img
                      key={idx}
                      src={resolveAssetUrl(url)}
                      alt={`Pièce ${idx + 1}`}
                      className="w-full h-32 object-cover rounded-lg border border-slate-200"
                    />
                  ))}
                </div>
              )}

              {selected.conclusion && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 uppercase">Conclusion</h3>
                  <p className="mt-1 p-3 bg-slate-50 border border-slate-200 rounded-lg whitespace-pre-wrap text-slate-800">
                    {selected.conclusion}
                  </p>
                </div>
              )}
            </div>

            {selected.history && selected.history.length > 0 && (
              <div className="pt-3 border-t border-slate-200 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <History className="w-3.5 h-3.5" />
                  Historique du dossier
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
          <div className="bg-white border border-slate-200 rounded-lg max-w-4xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                {editing ? `Modifier ${editing.case_number}` : 'Nouveau dossier d’enquête DOA'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Numéro de dossier</label>
                  <input
                    type="text"
                    required
                    value={form.case_number}
                    onChange={(e) => setForm((p) => ({ ...p, case_number: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Intitulé du dossier</label>
                  <input
                    type="text"
                    required
                    value={form.title}
                    onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date d’ouverture</label>
                  <input
                    type="date"
                    required
                    value={form.opened_date}
                    onChange={(e) => setForm((p) => ({ ...p, opened_date: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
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
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">Niveau de confidentialité</label>
                  <select
                    value={form.confidentiality_level}
                    onChange={(e) => setForm((p) => ({ ...p, confidentiality_level: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {confLevels.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {lvl}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {form.confidentiality_level !== 'Standard' && (
                <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-lg space-y-2">
                  <div className="text-xs font-semibold text-amber-900">
                    Agents explicitement autorisés (en plus des habilitations hiérarchiques) :
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-h-32 overflow-y-auto">
                    {agents.map((ag) => (
                      <label key={ag.id} className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.allowed_user_ids.includes(ag.id)}
                          onChange={() =>
                            setForm((p) => ({
                              ...p,
                              allowed_user_ids: toggleId(p.allowed_user_ids, ag.id),
                            }))
                          }
                        />
                        <span className="truncate">{ag.fullName}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Personnes concernées</label>
                  <textarea
                    rows={2}
                    value={form.concerned_persons}
                    onChange={(e) => setForm((p) => ({ ...p, concerned_persons: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Organisations concernées</label>
                  <textarea
                    rows={2}
                    value={form.concerned_organizations}
                    onChange={(e) => setForm((p) => ({ ...p, concerned_organizations: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Résumé de l’enquête</label>
                <textarea
                  rows={3}
                  required
                  value={form.summary}
                  onChange={(e) => setForm((p) => ({ ...p, summary: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Informations recueillies</label>
                <textarea
                  rows={3}
                  value={form.gathered_intel}
                  onChange={(e) => setForm((p) => ({ ...p, gathered_intel: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              {/* Timeline Events */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800">Chronologie des faits</span>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((p) => ({
                        ...p,
                        timeline: [
                          ...p.timeline,
                          { date: new Date().toISOString().slice(0, 10), title: '', description: '' },
                        ],
                      }))
                    }
                    className="px-2.5 py-1 text-xs font-semibold bg-[#0B192C] text-white rounded flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Ajouter une date
                  </button>
                </div>
                {form.timeline.map((ev, idx) => (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-start">
                    <input
                      type="date"
                      value={ev.date}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          timeline: p.timeline.map((x, i) => (i === idx ? { ...x, date: e.target.value } : x)),
                        }))
                      }
                      className="sm:col-span-3 px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Titre événement"
                      value={ev.title}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          timeline: p.timeline.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)),
                        }))
                      }
                      className="sm:col-span-4 px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Détail..."
                      value={ev.description}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          timeline: p.timeline.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)),
                        }))
                      }
                      className="sm:col-span-4 px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, timeline: p.timeline.filter((_, i) => i !== idx) }))}
                      className="sm:col-span-1 p-1.5 text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Reports */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800">Comptes rendus d’enquête</span>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((p) => ({
                        ...p,
                        reports: [
                          ...p.reports,
                          {
                            date: new Date().toISOString().slice(0, 10),
                            author: user.fullName,
                            title: '',
                            content: '',
                          },
                        ],
                      }))
                    }
                    className="px-2.5 py-1 text-xs font-semibold bg-[#0B192C] text-white rounded flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Ajouter un compte rendu
                  </button>
                </div>
                {form.reports.map((rep, idx) => (
                  <div key={idx} className="p-2.5 bg-white border border-slate-200 rounded space-y-2">
                    <div className="flex gap-2">
                      <input
                        type="date"
                        value={rep.date}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            reports: p.reports.map((x, i) => (i === idx ? { ...x, date: e.target.value } : x)),
                          }))
                        }
                        className="px-2 py-1 text-xs border border-slate-300 rounded"
                      />
                      <input
                        type="text"
                        placeholder="Titre du compte rendu"
                        value={rep.title}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            reports: p.reports.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)),
                          }))
                        }
                        className="flex-1 px-2 py-1 text-xs border border-slate-300 rounded"
                      />
                      <button
                        type="button"
                        onClick={() => setForm((p) => ({ ...p, reports: p.reports.filter((_, i) => i !== idx) }))}
                        className="p-1 text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      placeholder="Contenu du compte rendu..."
                      value={rep.content}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          reports: p.reports.map((x, i) => (i === idx ? { ...x, content: e.target.value } : x)),
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded"
                    />
                  </div>
                ))}
              </div>

              {/* Linked Entities */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                <div>
                  <div className="font-semibold text-slate-800 mb-1.5">Indicateurs associés</div>
                  <div className="max-h-28 overflow-y-auto space-y-1">
                    {informants.map((inf) => (
                      <label key={inf.id} className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.linked_informant_ids.includes(inf.id)}
                          onChange={() =>
                            setForm((p) => ({
                              ...p,
                              linked_informant_ids: toggleId(p.linked_informant_ids, inf.id),
                            }))
                          }
                        />
                        <span className="truncate">{inf.code_name}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="font-semibold text-slate-800 mb-1.5">Saisies associées</div>
                  <div className="max-h-28 overflow-y-auto space-y-1">
                    {seizures.map((sz) => (
                      <label key={sz.id} className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.linked_seizure_ids.includes(sz.id)}
                          onChange={() =>
                            setForm((p) => ({
                              ...p,
                              linked_seizure_ids: toggleId(p.linked_seizure_ids, sz.id),
                            }))
                          }
                        />
                        <span className="truncate">{sz.file_number}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="font-semibold text-slate-800 mb-1.5">Avis de recherche</div>
                  <div className="max-h-28 overflow-y-auto space-y-1">
                    {wanted.map((wn) => (
                      <label key={wn.id} className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.linked_wanted_ids.includes(wn.id)}
                          onChange={() =>
                            setForm((p) => ({
                              ...p,
                              linked_wanted_ids: toggleId(p.linked_wanted_ids, wn.id),
                            }))
                          }
                        />
                        <span className="truncate">
                          {wn.notice_number} ({wn.suspect_name})
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Conclusion</label>
                <textarea
                  rows={2}
                  value={form.conclusion}
                  onChange={(e) => setForm((p) => ({ ...p, conclusion: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700">Photographies & Pièces visuelles</label>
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
                  Enregistrer le dossier
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
