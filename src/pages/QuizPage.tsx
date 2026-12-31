import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  GraduationCap,
  History,
  Loader2,
  Play,
  RotateCcw,
  Target,
  Trophy,
  XCircle,
} from 'lucide-react';
import { api } from '../services/api';
import { getQuizRecord, saveQuiz, saveQuizResult } from '../services/firestoreService';
import { useAuth } from '../context/AuthContext';
import { formatDateTime } from '../utils/format';
import { loadHudPreferences } from '../utils/preferences';
import { JarvisCore } from '../components/JarvisCore';
import { CircularGauge, HudPanel, HudSectionHeader } from '../components/HudPrimitives';
import type {
  Difficulty,
  GeneratedQuiz,
  PageRoute,
  QuizEvaluationResult,
  QuizResultRecord,
  QuizType,
  StudyDocument,
} from '../types';

interface QuizPageProps {
  documents: StudyDocument[];
  quizzes: GeneratedQuiz[];
  quizResults: QuizResultRecord[];
  preselectedDocId: string | null;
  onQuizCompleted: () => Promise<void>;
  onNavigate: (page: PageRoute) => void;
}

const QUESTION_COUNTS = [5, 10, 15, 20] as const;

const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  beginner: 'Easy',
  intermediate: 'Medium',
  advanced: 'Hard',
};

const QUIZ_TYPE_LABELS: Record<QuizType, string> = {
  mcq: 'Multiple Choice',
  true_false: 'True / False',
  short_answer: 'Short Answer',
  mixed: 'Mixed Format',
};

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function QuizPage({
  documents,
  quizzes,
  quizResults,
  preselectedDocId,
  onQuizCompleted,
  onNavigate,
}: QuizPageProps) {
  const { user } = useAuth();
  const prefs = useMemo(() => loadHudPreferences(), []);
  const indexedDocs = useMemo(
    () => documents.filter((d) => d.status === 'ready' && d.serverIndexed !== false),
    [documents],
  );
  const unindexedDocs = useMemo(
    () => documents.filter((d) => d.status !== 'ready' || d.serverIndexed === false),
    [documents],
  );

  const [documentId, setDocumentId] = useState<string>(
    preselectedDocId || (indexedDocs.length > 1 ? 'all' : indexedDocs[0]?.documentId || ''),
  );
  const [topic, setTopic] = useState('');
  const [questionCount, setQuestionCount] = useState<number>(prefs.defaultQuizCount || 10);
  const [difficulty, setDifficulty] = useState<Difficulty>(prefs.defaultDifficulty || 'intermediate');
  const [quizType, setQuizType] = useState<QuizType>('mcq');
  const [timerEnabled, setTimerEnabled] = useState<boolean>(prefs.quizTimerEnabled);
  const [timerMinutes, setTimerMinutes] = useState<number>(prefs.quizTimerMinutes || 10);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [timedOut, setTimedOut] = useState(false);

  const [generating, setGenerating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loadingReviewId, setLoadingReviewId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [activeQuiz, setActiveQuiz] = useState<GeneratedQuiz | null>(null);
  const [reviewingQuiz, setReviewingQuiz] = useState<GeneratedQuiz | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [evaluation, setEvaluation] = useState<QuizEvaluationResult | null>(null);
  const submitRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    if (preselectedDocId && indexedDocs.some((d) => d.documentId === preselectedDocId)) {
      setDocumentId(preselectedDocId);
    } else if (
      !documentId ||
      (documentId !== 'all' && !indexedDocs.some((d) => d.documentId === documentId))
    ) {
      setDocumentId(indexedDocs.length > 1 ? 'all' : indexedDocs[0]?.documentId || '');
    }
  }, [preselectedDocId, indexedDocs, documentId]);

  // Live optional countdown timer
  useEffect(() => {
    if (!activeQuiz || evaluation || !timerEnabled || secondsLeft === null) return;
    if (secondsLeft <= 0) {
      setTimedOut(true);
      void submitRef.current();
      return;
    }
    const id = window.setInterval(() => {
      setSecondsLeft((s) => (s !== null ? Math.max(0, s - 1) : null));
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeQuiz, evaluation, timerEnabled, secondsLeft]);

  const stats = useMemo(() => {
    const totalAttempts = quizResults.length;
    const totalQuestions = quizResults.reduce((s, r) => s + r.totalQuestions, 0);
    const avgScore =
      totalAttempts > 0
        ? Math.round(quizResults.reduce((s, r) => s + r.scorePercent, 0) / totalAttempts)
        : 0;
    const bestScore =
      totalAttempts > 0 ? Math.max(...quizResults.map((r) => r.scorePercent)) : 0;

    let summary = 'Launch your first quiz to initialize accuracy diagnostics.';
    if (totalAttempts > 0) {
      if (avgScore >= 85) {
        summary = 'High mastery detected. Escalate to Hard difficulty to stress-test retention.';
      } else if (avgScore >= 65) {
        summary = 'Steady accuracy trajectory. Reviewing missed explanations will push you above 85%.';
      } else {
        summary = 'Prioritize the flagged weak topics and reinforce them in Flashcard Studio.';
      }
    }
    return { totalAttempts, totalQuestions, avgScore, bestScore, summary };
  }, [quizResults]);

  const quizLookup = useMemo(() => {
    const map = new Map<string, GeneratedQuiz>();
    for (const q of quizzes) map.set(q.quizId, q);
    return map;
  }, [quizzes]);

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (!documentId || !user) return;
    setError(null);
    setGenerating(true);
    setEvaluation(null);
    setReviewingQuiz(null);
    setAnswers({});
    setCurrentIdx(0);
    setTimedOut(false);

    try {
      const quiz = await api.generateQuiz({
        documentId,
        topic: topic.trim() || undefined,
        questionCount,
        difficulty,
        quizType,
      });
      setActiveQuiz(quiz);
      setSecondsLeft(timerEnabled ? timerMinutes * 60 : null);
      if (user.emailVerified) {
        try {
          await saveQuiz({ ...quiz, userId: user.uid });
        } catch (fsErr) {
          console.warn('Quiz saved on server; Firestore sync warning:', fsErr);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate quiz.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSubmitQuiz = async () => {
    if (!activeQuiz || !user || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.submitQuiz({
        quizId: activeQuiz.quizId,
        documentId: activeQuiz.documentId,
        documentName: activeQuiz.documentName,
        topic: activeQuiz.topic,
        difficulty: activeQuiz.difficulty,
        questions: activeQuiz.questions,
        answers,
      });
      setEvaluation(res);
      setSecondsLeft(null);

      if (user.emailVerified) {
        try {
          await saveQuizResult({
            userId: user.uid,
            quizId: activeQuiz.quizId,
            documentId: activeQuiz.documentId,
            documentName: activeQuiz.documentName,
            topic: activeQuiz.topic,
            difficulty: activeQuiz.difficulty,
            totalQuestions: res.totalQuestions,
            correctAnswers: res.correctAnswers,
            scorePercent: res.scorePercent,
            weakTopics: res.weakTopics,
          });
        } catch (fsErr) {
          console.warn('Quiz result saved on server; Firestore sync warning:', fsErr);
        }
      }
      await onQuizCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to evaluate quiz.');
    } finally {
      setSubmitting(false);
    }
  };

  submitRef.current = handleSubmitQuiz;

  const loadQuizById = async (quizId: string): Promise<GeneratedQuiz | null> => {
    const cached = quizLookup.get(quizId);
    if (cached && cached.questions?.length > 0) return cached;
    try {
      const fromServer = await api.getQuizById(quizId);
      if (fromServer) return fromServer;
    } catch {
      // Fallback below
    }
    if (user?.emailVerified) {
      try {
        return await getQuizRecord(quizId);
      } catch {
        return null;
      }
    }
    return null;
  };

  const handleReviewQuiz = async (quizId: string) => {
    setError(null);
    setLoadingReviewId(quizId);
    try {
      const q = await loadQuizById(quizId);
      if (!q) {
        setError('This saved quiz could not be loaded.');
        return;
      }
      setActiveQuiz(null);
      setEvaluation(null);
      setReviewingQuiz(q);
    } finally {
      setLoadingReviewId(null);
    }
  };

  const handleRetakeQuiz = async (quizId: string) => {
    setError(null);
    setLoadingReviewId(quizId);
    try {
      const q = await loadQuizById(quizId);
      if (!q) {
        setError('This saved quiz could not be loaded for retake.');
        return;
      }
      setReviewingQuiz(null);
      setEvaluation(null);
      setAnswers({});
      setCurrentIdx(0);
      setTimedOut(false);
      setActiveQuiz(q);
      setSecondsLeft(timerEnabled ? timerMinutes * 60 : null);
    } finally {
      setLoadingReviewId(null);
    }
  };

  const resetToSetup = () => {
    setActiveQuiz(null);
    setReviewingQuiz(null);
    setEvaluation(null);
    setAnswers({});
    setCurrentIdx(0);
    setSecondsLeft(null);
    setTimedOut(false);
    setError(null);
  };

  // Review Saved Quiz View
  if (reviewingQuiz) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <HudPanel glow corners className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <p className="font-mono text-[10px] tracking-[0.18em] text-[#00E5FF] uppercase">
              Quiz Archive Review · {DIFFICULTY_LABELS[reviewingQuiz.difficulty]}
            </p>
            <h2 className="mt-0.5 font-display text-xl font-bold text-[#EAFBFF]">
              {reviewingQuiz.topic}
            </h2>
            <p className="mt-0.5 font-mono text-[11px] text-[#8BA8B8]">
              {reviewingQuiz.documentName} · {reviewingQuiz.questions.length} questions
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRetakeQuiz(reviewingQuiz.quizId)}
              className="hud-btn-primary inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs tracking-wider uppercase"
            >
              <Play className="h-3.5 w-3.5" />
              Retake
            </button>
            <button
              type="button"
              onClick={resetToSetup}
              className="hud-btn-secondary rounded-lg px-4 py-2 text-xs font-medium uppercase"
            >
              Back
            </button>
          </div>
        </HudPanel>

        <div className="space-y-4">
          {reviewingQuiz.questions.map((item, idx) => (
            <HudPanel key={item.id} className="p-5">
              <p className="font-mono text-[10px] tracking-[0.14em] text-[#8BA8B8] uppercase">
                Q{idx + 1} · {item.topic} · Page {item.pageRef}
              </p>
              <p className="mt-2 font-display text-base font-semibold text-[#EAFBFF]">
                {item.question}
              </p>
              {item.options && item.options.length > 0 && (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {item.options.map((opt, oIdx) => {
                    const isRight =
                      opt.trim().toLowerCase() === item.correctAnswer.trim().toLowerCase();
                    return (
                      <div
                        key={oIdx}
                        className={`rounded-lg border px-3 py-2 text-xs ${
                          isRight
                            ? 'border-[#00F5B0]/50 bg-[#00F5B0]/10 font-medium text-[#00F5B0]'
                            : 'border-[#00E5FF]/15 bg-[#02070D]/50 text-[#8BA8B8]'
                        }`}
                      >
                        {String.fromCharCode(65 + oIdx)}. {opt}
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="mt-3 rounded-lg border border-[#00F5B0]/30 bg-[#00F5B0]/8 p-2.5 text-xs">
                <span className="font-mono font-semibold text-[#00F5B0] uppercase">Answer: </span>
                <span className="text-[#EAFBFF]">{item.correctAnswer}</span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[#8BA8B8]">{item.explanation}</p>
            </HudPanel>
          ))}
        </div>
      </div>
    );
  }

  // Results Screen
  if (activeQuiz && evaluation) {
    const incorrectCount = Math.max(0, evaluation.totalQuestions - evaluation.correctAnswers);
    const gaugeColor =
      evaluation.scorePercent >= 75
        ? '#00F5B0'
        : evaluation.scorePercent >= 50
          ? '#FFC857'
          : '#FF5263';
    const advice =
      evaluation.scorePercent >= 85
        ? 'Exceptional command of this material. Try Hard mode or a mixed-format test next.'
        : evaluation.scorePercent >= 60
          ? 'Solid foundation. Review each explanation below to lock in the remaining concepts.'
          : 'Targeted revision recommended. Use Concept Explainer and Flashcards on the weak topics below.';

    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <HudPanel glow corners className="p-6 text-center sm:p-8">
          <p className="font-mono text-[10px] tracking-[0.2em] text-[#00E5FF] uppercase">
            {timedOut ? 'Timer Expired · Auto-Evaluated' : 'Evaluation Complete'} ·{' '}
            {DIFFICULTY_LABELS[activeQuiz.difficulty]}
          </p>
          <h2 className="mt-1 font-display text-xl font-bold text-[#EAFBFF]">{activeQuiz.topic}</h2>

          <div className="my-6 flex flex-wrap items-center justify-center gap-8">
            <CircularGauge
              value={evaluation.scorePercent}
              size={132}
              strokeWidth={10}
              color={gaugeColor}
              sublabel="Accuracy"
            />
            <div className="grid grid-cols-2 gap-4 text-left font-mono">
              <div className="rounded-lg border border-[#00F5B0]/30 bg-[#00F5B0]/8 px-4 py-3">
                <p className="text-[10px] text-[#00F5B0] uppercase">Correct</p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-[#EAFBFF]">
                  {evaluation.correctAnswers}
                </p>
              </div>
              <div className="rounded-lg border border-[#FF5263]/30 bg-[#FF5263]/8 px-4 py-3">
                <p className="text-[10px] text-[#FF5263] uppercase">Incorrect</p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-[#EAFBFF]">
                  {incorrectCount}
                </p>
              </div>
            </div>
          </div>

          <p className="mx-auto max-w-xl text-sm text-[#9CEFFF]">{advice}</p>

          {evaluation.weakTopics.length > 0 && (
            <div className="mx-auto mt-5 max-w-lg rounded-lg border border-[#FFC857]/35 bg-[#FFC857]/8 p-3.5 text-left text-xs text-[#FFC857]">
              <span className="font-mono font-semibold uppercase">Improvement Focus: </span>
              {evaluation.weakTopics.join(', ')}
            </div>
          )}

          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={resetToSetup}
              className="hud-btn-primary inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs tracking-wider uppercase"
            >
              <RotateCcw className="h-4 w-4" />
              New Quiz
            </button>
            <button
              type="button"
              onClick={() => {
                setEvaluation(null);
                setAnswers({});
                setCurrentIdx(0);
                setTimedOut(false);
                setSecondsLeft(timerEnabled ? timerMinutes * 60 : null);
              }}
              className="hud-btn-secondary inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs font-medium uppercase"
            >
              <Play className="h-4 w-4" />
              Retake
            </button>
            <button
              type="button"
              onClick={() => onNavigate('progress')}
              className="hud-btn-secondary rounded-lg px-5 py-2.5 text-xs font-medium uppercase"
            >
              View Analytics
            </button>
          </div>
        </HudPanel>

        <div className="space-y-4">
          {evaluation.evaluatedAnswers.map((item, idx) => (
            <HudPanel key={item.questionId} className="p-5">
              <div className="flex items-start gap-3">
                {item.isCorrect ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#00F5B0]" />
                ) : (
                  <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#FF5263]" />
                )}
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] uppercase">
                    <span className="text-[#8BA8B8]">
                      Q{idx + 1} · {item.topic} · Page {item.pageRef}
                    </span>
                    <span className={item.isCorrect ? 'text-[#00F5B0]' : 'text-[#FF5263]'}>
                      {item.isCorrect ? 'Correct' : 'Incorrect'}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-[#EAFBFF]">{item.question}</p>
                  <div className="grid gap-2 text-xs sm:grid-cols-2">
                    <div className="rounded-lg border border-[#00E5FF]/15 bg-[#02070D]/60 p-2.5">
                      <span className="text-[#8BA8B8]">Your answer: </span>
                      <span className="text-[#EAFBFF]">{item.studentAnswer || '(Unanswered)'}</span>
                    </div>
                    <div className="rounded-lg border border-[#00F5B0]/30 bg-[#00F5B0]/8 p-2.5">
                      <span className="text-[#00F5B0]">Correct: </span>
                      <span className="text-[#EAFBFF]">{item.correctAnswer}</span>
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed text-[#8BA8B8]">{item.explanation}</p>
                </div>
              </div>
            </HudPanel>
          ))}
        </div>
      </div>
    );
  }

  // Interactive Quiz Runner
  if (activeQuiz) {
    const q = activeQuiz.questions[currentIdx];
    const answeredCount = Object.values(answers).filter((v) => v.trim().length > 0).length;
    const pct = Math.round(((currentIdx + 1) / activeQuiz.questions.length) * 100);
    const urgent = secondsLeft !== null && secondsLeft <= 60;

    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] tracking-[0.18em] text-[#00E5FF] uppercase">
              {activeQuiz.topic} · {DIFFICULTY_LABELS[activeQuiz.difficulty]}
            </p>
            <p className="mt-0.5 font-mono text-xs tabular-nums text-[#EAFBFF]">
              Q{currentIdx + 1} / {activeQuiz.questions.length} · {answeredCount} answered
            </p>
          </div>
          <div className="flex items-center gap-3">
            {secondsLeft !== null && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1 font-mono text-xs font-bold tabular-nums ${
                  urgent
                    ? 'border-[#FF5263]/60 bg-[#FF5263]/15 text-[#FF5263]'
                    : 'border-[#00E5FF]/35 bg-[#00E5FF]/10 text-[#9CEFFF]'
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                {formatClock(secondsLeft)}
              </span>
            )}
            <button
              type="button"
              onClick={resetToSetup}
              className="font-mono text-xs text-[#8BA8B8] uppercase hover:text-[#FF5263]"
            >
              Abort
            </button>
          </div>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#061321]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#168BFF] to-[#00E5FF] transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>

        {/* Numbered Jump Bar */}
        <div className="flex flex-wrap gap-1.5">
          {activeQuiz.questions.map((item, idx) => {
            const isCurrent = idx === currentIdx;
            const isAnswered = (answers[item.id] ?? '').trim().length > 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setCurrentIdx(idx)}
                className={`flex h-8 w-8 items-center justify-center rounded-lg border font-mono text-xs font-semibold tabular-nums transition-all ${
                  isCurrent
                    ? 'border-[#00E5FF] bg-[#00E5FF] text-[#02070D] shadow-[0_0_12px_rgba(0,229,255,0.45)]'
                    : isAnswered
                      ? 'border-[#00F5B0]/45 bg-[#00F5B0]/12 text-[#00F5B0]'
                      : 'border-[#00E5FF]/20 bg-[#0B1B2A]/80 text-[#8BA8B8] hover:border-[#00E5FF]/50'
                }`}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>

        <HudPanel glow corners className="p-6 sm:p-8">
          <p className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
            {q.topic} · Page {q.pageRef} ·{' '}
            {q.type === 'mcq' ? 'Multiple Choice' : q.type === 'true_false' ? 'True / False' : 'Short Answer'}
          </p>
          <h3 className="mt-3 font-display text-lg font-bold leading-snug text-[#EAFBFF] sm:text-xl">
            {q.question}
          </h3>

          <div className="mt-6">
            {q.type === 'short_answer' ? (
              <textarea
                rows={4}
                value={answers[q.id] ?? ''}
                onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                placeholder="Enter your concise answer..."
                className="hud-input w-full rounded-xl p-4 text-sm"
              />
            ) : (
              <div className="space-y-2.5">
                {q.options.map((opt, idx) => {
                  const selected = (answers[q.id] ?? '') === opt;
                  return (
                    <button
                      key={`${q.id}-${idx}`}
                      type="button"
                      onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                      className={`flex w-full items-center gap-3 rounded-xl border px-4 py-3.5 text-left text-sm transition-all ${
                        selected
                          ? 'border-[#00E5FF] bg-[#00E5FF]/14 font-medium text-[#EAFBFF] shadow-[0_0_18px_rgba(0,229,255,0.2)]'
                          : 'border-[#00E5FF]/18 bg-[#02070D]/55 text-[#8BA8B8] hover:border-[#00E5FF]/45 hover:text-[#EAFBFF]'
                      }`}
                    >
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md font-mono text-xs font-bold ${
                          selected
                            ? 'bg-[#00E5FF] text-[#02070D]'
                            : 'border border-[#00E5FF]/25 bg-[#0B1B2A] text-[#9CEFFF]'
                        }`}
                      >
                        {String.fromCharCode(65 + idx)}
                      </span>
                      <span>{opt}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </HudPanel>

        {error && (
          <p className="rounded-lg border border-[#FF5263]/40 bg-[#FF5263]/10 px-3 py-2 text-xs text-[#FF5263]">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
            disabled={currentIdx === 0}
            className="hud-btn-secondary inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs uppercase disabled:opacity-40"
          >
            <ArrowLeft className="h-4 w-4" />
            Previous
          </button>

          <button
            type="button"
            onClick={() => void handleSubmitQuiz()}
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-lg border border-[#00F5B0]/40 bg-[#00F5B0]/12 px-4 py-2.5 font-mono text-xs font-semibold text-[#00F5B0] uppercase hover:bg-[#00F5B0]/20 disabled:opacity-55"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Submit Now
          </button>

          {currentIdx < activeQuiz.questions.length - 1 ? (
            <button
              type="button"
              onClick={() => setCurrentIdx((i) => Math.min(activeQuiz.questions.length - 1, i + 1))}
              className="hud-btn-primary inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs tracking-wider uppercase"
            >
              Next
              <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleSubmitQuiz()}
              disabled={submitting}
              className="hud-btn-primary inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs tracking-wider uppercase disabled:opacity-55"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {submitting ? 'Evaluating...' : 'Finish & Grade'}
            </button>
          )}
        </div>
      </div>
    );
  }

  // Dashboard & Generator Setup
  return (
    <div className="space-y-6">
      <HudSectionHeader
        eyebrow="Adaptive Assessment Module"
        title="AI Quiz Engine"
        subtitle="Generate exam-ready tests from your indexed documents with optional countdown timer, automatic grading, and weak-topic diagnostics."
      />

      {/* KPI Row */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <HudPanel hover className="p-4">
          <div className="flex items-center gap-2 font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
            <Trophy className="h-3.5 w-3.5 text-[#00E5FF]" />
            Avg Score
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#EAFBFF]">
            {stats.avgScore}%
          </p>
        </HudPanel>
        <HudPanel hover className="p-4">
          <div className="flex items-center gap-2 font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
            <History className="h-3.5 w-3.5 text-[#00E5FF]" />
            Completed
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#EAFBFF]">
            {stats.totalAttempts}
          </p>
        </HudPanel>
        <HudPanel hover className="p-4">
          <div className="flex items-center gap-2 font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
            <Target className="h-3.5 w-3.5 text-[#00E5FF]" />
            Questions
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#EAFBFF]">
            {stats.totalQuestions}
          </p>
        </HudPanel>
        <HudPanel hover className="p-4">
          <div className="flex items-center gap-2 font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
            <GraduationCap className="h-3.5 w-3.5 text-[#00E5FF]" />
            Indexed Docs
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#EAFBFF]">
            {indexedDocs.length}
          </p>
        </HudPanel>
      </div>

      <div className="rounded-xl border border-[#00E5FF]/22 bg-[#00E5FF]/8 px-4 py-3 font-mono text-xs text-[#9CEFFF]">
        <span className="font-semibold text-[#00E5FF] uppercase">Diagnostic: </span>
        {stats.summary}
      </div>

      {unindexedDocs.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FFC857]/35 bg-[#FFC857]/8 px-4 py-3 text-xs text-[#FFC857]">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {unindexedDocs.length} document{unindexedDocs.length === 1 ? '' : 's'} not yet indexed on server.
          </span>
          <button
            type="button"
            onClick={() => onNavigate('documents')}
            className="font-semibold underline"
          >
            Manage Matrix
          </button>
        </div>
      )}

      {/* Generator Panel */}
      {generating ? (
        <HudPanel glow corners className="flex flex-col items-center justify-center py-12 text-center">
          <JarvisCore state="processing" size="lg" showTelemetry label="GENERATING QUIZ" />
          <p className="mt-4 font-mono text-xs tracking-wider text-[#9CEFFF] uppercase">
            Constructing {questionCount} {DIFFICULTY_LABELS[difficulty]} questions from your vault...
          </p>
        </HudPanel>
      ) : indexedDocs.length === 0 ? (
        <HudPanel className="p-10 text-center">
          <GraduationCap className="mx-auto h-9 w-9 text-[#00E5FF]/60" />
          <p className="mt-3 font-display text-base font-bold text-[#EAFBFF]">
            Upload and index a document to generate quizzes
          </p>
          <p className="mt-1 text-xs text-[#8BA8B8]">
            Supports PDF, scanned PDF (auto-OCR), DOCX, DOC, TXT, PPTX, PPT, and images.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('documents')}
            className="hud-btn-primary mt-5 rounded-lg px-5 py-2 text-xs tracking-wider uppercase"
          >
            Open Documents
          </button>
        </HudPanel>
      ) : (
        <HudPanel glow corners className="p-6">
          <form onSubmit={handleGenerate} className="space-y-5">
            <h3 className="font-display text-lg font-bold text-[#EAFBFF]">Generate New Quiz</h3>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                  Source Document
                </label>
                <select
                  value={documentId}
                  onChange={(e) => setDocumentId(e.target.value)}
                  required
                  className="hud-input w-full rounded-lg px-3 py-2.5 text-sm"
                >
                  <option value="all">All indexed documents ({indexedDocs.length})</option>
                  {indexedDocs.map((d) => (
                    <option key={d.documentId} value={d.documentId}>
                      {d.fileName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                  Topic Focus (optional)
                </label>
                <input
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g. Chapter 3, Memory Management"
                  className="hud-input w-full rounded-lg px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                  Question Type
                </label>
                <select
                  value={quizType}
                  onChange={(e) => setQuizType(e.target.value as QuizType)}
                  className="hud-input w-full rounded-lg px-3 py-2.5 text-sm"
                >
                  {(Object.keys(QUIZ_TYPE_LABELS) as QuizType[]).map((qt) => (
                    <option key={qt} value={qt}>
                      {QUIZ_TYPE_LABELS[qt]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                  Difficulty
                </label>
                <div className="grid grid-cols-3 gap-1 rounded-lg border border-[#00E5FF]/22 bg-[#02070D]/70 p-1">
                  {(['beginner', 'intermediate', 'advanced'] as Difficulty[]).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDifficulty(d)}
                      className={`rounded-md py-1.5 font-mono text-[11px] uppercase transition-colors ${
                        difficulty === d
                          ? 'bg-[#00E5FF]/20 text-[#EAFBFF]'
                          : 'text-[#8BA8B8] hover:text-[#9CEFFF]'
                      }`}
                    >
                      {DIFFICULTY_LABELS[d]}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                  Questions
                </label>
                <div className="grid grid-cols-4 gap-1 rounded-lg border border-[#00E5FF]/22 bg-[#02070D]/70 p-1">
                  {QUESTION_COUNTS.map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() => setQuestionCount(count)}
                      className={`rounded-md py-1.5 font-mono text-xs font-semibold tabular-nums transition-colors ${
                        questionCount === count
                          ? 'bg-[#00E5FF]/22 text-[#00E5FF]'
                          : 'text-[#8BA8B8] hover:text-[#9CEFFF]'
                      }`}
                    >
                      {count}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                  Exam Timer (Optional)
                </label>
                <div className="flex items-center gap-2 rounded-lg border border-[#00E5FF]/22 bg-[#02070D]/70 px-3 py-1.5">
                  <button
                    type="button"
                    onClick={() => setTimerEnabled((t) => !t)}
                    className={`rounded px-2 py-1 font-mono text-[10px] font-bold uppercase ${
                      timerEnabled
                        ? 'bg-[#00E5FF] text-[#02070D]'
                        : 'bg-[#0B1B2A] text-[#8BA8B8]'
                    }`}
                  >
                    {timerEnabled ? 'ON' : 'OFF'}
                  </button>
                  <select
                    value={timerMinutes}
                    disabled={!timerEnabled}
                    onChange={(e) => setTimerMinutes(Number(e.target.value))}
                    className="flex-1 bg-transparent font-mono text-xs text-[#EAFBFF] outline-none disabled:opacity-40"
                  >
                    {[5, 10, 15, 20, 30].map((m) => (
                      <option key={m} value={m}>
                        {m} min
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {error && (
              <p className="rounded-lg border border-[#FF5263]/40 bg-[#FF5263]/10 px-3 py-2 text-xs text-[#FF5263]">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={generating || !documentId}
              className="hud-btn-primary flex w-full items-center justify-center gap-2 rounded-lg px-5 py-3 text-xs tracking-widest uppercase disabled:opacity-55"
            >
              <GraduationCap className="h-4 w-4" />
              Initialize {questionCount}-Question Quiz
            </button>
          </form>
        </HudPanel>
      )}

      {/* Previous Quizzes / History */}
      <HudPanel className="p-6">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-display text-lg font-bold text-[#EAFBFF]">
            Previous Quizzes &amp; History
          </h3>
          <span className="font-mono text-xs tabular-nums text-[#8BA8B8]">
            {quizResults.length} attempt{quizResults.length === 1 ? '' : 's'}
          </span>
        </div>

        {quizResults.length === 0 && quizzes.length === 0 ? (
          <p className="py-6 text-center text-sm text-[#8BA8B8]">
            No quizzes attempted yet. Generate your first quiz above to build your archive.
          </p>
        ) : (
          <div className="space-y-3">
            {quizResults.map((res) => (
              <div
                key={res.resultId}
                className="flex flex-col justify-between gap-3 rounded-xl border border-[#00E5FF]/18 bg-[#02070D]/55 p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-semibold text-[#EAFBFF]">{res.topic}</p>
                    <span
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                        res.scorePercent >= 75
                          ? 'border-[#00F5B0]/40 bg-[#00F5B0]/10 text-[#00F5B0]'
                          : res.scorePercent >= 50
                            ? 'border-[#FFC857]/40 bg-[#FFC857]/10 text-[#FFC857]'
                            : 'border-[#FF5263]/40 bg-[#FF5263]/10 text-[#FF5263]'
                      }`}
                    >
                      {res.scorePercent}% ({res.correctAnswers}/{res.totalQuestions})
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-[#8BA8B8]">
                    {res.documentName} · {DIFFICULTY_LABELS[res.difficulty]} ·{' '}
                    {formatDateTime(res.completedAt)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={loadingReviewId === res.quizId}
                    onClick={() => void handleReviewQuiz(res.quizId)}
                    className="hud-btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs uppercase disabled:opacity-50"
                  >
                    {loadingReviewId === res.quizId ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                    Review
                  </button>
                  <button
                    type="button"
                    disabled={loadingReviewId === res.quizId}
                    onClick={() => void handleRetakeQuiz(res.quizId)}
                    className="hud-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs uppercase disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Retake
                  </button>
                </div>
              </div>
            ))}

            {quizzes
              .filter((q) => !quizResults.some((r) => r.quizId === q.quizId))
              .slice(0, 6)
              .map((q) => (
                <div
                  key={q.quizId}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-[#00E5FF]/15 bg-[#061321]/70 p-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#EAFBFF]">{q.topic}</p>
                    <p className="mt-1 font-mono text-[11px] text-[#8BA8B8]">
                      {q.documentName} · {q.questionCount} questions ·{' '}
                      {DIFFICULTY_LABELS[q.difficulty]} · Pending attempt
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRetakeQuiz(q.quizId)}
                    className="hud-btn-primary inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs uppercase"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Start
                  </button>
                </div>
              ))}
          </div>
        )}
      </HudPanel>
    </div>
  );
}
