import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  ChatMessage,
  Flashcard,
  FlashcardSet,
  GeneratedQuiz,
  LearningProgress,
  QuizResultRecord,
  StudyDocument,
  StudyNote,
  UserProfile,
} from '../types';

function safeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  return `${prefix}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

function toIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function clip(value: string | undefined | null, max: number): string {
  return (value ?? '').slice(0, max);
}

// Users
export async function getUserProfile(userId: string): Promise<UserProfile | null> {
  const path = `users/${userId}`;
  try {
    const snap = await getDoc(doc(db, 'users', userId));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      userId: String(d.userId),
      displayName: String(d.displayName),
      email: String(d.email),
      photoURL: String(d.photoURL ?? ''),
      institution: String(d.institution ?? ''),
      department: String(d.department ?? ''),
      themePreference: d.themePreference === 'dark' ? 'dark' : 'light',
      createdAt: toIso(d.createdAt),
      updatedAt: toIso(d.updatedAt),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function createOrEnsureUserProfile(input: {
  userId: string;
  displayName: string;
  email: string;
  photoURL?: string;
}): Promise<UserProfile> {
  const existing = await getUserProfile(input.userId);
  if (existing) return existing;

  const path = `users/${input.userId}`;
  const profileData = {
    userId: input.userId,
    displayName: clip(input.displayName.trim() || 'Student', 120),
    email: clip(input.email.trim(), 200),
    photoURL: clip(input.photoURL ?? '', 500),
    institution: '',
    department: '',
    themePreference: 'light' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', input.userId), profileData);
    return {
      ...profileData,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateUserProfile(
  userId: string,
  updates: Partial<Pick<UserProfile, 'displayName' | 'photoURL' | 'institution' | 'department' | 'themePreference'>>,
): Promise<void> {
  const path = `users/${userId}`;
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.displayName !== undefined) payload.displayName = clip(updates.displayName.trim() || 'Student', 120);
  if (updates.photoURL !== undefined) payload.photoURL = clip(updates.photoURL.trim(), 500);
  if (updates.institution !== undefined) payload.institution = clip(updates.institution.trim(), 160);
  if (updates.department !== undefined) payload.department = clip(updates.department.trim(), 160);
  if (updates.themePreference !== undefined) {
    payload.themePreference = updates.themePreference === 'dark' ? 'dark' : 'light';
  }

  try {
    await updateDoc(doc(db, 'users', userId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// Documents
export async function listStudyDocuments(userId: string): Promise<StudyDocument[]> {
  try {
    const q = query(
      collection(db, 'documents'),
      where('userId', '==', userId),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((s) => {
        const d = s.data();
        return {
          documentId: String(d.documentId),
          userId: String(d.userId),
          fileName: String(d.fileName),
          fileType: d.fileType ? (String(d.fileType) as StudyDocument['fileType']) : undefined,
          unitLabel: d.unitLabel === 'slide' ? ('slide' as const) : ('page' as const),
          fileSizeBytes: Number(d.fileSizeBytes ?? 0),
          totalPages: Number(d.totalPages ?? 0),
          extractedPages: Number(d.extractedPages ?? 0),
          chunkCount: Number(d.chunkCount ?? 0),
          contentHash: d.contentHash ? String(d.contentHash) : undefined,
          status: (d.status as StudyDocument['status']) ?? 'ready',
          ocrStatus: d.ocrStatus ? (String(d.ocrStatus) as StudyDocument['ocrStatus']) : undefined,
          ocrMessage: d.ocrMessage ? String(d.ocrMessage) : undefined,
          processingStage: d.processingStage ? (String(d.processingStage) as StudyDocument['processingStage']) : undefined,
          processingProgress: d.processingProgress !== undefined ? Number(d.processingProgress) : undefined,
          processingError: d.processingError ? String(d.processingError) : undefined,
          embeddingModel: d.embeddingModel ? String(d.embeddingModel) : undefined,
          embeddingDimension: d.embeddingDimension !== undefined ? Number(d.embeddingDimension) : undefined,
          summaryPreview: String(d.summaryPreview ?? ''),
          uploadedAt: toIso(d.uploadedAt),
          processedAt: d.processedAt ? toIso(d.processedAt) : undefined,
          updatedAt: toIso(d.updatedAt),
        };
      })
      .sort((a, b) => (b.uploadedAt ?? '').localeCompare(a.uploadedAt ?? ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'documents');
  }
}

export async function saveStudyDocument(studyDoc: StudyDocument): Promise<void> {
  const path = `documents/${studyDoc.documentId}`;
  const payload: Record<string, unknown> = {
    documentId: studyDoc.documentId,
    userId: studyDoc.userId,
    fileName: clip(studyDoc.fileName, 200),
    fileSizeBytes: Math.min(32000000, Math.max(0, Math.round(studyDoc.fileSizeBytes))),
    totalPages: Math.min(5000, Math.max(0, Math.round(studyDoc.totalPages))),
    extractedPages: Math.min(5000, Math.max(0, Math.round(studyDoc.extractedPages))),
    chunkCount: Math.min(500, Math.max(0, Math.round(studyDoc.chunkCount))),
    status: studyDoc.status,
    summaryPreview: clip(studyDoc.summaryPreview, 600),
    uploadedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (studyDoc.fileType) payload.fileType = clip(studyDoc.fileType, 16);
  if (studyDoc.unitLabel) payload.unitLabel = studyDoc.unitLabel;
  if (studyDoc.ocrStatus) payload.ocrStatus = studyDoc.ocrStatus;
  if (studyDoc.ocrMessage !== undefined) payload.ocrMessage = clip(studyDoc.ocrMessage, 400);
  if (studyDoc.contentHash) payload.contentHash = clip(studyDoc.contentHash, 128);
  if (studyDoc.processingError !== undefined) {
    payload.processingError = clip(studyDoc.processingError, 500);
  }
  if (studyDoc.processingStage) payload.processingStage = clip(studyDoc.processingStage, 32);
  if (studyDoc.processingProgress !== undefined) {
    payload.processingProgress = Math.min(100, Math.max(0, Math.round(studyDoc.processingProgress)));
  }
  if (studyDoc.embeddingModel) payload.embeddingModel = clip(studyDoc.embeddingModel, 64);
  if (studyDoc.embeddingDimension !== undefined) {
    payload.embeddingDimension = Math.min(8192, Math.max(0, Math.round(studyDoc.embeddingDimension)));
  }
  if (studyDoc.processedAt) payload.processedAt = clip(studyDoc.processedAt, 64);

  try {
    await setDoc(doc(db, 'documents', studyDoc.documentId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateStudyDocumentRecord(studyDoc: StudyDocument): Promise<void> {
  const path = `documents/${studyDoc.documentId}`;
  const payload: Record<string, unknown> = {
    status: studyDoc.status,
    totalPages: Math.min(5000, Math.max(0, Math.round(studyDoc.totalPages))),
    extractedPages: Math.min(5000, Math.max(0, Math.round(studyDoc.extractedPages))),
    chunkCount: Math.min(500, Math.max(0, Math.round(studyDoc.chunkCount))),
    summaryPreview: clip(studyDoc.summaryPreview, 600),
    updatedAt: serverTimestamp(),
  };
  if (studyDoc.fileType) payload.fileType = clip(studyDoc.fileType, 16);
  if (studyDoc.unitLabel) payload.unitLabel = studyDoc.unitLabel;
  if (studyDoc.ocrStatus) payload.ocrStatus = studyDoc.ocrStatus;
  if (studyDoc.ocrMessage !== undefined) payload.ocrMessage = clip(studyDoc.ocrMessage, 400);
  if (studyDoc.contentHash) payload.contentHash = clip(studyDoc.contentHash, 128);
  payload.processingError = clip(studyDoc.processingError ?? '', 500);
  if (studyDoc.processingStage) payload.processingStage = clip(studyDoc.processingStage, 32);
  if (studyDoc.processingProgress !== undefined) {
    payload.processingProgress = Math.min(100, Math.max(0, Math.round(studyDoc.processingProgress)));
  }
  if (studyDoc.embeddingModel) payload.embeddingModel = clip(studyDoc.embeddingModel, 64);
  if (studyDoc.embeddingDimension !== undefined) {
    payload.embeddingDimension = Math.min(8192, Math.max(0, Math.round(studyDoc.embeddingDimension)));
  }
  if (studyDoc.processedAt) payload.processedAt = clip(studyDoc.processedAt, 64);

  try {
    await updateDoc(doc(db, 'documents', studyDoc.documentId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteStudyDocumentRecord(documentId: string): Promise<void> {
  const path = `documents/${documentId}`;
  try {
    await deleteDoc(doc(db, 'documents', documentId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// Chat History
export async function listChatMessages(userId: string): Promise<ChatMessage[]> {
  try {
    const q = query(
      collection(db, 'chat_history'),
      where('userId', '==', userId),
      limit(120),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((s) => {
        const d = s.data();
        return {
          messageId: String(d.messageId),
          conversationId: d.conversationId ? String(d.conversationId) : undefined,
          userId: String(d.userId),
          role: d.role === 'assistant' ? ('assistant' as const) : ('user' as const),
          content: String(d.content),
          documentIds: Array.isArray(d.documentIds) ? d.documentIds.map(String) : [],
          citations: Array.isArray(d.citations) ? d.citations : [],
          foundInDocuments: Boolean(d.foundInDocuments),
          createdAt: toIso(d.createdAt),
        };
      })
      .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'chat_history');
  }
}

export async function saveChatMessage(input: Omit<ChatMessage, 'messageId' | 'createdAt'>): Promise<ChatMessage> {
  const messageId = safeId('msg');
  const path = `chat_history/${messageId}`;
  const citations = input.citations.slice(0, 12).map((c) => ({
    documentId: clip(c.documentId, 128),
    fileName: clip(c.fileName, 200),
    pageNumber: Number(c.pageNumber ?? 1),
    unitLabel: c.unitLabel === 'slide' ? ('slide' as const) : ('page' as const),
    snippet: clip(c.snippet ?? '', 300),
  }));
  const documentIds = input.documentIds.slice(0, 20).map((id) => clip(id, 128));
  const payload: Record<string, unknown> = {
    messageId,
    userId: input.userId,
    role: input.role,
    content: clip(input.content, 12000),
    documentIds,
    citations,
    foundInDocuments: Boolean(input.foundInDocuments),
    createdAt: serverTimestamp(),
  };
  if (input.conversationId) {
    payload.conversationId = clip(input.conversationId, 128);
  }

  try {
    await setDoc(doc(db, 'chat_history', messageId), payload);
    return {
      messageId,
      ...input,
      documentIds,
      citations,
      createdAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function clearChatHistory(messages: ChatMessage[]): Promise<void> {
  try {
    const batch = writeBatch(db);
    for (const m of messages.slice(0, 400)) {
      batch.delete(doc(db, 'chat_history', m.messageId));
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'chat_history');
  }
}

// Quizzes & Results
export async function saveQuiz(quiz: GeneratedQuiz & { userId: string }): Promise<void> {
  const path = `quizzes/${quiz.quizId}`;
  const payload: Record<string, unknown> = {
    quizId: quiz.quizId,
    userId: quiz.userId,
    documentId: clip(quiz.documentId, 128),
    documentName: clip(quiz.documentName, 200),
    topic: clip(quiz.topic, 200),
    difficulty: quiz.difficulty,
    questionCount: Math.min(20, Math.max(1, quiz.questions.length)),
    questions: quiz.questions.slice(0, 20),
    createdAt: serverTimestamp(),
  };
  if (quiz.quizType) {
    payload.quizType = clip(quiz.quizType, 32);
  }
  try {
    await setDoc(doc(db, 'quizzes', quiz.quizId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listQuizzes(userId: string): Promise<GeneratedQuiz[]> {
  try {
    const q = query(collection(db, 'quizzes'), where('userId', '==', userId), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((s) => {
        const d = s.data();
        return {
          quizId: String(d.quizId),
          userId: String(d.userId),
          documentId: String(d.documentId),
          documentName: String(d.documentName),
          topic: String(d.topic),
          difficulty: (d.difficulty as GeneratedQuiz['difficulty']) ?? 'intermediate',
          quizType: d.quizType ? (String(d.quizType) as GeneratedQuiz['quizType']) : undefined,
          questionCount: Number(d.questionCount ?? 0),
          questions: Array.isArray(d.questions) ? d.questions : [],
          createdAt: toIso(d.createdAt),
        };
      })
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'quizzes');
  }
}

export async function getQuizRecord(quizId: string): Promise<GeneratedQuiz | null> {
  const path = `quizzes/${quizId}`;
  try {
    const snap = await getDoc(doc(db, 'quizzes', quizId));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      quizId: String(d.quizId),
      userId: String(d.userId),
      documentId: String(d.documentId),
      documentName: String(d.documentName),
      topic: String(d.topic),
      difficulty: (d.difficulty as GeneratedQuiz['difficulty']) ?? 'intermediate',
      quizType: d.quizType ? (String(d.quizType) as GeneratedQuiz['quizType']) : undefined,
      questionCount: Number(d.questionCount ?? 0),
      questions: Array.isArray(d.questions) ? d.questions : [],
      createdAt: toIso(d.createdAt),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function listQuizResults(userId: string): Promise<QuizResultRecord[]> {
  try {
    const q = query(
      collection(db, 'quiz_results'),
      where('userId', '==', userId),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((s) => {
        const d = s.data();
        return {
          resultId: String(d.resultId),
          userId: String(d.userId),
          quizId: String(d.quizId),
          documentId: String(d.documentId),
          documentName: String(d.documentName),
          topic: String(d.topic),
          difficulty: (d.difficulty as QuizResultRecord['difficulty']) ?? 'intermediate',
          totalQuestions: Number(d.totalQuestions ?? 0),
          correctAnswers: Number(d.correctAnswers ?? 0),
          scorePercent: Number(d.scorePercent ?? 0),
          weakTopics: Array.isArray(d.weakTopics) ? d.weakTopics.map(String) : [],
          completedAt: toIso(d.completedAt),
        };
      })
      .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'quiz_results');
  }
}

export async function saveQuizResult(
  input: Omit<QuizResultRecord, 'resultId' | 'completedAt'>,
): Promise<QuizResultRecord> {
  const resultId = safeId('res');
  const path = `quiz_results/${resultId}`;
  const weakTopics = input.weakTopics.slice(0, 20).map((t) => clip(t, 120));

  try {
    await setDoc(doc(db, 'quiz_results', resultId), {
      resultId,
      userId: input.userId,
      quizId: clip(input.quizId, 128),
      documentId: clip(input.documentId, 128),
      documentName: clip(input.documentName, 200),
      topic: clip(input.topic, 200),
      difficulty: input.difficulty,
      totalQuestions: Math.min(20, Math.max(1, input.totalQuestions)),
      correctAnswers: Math.min(input.totalQuestions, Math.max(0, input.correctAnswers)),
      scorePercent: Math.min(100, Math.max(0, Math.round(input.scorePercent))),
      weakTopics,
      completedAt: serverTimestamp(),
    });
    return {
      resultId,
      ...input,
      weakTopics,
      completedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// Flashcard Sets
export async function listFlashcardSets(userId: string): Promise<FlashcardSet[]> {
  try {
    const q = query(collection(db, 'flashcard_sets'), where('userId', '==', userId), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((s) => {
        const d = s.data();
        return {
          setId: String(d.setId),
          userId: String(d.userId),
          title: String(d.title),
          documentId: String(d.documentId),
          documentName: String(d.documentName),
          topic: String(d.topic),
          difficulty: (d.difficulty as FlashcardSet['difficulty']) ?? 'intermediate',
          cardCount: Number(d.cardCount ?? 0),
          lastStudiedAt: d.lastStudiedAt ? String(d.lastStudiedAt) : undefined,
          createdAt: toIso(d.createdAt),
          updatedAt: toIso(d.updatedAt),
        };
      })
      .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'flashcard_sets');
  }
}

export async function saveFlashcardSet(set: FlashcardSet): Promise<void> {
  const path = `flashcard_sets/${set.setId}`;
  try {
    await setDoc(doc(db, 'flashcard_sets', set.setId), {
      setId: set.setId,
      userId: set.userId,
      title: clip(set.title, 140),
      documentId: clip(set.documentId, 128),
      documentName: clip(set.documentName, 200),
      topic: clip(set.topic, 160),
      difficulty: set.difficulty,
      cardCount: Math.min(50, Math.max(1, Math.round(set.cardCount))),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function renameFlashcardSet(setId: string, title: string): Promise<void> {
  const path = `flashcard_sets/${setId}`;
  try {
    await updateDoc(doc(db, 'flashcard_sets', setId), {
      title: clip(title.trim(), 140),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function touchFlashcardSet(setId: string): Promise<void> {
  const path = `flashcard_sets/${setId}`;
  try {
    await updateDoc(doc(db, 'flashcard_sets', setId), {
      lastStudiedAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteFlashcardSetWithCards(
  setId: string,
  cardsInSet: Flashcard[],
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'flashcard_sets', setId));
    for (const c of cardsInSet.slice(0, 400)) {
      batch.delete(doc(db, 'flashcards', c.cardId));
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `flashcard_sets/${setId}`);
  }
}

// Flashcards
export async function listFlashcards(userId: string): Promise<Flashcard[]> {
  try {
    const q = query(
      collection(db, 'flashcards'),
      where('userId', '==', userId),
      limit(400),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((s) => {
        const d = s.data();
        return {
          cardId: String(d.cardId),
          setId: d.setId ? String(d.setId) : undefined,
          userId: String(d.userId),
          documentId: String(d.documentId),
          documentName: String(d.documentName),
          topic: String(d.topic),
          difficulty: d.difficulty ? (String(d.difficulty) as Flashcard['difficulty']) : undefined,
          front: String(d.front),
          back: String(d.back),
          explanation: d.explanation ? String(d.explanation) : undefined,
          pageRef: Number(d.pageRef ?? 1),
          isLearned: Boolean(d.isLearned),
          isDifficult: Boolean(d.isDifficult),
          isFavorite: Boolean(d.isFavorite),
          createdAt: toIso(d.createdAt),
          updatedAt: toIso(d.updatedAt),
        };
      })
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'flashcards');
  }
}

export async function saveFlashcardsBatch(cards: Flashcard[]): Promise<void> {
  try {
    const batch = writeBatch(db);
    for (const c of cards.slice(0, 40)) {
      const payload: Record<string, unknown> = {
        cardId: c.cardId,
        userId: c.userId,
        documentId: clip(c.documentId, 128),
        documentName: clip(c.documentName, 200),
        topic: clip(c.topic, 160),
        front: clip(c.front, 1000),
        back: clip(c.back, 2000),
        pageRef: Math.min(5000, Math.max(0, Math.round(c.pageRef || 1))),
        isLearned: Boolean(c.isLearned),
        isFavorite: Boolean(c.isFavorite),
        isDifficult: Boolean(c.isDifficult),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (c.setId) payload.setId = clip(c.setId, 128);
      if (c.difficulty) payload.difficulty = c.difficulty;
      if (c.explanation !== undefined) payload.explanation = clip(c.explanation, 1500);
      batch.set(doc(db, 'flashcards', c.cardId), payload);
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'flashcards');
  }
}

export async function updateFlashcardFlags(
  cardId: string,
  updates: Partial<Pick<Flashcard, 'isLearned' | 'isDifficult' | 'isFavorite'>>,
): Promise<void> {
  const path = `flashcards/${cardId}`;
  try {
    await updateDoc(doc(db, 'flashcards', cardId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteFlashcard(cardId: string): Promise<void> {
  const path = `flashcards/${cardId}`;
  try {
    await deleteDoc(doc(db, 'flashcards', cardId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// Study Notes (Saved Explanations & Summaries)
export async function listStudyNotes(userId: string): Promise<StudyNote[]> {
  try {
    const q = query(
      collection(db, 'study_notes'),
      where('userId', '==', userId),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((s) => {
        const d = s.data();
        return {
          noteId: String(d.noteId),
          userId: String(d.userId),
          documentId: String(d.documentId ?? ''),
          documentName: String(d.documentName ?? ''),
          topic: String(d.topic),
          kind: d.kind === 'summary' ? ('summary' as const) : ('explanation' as const),
          mode: String(d.mode ?? ''),
          content: String(d.content),
          createdAt: toIso(d.createdAt),
        };
      })
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'study_notes');
  }
}

export async function saveStudyNote(input: Omit<StudyNote, 'noteId' | 'createdAt'>): Promise<StudyNote> {
  const noteId = safeId('note');
  const path = `study_notes/${noteId}`;
  try {
    await setDoc(doc(db, 'study_notes', noteId), {
      noteId,
      userId: input.userId,
      documentId: clip(input.documentId, 128),
      documentName: clip(input.documentName, 200),
      topic: clip(input.topic, 200),
      kind: input.kind,
      mode: clip(input.mode, 64),
      content: clip(input.content, 16000),
      createdAt: serverTimestamp(),
    });
    return { noteId, ...input, createdAt: new Date().toISOString() };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteStudyNote(noteId: string): Promise<void> {
  const path = `study_notes/${noteId}`;
  try {
    await deleteDoc(doc(db, 'study_notes', noteId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// Learning Progress Summary
export async function syncLearningProgress(progress: Omit<LearningProgress, 'updatedAt'>): Promise<void> {
  const path = `learning_progress/${progress.userId}`;
  try {
    await setDoc(doc(db, 'learning_progress', progress.userId), {
      userId: progress.userId,
      totalQuestionsAsked: Math.max(0, Math.round(progress.totalQuestionsAsked)),
      totalQuizzes: Math.max(0, Math.round(progress.totalQuizzes)),
      averageScore: Math.min(100, Math.max(0, Math.round(progress.averageScore))),
      weakTopics: progress.weakTopics.slice(0, 20).map((t) => clip(t, 120)),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}
