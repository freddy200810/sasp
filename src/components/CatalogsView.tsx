import React, { useEffect, useMemo, useState } from 'react';
import { Edit3, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { apiFetch, isManager, uploadImage } from '../lib/api.ts';
import type { Equipment, Uniform, User, Vehicle } from '../types.ts';
import { ImageWithFallback } from './TacticalIllustrations.tsx';

// -----------------------------------------------------------------------------
// 1. UNIFORMS CATALOGUE
// -----------------------------------------------------------------------------
export const UniformsView: React.FC<{ user: User }> = ({ user }) => {
  const canManage = isManager(user.permissionLevel);
  const [items, setItems] = useState<Uniform[]>([]);
  const [selected, setSelected] = useState<Uniform | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Uniform | null>(null);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    imageUrl: '',
    description: '',
    usageConditions: '',
    situations: '',
    additionalInfo: '',
  });

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<Uniform[]>('/api/uniforms');
      setItems(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement des tenues.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const openModal = (item?: Uniform) => {
    if (item) {
      setEditing(item);
      setForm({
        name: item.name,
        imageUrl: item.image_url,
        description: item.description,
        usageConditions: item.usage_conditions,
        situations: item.situations,
        additionalInfo: item.additional_info,
      });
    } else {
      setEditing(null);
      setForm({ name: '', imageUrl: '', description: '', usageConditions: '', situations: '', additionalInfo: '' });
    }
    setModalOpen(true);
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadImage(file);
      setForm((p) => ({ ...p, imageUrl: url }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du téléversement.');
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await apiFetch(`/api/uniforms/${editing.id}`, { method: 'PUT', body: JSON.stringify(form) });
      } else {
        await apiFetch('/api/uniforms', { method: 'POST', body: JSON.stringify(form) });
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    }
  };

  const handleDelete = async (item: Uniform) => {
    try {
      await apiFetch(`/api/uniforms/${item.id}`, { method: 'DELETE' });
      if (selected?.id === item.id) setSelected(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de supprimer cette tenue.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Tenues réglementaires METRO</h1>
          <p className="text-sm text-slate-600 mt-1">
            Fiches illustrées des tenues autorisées, conditions de port et contextes d’emploi.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => openModal()}
            className="px-4 py-2.5 bg-[#0B192C] text-white text-sm font-medium rounded-lg hover:bg-slate-800 flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Ajouter une tenue
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-72 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center text-sm text-slate-500">
          Aucune tenue enregistrée dans le catalogue.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {items.map((u) => (
            <div
              key={u.id}
              className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col justify-between"
            >
              <div>
                <ImageWithFallback src={u.image_url} alt={u.name} kind="uniform" className="w-full h-48 object-cover" />
                <div className="p-5 space-y-2.5">
                  <h2 className="text-base font-bold text-slate-900">{u.name}</h2>
                  <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">{u.description}</p>
                  {u.situations && (
                    <div className="text-xs text-slate-700 pt-1">
                      <span className="font-semibold text-slate-900">Situations : </span>
                      {u.situations}
                    </div>
                  )}
                </div>
              </div>

              <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setSelected(u)}
                  className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                >
                  Voir la fiche complète
                </button>
                {canManage && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openModal(u)}
                      title="Modifier"
                      className="p-1.5 border border-slate-200 rounded text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(u)}
                      title="Supprimer"
                      className="p-1.5 border border-red-200 rounded text-red-600 hover:bg-red-50 cursor-pointer"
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

      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <ImageWithFallback
              src={selected.image_url}
              alt={selected.name}
              kind="uniform"
              className="w-full h-64 object-cover"
            />
            <div className="p-6 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <h2 className="text-xl font-bold text-slate-900">{selected.name}</h2>
                <button type="button" onClick={() => setSelected(null)} className="p-1 text-slate-500 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="space-y-3 text-sm">
                <div>
                  <div className="text-xs font-semibold text-slate-500">Description</div>
                  <p className="text-slate-800 mt-0.5 whitespace-pre-wrap">{selected.description}</p>
                </div>
                {selected.usage_conditions && (
                  <div>
                    <div className="text-xs font-semibold text-slate-500">Conditions d’utilisation</div>
                    <p className="text-slate-800 mt-0.5 whitespace-pre-wrap">{selected.usage_conditions}</p>
                  </div>
                )}
                {selected.situations && (
                  <div>
                    <div className="text-xs font-semibold text-slate-500">Situations de port</div>
                    <p className="text-slate-800 mt-0.5 whitespace-pre-wrap">{selected.situations}</p>
                  </div>
                )}
                {selected.additional_info && (
                  <div>
                    <div className="text-xs font-semibold text-slate-500">Informations complémentaires</div>
                    <p className="text-slate-800 mt-0.5 whitespace-pre-wrap">{selected.additional_info}</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                {editing ? 'Modifier la tenue' : 'Ajouter une tenue'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nom de la tenue</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-700">Image illustrative</label>
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {uploading ? 'Téléversement...' : 'Téléverser une image'}
                    <input type="file" accept="image/*" onChange={handleUpload} className="hidden" />
                  </label>
                  {form.imageUrl && (
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, imageUrl: '' }))}
                      className="text-xs text-red-600 hover:underline cursor-pointer"
                    >
                      Retirer
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  required
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Conditions d’utilisation</label>
                <textarea
                  rows={2}
                  value={form.usageConditions}
                  onChange={(e) => setForm((p) => ({ ...p, usageConditions: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Situations dans lesquelles elle doit être portée
                </label>
                <textarea
                  rows={2}
                  value={form.situations}
                  onChange={(e) => setForm((p) => ({ ...p, situations: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Informations complémentaires</label>
                <input
                  type="text"
                  value={form.additionalInfo}
                  onChange={(e) => setForm((p) => ({ ...p, additionalInfo: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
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

// -----------------------------------------------------------------------------
// 2. VEHICLES CATALOGUE
// -----------------------------------------------------------------------------
export const VehiclesView: React.FC<{ user: User }> = ({ user }) => {
  const canManage = isManager(user.permissionLevel);
  const [items, setItems] = useState<Vehicle[]>([]);
  const [selected, setSelected] = useState<Vehicle | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Vehicle | null>(null);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    authorizedRank: '',
    images: [] as string[],
    description: '',
    restrictions: '',
    additionalInfo: '',
  });

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<Vehicle[]>('/api/vehicles');
      setItems(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement des véhicules.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const openModal = (item?: Vehicle) => {
    if (item) {
      setEditing(item);
      setForm({
        name: item.name,
        authorizedRank: item.authorized_rank,
        images: item.images,
        description: item.description,
        restrictions: item.restrictions,
        additionalInfo: item.additional_info,
      });
    } else {
      setEditing(null);
      setForm({
        name: '',
        authorizedRank: 'Agent METRO titulaire',
        images: [],
        description: '',
        restrictions: '',
        additionalInfo: '',
      });
    }
    setModalOpen(true);
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
    try {
      if (editing) {
        await apiFetch(`/api/vehicles/${editing.id}`, { method: 'PUT', body: JSON.stringify(form) });
      } else {
        await apiFetch('/api/vehicles', { method: 'POST', body: JSON.stringify(form) });
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    }
  };

  const handleDelete = async (item: Vehicle) => {
    try {
      await apiFetch(`/api/vehicles/${item.id}`, { method: 'DELETE' });
      if (selected?.id === item.id) setSelected(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de supprimer ce véhicule.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Véhicules autorisés METRO</h1>
          <p className="text-sm text-slate-600 mt-1">
            Flotte tactique, grades requis pour la conduite et restrictions d’engagement.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => openModal()}
            className="px-4 py-2.5 bg-[#0B192C] text-white text-sm font-medium rounded-lg hover:bg-slate-800 flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Ajouter un véhicule
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-72 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center text-sm text-slate-500">
          Aucun véhicule enregistré dans le parc.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {items.map((v) => (
            <div
              key={v.id}
              className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col justify-between"
            >
              <div>
                <ImageWithFallback
                  src={v.images[0]}
                  alt={v.name}
                  kind="vehicle"
                  className="w-full h-48 object-cover"
                />
                <div className="p-5 space-y-2">
                  <div className="text-xs font-semibold text-blue-700">
                    Habilitation : {v.authorized_rank}
                  </div>
                  <h2 className="text-base font-bold text-slate-900">{v.name}</h2>
                  <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">{v.description}</p>
                </div>
              </div>

              <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setSelected(v)}
                  className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                >
                  Consulter la fiche
                </button>
                {canManage && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openModal(v)}
                      title="Modifier"
                      className="p-1.5 border border-slate-200 rounded text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(v)}
                      title="Supprimer"
                      className="p-1.5 border border-red-200 rounded text-red-600 hover:bg-red-50 cursor-pointer"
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

      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            {selected.images.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 bg-slate-100">
                {selected.images.map((url, idx) => (
                  <img
                    key={idx}
                    src={url}
                    alt={`${selected.name} ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className={`w-full h-56 object-cover ${selected.images.length === 1 ? 'sm:col-span-2' : ''}`}
                  />
                ))}
              </div>
            ) : (
              <ImageWithFallback src="" alt={selected.name} kind="vehicle" className="w-full h-56" />
            )}

            <div className="p-6 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-semibold text-blue-700">Grade autorisé : {selected.authorized_rank}</div>
                  <h2 className="text-xl font-bold text-slate-900 mt-0.5">{selected.name}</h2>
                </div>
                <button type="button" onClick={() => setSelected(null)} className="p-1 text-slate-500 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="space-y-3 text-sm">
                <div>
                  <div className="text-xs font-semibold text-slate-500">Description</div>
                  <p className="text-slate-800 mt-0.5 whitespace-pre-wrap">{selected.description}</p>
                </div>
                {selected.restrictions && (
                  <div>
                    <div className="text-xs font-semibold text-slate-500">Restrictions d’utilisation</div>
                    <p className="text-slate-800 mt-0.5 whitespace-pre-wrap">{selected.restrictions}</p>
                  </div>
                )}
                {selected.additional_info && (
                  <div>
                    <div className="text-xs font-semibold text-slate-500">Informations complémentaires</div>
                    <p className="text-slate-800 mt-0.5 whitespace-pre-wrap">{selected.additional_info}</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                {editing ? 'Modifier le véhicule' : 'Ajouter un véhicule'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nom du véhicule</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Grade ou qualification autorisée</label>
                <input
                  type="text"
                  required
                  value={form.authorizedRank}
                  onChange={(e) => setForm((p) => ({ ...p, authorizedRank: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700">Images du véhicule</label>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {uploading ? 'Téléversement...' : 'Ajouter une image'}
                    <input type="file" accept="image/*" onChange={handleUpload} className="hidden" />
                  </label>
                </div>
                {form.images.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {form.images.map((url, idx) => (
                      <div key={idx} className="relative w-24 h-16 rounded border border-slate-200 overflow-hidden">
                        <img src={url} alt="" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setForm((p) => ({ ...p, images: p.images.filter((_, i) => i !== idx) }))}
                          className="absolute top-1 right-1 w-5 h-5 bg-slate-900/80 text-white rounded-full text-xs cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  required
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Restrictions éventuelles</label>
                <textarea
                  rows={2}
                  value={form.restrictions}
                  onChange={(e) => setForm((p) => ({ ...p, restrictions: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Informations complémentaires</label>
                <input
                  type="text"
                  value={form.additionalInfo}
                  onChange={(e) => setForm((p) => ({ ...p, additionalInfo: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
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

// -----------------------------------------------------------------------------
// 3. EQUIPMENT CATALOGUE
// -----------------------------------------------------------------------------
export const EquipmentView: React.FC<{ user: User }> = ({ user }) => {
  const canManage = isManager(user.permissionLevel);
  const [items, setItems] = useState<Equipment[]>([]);
  const [catFilter, setCatFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Equipment | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Equipment | null>(null);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    category: 'Armement',
    imageUrl: '',
    description: '',
    purpose: '',
    usageConditions: '',
    restrictions: '',
  });

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<Equipment[]>('/api/equipment');
      setItems(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement des équipements.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const categories = useMemo(
    () => Array.from(new Set(['Armement', 'Protection', 'Effraction', 'Secourisme', 'Optique & Radio', ...items.map((i) => i.category)])),
    [items]
  );

  const openModal = (item?: Equipment) => {
    if (item) {
      setEditing(item);
      setForm({
        name: item.name,
        category: item.category,
        imageUrl: item.image_url,
        description: item.description,
        purpose: item.purpose,
        usageConditions: item.usage_conditions,
        restrictions: item.restrictions,
      });
    } else {
      setEditing(null);
      setForm({
        name: '',
        category: 'Armement',
        imageUrl: '',
        description: '',
        purpose: '',
        usageConditions: '',
        restrictions: '',
      });
    }
    setModalOpen(true);
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadImage(file);
      setForm((p) => ({ ...p, imageUrl: url }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du téléversement.');
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await apiFetch(`/api/equipment/${editing.id}`, { method: 'PUT', body: JSON.stringify(form) });
      } else {
        await apiFetch('/api/equipment', { method: 'POST', body: JSON.stringify(form) });
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    }
  };

  const handleDelete = async (item: Equipment) => {
    try {
      await apiFetch(`/api/equipment/${item.id}`, { method: 'DELETE' });
      if (selected?.id === item.id) setSelected(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de supprimer cet équipement.');
    }
  };

  const filtered = useMemo(() => {
    return items.filter((i) => {
      if (catFilter !== 'all' && i.category !== catFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return i.name.toLowerCase().includes(q) || i.description.toLowerCase().includes(q);
      }
      return true;
    });
  }, [items, catFilter, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Équipements tactiques METRO</h1>
          <p className="text-sm text-slate-600 mt-1">
            Dotation individuelle et collective, utilité opérationnelle et conditions d’utilisation.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => openModal()}
            className="px-4 py-2.5 bg-[#0B192C] text-white text-sm font-medium rounded-lg hover:bg-slate-800 flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Ajouter un équipement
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
            Tous ({items.length})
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
            placeholder="Rechercher un équipement..."
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg"
          />
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-72 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center text-sm text-slate-500">
          Aucun équipement ne correspond à votre sélection.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((eq) => (
            <div
              key={eq.id}
              className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col justify-between"
            >
              <div>
                <ImageWithFallback
                  src={eq.image_url}
                  alt={eq.name}
                  kind="equipment"
                  className="w-full h-44 object-cover"
                />
                <div className="p-5 space-y-2">
                  <div className="text-xs font-semibold text-blue-700">{eq.category}</div>
                  <h2 className="text-base font-bold text-slate-900">{eq.name}</h2>
                  <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">{eq.description}</p>
                </div>
              </div>

              <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setSelected(eq)}
                  className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                >
                  Détails & restrictions
                </button>
                {canManage && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openModal(eq)}
                      title="Modifier"
                      className="p-1.5 border border-slate-200 rounded text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(eq)}
                      title="Supprimer"
                      className="p-1.5 border border-red-200 rounded text-red-600 hover:bg-red-50 cursor-pointer"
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

      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <ImageWithFallback
              src={selected.image_url}
              alt={selected.name}
              kind="equipment"
              className="w-full h-60 object-cover"
            />
            <div className="p-6 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-semibold text-blue-700">{selected.category}</div>
                  <h2 className="text-xl font-bold text-slate-900 mt-0.5">{selected.name}</h2>
                </div>
                <button type="button" onClick={() => setSelected(null)} className="p-1 text-slate-500 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="space-y-3 text-sm">
                <div>
                  <div className="text-xs font-semibold text-slate-500">Description complète</div>
                  <p className="text-slate-800 mt-0.5 whitespace-pre-wrap">{selected.description}</p>
                </div>
                {selected.purpose && (
                  <div>
                    <div className="text-xs font-semibold text-slate-500">Utilité</div>
                    <p className="text-slate-800 mt-0.5 whitespace-pre-wrap">{selected.purpose}</p>
                  </div>
                )}
                {selected.usage_conditions && (
                  <div>
                    <div className="text-xs font-semibold text-slate-500">Conditions d’utilisation</div>
                    <p className="text-slate-800 mt-0.5 whitespace-pre-wrap">{selected.usage_conditions}</p>
                  </div>
                )}
                {selected.restrictions && (
                  <div>
                    <div className="text-xs font-semibold text-slate-500">Restrictions éventuelles</div>
                    <p className="text-slate-800 mt-0.5 whitespace-pre-wrap">{selected.restrictions}</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                {editing ? 'Modifier l’équipement' : 'Ajouter un équipement'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nom de l’équipement</label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Catégorie</label>
                  <input
                    type="text"
                    required
                    value={form.category}
                    onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-700">Image illustrative</label>
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {uploading ? 'Téléversement...' : 'Ajouter / remplacer l’image'}
                    <input type="file" accept="image/*" onChange={handleUpload} className="hidden" />
                  </label>
                  {form.imageUrl && (
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, imageUrl: '' }))}
                      className="text-xs text-red-600 hover:underline cursor-pointer"
                    >
                      Retirer
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description complète</label>
                <textarea
                  rows={3}
                  required
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Utilité</label>
                <textarea
                  rows={2}
                  value={form.purpose}
                  onChange={(e) => setForm((p) => ({ ...p, purpose: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Conditions d’utilisation</label>
                <textarea
                  rows={2}
                  value={form.usageConditions}
                  onChange={(e) => setForm((p) => ({ ...p, usageConditions: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Restrictions éventuelles</label>
                <textarea
                  rows={2}
                  value={form.restrictions}
                  onChange={(e) => setForm((p) => ({ ...p, restrictions: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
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
