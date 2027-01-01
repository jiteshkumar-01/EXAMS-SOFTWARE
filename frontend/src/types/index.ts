export type UserRole = 'admin' | 'student';
export type AnswerOption = 'A' | 'B' | 'C' | 'D';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  studentCode?: string;
  targetExam?: string;
  isActive: boolean;
  lastLoginAt?: string;
  createdAt?: string;
}

export interface TestCategory {
  _id: string;
  name: string;
  slug: string;
  description?: string;
}

export type TestStatus = 'draft' | 'scheduled' | 'published' | 'active' | 'completed' | 'archived';

export interface SecurityPolicy {
  requireFullscreen: boolean;
  lockOnTabSwitch: boolean;
  lockOnFullscreenExit: boolean;
  lockOnBackNavigation: boolean;
  maxFocusWarnings: number;
}

export interface ExamConfig {
  totalQuestions: number;
  totalMarks: number;
  marksPerCorrect: number;
  negativeMarksPerWrong: number;
  unattemptedMarks?: number;
  qualifyingScore?: number | null;
  allowSectionNavigation: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  revealAnswersAfterSubmit: boolean;
  resultReleaseMode?: 'immediate' | 'after_window' | 'manual';
  resultsReleased?: boolean;
  rankingPolicy?: 'best' | 'first' | 'latest';
  leaderboardDisplayPolicy?: 'full_name' | 'masked' | 'student_code';
  sections: Array<{
    name: string;
    durationMinutes?: number;
    questionCount: number;
  }>;
}

export interface ExtractionSummary {
  totalPages: number;
  extractedQuestions: number;
  parsedOptionsCount: number;
  missingOptionsCount: number;
  missingAnswersCount?: number;
  ocrRequiredCount: number;
  missingDiagramsCount: number;
  duplicateWarnings: string[];
  numberingWarnings?: string[];
  missingQuestionNumbers?: number[];
  verifiedCount?: number;
  needsReviewCount?: number;
  flaggedCount?: number;
  excludedCount?: number;
  verifiedByAdmin: boolean;
  answerKeyVerified?: boolean;
}

export interface SourceCropBox {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  confidence?: number;
}

export interface Question {
  _id: string;
  testId: string;
  questionCode: string;
  questionNumber: number;
  section: string;
  questionText: string;
  hasImage?: boolean;
  sourceCrop?: SourceCropBox | null;
  questionImage?: {
    originalName: string;
    storedName: string;
  };
  options: {
    A: string;
    B: string;
    C: string;
    D: string;
  };
  correctAnswer?: AnswerOption | null;
  acceptedAnswers?: AnswerOption[];
  isBonus?: boolean;
  isExcluded?: boolean;
  explanation?: string;
  marks: number;
  negativeMarks: number;
  language: 'en' | 'hi' | 'bilingual';
  questionType: 'mcq' | 'image_mcq';
  displayOrder: number;
  extraction?: {
    confidence: number;
    answerConfidence?: number;
    status: 'verified' | 'needs_review' | 'flagged' | 'ocr_required';
    flags: string[];
    sourcePage: number;
    sourceCrop?: SourceCropBox;
  };
}

export interface MockTest {
  _id: string;
  testCode: string;
  title: string;
  subject: string;
  categoryId?: TestCategory | string;
  description: string;
  instructions: string;
  customInstructions?: string;
  durationMinutes: number;
  maxAttempts: number;
  status: TestStatus;
  availableFrom?: string;
  availableUntil?: string;
  pdf: {
    originalName: string;
    sizeBytes: number;
    pageCount: number;
    metadata?: {
      title?: string;
      author?: string;
      subject?: string;
    };
    ocrStatus?: string;
  };
  examConfig?: ExamConfig;
  extractionSummary?: ExtractionSummary;
  securityPolicy: SecurityPolicy;
  createdAt: string;
  updatedAt: string;
  stats?: {
    totalAttempts: number;
    activeAttempts: number;
    lockedAttempts: number;
    completedAttempts: number;
  };
  isAvailableNow?: boolean;
  isUpcoming?: boolean;
  isExpired?: boolean;
  attemptsUsed?: number;
  attemptsRemaining?: number;
  performanceLock?: {
    _id: string;
    bestScore: number;
    maxScore: number;
    percentage: number;
    attemptsUsed: number;
    locked: boolean;
    lockReason: string;
    lockedAt: string;
  } | null;
  activeAttempt?: {
    _id: string;
    attemptCode: string;
    status: AttemptStatus;
    remainingSeconds: number;
  } | null;
}

export type AttemptStatus =
  | 'in_progress'
  | 'locked'
  | 'completed'
  | 'cancelled'
  | 'terminated'
  | 'expired';

export interface AttemptResponse {
  questionId: string;
  selectedOption: AnswerOption | null;
  markedForReview: boolean;
  visited: boolean;
}

export interface AttemptResult {
  totalQuestions: number;
  attempted: number;
  correct: number;
  incorrect: number;
  unattempted: number;
  positiveMarks?: number;
  totalScore: number;
  maxScore: number;
  negativeMarksDeducted: number;
  accuracyPercent: number;
  passed?: boolean | null;
  hasAnswerKey: boolean;
  sectionWise: Array<{
    section: string;
    total: number;
    attempted: number;
    correct: number;
    incorrect: number;
    unattempted: number;
    score: number;
    maxScore: number;
  }>;
}

export interface TestAttempt {
  _id: string;
  attemptCode: string;
  testId: MockTest | string;
  studentId: (User & { _id?: string }) | string;
  attemptNumber: number;
  status: AttemptStatus;
  startedAt: string;
  lastResumedAt: string;
  remainingSeconds: number;
  liveRemainingSeconds?: number;
  submittedAt?: string;
  durationUsedSeconds: number;
  currentPage: number;
  currentQuestionIndex?: number;
  fullscreenActive: boolean;
  lockReason?: string;
  lockedAt?: string;
  violationCount: number;
  unlockedAt?: string;
  responses?: AttemptResponse[];
  result?: AttemptResult;
  attemptSummary?: {
    maxAttempts: number;
    attemptsUsed: number;
    attemptsRemaining: number;
  };
  createdAt: string;
  updatedAt: string;
}

export interface ViolationLog {
  _id: string;
  studentId: { _id: string; name: string; email: string; studentCode?: string } | string;
  testId: { _id: string; title: string; testCode: string } | string;
  attemptId: { _id: string; attemptCode: string; status: AttemptStatus } | string;
  type: string;
  severity: 'warning' | 'critical';
  actionTaken: 'logged' | 'warned' | 'locked';
  details: string;
  occurredAt: string;
}

export interface AdminDashboardData {
  stats: {
    totalStudents: number;
    totalTests: number;
    publishedTests: number;
    draftTests: number;
    activeTests: number;
    completedAttempts: number;
    lockedAttempts: number;
    todayActivityCount: number;
  };
  recentRegistrations: Array<{
    _id: string;
    name: string;
    email: string;
    studentCode?: string;
    isActive: boolean;
    createdAt: string;
  }>;
  recentActivity: TestAttempt[];
  charts: {
    participation: Array<{ title: string; subject: string; attempts: number; completed: number }>;
    monthlyActivity: Array<{ label: string; count: number }>;
    statusBreakdown: Array<{ status: string; count: number }>;
  };
}

export type TaskPriority = 'low' | 'medium' | 'high';

export interface StudyTask {
  _id: string;
  subject: string;
  topic: string;
  description: string;
  estimatedMinutes: number;
  priority: TaskPriority;
  resourcePath?: string;
}

export interface DailySchedule {
  dayNumber: number;
  date?: string;
  title?: string;
  tasks: StudyTask[];
}

export interface StudyTimetable {
  _id: string;
  title: string;
  examCategory: string;
  description: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  hasPdf?: boolean;
  pdf?: {
    originalName: string;
    sizeBytes: number;
    pageCount: number;
  };
  dailySchedules: DailySchedule[];
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StudentTimetableSummary extends StudyTimetable {
  totalTasks: number;
  completedTasksCount: number;
  completionPercent: number;
  currentDayNumber: number;
  isUpcoming: boolean;
  isExpired: boolean;
}

export interface CutoffRow {
  category: string;
  values: Record<string, string>;
}

export interface CutoffTable {
  tableTitle: string;
  years: string[];
  rows: CutoffRow[];
}

export interface CutoffDocument {
  _id: string;
  examName: string;
  title: string;
  cutoffType: string;
  yearRange?: string;
  examYear: number;
  category: string;
  description?: string;
  sourceInfo?: string;
  extractedTables: CutoffTable[];
  extractionStatus: 'verified' | 'needs_review' | 'manual';
  verifiedByAdmin: boolean;
  isScannedOrSparse?: boolean;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
  pdf?: {
    originalName: string;
    sizeBytes: number;
    pageCount: number;
  };
}
