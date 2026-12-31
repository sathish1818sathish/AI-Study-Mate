import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ErrorBoundary } from './components/ErrorBoundary';
import { JarvisCore } from './components/JarvisCore';
import { Layout } from './components/Layout';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AuthPage } from './pages/AuthPage';
import { ChatPage } from './pages/ChatPage';
import { DashboardPage } from './pages/DashboardPage';
import { DocumentsPage } from './pages/DocumentsPage';
import { DoubtSolverPage } from './pages/DoubtSolverPage';
import { ExamPrepPage } from './pages/ExamPrepPage';
import { ExplainerPage } from './pages/ExplainerPage';
import { FlashcardsPage } from './pages/FlashcardsPage';
import { LearningGapPage } from './pages/LearningGapPage';
import { LearningPathPage } from './pages/LearningPathPage';
import { ProfilePage } from './pages/ProfilePage';
import { ProgressPage } from './pages/ProgressPage';
import { QuizPage } from './pages/QuizPage';
import { RevisionCentrePage } from './pages/RevisionCentrePage';
import { StudyPlannerPage } from './pages/StudyPlannerPage';
import { SummarizerPage } from './pages/SummarizerPage';
import { TutorPage } from './pages/TutorPage';
import { WeakTopicsPage } from './pages/WeakTopicsPage';
import { api } from './services/api';
import {
  listChatMessages,
  listFlashcards,
  listFlashcardSets,
  listQuizResults,
  listQuizzes,
  listStudyDocuments,
  listStudyNotes,
  syncLearningProgress,
} from './services/firestoreService';
import type {
  ChatMessage,
  Flashcard,
  FlashcardSet,
  GeneratedQuiz,
  PageRoute,
  QuizResultRecord,
  StudyDocument,
  StudyNote,
} from './types';

const VALID_PAGES: PageRoute[] = [
  'dashboard',
  'documents',
  'assistant',
  'chat',
  'explainer',
  'summarizer',
  'quiz',
  'flashcards',
  'progress',
  'history',
  'settings',
  'profile',
  'learning-path',
  'tutor',
  'weak-topics',
  'revision',
  'planner',
  'exam-prep',
  'doubt-solver',
  'gap-analysis',
];

function readInitialPage(): PageRoute {
  if (typeof window === 'undefined') return 'dashboard';
  const hash = window.location.hash.replace(/^#/, '').trim() as PageRoute;
  return VALID_PAGES.includes(hash) ? hash : 'dashboard';
}

function StudyMateWorkspace() {
  const { user, authReady } = useAuth();
  const [currentPage, setCurrentPage] = useState<PageRoute>(readInitialPage);
  const [preselectedDocId, setPreselectedDocId] = useState<string | null>(null);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);

  const [documents, setDocuments] = useState<StudyDocument[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [quizzes, setQuizzes] = useState<GeneratedQuiz[]>([]);
  const [quizResults, setQuizResults] = useState<QuizResultRecord[]>([]);
  const [flashcardSets, setFlashcardSets] = useState<FlashcardSet[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [studyNotes, setStudyNotes] = useState<StudyNote[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  const navigate = useCallback((page: PageRoute) => {
    setCurrentPage(page);
    if (typeof window !== 'undefined') {
      window.history.pushState({ page }, '', `#${page}`);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Android hardware back-button / browser popstate support
  useEffect(() => {
    const onPopState = (e: PopStateEvent) => {
      const fromState = e.state?.page as PageRoute | undefined;
      if (fromState && VALID_PAGES.includes(fromState)) {
        setCurrentPage(fromState);
      } else {
        setCurrentPage(readInitialPage());
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Reconcile Firestore documents with live server vector store so stale metadata never causes silent 404s
  const loadDocuments = useCallback(async () => {
    if (!user) return;
    try {
      const serverDocsPromise = api.listIndexedDocuments().catch(() => null);
      if (user.emailVerified) {
        const [fsDocs, serverDocs] = await Promise.all([
          listStudyDocuments(user.uid),
          serverDocsPromise,
        ]);
        if (serverDocs === null) {
          setDocuments(fsDocs);
          return;
        }
        const serverMap = new Map<string, StudyDocument>();
        for (const sd of serverDocs) {
          serverMap.set(sd.documentId, sd);
        }
        const merged = fsDocs.map((fd) => {
          const sd = serverMap.get(fd.documentId);
          if (!sd) {
            return { ...fd, serverIndexed: false };
          }
          serverMap.delete(fd.documentId);
          return {
            ...fd,
            ...sd,
            serverIndexed: sd.status === 'ready' && sd.chunkCount > 0,
          };
        });
        for (const sd of serverMap.values()) {
          merged.push({
            ...sd,
            serverIndexed: sd.status === 'ready' && sd.chunkCount > 0,
          });
        }
        merged.sort((a, b) => (b.uploadedAt ?? '').localeCompare(a.uploadedAt ?? ''));
        setDocuments(merged);
      } else {
        const serverDocs = (await serverDocsPromise) ?? [];
        setDocuments(
          serverDocs.map((sd) => ({
            ...sd,
            serverIndexed: sd.status === 'ready' && sd.chunkCount > 0,
          })),
        );
      }
    } catch (err) {
      console.error('Failed to load documents:', err);
    }
  }, [user]);

  const loadMessages = useCallback(async () => {
    if (!user) return;
    const mergeChatMessages = (fsMsgs: ChatMessage[], serverMsgs: ChatMessage[]): ChatMessage[] => {
      if (fsMsgs.length === 0) return serverMsgs;
      if (serverMsgs.length === 0) return fsMsgs;
      const merged = [...fsMsgs];
      const byId = new Set(fsMsgs.map((m) => m.messageId));
      for (const sm of serverMsgs) {
        if (byId.has(sm.messageId)) continue;
        const smTime = sm.createdAt ? Date.parse(sm.createdAt) : 0;
        const smSnippet = sm.content.trim().slice(0, 180);
        const alreadyExists = fsMsgs.some((fm) => {
          if (fm.role !== sm.role) return false;
          if (fm.content.trim().slice(0, 180) !== smSnippet) return false;
          const fmTime = fm.createdAt ? Date.parse(fm.createdAt) : 0;
          if (!smTime || !fmTime) return true;
          return Math.abs(fmTime - smTime) < 120_000;
        });
        if (!alreadyExists) {
          merged.push(sm);
        }
      }
      return merged.sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
    };

    try {
      const serverPromise = api.getChatHistory().catch(() => []);
      if (user.emailVerified) {
        const [fsMsgs, serverMsgs] = await Promise.all([
          listChatMessages(user.uid).catch(() => []),
          serverPromise,
        ]);
        setChatMessages(mergeChatMessages(fsMsgs, serverMsgs));
        return;
      }
      const serverMsgs = await serverPromise;
      setChatMessages(serverMsgs);
    } catch (err) {
      console.error('Failed to load chat messages:', err);
      const fallback = await api.getChatHistory().catch(() => []);
      setChatMessages(fallback);
    }
  }, [user]);

  const loadQuizData = useCallback(async () => {
    if (!user) return;
    try {
      const serverHistoryPromise = api.getQuizHistory().catch(() => ({ quizzes: [], results: [] }));
      if (user.emailVerified) {
        const [fsQuizzes, fsResults, serverHistory] = await Promise.all([
          listQuizzes(user.uid).catch(() => []),
          listQuizResults(user.uid).catch(() => []),
          serverHistoryPromise,
        ]);
        const quizMap = new Map<string, GeneratedQuiz>();
        for (const q of serverHistory.quizzes) quizMap.set(q.quizId, q);
        for (const q of fsQuizzes) quizMap.set(q.quizId, q);
        const mergedQuizzes = Array.from(quizMap.values()).sort((a, b) =>
          (b.createdAt ?? '').localeCompare(a.createdAt ?? ''),
        );
        const resMap = new Map<string, QuizResultRecord>();
        for (const r of serverHistory.results) resMap.set(r.resultId, r);
        for (const r of fsResults) resMap.set(r.resultId, r);
        const mergedResults = Array.from(resMap.values()).sort((a, b) =>
          (b.completedAt ?? '').localeCompare(a.completedAt ?? ''),
        );
        setQuizzes(mergedQuizzes);
        setQuizResults(mergedResults);
      } else {
        const serverHistory = await serverHistoryPromise;
        setQuizzes(serverHistory.quizzes);
        setQuizResults(serverHistory.results);
      }
    } catch (err) {
      console.error('Failed to load quiz data:', err);
    }
  }, [user]);

  const loadCards = useCallback(async () => {
    if (!user) return;
    try {
      const serverPromise = api.getFlashcards().catch(() => ({ sets: [], cards: [] }));
      if (user.emailVerified) {
        const [fsSets, fsCards, serverData] = await Promise.all([
          listFlashcardSets(user.uid).catch(() => []),
          listFlashcards(user.uid).catch(() => []),
          serverPromise,
        ]);
        const setMap = new Map<string, FlashcardSet>();
        for (const s of serverData.sets) setMap.set(s.setId, s);
        for (const s of fsSets) setMap.set(s.setId, s);
        const cardMap = new Map<string, Flashcard>();
        for (const c of serverData.cards) cardMap.set(c.cardId, c);
        for (const c of fsCards) cardMap.set(c.cardId, c);
        setFlashcardSets(
          Array.from(setMap.values()).sort((a, b) =>
            (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''),
          ),
        );
        setFlashcards(
          Array.from(cardMap.values()).sort((a, b) =>
            (b.createdAt ?? '').localeCompare(a.createdAt ?? ''),
          ),
        );
      } else {
        const serverData = await serverPromise;
        setFlashcardSets(serverData.sets);
        setFlashcards(serverData.cards);
      }
    } catch (err) {
      console.error('Failed to load flashcards:', err);
    }
  }, [user]);

  const loadNotes = useCallback(async () => {
    if (!user || !user.emailVerified) return;
    try {
      const notes = await listStudyNotes(user.uid);
      setStudyNotes(notes);
    } catch (err) {
      console.error('Failed to load notes:', err);
    }
  }, [user]);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setDocuments([]);
      setChatMessages([]);
      setQuizzes([]);
      setQuizResults([]);
      setFlashcardSets([]);
      setFlashcards([]);
      setStudyNotes([]);
      setLoadingData(false);
      return;
    }

    let cancelled = false;
    setLoadingData(true);
    Promise.all([
      loadDocuments(),
      loadMessages(),
      loadQuizData(),
      loadCards(),
      loadNotes(),
    ]).finally(() => {
      if (!cancelled) setLoadingData(false);
    });
    return () => {
      cancelled = true;
    };
  }, [authReady, user, loadDocuments, loadMessages, loadQuizData, loadCards, loadNotes]);

  const refreshProgressSummary = useCallback(async () => {
    if (!user) return;
    await Promise.all([loadQuizData(), loadMessages()]);
    if (!user.emailVerified) return;
    try {
      const latestResults = await listQuizResults(user.uid);
      const latestMsgs = await listChatMessages(user.uid);
      const avg =
        latestResults.length > 0
          ? Math.round(
              latestResults.reduce((s, r) => s + r.scorePercent, 0) / latestResults.length,
            )
          : 0;
      const weakSet = new Set<string>();
      for (const r of latestResults.slice(0, 10)) {
        for (const w of r.weakTopics) weakSet.add(w);
      }
      await syncLearningProgress({
        userId: user.uid,
        totalQuestionsAsked: latestMsgs.filter((m) => m.role === 'user').length,
        totalQuizzes: latestResults.length,
        averageScore: avg,
        weakTopics: Array.from(weakSet).slice(0, 15),
      });
    } catch (err) {
      console.warn('Could not sync learning progress summary:', err);
    }
  }, [user, loadQuizData, loadMessages]);

  const handleSelectDocumentAction = useCallback(
    (docId: string, target: PageRoute) => {
      setPreselectedDocId(docId);
      navigate(target);
    },
    [navigate],
  );

  const handleQuickAsk = useCallback(
    (question: string) => {
      setPendingQuestion(question);
      navigate('assistant');
    },
    [navigate],
  );

  if (!authReady) {
    return (
      <div className="hud-grid-bg flex min-h-screen items-center justify-center p-6">
        <JarvisCore state="processing" size="lg" showTelemetry label="INITIALIZING OS" />
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  const systemBusy = loadingData || documents.some((d) => d.status === 'processing');

  return (
    <Layout
      currentPage={currentPage}
      onNavigate={navigate}
      documents={documents}
      quizResults={quizResults}
      systemBusy={systemBusy}
    >
      <AnimatePresence mode="wait">
        <motion.div
          key={currentPage}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
          {currentPage === 'dashboard' && (
            <DashboardPage
              documents={documents}
              chatMessages={chatMessages}
              quizResults={quizResults}
              flashcards={flashcards}
              loading={loadingData}
              onNavigate={navigate}
              onSelectDocumentAction={handleSelectDocumentAction}
              onQuickAsk={handleQuickAsk}
            />
          )}
          {currentPage === 'documents' && (
            <DocumentsPage
              documents={documents}
              onDocumentsChanged={loadDocuments}
              onSelectDocumentAction={handleSelectDocumentAction}
            />
          )}
          {currentPage === 'assistant' && (
            <ChatPage
              mode="assistant"
              documents={documents}
              messages={chatMessages}
              preselectedDocId={preselectedDocId}
              pendingQuestion={pendingQuestion}
              onPendingQuestionConsumed={() => setPendingQuestion(null)}
              onMessagesChanged={refreshProgressSummary}
              onNavigate={navigate}
            />
          )}
          {currentPage === 'chat' && (
            <ChatPage
              mode="qa"
              documents={documents}
              messages={chatMessages}
              preselectedDocId={preselectedDocId}
              onMessagesChanged={refreshProgressSummary}
              onNavigate={navigate}
            />
          )}
          {currentPage === 'explainer' && (
            <ExplainerPage documents={documents} onNotesChanged={loadNotes} />
          )}
          {currentPage === 'summarizer' && (
            <SummarizerPage
              documents={documents}
              preselectedDocId={preselectedDocId}
              onNotesChanged={loadNotes}
              onNavigate={navigate}
            />
          )}
          {currentPage === 'quiz' && (
            <QuizPage
              documents={documents}
              quizzes={quizzes}
              quizResults={quizResults}
              preselectedDocId={preselectedDocId}
              onQuizCompleted={refreshProgressSummary}
              onNavigate={navigate}
            />
          )}
          {currentPage === 'flashcards' && (
            <FlashcardsPage
              documents={documents}
              flashcardSets={flashcardSets}
              flashcards={flashcards}
              preselectedDocId={preselectedDocId}
              onFlashcardsChanged={loadCards}
              onNavigate={navigate}
            />
          )}
          {(currentPage === 'progress' || currentPage === 'history') && (
            <ProgressPage
              initialTab={currentPage === 'history' ? 'history' : 'analytics'}
              documents={documents}
              chatMessages={chatMessages}
              quizResults={quizResults}
              flashcards={flashcards}
              studyNotes={studyNotes}
              onNotesChanged={loadNotes}
              onNavigate={navigate}
            />
          )}
          {(currentPage === 'profile' || currentPage === 'settings') && (
            <ProfilePage
              initialTab={currentPage === 'settings' ? 'settings' : 'profile'}
              documents={documents}
              quizResults={quizResults}
              flashcards={flashcards}
            />
          )}
          {currentPage === 'learning-path' && (
            <LearningPathPage documents={documents} onNavigate={navigate} />
          )}
          {currentPage === 'tutor' && (
            <TutorPage documents={documents} onNavigate={navigate} />
          )}
          {currentPage === 'weak-topics' && (
            <WeakTopicsPage onNavigate={navigate} />
          )}
          {currentPage === 'revision' && (
            <RevisionCentrePage onNavigate={navigate} onCardsChanged={loadCards} />
          )}
          {currentPage === 'planner' && <StudyPlannerPage />}
          {currentPage === 'exam-prep' && (
            <ExamPrepPage documents={documents} onNavigate={navigate} />
          )}
          {currentPage === 'doubt-solver' && (
            <DoubtSolverPage documents={documents} />
          )}
          {currentPage === 'gap-analysis' && (
            <LearningGapPage documents={documents} onNavigate={navigate} />
          )}
        </motion.div>
      </AnimatePresence>
    </Layout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <StudyMateWorkspace />
      </AuthProvider>
    </ErrorBoundary>
  );
}
