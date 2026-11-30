import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const DOA_ROOT_DIR = path.resolve(__dirname, '..');
export const DOA_DATA_DIR = path.join(DOA_ROOT_DIR, 'data');
export const DOA_UPLOADS_DIR = path.join(DOA_DATA_DIR, 'uploads');
export const DOA_BACKUPS_DIR = path.join(DOA_DATA_DIR, 'backups');
export const DOA_DB_PATH = process.env.DOA_DB_PATH
  ? path.resolve(process.env.DOA_DB_PATH)
  : path.join(DOA_DATA_DIR, 'doa.db');

fs.mkdirSync(DOA_DATA_DIR, { recursive: true });
fs.mkdirSync(DOA_UPLOADS_DIR, { recursive: true });
fs.mkdirSync(DOA_BACKUPS_DIR, { recursive: true });

function openDatabase(): Database.Database {
  const instance = new Database(DOA_DB_PATH);
  instance.pragma('journal_mode = WAL');
  instance.pragma('foreign_keys = ON');
  return instance;
}

export let db: Database.Database = openDatabase();

export function reopenDb(): void {
  try {
    db.close();
  } catch {
    // ignore if already closed
  }
  db = openDatabase();
}

export type PermissionLevel = 'agent' | 'supervisor' | 'co_director' | 'director' | 'staff';

export interface DbUser {
  id: number;
  username: string;
  password_hash: string;
  full_name: string;
  badge_number: string;
  sasp_rank: string;
  doa_role: string;
  duty_status: string;
  permission_level: PermissionLevel;
  avatar_url: string;
  must_change_password: number;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function logAudit(params: {
  actionType: string;
  targetType: string;
  targetLabel: string;
  details: string;
  authorId: number | null;
  authorName: string;
  authorRole: string;
}): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO audit_logs (action_type, target_type, target_label, details, author_id, author_name, author_role, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.actionType,
    params.targetType,
    params.targetLabel,
    params.details,
    params.authorId,
    params.authorName,
    params.authorRole,
    now
  );
}

export function logRecordHistory(params: {
  entityType: 'informant' | 'wanted' | 'seizure' | 'case' | 'map' | 'agent';
  entityId: number;
  actionType: string;
  authorName: string;
  details: string;
}): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO record_history (entity_type, entity_id, action_type, author_name, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(params.entityType, params.entityId, params.actionType, params.authorName, params.details, now);
}

export function getDefaultSiteConfig() {
  return {
    unitInfo: {
      unitName: 'Drug Observation Agency (DOA)',
      shortName: 'SASP DOA',
      sidebarSubtitle: 'Lutte Antidrogue',
      department: 'San Andreas State Police (SASP)',
      motto: 'Vigilance · Enquête · Interdiction',
      logoUrl: '/assets/aistudio/DOA_logo_GTA_V_419bb349.webp',
      loginHeadline: 'Drug Observation Agency',
      loginDescription:
        'Portail opérationnel centralisé de la division DOA : gestion des indicateurs, avis de recherche, saisies, dossiers d’enquête confidentiels, formations, tenues, véhicules, cartographie tactique et génération de rapports PDF.',
      missionStatement:
        'La Drug Observation Agency (DOA) est l’unité spécialisée du San Andreas State Police dédiée au renseignement criminel, au démantèlement des réseaux de stupéfiants, aux opérations d’infiltration, aux saisies d’avoirs illicites et à la conduite d’enquêtes judiciaires complexes sur l’ensemble de l’État.',
      footerNote: 'Accès restreint aux membres accrédités SASP DOA',
    },
    recruitment: {
      allowPublicRecruitment: true,
      intro:
        'La Drug Observation Agency (DOA) recrute des agents SASP rigoureux, discrets et analytiques pour renforcer ses cellules de renseignement, de surveillance, d’infiltration et d’enquêtes stupéfiants.',
      requirements: [
        'Être membre actif et titulaire du San Andreas State Police (grade Officer minimum recommandé).',
        'Disposer d’un dossier disciplinaire exemplaire et d’une discrétion irréprochable.',
        'Maîtriser les procédures de filature, de rédaction de rapports et de conservation des scellés.',
        'Faire preuve de sang-froid lors des opérations de surveillance prolongée et de terrain.',
      ],
      expectations: [
        'Respect strict du secret professionnel et de la confidentialité des dossiers d’enquête.',
        'Rédaction rigoureuse des fiches indicateurs, procès-verbaux de saisie et rapports PDF.',
        'Coordination fluide avec la supervision DOA, la direction et les unités SASP partenaires.',
        'Disponibilité régulière pour les opérations de renseignement, de saisie et d’interdiction.',
      ],
      stages: [
        {
          step: '01',
          title: 'Dépôt du dossier',
          desc: 'Remplissage du formulaire officiel DOA avec états de service et motivations.',
        },
        {
          step: '02',
          title: 'Étude par la supervision',
          desc: 'Analyse du dossier, vérification du parcours SASP et évaluation préliminaire.',
        },
        {
          step: '03',
          title: 'Entretien individuel',
          desc: 'Évaluation de la discrétion, des réflexes d’enquête et de l’analyse tactique.',
        },
        {
          step: '04',
          title: 'Période probatoire',
          desc: 'Intégration encadrée, formations initiales DOA et validation finale en unité.',
        },
      ],
    },
    dashboard: {
      welcomeTitle: 'Tableau de bord opérationnel DOA',
      welcomeSubtitle: 'Suivi en temps réel des opérations antidrogue, enquêtes et effectifs de la division.',
      showDutyBanner: true,
      showAnnouncements: true,
      showOnDutyAgents: true,
      showShortcuts: true,
      showRecentActivity: true,
      kpiCards: [
        { key: 'totalAgents', label: 'Agents DOA', subtitle: 'Effectif accrédité', visible: true, order: 1 },
        { key: 'onDutyCount', label: 'Agents en service', subtitle: 'Vacations actives', visible: true, order: 2 },
        { key: 'informantsCount', label: 'Indicateurs', subtitle: 'Sources enregistrées', visible: true, order: 3 },
        { key: 'wantedActiveCount', label: 'Avis de recherche actifs', subtitle: 'Mandats & recherches', visible: true, order: 4 },
        { key: 'seizuresCount', label: 'Saisies enregistrées', subtitle: 'Procès-verbaux de saisie', visible: true, order: 5 },
        { key: 'openCasesCount', label: 'Dossiers en cours', subtitle: 'Enquêtes actives', visible: true, order: 6 },
      ],
      shortcutIds: ['informants', 'wanted', 'seizures', 'cases', 'map', 'trainings', 'uniforms', 'vehicles'],
    },
    navigation: [
      { id: 'dashboard', group: 'ESPACE PRINCIPAL', label: 'Tableau de bord', pageTitle: 'Tableau de bord DOA', pageSubtitle: 'Vue d’ensemble opérationnelle de la Drug Observation Agency.', visible: true, order: 1 },
      { id: 'announcements', group: 'ESPACE PRINCIPAL', label: 'Annonces internes', pageTitle: 'Annonces internes & Notes de service', pageSubtitle: 'Communications officielles de la supervision et de la direction DOA.', visible: true, order: 2 },
      { id: 'regulations', group: 'ESPACE PRINCIPAL', label: 'Règlement DOA', pageTitle: 'Règlement et Doctrine DOA', pageSubtitle: 'Règlement intérieur organisé par chapitres, catégories et articles.', visible: true, order: 3 },
      { id: 'agents', group: 'UNITÉ DOA', label: 'Annuaire & Gestion agents', pageTitle: 'Annuaire & Gestion des agents DOA', pageSubtitle: 'Effectifs accrédités, intégration, matricules, grades SASP, fonctions DOA, statuts et heures de service.', visible: true, order: 4 },
      { id: 'duty-hours', group: 'UNITÉ DOA', label: 'Heures de service', pageTitle: 'Heures de service DOA', pageSubtitle: 'Pointage des vacations, classement et suivi du temps opérationnel.', visible: true, order: 5 },
      { id: 'trainings', group: 'UNITÉ DOA', label: 'Formations DOA', pageTitle: 'Centre de formation DOA', pageSubtitle: 'Modules pédagogiques, protocoles d’enquête, filature et documents intégrés.', visible: true, order: 6 },
      { id: 'uniforms', group: 'UNITÉ DOA', label: 'Tenues DOA', pageTitle: 'Tenues réglementaires DOA', pageSubtitle: 'Catalogue des tenues opérationnelles, civiles d’infiltration et conditions de port.', visible: true, order: 7 },
      { id: 'vehicles', group: 'UNITÉ DOA', label: 'Véhicules DOA', pageTitle: 'Parc véhicules DOA', pageSubtitle: 'Véhicules banalisés, de surveillance et d’intervention autorisés pour la division.', visible: true, order: 8 },
      { id: 'map', group: 'UNITÉ DOA', label: 'Carte interactive', pageTitle: 'Carte tactique DOA — San Andreas', pageSubtitle: 'Points d’intérêt, zones de surveillance, laboratoires et secteurs sensibles.', visible: true, order: 9 },
      { id: 'informants', group: 'OPÉRATIONS & ENQUÊTES', label: 'Registre des indicateurs', pageTitle: 'Registre des indicateurs', pageSubtitle: 'Fiches individuelles des sources, fiabilité, référents et renseignements communiqués.', visible: true, order: 10 },
      { id: 'wanted', group: 'OPÉRATIONS & ENQUÊTES', label: 'Avis de recherche', pageTitle: 'Registre des avis de recherche', pageSubtitle: 'Suspects recherchés, motifs, infractions, dangerosité et suivi opérationnel.', visible: true, order: 11 },
      { id: 'seizures', group: 'OPÉRATIONS & ENQUÊTES', label: 'Registre des saisies', pageTitle: 'Registre des saisies', pageSubtitle: 'Enregistrement détaillé des saisies, quantités, photographies et dossiers liés.', visible: true, order: 12 },
      { id: 'cases', group: 'OPÉRATIONS & ENQUÊTES', label: 'Dossiers d’enquête', pageTitle: 'Dossiers d’enquête DOA', pageSubtitle: 'Centralisation des enquêtes, chronologies, comptes rendus, pièces et confidentialité.', visible: true, order: 13 },
      { id: 'pdf-center', group: 'DOCUMENTS & OUTILS', label: 'Documents PDF', pageTitle: 'Centre de génération & Modèles PDF', pageSubtitle: 'Génération de fiches PDF prêtes pour Discord et personnalisation complète des modèles.', visible: true, order: 14 },
      { id: 'admin-applications', group: 'ADMINISTRATION', label: 'Gestion des candidatures', pageTitle: 'Gestion des candidatures DOA', pageSubtitle: 'Évaluation des dossiers candidats, notation /20, historique et intégration en unité.', visible: true, order: 15 },
      { id: 'admin-recruitment-form', group: 'ADMINISTRATION', label: 'Formulaire recrutement', pageTitle: 'Formulaire de recrutement DOA', pageSubtitle: 'Personnalisation des questions, types de champs et ordre du formulaire public.', visible: true, order: 16 },
      { id: 'admin-studio', group: 'ADMINISTRATION', label: 'Personnalisation du site', pageTitle: 'Personnalisation complète DOA', pageSubtitle: 'Modification des titres, rubriques, catégories, statuts, formulaires et tableaux.', visible: true, order: 17 },
      { id: 'admin-accounts', group: 'ADMINISTRATION', label: 'Comptes & Permissions', pageTitle: 'Comptes agents et permissions', pageSubtitle: 'Gestion des accès DOA et séparation stricte entre grade SASP et droits du portail.', visible: true, order: 18 },
      { id: 'admin-audit', group: 'ADMINISTRATION', label: 'Historique', pageTitle: 'Historique et traçabilité', pageSubtitle: 'Journal complet des créations, modifications, suppressions et changements de statut.', visible: true, order: 19 },
      { id: 'admin-backups', group: 'ADMINISTRATION', label: 'Sauvegardes & Export', pageTitle: 'Sauvegardes et restauration', pageSubtitle: 'Création de points de restauration SQLite, export JSON et restauration.', visible: true, order: 20 },
    ],
    categories: {
      informantStatuses: ['Actif', 'En veille', 'À vérifier', 'Compromis', 'Clôturé'],
      informantCategories: ['Source humaine régulière', 'Informateur occasionnel', 'Infiltré / Sous couverture', 'Témoin protégé', 'Intermédiaire'],
      wantedStatuses: ['Actif', 'En cours', 'Clôturé'],
      wantedDangerLevels: ['Faible', 'Modéré', 'Élevé', 'Critique'],
      seizureNatures: [
        'Stupéfiants',
        'Armes & Munitions',
        'Espèces / Argent illicite',
        'Matériel de fabrication / Laboratoire',
        'Véhicules saisis',
        'Documents & Supports numériques',
        'Mixte / Autre',
      ],
      caseStatuses: ['Nouveau', 'En cours', 'En attente', 'À compléter', 'Clôturé', 'Archivé'],
      caseConfidentialityLevels: ['Standard', 'Restreint', 'Confidentiel Direction', 'Top Secret'],
      announcementCategories: [
        'Annonce importante',
        'Note de service',
        'Directive Direction',
        'Alerte Stupéfiants',
        'Procédure opérationnelle',
        'Rappel administratif',
      ],
      regulationCategories: [
        'Déontologie',
        'Chaîne de commandement',
        'Indicateurs',
        'Saisies & Scellés',
        'Avis de recherche',
        'Enquêtes & Confidentialité',
        'Sanctions',
        'Général',
      ],
      trainingCategories: [
        'Renseignement & Sources',
        'Filature & Surveillance',
        'Infiltration',
        'Saisies & Scellés',
        'Procédure judiciaire',
        'Général',
      ],
      applicationStatuses: [
        'Nouvelle candidature',
        'En cours d’examen',
        'Entretien à prévoir',
        'Acceptée',
        'Refusée',
        'Liste d’attente',
      ],
      mapCategories: [
        { key: 'lab', label: 'Laboratoire / Production', icon: 'lab', colorClass: 'text-red-700', markerBg: 'bg-red-700' },
        { key: 'deal_zone', label: 'Point de deal / Trafic', icon: 'deal_zone', colorClass: 'text-amber-700', markerBg: 'bg-amber-700' },
        { key: 'stash', label: 'Planque / Entrepôt', icon: 'stash', colorClass: 'text-indigo-700', markerBg: 'bg-indigo-700' },
        { key: 'surveillance', label: 'Zone de surveillance', icon: 'surveillance', colorClass: 'text-blue-700', markerBg: 'bg-blue-700' },
        { key: 'seizure_site', label: 'Site de saisie', icon: 'seizure_site', colorClass: 'text-emerald-700', markerBg: 'bg-emerald-700' },
        { key: 'meeting', label: 'Point de contact', icon: 'meeting', colorClass: 'text-teal-700', markerBg: 'bg-teal-700' },
        { key: 'hq', label: 'Base / Rassemblement DOA', icon: 'hq', colorClass: 'text-slate-900', markerBg: 'bg-slate-900' },
        { key: 'other', label: 'Autre point', icon: 'other', colorClass: 'text-slate-700', markerBg: 'bg-slate-700' },
      ],
    },
    forms: {
      informant: {
        titleLabel: 'Fiche Indicateur DOA',
        fields: [
          { key: 'code_name', label: 'Nom de code / Alias', type: 'text', required: true, visible: true, showInTable: true, order: 1, isSystem: true, placeholder: 'Ex: SOURCE-ALPHA-04' },
          { key: 'full_name', label: 'Identité complète', type: 'text', required: true, visible: true, showInTable: true, order: 2, isSystem: true, placeholder: 'Nom et prénom (si connus)' },
          { key: 'contact_info', label: 'Coordonnées', type: 'text', required: false, visible: true, showInTable: false, order: 3, isSystem: true, placeholder: 'Téléphone, fréquence, secteur de rencontre...' },
          { key: 'category', label: 'Catégorie de source', type: 'select', required: false, visible: true, showInTable: false, order: 4, isSystem: true, options: ['Source humaine régulière', 'Informateur occasionnel', 'Infiltré / Sous couverture', 'Témoin protégé', 'Intermédiaire'] },
          { key: 'organization', label: 'Groupe ou organisation', type: 'text', required: false, visible: true, showInTable: true, order: 5, isSystem: true, placeholder: 'Organisation ou réseau fréquenté' },
          { key: 'role_in_org', label: 'Fonction ou rôle', type: 'text', required: false, visible: true, showInTable: false, order: 6, isSystem: true, placeholder: 'Rôle dans l’organisation' },
          { key: 'referent_agent', label: 'Agent référent', type: 'text', required: true, visible: true, showInTable: true, order: 7, isSystem: true, placeholder: 'Agent DOA en charge' },
          { key: 'reliability', label: 'Fiabilité (sur 5)', type: 'number', required: true, visible: true, showInTable: true, order: 8, isSystem: true },
          { key: 'status', label: 'Statut', type: 'select', required: true, visible: true, showInTable: true, order: 9, isSystem: true },
          { key: 'intel_summary', label: 'Informations communiquées', type: 'textarea', required: false, visible: true, showInTable: false, order: 10, isSystem: true, placeholder: 'Synthèse des renseignements fournis...' },
          { key: 'compensation', label: 'Rémunération ou arrangement éventuel', type: 'textarea', required: false, visible: true, showInTable: false, order: 11, isSystem: true, placeholder: 'Compensation financière, immunité, accord...' },
          { key: 'observations', label: 'Observations', type: 'textarea', required: false, visible: true, showInTable: false, order: 12, isSystem: true, placeholder: 'Précautions de contact, sécurité...' },
        ],
      },
      wanted: {
        titleLabel: 'Avis de recherche DOA',
        fields: [
          { key: 'notice_number', label: 'Numéro d’avis', type: 'text', required: true, visible: true, showInTable: true, order: 1, isSystem: true, placeholder: 'BOLO-DOA-2026-001' },
          { key: 'suspect_name', label: 'Identité du suspect', type: 'text', required: true, visible: true, showInTable: true, order: 2, isSystem: true, placeholder: 'Nom, prénom, surnom connu' },
          { key: 'physical_description', label: 'Description physique', type: 'textarea', required: true, visible: true, showInTable: false, order: 3, isSystem: true, placeholder: 'Taille, corpulence, signes distinctifs, tenue...' },
          { key: 'search_reason', label: 'Motif de recherche', type: 'textarea', required: true, visible: true, showInTable: true, order: 4, isSystem: true, placeholder: 'Motif principal du mandat / de la recherche...' },
          { key: 'offenses', label: 'Infractions reprochées', type: 'textarea', required: true, visible: true, showInTable: false, order: 5, isSystem: true, placeholder: 'Trafic de stupéfiants, association de malfaiteurs...' },
          { key: 'danger_level', label: 'Niveau de dangerosité', type: 'select', required: true, visible: true, showInTable: true, order: 6, isSystem: true },
          { key: 'last_known_location', label: 'Dernière localisation connue', type: 'text', required: false, visible: true, showInTable: true, order: 7, isSystem: true, placeholder: 'Quartier, rue, secteur...' },
          { key: 'vehicle_info', label: 'Véhicule éventuel', type: 'text', required: false, visible: true, showInTable: false, order: 8, isSystem: true, placeholder: 'Modèle, couleur, plaque d’immatriculation...' },
          { key: 'responsible_agent', label: 'Agent responsable', type: 'text', required: true, visible: true, showInTable: true, order: 9, isSystem: true },
          { key: 'status', label: 'Statut', type: 'select', required: true, visible: true, showInTable: true, order: 10, isSystem: true },
        ],
      },
      seizure: {
        titleLabel: 'Procès-verbal de saisie DOA',
        fields: [
          { key: 'file_number', label: 'Numéro de dossier / saisie', type: 'text', required: true, visible: true, showInTable: true, order: 1, isSystem: true, placeholder: 'SZ-DOA-2026-001' },
          { key: 'seizure_date', label: 'Date de la saisie', type: 'date', required: true, visible: true, showInTable: true, order: 2, isSystem: true },
          { key: 'responsible_agent', label: 'Agent responsable', type: 'text', required: true, visible: true, showInTable: true, order: 3, isSystem: true },
          { key: 'participating_agents', label: 'Agents participants', type: 'text', required: false, visible: true, showInTable: false, order: 4, isSystem: true },
          { key: 'location', label: 'Lieu de saisie', type: 'text', required: true, visible: true, showInTable: true, order: 5, isSystem: true },
          { key: 'concerned_entity', label: 'Personne ou organisation concernée', type: 'text', required: true, visible: true, showInTable: true, order: 6, isSystem: true },
          { key: 'nature', label: 'Nature de la saisie', type: 'select', required: true, visible: true, showInTable: true, order: 7, isSystem: true },
          { key: 'observations', label: 'Observations & scellés', type: 'textarea', required: false, visible: true, showInTable: false, order: 8, isSystem: true },
        ],
      },
      case: {
        titleLabel: 'Dossier d’enquête DOA',
        fields: [
          { key: 'case_number', label: 'Numéro de dossier', type: 'text', required: true, visible: true, showInTable: true, order: 1, isSystem: true, placeholder: 'DOA-2026-001' },
          { key: 'title', label: 'Intitulé du dossier', type: 'text', required: true, visible: true, showInTable: true, order: 2, isSystem: true },
          { key: 'opened_date', label: 'Date d’ouverture', type: 'date', required: true, visible: true, showInTable: true, order: 3, isSystem: true },
          { key: 'responsible_agent', label: 'Agent responsable', type: 'text', required: true, visible: true, showInTable: true, order: 4, isSystem: true },
          { key: 'participating_agents', label: 'Agents participants', type: 'text', required: false, visible: true, showInTable: false, order: 5, isSystem: true },
          { key: 'concerned_persons', label: 'Personnes concernées', type: 'textarea', required: false, visible: true, showInTable: false, order: 6, isSystem: true },
          { key: 'concerned_organizations', label: 'Organisations concernées', type: 'text', required: false, visible: true, showInTable: true, order: 7, isSystem: true },
          { key: 'status', label: 'Statut', type: 'select', required: true, visible: true, showInTable: true, order: 8, isSystem: true },
          { key: 'confidentiality_level', label: 'Confidentialité', type: 'select', required: true, visible: true, showInTable: true, order: 9, isSystem: true },
          { key: 'summary', label: 'Résumé de l’enquête', type: 'textarea', required: true, visible: true, showInTable: false, order: 10, isSystem: true },
          { key: 'gathered_intel', label: 'Informations recueillies', type: 'textarea', required: false, visible: true, showInTable: false, order: 11, isSystem: true },
          { key: 'conclusion', label: 'Conclusion', type: 'textarea', required: false, visible: true, showInTable: false, order: 12, isSystem: true },
        ],
      },
    },
    pdfTemplates: {
      informant: {
        id: 'informant',
        templateName: 'Modèle PDF — Fiche Indicateur',
        agencyLine: 'SAN ANDREAS STATE POLICE — DRUG OBSERVATION AGENCY (DOA)',
        documentTitle: 'FICHE DE RENSEIGNEMENT INDICATEUR',
        headerSubtitle: 'Document opérationnel confidentiel — Traitement des sources humaines',
        classificationBadge: 'CONFIDENTIEL DOA',
        logoUrl: '/assets/aistudio/DOA_logo_GTA_V_419bb349.webp',
        accentColor: '#0B192C',
        introText: 'Fiche d’identification et de suivi d’indicateur établie par la Drug Observation Agency.',
        footerText: 'SASP DOA · Document généré pour archivage et transmission interne sécurisée (Discord DOA)',
        showPhotos: true,
        showCustomFields: true,
        sections: [
          { key: 'identity', label: '1. Identification & Rattachement', enabled: true },
          { key: 'reliability', label: '2. Référent, Fiabilité & Statut', enabled: true },
          { key: 'intel', label: '3. Informations communiquées', enabled: true },
          { key: 'compensation', label: '4. Rémunération / Arrangement & Observations', enabled: true },
        ],
      },
      wanted: {
        id: 'wanted',
        templateName: 'Modèle PDF — Avis de recherche',
        agencyLine: 'SAN ANDREAS STATE POLICE — DRUG OBSERVATION AGENCY (DOA)',
        documentTitle: 'AVIS DE RECHERCHE OFFICIEL',
        headerSubtitle: 'Diffusion opérationnelle — Division Stupéfiants & Renseignement',
        classificationBadge: 'DIFFUSION SASP / DOA',
        logoUrl: '/assets/aistudio/DOA_logo_GTA_V_419bb349.webp',
        accentColor: '#991B1B',
        introText: 'Toute unité repérant l’individu ci-dessous doit appliquer les consignes de sécurité liées au niveau de dangerosité indiqué.',
        footerText: 'SASP DOA · Avis de recherche officiel — Publication manuelle Discord autorisée',
        showPhotos: true,
        showCustomFields: true,
        sections: [
          { key: 'suspect', label: '1. Identité & Signalement du suspect', enabled: true },
          { key: 'offenses', label: '2. Motif de recherche & Infractions reprochées', enabled: true },
          { key: 'tracking', label: '3. Localisation, Véhicule & Suivi', enabled: true },
        ],
      },
      seizure: {
        id: 'seizure',
        templateName: 'Modèle PDF — Fiche de saisie',
        agencyLine: 'SAN ANDREAS STATE POLICE — DRUG OBSERVATION AGENCY (DOA)',
        documentTitle: 'PROCÈS-VERBAL DE SAISIE',
        headerSubtitle: 'Inventaire des produits stupéfiants, avoirs et matériels placés sous scellés',
        classificationBadge: 'PROCÉDURE DOA',
        logoUrl: '/assets/aistudio/DOA_logo_GTA_V_419bb349.webp',
        accentColor: '#0B192C',
        introText: 'Inventaire officiel des éléments appréhendés lors de l’opération mentionnée ci-après.',
        footerText: 'SASP DOA · Procès-verbal de saisie — À déposer dans le salon Discord approprié',
        showPhotos: true,
        showCustomFields: true,
        sections: [
          { key: 'context', label: '1. Contexte & Intervenants', enabled: true },
          { key: 'items', label: '2. Détail des éléments saisis et quantités', enabled: true },
          { key: 'observations', label: '3. Observations & Dossier associé', enabled: true },
        ],
      },
      case: {
        id: 'case',
        templateName: 'Modèle PDF — Dossier d’enquête',
        agencyLine: 'SAN ANDREAS STATE POLICE — DRUG OBSERVATION AGENCY (DOA)',
        documentTitle: 'DOSSIER D’ENQUÊTE JUDICIAIRE',
        headerSubtitle: 'Synthèse complète des investigations, pièces et éléments associés',
        classificationBadge: 'ENQUÊTE DOA',
        logoUrl: '/assets/aistudio/DOA_logo_GTA_V_419bb349.webp',
        accentColor: '#0B192C',
        introText: 'Dossier centralisé regroupant les investigations, chronologie, comptes rendus et pièces de procédure.',
        footerText: 'SASP DOA · Dossier d’enquête — Respecter impérativement le niveau de confidentialité',
        showPhotos: true,
        showCustomFields: true,
        sections: [
          { key: 'overview', label: '1. Identification & Cibles de l’enquête', enabled: true },
          { key: 'summary', label: '2. Résumé & Informations recueillies', enabled: true },
          { key: 'timeline', label: '3. Chronologie des faits', enabled: true },
          { key: 'reports', label: '4. Comptes rendus d’enquête', enabled: true },
          { key: 'links', label: '5. Indicateurs, Saisies & Avis associés', enabled: true },
          { key: 'conclusion', label: '6. Conclusion du dossier', enabled: true },
        ],
      },
    },
  };
}

export function initDoaDb(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      badge_number TEXT NOT NULL,
      sasp_rank TEXT NOT NULL,
      doa_role TEXT NOT NULL DEFAULT '',
      duty_status TEXT NOT NULL DEFAULT 'Hors service',
      permission_level TEXT NOT NULL CHECK(permission_level IN ('agent', 'supervisor', 'co_director', 'director', 'staff')),
      avatar_url TEXT NOT NULL DEFAULT '',
      must_change_password INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS duty_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      start_time TEXT NOT NULL,
      end_time TEXT,
      duration_seconds INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS duty_corrections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      duty_log_id INTEGER NOT NULL REFERENCES duty_logs(id) ON DELETE CASCADE,
      target_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      corrected_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      corrected_by_name TEXT NOT NULL,
      old_start_time TEXT NOT NULL,
      old_end_time TEXT,
      old_duration_seconds INTEGER NOT NULL,
      new_start_time TEXT NOT NULL,
      new_end_time TEXT,
      new_duration_seconds INTEGER NOT NULL,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS site_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_by_name TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS custom_pages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Général',
      content TEXT NOT NULL DEFAULT '',
      embed_url TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_visible INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS regulation_sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      section_type TEXT NOT NULL DEFAULT 'regulation',
      subtitle TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      embed_url TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_by_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS regulation_chapters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      section_id INTEGER NOT NULL REFERENCES regulation_sections(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT '',
      subtitle TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_by_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS regulation_articles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chapter_id INTEGER NOT NULL REFERENCES regulation_chapters(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      embed_url TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_by_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS regulation_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      section_id INTEGER REFERENCES regulation_sections(id) ON DELETE SET NULL,
      action_type TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_label TEXT NOT NULL,
      details TEXT NOT NULL,
      author_id INTEGER,
      author_name TEXT NOT NULL,
      author_role TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS map_locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      icon TEXT NOT NULL,
      pos_x REAL NOT NULL,
      pos_y REAL NOT NULL,
      description TEXT NOT NULL,
      sector TEXT NOT NULL DEFAULT '',
      risk_level TEXT NOT NULL DEFAULT '',
      instructions TEXT NOT NULL DEFAULT '',
      additional_info TEXT NOT NULL DEFAULT '',
      images TEXT NOT NULL DEFAULT '[]',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS informants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code_name TEXT NOT NULL,
      full_name TEXT NOT NULL,
      contact_info TEXT NOT NULL DEFAULT '',
      photo_url TEXT NOT NULL DEFAULT '',
      organization TEXT NOT NULL DEFAULT '',
      role_in_org TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Source humaine régulière',
      referent_agent TEXT NOT NULL,
      reliability INTEGER NOT NULL DEFAULT 3,
      status TEXT NOT NULL DEFAULT 'Actif',
      intel_summary TEXT NOT NULL DEFAULT '',
      compensation TEXT NOT NULL DEFAULT '',
      observations TEXT NOT NULL DEFAULT '',
      custom_fields TEXT NOT NULL DEFAULT '{}',
      created_by TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wanted_notices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      notice_number TEXT NOT NULL,
      suspect_name TEXT NOT NULL,
      photo_url TEXT NOT NULL DEFAULT '',
      physical_description TEXT NOT NULL DEFAULT '',
      search_reason TEXT NOT NULL DEFAULT '',
      offenses TEXT NOT NULL DEFAULT '',
      danger_level TEXT NOT NULL DEFAULT 'Modéré',
      last_known_location TEXT NOT NULL DEFAULT '',
      vehicle_info TEXT NOT NULL DEFAULT '',
      responsible_agent TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Actif',
      custom_fields TEXT NOT NULL DEFAULT '{}',
      created_by TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS seizures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      file_number TEXT NOT NULL,
      seizure_date TEXT NOT NULL,
      responsible_agent TEXT NOT NULL,
      participating_agents TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL,
      concerned_entity TEXT NOT NULL,
      nature TEXT NOT NULL DEFAULT 'Stupéfiants',
      items TEXT NOT NULL DEFAULT '[]',
      photos TEXT NOT NULL DEFAULT '[]',
      observations TEXT NOT NULL DEFAULT '',
      associated_case_id INTEGER,
      associated_case_ref TEXT NOT NULL DEFAULT '',
      custom_fields TEXT NOT NULL DEFAULT '{}',
      created_by TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS investigation_cases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_number TEXT NOT NULL,
      title TEXT NOT NULL,
      opened_date TEXT NOT NULL,
      responsible_agent TEXT NOT NULL,
      participating_agents TEXT NOT NULL DEFAULT '',
      concerned_persons TEXT NOT NULL DEFAULT '',
      concerned_organizations TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      timeline TEXT NOT NULL DEFAULT '[]',
      gathered_intel TEXT NOT NULL DEFAULT '',
      reports TEXT NOT NULL DEFAULT '[]',
      photos TEXT NOT NULL DEFAULT '[]',
      documents TEXT NOT NULL DEFAULT '[]',
      linked_informant_ids TEXT NOT NULL DEFAULT '[]',
      linked_seizure_ids TEXT NOT NULL DEFAULT '[]',
      linked_wanted_ids TEXT NOT NULL DEFAULT '[]',
      conclusion TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Nouveau',
      confidentiality_level TEXT NOT NULL DEFAULT 'Standard',
      allowed_user_ids TEXT NOT NULL DEFAULT '[]',
      custom_fields TEXT NOT NULL DEFAULT '{}',
      created_by_id INTEGER,
      created_by TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      content TEXT NOT NULL,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      author_name TEXT NOT NULL,
      author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS record_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id INTEGER NOT NULL,
      action_type TEXT NOT NULL,
      author_name TEXT NOT NULL,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS trainings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      short_description TEXT NOT NULL,
      objectives TEXT NOT NULL DEFAULT '',
      prerequisites TEXT NOT NULL DEFAULT '',
      detailed_flow TEXT NOT NULL DEFAULT '',
      steps TEXT NOT NULL DEFAULT '[]',
      instructions TEXT NOT NULL DEFAULT '',
      evaluation_criteria TEXT NOT NULL DEFAULT '',
      locations_text TEXT NOT NULL DEFAULT '',
      google_docs_url TEXT NOT NULL DEFAULT '',
      resources TEXT NOT NULL DEFAULT '[]',
      images TEXT NOT NULL DEFAULT '[]',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS uniforms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      image_url TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL,
      usage_conditions TEXT NOT NULL DEFAULT '',
      situations TEXT NOT NULL DEFAULT '',
      additional_info TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vehicles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      authorized_rank TEXT NOT NULL,
      images TEXT NOT NULL DEFAULT '[]',
      description TEXT NOT NULL,
      restrictions TEXT NOT NULL DEFAULT '',
      additional_info TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS recruitment_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question_text TEXT NOT NULL,
      question_type TEXT NOT NULL CHECK(question_type IN ('short_text', 'long_text', 'multiple_choice')),
      options TEXT NOT NULL DEFAULT '[]',
      is_required INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      system_key TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      candidate_name TEXT NOT NULL,
      badge_number TEXT NOT NULL,
      current_rank TEXT NOT NULL,
      answers TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Nouvelle candidature',
      score INTEGER,
      internal_comment TEXT NOT NULL DEFAULT '',
      observations TEXT NOT NULL DEFAULT '',
      strengths TEXT NOT NULL DEFAULT '',
      weaknesses TEXT NOT NULL DEFAULT '',
      is_archived INTEGER NOT NULL DEFAULT 0,
      submitted_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS application_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
      old_status TEXT NOT NULL,
      new_status TEXT NOT NULL,
      author_name TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action_type TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_label TEXT NOT NULL,
      details TEXT NOT NULL,
      author_id INTEGER,
      author_name TEXT NOT NULL,
      author_role TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  seedInitialDoaContent();
}

function seedInitialDoaContent(): void {
  const now = new Date().toISOString();

  const configCount = (db.prepare('SELECT COUNT(*) as c FROM site_config').get() as { c: number }).c;
  if (configCount === 0) {
    db.prepare('INSERT INTO site_config (key, value, updated_by_name, updated_at) VALUES (?, ?, ?, ?)').run(
      'main',
      JSON.stringify(getDefaultSiteConfig()),
      'Système DOA',
      now
    );
  }

  const regCount = (db.prepare('SELECT COUNT(*) as c FROM regulation_sections').get() as { c: number }).c;
  if (regCount === 0) {
    const insertSection = db.prepare(`
      INSERT INTO regulation_sections (
        slug, title, section_type, subtitle, description, embed_url, sort_order, updated_by_name, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertChapter = db.prepare(`
      INSERT INTO regulation_chapters (
        section_id, title, category, subtitle, description, sort_order, updated_by_name, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertArticle = db.prepare(`
      INSERT INTO regulation_articles (
        chapter_id, title, subtitle, category, content, embed_url, sort_order, updated_by_name, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const seedAuthor = 'Direction SASP DOA';
    const secInfo = insertSection.run(
      'reglement-doa',
      'Règlement intérieur DOA',
      'regulation',
      'Cadre légal, déontologie et procédures opérationnelles de la Drug Observation Agency',
      'Ensemble des règles officielles régissant l’activité des agents, le traitement des sources humaines, les saisies, les avis de recherche et la confidentialité des enquêtes au sein de la DOA.',
      '',
      1,
      seedAuthor,
      now,
      now
    );
    const regSectionId = Number(secInfo.lastInsertRowid);

    const chapters = [
      {
        title: 'Déontologie et conduite des agents DOA',
        category: 'Déontologie',
        subtitle: 'Intégrité, discrétion et exemplarité en enquête',
        description: 'Principes moraux et professionnels applicables à tout agent accrédité DOA.',
        articles: [
          {
            title: 'Secret professionnel et discrétion opérationnelle',
            subtitle: 'Protection des opérations en cours',
            category: 'Déontologie',
            content:
              'Les investigations conduites par la Drug Observation Agency reposent sur la confidentialité absolue.\n\n### Règles impératives\n- Ne jamais divulguer d’informations issues des dossiers d’enquête à des personnes non habilitées.\n- Protéger en toutes circonstances l’identité réelle des indicateurs et des agents sous couverture.\n- Toute fuite d’information avérée entraîne une suspension immédiate et un renvoi devant l’État-major SASP.',
          },
        ],
      },
      {
        title: 'Chaîne de commandement et habilitations',
        category: 'Chaîne de commandement',
        subtitle: 'Hiérarchie DOA et séparation des grades SASP',
        description: 'Organisation des responsabilités au sein de la division antidrogue.',
        articles: [
          {
            title: 'Niveaux hiérarchiques et autorité',
            subtitle: 'Gouvernance interne',
            category: 'Chaîne de commandement',
            content:
              'La hiérarchie du portail DOA distingue strictement le grade SASP des habilitations administratives :\n\n1. **État-major SASP** : Gouvernance complète, gestion des comptes, permissions et sauvegardes.\n2. **Directeur DOA & CO Directeur DOA** : Direction stratégique, validation des enquêtes sensibles et accès aux dossiers restreints.\n3. **Superviseur DOA** : Encadrement opérationnel, gestion des registres, du règlement, des formulaires et des modèles PDF.\n4. **Agent DOA** : Consultation des directives, conduite des opérations autorisées, rédaction des fiches et génération PDF.',
          },
        ],
      },
      {
        title: 'Gestion et protection des indicateurs',
        category: 'Indicateurs',
        subtitle: 'Recrutement, suivi et évaluation des sources',
        description: 'Protocole applicable à toute source humaine enregistrée au registre DOA.',
        articles: [
          {
            title: 'Enregistrement et évaluation de la fiabilité',
            subtitle: 'Traçabilité des renseignements',
            category: 'Indicateurs',
            content:
              '- Chaque source doit disposer d’un **nom de code** unique et d’un **agent référent** désigné.\n- La note de fiabilité sur 5 doit être réévaluée après chaque renseignement vérifié sur le terrain.\n- Tout arrangement ou rémunération doit être consigné dans la fiche de l’indicateur et validé par la supervision DOA.',
          },
        ],
      },
      {
        title: 'Saisies, scellés et avis de recherche',
        category: 'Saisies & Scellés',
        subtitle: 'Traçabilité des preuves et diffusion des recherches',
        description: 'Procédures d’enregistrement des scellés et d’émission des avis de recherche.',
        articles: [
          {
            title: 'Inventaire des saisies et génération PDF',
            subtitle: 'Chaîne de conservation et transmission Discord',
            category: 'Saisies & Scellés',
            content:
              'Toute saisie de stupéfiants, d’armes, d’argent ou de matériel doit faire l’objet d’une fiche détaillée le jour même.\n\n### Procédure standard\n1. Renseigner tous les éléments saisis avec leurs quantités exactes.\n2. Joindre les photographies des scellés et associer le dossier d’enquête si existant.\n3. Générer et télécharger le **PDF officiel** puis le publier dans le salon Discord dédié.',
          },
        ],
      },
      {
        title: 'Confidentialité des dossiers d’enquête',
        category: 'Enquêtes & Confidentialité',
        subtitle: 'Niveaux de classification et accès restreints',
        description: 'Gestion des habilitations par dossier judiciaire.',
        articles: [
          {
            title: 'Classification des dossiers',
            subtitle: 'Standard, Restreint, Confidentiel Direction, Top Secret',
            category: 'Enquêtes & Confidentialité',
            content:
              '- **Standard** : Accessible à l’ensemble des agents DOA actifs.\n- **Restreint** : Accessible uniquement à la supervision et aux agents nominativement habilités.\n- **Confidentiel Direction** : Réservé à la direction DOA, à l’État-major SASP et aux enquêteurs désignés.\n- **Top Secret** : Accès strictement verrouillé aux personnes nommément autorisées par le Directeur DOA ou l’État-major.',
          },
        ],
      },
    ];

    chapters.forEach((ch, chIdx) => {
      const chInfo = insertChapter.run(
        regSectionId,
        ch.title,
        ch.category,
        ch.subtitle,
        ch.description,
        chIdx + 1,
        seedAuthor,
        now,
        now
      );
      const chapterId = Number(chInfo.lastInsertRowid);
      ch.articles.forEach((art, artIdx) => {
        insertArticle.run(
          chapterId,
          art.title,
          art.subtitle,
          art.category,
          art.content,
          '',
          artIdx + 1,
          seedAuthor,
          now,
          now
        );
      });
    });

    const presSecInfo = insertSection.run(
      'doctrine-doa',
      'Doctrine & Missions DOA',
      'presentation',
      'Présentation officielle de la Drug Observation Agency',
      'Mission, organisation interne et protocoles d’engagement de l’unité antidrogue du San Andreas State Police.',
      '',
      2,
      seedAuthor,
      now,
      now
    );
    const presId = Number(presSecInfo.lastInsertRowid);
    const chP = insertChapter.run(
      presId,
      'Missions fondamentales de la DOA',
      'Général',
      'Renseignement, surveillance et démantèlement',
      'Axes prioritaires d’intervention de la division.',
      1,
      seedAuthor,
      now,
      now
    );
    insertArticle.run(
      Number(chP.lastInsertRowid),
      'Lutte contre le trafic de stupéfiants',
      'Vigilance · Enquête · Interdiction',
      'Général',
      'La DOA centralise le renseignement antidrogue sur tout le territoire de San Andreas : identification des laboratoires, suivi des filières d’approvisionnement, opérations de saisie et constitution des dossiers judiciaires.',
      '',
      1,
      seedAuthor,
      now,
      now
    );

    db.prepare(`
      INSERT INTO regulation_history (
        section_id, action_type, target_type, target_label, details, author_id, author_name, author_role, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      regSectionId,
      'Initialisation',
      'Section',
      'Règlement intérieur DOA',
      'Initialisation du règlement DOA structuré par chapitres et catégories.',
      null,
      seedAuthor,
      'staff',
      now
    );
  }

  const uniformsCount = (db.prepare('SELECT COUNT(*) as c FROM uniforms').get() as { c: number }).c;
  if (uniformsCount === 0) {
    const insertUniform = db.prepare(`
      INSERT INTO uniforms (name, image_url, description, usage_conditions, situations, additional_info, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertUniform.run(
      'Tenue de service DOA — Enquête & Patrouille',
      '',
      'Tenue opérationnelle standard composée d’un polo tactique sombre, pantalon cargo bleu nuit, ceinturon SASP complet et gilet pare-balles léger identifiable DOA.',
      'Port autorisé pour tout agent DOA accrédité lors des vacations courantes, perquisitions annoncées et opérations de saisie.',
      'Patrouilles ciblées, interpellation de suspects, perquisitions et escortes de scellés.',
      'Insigne DOA et plaque SASP visibles sur la poitrine.',
      now,
      now
    );
    insertUniform.run(
      'Tenue civile d’observation & filature',
      '',
      'Tenue civile discrète sans marquage apparent permettant d’observer les points de deal et de conduire des filatures prolongées sans éveiller les soupçons.',
      'Autorisée dès le grade d’Agent DOA lors des missions de renseignement validées.',
      'Surveillance statique, prise de contact avec un indicateur, filature de convoi suspect.',
      'Plaque SASP dissimulée à présenter impérativement avant toute interpellation.',
      now,
      now
    );
  }

  const vehiclesCount = (db.prepare('SELECT COUNT(*) as c FROM vehicles').get() as { c: number }).c;
  if (vehiclesCount === 0) {
    const insertVehicle = db.prepare(`
      INSERT INTO vehicles (name, authorized_rank, images, description, restrictions, additional_info, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertVehicle.run(
      'Berline banalisée DOA (Unmarked Cruiser)',
      'Agent DOA titulaire',
      '[]',
      'Véhicule d’observation et de filature équipé de gyrophares dissimulés, radio cryptée et coffre sécurisé pour le transport provisoire des scellés.',
      'Gyrophare et sirène réservés exclusivement aux interpellations ou urgences opérationnelles.',
      'Couleurs sobres obligatoires (noir, gris anthracite, bleu nuit).',
      now,
      now
    );
    insertVehicle.run(
      'SUV d’intervention & transport de saisies',
      'Agent DOA / Superviseur DOA',
      '[]',
      'Véhicule tout-terrain banalisé ou sérigraphié SASP DOA conçu pour les secteurs ruraux (Blaine County, Paleto Bay) et l’évacuation des saisies volumineuses.',
      'Utilisation en binôme minimum lors des approches de laboratoires clandestins.',
      'Dotation embarquée : kit prélèvement stupéfiants, sacs scellés et appareil photo.',
      now,
      now
    );
  }

  const trainingsCount = (db.prepare('SELECT COUNT(*) as c FROM trainings').get() as { c: number }).c;
  if (trainingsCount === 0) {
    db.prepare(`
      INSERT INTO trainings (
        title, category, short_description, objectives, prerequisites, detailed_flow,
        steps, instructions, evaluation_criteria, locations_text, google_docs_url,
        resources, images, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'Module 01 — Gestion des indicateurs & Filature discrète',
      'Renseignement & Sources',
      'Protocole d’approche, d’évaluation de la fiabilité et de sécurisation des sources humaines DOA.',
      'Former les nouveaux agents DOA à recruter, vérifier et protéger un indicateur tout en maintenant une discrétion absolue sur le terrain.',
      'Être agent SASP titulaire intégré en période probatoire DOA.',
      '1. Briefing théorique sur le cloisonnement.\n2. Exercice pratique de rencontre sécurisée avec une source.\n3. Débriefing et rédaction de la fiche indicateur + PDF.',
      JSON.stringify([
        'Vérifier les contre-surveillances avant tout rendez-vous',
        'Attribuer un nom de code unique sans jamais exposer l’identité civile',
        'Évaluer la fiabilité /5 à partir d’éléments recoupés',
        'Consigner tout arrangement financier ou judiciaire avec accord supervision',
      ]),
      'Ne jamais noter de coordonnées personnelles non chiffrées dans un canal public. Toujours prévenir un binôme ou un superviseur avant une rencontre isolée.',
      'Respect de la sécurité de l’agent et de la source, exactitude du compte rendu et conformité du dossier PDF.',
      'Zone portuaire de Los Santos · Secteurs ruraux de Blaine County',
      '',
      '[]',
      '[]',
      seedAuthor,
      now,
      now
    );
  }

  const questionsCount = (db.prepare('SELECT COUNT(*) as c FROM recruitment_questions').get() as { c: number }).c;
  if (questionsCount === 0) {
    const insertQ = db.prepare(`
      INSERT INTO recruitment_questions (question_text, question_type, options, is_required, is_active, sort_order, system_key)
      VALUES (?, ?, ?, ?, 1, ?, ?)
    `);
    insertQ.run('Nom et prénom (Identité SASP)', 'short_text', '[]', 1, 1, 'full_name');
    insertQ.run('Matricule SASP', 'short_text', '[]', 1, 2, 'badge_number');
    insertQ.run(
      'Grade actuel au sein du SASP',
      'multiple_choice',
      JSON.stringify(['Trooper', 'Officer', 'SLO', 'Sergent', 'Lieutenant', 'Capitaine', 'Commandant']),
      1,
      3,
      'sasp_rank'
    );
    insertQ.run(
      'Pourquoi souhaitez-vous intégrer la Drug Observation Agency (DOA) ?',
      'long_text',
      '[]',
      1,
      4,
      ''
    );
    insertQ.run(
      'Décrivez votre expérience en enquête, filature ou rédaction de dossiers judiciaires.',
      'long_text',
      '[]',
      1,
      5,
      ''
    );
    insertQ.run(
      'Mise en situation : Vous repérez un véhicule suspect sortant d’un entrepôt suspecté de produire des stupéfiants, mais vous êtes seul en surveillance civile. Quelle est votre réaction immédiate ?',
      'long_text',
      '[]',
      1,
      6,
      ''
    );
  }
}
