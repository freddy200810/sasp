import React, { useEffect, useState } from 'react';
import { Edit3, Pin, Plus, Trash2, X } from 'lucide-react';
import { apiFetch, formatDateTime, isManager } from '../lib/api.ts';
import type { Announcement, User } from '../types.ts';
export { GeneralInfoView } from './GeneralInfoView.tsx';

const ANNOUNCEMENT_CATEGORIES = [
  'Annonce importante',
  'Changement de procédure',
  'Nouvelle formation',
  'Recrutement',
  'Rappel administratif',
  'Note de service',
  'Information opérationnelle',
];

export const AnnouncementsView: React.FC<{ user: User }> = ({ user }) => {
  const canManage = isManager(user.permissionLevel);
  const [items, setItems] = useState<Announcement[]>([]);
  const [catFilter, setCatFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [form, setForm] = useState({
    title: '',
    category: 'Annonce importante',
    content: '',
    isPinned: false,
  });

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<Announcement[]>('/api/announcements');
      setItems(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement des annonces.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const openModal = (item?: Announcement) => {
    if (item) {
      setEditing(item);
      setForm({
        title: item.title,
        category: item.category,
        content: item.content,
        isPinned: item.is_pinned,
      });
    } else {
      setEditing(null);
      setForm({
        title: '',
        category: 'Annonce importante',
        content: '',
        isPinned: false,
      });
    }
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await apiFetch(`/api/announcements/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
      } else {
        await apiFetch('/api/announcements', {
          method: 'POST',
          body: JSON.stringify(form),
        });
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement.');
    }
  };

  const handleTogglePin = async (item: Announcement) => {
    try {
      await apiFetch(`/api/announcements/${item.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isPinned: !item.is_pinned }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de modifier l’épinglage.');
    }
  };

  const handleDelete = async (item: Announcement) => {
    try {
      await apiFetch(`/api/announcements/${item.id}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de supprimer l’annonce.');
    }
  };

  const filtered = catFilter === 'all' ? items : items.filter((i) => i.category === catFilter);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Annonces et notes de service</h1>
          <p className="text-sm text-slate-600 mt-1">
            Communications officielles de la direction METRO et de l’état-major SASP.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => openModal()}
            className="px-4 py-2.5 bg-[#0B192C] text-white text-sm font-medium rounded-lg hover:bg-slate-800 flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Publier une annonce
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
      )}

      <div className="flex items-center gap-1.5 flex-wrap bg-white border border-slate-200 rounded-lg p-2">
        <button
          type="button"
          onClick={() => setCatFilter('all')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
            catFilter === 'all' ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Toutes
        </button>
        {ANNOUNCEMENT_CATEGORIES.map((c) => (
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

      {loading ? (
        <div className="h-40 bg-white border border-slate-200 rounded-lg animate-pulse" />
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center text-sm text-slate-500">
          Aucune annonce publiée dans cette catégorie.
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => (
            <article key={item.id} className="bg-white border border-slate-200 rounded-lg p-6 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-blue-700">{item.category}</span>
                    {item.is_pinned && (
                      <>
                        <span>·</span>
                        <span className="text-amber-700 font-semibold">Mise en évidence</span>
                      </>
                    )}
                    <span>·</span>
                    <span>{item.author_name}</span>
                    <span>·</span>
                    <span className="font-mono tabular-nums">{formatDateTime(item.created_at)}</span>
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">{item.title}</h2>
                </div>

                {canManage && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleTogglePin(item)}
                      title={item.is_pinned ? 'Retirer du tableau de bord' : 'Mettre en évidence'}
                      className={`p-2 border rounded-lg cursor-pointer ${
                        item.is_pinned
                          ? 'border-amber-300 bg-amber-50 text-amber-800'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Pin className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openModal(item)}
                      title="Modifier"
                      className="p-2 border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(item)}
                      title="Supprimer"
                      className="p-2 border border-red-200 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">{item.content}</p>
            </article>
          ))}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-xl w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                {editing ? 'Modifier l’annonce' : 'Publier une annonce'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Titre</label>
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
                  {ANNOUNCEMENT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Contenu</label>
                <textarea
                  rows={6}
                  required
                  value={form.content}
                  onChange={(e) => setForm((p) => ({ ...p, content: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isPinned}
                  onChange={(e) => setForm((p) => ({ ...p, isPinned: e.target.checked }))}
                />
                Mettre en évidence sur le tableau de bord
              </label>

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
