import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  Edit3,
  ExternalLink,
  FileText,
  History,
  Link2,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  apiFetch,
  formatDateTime,
  INFO_CATEGORIES,
  isManager,
  PERMISSION_LABELS,
  toEmbedPreviewInfo,
} from '../lib/api.ts';
import type {
  GeneralInfoOverview,
  InfoArticle,
  InfoChapter,
  InfoHistoryItem,
  InfoSection,
  PermissionLevel,
  User,
} from '../types.ts';

function renderInlineFormatting(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|https:\/\/[^\s)]+)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      parts.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={`b-${keyCounter++}`} className="font-semibold text-slate-900">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('https://')) {
      parts.push(
        <a
          key={`a-${keyCounter++}`}
          href={token}
          target="_blank"
          rel="noopener noreferrer"
          className="text-blue-700 underline underline-offset-2 hover:text-blue-900 break-all"
        >
          {token}
        </a>
      );
    }
    lastIdx = match.index + token.length;
  }

  if (lastIdx < text.length) {
    parts.push(text.slice(lastIdx));
  }
  return parts;
}

const RichTextContent: React.FC<{ content: string }> = ({ content }) => {
  if (!content.trim()) return null;

  const lines = content.split('\n');
  const blocks: React.ReactNode[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let listItems: string[] = [];
  let keyIdx = 0;

  const flushList = () => {
    if (!listType || listItems.length === 0) return;
    if (listType === 'ul') {
      blocks.push(
        <ul key={`ul-${keyIdx++}`} className="space-y-1.5 pl-5 list-disc text-sm text-slate-700 leading-relaxed">
          {listItems.map((item, idx) => (
            <li key={idx}>{renderInlineFormatting(item)}</li>
          ))}
        </ul>
      );
    } else {
      blocks.push(
        <ol key={`ol-${keyIdx++}`} className="space-y-1.5 pl-5 list-decimal text-sm text-slate-700 leading-relaxed">
          {listItems.map((item, idx) => (
            <li key={idx}>{renderInlineFormatting(item)}</li>
          ))}
        </ol>
      );
    }
    listType = null;
    listItems = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }

    if (line.startsWith('### ') || line.startsWith('## ')) {
      flushList();
      const headingText = line.replace(/^#{2,3}\s+/, '');
      blocks.push(
        <h4 key={`h-${keyIdx++}`} className="text-sm font-semibold text-slate-900 pt-2">
          {headingText}
        </h4>
      );
      continue;
    }

    if (line.startsWith('- ') || line.startsWith('* ')) {
      if (listType !== 'ul') flushList();
      listType = 'ul';
      listItems.push(line.slice(2).trim());
      continue;
    }

    const orderedMatch = line.match(/^\d+\.\s+(.*)$/);
    if (orderedMatch) {
      if (listType !== 'ol') flushList();
      listType = 'ol';
      listItems.push(orderedMatch[1].trim());
      continue;
    }

    flushList();
    blocks.push(
      <p key={`p-${keyIdx++}`} className="text-sm text-slate-700 leading-relaxed">
        {renderInlineFormatting(line)}
      </p>
    );
  }
  flushList();

  return <div className="space-y-2.5">{blocks}</div>;
};

interface EmbeddedViewerProps {
  title: string;
  rawUrl: string;
  previewUrl: string | null;
  provider: 'canva' | 'google_docs' | null;
  canManage: boolean;
  onEditLink?: () => void;
  onRemoveLink?: () => void;
}

const EmbeddedDocumentViewer: React.FC<EmbeddedViewerProps> = ({
  title,
  rawUrl,
  previewUrl,
  provider,
  canManage,
  onEditLink,
  onRemoveLink,
}) => {
  if (!rawUrl) return null;

  const providerLabel = provider === 'canva' ? 'Présentation Canva intégrée' : 'Document Google Docs intégré';

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-blue-700">{providerLabel}</div>
          <div className="text-sm font-semibold text-slate-900 truncate">{title}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <a
            href={rawUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0B192C] text-white rounded-md hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Ouvrir le document
          </a>
          {canManage && onEditLink && (
            <button
              type="button"
              onClick={onEditLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5" />
              Modifier le lien
            </button>
          )}
          {canManage && onRemoveLink && (
            <button
              type="button"
              onClick={onRemoveLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white text-slate-600 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Retirer
            </button>
          )}
        </div>
      </div>

      {previewUrl ? (
        <div className="w-full h-[400px] sm:h-[520px] lg:h-[640px] bg-slate-100">
          <iframe
            src={previewUrl}
            title={title}
            className="w-full h-full border-0"
            sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation"
            loading="lazy"
            allowFullScreen
          />
        </div>
      ) : (
        <div className="p-5 text-xs text-slate-600">
          Ce lien externe ne peut pas être prévisualisé directement. Utilisez le bouton « Ouvrir le document » ci-dessus.
        </div>
      )}
    </div>
  );
};

export const GeneralInfoView: React.FC<{ user: User }> = ({ user }) => {
  const canManage = isManager(user.permissionLevel);
  const isStaff = user.permissionLevel === 'staff';

  const [overview, setOverview] = useState<GeneralInfoOverview | null>(null);
  const [activeSectionId, setActiveSectionId] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Section Modal
  const [sectionModalOpen, setSectionModalOpen] = useState(false);
  const [editingSection, setEditingSection] = useState<InfoSection | null>(null);
  const [sectionForm, setSectionForm] = useState({
    title: '',
    subtitle: '',
    description: '',
    embedUrl: '',
  });

  // Quick Embed Link Modal
  const [embedModalSection, setEmbedModalSection] = useState<InfoSection | null>(null);
  const [embedLinkInput, setEmbedLinkInput] = useState('');

  // Chapter Modal
  const [chapterModalOpen, setChapterModalOpen] = useState(false);
  const [editingChapter, setEditingChapter] = useState<InfoChapter | null>(null);
  const [chapterTargetSectionId, setChapterTargetSectionId] = useState<number | null>(null);
  const [chapterForm, setChapterForm] = useState({
    title: '',
    category: INFO_CATEGORIES[0]!,
    subtitle: '',
    description: '',
  });

  // Article Modal
  const [articleModalOpen, setArticleModalOpen] = useState(false);
  const [editingArticle, setEditingArticle] = useState<InfoArticle | null>(null);
  const [articleTargetChapterId, setArticleTargetChapterId] = useState<number | null>(null);
  const [articlePreviewMode, setArticlePreviewMode] = useState(false);
  const articleTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [articleForm, setArticleForm] = useState({
    title: '',
    subtitle: '',
    category: '',
    content: '',
    embedUrl: '',
  });

  // Delete Confirmation Modal (Staff only)
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'section' | 'chapter' | 'article';
    id: number;
    label: string;
  } | null>(null);

  // History Drawer (Staff only)
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<InfoHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const load = async (preserveSectionId?: number | null) => {
    setLoading(true);
    try {
      const data = await apiFetch<GeneralInfoOverview>('/api/general-info');
      setOverview(data);
      const preferredId = preserveSectionId ?? activeSectionId;
      if (preferredId && data.sections.some((s) => s.id === preferredId)) {
        setActiveSectionId(preferredId);
      } else {
        setActiveSectionId(data.sections[0]?.id ?? null);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement des informations générales.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const loadHistory = async () => {
    if (!isStaff) return;
    setHistoryLoading(true);
    try {
      const rows = await apiFetch<InfoHistoryItem[]>('/api/general-info/history');
      setHistoryItems(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger l’historique.');
    } finally {
      setHistoryLoading(false);
    }
  };

  const openHistory = () => {
    setHistoryOpen(true);
    void loadHistory();
  };

  const sections = overview?.sections || [];
  const activeSection = useMemo(
    () => sections.find((s) => s.id === activeSectionId) || sections[0] || null,
    [sections, activeSectionId]
  );

  // Reset chapter search/filter when switching sections
  useEffect(() => {
    setSearch('');
    setCategoryFilter('all');
  }, [activeSection?.id]);

  const availableCategories = useMemo(() => {
    if (!activeSection) return [];
    const set = new Set<string>();
    for (const ch of activeSection.chapters) {
      if (ch.category) set.add(ch.category);
      for (const art of ch.articles) {
        if (art.category) set.add(art.category);
      }
    }
    return Array.from(set);
  }, [activeSection]);

  const filteredChapters = useMemo(() => {
    if (!activeSection) return [];
    const q = search.trim().toLowerCase();
    return activeSection.chapters
      .map((ch) => {
        const chMatchesCategory = categoryFilter === 'all' || ch.category === categoryFilter;
        const chMatchesSearch =
          !q ||
          ch.title.toLowerCase().includes(q) ||
          ch.subtitle.toLowerCase().includes(q) ||
          ch.description.toLowerCase().includes(q) ||
          ch.category.toLowerCase().includes(q);

        const matchingArticles = ch.articles.filter((art) => {
          const catOk =
            categoryFilter === 'all' ||
            art.category === categoryFilter ||
            (chMatchesCategory && !art.category);
          const searchOk =
            !q ||
            chMatchesSearch ||
            art.title.toLowerCase().includes(q) ||
            art.subtitle.toLowerCase().includes(q) ||
            art.content.toLowerCase().includes(q) ||
            art.category.toLowerCase().includes(q);
          return catOk && searchOk;
        });

        if (categoryFilter !== 'all' && !chMatchesCategory && matchingArticles.length === 0) {
          return null;
        }
        if (q && !chMatchesSearch && matchingArticles.length === 0) {
          return null;
        }

        return {
          ...ch,
          articles: q || categoryFilter !== 'all' ? matchingArticles : ch.articles,
        };
      })
      .filter((c): c is InfoChapter => c !== null);
  }, [activeSection, search, categoryFilter]);

  // ---------------------------------------------------------------------------
  // SECTION HANDLERS
  // ---------------------------------------------------------------------------
  const openSectionModal = (sec?: InfoSection) => {
    if (sec) {
      setEditingSection(sec);
      setSectionForm({
        title: sec.title,
        subtitle: sec.subtitle,
        description: sec.description,
        embedUrl: sec.embed_url,
      });
    } else {
      setEditingSection(null);
      setSectionForm({
        title: '',
        subtitle: '',
        description: '',
        embedUrl: '',
      });
    }
    setSectionModalOpen(true);
  };

  const handleSaveSection = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (editingSection) {
        await apiFetch(`/api/general-info/sections/${editingSection.id}`, {
          method: 'PUT',
          body: JSON.stringify(sectionForm),
        });
        setSectionModalOpen(false);
        await load(editingSection.id);
      } else {
        const res = await apiFetch<{ id: number }>('/api/general-info/sections', {
          method: 'POST',
          body: JSON.stringify({ ...sectionForm, sectionType: 'custom' }),
        });
        setSectionModalOpen(false);
        await load(res.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement de la section.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEmbedLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!embedModalSection) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/general-info/sections/${embedModalSection.id}`, {
        method: 'PUT',
        body: JSON.stringify({ embedUrl: embedLinkInput }),
      });
      const id = embedModalSection.id;
      setEmbedModalSection(null);
      await load(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lien Canva ou Google Docs invalide.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveSectionEmbed = async (sec: InfoSection) => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/general-info/sections/${sec.id}`, {
        method: 'PUT',
        body: JSON.stringify({ embedUrl: '' }),
      });
      await load(sec.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de retirer le lien.');
    } finally {
      setBusy(false);
    }
  };

  const handleMoveSection = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= sections.length) return;
    const reordered = [...sections];
    const [moved] = reordered.splice(index, 1);
    if (!moved) return;
    reordered.splice(target, 0, moved);
    setBusy(true);
    try {
      await apiFetch('/api/general-info/sections/reorder', {
        method: 'POST',
        body: JSON.stringify({ orderedIds: reordered.map((s) => s.id) }),
      });
      await load(activeSectionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de réorganiser les sections.');
    } finally {
      setBusy(false);
    }
  };

  // ---------------------------------------------------------------------------
  // CHAPTER HANDLERS
  // ---------------------------------------------------------------------------
  const openChapterModal = (sectionId: number, ch?: InfoChapter) => {
    setChapterTargetSectionId(sectionId);
    if (ch) {
      setEditingChapter(ch);
      setChapterForm({
        title: ch.title,
        category: ch.category || INFO_CATEGORIES[0]!,
        subtitle: ch.subtitle,
        description: ch.description,
      });
    } else {
      setEditingChapter(null);
      setChapterForm({
        title: '',
        category: INFO_CATEGORIES[0]!,
        subtitle: '',
        description: '',
      });
    }
    setChapterModalOpen(true);
  };

  const handleSaveChapter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chapterTargetSectionId) return;
    setBusy(true);
    setError(null);
    try {
      if (editingChapter) {
        await apiFetch(`/api/general-info/chapters/${editingChapter.id}`, {
          method: 'PUT',
          body: JSON.stringify(chapterForm),
        });
      } else {
        await apiFetch('/api/general-info/chapters', {
          method: 'POST',
          body: JSON.stringify({ sectionId: chapterTargetSectionId, ...chapterForm }),
        });
      }
      setChapterModalOpen(false);
      await load(chapterTargetSectionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement du chapitre.');
    } finally {
      setBusy(false);
    }
  };

  const handleMoveChapter = async (section: InfoSection, index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= section.chapters.length) return;
    const reordered = [...section.chapters];
    const [moved] = reordered.splice(index, 1);
    if (!moved) return;
    reordered.splice(target, 0, moved);
    setBusy(true);
    try {
      await apiFetch('/api/general-info/chapters/reorder', {
        method: 'POST',
        body: JSON.stringify({ sectionId: section.id, orderedIds: reordered.map((c) => c.id) }),
      });
      await load(section.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de réorganiser les chapitres.');
    } finally {
      setBusy(false);
    }
  };

  // ---------------------------------------------------------------------------
  // ARTICLE HANDLERS
  // ---------------------------------------------------------------------------
  const openArticleModal = (chapterId: number, art?: InfoArticle) => {
    setArticleTargetChapterId(chapterId);
    setArticlePreviewMode(false);
    if (art) {
      setEditingArticle(art);
      setArticleForm({
        title: art.title,
        subtitle: art.subtitle,
        category: art.category,
        content: art.content,
        embedUrl: art.embed_url,
      });
    } else {
      setEditingArticle(null);
      setArticleForm({
        title: '',
        subtitle: '',
        category: '',
        content: '',
        embedUrl: '',
      });
    }
    setArticleModalOpen(true);
  };

  const insertFormattingSnippet = (snippet: string) => {
    const ta = articleTextareaRef.current;
    if (!ta) {
      setArticleForm((p) => ({ ...p, content: p.content ? `${p.content}\n${snippet}` : snippet }));
      return;
    }
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const current = articleForm.content;
    const before = current.slice(0, start);
    const after = current.slice(end);
    const prefix = before && !before.endsWith('\n') ? '\n' : '';
    const next = `${before}${prefix}${snippet}${after}`;
    setArticleForm((p) => ({ ...p, content: next }));
    window.requestAnimationFrame(() => {
      ta.focus();
      const pos = before.length + prefix.length + snippet.length;
      ta.setSelectionRange(pos, pos);
    });
  };

  const handleSaveArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!articleTargetChapterId) return;
    setBusy(true);
    setError(null);
    try {
      if (editingArticle) {
        await apiFetch(`/api/general-info/articles/${editingArticle.id}`, {
          method: 'PUT',
          body: JSON.stringify(articleForm),
        });
      } else {
        await apiFetch('/api/general-info/articles', {
          method: 'POST',
          body: JSON.stringify({ chapterId: articleTargetChapterId, ...articleForm }),
        });
      }
      setArticleModalOpen(false);
      await load(activeSectionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement de l’article.');
    } finally {
      setBusy(false);
    }
  };

  const handleMoveArticle = async (chapter: InfoChapter, index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= chapter.articles.length) return;
    const reordered = [...chapter.articles];
    const [moved] = reordered.splice(index, 1);
    if (!moved) return;
    reordered.splice(target, 0, moved);
    setBusy(true);
    try {
      await apiFetch('/api/general-info/articles/reorder', {
        method: 'POST',
        body: JSON.stringify({ chapterId: chapter.id, orderedIds: reordered.map((a) => a.id) }),
      });
      await load(activeSectionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de réorganiser les articles.');
    } finally {
      setBusy(false);
    }
  };

  // ---------------------------------------------------------------------------
  // DELETE HANDLER (STAFF ONLY)
  // ---------------------------------------------------------------------------
  const handleConfirmDelete = async () => {
    if (!deleteTarget || !isStaff) return;
    setBusy(true);
    setError(null);
    try {
      const endpoint =
        deleteTarget.kind === 'section'
          ? `/api/general-info/sections/${deleteTarget.id}`
          : deleteTarget.kind === 'chapter'
            ? `/api/general-info/chapters/${deleteTarget.id}`
            : `/api/general-info/articles/${deleteTarget.id}`;
      await apiFetch(endpoint, { method: 'DELETE' });
      const nextSection = deleteTarget.kind === 'section' ? null : activeSectionId;
      setDeleteTarget(null);
      await load(nextSection);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suppression impossible.');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !overview) {
    return (
      <div className="space-y-4 max-w-6xl">
        <div className="h-20 bg-white border border-slate-200 rounded-lg animate-pulse" />
        <div className="h-12 bg-white border border-slate-200 rounded-lg animate-pulse" />
        <div className="h-64 bg-white border border-slate-200 rounded-lg animate-pulse" />
      </div>
    );
  }

  const sectionEmbedInfo = toEmbedPreviewInfo(sectionForm.embedUrl);
  const quickEmbedInfo = toEmbedPreviewInfo(embedLinkInput);
  const articleEmbedInfo = toEmbedPreviewInfo(articleForm.embedUrl);

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Informations générales de l’unité</h1>
          <p className="text-sm text-slate-600 mt-1">
            Règlement intérieur structuré, présentation officielle METRO et documents de référence.
          </p>
        </div>

        {(canManage || isStaff) && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isStaff && (
              <button
                type="button"
                onClick={openHistory}
                className="px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <History className="w-4 h-4" />
                Historique
              </button>
            )}
            {canManage && (
              <button
                type="button"
                onClick={() => openSectionModal()}
                className="px-4 py-2 bg-[#0B192C] text-white text-sm font-medium rounded-lg hover:bg-slate-800 flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Nouvelle section
              </button>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-red-700 hover:text-red-900 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Section Navigation Bar */}
      {sections.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg p-2 flex items-center gap-1.5 overflow-x-auto">
          {sections.map((sec, idx) => {
            const isActive = activeSection?.id === sec.id;
            return (
              <div key={sec.id} className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveSectionId(sec.id)}
                  className={`px-3.5 py-2 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-2 cursor-pointer ${
                    isActive
                      ? 'bg-[#0B192C] text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {sec.section_type === 'presentation' ? (
                    <FileText className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <BookOpen className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{sec.title}</span>
                </button>
                {canManage && isActive && sections.length > 1 && (
                  <div className="flex items-center gap-0.5 pr-1">
                    <button
                      type="button"
                      disabled={idx === 0 || busy}
                      onClick={() => void handleMoveSection(idx, -1)}
                      title="Déplacer la section avant"
                      className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5 -rotate-90" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === sections.length - 1 || busy}
                      onClick={() => void handleMoveSection(idx, 1)}
                      title="Déplacer la section après"
                      className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5 -rotate-90" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Active Section Content */}
      {!activeSection ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center space-y-3">
          <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-sm font-semibold text-slate-900">Aucune section configurée</div>
          <p className="text-xs text-slate-500">
            Créez une première section pour structurer les informations générales de l’unité METRO.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Section Banner / Overview Header */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
              <div className="space-y-2 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-semibold text-blue-700">
                    {overview?.unitMeta.department || 'San Andreas State Police'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Mis à jour le {formatDateTime(activeSection.updated_at)}
                  </span>
                  {activeSection.updated_by_name && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Par {activeSection.updated_by_name}</span>
                    </>
                  )}
                </div>

                <h2 className="text-xl sm:text-2xl font-bold text-slate-900">{activeSection.title}</h2>
                {activeSection.subtitle && (
                  <p className="text-sm font-medium text-slate-700">{activeSection.subtitle}</p>
                )}
                {activeSection.description && (
                  <p className="text-sm text-slate-600 leading-relaxed max-w-3xl">{activeSection.description}</p>
                )}
              </div>

              {canManage && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openChapterModal(activeSection.id)}
                    className="px-3.5 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ajouter un chapitre
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEmbedModalSection(activeSection);
                      setEmbedLinkInput(activeSection.embed_url || '');
                    }}
                    className="px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    Lien Canva / GDoc
                  </button>
                  <button
                    type="button"
                    onClick={() => openSectionModal(activeSection)}
                    className="px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Modifier
                  </button>
                  {isStaff && (
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteTarget({
                          kind: 'section',
                          id: activeSection.id,
                          label: activeSection.title,
                        })
                      }
                      className="px-3 py-2 text-xs font-medium border border-red-200 bg-white text-red-700 rounded-lg hover:bg-red-50 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Supprimer
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Embedded Canva / Google Docs Document Viewer (Section level) */}
          {activeSection.embed_url ? (
            <EmbeddedDocumentViewer
              title={activeSection.title}
              rawUrl={activeSection.embed_url}
              previewUrl={activeSection.embed_preview_url}
              provider={activeSection.embed_provider}
              canManage={canManage}
              onEditLink={() => {
                setEmbedModalSection(activeSection);
                setEmbedLinkInput(activeSection.embed_url);
              }}
              onRemoveLink={() => void handleRemoveSectionEmbed(activeSection)}
            />
          ) : (
            activeSection.section_type === 'presentation' && (
              <div className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Lecteur de document intégré (Canva / Google Docs)
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
                    Aucun lien de présentation Canva ou Google Docs n’est encore associé à cette section.
                    {canManage
                      ? ' Ajoutez un lien pour afficher automatiquement le support directement sur cette page.'
                      : ' L’encadrement METRO peut y intégrer à tout moment le dossier de présentation officiel.'}
                  </p>
                </div>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => {
                      setEmbedModalSection(activeSection);
                      setEmbedLinkInput('');
                    }}
                    className="px-4 py-2.5 text-xs font-semibold bg-[#0B192C] text-white rounded-lg hover:bg-slate-800 flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Link2 className="w-4 h-4" />
                    Intégrer un lien Canva / GDoc
                  </button>
                )}
              </div>
            )
          )}

          {/* Filter & Search Bar for Chapters / Articles */}
          {activeSection.chapters.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setCategoryFilter('all')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                    categoryFilter === 'all' ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Tous les chapitres ({activeSection.chapters.length})
                </button>
                {availableCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                      categoryFilter === cat ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="relative min-w-[240px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Rechercher un chapitre ou article..."
                  className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>
          )}

          {/* Chapters & Articles */}
          {activeSection.chapters.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-3">
              <div className="text-sm font-medium text-slate-900">Aucun chapitre dans cette section</div>
              <p className="text-xs text-slate-500">
                {canManage
                  ? 'Ajoutez un premier chapitre pour structurer les articles et règles de cette section.'
                  : 'Aucun contenu supplémentaire n’a encore été publié dans cette section.'}
              </p>
              {canManage && (
                <button
                  type="button"
                  onClick={() => openChapterModal(activeSection.id)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Créer le premier chapitre
                </button>
              )}
            </div>
          ) : filteredChapters.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-500">
              Aucun chapitre ni article ne correspond à votre recherche.
            </div>
          ) : (
            <div className="space-y-5">
              {filteredChapters.map((chapter) => {
                const originalChapterIndex = activeSection.chapters.findIndex((c) => c.id === chapter.id);
                return (
                  <section
                    key={chapter.id}
                    className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6 space-y-5"
                  >
                    {/* Chapter Header */}
                    <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 border-b border-slate-200 pb-4">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="font-mono font-semibold text-blue-700 tabular-nums">
                            Chapitre {String(originalChapterIndex + 1).padStart(2, '0')}
                          </span>
                          {chapter.category && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-medium text-slate-700">{chapter.category}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {chapter.articles.length} article(s)
                          </span>
                        </div>
                        <h3 className="text-lg font-bold text-slate-900">{chapter.title}</h3>
                        {chapter.subtitle && (
                          <p className="text-xs font-medium text-slate-700">{chapter.subtitle}</p>
                        )}
                        {chapter.description && (
                          <p className="text-sm text-slate-600 leading-relaxed">{chapter.description}</p>
                        )}
                      </div>

                      {canManage && (
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={originalChapterIndex <= 0 || busy}
                            onClick={() => void handleMoveChapter(activeSection, originalChapterIndex, -1)}
                            title="Monter le chapitre"
                            className="p-1.5 border border-slate-200 rounded-md text-slate-600 hover:bg-slate-50 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={originalChapterIndex >= activeSection.chapters.length - 1 || busy}
                            onClick={() => void handleMoveChapter(activeSection, originalChapterIndex, 1)}
                            title="Descendre le chapitre"
                            className="p-1.5 border border-slate-200 rounded-md text-slate-600 hover:bg-slate-50 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openArticleModal(chapter.id)}
                            className="px-2.5 py-1.5 text-xs font-medium bg-[#0B192C] text-white rounded-md hover:bg-slate-800 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Article
                          </button>
                          <button
                            type="button"
                            onClick={() => openChapterModal(activeSection.id, chapter)}
                            title="Modifier le chapitre"
                            className="p-1.5 border border-slate-200 rounded-md text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {isStaff && (
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  kind: 'chapter',
                                  id: chapter.id,
                                  label: chapter.title,
                                })
                              }
                              title="Supprimer le chapitre"
                              className="p-1.5 border border-red-200 rounded-md text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Articles inside Chapter */}
                    {chapter.articles.length === 0 ? (
                      <div className="py-4 text-xs text-slate-500 flex items-center justify-between gap-3">
                        <span>Aucun article publié dans ce chapitre.</span>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => openArticleModal(chapter.id)}
                            className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                          >
                            + Ajouter un article
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-200">
                        {chapter.articles.map((art) => {
                          const originalArtIdx =
                            activeSection.chapters
                              .find((c) => c.id === chapter.id)
                              ?.articles.findIndex((a) => a.id === art.id) ?? 0;
                          const originalChapterRef =
                            activeSection.chapters.find((c) => c.id === chapter.id) || chapter;

                          return (
                            <article key={art.id} className="py-4 first:pt-0 last:pb-0 space-y-3">
                              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                                <div className="space-y-1 min-w-0">
                                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                    <span className="font-mono font-semibold text-slate-700 tabular-nums">
                                      Article {originalChapterIndex + 1}.{originalArtIdx + 1}
                                    </span>
                                    {art.category && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="font-medium text-blue-700">{art.category}</span>
                                      </>
                                    )}
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums">
                                      MàJ {formatDateTime(art.updated_at)}
                                    </span>
                                  </div>
                                  <h4 className="text-base font-semibold text-slate-900">{art.title}</h4>
                                  {art.subtitle && (
                                    <p className="text-xs font-medium text-slate-600">{art.subtitle}</p>
                                  )}
                                </div>

                                {canManage && (
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      disabled={originalArtIdx <= 0 || busy}
                                      onClick={() => void handleMoveArticle(originalChapterRef, originalArtIdx, -1)}
                                      title="Monter l’article"
                                      className="p-1.5 border border-slate-200 rounded-md text-slate-600 hover:bg-slate-50 disabled:opacity-30 cursor-pointer"
                                    >
                                      <ArrowUp className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={originalArtIdx >= originalChapterRef.articles.length - 1 || busy}
                                      onClick={() => void handleMoveArticle(originalChapterRef, originalArtIdx, 1)}
                                      title="Descendre l’article"
                                      className="p-1.5 border border-slate-200 rounded-md text-slate-600 hover:bg-slate-50 disabled:opacity-30 cursor-pointer"
                                    >
                                      <ArrowDown className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openArticleModal(chapter.id, art)}
                                      title="Modifier l’article"
                                      className="p-1.5 border border-slate-200 rounded-md text-slate-600 hover:bg-slate-50 cursor-pointer"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                    </button>
                                    {isStaff && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setDeleteTarget({
                                            kind: 'article',
                                            id: art.id,
                                            label: art.title,
                                          })
                                        }
                                        title="Supprimer l’article"
                                        className="p-1.5 border border-red-200 rounded-md text-red-600 hover:bg-red-50 cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>

                              <RichTextContent content={art.content} />

                              {art.embed_url && (
                                <div className="pt-2">
                                  <EmbeddedDocumentViewer
                                    title={art.title}
                                    rawUrl={art.embed_url}
                                    previewUrl={art.embed_preview_url}
                                    provider={art.embed_provider}
                                    canManage={false}
                                  />
                                </div>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MODAL: CREATE / EDIT SECTION */}
      {sectionModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                {editingSection ? 'Modifier la section' : 'Nouvelle section Informations générales'}
              </h2>
              <button
                type="button"
                onClick={() => setSectionModalOpen(false)}
                className="p-1 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSection} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Titre de la section</label>
                <input
                  type="text"
                  required
                  value={sectionForm.title}
                  onChange={(e) => setSectionForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="Ex: Règlement, Procédures spéciales..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Sous-titre (optionnel)</label>
                <input
                  type="text"
                  value={sectionForm.subtitle}
                  onChange={(e) => setSectionForm((p) => ({ ...p, subtitle: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description d’introduction</label>
                <textarea
                  rows={3}
                  value={sectionForm.description}
                  onChange={(e) => setSectionForm((p) => ({ ...p, description: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">
                  Lien Canva ou Google Docs intégré (optionnel)
                </label>
                <input
                  type="url"
                  value={sectionForm.embedUrl}
                  onChange={(e) => setSectionForm((p) => ({ ...p, embedUrl: e.target.value }))}
                  placeholder="https://www.canva.com/design/.../view ou https://docs.google.com/document/d/.../edit"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
                {sectionForm.embedUrl.trim() && (
                  <div className="text-xs flex items-center gap-1.5 pt-0.5">
                    {sectionEmbedInfo.previewUrl ? (
                      <span className="text-emerald-700 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        Lien {sectionEmbedInfo.label} reconnu — conversion automatique pour affichage intégré.
                      </span>
                    ) : (
                      <span className="text-red-700">
                        Utilisez un lien sécurisé (https://) Canva (/design/...) ou Google Docs / Slides / Drive.
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setSectionModalOpen(false)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg text-slate-700 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 text-sm bg-[#0B192C] text-white rounded-lg font-semibold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: QUICK EMBED LINK (CANVA / GOOGLE DOCS) */}
      {embedModalSection && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                Document intégré — {embedModalSection.title}
              </h2>
              <button
                type="button"
                onClick={() => setEmbedModalSection(null)}
                className="p-1 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEmbedLink} className="space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Collez votre lien de partage <strong>Canva</strong> ou <strong>Google Docs</strong> (ou Slides / Sheets /
                Drive). Le lien est automatiquement converti au format d’intégration sécurisé pour s’afficher directement
                sur la page.
              </p>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">URL Canva ou Google Docs</label>
                <input
                  type="url"
                  value={embedLinkInput}
                  onChange={(e) => setEmbedLinkInput(e.target.value)}
                  placeholder="https://www.canva.com/design/.../view ou https://docs.google.com/..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
                {embedLinkInput.trim() && (
                  <div className="text-xs pt-1">
                    {quickEmbedInfo.previewUrl ? (
                      <span className="text-emerald-700 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        Format {quickEmbedInfo.label} détecté : intégration directe prête.
                      </span>
                    ) : (
                      <span className="text-red-700">
                        Seuls les liens https:// Canva (/design/...) ou Google Docs / Drive sont acceptés.
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEmbedModalSection(null)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg text-slate-700 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 text-sm bg-[#0B192C] text-white rounded-lg font-semibold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'Enregistrement...' : 'Appliquer le lien'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CREATE / EDIT CHAPTER */}
      {chapterModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                {editingChapter ? 'Modifier le chapitre' : 'Nouveau chapitre'}
              </h2>
              <button
                type="button"
                onClick={() => setChapterModalOpen(false)}
                className="p-1 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveChapter} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Titre du chapitre</label>
                  <input
                    type="text"
                    required
                    value={chapterForm.title}
                    onChange={(e) => setChapterForm((p) => ({ ...p, title: e.target.value }))}
                    placeholder="Ex: Discipline et hiérarchie"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Catégorie / Thème</label>
                  <input
                    type="text"
                    list="info-categories-datalist"
                    value={chapterForm.category}
                    onChange={(e) => setChapterForm((p) => ({ ...p, category: e.target.value }))}
                    placeholder="Ex: Comportement, Discipline..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <datalist id="info-categories-datalist">
                    {INFO_CATEGORIES.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Sous-titre (optionnel)</label>
                <input
                  type="text"
                  value={chapterForm.subtitle}
                  onChange={(e) => setChapterForm((p) => ({ ...p, subtitle: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description du chapitre</label>
                <textarea
                  rows={3}
                  value={chapterForm.description}
                  onChange={(e) => setChapterForm((p) => ({ ...p, description: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setChapterModalOpen(false)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg text-slate-700 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 text-sm bg-[#0B192C] text-white rounded-lg font-semibold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CREATE / EDIT ARTICLE (WITH RICH TOOLBAR & LIVE PREVIEW) */}
      {articleModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                {editingArticle ? 'Modifier l’article' : 'Nouvel article'}
              </h2>
              <button
                type="button"
                onClick={() => setArticleModalOpen(false)}
                className="p-1 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveArticle} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Titre de l’article</label>
                  <input
                    type="text"
                    required
                    value={articleForm.title}
                    onChange={(e) => setArticleForm((p) => ({ ...p, title: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Sous-section / Catégorie (optionnel)
                  </label>
                  <input
                    type="text"
                    list="info-categories-datalist"
                    value={articleForm.category}
                    onChange={(e) => setArticleForm((p) => ({ ...p, category: e.target.value }))}
                    placeholder="Ex: Procédures, Sanctions..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Sous-titre (optionnel)</label>
                <input
                  type="text"
                  value={articleForm.subtitle}
                  onChange={(e) => setArticleForm((p) => ({ ...p, subtitle: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-700">Contenu structuré</label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!articlePreviewMode && (
                      <>
                        <button
                          type="button"
                          onClick={() => insertFormattingSnippet('### Sous-titre\n')}
                          className="px-2 py-1 text-[11px] font-medium border border-slate-200 rounded bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer"
                        >
                          + Sous-titre
                        </button>
                        <button
                          type="button"
                          onClick={() => insertFormattingSnippet('- Élément de liste\n')}
                          className="px-2 py-1 text-[11px] font-medium border border-slate-200 rounded bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer"
                        >
                          + Liste à puces
                        </button>
                        <button
                          type="button"
                          onClick={() => insertFormattingSnippet('1. Élément numéroté\n')}
                          className="px-2 py-1 text-[11px] font-medium border border-slate-200 rounded bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer"
                        >
                          + Liste numérotée
                        </button>
                        <button
                          type="button"
                          onClick={() => insertFormattingSnippet('**Texte important** ')}
                          className="px-2 py-1 text-[11px] font-medium border border-slate-200 rounded bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer"
                        >
                          + Gras
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setArticlePreviewMode((v) => !v)}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded border cursor-pointer ${
                        articlePreviewMode
                          ? 'bg-[#0B192C] text-white border-[#0B192C]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {articlePreviewMode ? 'Revenir à l’édition' : 'Aperçu'}
                    </button>
                  </div>
                </div>

                {articlePreviewMode ? (
                  <div className="min-h-[180px] border border-slate-200 rounded-lg p-4 bg-slate-50/70">
                    {articleForm.content.trim() ? (
                      <RichTextContent content={articleForm.content} />
                    ) : (
                      <p className="text-xs text-slate-500">Aucun texte saisi.</p>
                    )}
                  </div>
                ) : (
                  <textarea
                    ref={articleTextareaRef}
                    rows={8}
                    value={articleForm.content}
                    onChange={(e) => setArticleForm((p) => ({ ...p, content: e.target.value }))}
                    placeholder={'Rédigez l’article ici...\n### Sous-titre\n- Point 1\n- Point 2'}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-sans leading-relaxed"
                  />
                )}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">
                  Lien Canva ou Google Docs associé à l’article (optionnel)
                </label>
                <input
                  type="url"
                  value={articleForm.embedUrl}
                  onChange={(e) => setArticleForm((p) => ({ ...p, embedUrl: e.target.value }))}
                  placeholder="https://www.canva.com/design/.../view ou https://docs.google.com/document/d/.../edit"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
                {articleForm.embedUrl.trim() && (
                  <div className="text-xs pt-0.5">
                    {articleEmbedInfo.previewUrl ? (
                      <span className="text-emerald-700 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        Lien {articleEmbedInfo.label} prêt pour intégration.
                      </span>
                    ) : (
                      <span className="text-red-700">
                        Seuls les liens https:// Canva (/design/...) ou Google Docs / Drive sont acceptés.
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setArticleModalOpen(false)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg text-slate-700 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 text-sm bg-[#0B192C] text-white rounded-lg font-semibold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'Enregistrement...' : 'Enregistrer l’article'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRM DELETE (STAFF ONLY) */}
      {deleteTarget && isStaff && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">Confirmer la suppression</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Voulez-vous supprimer définitivement{' '}
              {deleteTarget.kind === 'section'
                ? 'la section'
                : deleteTarget.kind === 'chapter'
                  ? 'le chapitre'
                  : 'l’article'}{' '}
              <span className="font-semibold text-slate-900">« {deleteTarget.label} »</span> ?
              {deleteTarget.kind !== 'article' &&
                ' Tous les éléments qu’il contient seront également supprimés.'}
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-sm border border-slate-300 rounded-lg text-slate-700 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 text-sm bg-red-700 text-white rounded-lg font-semibold hover:bg-red-800 disabled:opacity-50 cursor-pointer"
              >
                {busy ? 'Suppression...' : 'Supprimer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DRAWER: MODIFICATION HISTORY (STAFF ONLY) */}
      {historyOpen && isStaff && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex justify-end">
          <div className="bg-white w-full max-w-2xl h-full overflow-y-auto border-l border-slate-200 p-6 space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Historique des modifications</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Journal complet des créations, éditions, réorganisations et suppressions (accès État-major SASP).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {historyLoading ? (
              <div className="h-40 bg-slate-100 rounded-lg animate-pulse" />
            ) : historyItems.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 border border-slate-200 rounded-lg">
                Aucune modification enregistrée pour le moment.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                {historyItems.map((item) => (
                  <div key={item.id} className="p-4 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-blue-700">{item.action_type}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.target_type}</span>
                      </div>
                      <span className="font-mono tabular-nums">{formatDateTime(item.created_at)}</span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900">{item.target_label}</div>
                    <p className="text-xs text-slate-600 leading-relaxed">{item.details}</p>
                    <div className="text-[11px] text-slate-500">
                      Par <span className="font-medium text-slate-700">{item.author_name}</span> (
                      {PERMISSION_LABELS[item.author_role as PermissionLevel] || item.author_role})
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
