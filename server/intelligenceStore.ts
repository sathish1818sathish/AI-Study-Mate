import fs from 'fs';
import path from 'path';
import type { Difficulty } from './studyStore.ts';

export type ReviewRating = 'again' | 'hard' | 'good' | 'easy';
export type TopicStatus = 'pending' | 'ongoing' | 'completed';
export type PlannerTaskKind = 'study' | 'revision' | 'practice_test';
export type PlannerPriority = 'low' | 'medium' | 'high' | 'critical';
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
  targetDate: string; // YYYY-MM-DD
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
  practiceQuestions?: Array<{
    question: string;
    hint: string;
    answer: string;
  }>;
  citations?: Array<{
    documentId: string;
    fileName: string;
    pageNumber: number;
    unitLabel?: 'page' | 'slide';
  }>;
  createdAt: string;
}

export interface TutorTopicMastery {
  topicKey: string;
  topic: string;
  subject: string;
  currentDifficulty: Difficulty;
  understandingScore: number; // 0-100
  sessionsCount: number;
  correctPracticeCount: number;
  totalPracticeCount: number;
  lastPracticedAt: string;
}

export interface TutorUserState {
  userId: string;
  history: TutorInteraction[];
  topicMastery: Record<string, TutorTopicMastery>;
  updatedAt: string;
}

export interface WeakTopicSnapshot {
  snapshotDate: string; // YYYY-MM-DD
  topics: Array<{
    topicKey: string;
    topic: string;
    accuracyPercent: number;
    mistakes: number;
    attempts: number;
    level: 'strong' | 'average' | 'needs_improvement' | 'critical';
  }>;
}

export interface CardSchedule {
  cardId: string;
  userId: string;
  setId?: string;
  topic: string;
  easeFactor: number; // min 1.3, default 2.5
  intervalDays: number;
  repetitions: number;
  lapses: number;
  dueDate: string; // ISO string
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

export interface StudyPlanTask {
  taskId: string;
  userId: string;
  title: string;
  subject: string;
  topic: string;
  kind: PlannerTaskKind;
  priority: PlannerPriority;
  scheduledDate: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  durationMinutes: number;
  completed: boolean;
  completedAt?: string;
  rescheduledCount: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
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

export interface ExamPlan {
  examId: string;
  userId: string;
  title: string;
  subject: string;
  examDate: string; // YYYY-MM-DD
  syllabusDocIds: string[];
  pyqDocIds: string[];
  syllabusTextPreview?: string;
  chapters: Array<{
    chapterName: string;
    weightNote: string;
    topics: ExamTopicItem[];
  }>;
  mockResults: ExamMockResult[];
  disclaimer: string;
  createdAt: string;
  updatedAt: string;
}

export interface DoubtFollowUp {
  id: string;
  question: string;
  answer: string;
  createdAt: string;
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
  citations: Array<{
    documentId: string;
    fileName: string;
    pageNumber: number;
    unitLabel?: 'page' | 'slide';
    snippet?: string;
  }>;
  followUps: DoubtFollowUp[];
  bookmarked: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SyllabusTopicRef {
  topicId: string;
  topic: string;
  keywords: string[];
}

export interface SyllabusUnitRef {
  unitName: string;
  chapters: Array<{
    chapterName: string;
    topics: SyllabusTopicRef[];
  }>;
}

export interface SyllabusReport {
  reportId: string;
  userId: string;
  subject: string;
  sourceDocIds: string[];
  sourceDocNames: string[];
  units: SyllabusUnitRef[];
  createdAt: string;
  updatedAt: string;
}

interface IntelligenceStoreShape {
  learningProfiles: Record<string, LearningProfile>;
  learningPaths: Record<string, LearningPath>;
  tutorStates: Record<string, TutorUserState>;
  weakTopicSnapshots: Record<string, WeakTopicSnapshot[]>;
  cardSchedules: Record<string, CardSchedule>; // keyed by `${userId}::${cardId}`
  revisionLogs: Record<string, RevisionLog>;
  plannerTasks: Record<string, StudyPlanTask>;
  examPlans: Record<string, ExamPlan>;
  doubts: Record<string, DoubtEntry>;
  syllabusReports: Record<string, SyllabusReport>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'intelligence_state.json');

let cache: IntelligenceStoreShape | null = null;

function emptyStore(): IntelligenceStoreShape {
  return {
    learningProfiles: {},
    learningPaths: {},
    tutorStates: {},
    weakTopicSnapshots: {},
    cardSchedules: {},
    revisionLogs: {},
    plannerTasks: {},
    examPlans: {},
    doubts: {},
    syllabusReports: {},
  };
}

function ensureStore(): IntelligenceStoreShape {
  if (cache) return cache;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(STORE_PATH)) {
    try {
      const parsed = JSON.parse(
        fs.readFileSync(STORE_PATH, 'utf8'),
      ) as Partial<IntelligenceStoreShape>;
      cache = {
        learningProfiles: parsed.learningProfiles ?? {},
        learningPaths: parsed.learningPaths ?? {},
        tutorStates: parsed.tutorStates ?? {},
        weakTopicSnapshots: parsed.weakTopicSnapshots ?? {},
        cardSchedules: parsed.cardSchedules ?? {},
        revisionLogs: parsed.revisionLogs ?? {},
        plannerTasks: parsed.plannerTasks ?? {},
        examPlans: parsed.examPlans ?? {},
        doubts: parsed.doubts ?? {},
        syllabusReports: parsed.syllabusReports ?? {},
      };
      return cache;
    } catch {
      // Recover cleanly on malformed file
    }
  }
  cache = emptyStore();
  return cache;
}

function persist(store: IntelligenceStoreShape): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = path.resolve(
    DATA_DIR,
    `intelligence_state.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`,
  );
  fs.writeFileSync(tmpPath, JSON.stringify(store), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

// Testing helper (used only by isolated unit tests if overriding path via reload)
export function reloadIntelligenceStoreCache(): void {
  cache = null;
}

// Learning Profile
export function getLearningProfile(userId: string): LearningProfile {
  const existing = ensureStore().learningProfiles[userId];
  if (existing) return existing;
  const target = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return {
    userId,
    goals: [],
    subjects: [],
    currentLevel: 'intermediate',
    targetDate: target,
    dailyHours: 2,
    updatedAt: new Date().toISOString(),
  };
}

export function saveLearningProfile(profile: LearningProfile): LearningProfile {
  const store = ensureStore();
  const saved = { ...profile, updatedAt: new Date().toISOString() };
  store.learningProfiles[profile.userId] = saved;
  persist(store);
  return saved;
}

// Learning Paths
export function listLearningPaths(userId: string): LearningPath[] {
  return Object.values(ensureStore().learningPaths)
    .filter((p) => p.userId === userId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getLearningPath(userId: string, pathId: string): LearningPath | null {
  const p = ensureStore().learningPaths[pathId];
  return p && p.userId === userId ? p : null;
}

export function saveLearningPath(lp: LearningPath): LearningPath {
  const store = ensureStore();
  const next = { ...lp, updatedAt: new Date().toISOString() };
  store.learningPaths[lp.pathId] = next;
  persist(store);
  return next;
}

export function deleteLearningPath(userId: string, pathId: string): boolean {
  const store = ensureStore();
  const existing = store.learningPaths[pathId];
  if (!existing || existing.userId !== userId) return false;
  delete store.learningPaths[pathId];
  persist(store);
  return true;
}

// Adaptive Tutor State
export function getTutorState(userId: string): TutorUserState {
  const store = ensureStore();
  const existing = store.tutorStates[userId];
  if (existing) return existing;
  return {
    userId,
    history: [],
    topicMastery: {},
    updatedAt: new Date().toISOString(),
  };
}

export function saveTutorState(state: TutorUserState): TutorUserState {
  const store = ensureStore();
  const trimmedHistory = state.history.slice(-80);
  const next: TutorUserState = {
    ...state,
    history: trimmedHistory,
    updatedAt: new Date().toISOString(),
  };
  store.tutorStates[state.userId] = next;
  persist(store);
  return next;
}

// Weak Topic Snapshots
export function getWeakTopicSnapshots(userId: string): WeakTopicSnapshot[] {
  return ensureStore().weakTopicSnapshots[userId] ?? [];
}

export function upsertWeakTopicSnapshot(userId: string, snapshot: WeakTopicSnapshot): void {
  const store = ensureStore();
  const existing = [...(store.weakTopicSnapshots[userId] ?? [])];
  const idx = existing.findIndex((s) => s.snapshotDate === snapshot.snapshotDate);
  if (idx >= 0) {
    existing[idx] = snapshot;
  } else {
    existing.push(snapshot);
  }
  existing.sort((a, b) => a.snapshotDate.localeCompare(b.snapshotDate));
  store.weakTopicSnapshots[userId] = existing.slice(-30);
  persist(store);
}

// SM-2 Card Schedules & Revision Logs
function scheduleKey(userId: string, cardId: string): string {
  return `${userId}::${cardId}`;
}

export function getCardSchedule(userId: string, cardId: string): CardSchedule | null {
  const s = ensureStore().cardSchedules[scheduleKey(userId, cardId)];
  return s && s.userId === userId ? s : null;
}

export function listCardSchedules(userId: string): CardSchedule[] {
  return Object.values(ensureStore().cardSchedules).filter((s) => s.userId === userId);
}

export function saveCardSchedule(schedule: CardSchedule): CardSchedule {
  const store = ensureStore();
  const saved = { ...schedule, updatedAt: new Date().toISOString() };
  store.cardSchedules[scheduleKey(schedule.userId, schedule.cardId)] = saved;
  persist(store);
  return saved;
}

export function saveRevisionLog(log: RevisionLog): RevisionLog {
  const store = ensureStore();
  store.revisionLogs[log.logId] = log;
  persist(store);
  return log;
}

export function listRevisionLogs(userId: string, limit = 100): RevisionLog[] {
  return Object.values(ensureStore().revisionLogs)
    .filter((l) => l.userId === userId)
    .sort((a, b) => b.reviewedAt.localeCompare(a.reviewedAt))
    .slice(0, limit);
}

// Study Planner Tasks
export function listPlannerTasks(userId: string): StudyPlanTask[] {
  return Object.values(ensureStore().plannerTasks)
    .filter((t) => t.userId === userId)
    .sort((a, b) => {
      const dateCmp = a.scheduledDate.localeCompare(b.scheduledDate);
      if (dateCmp !== 0) return dateCmp;
      return a.startTime.localeCompare(b.startTime);
    });
}

export function getPlannerTask(userId: string, taskId: string): StudyPlanTask | null {
  const t = ensureStore().plannerTasks[taskId];
  return t && t.userId === userId ? t : null;
}

export function savePlannerTask(task: StudyPlanTask): StudyPlanTask {
  const store = ensureStore();
  const saved = { ...task, updatedAt: new Date().toISOString() };
  store.plannerTasks[task.taskId] = saved;
  persist(store);
  return saved;
}

export function savePlannerTasksBatch(tasks: StudyPlanTask[]): void {
  if (tasks.length === 0) return;
  const store = ensureStore();
  const now = new Date().toISOString();
  for (const t of tasks) {
    store.plannerTasks[t.taskId] = { ...t, updatedAt: now };
  }
  persist(store);
}

export function deletePlannerTask(userId: string, taskId: string): boolean {
  const store = ensureStore();
  const existing = store.plannerTasks[taskId];
  if (!existing || existing.userId !== userId) return false;
  delete store.plannerTasks[taskId];
  persist(store);
  return true;
}

// Exam Plans
export function listExamPlans(userId: string): ExamPlan[] {
  return Object.values(ensureStore().examPlans)
    .filter((e) => e.userId === userId)
    .sort((a, b) => a.examDate.localeCompare(b.examDate));
}

export function getExamPlan(userId: string, examId: string): ExamPlan | null {
  const e = ensureStore().examPlans[examId];
  return e && e.userId === userId ? e : null;
}

export function saveExamPlan(plan: ExamPlan): ExamPlan {
  const store = ensureStore();
  const saved = { ...plan, updatedAt: new Date().toISOString() };
  store.examPlans[plan.examId] = saved;
  persist(store);
  return saved;
}

export function deleteExamPlan(userId: string, examId: string): boolean {
  const store = ensureStore();
  const existing = store.examPlans[examId];
  if (!existing || existing.userId !== userId) return false;
  delete store.examPlans[examId];
  persist(store);
  return true;
}

// Doubts
export function listDoubts(userId: string): DoubtEntry[] {
  return Object.values(ensureStore().doubts)
    .filter((d) => d.userId === userId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getDoubt(userId: string, doubtId: string): DoubtEntry | null {
  const d = ensureStore().doubts[doubtId];
  return d && d.userId === userId ? d : null;
}

export function saveDoubt(doubt: DoubtEntry): DoubtEntry {
  const store = ensureStore();
  const saved = { ...doubt, updatedAt: new Date().toISOString() };
  store.doubts[doubt.doubtId] = saved;
  persist(store);
  return saved;
}

export function deleteDoubt(userId: string, doubtId: string): boolean {
  const store = ensureStore();
  const existing = store.doubts[doubtId];
  if (!existing || existing.userId !== userId) return false;
  delete store.doubts[doubtId];
  persist(store);
  return true;
}

// Syllabus Reports (for Learning Gap Analysis)
export function listSyllabusReports(userId: string): SyllabusReport[] {
  return Object.values(ensureStore().syllabusReports)
    .filter((r) => r.userId === userId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getSyllabusReport(userId: string, reportId: string): SyllabusReport | null {
  const r = ensureStore().syllabusReports[reportId];
  return r && r.userId === userId ? r : null;
}

export function saveSyllabusReport(report: SyllabusReport): SyllabusReport {
  const store = ensureStore();
  const saved = { ...report, updatedAt: new Date().toISOString() };
  store.syllabusReports[report.reportId] = saved;
  persist(store);
  return saved;
}

export function deleteSyllabusReport(userId: string, reportId: string): boolean {
  const store = ensureStore();
  const existing = store.syllabusReports[reportId];
  if (!existing || existing.userId !== userId) return false;
  delete store.syllabusReports[reportId];
  persist(store);
  return true;
}
