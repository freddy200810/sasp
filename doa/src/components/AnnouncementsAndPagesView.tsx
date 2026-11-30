import React, { useEffect, useState } from 'react';
import { Edit3, Megaphone, Pin, Plus, Trash2, X } from 'lucide-react';
import { apiFetch, formatDateTime, isSupervision } from '../lib/api.ts';
import type { Announcement, CustomPage, SiteConfig, User } from '../types.ts';

export const AnnouncementsView: React.FC<{
  user: User;
  siteConfig: SiteConfig;
  pageTitle?: string;
  pageSubtitle?: string;
}> = ({
  user,
  siteConfig,
  pageTitle = 'Annonces internes & Notes de service',
  pageSubtitle = 'Communications officielles de la supervision et de la direction DOA.',
}) => {
  const canSupervise = isSupervision(user.permissionLevel);
  const categories = siteConfig.categories.announcementCategories || ['Annonce importante'];

  const [items, setItems] = useState<Announcement[]>([]);
  const [catFilter, setCatFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [form, setForm] = useState({
    title: '',
    category: categories[0] || 'Annonce importante',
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
      setError(err instanceof Error ? err.message : 'Erreur chargement annonces.');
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
        category: categories[0] || 'Annonce importante',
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
      setError(err instanceof Error ? err.message : 'Erreur enregistrement.');
    }
  };

  const handleDelete = async (item: Announcement) => {
    await apiFetch(`/api/announcements/${item.id}`, { method: 'DELETE' });
    await load();
  };

  const filtered = catFilter === 'all' ? items : items.filter((i) => i.category === catFilter);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{pageTitle}</h1>
          <p className="text-sm text-slate-600 mt-1">{pageSubtitle}</p>
        </div>
        {canSupervise && (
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

      <div className="flex flex-wrap gap-1.5 bg-white border border-slate-200 rounded-lg p-2">
        <button
          type="button"
          onClick={() => setCatFilter('all')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
            catFilter === 'all' ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Toutes ({items.length})
        </button>
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCatFilter(cat)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              catFilter === cat ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="h-40 bg-white border border-slate-200 rounded-lg animate-pulse" />
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-500">
          Aucune annonce publiée dans cette catégorie.
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((a) => (
            <div key={a.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    {a.is_pinned && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                        <Pin className="w-3 h-3" /> Épinglée
                      </span>
                    )}
                    <span className="text-xs font-semibold text-blue-700">{a.category}</span>
                  </div>
                  <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    <Megaphone className="w-4 h-4 text-[#0B192C]" />
                    {a.title}
                  </h2>
                </div>

                {canSupervise && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openModal(a)}
                      className="p-1.5 border border-slate-200 rounded text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(a)}
                      className="p-1.5 border border-red-200 rounded text-red-700 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">{a.content}</p>
              <div className="text-[11px] text-slate-400">
                Publié par {a.author_name} · {formatDateTime(a.created_at)}
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                {editing ? 'Modifier l’annonce' : 'Nouvelle annonce DOA'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-3">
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
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Contenu</label>
                <textarea
                  rows={5}
                  required
                  value={form.content}
                  onChange={(e) => setForm((p) => ({ ...p, content: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isPinned}
                  onChange={(e) => setForm((p) => ({ ...p, isPinned: e.target.checked }))}
                />
                Épingler cette annonce en haut du tableau de bord
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm bg-[#0B192C] text-white font-semibold rounded-lg cursor-pointer"
                >
                  Publier
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export const CustomPageView: React.FC<{
  page: CustomPage;
  user: User;
  onUpdated: () => void;
}> = ({ page, user, onUpdated }) => {
  const canSupervise = isSupervision(user.permissionLevel);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    title: page.title,
    subtitle: page.subtitle,
    description: page.description,
    category: page.category,
    content: page.content,
    embedUrl: page.embed_url,
  });

  useEffect(() => {
    setForm({
      title: page.title,
      subtitle: page.subtitle,
      description: page.description,
      category: page.category,
      content: page.content,
      embedUrl: page.embed_url,
    });
  }, [page]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch(`/api/custom-pages/${page.id}`, {
      method: 'PUT',
      body: JSON.stringify(form),
    });
    setEditing(false);
    onUpdated();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-semibold text-blue-700">{page.category}</div>
          <h1 className="text-2xl font-bold text-slate-900">{page.title}</h1>
          {page.subtitle && <p className="text-sm text-slate-600 mt-1">{page.subtitle}</p>}
        </div>
        {canSupervise && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="px-4 py-2 bg-[#0B192C] text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
          >
            <Edit3 className="w-3.5 h-3.5" />
            Modifier cette rubrique
          </button>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        {page.description && <p className="text-sm text-slate-600 leading-relaxed">{page.description}</p>}
        {page.content && (
          <div className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">{page.content}</div>
        )}
        {page.embed_preview_url && (
          <iframe
            src={page.embed_preview_url}
            title={page.title}
            className="w-full h-[520px] rounded-lg border border-slate-200 bg-white"
            loading="lazy"
          />
        )}
        <div className="text-[11px] text-slate-400 pt-2 border-t border-slate-100">
          Dernière mise à jour par {page.updated_by} · {formatDateTime(page.updated_at)}
        </div>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">Modifier la rubrique</h2>
              <button type="button" onClick={() => setEditing(false)} className="p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                  <input
                    type="text"
                    value={form.category}
                    onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Sous-titre</label>
                <input
                  type="text"
                  value={form.subtitle}
                  onChange={(e) => setForm((p) => ({ ...p, subtitle: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Contenu</label>
                <textarea
                  rows={8}
                  value={form.content}
                  onChange={(e) => setForm((p) => ({ ...p, content: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Lien Canva / Google Docs (optionnel)</label>
                <input
                  type="url"
                  value={form.embedUrl}
                  onChange={(e) => setForm((p) => ({ ...p, embedUrl: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm bg-[#0B192C] text-white font-semibold rounded-lg cursor-pointer"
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
