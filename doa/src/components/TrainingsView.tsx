import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Edit3,
  ExternalLink,
  FileText,
  MapPin,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  apiFetch,
  formatDateShort,
  isSupervision,
  resolveAssetUrl,
  toEmbedPreviewInfo,
  uploadImage,
} from '../lib/api.ts';
import type { SiteConfig, Training, TrainingResource, User } from '../types.ts';

export const TrainingsView: React.FC<{
  user: User;
  siteConfig: SiteConfig;
  pageTitle?: string;
  pageSubtitle?: string;
}> = ({
  user,
  siteConfig,
  pageTitle = 'Centre de formation DOA',
  pageSubtitle = 'Bibliothèque pédagogique structurée, protocoles d’enquête et visionneuse Google Docs / Canva intégrée.',
}) => {
  const canManage = isSupervision(user.permissionLevel);
  const categories = useMemo(
    () =>
      siteConfig.categories.trainingCategories?.length
        ? siteConfig.categories.trainingCategories
        : [
            'Renseignement & Sources',
            'Enquête & Filature',
            'Procédures & Saisies',
            'Intervention & Sécurité',
            'Doctrine & Analyse',
          ],
    [siteConfig.categories.trainingCategories]
  );

  const [trainings, setTrainings] = useState<Training[]>([]);
  const [selected, setSelected] = useState<Training | null>(null);
  const [catFilter, setCatFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Training | null>(null);
  const [uploading, setUploading] = useState(false);
  const [form, setForm] = useState({
    title: '',
    category: categories[0] || 'Renseignement & Sources',
    shortDescription: '',
    objectives: '',
    prerequisites: '',
    detailedFlow: '',
    stepsText: '',
    instructions: '',
    evaluationCriteria: '',
    locationsText: '',
    googleDocsUrl: '',
    resources: [] as TrainingResource[],
    images: [] as string[],
  });

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<Training[]>('/api/trainings');
      setTrainings(data);
      if (selected) {
        const refreshed = data.find((t) => t.id === selected.id) || null;
        setSelected(refreshed);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement des formations.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const openModal = (t?: Training) => {
    if (t) {
      setEditing(t);
      setForm({
        title: t.title,
        category: t.category,
        shortDescription: t.short_description,
        objectives: t.objectives,
        prerequisites: t.prerequisites,
        detailedFlow: t.detailed_flow,
        stepsText: t.steps.join('\n'),
        instructions: t.instructions,
        evaluationCriteria: t.evaluation_criteria,
        locationsText: t.locations_text,
        googleDocsUrl: t.google_docs_url,
        resources: t.resources,
        images: t.images,
      });
    } else {
      setEditing(null);
      setForm({
        title: '',
        category: categories[0] || 'Renseignement & Sources',
        shortDescription: '',
        objectives: '',
        prerequisites: '',
        detailedFlow: '',
        stepsText: '',
        instructions: '',
        evaluationCriteria: '',
        locationsText: '',
        googleDocsUrl: '',
        resources: [],
        images: [],
      });
    }
    setModalOpen(true);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadImage(file);
      setForm((p) => ({ ...p, images: [...p.images, url] }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du téléversement.');
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      title: form.title,
      category: form.category,
      shortDescription: form.shortDescription,
      objectives: form.objectives,
      prerequisites: form.prerequisites,
      detailedFlow: form.detailedFlow,
      steps: form.stepsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      instructions: form.instructions,
      evaluationCriteria: form.evaluationCriteria,
      locationsText: form.locationsText,
      googleDocsUrl: form.googleDocsUrl,
      resources: form.resources.filter((r) => r.title && r.url),
      images: form.images,
    };

    try {
      if (editing) {
        await apiFetch(`/api/trainings/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/trainings', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    }
  };

  const handleDelete = async (t: Training) => {
    try {
      await apiFetch(`/api/trainings/${t.id}`, { method: 'DELETE' });
      if (selected?.id === t.id) setSelected(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de supprimer la formation.');
    }
  };

  const filtered = useMemo(() => {
    return trainings.filter((t) => {
      if (catFilter !== 'all' && t.category !== catFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          t.title.toLowerCase().includes(q) ||
          t.short_description.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [trainings, catFilter, search]);

  if (selected) {
    const embedInfo = toEmbedPreviewInfo(selected.google_docs_url);

    return (
      <div className="space-y-6 max-w-5xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setSelected(null)}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Retour au centre de formation
          </button>

          {canManage && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openModal(selected)}
                className="px-3.5 py-2 text-xs font-medium bg-[#0B192C] text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Modifier / Remplacer document
              </button>
              <button
                type="button"
                onClick={() => void handleDelete(selected)}
                className="px-3.5 py-2 text-xs font-medium border border-red-200 text-red-700 rounded-lg hover:bg-red-50 flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Supprimer
              </button>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-6 md:p-8 space-y-6">
          <div className="space-y-2 border-b border-slate-200 pb-5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-semibold text-blue-700">{selected.category}</span>
              <span>·</span>
              <span>Rédigé par {selected.created_by}</span>
              <span>·</span>
              <span className="font-mono tabular-nums">Mis à jour le {formatDateShort(selected.updated_at)}</span>
            </div>
            <h1 className="text-2xl md:text-3xl font-bold text-slate-900">{selected.title}</h1>
            <p className="text-sm text-slate-600 leading-relaxed">{selected.short_description}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-slate-900">Présentation et objectifs</h2>
              <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
                {selected.objectives || 'Non précisé.'}
              </p>
            </div>

            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-slate-900">Conditions nécessaires pour participer</h2>
              <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
                {selected.prerequisites || 'Aucune condition préalable particulière.'}
              </p>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-100">
            <h2 className="text-sm font-semibold text-slate-900">Déroulement détaillé</h2>
            <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
              {selected.detailed_flow || 'Non précisé.'}
            </p>
          </div>

          {selected.steps.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <h2 className="text-sm font-semibold text-slate-900">Étapes à respecter</h2>
              <ol className="space-y-2">
                {selected.steps.map((step, i) => (
                  <li key={i} className="flex items-start gap-3 text-sm text-slate-700">
                    <span className="font-mono text-xs font-semibold text-blue-700 mt-0.5 tabular-nums">
                      {String(i + 1).padStart(2, '0')}.
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-slate-100">
            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-slate-900">Consignes à transmettre aux agents</h2>
              <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
                {selected.instructions || 'Aucune consigne spécifique.'}
              </p>
            </div>
            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-slate-900">Critères de réussite et d’évaluation</h2>
              <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
                {selected.evaluation_criteria || 'Évaluation continue par l’instructeur.'}
              </p>
            </div>
          </div>

          {selected.locations_text && (
            <div className="pt-2 border-t border-slate-100 flex items-start gap-2.5 text-sm text-slate-700">
              <MapPin className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
              <div>
                <span className="font-semibold text-slate-900">Lieux recommandés : </span>
                {selected.locations_text}
              </div>
            </div>
          )}

          {selected.images.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <h2 className="text-sm font-semibold text-slate-900">Supports visuels et schémas</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                {selected.images.map((imgUrl, idx) => (
                  <img
                    key={idx}
                    src={resolveAssetUrl(imgUrl)}
                    alt={`${selected.title} - illustration ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-44 object-cover rounded-lg border border-slate-200"
                  />
                ))}
              </div>
            </div>
          )}

          {selected.resources.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <h2 className="text-sm font-semibold text-slate-900">Ressources complémentaires</h2>
              <div className="flex flex-wrap gap-2">
                {selected.resources.map((res, idx) => (
                  <a
                    key={idx}
                    href={res.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-800"
                  >
                    <FileText className="w-3.5 h-3.5 text-blue-700" />
                    {res.title}
                    <ExternalLink className="w-3 h-3 text-slate-400" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {selected.google_docs_url && (
            <div className="space-y-3 pt-4 border-t border-slate-200">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Document pédagogique intégré ({embedInfo.label || 'Lien externe'})
                </h2>
                <a
                  href={selected.google_docs_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Ouvrir le document
                </a>
              </div>
              {embedInfo.previewUrl ? (
                <div className="border border-slate-300 rounded-lg overflow-hidden bg-slate-100 h-[560px]">
                  <iframe
                    src={embedInfo.previewUrl}
                    title={`Document ${selected.title}`}
                    className="w-full h-full border-0"
                    sandbox="allow-scripts allow-same-origin allow-popups"
                  />
                </div>
              ) : (
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600">
                  L’aperçu intégré accepte les liens Google Docs, Slides, Sheets, Drive ou Canva. Utilisez le bouton
                  ci-dessus pour consulter le document externe.
                </div>
              )}
            </div>
          )}
        </div>

        {renderTrainingModal()}
      </div>
    );
  }

  function renderTrainingModal() {
    if (!modalOpen) return null;
    const categoryChoices = Array.from(new Set([...categories, form.category].filter(Boolean)));
    return (
      <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-lg max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h2 className="text-lg font-bold text-slate-900">
              {editing ? 'Modifier la formation' : 'Ajouter une formation DOA'}
            </h2>
            <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-slate-500 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nom de la formation</label>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Catégorie</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {categoryChoices.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Courte description</label>
              <input
                type="text"
                required
                value={form.shortDescription}
                onChange={(e) => setForm((p) => ({ ...p, shortDescription: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Lien Google Docs / Canva (intégré dans la visionneuse)
              </label>
              <input
                type="url"
                value={form.googleDocsUrl}
                onChange={(e) => setForm((p) => ({ ...p, googleDocsUrl: e.target.value }))}
                placeholder="https://docs.google.com/document/d/.../edit ou https://www.canva.com/design/..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Présentation et objectifs</label>
                <textarea
                  rows={3}
                  value={form.objectives}
                  onChange={(e) => setForm((p) => ({ ...p, objectives: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Conditions nécessaires</label>
                <textarea
                  rows={3}
                  value={form.prerequisites}
                  onChange={(e) => setForm((p) => ({ ...p, prerequisites: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Déroulement détaillé</label>
              <textarea
                rows={3}
                value={form.detailedFlow}
                onChange={(e) => setForm((p) => ({ ...p, detailedFlow: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Étapes à respecter (une étape par ligne)
              </label>
              <textarea
                rows={4}
                value={form.stepsText}
                onChange={(e) => setForm((p) => ({ ...p, stepsText: e.target.value }))}
                placeholder={'1. Briefing initial\n2. Contrôle sécurité\n3. Mise en situation'}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Consignes aux agents</label>
                <textarea
                  rows={3}
                  value={form.instructions}
                  onChange={(e) => setForm((p) => ({ ...p, instructions: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Critères d’évaluation</label>
                <textarea
                  rows={3}
                  value={form.evaluationCriteria}
                  onChange={(e) => setForm((p) => ({ ...p, evaluationCriteria: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Lieux de formation associés</label>
              <input
                type="text"
                value={form.locationsText}
                onChange={(e) => setForm((p) => ({ ...p, locationsText: e.target.value }))}
                placeholder="Ex: Zone portuaire de Los Santos · Blaine County"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700">Ressources complémentaires (liens)</label>
                <button
                  type="button"
                  onClick={() =>
                    setForm((p) => ({
                      ...p,
                      resources: [...p.resources, { title: '', url: '', type: 'Document' }],
                    }))
                  }
                  className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                >
                  + Ajouter une ressource
                </button>
              </div>
              {form.resources.map((r, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-center">
                  <input
                    type="text"
                    placeholder="Titre"
                    value={r.title}
                    onChange={(e) => {
                      const next = [...form.resources];
                      next[idx] = { ...r, title: e.target.value };
                      setForm((p) => ({ ...p, resources: next }));
                    }}
                    className="sm:col-span-2 px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                  <input
                    type="url"
                    placeholder="https://..."
                    value={r.url}
                    onChange={(e) => {
                      const next = [...form.resources];
                      next[idx] = { ...r, url: e.target.value };
                      setForm((p) => ({ ...p, resources: next }));
                    }}
                    className="sm:col-span-2 px-3 py-1.5 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setForm((p) => ({ ...p, resources: p.resources.filter((_, i) => i !== idx) }))
                    }
                    className="px-2 py-1.5 text-xs text-red-600 border border-red-200 rounded-lg cursor-pointer"
                  >
                    Retirer
                  </button>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700">Images & schémas opérationnels</label>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  {uploading ? 'Téléversement...' : 'Ajouter une image'}
                  <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
                </label>
              </div>
              {form.images.length > 0 && (
                <div className="flex flex-wrap gap-3">
                  {form.images.map((url, idx) => (
                    <div key={idx} className="relative w-24 h-20 rounded-lg overflow-hidden border border-slate-200">
                      <img src={resolveAssetUrl(url)} alt="" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setForm((p) => ({ ...p, images: p.images.filter((_, i) => i !== idx) }))}
                        className="absolute top-1 right-1 w-5 h-5 bg-slate-900/80 text-white rounded-full flex items-center justify-center text-xs cursor-pointer"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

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
                Enregistrer la formation
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{pageTitle}</h1>
          <p className="text-sm text-slate-600 mt-1">{pageSubtitle}</p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => openModal()}
            className="px-4 py-2.5 bg-[#0B192C] text-white text-sm font-medium rounded-lg hover:bg-slate-800 flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Ajouter une formation
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
      )}

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg p-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setCatFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              catFilter === 'all' ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Toutes ({trainings.length})
          </button>
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCatFilter(c)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                catFilter === c ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        <div className="relative min-w-[230px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher une formation..."
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg"
          />
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center space-y-2">
          <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-sm font-medium text-slate-900">Aucune formation trouvée</div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((t) => (
            <div
              key={t.id}
              className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4 hover:border-slate-300 transition-colors"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                  <span className="font-semibold text-blue-700">{t.category}</span>
                  <span className="font-mono tabular-nums">{t.steps.length} étapes</span>
                </div>
                <h2 className="text-base font-bold text-slate-900">{t.title}</h2>
                <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">{t.short_description}</p>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setSelected(t)}
                  className="px-3.5 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  Consulter la fiche
                </button>
                {canManage && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openModal(t)}
                      title="Modifier"
                      className="p-2 border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(t)}
                      title="Supprimer"
                      className="p-2 border border-red-200 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {renderTrainingModal()}
    </div>
  );
};
