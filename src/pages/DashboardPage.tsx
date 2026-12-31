import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Cpu,
  FileText,
  Flame,
  GraduationCap,
  Layers,
  MessageSquareText,
  Repeat,
  Send,
  Target,
  TrendingDown,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { formatFileSize, formatShortDate } from '../utils/format';
import { JarvisCore } from '../components/JarvisCore';
import { AnimatedCounter, CircularGauge, HudPanel } from '../components/HudPrimitives';
import type {
  ChatMessage,
  Flashcard,
  JarvisOverview,
  PageRoute,
  QuizResultRecord,
  StudyDocument,
} from '../types';

interface DashboardPageProps {
  documents: StudyDocument[];
  chatMessages: ChatMessage[];
  quizResults: QuizResultRecord[];
  flashcards: Flashcard[];
  loading: boolean;
  onNavigate: (page: PageRoute) => void;
  onSelectDocumentAction: (docId: string, target: PageRoute) => void;
  onQuickAsk: (question: string) => void;
}

function computeLearningStreak(dates: Array<string | undefined>): number {
  const dayKeys = new Set<string>();
  for (const iso of dates) {
    if (!iso) continue;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) continue;
    dayKeys.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
  }
  if (dayKeys.size === 0) return 0;

  let streak = 0;
  const cursor = new Date();
  const todayKey = `${cursor.getFullYear()}-${cursor.getMonth()}-${cursor.getDate()}`;
  if (!dayKeys.has(todayKey)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (dayKeys.has(`${cursor.getFullYear()}-${cursor.getMonth()}-${cursor.getDate()}`)) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function DashboardPage({
  documents,
  chatMessages,
  quizResults,
  flashcards,
  loading,
  onNavigate,
  onSelectDocumentAction,
  onQuickAsk,
}: DashboardPageProps) {
  const { profile, user } = useAuth();
  const displayName = (profile?.displayName || user?.displayName || 'Student').split(' ')[0];
  const [askInput, setAskInput] = useState('');
  const [askError, setAskError] = useState<string | null>(null);
  const [intelOverview, setIntelOverview] = useState<JarvisOverview | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    api
      .getIntelligenceOverview()
      .then((res) => {
        if (active) setIntelOverview(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user, quizResults.length, flashcards.length]);

  const readyDocsCount = useMemo(
    () => documents.filter((d) => d.status === 'ready').length,
    [documents],
  );

  const totalQuestionsAsked = useMemo(
    () => chatMessages.filter((m) => m.role === 'user').length,
    [chatMessages],
  );

  const avgQuizScore = useMemo(() => {
    if (quizResults.length === 0) return 0;
    const sum = quizResults.reduce((acc, r) => acc + r.scorePercent, 0);
    return Math.round(sum / quizResults.length);
  }, [quizResults]);

  const learnedCards = useMemo(
    () => flashcards.filter((c) => c.isLearned).length,
    [flashcards],
  );

  const learningStreak = useMemo(() => {
    const allDates = [
      ...documents.map((d) => d.uploadedAt),
      ...chatMessages.map((m) => m.createdAt),
      ...quizResults.map((r) => r.completedAt),
      ...flashcards.map((c) => c.updatedAt || c.createdAt),
    ];
    return computeLearningStreak(allDates);
  }, [documents, chatMessages, quizResults, flashcards]);

  const progressPct = useMemo(() => {
    const docScore = Math.min(25, readyDocsCount * 12);
    const qaScore = Math.min(25, totalQuestionsAsked * 5);
    const quizScore = quizResults.length > 0 ? Math.round((avgQuizScore / 100) * 30) : 0;
    const cardScore =
      flashcards.length > 0 ? Math.round((learnedCards / flashcards.length) * 20) : 0;
    return Math.min(100, docScore + qaScore + quizScore + cardScore);
  }, [readyDocsCount, totalQuestionsAsked, quizResults.length, avgQuizScore, flashcards.length, learnedCards]);

  const weakTopics = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of quizResults) {
      for (const topic of r.weakTopics) {
        counts.set(topic, (counts.get(topic) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([topic, misses]) => ({ topic, misses }));
  }, [quizResults]);

  const scoreTrend = useMemo(() => {
    return [...quizResults]
      .reverse()
      .slice(-8)
      .map((r, idx) => ({
        label: `Q${idx + 1}`,
        topic: r.topic,
        score: r.scorePercent,
      }));
  }, [quizResults]);

  const recentActivity = useMemo(() => {
    const items: Array<{ id: string; title: string; meta: string; date: string; kind: 'doc' | 'quiz' | 'chat' }> = [];
    for (const d of documents.slice(0, 3)) {
      items.push({
        id: `doc_${d.documentId}`,
        title: `Uploaded ${d.fileName}`,
        meta: `${d.totalPages} ${d.unitLabel === 'slide' ? 'slides' : 'pages'} · ${
          d.status === 'failed' || d.status === 'ocr_required'
            ? 'Processing failed'
            : d.ocrStatus === 'completed' || d.ocrStatus === 'partial'
              ? 'OCR completed'
              : 'Indexed'
        }`,
        date: d.uploadedAt ?? '',
        kind: 'doc',
      });
    }
    for (const r of quizResults.slice(0, 3)) {
      items.push({
        id: `quiz_${r.resultId}`,
        title: `Quiz: ${r.topic}`,
        meta: `Score ${r.scorePercent}% · ${r.correctAnswers}/${r.totalQuestions} correct`,
        date: r.completedAt ?? '',
        kind: 'quiz',
      });
    }
    for (const m of chatMessages.filter((x) => x.role === 'user').slice(-2)) {
      items.push({
        id: `chat_${m.messageId}`,
        title: `Query: ${m.content.slice(0, 58)}${m.content.length > 58 ? '…' : ''}`,
        meta: 'JARVIS Intelligence',
        date: m.createdAt ?? '',
        kind: 'chat',
      });
    }
    return items.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  }, [documents, quizResults, chatMessages]);

  const quickCommands: Array<{ label: string; desc: string; icon: typeof Upload; target: PageRoute }> = [
    { label: 'Upload Document', desc: 'PDF, Word, Slides, OCR', icon: Upload, target: 'documents' },
    { label: 'Ask JARVIS', desc: 'AI learning assistant', icon: Cpu, target: 'assistant' },
    { label: 'Generate Quiz', desc: 'Adaptive practice test', icon: GraduationCap, target: 'quiz' },
    { label: 'Create Flashcards', desc: '3D active recall decks', icon: Layers, target: 'flashcards' },
    { label: 'Summarize Document', desc: 'Key points & notes', icon: BookOpen, target: 'summarizer' },
    { label: 'View Analytics', desc: 'Accuracy & history', icon: BarChart3, target: 'progress' },
  ];

  const handleAskSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = askInput.trim();
    if (!trimmed) {
      setAskError('Please enter a question before asking JARVIS.');
      return;
    }
    setAskError(null);
    setAskInput('');
    onQuickAsk(trimmed);
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-56 animate-pulse rounded-2xl border border-[#00E5FF]/15 bg-[#0B1B2A]/60" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl border border-[#00E5FF]/12 bg-[#0B1B2A]/50" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Central JARVIS Command Hero */}
      <HudPanel glow corners className="p-6 sm:p-8">
        <div className="grid items-center gap-8 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] tracking-[0.2em] uppercase">
              <span className="inline-flex items-center gap-1.5 text-[#00F5B0]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#00F5B0] shadow-[0_0_8px_#00F5B0]" />
                System Status: Online
              </span>
              <span className="text-[#00E5FF]/30">|</span>
              <span className="text-[#9CEFFF]">
                Knowledge Engine: {readyDocsCount > 0 ? 'Ready' : 'Awaiting Upload'}
              </span>
            </div>

            <h2 className="font-display text-3xl font-bold tracking-wide text-[#EAFBFF] sm:text-4xl">
              Welcome back, <span className="text-[#00E5FF]">{displayName}</span>
            </h2>
            <p className="max-w-xl text-sm leading-relaxed text-[#8BA8B8]">
              {documents.length === 0
                ? 'Upload lecture PDFs, Word docs, slides, notes, or scanned images to initialize your personal AI knowledge base with cited Q&A, quizzes, and 3D flashcards.'
                : `${readyDocsCount} indexed document${readyDocsCount === 1 ? '' : 's'} synchronized. Your learning matrix is operating at ${progressPct}% readiness.`}
            </p>

            {/* Working Ask JARVIS Input */}
            <form onSubmit={handleAskSubmit} className="pt-1">
              <div className="flex items-center gap-2 rounded-xl border border-[#00E5FF]/30 bg-[#02070D]/80 p-1.5 shadow-[0_0_20px_rgba(0,229,255,0.08)] focus-within:border-[#00E5FF] focus-within:shadow-[0_0_22px_rgba(0,229,255,0.2)]">
                <Cpu className="ml-2.5 h-4 w-4 shrink-0 text-[#00E5FF]" />
                <input
                  type="text"
                  value={askInput}
                  onChange={(e) => {
                    setAskInput(e.target.value);
                    if (askError) setAskError(null);
                  }}
                  placeholder="Ask JARVIS about your documents or any academic topic..."
                  className="min-w-0 flex-1 bg-transparent px-2 py-2 text-sm text-[#EAFBFF] placeholder-[#6B8899] outline-none"
                />
                <button
                  type="submit"
                  className="hud-btn-primary inline-flex shrink-0 items-center gap-1.5 rounded-lg px-4 py-2 text-xs tracking-wider uppercase"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Ask JARVIS</span>
                </button>
              </div>
              {askError && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#FF5263]/40 bg-[#FF5263]/10 px-3 py-1.5 text-xs text-[#FF5263]">
                  <span>{askError}</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('assistant')}
                    className="font-mono text-[11px] text-[#00E5FF] hover:underline"
                  >
                    Open JARVIS Console →
                  </button>
                </div>
              )}
            </form>
          </div>

          <div className="flex flex-col items-center justify-center lg:col-span-5">
            <JarvisCore
              state={documents.some((d) => d.status === 'processing') ? 'processing' : 'idle'}
              size="lg"
              showTelemetry
              label="JARVIS AI CORE"
            />
          </div>
        </div>
      </HudPanel>

      {/* Quick Commands Matrix */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-mono text-xs font-semibold tracking-[0.2em] text-[#9CEFFF] uppercase">
            Quick Commands
          </h3>
          <span className="font-mono text-[10px] tracking-[0.14em] text-[#8BA8B8] uppercase">
            Direct Module Access
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          {quickCommands.map((cmd) => {
            const Icon = cmd.icon;
            return (
              <motion.button
                key={cmd.label}
                type="button"
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => onNavigate(cmd.target)}
                className="hud-panel hud-panel-hover group flex flex-col items-start rounded-xl p-4 text-left"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#00E5FF]/25 bg-[#00E5FF]/10 text-[#00E5FF] transition-colors group-hover:bg-[#00E5FF]/20">
                  <Icon className="h-4 w-4" />
                </span>
                <p className="mt-3 font-display text-xs font-bold tracking-wide text-[#EAFBFF]">
                  {cmd.label}
                </p>
                <p className="mt-0.5 text-[11px] text-[#8BA8B8]">{cmd.desc}</p>
              </motion.button>
            );
          })}
        </div>
      </section>

      {/* System Statistics Telemetry Row */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
        <HudPanel hover className="p-4">
          <p className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
            Total Docs
          </p>
          <p className="mt-2 text-2xl font-bold text-[#EAFBFF]">
            <AnimatedCounter value={documents.length} />
          </p>
          <p className="mt-1 text-xs text-[#00F5B0]">{readyDocsCount} indexed</p>
        </HudPanel>

        <HudPanel hover className="p-4">
          <p className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
            Queries
          </p>
          <p className="mt-2 text-2xl font-bold text-[#EAFBFF]">
            <AnimatedCounter value={totalQuestionsAsked} />
          </p>
          <p className="mt-1 text-xs text-[#8BA8B8]">Cited answers</p>
        </HudPanel>

        <HudPanel hover className="p-4">
          <p className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
            Quizzes
          </p>
          <p className="mt-2 text-2xl font-bold text-[#EAFBFF]">
            <AnimatedCounter value={quizResults.length} />
          </p>
          <p className="mt-1 text-xs text-[#9CEFFF]">
            {quizResults.length > 0 ? `${avgQuizScore}% avg` : 'Pending first'}
          </p>
        </HudPanel>

        <HudPanel hover className="p-4">
          <p className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
            Mastered
          </p>
          <p className="mt-2 text-2xl font-bold text-[#EAFBFF]">
            <AnimatedCounter value={learnedCards} />
            <span className="font-mono text-sm font-normal text-[#8BA8B8]">
              /{flashcards.length}
            </span>
          </p>
          <p className="mt-1 text-xs text-[#8BA8B8]">Flashcards</p>
        </HudPanel>

        <HudPanel hover className="p-4">
          <p className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
            Streak
          </p>
          <div className="mt-2 flex items-center gap-1.5">
            <Flame className="h-5 w-5 text-[#FFC857]" />
            <span className="text-2xl font-bold text-[#EAFBFF]">
              <AnimatedCounter value={learningStreak} suffix="d" />
            </span>
          </div>
          <p className="mt-1 text-xs text-[#8BA8B8]">Active days</p>
        </HudPanel>

        <HudPanel hover className="flex items-center justify-between gap-3 p-4">
          <div>
            <p className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
              Progress
            </p>
            <p className="mt-1 text-xs text-[#9CEFFF]">Overall Mastery</p>
          </div>
          <CircularGauge value={progressPct} size={64} strokeWidth={6} color="#00E5FF" />
        </HudPanel>
      </section>

      {/* JARVIS Learning Intelligence Ecosystem Strip */}
      {intelOverview && (
        <HudPanel corners glow className="p-5">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div className="min-w-0 flex-1">
              <p className="font-mono text-[10px] tracking-[0.2em] text-[#00E5FF] uppercase">
                JARVIS Learning Intelligence · Next Action
              </p>
              <h3 className="mt-1 font-display text-lg font-bold text-[#EAFBFF]">
                {intelOverview.recommendation.title}
              </h3>
              <p className="mt-0.5 text-xs text-[#8BA8B8]">
                {intelOverview.recommendation.reason}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(intelOverview.recommendation.targetPage)}
              className="hud-btn-primary inline-flex shrink-0 items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold uppercase"
            >
              Open Module
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[#00E5FF]/14 pt-4 sm:grid-cols-4">
            <button
              type="button"
              onClick={() => onNavigate('revision')}
              className="rounded-lg border border-[#00E5FF]/18 bg-[#02070D]/55 p-3 text-left transition-colors hover:border-[#00E5FF]/45"
            >
              <div className="flex items-center justify-between text-[#FFC857]">
                <span className="font-mono text-[10px] uppercase">SM-2 Due</span>
                <Repeat className="h-3.5 w-3.5" />
              </div>
              <p className="mt-1 font-mono text-xl font-bold text-[#EAFBFF]">
                {intelOverview.revision.dueToday}
              </p>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('weak-topics')}
              className="rounded-lg border border-[#00E5FF]/18 bg-[#02070D]/55 p-3 text-left transition-colors hover:border-[#00E5FF]/45"
            >
              <div className="flex items-center justify-between text-[#FF5263]">
                <span className="font-mono text-[10px] uppercase">Weak Topics</span>
                <TrendingDown className="h-3.5 w-3.5" />
              </div>
              <p className="mt-1 font-mono text-xl font-bold text-[#EAFBFF]">
                {intelOverview.weakTopics.counts.critical + intelOverview.weakTopics.counts.needs_improvement}
              </p>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('exam-prep')}
              className="rounded-lg border border-[#00E5FF]/18 bg-[#02070D]/55 p-3 text-left transition-colors hover:border-[#00E5FF]/45"
            >
              <div className="flex items-center justify-between text-[#00E5FF]">
                <span className="font-mono text-[10px] uppercase">Next Exam</span>
                <Target className="h-3.5 w-3.5" />
              </div>
              <p className="mt-1 font-mono text-xl font-bold text-[#EAFBFF]">
                {intelOverview.nextExam
                  ? `${intelOverview.nextExam.readiness.daysRemaining}d`
                  : '—'}
              </p>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('gap-analysis')}
              className="rounded-lg border border-[#00E5FF]/18 bg-[#02070D]/55 p-3 text-left transition-colors hover:border-[#00E5FF]/45"
            >
              <div className="flex items-center justify-between text-[#00F5B0]">
                <span className="font-mono text-[10px] uppercase">Syllabus</span>
                <BookOpen className="h-3.5 w-3.5" />
              </div>
              <p className="mt-1 font-mono text-xl font-bold text-[#EAFBFF]">
                {intelOverview.gaps.coveragePercent}%
              </p>
            </button>
          </div>
        </HudPanel>
      )}

      {/* Main Split: Performance Chart & Revision Focus */}
      <section className="grid gap-6 lg:grid-cols-12">
        <HudPanel corners className="p-6 lg:col-span-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-mono text-[10px] tracking-[0.18em] text-[#00E5FF] uppercase">
                Performance Telemetry
              </p>
              <h3 className="mt-0.5 font-display text-lg font-bold text-[#EAFBFF]">
                Quiz Accuracy Trend
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('progress')}
              className="inline-flex items-center gap-1 font-mono text-xs text-[#00E5FF] hover:underline"
            >
              Full Analytics
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {scoreTrend.length > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={scoreTrend} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="jarvisScoreFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#00E5FF" stopOpacity={0.34} />
                      <stop offset="95%" stopColor="#168BFF" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,229,255,0.12)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#8BA8B8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fill: '#8BA8B8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#061321',
                      borderColor: 'rgba(0,229,255,0.4)',
                      borderRadius: '0.5rem',
                      color: '#EAFBFF',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="score"
                    stroke="#00E5FF"
                    strokeWidth={2.5}
                    fill="url(#jarvisScoreFill)"
                    name="Score (%)"
                    activeDot={{ r: 5, fill: '#00E5FF', stroke: '#EAFBFF', strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-[#00E5FF]/22 bg-[#02070D]/55 px-4 text-center">
              <GraduationCap className="h-8 w-8 text-[#00E5FF]/70" />
              <p className="mt-3 font-display text-sm font-semibold text-[#EAFBFF]">
                Awaiting Quiz Telemetry
              </p>
              <p className="mt-1 max-w-sm text-xs text-[#8BA8B8]">
                Generate and complete a quiz from your uploaded documents to plot your accuracy trajectory.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('quiz')}
                className="hud-btn-primary mt-4 rounded-lg px-4 py-2 text-xs tracking-wider uppercase"
              >
                Launch Quiz Engine
              </button>
            </div>
          )}
        </HudPanel>

        <HudPanel corners className="flex flex-col justify-between p-6 lg:col-span-4">
          <div>
            <p className="font-mono text-[10px] tracking-[0.18em] text-[#FFC857] uppercase">
              Target Focus
            </p>
            <h3 className="mt-0.5 font-display text-lg font-bold text-[#EAFBFF]">
              Recommended Revision
            </h3>
            <p className="text-xs text-[#8BA8B8]">Topics below 70% accuracy</p>

            {weakTopics.length > 0 ? (
              <ul className="mt-4 divide-y divide-[#00E5FF]/12">
                {weakTopics.map((item) => (
                  <li key={item.topic} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#EAFBFF]">{item.topic}</p>
                      <p className="font-mono text-[10px] text-[#FFC857]">
                        FLAGGED {item.misses}×
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('explainer')}
                      className="shrink-0 font-mono text-xs text-[#00E5FF] hover:underline"
                    >
                      Revise
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mt-5 rounded-lg border border-[#00E5FF]/15 bg-[#02070D]/55 p-4 text-xs leading-relaxed text-[#8BA8B8]">
                No weak topics flagged right now. Complete quizzes and JARVIS will automatically prioritize concepts needing reinforcement.
              </div>
            )}
          </div>

          <div className="mt-6 grid grid-cols-2 gap-2.5 border-t border-[#00E5FF]/15 pt-4">
            <button
              type="button"
              onClick={() => onNavigate('summarizer')}
              className="hud-btn-secondary flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium"
            >
              <BookOpen className="h-3.5 w-3.5" />
              Summarize
            </button>
            <button
              type="button"
              onClick={() => onNavigate('flashcards')}
              className="hud-btn-secondary flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium"
            >
              <Layers className="h-3.5 w-3.5" />
              Flashcards
            </button>
          </div>
        </HudPanel>
      </section>

      {/* Bottom Split: Indexed Documents & Activity Timeline */}
      <section className="grid gap-6 lg:grid-cols-12">
        <HudPanel className="p-6 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <p className="font-mono text-[10px] tracking-[0.18em] text-[#00E5FF] uppercase">
                Knowledge Vault
              </p>
              <h3 className="mt-0.5 font-display text-lg font-bold text-[#EAFBFF]">
                Recent Documents
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="font-mono text-xs text-[#00E5FF] hover:underline"
            >
              Manage Matrix
            </button>
          </div>

          {documents.length > 0 ? (
            <ul className="divide-y divide-[#00E5FF]/12">
              {documents.slice(0, 5).map((doc) => (
                <li key={doc.documentId} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#00E5FF]/25 bg-[#00E5FF]/10 text-[#00E5FF]">
                      <FileText className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#EAFBFF]">{doc.fileName}</p>
                      <p className="font-mono text-[11px] tabular-nums text-[#8BA8B8]">
                        {doc.totalPages} {doc.unitLabel === 'slide' ? 'slides' : 'pages'} ·{' '}
                        {formatFileSize(doc.fileSizeBytes)} ·{' '}
                        <span
                          className={
                            doc.status === 'failed'
                              ? 'text-[#FF5263]'
                              : doc.ocrStatus === 'completed'
                                ? 'text-[#9CEFFF]'
                                : 'text-[#00F5B0]'
                          }
                        >
                          {doc.status === 'failed'
                            ? 'FAILED'
                            : doc.ocrStatus === 'completed'
                              ? 'OCR READY'
                              : 'INDEXED'}
                        </span>
                      </p>
                    </div>
                  </div>
                  {doc.status === 'ready' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectDocumentAction(doc.documentId, 'chat')}
                        className="rounded-md border border-[#00E5FF]/30 bg-[#00E5FF]/10 px-2.5 py-1 font-mono text-[11px] text-[#9CEFFF] hover:bg-[#00E5FF]/20"
                      >
                        Q&amp;A
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectDocumentAction(doc.documentId, 'quiz')}
                        className="rounded-md border border-[#00E5FF]/20 px-2.5 py-1 font-mono text-[11px] text-[#8BA8B8] hover:border-[#00E5FF]/40 hover:text-[#EAFBFF]"
                      >
                        Quiz
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-[#8BA8B8]">
              No files indexed yet. Drop your lecture PDFs, Word docs, or images into the Document Matrix.
            </p>
          )}
        </HudPanel>

        <HudPanel className="p-6 lg:col-span-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <p className="font-mono text-[10px] tracking-[0.18em] text-[#00E5FF] uppercase">
                Activity Log
              </p>
              <h3 className="mt-0.5 font-display text-lg font-bold text-[#EAFBFF]">
                Recent Events
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="font-mono text-xs text-[#00E5FF] hover:underline"
            >
              Full Log
            </button>
          </div>
          {recentActivity.length > 0 ? (
            <ul className="relative space-y-4 border-l border-[#00E5FF]/20 pl-4">
              {recentActivity.map((item) => (
                <li key={item.id} className="relative">
                  <span
                    className={`absolute top-1.5 -left-[21px] h-2 w-2 rounded-full ${
                      item.kind === 'quiz'
                        ? 'bg-[#00F5B0] shadow-[0_0_6px_#00F5B0]'
                        : item.kind === 'chat'
                          ? 'bg-[#168BFF] shadow-[0_0_6px_#168BFF]'
                          : 'bg-[#00E5FF] shadow-[0_0_6px_#00E5FF]'
                    }`}
                  />
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[#EAFBFF]">{item.title}</p>
                      <p className="mt-0.5 font-mono text-[10px] text-[#8BA8B8]">
                        {item.meta} · {formatShortDate(item.date)}
                      </p>
                    </div>
                    {item.kind === 'chat' && (
                      <MessageSquareText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#00E5FF]/70" />
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-[#8BA8B8]">
              Your operational study timeline will populate as you upload documents, ask JARVIS, and complete quizzes.
            </p>
          )}
        </HudPanel>
      </section>
    </div>
  );
}
