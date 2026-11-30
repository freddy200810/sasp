export type PermissionLevel = 'agent' | 'supervisor' | 'commander' | 'staff';

export interface User {
  id: number;
  username: string;
  fullName: string;
  badgeNumber: string;
  saspRank: string;
  metroRole: string;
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
  target_name: string;
  target_badge: string;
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

export type MapCategory =
  | 'training'
  | 'intervention'
  | 'rally'
  | 'shooting_range'
  | 'tactical_zone'
  | 'training_center'
  | 'bank'
  | 'other';

export interface MapLocation {
  id: number;
  name: string;
  category: MapCategory;
  icon: string;
  pos_x: number;
  pos_y: number;
  description: string;
  purpose: string;
  instructions: string;
  trainings_available: string;
  additional_info: string;
  images: string[];
  created_by: string;
  created_at: string;
  updated_at: string;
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

export interface Equipment {
  id: number;
  name: string;
  category: string;
  image_url: string;
  description: string;
  purpose: string;
  usage_conditions: string;
  restrictions: string;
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

export interface ApplicationHistoryItem {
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
  history: ApplicationHistoryItem[];
}

export interface Announcement {
  id: number;
  title: string;
  category: string;
  content: string;
  is_pinned: boolean;
  author_name: string;
  created_at: string;
  updated_at: string;
}

export interface GeneralInfo {
  unitName: string;
  department: string;
  motto: string;
  missionStatement: string;
  commandStructure: Array<{ title: string; role: string }>;
  radioProtocols: Array<{ code: string; meaning: string }>;
  recruitmentPresentation: {
    intro: string;
    requirements: string[];
    expectations: string[];
    stages: Array<{ step: string; title: string; desc: string }>;
  };
  platformConfig?: {
    allowPublicRecruitment: boolean;
    requireDutyNotes: boolean;
    announcementBannerEnabled: boolean;
  };
  updatedAt?: string | null;
}

export type EmbedProvider = 'canva' | 'google_docs' | null;

export interface InfoArticle {
  id: number;
  chapter_id: number;
  title: string;
  subtitle: string;
  category: string;
  content: string;
  embed_url: string;
  embed_preview_url: string | null;
  embed_provider: EmbedProvider;
  sort_order: number;
  updated_by_name: string;
  created_at: string;
  updated_at: string;
}

export interface InfoChapter {
  id: number;
  section_id: number;
  title: string;
  category: string;
  subtitle: string;
  description: string;
  sort_order: number;
  updated_by_name: string;
  created_at: string;
  updated_at: string;
  articles: InfoArticle[];
}

export interface InfoSection {
  id: number;
  slug: string;
  title: string;
  section_type: 'regulation' | 'presentation' | 'custom';
  subtitle: string;
  description: string;
  embed_url: string;
  embed_preview_url: string | null;
  embed_provider: EmbedProvider;
  sort_order: number;
  updated_by_name: string;
  created_at: string;
  updated_at: string;
  chapters: InfoChapter[];
}

export interface InfoHistoryItem {
  id: number;
  section_id: number | null;
  action_type: string;
  target_type: string;
  target_label: string;
  details: string;
  author_id: number | null;
  author_name: string;
  author_role: string;
  created_at: string;
}

export interface GeneralInfoOverview {
  unitMeta: {
    unitName: string;
    department: string;
    motto: string;
  };
  sections: InfoSection[];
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

export type NavSection =
  | 'dashboard'
  | 'announcements'
  | 'general-info'
  | 'agents'
  | 'duty-hours'
  | 'trainings'
  | 'map'
  | 'uniforms'
  | 'vehicles'
  | 'equipment'
  | 'admin-applications'
  | 'admin-recruitment-form'
  | 'admin-accounts'
  | 'admin-audit'
  | 'admin-settings';
