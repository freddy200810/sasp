import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ClipboardList,
  Edit3,
  Eye,
  EyeOff,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { apiFetch, formatDateTime } from '../lib/api.ts';
import type { Application, RecruitmentQuestion, SiteConfig } from '../types.ts';

interface RecruitmentViewProps {
  mode: 'presentation' | 'apply' | 'manage-applications' | 'manage-form';
  siteConfig?: SiteConfig;
  pageTitle?: string;
  pageSubtitle?: string;
  onNavigate?: (mode: 'presentation' | 'apply') => void;
  onOnboardCandidate?: (candidate: { fullName: string; badgeNumber: string; saspRank: string }) => void;
}

export const RecruitmentView: React.FC<RecruitmentViewProps> = ({
  mode,
  siteConfig,
  pageTitle,
  pageSubtitle,
  onNavigate,
  onOnboardCandidate,
}) => {
  const applicationStatuses = useMemo(
    () =>
      siteConfig?.categories.applicationStatuses?.length
        ? siteConfig.categories.applicationStatuses
        : ['Nouvelle candidature', 'En cours d’examen', 'Entretien à prévoir', 'Acceptée', 'Refusée'],
    [siteConfig?.categories.applicationStatuses]
  );

  const [publicInfo, setPublicInfo] = useState<{
    unitInfo: SiteConfig['unitInfo'];
    recruitment: SiteConfig['recruitment'];
    allowPublicRecruitment: boolean;
  } | null>(null);

  const [questions, setQuestions] = useState<RecruitmentQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitLoading, setSubmitLoading] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedReceipt, setSubmittedReceipt] = useState<{ id: number; submittedAt: string } | null>(null);

  // Admin: applications
  const [applications, setApplications] = useState<Application[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedApp, setSelectedApp] = useState<Application | null>(null);
  const [evalForm, setEvalForm] = useState({
    status: '',
    score: '',
    strengths: '',
    weaknesses: '',
    internalComment: '',
    observations: '',
    statusNote: '',
  });
  const [evalSaving, setEvalSaving] = useState(false);
  const [evalMessage, setEvalMessage] = useState<string | null>(null);

  // Admin: form builder
  const [qModalOpen, setQModalOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<RecruitmentQuestion | null>(null);
  const [qForm, setQForm] = useState({
    questionText: '',
    questionType: 'short_text' as 'short_text' | 'long_text' | 'multiple_choice',
    optionsText: '',
    isRequired: true,
    isActive: true,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      if (mode === 'presentation' || mode === 'apply') {
        const [pub, qs] = await Promise.all([
          apiFetch<typeof publicInfo>('/api/config/public'),
          apiFetch<RecruitmentQuestion[]>('/api/recruitment/questions'),
        ]);
        setPublicInfo(pub);
        setQuestions(qs);
      } else if (mode === 'manage-applications') {
        const apps = await apiFetch<Application[]>('/api/recruitment/applications');
        setApplications(apps);
        if (selectedApp) {
          const updated = apps.find((a) => a.id === selectedApp.id) || null;
          setSelectedApp(updated);
        }
      } else if (mode === 'manage-form') {
        const qs = await apiFetch<RecruitmentQuestion[]>('/api/recruitment/questions?includeInactive=true');
        setQuestions(qs);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les données de recrutement.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [mode]);

  const openApplicationDossier = (app: Application) => {
    setSelectedApp(app);
    setEvalForm({
      status: app.status,
      score: app.score !== null && app.score !== undefined ? String(app.score) : '',
      strengths: app.strengths || '',
      weaknesses: app.weaknesses || '',
      internalComment: app.internal_comment || '',
      observations: app.observations || '',
      statusNote: '',
    });
    setEvalMessage(null);
  };

  const handleSubmitApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitLoading(true);
    try {
      const res = await apiFetch<{ id: number; submittedAt: string }>('/api/recruitment/apply', {
        method: 'POST',
        body: JSON.stringify({ answers }),
      });
      setSubmittedReceipt(res);
      setAnswers({});
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Erreur lors de l’envoi du dossier.');
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleSaveEvaluation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedApp) return;
    setEvalSaving(true);
    setEvalMessage(null);
    try {
      await apiFetch(`/api/recruitment/applications/${selectedApp.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: evalForm.status,
          score: evalForm.score === '' ? null : Number(evalForm.score),
          strengths: evalForm.strengths,
          weaknesses: evalForm.weaknesses,
          internalComment: evalForm.internalComment,
          observations: evalForm.observations,
          statusNote: evalForm.statusNote,
        }),
      });
      setEvalMessage('Évaluation et statut enregistrés.');
      await loadData();
    } catch (err) {
      setEvalMessage(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    } finally {
      setEvalSaving(false);
    }
  };

  const handleToggleArchive = async (app: Application) => {
    try {
      await apiFetch(`/api/recruitment/applications/${app.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isArchived: !app.is_archived }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’archivage.');
    }
  };

  const openQuestionModal = (q?: RecruitmentQuestion) => {
    if (q) {
      setEditingQuestion(q);
      setQForm({
        questionText: q.question_text,
        questionType: q.question_type,
        optionsText: q.options.join('\n'),
        isRequired: q.is_required,
        isActive: q.is_active,
      });
    } else {
      setEditingQuestion(null);
      setQForm({
        questionText: '',
        questionType: 'short_text',
        optionsText: '',
        isRequired: true,
        isActive: true,
      });
    }
    setQModalOpen(true);
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const options = qForm.optionsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      if (editingQuestion) {
        await apiFetch(`/api/recruitment/questions/${editingQuestion.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            questionText: qForm.questionText,
            questionType: qForm.questionType,
            options,
            isRequired: qForm.isRequired,
            isActive: qForm.isActive,
          }),
        });
      } else {
        await apiFetch('/api/recruitment/questions', {
          method: 'POST',
          body: JSON.stringify({
            questionText: qForm.questionText,
            questionType: qForm.questionType,
            options,
            isRequired: qForm.isRequired,
            isActive: qForm.isActive,
          }),
        });
      }
      setQModalOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde de la question.');
    }
  };

  const handleToggleQuestionActive = async (q: RecruitmentQuestion) => {
    try {
      await apiFetch(`/api/recruitment/questions/${q.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: !q.is_active }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la mise à jour.');
    }
  };

  const handleDeleteQuestion = async (q: RecruitmentQuestion) => {
    try {
      await apiFetch(`/api/recruitment/questions/${q.id}`, { method: 'DELETE' });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la suppression.');
    }
  };

  const handleMoveQuestion = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= questions.length) return;
    const reordered = [...questions];
    const [item] = reordered.splice(index, 1);
    if (!item) return;
    reordered.splice(targetIndex, 0, item);
    setQuestions(reordered);
    try {
      await apiFetch('/api/recruitment/questions/reorder', {
        method: 'POST',
        body: JSON.stringify({ orderedIds: reordered.map((q) => q.id) }),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de réorganisation.');
      await loadData();
    }
  };

  const filteredApplications = useMemo(() => {
    return applications.filter((app) => {
      if (showArchived !== app.is_archived) return false;
      if (statusFilter !== 'all' && app.status !== statusFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        return (
          app.candidate_name.toLowerCase().includes(q) ||
          app.badge_number.toLowerCase().includes(q) ||
          app.current_rank.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [applications, showArchived, statusFilter, searchTerm]);

  if (loading) {
    return (
      <div className="space-y-4 w-full max-w-5xl">
        <div className="h-8 w-64 bg-slate-200 rounded animate-pulse" />
        <div className="h-48 bg-white border border-slate-200 rounded-lg animate-pulse" />
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // MODE 1: PRESENTATION DU RECRUTEMENT (Public)
  // ---------------------------------------------------------------------------
  if (mode === 'presentation') {
    const pres = publicInfo?.recruitment;
    return (
      <div className="space-y-8 w-full max-w-5xl">
        <div className="bg-[#0B192C] text-white rounded-lg border border-slate-800 p-6 md:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="text-xs font-medium text-slate-300 tracking-wide">
              {publicInfo?.unitInfo?.department || 'San Andreas State Police (SASP)'} · Recrutement DOA
            </div>
            <h1 className="font-[var(--font-display)] text-3xl md:text-4xl font-bold tracking-tight">
              Rejoindre la Drug Observation Agency
            </h1>
            <p className="text-slate-300 text-sm md:text-base leading-relaxed">
              {pres?.intro ||
                'Intégrez la division spécialisée du SASP dédiée au renseignement antidrogue, aux enquêtes judiciaires et au démantèlement des réseaux.'}
            </p>
          </div>
          {publicInfo?.allowPublicRecruitment !== false ? (
            <button
              type="button"
              onClick={() => onNavigate?.('apply')}
              className="px-5 py-3 bg-white text-[#0B192C] font-semibold text-sm rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 flex items-center gap-2 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              Déposer ma candidature
            </button>
          ) : (
            <div className="px-4 py-2.5 bg-slate-800 border border-slate-700 text-slate-200 text-sm rounded-lg whitespace-nowrap shrink-0">
              Session de recrutement fermée
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <h2 className="text-lg font-semibold text-slate-900">Conditions d’admission</h2>
            <ul className="space-y-3 text-sm text-slate-700">
              {(pres?.requirements || []).map((req, idx) => (
                <li key={idx} className="flex items-start gap-3">
                  <span className="font-mono text-xs font-semibold text-blue-700 mt-0.5 tabular-nums">
                    0{idx + 1}.
                  </span>
                  <span>{req}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <h2 className="text-lg font-semibold text-slate-900">Attentes et responsabilités</h2>
            <ul className="space-y-3 text-sm text-slate-700">
              {(pres?.expectations || []).map((exp, idx) => (
                <li key={idx} className="flex items-start gap-3">
                  <ShieldCheck className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
                  <span>{exp}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h2 className="text-lg font-semibold text-slate-900">Parcours de sélection DOA</h2>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {(pres?.stages || []).length} étapes d’évaluation
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {(pres?.stages || []).map((stage, idx) => (
              <div
                key={`${stage.step}-${idx}`}
                className="border border-slate-200 rounded-lg p-4 bg-slate-50/70 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="w-7 h-7 rounded-md bg-[#0B192C] text-white font-mono text-xs font-bold flex items-center justify-center tabular-nums">
                      {stage.step}
                    </span>
                    <span className="text-[11px] font-mono font-semibold text-blue-700 tabular-nums">
                      Étape {idx + 1} / {(pres?.stages || []).length}
                    </span>
                  </div>
                  <h3 className="font-semibold text-slate-900 text-sm leading-snug">{stage.title}</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{stage.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // MODE 2: DEPOSER MA CANDIDATURE (Public)
  // ---------------------------------------------------------------------------
  if (mode === 'apply') {
    if (publicInfo?.allowPublicRecruitment === false) {
      return (
        <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-lg p-8 text-center space-y-3">
          <h2 className="text-xl font-semibold text-slate-900">Recrutement temporairement fermé</h2>
          <p className="text-sm text-slate-600">
            Le dépôt de nouvelles candidatures est actuellement suspendu par la supervision DOA.
          </p>
        </div>
      );
    }

    if (submittedReceipt) {
      return (
        <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-lg p-8 space-y-4">
          <div className="flex items-center gap-3 text-emerald-700">
            <CheckCircle2 className="w-6 h-6" />
            <h2 className="text-xl font-semibold text-slate-900">Candidature enregistrée</h2>
          </div>
          <p className="text-sm text-slate-700 leading-relaxed">
            Votre dossier de candidature (référence <span className="font-mono font-semibold">#{submittedReceipt.id}</span>)
            a bien été transmis à la supervision DOA le {formatDateTime(submittedReceipt.submittedAt)}.
          </p>
          <div className="pt-2 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setSubmittedReceipt(null)}
              className="px-4 py-2 text-sm font-medium bg-[#0B192C] text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Soumettre un autre dossier
            </button>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('presentation')}
                className="px-4 py-2 text-sm font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Retour à la présentation
              </button>
            )}
          </div>
        </div>
      );
    }

    return (
      <div className="w-full max-w-3xl space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Dossier de candidature DOA</h1>
            <p className="text-sm text-slate-600 mt-1">
              Complétez soigneusement l’ensemble des rubriques obligatoires avant transmission.
            </p>
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('presentation')}
              className="px-3.5 py-2 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Conditions & étapes
            </button>
          )}
        </div>

        {submitError && (
          <div className="p-3.5 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">
            {submitError}
          </div>
        )}

        <form onSubmit={handleSubmitApplication} className="bg-white border border-slate-200 rounded-lg p-6 space-y-6">
          {questions.map((q, index) => {
            const val = answers[String(q.id)] || '';
            return (
              <div key={q.id} className="space-y-2">
                <label className="block text-sm font-medium text-slate-900">
                  <span className="font-mono text-xs text-slate-500 mr-2 tabular-nums">
                    {String(index + 1).padStart(2, '0')}.
                  </span>
                  {q.question_text}
                  {q.is_required ? (
                    <span className="text-red-600 ml-1" title="Champ obligatoire">*</span>
                  ) : (
                    <span className="text-xs font-normal text-slate-500 ml-2">(Facultatif)</span>
                  )}
                </label>

                {q.question_type === 'short_text' && (
                  <input
                    type="text"
                    required={q.is_required}
                    value={val}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [String(q.id)]: e.target.value }))}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    placeholder="Votre réponse..."
                  />
                )}

                {q.question_type === 'long_text' && (
                  <textarea
                    rows={4}
                    required={q.is_required}
                    value={val}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [String(q.id)]: e.target.value }))}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    placeholder="Développez votre réponse..."
                  />
                )}

                {q.question_type === 'multiple_choice' && (
                  <select
                    required={q.is_required}
                    value={val}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [String(q.id)]: e.target.value }))}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                  >
                    <option value="">Sélectionnez une option...</option>
                    {q.options.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            );
          })}

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end">
            <button
              type="submit"
              disabled={submitLoading}
              className="px-6 py-2.5 bg-[#0B192C] text-white text-sm font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {submitLoading ? 'Envoi en cours...' : 'Envoyer ma candidature'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // MODE 3: ADMIN - GESTION DU FORMULAIRE
  // ---------------------------------------------------------------------------
  if (mode === 'manage-form') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              {pageTitle || 'Formulaire de candidature DOA'}
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              {pageSubtitle || 'Ajoutez, modifiez, réorganisez ou désactivez les questions du dossier candidat en temps réel.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => openQuestionModal()}
            className="px-4 py-2.5 bg-[#0B192C] text-white text-sm font-medium rounded-lg hover:bg-slate-800 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Ajouter une question
          </button>
        </div>

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
        )}

        <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
          {questions.map((q, idx) => (
            <div
              key={q.id}
              className={`p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                !q.is_active ? 'bg-slate-50 opacity-75' : ''
              }`}
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono font-semibold text-slate-700 tabular-nums">#{idx + 1}</span>
                  <span>·</span>
                  <span>
                    {q.question_type === 'short_text'
                      ? 'Réponse courte'
                      : q.question_type === 'long_text'
                        ? 'Réponse longue'
                        : 'Choix multiples'}
                  </span>
                  <span>·</span>
                  <span className={q.is_required ? 'text-blue-700 font-medium' : ''}>
                    {q.is_required ? 'Obligatoire' : 'Facultative'}
                  </span>
                  <span>·</span>
                  <span className={q.is_active ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                    {q.is_active ? 'Active' : 'Désactivée'}
                  </span>
                </div>
                <div className="font-medium text-slate-900 text-sm">{q.question_text}</div>
                {q.question_type === 'multiple_choice' && q.options.length > 0 && (
                  <div className="text-xs text-slate-500">Options : {q.options.join(' / ')}</div>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleMoveQuestion(idx, -1)}
                  disabled={idx === 0}
                  title="Monter"
                  className="p-2 border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50 disabled:opacity-30 cursor-pointer"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleMoveQuestion(idx, 1)}
                  disabled={idx === questions.length - 1}
                  title="Descendre"
                  className="p-2 border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50 disabled:opacity-30 cursor-pointer"
                >
                  <ArrowDown className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleQuestionActive(q)}
                  title={q.is_active ? 'Désactiver temporairement' : 'Réactiver'}
                  className="p-2 border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  {q.is_active ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => openQuestionModal(q)}
                  title="Modifier"
                  className="p-2 border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteQuestion(q)}
                  title="Supprimer"
                  className="p-2 border border-red-200 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>

        {qModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-lg border border-slate-200 max-w-lg w-full p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-slate-900">
                  {editingQuestion ? 'Modifier la question' : 'Nouvelle question'}
                </h2>
                <button
                  type="button"
                  onClick={() => setQModalOpen(false)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveQuestion} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Intitulé de la question</label>
                  <input
                    type="text"
                    required
                    value={qForm.questionText}
                    onChange={(e) => setQForm((p) => ({ ...p, questionText: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Type de réponse</label>
                  <select
                    value={qForm.questionType}
                    onChange={(e) =>
                      setQForm((p) => ({
                        ...p,
                        questionType: e.target.value as 'short_text' | 'long_text' | 'multiple_choice',
                      }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="short_text">Réponse courte</option>
                    <option value="long_text">Réponse longue</option>
                    <option value="multiple_choice">Choix multiples</option>
                  </select>
                </div>

                {qForm.questionType === 'multiple_choice' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Options (une par ligne)
                    </label>
                    <textarea
                      rows={4}
                      required
                      value={qForm.optionsText}
                      onChange={(e) => setQForm((p) => ({ ...p, optionsText: e.target.value }))}
                      placeholder={'Option A\nOption B\nOption C'}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                )}

                <div className="flex items-center gap-6">
                  <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={qForm.isRequired}
                      onChange={(e) => setQForm((p) => ({ ...p, isRequired: e.target.checked }))}
                    />
                    Question obligatoire
                  </label>
                  <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={qForm.isActive}
                      onChange={(e) => setQForm((p) => ({ ...p, isActive: e.target.checked }))}
                    />
                    Active dans le formulaire
                  </label>
                </div>

                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setQModalOpen(false)}
                    className="px-4 py-2 text-sm border border-slate-300 rounded-lg text-slate-700 cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-sm bg-[#0B192C] text-white rounded-lg font-medium hover:bg-slate-800 cursor-pointer"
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
  }

  // ---------------------------------------------------------------------------
  // MODE 4: ADMIN - GESTION DES CANDIDATURES
  // ---------------------------------------------------------------------------
  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {pageTitle || 'Gestion des candidatures DOA'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {pageSubtitle || 'Analyse des dossiers, notation sur 20, commentaires internes et suivi des décisions.'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
              showArchived
                ? 'bg-[#0B192C] text-white border-[#0B192C]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
            {showArchived ? 'Dossiers archivés' : 'Voir les archives'}
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{error}</div>
      )}

      <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between bg-white border border-slate-200 rounded-lg p-3">
        <div className="flex items-center gap-1 flex-wrap">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              statusFilter === 'all' ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Toutes
          </button>
          {applicationStatuses.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                statusFilter === st ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="relative min-w-[240px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Rechercher nom ou matricule..."
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
          />
        </div>
      </div>

      {filteredApplications.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center space-y-2">
          <ClipboardList className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-sm font-medium text-slate-900">Aucune candidature dans cette vue</div>
          <p className="text-xs text-slate-500">
            Modifiez vos filtres ou consultez les dossiers archivés pour retrouver d’anciennes candidatures.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Candidat</th>
                <th className="py-3 px-4">Matricule</th>
                <th className="py-3 px-4">Grade SASP</th>
                <th className="py-3 px-4">Date de dépôt</th>
                <th className="py-3 px-4">Statut</th>
                <th className="py-3 px-4 text-right">Note</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filteredApplications.map((app) => (
                <tr key={app.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3 px-4 font-medium text-slate-900">{app.candidate_name}</td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums">{app.badge_number}</td>
                  <td className="py-3 px-4 text-slate-700">{app.current_rank}</td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-500 tabular-nums">
                    {formatDateTime(app.submitted_at)}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`text-xs font-medium ${
                        app.status === 'Acceptée'
                          ? 'text-emerald-700'
                          : app.status === 'Refusée'
                            ? 'text-red-700'
                            : app.status === 'Entretien à prévoir'
                              ? 'text-amber-700'
                              : 'text-blue-700'
                      }`}
                    >
                      {app.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs font-semibold tabular-nums text-slate-800">
                    {app.score !== null && app.score !== undefined ? `${app.score}/20` : '—'}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openApplicationDossier(app)}
                        className="px-3 py-1.5 text-xs font-medium bg-[#0B192C] text-white rounded-md hover:bg-slate-800 cursor-pointer"
                      >
                        Examiner
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleArchive(app)}
                        title={app.is_archived ? 'Désarchiver' : 'Archiver'}
                        className="p-1.5 border border-slate-200 rounded-md text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        <Archive className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedApp && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex justify-end">
          <div className="bg-white w-full max-w-3xl h-full overflow-y-auto border-l border-slate-200 p-6 space-y-6">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <div className="text-xs text-slate-500 font-mono tabular-nums">
                  Dossier #{selectedApp.id} · Déposé le {formatDateTime(selectedApp.submitted_at)}
                </div>
                <h2 className="text-xl font-bold text-slate-900 mt-1">{selectedApp.candidate_name}</h2>
                <div className="text-sm text-slate-600">
                  Matricule {selectedApp.badge_number} · {selectedApp.current_rank}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {onOnboardCandidate && selectedApp.status === 'Acceptée' && (
                  <button
                    type="button"
                    onClick={() =>
                      onOnboardCandidate({
                        fullName: selectedApp.candidate_name,
                        badgeNumber: selectedApp.badge_number,
                        saspRank: selectedApp.current_rank,
                      })
                    }
                    className="px-3.5 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 flex items-center gap-1.5 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Intégrer comme agent DOA
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedApp(null)}
                  className="p-2 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="text-sm font-semibold text-slate-900">Réponses au formulaire</h3>
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                {selectedApp.answers.map((ans, idx) => (
                  <div key={idx} className="p-4 space-y-1.5">
                    <div className="text-xs font-semibold text-slate-600">{ans.questionText}</div>
                    <div className="text-sm text-slate-900 whitespace-pre-wrap">
                      {ans.answer || <span className="text-slate-400 italic">Non renseigné</span>}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <form onSubmit={handleSaveEvaluation} className="space-y-4 border-t border-slate-200 pt-5">
              <h3 className="text-sm font-semibold text-slate-900">Évaluation interne et décision</h3>

              {evalMessage && (
                <div className="p-3 bg-blue-50 border border-blue-200 text-blue-900 text-xs rounded-lg">
                  {evalMessage}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Statut du recrutement</label>
                  <select
                    value={evalForm.status}
                    onChange={(e) => setEvalForm((p) => ({ ...p, status: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {applicationStatuses.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Note (/20)</label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={evalForm.score}
                    onChange={(e) => setEvalForm((p) => ({ ...p, score: e.target.value }))}
                    placeholder="Ex: 16"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Motif / note de changement de statut (optionnel)
                </label>
                <input
                  type="text"
                  value={evalForm.statusNote}
                  onChange={(e) => setEvalForm((p) => ({ ...p, statusNote: e.target.value }))}
                  placeholder="Ex: Convoqué pour entretien oral vendredi 21h"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Points forts</label>
                  <textarea
                    rows={3}
                    value={evalForm.strengths}
                    onChange={(e) => setEvalForm((p) => ({ ...p, strengths: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Points faibles</label>
                  <textarea
                    rows={3}
                    value={evalForm.weaknesses}
                    onChange={(e) => setEvalForm((p) => ({ ...p, weaknesses: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Commentaire interne (justification de la note)
                </label>
                <textarea
                  rows={3}
                  value={evalForm.internalComment}
                  onChange={(e) => setEvalForm((p) => ({ ...p, internalComment: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Observations générales de la supervision
                </label>
                <textarea
                  rows={2}
                  value={evalForm.observations}
                  onChange={(e) => setEvalForm((p) => ({ ...p, observations: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => void handleToggleArchive(selectedApp)}
                  className="px-4 py-2 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  {selectedApp.is_archived ? 'Désarchiver le dossier' : 'Archiver le dossier'}
                </button>
                <button
                  type="submit"
                  disabled={evalSaving}
                  className="px-5 py-2.5 text-sm font-semibold bg-[#0B192C] text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {evalSaving ? 'Enregistrement...' : 'Enregistrer l’évaluation'}
                </button>
              </div>
            </form>

            {selectedApp.history && selectedApp.history.length > 0 && (
              <div className="space-y-3 border-t border-slate-200 pt-5">
                <h3 className="text-sm font-semibold text-slate-900">Historique des changements de statut</h3>
                <div className="space-y-2">
                  {selectedApp.history.map((h) => (
                    <div key={h.id} className="text-xs border border-slate-200 rounded-lg p-3 bg-slate-50/70">
                      <div className="flex items-center justify-between text-slate-500">
                        <span className="font-medium text-slate-800">
                          {h.old_status} → {h.new_status}
                        </span>
                        <span className="font-mono tabular-nums">{formatDateTime(h.created_at)}</span>
                      </div>
                      <div className="text-slate-600 mt-1">
                        Par {h.author_name}
                        {h.note ? ` — ${h.note}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
