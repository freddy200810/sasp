import React, { useEffect, useState } from 'react';
import {
  Check,
  Download,
  Eye,
  FileText,
  Sliders,
  Upload,
} from 'lucide-react';
import { apiFetch, isSupervision, uploadImage } from '../lib/api.ts';
import {
  generateCasePdf,
  generateInformantPdf,
  generateSeizurePdf,
  generateWantedPdf,
} from '../lib/pdfGenerator.ts';
import type {
  Informant,
  InvestigationCase,
  PdfTemplateConfig,
  Seizure,
  SiteConfig,
  User,
  WantedNotice,
} from '../types.ts';

export const PdfCenterView: React.FC<{
  user: User;
  siteConfig: SiteConfig;
  onConfigUpdated: (cfg: SiteConfig) => void;
  pageTitle?: string;
  pageSubtitle?: string;
}> = ({
  user,
  siteConfig,
  onConfigUpdated,
  pageTitle = 'Centre de génération & Modèles PDF',
  pageSubtitle = 'Génération de documents PDF officiels prêts à être déposés manuellement dans Discord et personnalisation des modèles.',
}) => {
  const canSupervise = isSupervision(user.permissionLevel);
  const [tab, setTab] = useState<'generate' | 'templates'>('generate');

  const [informants, setInformants] = useState<Informant[]>([]);
  const [wanted, setWanted] = useState<WantedNotice[]>([]);
  const [seizures, setSeizures] = useState<Seizure[]>([]);
  const [cases, setCases] = useState<InvestigationCase[]>([]);

  const [activeTemplateId, setActiveTemplateId] = useState<'informant' | 'wanted' | 'seizure' | 'case'>('informant');
  const [draftTemplates, setDraftTemplates] = useState(siteConfig.pdfTemplates);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  useEffect(() => {
    setDraftTemplates(siteConfig.pdfTemplates);
  }, [siteConfig.pdfTemplates]);

  useEffect(() => {
    Promise.all([
      apiFetch<Informant[]>('/api/informants'),
      apiFetch<WantedNotice[]>('/api/wanted'),
      apiFetch<Seizure[]>('/api/seizures'),
      apiFetch<InvestigationCase[]>('/api/cases'),
    ])
      .then(([inf, wn, sz, cs]) => {
        setInformants(inf);
        setWanted(wn);
        setSeizures(sz);
        setCases(cs);
      })
      .catch(() => {});
  }, []);

  const currentTpl: PdfTemplateConfig = draftTemplates[activeTemplateId];

  const updateCurrentTpl = (patch: Partial<PdfTemplateConfig>) => {
    setDraftTemplates((prev) => ({
      ...prev,
      [activeTemplateId]: { ...prev[activeTemplateId], ...patch },
    }));
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      const updated = await apiFetch<SiteConfig>('/api/config', {
        method: 'PUT',
        body: JSON.stringify({
          pdfTemplates: draftTemplates,
          changeSectionLabel: `Modèle PDF (${activeTemplateId})`,
        }),
      });
      onConfigUpdated(updated);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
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
      updateCurrentTpl({ logoUrl: url });
    } finally {
      setUploadingLogo(false);
    }
  };

  const previewSamplePdf = async () => {
    const tempCfg: SiteConfig = { ...siteConfig, pdfTemplates: draftTemplates };
    let url = '';
    if (activeTemplateId === 'informant') {
      const sample: Informant = informants[0] || {
        id: 1,
        code_name: 'SOURCE-EXEMPLE',
        full_name: 'Identité Exemple',
        contact_info: '555-0142 · Secteur Vinewood',
        photo_url: '',
        organization: 'Réseau Sud',
        role_in_org: 'Intermédiaire',
        category: 'Source humaine régulière',
        referent_agent: user.fullName,
        reliability: 4,
        status: 'Actif',
        intel_summary: 'Aperçu des renseignements transmis pour vérification du modèle PDF.',
        compensation: 'Arrangement standard validé',
        observations: 'Contact sécurisé requis.',
        custom_fields: {},
        created_by: user.fullName,
        updated_by: user.fullName,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      url = await generateInformantPdf(sample, tempCfg, 'blobUrl');
    } else if (activeTemplateId === 'wanted') {
      const sample: WantedNotice = wanted[0] || {
        id: 1,
        notice_number: 'BOLO-DOA-EXEMPLE',
        suspect_name: 'Suspect Exemple',
        photo_url: '',
        physical_description: '1m82, cicatrice joue gauche, veste sombre.',
        search_reason: 'Trafic de stupéfiants en bande organisée.',
        offenses: 'Production et distribution de substances illicites.',
        danger_level: 'Élevé',
        last_known_location: 'Cypress Flats',
        vehicle_info: 'Berline noire non identifiée',
        responsible_agent: user.fullName,
        status: 'Actif',
        custom_fields: {},
        created_by: user.fullName,
        updated_by: user.fullName,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      url = await generateWantedPdf(sample, tempCfg, 'blobUrl');
    } else if (activeTemplateId === 'seizure') {
      const sample: Seizure = seizures[0] || {
        id: 1,
        file_number: 'SZ-DOA-EXEMPLE',
        seizure_date: new Date().toISOString().slice(0, 10),
        responsible_agent: user.fullName,
        participating_agents: 'Équipe DOA Alpha',
        location: 'Entrepôt La Mesa',
        concerned_entity: 'Organisation X',
        nature: 'Stupéfiants',
        items: [
          { name: 'Poudre blanche conditionnée', quantity: '1250', unit: 'g', notes: 'Scellé #01' },
          { name: 'Espèces en coupures', quantity: '45000', unit: '$', notes: 'Scellé #02' },
        ],
        photos: [],
        observations: 'Saisie effectuée sans incident.',
        associated_case_id: null,
        associated_case_ref: 'DOA-2026-001',
        custom_fields: {},
        created_by: user.fullName,
        updated_by: user.fullName,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      url = await generateSeizurePdf(sample, tempCfg, 'blobUrl');
    } else {
      const sample: InvestigationCase = cases[0] || {
        id: 1,
        case_number: 'DOA-EXEMPLE-001',
        title: 'Opération Aperçu Modèle',
        opened_date: new Date().toISOString().slice(0, 10),
        responsible_agent: user.fullName,
        participating_agents: 'Division DOA',
        concerned_persons: 'Individus identifiés',
        concerned_organizations: 'Réseau Est',
        summary: 'Dossier de démonstration pour valider la mise en page du modèle PDF.',
        timeline: [{ date: '2026-11-30', title: 'Ouverture', description: 'Initialisation du dossier.' }],
        gathered_intel: 'Surveillances effectuées.',
        reports: [{ date: '2026-11-30', author: user.fullName, title: 'Note initiale', content: 'RAS.' }],
        photos: [],
        documents: [],
        linked_informant_ids: [],
        linked_seizure_ids: [],
        linked_wanted_ids: [],
        conclusion: 'Enquête active.',
        status: 'En cours',
        confidentiality_level: 'Standard',
        allowed_user_ids: [],
        custom_fields: {},
        created_by_id: user.id,
        created_by: user.fullName,
        updated_by: user.fullName,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      url = await generateCasePdf(sample, tempCfg, { informants, seizures, wanted }, 'blobUrl');
    }
    setPreviewBlobUrl(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{pageTitle}</h1>
          <p className="text-sm text-slate-600 mt-1">{pageSubtitle}</p>
        </div>

        <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-1">
          <button
            type="button"
            onClick={() => setTab('generate')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer ${
              tab === 'generate' ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            Générer des PDF
          </button>
          {canSupervise && (
            <button
              type="button"
              onClick={() => setTab('templates')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer ${
                tab === 'templates' ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              Modèles PDF (Supervision)
            </button>
          )}
        </div>
      </div>

      {tab === 'generate' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Informants PDF */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#0B192C]" />
              Fiches Indicateurs ({informants.length})
            </h2>
            {informants.length === 0 ? (
              <p className="text-xs text-slate-500">Aucun indicateur enregistré.</p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {informants.map((inf) => (
                  <div key={inf.id} className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {inf.code_name} — {inf.full_name}
                      </div>
                      <div className="text-slate-500">
                        Référent : {inf.referent_agent} · Fiabilité {inf.reliability}/5
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void generateInformantPdf(inf, siteConfig, 'download')}
                      className="px-3 py-1.5 bg-[#0B192C] text-white rounded font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" /> PDF
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Wanted PDF */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <FileText className="w-4 h-4 text-red-700" />
              Avis de recherche ({wanted.length})
            </h2>
            {wanted.length === 0 ? (
              <p className="text-xs text-slate-500">Aucun avis de recherche enregistré.</p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {wanted.map((wn) => (
                  <div key={wn.id} className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {wn.notice_number} — {wn.suspect_name}
                      </div>
                      <div className="text-slate-500">
                        Danger : {wn.danger_level} · Statut : {wn.status}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void generateWantedPdf(wn, siteConfig, 'download')}
                      className="px-3 py-1.5 bg-[#0B192C] text-white rounded font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" /> PDF
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Seizures PDF */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#0B192C]" />
              Procès-verbaux de saisie ({seizures.length})
            </h2>
            {seizures.length === 0 ? (
              <p className="text-xs text-slate-500">Aucune saisie enregistrée.</p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {seizures.map((sz) => (
                  <div key={sz.id} className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {sz.file_number} — {sz.concerned_entity}
                      </div>
                      <div className="text-slate-500">
                        {sz.nature} · {sz.items.length} élément(s)
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void generateSeizurePdf(sz, siteConfig, 'download')}
                      className="px-3 py-1.5 bg-[#0B192C] text-white rounded font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" /> PDF
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Cases PDF */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#0B192C]" />
              Dossiers d’enquête accessibles ({cases.length})
            </h2>
            {cases.length === 0 ? (
              <p className="text-xs text-slate-500">Aucun dossier d’enquête accessible.</p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {cases.map((cs) => (
                  <div key={cs.id} className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {cs.case_number} — {cs.title}
                      </div>
                      <div className="text-slate-500">
                        {cs.status} · {cs.confidentiality_level}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void generateCasePdf(cs, siteConfig, { informants, seizures, wanted }, 'download')}
                      className="px-3 py-1.5 bg-[#0B192C] text-white rounded font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" /> PDF
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'templates' && canSupervise && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <div className="xl:col-span-7 bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
              {[
                { id: 'informant', label: 'Modèle Indicateur' },
                { id: 'wanted', label: 'Modèle Avis de recherche' },
                { id: 'seizure', label: 'Modèle Saisie' },
                { id: 'case', label: 'Modèle Dossier d’enquête' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setActiveTemplateId(t.id as 'informant' | 'wanted' | 'seizure' | 'case');
                    setPreviewBlobUrl(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                    activeTemplateId === t.id ? 'bg-[#0B192C] text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSaveTemplate} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Titre du document PDF</label>
                  <input
                    type="text"
                    required
                    value={currentTpl.documentTitle}
                    onChange={(e) => updateCurrentTpl({ documentTitle: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Badge classification</label>
                  <input
                    type="text"
                    value={currentTpl.classificationBadge}
                    onChange={(e) => updateCurrentTpl({ classificationBadge: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Ligne agence (en-tête supérieur)</label>
                <input
                  type="text"
                  value={currentTpl.agencyLine}
                  onChange={(e) => updateCurrentTpl({ agencyLine: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Sous-titre d’en-tête</label>
                <input
                  type="text"
                  value={currentTpl.headerSubtitle}
                  onChange={(e) => updateCurrentTpl({ headerSubtitle: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Couleur d’accentuation (Hex)</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={currentTpl.accentColor}
                      onChange={(e) => updateCurrentTpl({ accentColor: e.target.value })}
                      className="w-10 h-9 border border-slate-300 rounded cursor-pointer"
                    />
                    <input
                      type="text"
                      value={currentTpl.accentColor}
                      onChange={(e) => updateCurrentTpl({ accentColor: e.target.value })}
                      className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingLogo ? 'Téléversement...' : 'Changer le logo du PDF'}
                    <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Texte d’introduction</label>
                <textarea
                  rows={2}
                  value={currentTpl.introText}
                  onChange={(e) => updateCurrentTpl({ introText: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Pied de page officiel</label>
                <input
                  type="text"
                  value={currentTpl.footerText}
                  onChange={(e) => updateCurrentTpl({ footerText: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">Sections incluses & libellés</div>
                {currentTpl.sections.map((sec, idx) => (
                  <div key={sec.key} className="flex items-center gap-2 p-2 border border-slate-200 rounded-lg">
                    <input
                      type="checkbox"
                      checked={sec.enabled}
                      onChange={(e) =>
                        updateCurrentTpl({
                          sections: currentTpl.sections.map((s, i) =>
                            i === idx ? { ...s, enabled: e.target.checked } : s
                          ),
                        })
                      }
                    />
                    <input
                      type="text"
                      value={sec.label}
                      onChange={(e) =>
                        updateCurrentTpl({
                          sections: currentTpl.sections.map((s, i) =>
                            i === idx ? { ...s, label: e.target.value } : s
                          ),
                        })
                      }
                      className="flex-1 px-2.5 py-1 text-xs border border-slate-300 rounded"
                    />
                  </div>
                ))}
                <div className="flex gap-4 pt-1">
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={currentTpl.showPhotos}
                      onChange={(e) => updateCurrentTpl({ showPhotos: e.target.checked })}
                    />
                    Inclure les photographies
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={currentTpl.showCustomFields}
                      onChange={(e) => updateCurrentTpl({ showCustomFields: e.target.checked })}
                    />
                    Inclure les champs personnalisés
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => void previewSamplePdf()}
                  className="px-4 py-2 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
                >
                  <Eye className="w-4 h-4" />
                  Actualiser l’aperçu PDF
                </button>
                <div className="flex items-center gap-3">
                  {savedNotice && (
                    <span className="text-xs font-semibold text-emerald-700 flex items-center gap-1">
                      <Check className="w-4 h-4" /> Enregistré
                    </span>
                  )}
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-5 py-2 text-sm bg-[#0B192C] text-white font-semibold rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                  >
                    {saving ? 'Enregistrement...' : 'Sauvegarder le modèle'}
                  </button>
                </div>
              </div>
            </form>
          </div>

          <div className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <h3 className="text-sm font-bold text-slate-900">Aperçu PDF généré</h3>
              <button
                type="button"
                onClick={() => void previewSamplePdf()}
                className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                Générer l’aperçu
              </button>
            </div>
            {previewBlobUrl ? (
              <iframe src={previewBlobUrl} title="Aperçu PDF DOA" className="w-full h-[560px] rounded border border-slate-200" />
            ) : (
              <div className="h-[420px] flex flex-col items-center justify-center text-center bg-slate-50 border border-dashed border-slate-300 rounded-lg p-6 space-y-2">
                <FileText className="w-10 h-10 text-slate-400" />
                <div className="text-sm font-semibold text-slate-700">Aperçu en direct du modèle PDF</div>
                <p className="text-xs text-slate-500 max-w-xs">
                  Cliquez sur « Générer l’aperçu » pour visualiser le rendu PDF réel avec vos textes, couleurs et sections.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
