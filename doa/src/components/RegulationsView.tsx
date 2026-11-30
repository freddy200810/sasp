import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Edit3,
  ExternalLink,
  History,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, formatDateTime, isSupervision, toEmbedPreviewInfo } from '../lib/api.ts';
import type {
  RegulationArticle,
  RegulationChapter,
  RegulationHistoryEntry,
  RegulationSection,
  SiteConfig,
  User,
} from '../types.ts';

function renderFormattedText(content: string) {
  const lines = content.split('\n');
  return (
    <div className="space-y-2 text-sm text-slate-700 leading-relaxed">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;
        if (trimmed.startsWith('### ')) {
          return (
            <h4 key={i} className="text-sm font-bold text-slate-900 pt-2">
              {trimmed.slice(4)}
            </h4>
          );
        }
        if (trimmed.startsWith('- ')) {
          return (
            <div key={i} className="flex items-start gap-2 pl-2">
              <span className="w-1.5 h-1.5 rounded-full bg-[#0B192C] mt-2 shrink-0" />
              <span>{trimmed.slice(2).replace(/\*\*/g, '')}</span>
            </div>
          );
        }
        return <p key={i}>{trimmed.replace(/\*\*/g, '')}</p>;
      })}
    </div>
  );
}

export const RegulationsView: React.FC<{
  user: User;
  siteConfig: SiteConfig;
  pageTitle?: string;
  pageSubtitle?: string;
}> = ({
  user,
  siteConfig,
  pageTitle = 'Règlement et Doctrine DOA',
  pageSubtitle = 'Règlement intérieur organisé par chapitres, catégories et articles.',
}) => {
  const canSupervise = isSupervision(user.permissionLevel);
  const categories = siteConfig.categories.regulationCategories || ['Général'];

  const [sections, setSections] = useState<RegulationSection[]>([]);
  const [history, setHistory] = useState<RegulationHistoryEntry[]>([]);
  const [activeSectionId, setActiveSectionId] = useState<number | null>(null);
  const [catFilter, setCatFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modals
  const [secModal, setSecModal] = useState<{ open: boolean; editing: RegulationSection | null }>({
    open: false,
    editing: null,
  });
  const [secForm, setSecForm] = useState({
    title: '',
    subtitle: '',
    description: '',
    sectionType: 'regulation' as 'regulation' | 'presentation',
    embedUrl: '',
  });

  const [chapModal, setChapModal] = useState<{
    open: boolean;
    sectionId: number | null;
    editing: RegulationChapter | null;
  }>({ open: false, sectionId: null, editing: null });
  const [chapForm, setChapForm] = useState({
    title: '',
    category: categories[0] || 'Général',
    subtitle: '',
    description: '',
  });

  const [artModal, setArtModal] = useState<{
    open: boolean;
    chapterId: number | null;
    editing: RegulationArticle | null;
  }>({ open: false, chapterId: null, editing: null });
  const [artForm, setArtForm] = useState({
    title: '',
    subtitle: '',
    category: categories[0] || 'Général',
    content: '',
    embedUrl: '',
  });

  const load = async () => {
    setLoading(true);
    try {
      const [regRes, histRes] = await Promise.all([
        apiFetch<{ sections: RegulationSection[] }>('/api/regulations'),
        apiFetch<RegulationHistoryEntry[]>('/api/regulations/history'),
      ]);
      setSections(regRes.sections);
      setHistory(histRes);
      if (regRes.sections.length > 0 && !regRes.sections.some((s) => s.id === activeSectionId)) {
        setActiveSectionId(regRes.sections[0]!.id);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement du règlement.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const activeSection = useMemo(
    () => sections.find((s) => s.id === activeSectionId) || sections[0] || null,
    [sections, activeSectionId]
  );

  const filteredChapters = useMemo(() => {
    if (!activeSection) return [];
    const q = search.trim().toLowerCase();
    return activeSection.chapters
      .filter((ch) => catFilter === 'all' || ch.category === catFilter)
      .map((ch) => {
        if (!q) return ch;
        const chMatches =
          ch.title.toLowerCase().includes(q) ||
          ch.description.toLowerCase().includes(q) ||
          ch.subtitle.toLowerCase().includes(q);
        const matchingArticles = ch.articles.filter(
          (a) =>
            a.title.toLowerCase().includes(q) ||
            a.content.toLowerCase().includes(q) ||
            a.subtitle.toLowerCase().includes(q)
        );
        if (chMatches) return ch;
        if (matchingArticles.length > 0) return { ...ch, articles: matchingArticles };
        return null;
      })
      .filter((c): c is RegulationChapter => c !== null);
  }, [activeSection, catFilter, search]);

  const moveItemOrder = async (type: 'sections' | 'chapters' | 'articles', ids: number[], idx: number, dir: -1 | 1) => {
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= ids.length) return;
    const next = [...ids];
    const tmp = next[idx]!;
    next[idx] = next[swapIdx]!;
    next[swapIdx] = tmp;
    await apiFetch(`/api/regulations/${type}/reorder`, {
      method: 'POST',
      body: JSON.stringify({ orderedIds: next }),
    });
    await load();
  };

  const saveSection = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (secModal.editing) {
        await apiFetch(`/api/regulations/sections/${secModal.editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(secForm),
        });
      } else {
        await apiFetch('/api/regulations/sections', {
          method: 'POST',
          body: JSON.stringify(secForm),
        });
      }
      setSecModal({ open: false, editing: null });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur section.');
    }
  };

  const deleteSection = async (sec: RegulationSection) => {
    await apiFetch(`/api/regulations/sections/${sec.id}`, { method: 'DELETE' });
    await load();
  };

  const saveChapter = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (chapModal.editing) {
        await apiFetch(`/api/regulations/chapters/${chapModal.editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(chapForm),
        });
      } else {
        await apiFetch('/api/regulations/chapters', {
          method: 'POST',
          body: JSON.stringify({ ...chapForm, sectionId: chapModal.sectionId }),
        });
      }
      setChapModal({ open: false, sectionId: null, editing: null });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chapitre.');
    }
  };

  const deleteChapter = async (ch: RegulationChapter) => {
    await apiFetch(`/api/regulations/chapters/${ch.id}`, { method: 'DELETE' });
    await load();
  };

  const saveArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (artModal.editing) {
        await apiFetch(`/api/regulations/articles/${artModal.editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(artForm),
        });
      } else {
        await apiFetch('/api/regulations/articles', {
          method: 'POST',
          body: JSON.stringify({ ...artForm, chapterId: artModal.chapterId }),
        });
      }
      setArtModal({ open: false, chapterId: null, editing: null });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur article.');
    }
  };

  const deleteArticle = async (art: RegulationArticle) => {
    await apiFetch(`/api/regulations/articles/${art.id}`, { method: 'DELETE' });
    await load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{pageTitle}</h1>
          <p className="text-sm text-slate-600 mt-1">{pageSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg border flex items-center gap-1.5 cursor-pointer ${
              showHistory
                ? 'bg-[#0B192C] text-white border-[#0B192C]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <History className="w-4 h-4" />
            Historique ({history.length})
          </button>
          {canSupervise && (
            <button
              type="button"
              onClick={() => {
                setSecForm({ title: '', subtitle: '', description: '', sectionType: 'regulation', embedUrl: '' });
                setSecModal({ open: true, editing: null });
              }}
              className="px-4 py-2 bg-[#0B192C] text-white text-xs font-semibold rounded-lg hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Nouvelle section
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
      )}

      {/* Section Tabs */}
      {sections.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 rounded-lg p-2">
          {sections.map((sec, sIdx) => (
            <div key={sec.id} className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setActiveSectionId(sec.id)}
                className={`px-3.5 py-2 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                  activeSection?.id === sec.id ? 'bg-[#0B192C] text-white' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                {sec.title}
              </button>
              {canSupervise && sections.length > 1 && (
                <div className="flex items-center">
                  <button
                    type="button"
                    disabled={sIdx === 0}
                    onClick={() => void moveItemOrder('sections', sections.map((x) => x.id), sIdx, -1)}
                    className="p-1 text-slate-400 hover:text-slate-800 disabled:opacity-30 cursor-pointer"
                    title="Monter"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={sIdx === sections.length - 1}
                    onClick={() => void moveItemOrder('sections', sections.map((x) => x.id), sIdx, 1)}
                    className="p-1 text-slate-400 hover:text-slate-800 disabled:opacity-30 cursor-pointer"
                    title="Descendre"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Search & Category Filter */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un chapitre ou un article du règlement DOA..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
        >
          <option value="all">Toutes les catégories</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
      </div>

      {/* History Drawer/Panel */}
      {showHistory && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
            <h2 className="text-sm font-bold text-slate-900">Historique des modifications du règlement</h2>
            <button type="button" onClick={() => setShowHistory(false)} className="text-xs text-slate-500 cursor-pointer">
              Fermer
            </button>
          </div>
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {history.map((h) => (
              <div key={h.id} className="text-xs p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex justify-between gap-3">
                <div>
                  <span className="font-semibold text-slate-900">{h.action_type}</span> ·{' '}
                  <span className="text-blue-700 font-medium">{h.target_label}</span>
                  <div className="text-slate-600 mt-0.5">{h.details}</div>
                </div>
                <div className="text-right text-[11px] text-slate-500 shrink-0">
                  <div>{h.author_name}</div>
                  <div>{formatDateTime(h.created_at)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Active Section Content */}
      {loading ? (
        <div className="h-48 bg-white border border-slate-200 rounded-lg animate-pulse" />
      ) : activeSection ? (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div>
                <div className="text-xs font-semibold text-blue-700">{activeSection.subtitle || 'Règlement DOA'}</div>
                <h2 className="text-xl font-bold text-slate-900 mt-0.5">{activeSection.title}</h2>
                {activeSection.description && (
                  <p className="text-sm text-slate-600 mt-2 leading-relaxed">{activeSection.description}</p>
                )}
              </div>
              {canSupervise && (
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setChapForm({
                        title: '',
                        category: categories[0] || 'Général',
                        subtitle: '',
                        description: '',
                      });
                      setChapModal({ open: true, sectionId: activeSection.id, editing: null });
                    }}
                    className="px-3 py-1.5 text-xs font-semibold bg-[#0B192C] text-white rounded-md hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ajouter un chapitre
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSecForm({
                        title: activeSection.title,
                        subtitle: activeSection.subtitle,
                        description: activeSection.description,
                        sectionType: activeSection.section_type,
                        embedUrl: activeSection.embed_url,
                      });
                      setSecModal({ open: true, editing: activeSection });
                    }}
                    className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-50 flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Modifier section
                  </button>
                  {sections.length > 1 && (
                    <button
                      type="button"
                      onClick={() => void deleteSection(activeSection)}
                      className="px-3 py-1.5 text-xs font-medium border border-red-200 text-red-700 rounded-md hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>

            {activeSection.embed_preview_url && (
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">Document intégré ({activeSection.embed_provider})</span>
                  <a
                    href={activeSection.embed_url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-700 hover:underline flex items-center gap-1"
                  >
                    Ouvrir <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <iframe
                  src={activeSection.embed_preview_url}
                  title={activeSection.title}
                  className="w-full h-[460px] bg-white"
                  loading="lazy"
                />
              </div>
            )}
          </div>

          {filteredChapters.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-500">
              Aucun chapitre ou article trouvé pour ces critères.
            </div>
          ) : (
            <div className="space-y-5">
              {filteredChapters.map((ch, cIdx) => (
                <div key={ch.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-200 pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                          {ch.category || 'Général'}
                        </span>
                        {ch.subtitle && <span className="text-xs text-slate-500">{ch.subtitle}</span>}
                      </div>
                      <h3 className="text-lg font-bold text-slate-900 mt-1 flex items-center gap-2">
                        <BookOpen className="w-4 h-4 text-[#0B192C]" />
                        {ch.title}
                      </h3>
                      {ch.description && <p className="text-xs text-slate-600 mt-1">{ch.description}</p>}
                    </div>

                    {canSupervise && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={cIdx === 0}
                          onClick={() =>
                            void moveItemOrder(
                              'chapters',
                              activeSection.chapters.map((x) => x.id),
                              activeSection.chapters.findIndex((x) => x.id === ch.id),
                              -1
                            )
                          }
                          className="p-1.5 border border-slate-200 rounded text-slate-600 hover:bg-slate-50 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={cIdx === filteredChapters.length - 1}
                          onClick={() =>
                            void moveItemOrder(
                              'chapters',
                              activeSection.chapters.map((x) => x.id),
                              activeSection.chapters.findIndex((x) => x.id === ch.id),
                              1
                            )
                          }
                          className="p-1.5 border border-slate-200 rounded text-slate-600 hover:bg-slate-50 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setArtForm({
                              title: '',
                              subtitle: '',
                              category: ch.category || categories[0] || 'Général',
                              content: '',
                              embedUrl: '',
                            });
                            setArtModal({ open: true, chapterId: ch.id, editing: null });
                          }}
                          className="px-2.5 py-1.5 text-xs font-semibold bg-[#0B192C] text-white rounded flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Article
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setChapForm({
                              title: ch.title,
                              category: ch.category || categories[0] || 'Général',
                              subtitle: ch.subtitle,
                              description: ch.description,
                            });
                            setChapModal({ open: true, sectionId: activeSection.id, editing: ch });
                          }}
                          className="p-1.5 border border-slate-200 rounded text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteChapter(ch)}
                          className="p-1.5 border border-red-200 rounded text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="space-y-3">
                    {ch.articles.map((art, aIdx) => (
                      <div key={art.id} className="p-4 rounded-lg border border-slate-200 bg-slate-50/70 space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h4 className="text-sm font-bold text-slate-900">{art.title}</h4>
                            {art.subtitle && <div className="text-xs text-slate-500">{art.subtitle}</div>}
                          </div>
                          {canSupervise && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={aIdx === 0}
                                onClick={() =>
                                  void moveItemOrder('articles', ch.articles.map((x) => x.id), aIdx, -1)
                                }
                                className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={aIdx === ch.articles.length - 1}
                                onClick={() =>
                                  void moveItemOrder('articles', ch.articles.map((x) => x.id), aIdx, 1)
                                }
                                className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setArtForm({
                                    title: art.title,
                                    subtitle: art.subtitle,
                                    category: art.category || ch.category,
                                    content: art.content,
                                    embedUrl: art.embed_url,
                                  });
                                  setArtModal({ open: true, chapterId: ch.id, editing: art });
                                }}
                                className="p-1 text-slate-600 hover:text-slate-900 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void deleteArticle(art)}
                                className="p-1 text-red-600 hover:text-red-800 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {art.content && renderFormattedText(art.content)}

                        {art.embed_preview_url && (
                          <iframe
                            src={art.embed_preview_url}
                            title={art.title}
                            className="w-full h-[380px] rounded-md border border-slate-200 bg-white"
                            loading="lazy"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* Section Modal */}
      {secModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                {secModal.editing ? 'Modifier la section' : 'Nouvelle section'}
              </h2>
              <button type="button" onClick={() => setSecModal({ open: false, editing: null })} className="p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={saveSection} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Titre</label>
                <input
                  type="text"
                  required
                  value={secForm.title}
                  onChange={(e) => setSecForm((p) => ({ ...p, title: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Sous-titre</label>
                <input
                  type="text"
                  value={secForm.subtitle}
                  onChange={(e) => setSecForm((p) => ({ ...p, subtitle: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={secForm.description}
                  onChange={(e) => setSecForm((p) => ({ ...p, description: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Lien intégré Canva ou Google Docs (optionnel)
                </label>
                <input
                  type="url"
                  value={secForm.embedUrl}
                  onChange={(e) => setSecForm((p) => ({ ...p, embedUrl: e.target.value }))}
                  placeholder="https://docs.google.com/... ou https://www.canva.com/design/..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                {secForm.embedUrl && !toEmbedPreviewInfo(secForm.embedUrl).previewUrl && (
                  <p className="text-[11px] text-amber-700 mt-1">Seuls les liens https Canva ou Google Docs/Drive sont pris en charge.</p>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSecModal({ open: false, editing: null })}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button type="submit" className="px-4 py-2 text-sm bg-[#0B192C] text-white font-semibold rounded-lg cursor-pointer">
                  Enregistrer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Chapter Modal */}
      {chapModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                {chapModal.editing ? 'Modifier le chapitre' : 'Nouveau chapitre'}
              </h2>
              <button type="button" onClick={() => setChapModal({ open: false, sectionId: null, editing: null })} className="p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={saveChapter} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Titre du chapitre</label>
                <input
                  type="text"
                  required
                  value={chapForm.title}
                  onChange={(e) => setChapForm((p) => ({ ...p, title: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Catégorie</label>
                  <select
                    value={chapForm.category}
                    onChange={(e) => setChapForm((p) => ({ ...p, category: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Sous-titre</label>
                  <input
                    type="text"
                    value={chapForm.subtitle}
                    onChange={(e) => setChapForm((p) => ({ ...p, subtitle: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={chapForm.description}
                  onChange={(e) => setChapForm((p) => ({ ...p, description: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setChapModal({ open: false, sectionId: null, editing: null })}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button type="submit" className="px-4 py-2 text-sm bg-[#0B192C] text-white font-semibold rounded-lg cursor-pointer">
                  Enregistrer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Article Modal */}
      {artModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                {artModal.editing ? 'Modifier l’article' : 'Nouvel article / sous-section'}
              </h2>
              <button type="button" onClick={() => setArtModal({ open: false, chapterId: null, editing: null })} className="p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={saveArticle} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Titre de l’article</label>
                  <input
                    type="text"
                    required
                    value={artForm.title}
                    onChange={(e) => setArtForm((p) => ({ ...p, title: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Sous-titre</label>
                  <input
                    type="text"
                    value={artForm.subtitle}
                    onChange={(e) => setArtForm((p) => ({ ...p, subtitle: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Contenu (vous pouvez utiliser ### pour les sous-titres et - pour les puces)
                </label>
                <textarea
                  rows={8}
                  value={artForm.content}
                  onChange={(e) => setArtForm((p) => ({ ...p, content: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Lien intégré Canva / Google Docs (optionnel)</label>
                <input
                  type="url"
                  value={artForm.embedUrl}
                  onChange={(e) => setArtForm((p) => ({ ...p, embedUrl: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setArtModal({ open: false, chapterId: null, editing: null })}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button type="submit" className="px-4 py-2 text-sm bg-[#0B192C] text-white font-semibold rounded-lg cursor-pointer">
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
