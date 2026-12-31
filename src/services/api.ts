import { auth } from '../lib/firebase';
import type {
  ChatMessage,
  Citation,
  ConceptExplanation,
  Difficulty,
  Flashcard,
  FlashcardSet,
  GeneratedQuiz,
  QuizEvaluationResult,
  QuizQuestion,
  QuizResultRecord,
  QuizType,
  StudyDocument,
  SummaryMode,
  TopicSummary,
  Difficulty as _Difficulty,
  DoubtEntry,
  DoubtMode,
  ExamPlanView,
  GapAnalysisResponse,
  JarvisOverview,
  LearningPath,
  LearningProfile,
  PlannerPriority,
  PlannerResponse,
  PlannerTaskKind,
  ReviewRating,
  RevisionOverviewResponse,
  StudyPlanTask,
  TopicStatus,
  TutorInteraction,
  TutorTopicMastery,
  WeakTopicAnalysisResponse,
  WeakTopicItem,
  CardSchedule,
  RevisionLog,
} from '../types';

async function getAuthHeaders(isJson = true): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to access this feature.');
  }
  const token = await user.getIdToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (isJson) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

async function parseApiResponse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg =
      typeof data === 'object' && data && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `Request failed with status ${res.status}`;
    throw new Error(errMsg);
  }
  return data as T;
}

export const api = {
  async health(): Promise<{ status: string; aiConfigured: boolean }> {
    const res = await fetch('/api/health');
    return parseApiResponse(res);
  },

  async uploadDocument(
    file: File,
    onProgress?: (pct: number) => void,
  ): Promise<{
    document: StudyDocument;
    message?: string;
    duplicate?: boolean;
    truncatedChunks?: boolean;
    error?: string;
  }> {
    const headers = await getAuthHeaders(false);
    const formData = new FormData();
    formData.append('file', file);

    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/documents/upload');
      xhr.setRequestHeader('Authorization', headers.Authorization);

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && onProgress) {
          const pct = Math.min(82, Math.round((event.loaded / event.total) * 82));
          onProgress(pct);
        }
      };

      xhr.onload = () => {
        if (onProgress) onProgress(100);
        try {
          const parsed = JSON.parse(xhr.responseText || '{}');
          if ((xhr.status >= 200 && xhr.status < 300) || (xhr.status === 422 && parsed.document)) {
            resolve(parsed);
          } else {
            reject(new Error(parsed.error || 'Failed to upload document.'));
          }
        } catch {
          reject(new Error('Invalid server response while uploading document.'));
        }
      };

      xhr.onerror = () => reject(new Error('Network error while uploading document.'));
      xhr.send(formData);
    });
  },

  async listIndexedDocuments(): Promise<StudyDocument[]> {
    const headers = await getAuthHeaders(false);
    const res = await fetch('/api/documents', { headers });
    const data = await parseApiResponse<{ documents: StudyDocument[] }>(res);
    return data.documents;
  },

  async getDocumentContent(documentId: string): Promise<{
    document: StudyDocument;
    pages: Array<{ pageNumber: number; text: string; ocrUsed?: boolean }>;
    hasRawFile: boolean;
  }> {
    const headers = await getAuthHeaders(false);
    const res = await fetch(`/api/documents/${encodeURIComponent(documentId)}/content`, {
      headers,
    });
    return parseApiResponse(res);
  },

  async fetchDocumentBlobUrl(documentId: string): Promise<string> {
    const headers = await getAuthHeaders(false);
    const res = await fetch(`/api/documents/${encodeURIComponent(documentId)}/file`, {
      headers,
    });
    if (!res.ok) {
      throw new Error('Original file preview is unavailable for this document.');
    }
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  },

  async getDocumentStatus(documentId: string): Promise<{
    documentId: string;
    status: StudyDocument['status'];
    ocrStatus?: StudyDocument['ocrStatus'];
    ocrMessage?: string;
    processingStage?: StudyDocument['processingStage'];
    processingStatus?: StudyDocument['processingStage'];
    processingProgress?: number;
    processingError?: string;
    errorMessage?: string;
    embeddingModel?: string;
    embeddingDimension?: number;
    totalPages?: number;
    extractedPages?: number;
    chunkCount?: number;
    indexedChunks?: number;
    processedAt?: string;
    hasRawFile?: boolean;
  }> {
    const headers = await getAuthHeaders(false);
    const res = await fetch(`/api/documents/${encodeURIComponent(documentId)}/status`, {
      headers,
    });
    return parseApiResponse(res);
  },

  async retryDocument(documentId: string): Promise<{
    document?: StudyDocument;
    message?: string;
    error?: string;
    requiresReupload?: boolean;
  }> {
    const headers = await getAuthHeaders(true);
    const res = await fetch(`/api/documents/${encodeURIComponent(documentId)}/retry`, {
      method: 'POST',
      headers,
    });
    const parsed = await res.json().catch(() => ({}));
    if ((res.ok || res.status === 422) && parsed.document) {
      return parsed;
    }
    if (res.status === 404 && parsed.requiresReupload) {
      return {
        requiresReupload: true,
        error:
          parsed.error ||
          'Original file is not stored on the server. Please re-upload this file to run automatic OCR and indexing.',
      };
    }
    throw new Error(parsed.error || 'Retry failed.');
  },

  async deleteIndexedDocument(documentId: string): Promise<void> {
    const headers = await getAuthHeaders(false);
    const res = await fetch(`/api/documents/${encodeURIComponent(documentId)}`, {
      method: 'DELETE',
      headers,
    });
    await parseApiResponse(res);
  },

  async getDocumentChunks(documentId: string): Promise<{
    documentId: string;
    fileName: string;
    chunkCount: number;
    chunks: Array<{ chunkId: string; pageNumber: number; unitLabel?: 'page' | 'slide'; text: string }>;
  }> {
    const headers = await getAuthHeaders(false);
    const res = await fetch(`/api/documents/${encodeURIComponent(documentId)}/chunks`, {
      headers,
    });
    return parseApiResponse(res);
  },

  async askQuestion(payload: {
    question: string;
    documentIds?: string[];
    documentScope?: 'auto' | 'none' | 'selected' | 'all';
    mode?: 'assistant' | 'qa';
    conversationId?: string;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  }): Promise<{
    conversationId?: string;
    answer: string;
    foundInDocuments: boolean;
    answerMode?: 'document' | 'general';
    citations: Citation[];
    reindexRequired?: boolean;
  }> {
    const headers = await getAuthHeaders(true);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 65000);
    try {
      const res = await fetch('/api/chat/ask', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      return await parseApiResponse(res);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error('Request timed out after 65 seconds. Please try again.');
      }
      throw err;
    } finally {
      window.clearTimeout(timer);
    }
  },

  async getChatHistory(conversationId?: string): Promise<ChatMessage[]> {
    const headers = await getAuthHeaders(false);
    const qs = conversationId ? `?conversationId=${encodeURIComponent(conversationId)}` : '';
    const res = await fetch(`/api/chat/history${qs}`, { headers });
    const data = await parseApiResponse<{ messages: ChatMessage[] }>(res);
    return data.messages;
  },

  async deleteChatConversation(conversationId: string): Promise<void> {
    const headers = await getAuthHeaders(false);
    const res = await fetch(`/api/chat/history/${encodeURIComponent(conversationId)}`, {
      method: 'DELETE',
      headers,
    });
    await parseApiResponse(res);
  },

  async explainConcept(payload: {
    topic: string;
    difficulty: Difficulty;
    documentId?: string;
  }): Promise<ConceptExplanation> {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/ai/explain', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    return parseApiResponse(res);
  },

  async summarizeTopic(payload: {
    documentId: string;
    topic?: string;
    mode: SummaryMode;
  }): Promise<TopicSummary> {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/ai/summarize', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    return parseApiResponse(res);
  },

  async generateQuiz(payload: {
    documentId: string;
    topic?: string;
    questionCount: number;
    difficulty: Difficulty;
    quizType: QuizType;
  }): Promise<GeneratedQuiz> {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/quiz/generate', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    return parseApiResponse(res);
  },

  async getQuizHistory(): Promise<{
    quizzes: GeneratedQuiz[];
    results: QuizResultRecord[];
  }> {
    const headers = await getAuthHeaders(false);
    const res = await fetch('/api/quiz/history', { headers });
    return parseApiResponse(res);
  },

  async getQuizById(quizId: string): Promise<GeneratedQuiz> {
    const headers = await getAuthHeaders(false);
    const res = await fetch(`/api/quiz/${encodeURIComponent(quizId)}`, { headers });
    const data = await parseApiResponse<{ quiz: GeneratedQuiz }>(res);
    return data.quiz;
  },

  async submitQuiz(payload: {
    quizId: string;
    documentId?: string;
    documentName?: string;
    topic?: string;
    difficulty?: Difficulty;
    questions: QuizQuestion[];
    answers: Record<string, string>;
  }): Promise<QuizEvaluationResult> {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/quiz/submit', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    return parseApiResponse(res);
  },

  async generateFlashcards(payload: {
    documentId: string;
    topic?: string;
    cardCount: number;
    difficulty?: Difficulty;
  }): Promise<{
    set: FlashcardSet;
    documentId: string;
    documentName: string;
    difficulty: Difficulty;
    cards: Array<
      Pick<
        Flashcard,
        'cardId' | 'setId' | 'documentName' | 'front' | 'back' | 'explanation' | 'topic' | 'pageRef' | 'difficulty'
      >
    >;
  }> {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/ai/flashcards/generate', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    return parseApiResponse(res);
  },

  async getFlashcards(setId?: string): Promise<{ sets: FlashcardSet[]; cards: Flashcard[] }> {
    const headers = await getAuthHeaders(false);
    const qs = setId ? `?setId=${encodeURIComponent(setId)}` : '';
    const res = await fetch(`/api/flashcards${qs}`, { headers });
    return parseApiResponse(res);
  },

  async getFlashcardSet(setId: string): Promise<{ set: FlashcardSet; cards: Flashcard[] }> {
    const headers = await getAuthHeaders(false);
    const res = await fetch(`/api/flashcards/${encodeURIComponent(setId)}`, { headers });
    return parseApiResponse(res);
  },

  async updateFlashcardSet(
    setId: string,
    payload: { title?: string; lastStudiedAt?: string },
  ): Promise<FlashcardSet> {
    const headers = await getAuthHeaders(true);
    const res = await fetch(`/api/flashcards/${encodeURIComponent(setId)}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await parseApiResponse<{ set: FlashcardSet }>(res);
    return data.set;
  },

  async deleteFlashcardSet(setId: string): Promise<void> {
    const headers = await getAuthHeaders(false);
    const res = await fetch(`/api/flashcards/${encodeURIComponent(setId)}`, {
      method: 'DELETE',
      headers,
    });
    await parseApiResponse(res);
  },

  async getServerProgress(): Promise<{
    indexedDocuments: number;
    indexedChunks: number;
    totalPages: number;
    aiConfigured: boolean;
  }> {
    const headers = await getAuthHeaders(false);
    const res = await fetch('/api/progress', { headers });
    return parseApiResponse(res);
  },

  // ============================================================
  // JARVIS LEARNING INTELLIGENCE (8 Advanced Modules)
  // ============================================================
  async getIntelligenceOverview(): Promise<JarvisOverview> {
    const headers = await getAuthHeaders(false);
    const res = await fetch('/api/intelligence/overview', { headers });
    return parseApiResponse(res);
  },

  async getLearningProfile(): Promise<LearningProfile> {
    const headers = await getAuthHeaders(false);
    const res = await fetch('/api/intelligence/profile', { headers });
    const data = await parseApiResponse<{ profile: LearningProfile }>(res);
    return data.profile;
  },

  async updateLearningProfile(payload: Partial<Pick<LearningProfile, 'goals' | 'subjects' | 'currentLevel' | 'targetDate' | 'dailyHours'>>): Promise<LearningProfile> {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/intelligence/profile', {
      method: 'PUT',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await parseApiResponse<{ profile: LearningProfile }>(res);
    return data.profile;
  },

  // 1. Learning Paths
  async getLearningPaths(): Promise<LearningPath[]> {
    const headers = await getAuthHeaders(false);
    const res = await fetch('/api/intelligence/learning-paths', { headers });
    const data = await parseApiResponse<{ paths: LearningPath[] }>(res);
    return data.paths;
  },

  async generateLearningPath(payload: {
    goal: string;
    subjects: string[];
    currentLevel: _Difficulty;
    targetDate: string;
    dailyHours: number;
    documentIds?: string[];
  }): Promise<LearningPath> {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/intelligence/learning-paths/generate', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await parseApiResponse<{ path: LearningPath }>(res);
    return data.path;
  },

  async updateLearningPath(
    pathId: string,
    payload: { topicId?: string; taskId?: string; status?: TopicStatus; autoSyncPerformance?: boolean },
  ): Promise<LearningPath> {
    const headers = await getAuthHeaders(true);
    const res = await fetch(`/api/intelligence/learning-paths/${encodeURIComponent(pathId)}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await parseApiResponse<{ path: LearningPath }>(res);
    return data.path;
  },

  async deleteLearningPath(pathId: string): Promise<void> {
    const headers = await getAuthHeaders(false);
    const res = await fetch(`/api/intelligence/learning-paths/${encodeURIComponent(pathId)}`, {
      method: 'DELETE',
      headers,
    });
    await parseApiResponse(res);
  },

  // 2. Adaptive AI Tutor
  async getTutorState(): Promise<{
    history: TutorInteraction[];
    topicMastery: TutorTopicMastery[];
    weakTopics: WeakTopicItem[];
  }> {
    const headers = await getAuthHeaders(false);
    const res = await fetch('/api/intelligence/tutor/state', { headers });
    return parseApiResponse(res);
  },

  async askAdaptiveTutor(payload: {
    topic: string;
    subject?: string;
    question: string;
    mode: _Difficulty;
    autoAdjust?: boolean;
    documentIds?: string[];
  }): Promise<{
    entry: TutorInteraction;
    effectiveMode: _Difficulty;
    adjustedReason?: string;
    topicMastery: TutorTopicMastery[];
  }> {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/intelligence/tutor/ask', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    return parseApiResponse(res);
  },

  async updateTutorMastery(payload: {
    topic: string;
    subject?: string;
    practiceCorrect?: boolean;
    understandingScore?: number;
  }): Promise<{ mastery: TutorTopicMastery; topicMastery: TutorTopicMastery[] }> {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/intelligence/tutor/mastery', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    return parseApiResponse(res);
  },

  // 3. Weak Topics
  async getWeakTopics(): Promise<WeakTopicAnalysisResponse> {
    const headers = await getAuthHeaders(false);
    const res = await fetch('/api/intelligence/weak-topics', { headers });
    return parseApiResponse(res);
  },

  // 4. SM-2 Spaced Repetition / Revision Centre
  async getRevisionOverview(): Promise<RevisionOverviewResponse> {
    const headers = await getAuthHeaders(false);
    const res = await fetch('/api/intelligence/revision', { headers });
    return parseApiResponse(res);
  },

  async reviewFlashcardCard(payload: {
    cardId: string;
    topic?: string;
    setId?: string;
    rating: ReviewRating;
  }): Promise<{ schedule: CardSchedule; log: RevisionLog }> {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/intelligence/revision/review', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    return parseApiResponse(res);
  },

  // 5. AI Study Planner
  async getPlanner(): Promise<PlannerResponse> {
    const headers = await getAuthHeaders(false);
    const res = await fetch('/api/intelligence/planner', { headers });
    return parseApiResponse(res);
  },

  async generateStudyPlan(payload: {
    subjects: string[];
    dailyHours: number;
    examDate?: string;
    goals?: string;
    days?: number;
  }): Promise<{ createdCount: number; tasks: StudyPlanTask[] }> {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/intelligence/planner/generate', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    return parseApiResponse(res);
  },

  async createPlannerTask(payload: {
    title: string;
    subject: string;
    topic?: string;
    kind: PlannerTaskKind;
    priority: PlannerPriority;
    scheduledDate: string;
    startTime: string;
    durationMinutes: number;
    notes?: string;
  }): Promise<StudyPlanTask> {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/intelligence/planner/tasks', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await parseApiResponse<{ task: StudyPlanTask }>(res);
    return data.task;
  },

  async updatePlannerTask(
    taskId: string,
    payload: Partial<Pick<StudyPlanTask, 'title' | 'subject' | 'topic' | 'kind' | 'priority' | 'scheduledDate' | 'startTime' | 'durationMinutes' | 'completed' | 'notes'>>,
  ): Promise<StudyPlanTask> {
    const headers = await getAuthHeaders(true);
    const res = await fetch(`/api/intelligence/planner/tasks/${encodeURIComponent(taskId)}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await parseApiResponse<{ task: StudyPlanTask }>(res);
    return data.task;
  },

  async deletePlannerTask(taskId: string): Promise<void> {
    const headers = await getAuthHeaders(false);
    const res = await fetch(`/api/intelligence/planner/tasks/${encodeURIComponent(taskId)}`, {
      method: 'DELETE',
      headers,
    });
    await parseApiResponse(res);
  },

  async rescheduleOverdueTasks(dailyHours?: number): Promise<{ rescheduledCount: number; tasks: StudyPlanTask[] }> {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/intelligence/planner/reschedule', {
      method: 'POST',
      headers,
      body: JSON.stringify(dailyHours !== undefined ? { dailyHours } : {}),
    });
    return parseApiResponse(res);
  },

  // 6. Exam Preparation
  async getExamPlans(): Promise<ExamPlanView[]> {
    const headers = await getAuthHeaders(false);
    const res = await fetch('/api/intelligence/exams', { headers });
    const data = await parseApiResponse<{ exams: ExamPlanView[] }>(res);
    return data.exams;
  },

  async generateExamPlan(payload: {
    title: string;
    subject: string;
    examDate: string;
    syllabusDocIds: string[];
    pyqDocIds: string[];
    syllabusText?: string;
  }): Promise<ExamPlanView> {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/intelligence/exams/generate', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await parseApiResponse<{ exam: ExamPlanView }>(res);
    return data.exam;
  },

  async updateExamPlan(
    examId: string,
    payload: { topicId?: string; completed?: boolean; examDate?: string },
  ): Promise<ExamPlanView> {
    const headers = await getAuthHeaders(true);
    const res = await fetch(`/api/intelligence/exams/${encodeURIComponent(examId)}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await parseApiResponse<{ exam: ExamPlanView }>(res);
    return data.exam;
  },

  async recordExamMock(
    examId: string,
    payload: { title: string; totalQuestions: number; correctAnswers: number; weakTopics: string[] },
  ): Promise<ExamPlanView> {
    const headers = await getAuthHeaders(true);
    const res = await fetch(`/api/intelligence/exams/${encodeURIComponent(examId)}/mock`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await parseApiResponse<{ exam: ExamPlanView }>(res);
    return data.exam;
  },

  async deleteExamPlan(examId: string): Promise<void> {
    const headers = await getAuthHeaders(false);
    const res = await fetch(`/api/intelligence/exams/${encodeURIComponent(examId)}`, {
      method: 'DELETE',
      headers,
    });
    await parseApiResponse(res);
  },

  // 7. AI Doubt Solver
  async getDoubts(): Promise<DoubtEntry[]> {
    const headers = await getAuthHeaders(false);
    const res = await fetch('/api/intelligence/doubts', { headers });
    const data = await parseApiResponse<{ doubts: DoubtEntry[] }>(res);
    return data.doubts;
  },

  async solveDoubt(payload: {
    question: string;
    mode: DoubtMode;
    documentIds: string[];
    imageFile?: File | null;
  }): Promise<DoubtEntry> {
    if (payload.imageFile) {
      const headers = await getAuthHeaders(false);
      const fd = new FormData();
      fd.append('question', payload.question);
      fd.append('mode', payload.mode);
      fd.append('documentIds', JSON.stringify(payload.documentIds));
      fd.append('image', payload.imageFile);
      const res = await fetch('/api/intelligence/doubts/solve', {
        method: 'POST',
        headers,
        body: fd,
      });
      const data = await parseApiResponse<{ doubt: DoubtEntry }>(res);
      return data.doubt;
    }
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/intelligence/doubts/solve', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        question: payload.question,
        mode: payload.mode,
        documentIds: payload.documentIds,
      }),
    });
    const data = await parseApiResponse<{ doubt: DoubtEntry }>(res);
    return data.doubt;
  },

  async updateDoubt(
    doubtId: string,
    payload: { bookmarked?: boolean; followUpQuestion?: string },
  ): Promise<DoubtEntry> {
    const headers = await getAuthHeaders(true);
    const res = await fetch(`/api/intelligence/doubts/${encodeURIComponent(doubtId)}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await parseApiResponse<{ doubt: DoubtEntry }>(res);
    return data.doubt;
  },

  async deleteDoubt(doubtId: string): Promise<void> {
    const headers = await getAuthHeaders(false);
    const res = await fetch(`/api/intelligence/doubts/${encodeURIComponent(doubtId)}`, {
      method: 'DELETE',
      headers,
    });
    await parseApiResponse(res);
  },

  // 8. Learning Gap Analysis
  async getGapAnalysis(): Promise<GapAnalysisResponse> {
    const headers = await getAuthHeaders(false);
    const res = await fetch('/api/intelligence/gaps', { headers });
    return parseApiResponse(res);
  },

  async extractSyllabusGaps(payload: {
    subject: string;
    documentIds: string[];
    syllabusText?: string;
  }): Promise<GapAnalysisResponse> {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/intelligence/gaps/extract', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    return parseApiResponse(res);
  },

  async deleteGapReport(reportId: string): Promise<void> {
    const headers = await getAuthHeaders(false);
    const res = await fetch(`/api/intelligence/gaps/${encodeURIComponent(reportId)}`, {
      method: 'DELETE',
      headers,
    });
    await parseApiResponse(res);
  },
};
