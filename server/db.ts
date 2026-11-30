import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'metro.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export type PermissionLevel = 'agent' | 'supervisor' | 'commander' | 'staff';

export interface DbUser {
  id: number;
  username: string;
  password_hash: string;
  full_name: string;
  badge_number: string;
  sasp_rank: string;
  metro_role: string;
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

export function initDb(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      badge_number TEXT NOT NULL,
      sasp_rank TEXT NOT NULL,
      metro_role TEXT NOT NULL DEFAULT '',
      permission_level TEXT NOT NULL CHECK(permission_level IN ('agent', 'supervisor', 'commander', 'staff')),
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

    CREATE TABLE IF NOT EXISTS map_locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      icon TEXT NOT NULL,
      pos_x REAL NOT NULL,
      pos_y REAL NOT NULL,
      description TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT '',
      instructions TEXT NOT NULL DEFAULT '',
      trainings_available TEXT NOT NULL DEFAULT '',
      additional_info TEXT NOT NULL DEFAULT '',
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

    CREATE TABLE IF NOT EXISTS equipment (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Tactique',
      image_url TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT '',
      usage_conditions TEXT NOT NULL DEFAULT '',
      restrictions TEXT NOT NULL DEFAULT '',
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

    CREATE TABLE IF NOT EXISTS unit_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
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

    CREATE TABLE IF NOT EXISTS info_sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      section_type TEXT NOT NULL DEFAULT 'custom' CHECK(section_type IN ('regulation', 'presentation', 'custom')),
      subtitle TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      embed_url TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_by_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS info_chapters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      section_id INTEGER NOT NULL REFERENCES info_sections(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT '',
      subtitle TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_by_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS info_articles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chapter_id INTEGER NOT NULL REFERENCES info_chapters(id) ON DELETE CASCADE,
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

    CREATE TABLE IF NOT EXISTS info_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      section_id INTEGER REFERENCES info_sections(id) ON DELETE SET NULL,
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

  seedInitialContent();
}

function seedInitialContent(): void {
  const now = new Date().toISOString();

  // Seed unit_settings if empty
  const settingsCount = (db.prepare('SELECT COUNT(*) as c FROM unit_settings').get() as { c: number }).c;
  if (settingsCount === 0) {
    const generalInfo = {
      unitName: 'Métropolitaine Unité d’Intervention (METRO)',
      department: 'San Andreas State Police (SASP)',
      motto: 'Can Do, Will Do',
      missionStatement:
        "La Métropolitaine Unité d'Intervention (METRO) est l'unité spécialisée d'élite du San Andreas State Police dédiée aux opérations à haut risque, à la neutralisation de menaces armées, aux libérations d'otages, aux mandats d'arrêt critiques et au soutien tactique des patrouilles sur l'ensemble de l'État de San Andreas.",
      commandStructure: [
        { title: 'État-major SASP', role: 'Supervision stratégique, gouvernance des accès et validation des directives générales.' },
        { title: 'Commandant METRO', role: 'Direction opérationnelle de l’unité, validation des promotions internes et des recrutements.' },
        { title: 'Superviseurs METRO', role: 'Encadrement sur le terrain, conduite des formations, gestion du matériel et évaluation des candidats.' },
        { title: 'Agents METRO (Opérateurs)', role: 'Exécution des missions tactiques, patrouilles spécialisées et maintien de la qualification opérationnelle.' },
      ],
      radioProtocols: [
        { code: 'Code 10-99', meaning: 'Urgence critique — Déploiement immédiat METRO demandé sur zone.' },
        { code: 'Code Red', meaning: 'Menace létale confirmée — Ouverture de périmètre tactique et verrouillage des axes.' },
        { code: 'METRO-Actual', meaning: 'Indicatif du leader tactique commandant l’intervention en cours.' },
        { code: 'Signal 100', meaning: 'Silence radio prioritaire — Fréquence réservée aux opérateurs en assaut.' },
      ],
      recruitmentPresentation: {
        intro:
          "Intégrer la Métropolitaine Unité d'Intervention (METRO) exige rigueur, sang-froid et exemplarité. Nos opérateurs interviennent là où les patrouilles conventionnelles atteignent leurs limites opérationnelles.",
        requirements: [
          'Être membre du San Andreas State Police (SASP).',
          'Posséder au minimum le grade d’Officer II.',
          'Faire preuve d’un comportement exemplaire au sein du SASP.',
          'Faire preuve de sérieux, de professionnalisme et de discipline.',
          'Démontrer une bonne connaissance des procédures et du fonctionnement du service.',
          'Être motivé et disponible pour s’investir dans l’unité.',
          'Faire preuve d’un bon esprit d’équipe et d’une capacité à travailler sous pression.',
        ],
        expectations: [
          'Respect strict de la chaîne de commandement et des consignes de sécurité.',
          'Maîtrise de l’armement réglementaire, des protocoles CQB et de la désescalade.',
          'Esprit de cohésion, discrétion opérationnelle et exemplarité envers les citoyens et collègues.',
        ],
        stages: [
          {
            step: '01',
            title: 'Dépôt du dossier',
            desc: 'Le candidat remplit et transmet son dossier de candidature via le formulaire disponible sur le site.',
          },
          {
            step: '02',
            title: 'Analyse du dossier',
            desc: 'La supervision METRO examine attentivement le dossier, les réponses fournies, les motivations et le profil du candidat.',
          },
          {
            step: '03',
            title: 'Tests immersifs',
            desc: 'À la suite de l’analyse du dossier, plusieurs tests immersifs sont organisés afin d’évaluer les capacités, le comportement et l’aptitude du candidat à intégrer l’unité METRO.',
          },
          {
            step: '04',
            title: 'Décision finale',
            desc: 'À l’issue de ces différentes étapes, la supervision METRO prend une décision concernant le maintien ou non du candidat dans le processus de recrutement et son intégration définitive au sein de l’unité.',
          },
        ],
      },
      platformConfig: {
        allowPublicRecruitment: true,
        requireDutyNotes: false,
        announcementBannerEnabled: true,
      },
    };

    db.prepare('INSERT INTO unit_settings (key, value, updated_at) VALUES (?, ?, ?)').run(
      'general_info',
      JSON.stringify(generalInfo),
      now
    );
  }

  // Seed recruitment questions if empty
  const qCount = (db.prepare('SELECT COUNT(*) as c FROM recruitment_questions').get() as { c: number }).c;
  if (qCount === 0) {
    const insertQ = db.prepare(`
      INSERT INTO recruitment_questions (question_text, question_type, options, is_required, is_active, sort_order, system_key)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    const defaultQuestions = [
      { text: 'Nom et prénom', type: 'short_text', options: [], req: 1, key: 'full_name' },
      { text: 'Matricule SASP', type: 'short_text', options: [], req: 1, key: 'badge_number' },
      {
        text: 'Grade actuel au sein du SASP',
        type: 'multiple_choice',
        options: [
          'Trooper',
          'Officer',
          'SLO',
          'Sergent',
          'Lieutenant',
          'Capitaine',
          'Commandant',
          'Deputy Chief',
          'Assistant Chief',
          'Chief',
          'Staff',
        ],
        req: 1,
        key: 'sasp_rank',
      },
      { text: 'Depuis combien de temps êtes-vous au sein du SASP ?', type: 'short_text', options: [], req: 1, key: '' },
      { text: 'Pourquoi souhaitez-vous rejoindre l’unité METRO ?', type: 'long_text', options: [], req: 1, key: '' },
      { text: 'Quelles sont vos motivations principales et vos objectifs au sein de l’unité ?', type: 'long_text', options: [], req: 1, key: '' },
      { text: 'Que pensez-vous pouvoir apporter concrètement à l’unité METRO ?', type: 'long_text', options: [], req: 1, key: '' },
      { text: 'Quelles sont vos disponibilités hebdomadaires (jours et créneaux horaires) ?', type: 'short_text', options: [], req: 1, key: '' },
      { text: 'Mise en situation : Deux suspects armés sont retranchés dans une supérette avec un otage. Quelle est votre réaction immédiate en tant que premier intervenant METRO ?', type: 'long_text', options: [], req: 1, key: '' },
      { text: 'Avez-vous déjà une expérience dans une unité spécialisée ? Si oui, précisez.', type: 'long_text', options: [], req: 0, key: '' },
    ];

    defaultQuestions.forEach((q, idx) => {
      insertQ.run(q.text, q.type, JSON.stringify(q.options), q.req, 1, idx + 1, q.key);
    });
  }

  // Seed structured General Info sections if empty
  const infoSectionCount = (db.prepare('SELECT COUNT(*) as c FROM info_sections').get() as { c: number }).c;
  if (infoSectionCount === 0) {
    const insertSection = db.prepare(`
      INSERT INTO info_sections (
        slug, title, section_type, subtitle, description, embed_url, sort_order, updated_by_name, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertChapter = db.prepare(`
      INSERT INTO info_chapters (
        section_id, title, category, subtitle, description, sort_order, updated_by_name, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertArticle = db.prepare(`
      INSERT INTO info_articles (
        chapter_id, title, subtitle, category, content, embed_url, sort_order, updated_by_name, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const seedAuthor = 'Commandement SASP METRO';

    // 1. Predefined Section: Règlement
    const regSecInfo = insertSection.run(
      'reglement',
      'Règlement',
      'regulation',
      'Règlement intérieur et cadre disciplinaire de l’unité METRO',
      'Ensemble des directives obligatoires régissant le comportement, la discipline, les procédures opérationnelles, les patrouilles, les équipements et le barème des sanctions au sein du San Andreas State Police — Métropolitaine Unité d’Intervention.',
      '',
      1,
      seedAuthor,
      now,
      now
    );
    const regSectionId = Number(regSecInfo.lastInsertRowid);

    const regChapters = [
      {
        title: 'Comportement et exemplarité',
        category: 'Comportement',
        subtitle: 'Tenue morale, cohésion interne et posture publique',
        description: 'Exigences de conduite applicables en service comme hors service pour tout opérateur METRO.',
        articles: [
          {
            title: 'Exemplarité et représentation du SASP',
            subtitle: 'Image institutionnelle de l’unité',
            category: 'Comportement',
            content:
              'Tout membre de la Métropolitaine Unité d’Intervention représente l’élite opérationnelle du San Andreas State Police.\n\n### Engagements fondamentaux\n- Adopter en toutes circonstances un comportement calme, respectueux et irréprochable.\n- Proscrire tout propos injurieux, provocateur ou irrespectueux envers les citoyens, collègues ou autres services.\n- Faire preuve de discrétion sur les opérations sensibles et les tactiques internes de l’unité.',
          },
          {
            title: 'Cohésion et esprit d’équipe',
            subtitle: 'Entraide et solidarité tactique',
            category: 'Comportement',
            content:
              'La réussite d’une intervention repose sur la confiance mutuelle et la maîtrise collective.\n\n- Privilégier l’entraide entre opérateurs et l’intégration des nouveaux membres.\n- Signaler tout différend interne par la voie hiérarchique sans jamais perturber un déploiement.',
          },
        ],
      },
      {
        title: 'Discipline et chaîne de commandement',
        category: 'Discipline',
        subtitle: 'Autorité hiérarchique et rigueur opérationnelle',
        description: 'Règles de subordination, de ponctualité et d’exécution des directives.',
        articles: [
          {
            title: 'Respect de la chaîne de commandement',
            subtitle: 'Ordres directs et leadership tactique',
            category: 'Discipline',
            content:
              'Chaque opérateur est tenu d’exécuter sans délai les directives de l’État-major SASP, du Commandant METRO, des Superviseurs et du chef de dispositif désigné sur zone.\n\n### Règles d’application\n1. En intervention, la décision du leader tactique prévaut jusqu’au débriefing.\n2. Toute remarque ou contestation constructive s’effectue exclusivement lors du débriefing après sécurisation de la scène.',
          },
          {
            title: 'Assiduité, pointage et disponibilité',
            subtitle: 'Suivi des heures de service',
            category: 'Discipline',
            content:
              '- Pointer systématiquement la prise et la fin de service sur le portail METRO.\n- Prévenir l’encadrement en cas d’absence prolongée ou d’indisponibilité exceptionnelle.\n- Participer activement aux séances de formation et de recyclage.',
          },
        ],
      },
      {
        title: 'Procédures opérationnelles et radio',
        category: 'Procédures',
        subtitle: 'Protocoles d’engagement et communications tactiques',
        description: 'Cadre d’intervention sur situations critiques, négociations et fréquence radio.',
        articles: [
          {
            title: 'Discipline et clarté des communications radio',
            subtitle: 'Indicatifs et codes prioritaires',
            category: 'Procédures',
            content:
              'Les échanges radio doivent rester brefs, précis et factuels.\n\n### Codes de référence\n- **Code 10-99** : Urgence critique nécessitant un déploiement immédiat METRO.\n- **Code Red** : Menace armée confirmée — établissement du périmètre tactique.\n- **Signal 100** : Silence radio strict réservé à l’équipe d’assaut ou au leader tactique.',
          },
          {
            title: 'Usage proportionné de la force et périmètre',
            subtitle: 'Gradation et sécurité des otages',
            category: 'Procédures',
            content:
              '- Toujours privilégier la sécurisation du périmètre, l’identification des menaces et la désescalade lorsque la situation le permet.\n- Toute ouverture du feu doit respecter le cadre légal de légitime défense ou de protection immédiate de vies humaines.',
          },
        ],
      },
      {
        title: 'Patrouilles et déploiements',
        category: 'Patrouilles',
        subtitle: 'Organisation des équipages et appui aux unités',
        description: 'Modalités de patrouille spécialisée et d’activation en appui SASP.',
        articles: [
          {
            title: 'Constitution des patrouilles METRO',
            subtitle: 'Binômes et briefings préalables',
            category: 'Patrouilles',
            content:
              '- Vérifier l’état complet du matériel, du véhicule et des communications avant chaque départ.\n- Maintenir une coordination constante avec le central SASP et les superviseurs en service.\n- Ne jamais engager isolément une intervention à haut risque sans renfort annoncé.',
          },
        ],
      },
      {
        title: 'Tenues, véhicules et équipements',
        category: 'Équipements',
        subtitle: 'Dotation réglementaire et habilitations',
        description: 'Conditions d’utilisation de l’armement, des tenues et du parc automobile METRO.',
        articles: [
          {
            title: 'Port de la tenue et dotation réglementaire',
            subtitle: 'Conformité au catalogue officiel',
            category: 'Équipements',
            content:
              '- Seules les tenues, protections balistiques et équipements référencés dans les rubriques officielles du portail sont autorisés.\n- Les véhicules blindés ou spécialisés requièrent l’habilitation et le grade requis avant toute sortie.',
          },
        ],
      },
      {
        title: 'Manquements et sanctions',
        category: 'Sanctions',
        subtitle: 'Barème disciplinaire et réexamen',
        description: 'Mesures applicables en cas de non-respect du règlement intérieur METRO.',
        articles: [
          {
            title: 'Échelle des sanctions disciplinaires',
            subtitle: 'Proportionnalité et traçabilité',
            category: 'Sanctions',
            content:
              'Tout manquement constaté au présent règlement expose l’agent à l’une des mesures suivantes selon la gravité des faits :\n\n1. **Rappel à l’ordre verbal** consigné par un superviseur.\n2. **Avertissement écrit** inscrit au dossier administratif.\n3. **Mise à pied temporaire** de l’unité METRO avec réévaluation.\n4. **Radiation définitive** de l’unité décidée par le Commandant METRO ou l’État-major SASP.',
          },
        ],
      },
    ];

    regChapters.forEach((ch, chIdx) => {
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

    // 2. Predefined Section: Présentation de l'unité
    const presSecInfo = insertSection.run(
      'presentation',
      'Présentation de l’unité',
      'presentation',
      'Dossier de présentation officielle METRO & document intégré (Canva / Google Docs)',
      'Présentation institutionnelle de la Métropolitaine Unité d’Intervention du San Andreas State Police, accompagnée du document de référence directement consultable ci-dessous.',
      '',
      2,
      seedAuthor,
      now,
      now
    );
    const presSectionId = Number(presSecInfo.lastInsertRowid);

    const presChapters = [
      {
        title: 'Identité et missions de l’unité METRO',
        category: 'Doctrine',
        subtitle: 'Vocation opérationnelle au sein du SASP',
        description: 'Présentation synthétique du rôle tactique et de l’engagement de la division.',
        articles: [
          {
            title: 'Missions principales d’intervention',
            subtitle: 'Can Do, Will Do',
            category: 'Doctrine',
            content:
              'La Métropolitaine Unité d’Intervention (METRO) est l’unité spécialisée d’élite du San Andreas State Police dédiée aux opérations à haut risque.\n\n### Domaines d’engagement\n- Libération d’otages et gestion de crises armées complexes.\n- Exécution de mandats d’arrêt et perquisitions à haut risque.\n- Appui tactique renforcé aux patrouilles SASP sur situations critiques.\n- Sécurisation d’axes stratégiques et protection de personnalités ou convois sensibles.',
          },
        ],
      },
      {
        title: 'Organisation et commandement',
        category: 'Organisation',
        subtitle: 'Structuration hiérarchique de l’unité',
        description: 'Répartition des responsabilités entre encadrement SASP et opérateurs METRO.',
        articles: [
          {
            title: 'Niveaux de responsabilité',
            subtitle: 'Chaîne de commandement METRO',
            category: 'Organisation',
            content:
              '- **État-major SASP** : Supervision stratégique, gouvernance des accès et validation des directives générales.\n- **Commandant METRO** : Direction opérationnelle de l’unité, validation des recrutements et des sanctions majeures.\n- **Superviseurs METRO** : Encadrement terrain, conduite des formations, gestion du matériel et évaluation des candidats.\n- **Agents METRO** : Exécution des missions tactiques, patrouilles spécialisées et maintien de l’aptitude opérationnelle.',
          },
        ],
      },
    ];

    presChapters.forEach((ch, chIdx) => {
      const chInfo = insertChapter.run(
        presSectionId,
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

    db.prepare(`
      INSERT INTO info_history (
        section_id, action_type, target_type, target_label, details, author_id, author_name, author_role, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      regSectionId,
      'Initialisation',
      'Section',
      'Règlement & Présentation de l’unité',
      'Initialisation des deux sections prédéfinies de la rubrique Informations générales.',
      null,
      seedAuthor,
      'staff',
      now
    );
  }
}
