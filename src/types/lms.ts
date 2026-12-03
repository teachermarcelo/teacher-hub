export type UserRole = 'admin' | 'teacher' | 'student';
export type CEFRLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
export type CoverTheme = 'london' | 'liberty' | 'nyc' | 'cambridge' | 'sydney';

export interface EnglishSkills {
  listening: number;
  speaking: number;
  reading: number;
  writing: number;
  grammar: number;
  vocabulary: number;
  pronunciation: number;
}

export interface UserProfile {
  id: string;
  uid: string;
  displayName: string;
  email: string;
  photoUrl?: string;
  role: UserRole;
  status: 'active' | 'inactive' | 'blocked';
  plan: 'free' | 'pro' | 'school';
  phone?: string;
  storageUsedMb?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StudentRecord {
  id: string;
  teacherId: string;
  fullName: string;
  photoUrl?: string;
  birthDate?: string;
  email: string;
  studentEmail: string;
  phone?: string;
  whatsapp?: string;
  address?: string;
  guardianName?: string;
  guardianContact?: string;
  enrollmentDate?: string;
  learningGoal?: string;
  cefrLevel: CEFRLevel;
  course: string;
  classIds: string[];
  status: 'active' | 'paused' | 'completed' | 'inactive';
  pedagogicalNotes?: string;
  overallProgress: number;
  attendanceRate: number;
  skills: EnglishSkills;
  hasLoginAccount?: boolean;
  deleted: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClassRoom {
  id: string;
  teacherId: string;
  teacherName?: string;
  name: string;
  cefrLevel: CEFRLevel;
  course?: string;
  schedule?: string;
  startDate?: string;
  endDate?: string;
  description?: string;
  coverTheme: CoverTheme;
  studentIds: string[];
  studentEmails: string[];
  progress: number;
  status: 'active' | 'archived';
  deleted: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LessonRecord {
  id: string;
  teacherId: string;
  classId?: string;
  className?: string;
  title: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  durationMin: number;
  topic?: string;
  meetingUrl?: string;
  notes?: string;
  scheduleType?: 'single' | 'weekly_fixed' | 'scheduled_program';
  recurrenceDays?: number[];
  seriesId?: string;
  materialIds?: string[];
  linkIds?: string[];
  activityIds?: string[];
  studentIds?: string[];
  studentNames?: string[];
  studentEmails: string[];
  presentStudentIds: string[];
  status: 'scheduled' | 'completed' | 'cancelled';
  deleted: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type MaterialFileType =
  | 'PDF'
  | 'DOCX'
  | 'DOC'
  | 'PPTX'
  | 'PPT'
  | 'XLSX'
  | 'XLS'
  | 'JPG'
  | 'PNG'
  | 'MP3'
  | 'MP4'
  | 'ZIP'
  | 'HTML';

export interface MaterialRecord {
  id: string;
  teacherId: string;
  title: string;
  description?: string;
  fileName: string;
  fileType: string;
  fileSizeKb: number;
  folder: string;
  category: string;
  version: number;
  storageUrl?: string;
  inlinePreview?: string;
  htmlContent?: string;
  sentDate?: string;
  accessLevel: 'private' | 'class' | 'public';
  assignedClassIds: string[];
  assignedStudentIds: string[];
  studentEmails: string[];
  status: 'active' | 'archived';
  deleted: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MaterialAssignment {
  id: string;
  teacherId: string;
  senderName?: string;
  materialId: string;
  materialTitle: string;
  targetType: 'student' | 'students' | 'class';
  targetName: string;
  studentEmail?: string;
  studentEmails: string[];
  dueDate?: string;
  status: 'sent' | 'viewed' | 'completed';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface QuizQuestion {
  id: string;
  prompt: string;
  type: 'objective' | 'essay';
  options?: string[];
  correctOptionIndex?: number;
  points: number;
}

export interface ActivityRecord {
  id: string;
  teacherId: string;
  title: string;
  type: 'task' | 'exercise' | 'quiz' | 'assessment';
  description?: string;
  classId?: string;
  className?: string;
  cefrLevel: CEFRLevel;
  skill: keyof EnglishSkills | 'general';
  dueDate?: string;
  maxScore: number;
  maxAttempts: number;
  studentIds: string[];
  studentEmails: string[];
  questions: QuizQuestion[];
  status: 'draft' | 'published' | 'closed';
  deleted: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SubmissionStatus =
  | 'not_started'
  | 'submitted'
  | 'in_review'
  | 'corrected'
  | 'returned_for_revision'
  | 'resubmitted'
  | 'completed';

export interface AnnotationItem {
  id: string;
  tool: 'comment' | 'highlight' | 'pen' | 'arrow' | 'circle';
  page: number;
  color: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  x2?: number;
  y2?: number;
  points?: { x: number; y: number }[];
  text?: string;
  author: string;
  createdAt: string;
}

export interface PageComment {
  id: string;
  page: number;
  text: string;
  author: string;
  createdAt: string;
}

export interface RevisionEntry {
  version: number;
  action: string;
  actor: string;
  status: SubmissionStatus;
  score?: number;
  timestamp: string;
}

export interface SubmissionAnswer {
  questionId: string;
  selectedOptionIndex?: number;
  textAnswer?: string;
  isCorrect?: boolean;
  pointsAwarded?: number;
}

export interface SubmissionRecord {
  id: string;
  teacherId: string;
  activityId: string;
  activityTitle: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  classId?: string;
  originalFileName?: string;
  originalFileType?: string;
  originalFileUrl?: string;
  originalText?: string;
  status: SubmissionStatus;
  score?: number;
  maxScore: number;
  generalFeedback?: string;
  annotations: AnnotationItem[];
  pageComments: PageComment[];
  answers: SubmissionAnswer[];
  revisionHistory: RevisionEntry[];
  attemptNumber: number;
  deleted: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ResourceLink {
  id: string;
  teacherId: string;
  collectionName: string;
  title: string;
  url: string;
  description?: string;
  category: string;
  icon: string;
  classId?: string;
  className?: string;
  assignedClassIds?: string[];
  folder?: string;
  targetLabel?: string;
  studentEmails: string[];
  orderIndex: number;
  status: 'active' | 'archived';
  deleted: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MaterialFolderRecord {
  id: string;
  teacherId: string;
  name: string;
  description?: string;
  color?: string;
  sharedClassIds?: string[];
  sharedStudentIds?: string[];
  sharedStudentEmails?: string[];
  sentDate?: string;
  dueDate?: string;
  deleted: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type MaterialTrackingStatus = 'pending' | 'in_progress' | 'completed';

export interface MaterialTrackingRecord {
  id: string;
  teacherId: string;
  targetKind: 'material' | 'folder' | 'link';
  targetId: string;
  targetTitle: string;
  folderName?: string;
  classId?: string;
  className?: string;
  studentId?: string;
  studentName?: string;
  studentEmail: string;
  status: MaterialTrackingStatus;
  sentDate?: string;
  dueDate?: string;
  openedAt?: string;
  completedAt?: string;
  resentCount?: number;
  teacherNotes?: string;
  studentNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DailyTask {
  id: string;
  teacherId: string;
  title: string;
  completed: boolean;
  dueDate?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MessageRecord {
  id: string;
  teacherId: string;
  studentId: string;
  studentName?: string;
  studentEmail: string;
  senderUid: string;
  senderName: string;
  senderRole: UserRole;
  body: string;
  read: boolean;
  createdAt?: unknown;
}

export interface NotificationRecord {
  id: string;
  teacherId: string;
  recipientEmail: string;
  type: 'material' | 'correction' | 'activity' | 'deadline' | 'message' | 'system';
  title: string;
  message: string;
  read: boolean;
  linkView?: string;
  createdAt?: unknown;
}

export interface FinancialRecord {
  id: string;
  teacherId: string;
  studentId?: string;
  studentName: string;
  studentEmail?: string;
  description: string;
  amount: number;
  dueDate: string;
  paidDate?: string;
  status: 'paid' | 'pending' | 'overdue';
  method?: string;
  deleted: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SubscriptionRecord {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  plan: 'free' | 'pro' | 'school';
  priceMonthly: number;
  status: 'active' | 'trial' | 'past_due' | 'cancelled';
  storageLimitGb: number;
  renewalDate?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLogRecord {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId?: string;
  details: string;
  createdAt?: unknown;
}

export interface AppSettingRecord {
  id: string;
  ownerId: string;
  scope: 'global' | 'teacher';
  platformName?: string;
  allowRegistrations?: boolean;
  defaultStorageGb?: number;
  lgpdNotice?: string;
  notificationsEnabled?: boolean;
  deadlineReminderDays?: number;
  updatedAt?: unknown;
}

export type TeacherNavKey =
  | 'dashboard'
  | 'students'
  | 'classes'
  | 'lessons'
  | 'materials'
  | 'send_material'
  | 'activities'
  | 'corrections'
  | 'links'
  | 'assessments'
  | 'calendar'
  | 'reports'
  | 'communication'
  | 'finance'
  | 'settings'
  | 'trash';

export type AdminNavKey =
  | 'admin_overview'
  | 'admin_users'
  | 'admin_lessons'
  | 'admin_subscriptions'
  | 'admin_storage'
  | 'admin_audit'
  | 'admin_reports'
  | 'admin_settings';

export type StudentNavKey =
  | 'student_home'
  | 'student_profile'
  | 'student_classes'
  | 'student_lessons'
  | 'student_materials'
  | 'student_activities'
  | 'student_corrections'
  | 'student_assessments'
  | 'student_grades'
  | 'student_progress'
  | 'student_calendar'
  | 'student_links'
  | 'student_messages';
