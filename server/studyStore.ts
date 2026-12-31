import fs from 'fs';
import path from 'path';

export type Difficulty = 'beginner' | 'intermediate' | 'advanced';
export type QuizQuestionType = 'mcq' | 'true_false' | 'short_answer';

export interface StoredQuizQuestion {
  id: string;
  type: QuizQuestionType;
  question: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  topic: string;
  pageRef: number;
  documentName?: string;
}

export interface StoredQuiz {
  quizId: string;
  userId: string;
  documentId: string;
  documentName: string;
  topic: string;
  difficulty: Difficulty;
  quizType: string;
  questionCount: number;
  questions: StoredQuizQuestion[];
  createdAt: string;
}

export interface StoredQuizResult {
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
  evaluatedAnswers: Array<{
    questionId: string;
    question: string;
    topic: string;
    studentAnswer: string;
    correctAnswer: string;
    isCorrect: boolean;
    explanation: string;
    pageRef: number;
  }>;
  completedAt: string;
}

export interface StoredFlashcard {
  cardId: string;
  setId: string;
  userId: string;
  documentId: string;
  documentName: string;
  topic: string;
  difficulty: Difficulty;
  front: string;
  back: string;
  explanation?: string;
  pageRef: number;
  isLearned: boolean;
  isDifficult: boolean;
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StoredFlashcardSet {
  setId: string;
  userId: string;
  title: string;
  documentId: string;
  documentName: string;
  topic: string;
  difficulty: Difficulty;
  cardCount: number;
  createdAt: string;
  updatedAt: string;
  lastStudiedAt?: string;
}

export interface StoredChatMessage {
  messageId: string;
  conversationId: string;
  userId: string;
  role: 'user' | 'assistant';
  content: string;
  documentIds: string[];
  citations: Array<{
    documentId: string;
    fileName: string;
    pageNumber: number;
    unitLabel?: 'page' | 'slide';
    snippet?: string;
  }>;
  foundInDocuments: boolean;
  createdAt: string;
}

interface StudyStoreShape {
  quizzes: Record<string, StoredQuiz>;
  quizResults: Record<string, StoredQuizResult>;
  flashcardSets: Record<string, StoredFlashcardSet>;
  flashcards: Record<string, StoredFlashcard>;
  chatHistory: Record<string, StoredChatMessage>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'study_state.json');

let cache: StudyStoreShape | null = null;

function ensureStore(): StudyStoreShape {
  if (cache) return cache;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(STORE_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) as Partial<StudyStoreShape>;
      cache = {
        quizzes: parsed.quizzes ?? {},
        quizResults: parsed.quizResults ?? {},
        flashcardSets: parsed.flashcardSets ?? {},
        flashcards: parsed.flashcards ?? {},
        chatHistory: parsed.chatHistory ?? {},
      };
      return cache;
    } catch {
      // Recover cleanly on malformed file
    }
  }
  cache = {
    quizzes: {},
    quizResults: {},
    flashcardSets: {},
    flashcards: {},
    chatHistory: {},
  };
  return cache;
}

function persist(store: StudyStoreShape): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = path.resolve(DATA_DIR, `study_state.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(tmpPath, JSON.stringify(store), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

// Quizzes
export function saveStoredQuiz(quiz: StoredQuiz): void {
  const store = ensureStore();
  store.quizzes[quiz.quizId] = quiz;
  persist(store);
}

export function getStoredQuiz(userId: string, quizId: string): StoredQuiz | null {
  const q = ensureStore().quizzes[quizId];
  return q && q.userId === userId ? q : null;
}

export function listStoredQuizzes(userId: string): StoredQuiz[] {
  return Object.values(ensureStore().quizzes)
    .filter((q) => q.userId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function saveStoredQuizResult(result: StoredQuizResult): void {
  const store = ensureStore();
  store.quizResults[result.resultId] = result;
  persist(store);
}

export function listStoredQuizResults(userId: string): StoredQuizResult[] {
  return Object.values(ensureStore().quizResults)
    .filter((r) => r.userId === userId)
    .sort((a, b) => b.completedAt.localeCompare(a.completedAt));
}

// Flashcard Sets & Cards
export function saveStoredFlashcardSetWithCards(
  set: StoredFlashcardSet,
  cards: StoredFlashcard[],
): void {
  const store = ensureStore();
  store.flashcardSets[set.setId] = set;
  for (const c of cards) {
    store.flashcards[c.cardId] = c;
  }
  persist(store);
}

export function listStoredFlashcardSets(userId: string): StoredFlashcardSet[] {
  return Object.values(ensureStore().flashcardSets)
    .filter((s) => s.userId === userId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function listStoredFlashcards(userId: string, setId?: string): StoredFlashcard[] {
  return Object.values(ensureStore().flashcards)
    .filter((c) => c.userId === userId && (!setId || c.setId === setId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getStoredFlashcardSet(userId: string, setId: string): StoredFlashcardSet | null {
  const s = ensureStore().flashcardSets[setId];
  return s && s.userId === userId ? s : null;
}

export function updateStoredFlashcardSet(
  userId: string,
  setId: string,
  updates: Partial<Pick<StoredFlashcardSet, 'title' | 'lastStudiedAt'>>,
): StoredFlashcardSet | null {
  const store = ensureStore();
  const existing = store.flashcardSets[setId];
  if (!existing || existing.userId !== userId) return null;
  const updated: StoredFlashcardSet = {
    ...existing,
    ...(updates.title !== undefined ? { title: updates.title } : {}),
    ...(updates.lastStudiedAt !== undefined ? { lastStudiedAt: updates.lastStudiedAt } : {}),
    updatedAt: new Date().toISOString(),
  };
  store.flashcardSets[setId] = updated;
  persist(store);
  return updated;
}

export function deleteStoredFlashcardSet(userId: string, setId: string): boolean {
  const store = ensureStore();
  const existing = store.flashcardSets[setId];
  if (!existing || existing.userId !== userId) return false;
  delete store.flashcardSets[setId];
  for (const [cardId, card] of Object.entries(store.flashcards)) {
    if (card.userId === userId && card.setId === setId) {
      delete store.flashcards[cardId];
    }
  }
  persist(store);
  return true;
}

// Chat History
export function saveStoredChatMessage(msg: StoredChatMessage): void {
  const store = ensureStore();
  store.chatHistory[msg.messageId] = msg;
  persist(store);
}

export function listStoredChatHistory(userId: string, conversationId?: string): StoredChatMessage[] {
  return Object.values(ensureStore().chatHistory)
    .filter((m) => m.userId === userId && (!conversationId || m.conversationId === conversationId))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function deleteStoredChatConversation(userId: string, conversationId: string): number {
  const store = ensureStore();
  let removed = 0;
  for (const [id, msg] of Object.entries(store.chatHistory)) {
    if (
      msg.userId === userId &&
      (conversationId === 'all' || msg.conversationId === conversationId || msg.messageId === conversationId)
    ) {
      delete store.chatHistory[id];
      removed++;
    }
  }
  if (removed > 0) persist(store);
  return removed;
}
