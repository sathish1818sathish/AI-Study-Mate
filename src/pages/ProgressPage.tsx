import { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  Clock,
  Download,
  FileText,
  GraduationCap,
  History,
  MessageSquareText,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { deleteStudyNote } from '../services/firestoreService';
import { downloadTextFile, formatDateTime, formatShortDate } from '../utils/format';
import { CircularGauge, HudPanel, HudSectionHeader } from '../components/HudPrimitives';
import type {
  ChatMessage,
  Flashcard,
  PageRoute,
  QuizResultRecord,
  StudyDocument,
  StudyNote,
} from '../types';

interface ProgressPageProps {
  initialTab?: 'analytics' | 'history';
  documents: StudyDocument[];
  chatMessages: ChatMessage[];
  quizResults: QuizResultRecord[];
  flashcards: Flashcard[];
  studyNotes: StudyNote[];
  onNotesChanged: () => Promise<void>;
  onNavigate: (page: PageRoute) => void;
}

type HistoryFilter = 'all' | 'documents' | 'quizzes' | 'queries' | 'notes';

export function ProgressPage({
  initialTab = 'analytics',
  documents,
  chatMessages,
  quizResults,
  flashcards,
  studyNotes,
  onNotesChanged,
  onNavigate,
}: ProgressPageProps) {
  const { user } = useAuth();
  const [tab, setTab] = useState<'analytics' | 'history'>(initialTab);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [selectedNote, setSelectedNote] = useState<StudyNote | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const stats = useMemo(() => {
    const totalQuizzes = quizResults.length;
    const totalQuestions = quizResults.reduce((s, r) => s + r.totalQuestions, 0);
    const totalCorrect = quizResults.reduce((s, r) => s + r.correctAnswers, 0);
    const totalIncorrect = Math.max(0, totalQuestions - totalCorrect);
    const avgScore =
      totalQuizzes > 0
        ? Math.round(quizResults.reduce((s, r) => s + r.scorePercent, 0) / totalQuizzes)
        : 0;
    const learnedCards = flashcards.filter((c) => c.isLearned).length;
    const masteryPct = flashcards.length > 0 ? Math.round((learnedCards / flashcards.length) * 100) : 0;
    const userQueries = chatMessages.filter((m) => m.role === 'user').length;
    // Honest activity-derived study time estimate (minutes)
    const estimatedMinutes =
      totalQuizzes * 8 + userQueries * 2 + documents.length * 5 + learnedCards * 1;
    const estimatedLabel =
      estimatedMinutes >= 60
        ? `${Math.floor(estimatedMinutes / 60)}h ${estimatedMinutes % 60}m`
        : `${estimatedMinutes}m`;
    return {
      totalQuizzes,
      totalCorrect,
      totalIncorrect,
      avgScore,
      learnedCards,
      masteryPct,
      estimatedLabel,
    };
  }, [quizResults, flashcards, chatMessages, documents.length]);

  const historySeries = useMemo(() => {
    return [...quizResults]
      .reverse()
      .map((r, i) => ({
        name: `#${i + 1}`,
        score: r.scorePercent,
        topic: r.topic,
      }));
  }, [quizResults]);

  const weeklyActivity = useMemo(() => {
    const days: Array<{ key: string; label: string; actions: number }> = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      days.push({
        key,
        label: d.toLocaleDateString('en-US', { weekday: 'short' }),
        actions: 0,
      });
    }
    const dayMap = new Map(days.map((d) => [d.key, d]));
    const countDate = (iso?: string) => {
      if (!iso) return;
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return;
      const hit = dayMap.get(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
      if (hit) hit.actions += 1;
    };
    documents.forEach((d) => countDate(d.uploadedAt));
    quizResults.forEach((r) => countDate(r.completedAt));
    chatMessages.filter((m) => m.role === 'user').forEach((m) => countDate(m.createdAt));
    studyNotes.forEach((n) => countDate(n.createdAt));
    return days;
  }, [documents, quizResults, chatMessages, studyNotes]);

  const topicBreakdown = useMemo(() => {
    const map = new Map<string, { sum: number; count: number }>();
    for (const r of quizResults) {
      const key = r.topic.slice(0, 24);
      const entry = map.get(key) ?? { sum: 0, count: 0 };
      entry.sum += r.scorePercent;
      entry.count += 1;
      map.set(key, entry);
    }
    return Array.from(map.entries())
      .map(([topic, v]) => ({
        topic,
        average: Math.round(v.sum / v.count),
        attempts: v.count,
      }))
      .sort((a, b) => a.average - b.average)
      .slice(0, 8);
  }, [quizResults]);

  const weakTopics = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of quizResults) {
      for (const t of r.weakTopics) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [quizResults]);

  const timelineEvents = useMemo(() => {
    const items: Array<{
      id: string;
      type: Exclude<HistoryFilter, 'all'>;
      title: string;
      meta: string;
      date: string;
      badge: string;
    }> = [];

    for (const d of documents) {
      items.push({
        id: `doc_${d.documentId}`,
        type: 'documents',
        title: d.fileName,
        meta: `${d.totalPages} ${d.unitLabel === 'slide' ? 'slides' : 'pages'} · ${d.chunkCount} chunks`,
        date: d.uploadedAt ?? '',
        badge: d.ocrStatus === 'completed' ? 'OCR' : 'DOC',
      });
    }
    for (const r of quizResults) {
      items.push({
        id: `quiz_${r.resultId}`,
        type: 'quizzes',
        title: `Quiz: ${r.topic}`,
        meta: `${r.documentName} · ${r.correctAnswers}/${r.totalQuestions} correct`,
        date: r.completedAt ?? '',
        badge: `${r.scorePercent}%`,
      });
    }
    for (const m of chatMessages.filter((x) => x.role === 'user')) {
      items.push({
        id: `chat_${m.messageId}`,
        type: 'queries',
        title: m.content,
        meta: 'JARVIS / Smart Q&A',
        date: m.createdAt ?? '',
        badge: 'Q&A',
      });
    }
    for (const n of studyNotes) {
      items.push({
        id: `note_${n.noteId}`,
        type: 'notes',
        title: n.topic,
        meta: `${n.documentName} · ${n.kind}`,
        date: n.createdAt ?? '',
        badge: 'NOTE',
      });
    }

    return items
      .filter((item) => historyFilter === 'all' || item.type === historyFilter)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [documents, quizResults, chatMessages, studyNotes, historyFilter]);

  const handleDeleteNote = async (noteId: string) => {
    if (!user?.emailVerified) return;
    await deleteStudyNote(noteId);
    if (selectedNote?.noteId === noteId) setSelectedNote(null);
    await onNotesChanged();
  };

  return (
    <div className="space-y-6">
      <HudSectionHeader
        eyebrow="Performance Diagnostics"
        title={tab === 'analytics' ? 'Study Analytics' : 'Learning History'}
        subtitle="Track quiz accuracy, weekly study activity, flashcard mastery, and every recorded learning event."
        action={
          <div className="flex rounded-xl border border-[#00E5FF]/22 bg-[#061321]/85 p-1">
            <button
              type="button"
              onClick={() => setTab('analytics')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-mono text-xs uppercase transition-colors ${
                tab === 'analytics'
                  ? 'bg-[#00E5FF]/20 text-[#EAFBFF]'
                  : 'text-[#8BA8B8] hover:text-[#9CEFFF]'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Analytics
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-mono text-xs uppercase transition-colors ${
                tab === 'history'
                  ? 'bg-[#00E5FF]/20 text-[#EAFBFF]'
                  : 'text-[#8BA8B8] hover:text-[#9CEFFF]'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              History
            </button>
          </div>
        }
      />

      {tab === 'analytics' ? (
        <div className="space-y-6">
          {/* KPI Rings & Counters */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <HudPanel hover className="flex items-center justify-between gap-4 p-5">
              <div>
                <p className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
                  Quiz Accuracy
                </p>
                <p className="mt-1 text-xs text-[#9CEFFF]">
                  {stats.totalQuizzes} attempt{stats.totalQuizzes === 1 ? '' : 's'}
                </p>
              </div>
              <CircularGauge value={stats.avgScore} size={74} strokeWidth={6} color="#00E5FF" />
            </HudPanel>

            <HudPanel hover className="flex items-center justify-between gap-4 p-5">
              <div>
                <p className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
                  Card Mastery
                </p>
                <p className="mt-1 text-xs text-[#00F5B0]">
                  {stats.learnedCards}/{flashcards.length} mastered
                </p>
              </div>
              <CircularGauge value={stats.masteryPct} size={74} strokeWidth={6} color="#00F5B0" />
            </HudPanel>

            <HudPanel hover className="p-5">
              <div className="flex items-center gap-2 font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
                <Clock className="h-3.5 w-3.5 text-[#00E5FF]" />
                Est. Study Time
              </div>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#EAFBFF]">
                {stats.estimatedLabel}
              </p>
              <p className="mt-1 text-xs text-[#8BA8B8]">Derived from logged activity</p>
            </HudPanel>

            <HudPanel hover className="p-5">
              <p className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
                Verified Answers
              </p>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums">
                <span className="text-[#00F5B0]">{stats.totalCorrect}</span>
                <span className="mx-1.5 text-[#8BA8B8]">/</span>
                <span className="text-[#FF5263]">{stats.totalIncorrect}</span>
              </p>
              <p className="mt-1 text-xs text-[#8BA8B8]">Correct vs Incorrect</p>
            </HudPanel>
          </div>

          {/* Charts */}
          <div className="grid gap-6 lg:grid-cols-2">
            <HudPanel corners className="p-6">
              <h3 className="font-display text-base font-bold text-[#EAFBFF]">
                Score Progression
              </h3>
              <p className="mb-4 text-xs text-[#8BA8B8]">Quiz accuracy across attempts</p>
              {historySeries.length > 0 ? (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={historySeries} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,229,255,0.12)" vertical={false} />
                      <XAxis dataKey="name" tick={{ fill: '#8BA8B8', fontSize: 11 }} axisLine={false} tickLine={false} />
                      <YAxis domain={[0, 100]} tick={{ fill: '#8BA8B8', fontSize: 11 }} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#061321',
                          borderColor: 'rgba(0,229,255,0.4)',
                          borderRadius: '0.5rem',
                          color: '#EAFBFF',
                          fontSize: '12px',
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="score"
                        stroke="#00E5FF"
                        strokeWidth={2.5}
                        dot={{ r: 4, fill: '#00E5FF' }}
                        name="Score (%)"
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-[#00E5FF]/20 text-xs text-[#8BA8B8]">
                  Complete quizzes to plot your score trend.
                </div>
              )}
            </HudPanel>

            <HudPanel corners className="p-6">
              <h3 className="font-display text-base font-bold text-[#EAFBFF]">
                Weekly Activity
              </h3>
              <p className="mb-4 text-xs text-[#8BA8B8]">Study events logged over the last 7 days</p>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weeklyActivity} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,229,255,0.12)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fill: '#8BA8B8', fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fill: '#8BA8B8', fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#061321',
                        borderColor: 'rgba(0,229,255,0.4)',
                        borderRadius: '0.5rem',
                        color: '#EAFBFF',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="actions" fill="#168BFF" radius={[6, 6, 0, 0]} name="Events" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </HudPanel>
          </div>

          {/* Topic Performance & Weak Topics */}
          <HudPanel corners className="p-6">
            <h3 className="font-display text-base font-bold text-[#EAFBFF]">
              Topic-Wise Performance
            </h3>
            <p className="mb-4 text-xs text-[#8BA8B8]">
              Lowest-scoring topics appear first for focused revision
            </p>
            {topicBreakdown.length > 0 ? (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={topicBreakdown}
                    layout="vertical"
                    margin={{ top: 4, right: 16, left: 10, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,229,255,0.12)" horizontal={false} />
                    <XAxis type="number" domain={[0, 100]} tick={{ fill: '#8BA8B8', fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis type="category" dataKey="topic" width={120} tick={{ fill: '#9CEFFF', fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#061321',
                        borderColor: 'rgba(0,229,255,0.4)',
                        borderRadius: '0.5rem',
                        color: '#EAFBFF',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="average" fill="#00E5FF" radius={[0, 6, 6, 0]} name="Avg (%)" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="py-8 text-center text-xs text-[#8BA8B8]">
                No topic analytics recorded yet.
              </p>
            )}
          </HudPanel>

          {weakTopics.length > 0 && (
            <HudPanel className="p-6">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-bold text-[#EAFBFF]">
                    Revision Recommendations
                  </h3>
                  <p className="text-xs text-[#8BA8B8]">
                    Concepts requiring reinforcement based on quiz history
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('explainer')}
                  className="font-mono text-xs text-[#00E5FF] hover:underline"
                >
                  Open Concept Explainer
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {weakTopics.map(([topic, count]) => (
                  <div
                    key={topic}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[#FFC857]/35 bg-[#FFC857]/8 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#EAFBFF]">{topic}</p>
                      <p className="font-mono text-[10px] text-[#FFC857]">
                        Missed {count} {count === 1 ? 'time' : 'times'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('quiz')}
                      className="shrink-0 font-mono text-xs font-semibold text-[#00E5FF] uppercase hover:underline"
                    >
                      Practice
                    </button>
                  </div>
                ))}
              </div>
            </HudPanel>
          )}

          {/* Saved Notes */}
          <HudPanel className="p-6">
            <h3 className="mb-4 font-display text-base font-bold text-[#EAFBFF]">
              Saved Explanations &amp; Summaries
            </h3>
            {studyNotes.length === 0 ? (
              <p className="py-4 text-sm text-[#8BA8B8]">
                Save any explanation or summary to revisit it here before exams.
              </p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {studyNotes.map((n) => (
                  <div
                    key={n.noteId}
                    className="flex items-start justify-between gap-3 rounded-xl border border-[#00E5FF]/18 bg-[#02070D]/55 p-4"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedNote(n)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate text-sm font-semibold text-[#EAFBFF] hover:text-[#00E5FF]">
                        {n.topic}
                      </p>
                      <p className="mt-1 font-mono text-[10px] capitalize text-[#8BA8B8]">
                        {n.kind} · {n.mode.replace('_', ' ')} · {formatShortDate(n.createdAt)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteNote(n.noteId)}
                      aria-label="Delete saved note"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#8BA8B8] hover:bg-[#FF5263]/12 hover:text-[#FF5263]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </HudPanel>
        </div>
      ) : (
        /* Learning History Tab */
        <HudPanel corners className="p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', 'All Events'],
                  ['documents', 'Documents'],
                  ['quizzes', 'Quizzes'],
                  ['queries', 'Queries'],
                  ['notes', 'Notes'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setHistoryFilter(key)}
                  className={`rounded-lg border px-3 py-1.5 font-mono text-[11px] uppercase transition-colors ${
                    historyFilter === key
                      ? 'border-[#00E5FF]/60 bg-[#00E5FF]/15 text-[#EAFBFF]'
                      : 'border-[#00E5FF]/15 bg-[#02070D]/55 text-[#8BA8B8] hover:text-[#9CEFFF]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="font-mono text-xs tabular-nums text-[#8BA8B8]">
              {timelineEvents.length} record{timelineEvents.length === 1 ? '' : 's'}
            </span>
          </div>

          {timelineEvents.length === 0 ? (
            <p className="py-10 text-center text-sm text-[#8BA8B8]">
              No activity recorded for this filter yet.
            </p>
          ) : (
            <ul className="relative space-y-3 border-l border-[#00E5FF]/20 pl-5">
              {timelineEvents.map((ev) => (
                <li
                  key={ev.id}
                  className="relative flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#00E5FF]/14 bg-[#02070D]/50 p-4"
                >
                  <span className="absolute top-1/2 -left-[25px] h-2.5 w-2.5 -translate-y-1/2 rounded-full bg-[#00E5FF] shadow-[0_0_8px_#00E5FF]" />
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#00E5FF]/25 bg-[#00E5FF]/10 text-[#00E5FF]">
                      {ev.type === 'documents' ? (
                        <FileText className="h-4 w-4" />
                      ) : ev.type === 'quizzes' ? (
                        <GraduationCap className="h-4 w-4" />
                      ) : (
                        <MessageSquareText className="h-4 w-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#EAFBFF]">{ev.title}</p>
                      <p className="mt-0.5 font-mono text-[10px] text-[#8BA8B8]">
                        {ev.meta} · {formatDateTime(ev.date)}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded border border-[#00E5FF]/35 bg-[#00E5FF]/10 px-2 py-0.5 font-mono text-[10px] font-bold text-[#9CEFFF] uppercase">
                    {ev.badge}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </HudPanel>
      )}

      {/* Note Viewer Modal */}
      {selectedNote && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#02070D]/80 p-4 backdrop-blur-sm">
          <div className="hud-panel-glow flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl">
            <div className="flex items-center justify-between border-b border-[#00E5FF]/20 px-6 py-4">
              <div className="min-w-0">
                <h3 className="truncate font-display text-lg font-bold text-[#EAFBFF]">
                  {selectedNote.topic}
                </h3>
                <p className="font-mono text-[11px] capitalize text-[#8BA8B8]">
                  {selectedNote.documentName} · {selectedNote.kind}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => downloadTextFile(`${selectedNote.topic}.md`, selectedNote.content)}
                  className="hud-btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedNote(null)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#00E5FF]/22 text-[#9CEFFF] hover:bg-[#00E5FF]/12"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="prose prose-sm prose-hud max-w-none overflow-y-auto p-6">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{selectedNote.content}</ReactMarkdown>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
