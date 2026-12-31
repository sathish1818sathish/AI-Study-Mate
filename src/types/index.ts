export type PageRoute =
  | 'dashboard'
  | 'documents'
  | 'assistant'
  | 'chat'
  | 'explainer'
  | 'summarizer'
  | 'quiz'
  | 'flashcards'
  | 'progress'
  | 'history'
  | 'settings'
  | 'profile'
  | 'learning-path'
  | 'tutor'
  | 'weak-topics'
  | 'revision'
  | 'planner'
  | 'exam-prep'
  | 'doubt-solver'
  | 'gap-analysis';

export type Difficulty = 'beginner' | 'intermediate' | 'advanced';
export type QuizType = 'mcq' | 'true_false' | 'short_answer' | 'mixed';
export type SummaryMode = 'short' | 'detailed' | 'revision_notes';

export interface UserProfile {
  userId: string;
  displayName: string;
  email: string;
  photoURL: string;
  institution: string;
  department: string;
  themePreference: 'light' | 'dark';
  createdAt?: string;
  updatedAt?: string;
}

export type SupportedFileType =
  | 'pdf'
  | 'docx'
  | 'doc'
  | 'txt'
  | 'pptx'
  | 'ppt'
  | 'png'
  | 'jpg'
  | 'webp';

export type OcrStatus = 'not_needed' | 'completed' | 'partial' | 'failed';

export type ProcessingStage =
  | 'uploaded'
  | 'uploading'
  | 'validating'
  | 'extracting'
  | 'ocr_processing'
  | 'chunking'
  | 'embedding'
  | 'indexing'
  | 'completed'
  | 'failed'
  | 'retrying';

export interface ExtractedPageView {
  pageNumber: number;
  text: string;
  ocrUsed?: boolean;
}

export interface StudyDocument {
  documentId: string;
  userId: string;
  fileName: string;
  fileType?: SupportedFileType;
  mimeType?: string;
  unitLabel?: 'page' | 'slide';
  fileSizeBytes: number;
  totalPages: number;
  extractedPages: number;
  chunkCount: number;
  contentHash?: string;
  status: 'ready' | 'processing' | 'ocr_required' | 'failed';
  ocrStatus?: OcrStatus;
  ocrMessage?: string;
  processingStage?: ProcessingStage;
  processingProgress?: number;
  processingError?: string;
  embeddingModel?: string;
  embeddingDimension?: number;
  summaryPreview: string;
  uploadedAt?: string;
  processedAt?: string;
  updatedAt?: string;
  serverIndexed?: boolean;
}

export interface Citation {
  documentId: string;
  fileName: string;
  pageNumber: number;
  unitLabel?: 'page' | 'slide';
  snippet?: string;
}

export interface ChatMessage {
  messageId: string;
  conversationId?: string;
  userId: string;
  role: 'user' | 'assistant';
  content: string;
  documentIds: string[];
  citations: Citation[];
  foundInDocuments: boolean;
  createdAt?: string;
  answerMode?: 'document' | 'general';
  failed?: boolean;
  errorMessage?: string;
  retryQuestion?: string;
}

export interface QuizQuestion {
  id: string;
  type: 'mcq' | 'true_false' | 'short_answer';
  question: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  topic: string;
  pageRef: number;
  documentName?: string;
}

export interface GeneratedQuiz {
  quizId: string;
  userId?: string;
  documentId: string;
  documentName: string;
  topic: string;
  difficulty: Difficulty;
  quizType?: QuizType;
  questionCount: number;
  questions: QuizQuestion[];
  createdAt?: string;
}

export interface EvaluatedAnswer {
  questionId: string;
  question: string;
  topic: string;
  studentAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  explanation: string;
  pageRef: number;
}

export interface QuizEvaluationResult {
  resultId?: string;
  totalQuestions: number;
  correctAnswers: number;
  scorePercent: number;
  weakTopics: string[];
  evaluatedAnswers: EvaluatedAnswer[];
}

export interface QuizResultRecord {
  resultId: string;
  userId: string;
  quizId: string;
  documentId: string;
  documentName: string;
  topic: string;
  difficulty: Difficulty;
  totalQuestions: number;
  correctAnswers: number;
  scorePercent: number;
  weakTopics: string[];
  completedAt?: string;
}

export interface FlashcardSet {
  setId: string;
  userId: string;
  title: string;
  documentId: string;
  documentName: string;
  topic: string;
  difficulty: Difficulty;
  cardCount: number;
  lastStudiedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Flashcard {
  cardId: string;
  setId?: string;
  userId: string;
  documentId: string;
  documentName: string;
  topic: string;
  difficulty?: Difficulty;
  front: string;
  back: string;
  explanation?: string;
  pageRef: number;
  isLearned: boolean;
  isDifficult?: boolean;
  isFavorite: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface StudyNote {
  noteId: string;
  userId: string;
  documentId: string;
  documentName: string;
  topic: string;
  kind: 'explanation' | 'summary';
  mode: string;
  content: string;
  createdAt?: string;
}

export interface LearningProgress {
  userId: string;
  totalQuestionsAsked: number;
  totalQuizzes: number;
  averageScore: number;
  weakTopics: string[];
  updatedAt?: string;
}

export interface ConceptExplanation {
  title: string;
  overview: string;
  simpleExample: string;
  definitions: Array<{ term: string; definition: string }>;
  keyPoints: string[];
  realWorldApplications: string[];
  groundedInDocuments: boolean;
  citations: Citation[];
}

export interface TopicSummary {
  title: string;
  summary: string;
  importantPoints: string[];
  definitions: Array<{ term: string; definition: string }>;
  revisionNotes: string[];
  documentName: string;
  pagesReferenced: number[];
  mode: SummaryMode;
}

// ============================================================
// JARVIS LEARNING INTELLIGENCE TYPES (8 Advanced Modules)
// ============================================================
export type ReviewRating = 'again' | 'hard' | 'good' | 'easy';
export type TopicStatus = 'pending' | 'ongoing' | 'completed';
export type PlannerTaskKind = 'study' | 'revision' | 'practice_test';
export type PlannerPriority = 'low' | 'medium' | 'high' | 'critical';
export type WeakLevel = 'strong' | 'average' | 'needs_improvement' | 'critical';
export type GapStatus = 'completed' | 'partial' | 'unstudied' | 'revision_required';
export type DoubtMode =
  | 'simple'
  | 'detailed'
  | 'step_by_step'
  | 'example_based'
  | 'exam_oriented';

export interface LearningProfile {
  userId: string;
  goals: string[];
  subjects: string[];
  currentLevel: Difficulty;
  targetDate: string;
  dailyHours: number;
  updatedAt: string;
}

export interface RoadmapTask {
  taskId: string;
  dayNumber: number;
  scheduledDate?: string;
  title: string;
  durationMinutes: number;
  kind: PlannerTaskKind;
  status: TopicStatus;
}

export interface RoadmapTopic {
  topicId: string;
  title: string;
  description: string;
  estimatedHours: number;
  difficulty: Difficulty;
  status: TopicStatus;
  priority: PlannerPriority;
  dailyTasks: RoadmapTask[];
}

export interface RoadmapChapter {
  chapterId: string;
  title: string;
  topics: RoadmapTopic[];
}

export interface RoadmapSubject {
  subjectId: string;
  name: string;
  chapters: RoadmapChapter[];
}

export interface LearningPath {
  pathId: string;
  userId: string;
  title: string;
  goal: string;
  subjects: string[];
  currentLevel: Difficulty;
  targetDate: string;
  dailyHours: number;
  estimatedCompletionDate: string;
  progressPercent: number;
  roadmap: RoadmapSubject[];
  sourceDocIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface TutorInteraction {
  id: string;
  role: 'student' | 'tutor';
  content: string;
  mode?: Difficulty;
  adjustedReason?: string;
  analogies?: string[];
  steps?: string[];
  hints?: string[];
  practiceQuestions?: Array<{ question: string; hint: string; answer: string }>;
  citations?: Citation[];
  createdAt: string;
}

export interface TutorTopicMastery {
  topicKey: string;
  topic: string;
  subject: string;
  currentDifficulty: Difficulty;
  understandingScore: number;
  sessionsCount: number;
  correctPracticeCount: number;
  totalPracticeCount: number;
  lastPracticedAt: string;
}

export interface WeakTopicItem {
  topicKey: string;
  topic: string;
  attempts: number;
  correct: number;
  mistakes: number;
  accuracyPercent: number;
  flashcardLapses: number;
  flashcardReviews: number;
  tutorUnderstanding: number | null;
  level: WeakLevel;
  trendDelta: number | null;
  recommendation: string;
  sources: string[];
}

export interface WeakTopicAnalysisResponse {
  topics: WeakTopicItem[];
  counts: Record<WeakLevel, number>;
  overallAccuracy: number;
  hasData: boolean;
  history: Array<{ date: string; avgAccuracy: number; weakCount: number }>;
}

export interface CardSchedule {
  cardId: string;
  userId: string;
  setId?: string;
  topic: string;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  lapses: number;
  dueDate: string;
  lastReviewedAt?: string;
  lastRating?: ReviewRating;
  updatedAt: string;
}

export interface RevisionLog {
  logId: string;
  userId: string;
  cardId: string;
  topic: string;
  rating: ReviewRating;
  previousIntervalDays: number;
  nextIntervalDays: number;
  easeFactor: number;
  reviewedAt: string;
}

export interface RevisionQueueCard {
  cardId: string;
  setId?: string;
  documentId: string;
  documentName: string;
  topic: string;
  difficulty?: Difficulty;
  front: string;
  back: string;
  explanation?: string;
  pageRef: number;
  isLearned: boolean;
  isDifficult?: boolean;
  isFavorite: boolean;
  isDue: boolean;
  masteryBucket: 'new' | 'learning' | 'mastered';
  schedule: CardSchedule;
}

export interface RevisionOverviewResponse {
  summary: {
    totalCards: number;
    dueToday: number;
    reviewedToday: number;
    newCards: number;
    learningCards: number;
    masteredCards: number;
    retentionRate: number;
    totalReviewsLogged: number;
  };
  queue: RevisionQueueCard[];
  upcomingSchedule: Array<{ date: string; count: number }>;
  recentHistory: RevisionLog[];
}

export interface StudyPlanTask {
  taskId: string;
  userId: string;
  title: string;
  subject: string;
  topic: string;
  kind: PlannerTaskKind;
  priority: PlannerPriority;
  scheduledDate: string;
  startTime: string;
  durationMinutes: number;
  completed: boolean;
  completedAt?: string;
  rescheduledCount: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlannerResponse {
  tasks: StudyPlanTask[];
  stats: {
    todayTotal: number;
    todayCompleted: number;
    weekTotal: number;
    weekCompleted: number;
    overdueCount: number;
    totalMinutesScheduledToday: number;
  };
}

export interface ExamReadiness {
  daysRemaining: number;
  totalTopics: number;
  completedTopics: number;
  highPriorityPending: number;
  syllabusCompletionPercent: number;
  accuracyPercent: number;
  weakCount: number;
  readinessScore: number;
  statusLabel: 'Exam Ready' | 'On Track' | 'Needs Focus' | 'Critical Prep';
}

export interface ExamTopicItem {
  topicId: string;
  chapter: string;
  topic: string;
  priority: 'high' | 'medium' | 'low';
  priorityReason: string;
  completed: boolean;
  practiceQuestions: Array<{
    question: string;
    answerOutline: string;
    marks: number;
    topic: string;
  }>;
}

export interface ExamMockResult {
  mockId: string;
  title: string;
  scorePercent: number;
  totalQuestions: number;
  correctAnswers: number;
  weakTopics: string[];
  takenAt: string;
}

export interface ExamPlanView {
  examId: string;
  userId: string;
  title: string;
  subject: string;
  examDate: string;
  syllabusDocIds: string[];
  pyqDocIds: string[];
  chapters: Array<{
    chapterName: string;
    weightNote: string;
    topics: ExamTopicItem[];
  }>;
  mockResults: ExamMockResult[];
  disclaimer: string;
  readiness: ExamReadiness;
  createdAt: string;
  updatedAt: string;
}

export interface DoubtEntry {
  doubtId: string;
  userId: string;
  question: string;
  topic: string;
  mode: DoubtMode;
  documentIds: string[];
  hasImage: boolean;
  imageName?: string;
  answer: string;
  steps: string[];
  formulas: string[];
  examples: string[];
  examTips: string[];
  citations: Citation[];
  followUps: Array<{ id: string; question: string; answer: string; createdAt: string }>;
  bookmarked: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GapTopicEvaluation {
  topicId: string;
  unitName: string;
  chapterName: string;
  topic: string;
  status: GapStatus;
  quizAccuracy: number | null;
  quizAttempts: number;
  masteredFlashcards: number;
  tutorScore: number | null;
  roadmapCompleted: boolean;
  evidenceSummary: string;
}

export interface EvaluatedGapReport {
  reportId: string;
  subject: string;
  sourceDocIds: string[];
  sourceDocNames: string[];
  createdAt: string;
  updatedAt: string;
  counts: {
    totalTopics: number;
    completed: number;
    partial: number;
    unstudied: number;
    revisionRequired: number;
  };
  coveragePercent: number;
  nextRecommended: GapTopicEvaluation | null;
  items: GapTopicEvaluation[];
}

export interface GapAnalysisResponse {
  reports: EvaluatedGapReport[];
  overall: {
    totalSubjects: number;
    totalTopics: number;
    completed: number;
    revisionRequired: number;
    unstudied: number;
    coveragePercent: number;
  };
}

export interface JarvisOverview {
  profile: LearningProfile;
  activePath: {
    pathId: string;
    title: string;
    progressPercent: number;
    estimatedCompletionDate: string;
  } | null;
  weakTopics: {
    counts: Record<WeakLevel, number>;
    overallAccuracy: number;
    topWeak: WeakTopicItem[];
  };
  revision: RevisionOverviewResponse['summary'];
  planner: {
    todayTotal: number;
    todayCompleted: number;
    overdueCount: number;
    totalScheduled: number;
  };
  nextExam: {
    examId: string;
    title: string;
    subject: string;
    examDate: string;
    readiness: ExamReadiness;
  } | null;
  gaps: GapAnalysisResponse['overall'];
  doubts: { total: number; bookmarked: number };
  tutor: { topicsTracked: number };
  recommendation: {
    title: string;
    reason: string;
    targetPage: PageRoute;
    priority: 'critical' | 'high' | 'medium';
  };
}
