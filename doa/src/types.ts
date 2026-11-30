export type PermissionLevel = 'agent' | 'supervisor' | 'co_director' | 'director' | 'staff';

export interface User {
  id: number;
  username: string;
  fullName: string;
  badgeNumber: string;
  saspRank: string;
  doaRole: string;
  dutyStatus: string;
  permissionLevel: PermissionLevel;
  avatarUrl: string;
  mustChangePassword: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  totalSeconds?: number;
  isOnDuty?: boolean;
  activeShiftStart?: string | null;
}

export interface CustomFieldDef {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'date' | 'select';
  required: boolean;
  visible: boolean;
  showInTable: boolean;
  order: number;
  isSystem?: boolean;
  placeholder?: string;
  options?: string[];
}

export interface PdfSectionToggle {
  key: string;
  label: string;
  enabled: boolean;
}

export interface PdfTemplateConfig {
  id: 'informant' | 'wanted' | 'seizure' | 'case';
  templateName: string;
  agencyLine: string;
  documentTitle: string;
  headerSubtitle: string;
  classificationBadge: string;
  logoUrl: string;
  accentColor: string;
  introText: string;
  footerText: string;
  showPhotos: boolean;
  showCustomFields: boolean;
  sections: PdfSectionToggle[];
}

export interface MapCategoryDef {
  key: string;
  label: string;
  icon: string;
  colorClass: string;
  markerBg: string;
}

export interface KpiCardConfig {
  key: string;
  label: string;
  subtitle: string;
  visible: boolean;
  order: number;
}

export interface NavItemConfig {
  id: string;
  group: string;
  label: string;
  pageTitle: string;
  pageSubtitle: string;
  visible: boolean;
  order: number;
}

export interface SiteConfig {
  unitInfo: {
    unitName: string;
    shortName: string;
    sidebarSubtitle: string;
    department: string;
    motto: string;
    logoUrl: string;
    loginHeadline: string;
    loginDescription: string;
    missionStatement: string;
    footerNote: string;
  };
  recruitment: {
    allowPublicRecruitment: boolean;
    intro: string;
    requirements: string[];
    expectations: string[];
    stages: Array<{ step: string; title: string; desc: string }>;
  };
  dashboard: {
    welcomeTitle: string;
    welcomeSubtitle: string;
    showDutyBanner: boolean;
    showAnnouncements: boolean;
    showOnDutyAgents: boolean;
    showShortcuts: boolean;
    showRecentActivity: boolean;
    kpiCards: KpiCardConfig[];
    shortcutIds: string[];
  };
  navigation: NavItemConfig[];
  categories: {
    informantStatuses: string[];
    informantCategories: string[];
    wantedStatuses: string[];
    wantedDangerLevels: string[];
    seizureNatures: string[];
    caseStatuses: string[];
    caseConfidentialityLevels: string[];
    announcementCategories: string[];
    regulationCategories: string[];
    trainingCategories: string[];
    applicationStatuses: string[];
    mapCategories: MapCategoryDef[];
  };
  forms: {
    informant: { titleLabel: string; fields: CustomFieldDef[] };
    wanted: { titleLabel: string; fields: CustomFieldDef[] };
    seizure: { titleLabel: string; fields: CustomFieldDef[] };
    case: { titleLabel: string; fields: CustomFieldDef[] };
  };
  pdfTemplates: {
    informant: PdfTemplateConfig;
    wanted: PdfTemplateConfig;
    seizure: PdfTemplateConfig;
    case: PdfTemplateConfig;
  };
  updatedAt?: string | null;
  updatedByName?: string;
}

export interface CustomPage {
  id: number;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  category: string;
  content: string;
  embed_url: string;
  embed_preview_url: string | null;
  embed_provider: 'canva' | 'google_docs' | null;
  sort_order: number;
  is_visible: boolean;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
}

export interface Announcement {
  id: number;
  title: string;
  category: string;
  content: string;
  is_pinned: boolean;
  author_name: string;
  author_id: number | null;
  created_at: string;
  updated_at: string;
}

export interface DutyLog {
  id: number;
  user_id: number;
  start_time: string;
  end_time: string | null;
  duration_seconds: number;
  notes: string;
  created_at: string;
  full_name?: string;
  badge_number?: string;
  sasp_rank?: string;
}

export interface DutyCorrection {
  id: number;
  duty_log_id: number;
  target_user_id: number;
  corrected_by_name: string;
  old_start_time: string;
  old_end_time: string | null;
  old_duration_seconds: number;
  new_start_time: string;
  new_end_time: string | null;
  new_duration_seconds: number;
  reason: string;
  created_at: string;
  target_name?: string;
  target_badge?: string;
}

export interface DutyLeaderboardEntry {
  id: number;
  full_name: string;
  badge_number: string;
  sasp_rank: string;
  doa_role: string;
  avatar_url: string;
  total_seconds: number;
  shift_count: number;
}

export interface RegulationArticle {
  id: number;
  chapter_id: number;
  title: string;
  subtitle: string;
  category: string;
  content: string;
  embed_url: string;
  embed_preview_url: string | null;
  embed_provider: 'canva' | 'google_docs' | null;
  sort_order: number;
  updated_by_name: string;
  created_at: string;
  updated_at: string;
}

export interface RegulationChapter {
  id: number;
  section_id: number;
  title: string;
  category: string;
  subtitle: string;
  description: string;
  sort_order: number;
  updated_by_name: string;
  articles: RegulationArticle[];
}

export interface RegulationSection {
  id: number;
  slug: string;
  title: string;
  section_type: 'regulation' | 'presentation';
  subtitle: string;
  description: string;
  embed_url: string;
  embed_preview_url: string | null;
  embed_provider: 'canva' | 'google_docs' | null;
  sort_order: number;
  updated_by_name: string;
  updated_at: string;
  chapters: RegulationChapter[];
}

export interface RegulationHistoryEntry {
  id: number;
  section_id: number | null;
  action_type: string;
  target_type: string;
  target_label: string;
  details: string;
  author_name: string;
  author_role: string;
  created_at: string;
}

export interface MapLocation {
  id: number;
  name: string;
  category: string;
  icon: string;
  pos_x: number;
  pos_y: number;
  description: string;
  sector: string;
  risk_level: string;
  instructions: string;
  additional_info: string;
  images: string[];
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface RecordHistoryEntry {
  id: number;
  entity_type: string;
  entity_id: number;
  action_type: string;
  author_name: string;
  details: string;
  created_at: string;
}

export interface Informant {
  id: number;
  code_name: string;
  full_name: string;
  contact_info: string;
  photo_url: string;
  organization: string;
  role_in_org: string;
  category: string;
  referent_agent: string;
  reliability: number;
  status: string;
  intel_summary: string;
  compensation: string;
  observations: string;
  custom_fields: Record<string, unknown>;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
  history?: RecordHistoryEntry[];
}

export interface WantedNotice {
  id: number;
  notice_number: string;
  suspect_name: string;
  photo_url: string;
  physical_description: string;
  search_reason: string;
  offenses: string;
  danger_level: string;
  last_known_location: string;
  vehicle_info: string;
  responsible_agent: string;
  status: string;
  custom_fields: Record<string, unknown>;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
  history?: RecordHistoryEntry[];
}

export interface SeizureItem {
  name: string;
  quantity: string;
  unit: string;
  notes?: string;
}

export interface Seizure {
  id: number;
  file_number: string;
  seizure_date: string;
  responsible_agent: string;
  participating_agents: string;
  location: string;
  concerned_entity: string;
  nature: string;
  items: SeizureItem[];
  photos: string[];
  observations: string;
  associated_case_id: number | null;
  associated_case_ref: string;
  custom_fields: Record<string, unknown>;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
  history?: RecordHistoryEntry[];
}

export interface CaseTimelineEvent {
  date: string;
  title: string;
  description: string;
}

export interface CaseReportEntry {
  date: string;
  author: string;
  title: string;
  content: string;
}

export interface CaseDocumentEntry {
  title: string;
  url: string;
}

export interface InvestigationCase {
  id: number;
  case_number: string;
  title: string;
  opened_date: string;
  responsible_agent: string;
  participating_agents: string;
  concerned_persons: string;
  concerned_organizations: string;
  summary: string;
  timeline: CaseTimelineEvent[];
  gathered_intel: string;
  reports: CaseReportEntry[];
  photos: string[];
  documents: CaseDocumentEntry[];
  linked_informant_ids: number[];
  linked_seizure_ids: number[];
  linked_wanted_ids: number[];
  conclusion: string;
  status: string;
  confidentiality_level: string;
  allowed_user_ids: number[];
  custom_fields: Record<string, unknown>;
  created_by_id: number | null;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
  history?: RecordHistoryEntry[];
}

export interface AuditLog {
  id: number;
  action_type: string;
  target_type: string;
  target_label: string;
  details: string;
  author_id: number | null;
  author_name: string;
  author_role: string;
  created_at: string;
}

export interface BackupFile {
  name: string;
  sizeBytes: number;
  createdAt: string;
}

export interface DashboardPayload {
  stats: {
    totalAgents: number;
    onDutyCount: number;
    informantsCount: number;
    wantedActiveCount: number;
    seizuresCount: number;
    openCasesCount: number;
    myTotalSeconds: number;
  };
  onDutyAgents: Array<{
    id: number;
    full_name: string;
    badge_number: string;
    sasp_rank: string;
    doa_role: string;
    duty_status: string;
    avatar_url: string;
    start_time: string;
  }>;
  pinnedAnnouncements: Announcement[];
  recentAnnouncements: Announcement[];
  recentChanges: Array<{
    id: number;
    action_type: string;
    target_type: string;
    target_label: string;
    details: string;
    author_name: string;
    created_at: string;
  }>;
  myActiveShift: DutyLog | null;
}

export interface Uniform {
  id: number;
  name: string;
  image_url: string;
  description: string;
  usage_conditions: string;
  situations: string;
  additional_info: string;
  created_at: string;
  updated_at: string;
}

export interface Vehicle {
  id: number;
  name: string;
  authorized_rank: string;
  images: string[];
  description: string;
  restrictions: string;
  additional_info: string;
  created_at: string;
  updated_at: string;
}

export interface TrainingResource {
  title: string;
  url: string;
  type: string;
}

export interface Training {
  id: number;
  title: string;
  category: string;
  short_description: string;
  objectives: string;
  prerequisites: string;
  detailed_flow: string;
  steps: string[];
  instructions: string;
  evaluation_criteria: string;
  locations_text: string;
  google_docs_url: string;
  resources: TrainingResource[];
  images: string[];
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface RecruitmentQuestion {
  id: number;
  question_text: string;
  question_type: 'short_text' | 'long_text' | 'multiple_choice';
  options: string[];
  is_required: boolean;
  is_active: boolean;
  sort_order: number;
  system_key: string;
}

export interface ApplicationAnswer {
  questionId: number;
  questionText: string;
  questionType: string;
  answer: string;
}

export interface ApplicationHistoryEntry {
  id: number;
  application_id: number;
  old_status: string;
  new_status: string;
  author_name: string;
  note: string;
  created_at: string;
}

export interface Application {
  id: number;
  candidate_name: string;
  badge_number: string;
  current_rank: string;
  answers: ApplicationAnswer[];
  status: string;
  score: number | null;
  internal_comment: string;
  observations: string;
  strengths: string;
  weaknesses: string;
  is_archived: boolean;
  submitted_at: string;
  updated_at: string;
  history: ApplicationHistoryEntry[];
}

