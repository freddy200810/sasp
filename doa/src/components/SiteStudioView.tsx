import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  Layout,
  ListChecks,
  Plus,
  Settings,
  Tags,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import { apiFetch, resolveAssetUrl, uploadImage } from '../lib/api.ts';
import type { CustomFieldDef, CustomPage, SiteConfig } from '../types.ts';

type StudioTab = 'unit' | 'navigation' | 'categories' | 'forms' | 'recruitment';
type FormTarget = 'informant' | 'wanted' | 'seizure' | 'case';

export const SiteStudioView: React.FC<{
  siteConfig: SiteConfig;
  customPages: CustomPage[];
  onConfigUpdated: (cfg: SiteConfig) => void;
  onCustomPagesChanged: () => void;
  pageTitle?: string;
  pageSubtitle?: string;
}> = ({
  siteConfig,
  customPages,
  onConfigUpdated,
  onCustomPagesChanged,
  pageTitle = 'Personnalisation complète DOA',
  pageSubtitle = 'Modification sans code des textes, rubriques, catégories, statuts, formulaires et colonnes de tableaux.',
}) => {
  const [tab, setTab] = useState<StudioTab>('unit');
  const [draft, setDraft] = useState<SiteConfig>(siteConfig);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  // Custom page creator
  const [newPage, setNewPage] = useState({
    title: '',
    subtitle: '',
    category: 'Procédures',
    content: '',
    embedUrl: '',
  });

  // Form editor selector
  const [activeForm, setActiveForm] = useState<FormTarget>('informant');
  const [newField, setNewField] = useState({
    label: '',
    type: 'text' as CustomFieldDef['type'],
    required: false,
    showInTable: true,
  });

  useEffect(() => {
    setDraft(siteConfig);
  }, [siteConfig]);

  const saveConfig = async (label: string, payload: Partial<SiteConfig>) => {
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      const updated = await apiFetch<SiteConfig>('/api/config', {
        method: 'PUT',
        body: JSON.stringify({ ...payload, changeSectionLabel: label }),
      });
      onConfigUpdated(updated);
      setSavedMsg(`Modifications « ${label} » enregistrées.`);
      setTimeout(() => setSavedMsg(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur enregistrement.');
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const url = await uploadImage(file);
      setDraft((p) => ({ ...p, unitInfo: { ...p.unitInfo, logoUrl: url } }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur téléversement logo.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleCreateCustomPage = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/custom-pages', {
        method: 'POST',
        body: JSON.stringify(newPage),
      });
      setNewPage({ title: '', subtitle: '', category: 'Procédures', content: '', embedUrl: '' });
      onCustomPagesChanged();
      setSavedMsg('Nouvelle rubrique ajoutée au menu.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur création rubrique.');
    }
  };

  const handleDeleteCustomPage = async (id: number) => {
    await apiFetch(`/api/custom-pages/${id}`, { method: 'DELETE' });
    onCustomPagesChanged();
  };

  const moveNavItem = (idx: number, dir: -1 | 1) => {
    const sorted = [...draft.navigation].sort((a, b) => a.order - b.order);
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= sorted.length) return;
    const tempOrder = sorted[idx]!.order;
    sorted[idx]!.order = sorted[swapIdx]!.order;
    sorted[swapIdx]!.order = tempOrder;
    setDraft((p) => ({ ...p, navigation: sorted.sort((a, b) => a.order - b.order) }));
  };

  const updateCategoryList = (key: keyof SiteConfig['categories'], rawText: string) => {
    const items = rawText
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean);
    setDraft((p) => ({
      ...p,
      categories: { ...p.categories, [key]: items },
    }));
  };

  const moveFormField = (idx: number, dir: -1 | 1) => {
    const fields = [...draft.forms[activeForm].fields].sort((a, b) => a.order - b.order);
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= fields.length) return;
    const tmp = fields[idx]!.order;
    fields[idx]!.order = fields[swapIdx]!.order;
    fields[swapIdx]!.order = tmp;
    setDraft((p) => ({
      ...p,
      forms: {
        ...p.forms,
        [activeForm]: { ...p.forms[activeForm], fields: fields.sort((a, b) => a.order - b.order) },
      },
    }));
  };

  const addCustomField = () => {
    if (!newField.label.trim()) return;
    const fields = draft.forms[activeForm].fields;
    const key = `custom_${Date.now().toString(36)}`;
    const maxOrder = fields.reduce((m, f) => Math.max(m, f.order), 0);
    const nextField: CustomFieldDef = {
      key,
      label: newField.label.trim(),
      type: newField.type,
      required: newField.required,
      visible: true,
      showInTable: newField.showInTable,
      order: maxOrder + 1,
      isSystem: false,
    };
    setDraft((p) => ({
      ...p,
      forms: {
        ...p.forms,
        [activeForm]: { ...p.forms[activeForm], fields: [...fields, nextField] },
      },
    }));
    setNewField({ label: '', type: 'text', required: false, showInTable: true });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{pageTitle}</h1>
        <p className="text-sm text-slate-600 mt-1">{pageSubtitle}</p>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
      )}
      {savedMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm rounded-lg flex items-center gap-2">
          <Check className="w-4 h-4" /> {savedMsg}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 bg-white border border-slate-200 rounded-lg p-2">
        {[
          { id: 'unit', label: 'Identité & Textes généraux', icon: <Settings className="w-4 h-4" /> },
          { id: 'navigation', label: 'Rubriques, Titres & Pages personnalisées', icon: <Layout className="w-4 h-4" /> },
          { id: 'categories', label: 'Catégories & Statuts', icon: <Tags className="w-4 h-4" /> },
          { id: 'forms', label: 'Formulaires, Champs & Colonnes', icon: <ListChecks className="w-4 h-4" /> },
          { id: 'recruitment', label: 'Recrutement public', icon: <UserPlus className="w-4 h-4" /> },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as StudioTab)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer ${
              tab === t.id ? 'bg-[#0B192C] text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Unit Info */}
      {tab === 'unit' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void saveConfig('Informations générales de l’unité', { unitInfo: draft.unitInfo });
          }}
          className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
        >
          <div className="flex items-center gap-4 pb-3 border-b border-slate-200">
            <img
              src={resolveAssetUrl(draft.unitInfo.logoUrl)}
              alt="Logo DOA"
              className="w-16 h-16 rounded-full object-cover border border-slate-200 bg-white"
            />
            <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              {uploadingLogo ? 'Téléversement...' : 'Changer le logo du portail'}
              <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nom complet de l’unité</label>
              <input
                type="text"
                value={draft.unitInfo.unitName}
                onChange={(e) => setDraft((p) => ({ ...p, unitInfo: { ...p.unitInfo, unitName: e.target.value } }))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nom court (barre latérale)</label>
              <input
                type="text"
                value={draft.unitInfo.shortName}
                onChange={(e) => setDraft((p) => ({ ...p, unitInfo: { ...p.unitInfo, shortName: e.target.value } }))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Sous-titre barre latérale</label>
              <input
                type="text"
                value={draft.unitInfo.sidebarSubtitle}
                onChange={(e) => setDraft((p) => ({ ...p, unitInfo: { ...p.unitInfo, sidebarSubtitle: e.target.value } }))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Devise</label>
              <input
                type="text"
                value={draft.unitInfo.motto}
                onChange={(e) => setDraft((p) => ({ ...p, unitInfo: { ...p.unitInfo, motto: e.target.value } }))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Titre page de connexion</label>
            <input
              type="text"
              value={draft.unitInfo.loginHeadline}
              onChange={(e) => setDraft((p) => ({ ...p, unitInfo: { ...p.unitInfo, loginHeadline: e.target.value } }))}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Description page de connexion</label>
            <textarea
              rows={2}
              value={draft.unitInfo.loginDescription}
              onChange={(e) => setDraft((p) => ({ ...p, unitInfo: { ...p.unitInfo, loginDescription: e.target.value } }))}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Présentation officielle de la mission DOA</label>
            <textarea
              rows={3}
              value={draft.unitInfo.missionStatement}
              onChange={(e) => setDraft((p) => ({ ...p, unitInfo: { ...p.unitInfo, missionStatement: e.target.value } }))}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-sm bg-[#0B192C] text-white font-semibold rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              Enregistrer l’identité DOA
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: Navigation & Custom Pages */}
      {tab === 'navigation' && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void saveConfig('Rubriques et titres des pages', { navigation: draft.navigation });
            }}
            className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
          >
            <h2 className="text-base font-bold text-slate-900">Ordre, libellés et titres des rubriques du menu</h2>
            <div className="space-y-2">
              {[...draft.navigation]
                .sort((a, b) => a.order - b.order)
                .map((nav, idx) => (
                  <div key={nav.id} className="grid grid-cols-1 lg:grid-cols-12 gap-2 items-center p-2.5 border border-slate-200 rounded-lg">
                    <div className="lg:col-span-2 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => moveNavItem(idx, -1)}
                        disabled={idx === 0}
                        className="p-1 border border-slate-200 rounded disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveNavItem(idx, 1)}
                        disabled={idx === draft.navigation.length - 1}
                        className="p-1 border border-slate-200 rounded disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            navigation: p.navigation.map((n) =>
                              n.id === nav.id ? { ...n, visible: !n.visible } : n
                            ),
                          }))
                        }
                        className="p-1 border border-slate-200 rounded cursor-pointer"
                        title={nav.visible ? 'Visible' : 'Masqué'}
                      >
                        {nav.visible ? <Eye className="w-3.5 h-3.5 text-emerald-700" /> : <EyeOff className="w-3.5 h-3.5 text-slate-400" />}
                      </button>
                    </div>
                    <input
                      type="text"
                      value={nav.group}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          navigation: p.navigation.map((n) => (n.id === nav.id ? { ...n, group: e.target.value } : n)),
                        }))
                      }
                      className="lg:col-span-2 px-2 py-1.5 text-xs border border-slate-300 rounded"
                      placeholder="Groupe"
                    />
                    <input
                      type="text"
                      value={nav.label}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          navigation: p.navigation.map((n) => (n.id === nav.id ? { ...n, label: e.target.value } : n)),
                        }))
                      }
                      className="lg:col-span-2 px-2 py-1.5 text-xs border border-slate-300 rounded font-medium"
                      placeholder="Menu"
                    />
                    <input
                      type="text"
                      value={nav.pageTitle}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          navigation: p.navigation.map((n) =>
                            n.id === nav.id ? { ...n, pageTitle: e.target.value } : n
                          ),
                        }))
                      }
                      className="lg:col-span-3 px-2 py-1.5 text-xs border border-slate-300 rounded"
                      placeholder="Titre de page"
                    />
                    <input
                      type="text"
                      value={nav.pageSubtitle}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          navigation: p.navigation.map((n) =>
                            n.id === nav.id ? { ...n, pageSubtitle: e.target.value } : n
                          ),
                        }))
                      }
                      className="lg:col-span-3 px-2 py-1.5 text-xs border border-slate-300 rounded"
                      placeholder="Sous-titre"
                    />
                  </div>
                ))}
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 text-sm bg-[#0B192C] text-white font-semibold rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Enregistrer la navigation
              </button>
            </div>
          </form>

          {/* Custom Rubriques */}
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900">Créer une nouvelle rubrique / page libre</h2>
            <form onSubmit={handleCreateCustomPage} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                placeholder="Titre de la rubrique"
                value={newPage.title}
                onChange={(e) => setNewPage((p) => ({ ...p, title: e.target.value }))}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                placeholder="Catégorie (ex: Procédures)"
                value={newPage.category}
                onChange={(e) => setNewPage((p) => ({ ...p, category: e.target.value }))}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                placeholder="Sous-titre"
                value={newPage.subtitle}
                onChange={(e) => setNewPage((p) => ({ ...p, subtitle: e.target.value }))}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="url"
                placeholder="Lien intégré Canva ou Google Docs (optionnel)"
                value={newPage.embedUrl}
                onChange={(e) => setNewPage((p) => ({ ...p, embedUrl: e.target.value }))}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <textarea
                rows={3}
                placeholder="Contenu de la page..."
                value={newPage.content}
                onChange={(e) => setNewPage((p) => ({ ...p, content: e.target.value }))}
                className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <div className="sm:col-span-2 flex justify-end">
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Ajouter au menu latéral
                </button>
              </div>
            </form>

            {customPages.length > 0 && (
              <div className="pt-4 border-t border-slate-200 space-y-2">
                <div className="text-xs font-semibold text-slate-700">Rubriques personnalisées existantes</div>
                {customPages.map((cp) => (
                  <div key={cp.id} className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                    <div>
                      <span className="font-semibold text-slate-900">{cp.title}</span> ·{' '}
                      <span className="text-slate-500">{cp.category}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteCustomPage(cp.id)}
                      className="p-1.5 text-red-700 hover:bg-red-50 rounded cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Categories & Statuses */}
      {tab === 'categories' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void saveConfig('Catégories et statuts', { categories: draft.categories });
          }}
          className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
        >
          <p className="text-xs text-slate-500">Un élément par ligne. Ces listes pilotent tous les filtres et formulaires du portail DOA.</p>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              { key: 'informantStatuses', label: 'Statuts des indicateurs' },
              { key: 'informantCategories', label: 'Catégories d’indicateurs' },
              { key: 'wantedStatuses', label: 'Statuts des avis de recherche' },
              { key: 'wantedDangerLevels', label: 'Niveaux de dangerosité' },
              { key: 'seizureNatures', label: 'Natures de saisie' },
              { key: 'caseStatuses', label: 'Statuts des dossiers d’enquête' },
              { key: 'caseConfidentialityLevels', label: 'Niveaux de confidentialité' },
              { key: 'announcementCategories', label: 'Catégories d’annonces' },
              { key: 'regulationCategories', label: 'Catégories du règlement DOA' },
              { key: 'trainingCategories', label: 'Catégories de formations DOA' },
              { key: 'applicationStatuses', label: 'Statuts des candidatures' },
            ].map((item) => (
              <div key={item.key}>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{item.label}</label>
                <textarea
                  rows={5}
                  value={((draft.categories[item.key as keyof SiteConfig['categories']] as string[]) || []).join('\n')}
                  onChange={(e) => updateCategoryList(item.key as keyof SiteConfig['categories'], e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                />
              </div>
            ))}
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-sm bg-[#0B192C] text-white font-semibold rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              Enregistrer les catégories & statuts
            </button>
          </div>
        </form>
      )}

      {/* TAB 4: Forms, Fields & Table Columns */}
      {tab === 'forms' && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
            {[
              { id: 'informant', label: 'Indicateurs' },
              { id: 'wanted', label: 'Avis de recherche' },
              { id: 'seizure', label: 'Saisies' },
              { id: 'case', label: 'Dossiers d’enquête' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setActiveForm(f.id as FormTarget)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                  activeForm === f.id ? 'bg-[#0B192C] text-white' : 'bg-slate-100 text-slate-700'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Titre du formulaire</label>
              <input
                type="text"
                value={draft.forms[activeForm].titleLabel}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    forms: { ...p.forms, [activeForm]: { ...p.forms[activeForm], titleLabel: e.target.value } },
                  }))
                }
                className="w-full max-w-md px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700">Champs du formulaire & colonnes du tableau</div>
              {[...draft.forms[activeForm].fields]
                .sort((a, b) => a.order - b.order)
                .map((field, idx) => (
                  <div key={field.key} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 border border-slate-200 rounded-lg">
                    <div className="sm:col-span-2 flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveFormField(idx, -1)}
                        className="p-1 border border-slate-200 rounded disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === draft.forms[activeForm].fields.length - 1}
                        onClick={() => moveFormField(idx, 1)}
                        className="p-1 border border-slate-200 rounded disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <span className="text-[10px] font-mono text-slate-400 truncate">{field.type}</span>
                    </div>
                    <input
                      type="text"
                      value={field.label}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          forms: {
                            ...p.forms,
                            [activeForm]: {
                              ...p.forms[activeForm],
                              fields: p.forms[activeForm].fields.map((x) =>
                                x.key === field.key ? { ...x, label: e.target.value } : x
                              ),
                            },
                          },
                        }))
                      }
                      className="sm:col-span-4 px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                    />
                    <label className="sm:col-span-2 flex items-center gap-1.5 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={field.visible}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            forms: {
                              ...p.forms,
                              [activeForm]: {
                                ...p.forms[activeForm],
                                fields: p.forms[activeForm].fields.map((x) =>
                                  x.key === field.key ? { ...x, visible: e.target.checked } : x
                                ),
                              },
                            },
                          }))
                        }
                      />
                      Champ actif
                    </label>
                    <label className="sm:col-span-3 flex items-center gap-1.5 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={field.showInTable}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            forms: {
                              ...p.forms,
                              [activeForm]: {
                                ...p.forms[activeForm],
                                fields: p.forms[activeForm].fields.map((x) =>
                                  x.key === field.key ? { ...x, showInTable: e.target.checked } : x
                                ),
                              },
                            },
                          }))
                        }
                      />
                      Colonne tableau
                    </label>
                    <div className="sm:col-span-1 flex justify-end">
                      {!field.isSystem && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((p) => ({
                              ...p,
                              forms: {
                                ...p.forms,
                                [activeForm]: {
                                  ...p.forms[activeForm],
                                  fields: p.forms[activeForm].fields.filter((x) => x.key !== field.key),
                                },
                              },
                            }))
                          }
                          className="p-1 text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
            </div>

            {/* Add Custom Field */}
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
              <div className="text-xs font-semibold text-slate-800">Ajouter un champ personnalisé au formulaire</div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  placeholder="Libellé du champ (ex: Fréquence radio, Quartier...)"
                  value={newField.label}
                  onChange={(e) => setNewField((p) => ({ ...p, label: e.target.value }))}
                  className="flex-1 min-w-[200px] px-3 py-1.5 text-xs border border-slate-300 rounded bg-white"
                />
                <select
                  value={newField.type}
                  onChange={(e) => setNewField((p) => ({ ...p, type: e.target.value as CustomFieldDef['type'] }))}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                >
                  <option value="text">Texte court</option>
                  <option value="textarea">Texte long</option>
                  <option value="number">Nombre</option>
                  <option value="date">Date</option>
                </select>
                <label className="flex items-center gap-1 text-xs">
                  <input
                    type="checkbox"
                    checked={newField.showInTable}
                    onChange={(e) => setNewField((p) => ({ ...p, showInTable: e.target.checked }))}
                  />
                  Afficher en colonne
                </label>
                <button
                  type="button"
                  onClick={addCustomField}
                  className="px-3 py-1.5 text-xs font-semibold bg-[#0B192C] text-white rounded flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Ajouter
                </button>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveConfig(`Champs et colonnes (${activeForm})`, { forms: draft.forms })}
                className="px-5 py-2 text-sm bg-[#0B192C] text-white font-semibold rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Enregistrer les formulaires & colonnes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: Public Recruitment Settings */}
      {tab === 'recruitment' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void saveConfig('Paramètres de recrutement public', { recruitment: draft.recruitment });
          }}
          className="bg-white border border-slate-200 rounded-lg p-6 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">Portail public de recrutement DOA</h2>
              <p className="text-xs text-slate-500">
                Personnalisez les critères affichés avant connexion et ouvrez ou fermez le dépôt de candidatures.
              </p>
            </div>
          </div>

          <label className="flex items-center gap-2.5 p-3 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.recruitment.allowPublicRecruitment}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  recruitment: { ...p.recruitment, allowPublicRecruitment: e.target.checked },
                }))
              }
            />
            Ouvrir les candidatures publiques sur le portail externe
          </label>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Texte d’introduction recrutement DOA</label>
            <textarea
              rows={3}
              value={draft.recruitment.intro}
              onChange={(e) =>
                setDraft((p) => ({ ...p, recruitment: { ...p.recruitment, intro: e.target.value } }))
              }
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Conditions d’admission (une par ligne)
              </label>
              <textarea
                rows={5}
                value={draft.recruitment.requirements.join('\n')}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    recruitment: {
                      ...p.recruitment,
                      requirements: e.target.value
                        .split('\n')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    },
                  }))
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Attentes et responsabilités (une par ligne)
              </label>
              <textarea
                rows={5}
                value={draft.recruitment.expectations.join('\n')}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    recruitment: {
                      ...p.recruitment,
                      expectations: e.target.value
                        .split('\n')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    },
                  }))
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700">Étapes du parcours de sélection</label>
              <button
                type="button"
                onClick={() =>
                  setDraft((p) => ({
                    ...p,
                    recruitment: {
                      ...p.recruitment,
                      stages: [
                        ...p.recruitment.stages,
                        {
                          step: String(p.recruitment.stages.length + 1),
                          title: 'Nouvelle étape',
                          desc: '',
                        },
                      ],
                    },
                  }))
                }
                className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Ajouter une étape
              </button>
            </div>
            <div className="space-y-2">
              {draft.recruitment.stages.map((st, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 border border-slate-200 rounded-lg">
                  <input
                    type="text"
                    value={st.step}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        recruitment: {
                          ...p.recruitment,
                          stages: p.recruitment.stages.map((x, i) => (i === idx ? { ...x, step: e.target.value } : x)),
                        },
                      }))
                    }
                    placeholder="N°"
                    className="sm:col-span-1 px-2 py-1.5 text-xs border border-slate-300 rounded text-center font-mono"
                  />
                  <input
                    type="text"
                    value={st.title}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        recruitment: {
                          ...p.recruitment,
                          stages: p.recruitment.stages.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)),
                        },
                      }))
                    }
                    placeholder="Titre de l'étape"
                    className="sm:col-span-4 px-2.5 py-1.5 text-xs border border-slate-300 rounded font-medium"
                  />
                  <input
                    type="text"
                    value={st.desc}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        recruitment: {
                          ...p.recruitment,
                          stages: p.recruitment.stages.map((x, i) => (i === idx ? { ...x, desc: e.target.value } : x)),
                        },
                      }))
                    }
                    placeholder="Description courte"
                    className="sm:col-span-6 px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                  />
                  <div className="sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          recruitment: {
                            ...p.recruitment,
                            stages: p.recruitment.stages.filter((_, i) => i !== idx),
                          },
                        }))
                      }
                      className="p-1 text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-sm bg-[#0B192C] text-white font-semibold rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              Enregistrer le recrutement public
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
