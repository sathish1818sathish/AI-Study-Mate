import { useCallback, useEffect, useState } from 'react';
import {
  BrainCircuit,
  CheckCircle2,
  Lightbulb,
  Loader2,
  Send,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import { HudPanel, HudSectionHeader, TypingIndicator } from '../components/HudPrimitives';
import { api } from '../services/api';
import type {
  Difficulty,
  PageRoute,
  StudyDocument,
  TutorInteraction,
  TutorTopicMastery,
  WeakTopicItem,
} from '../types';

interface TutorPageProps {
  documents: StudyDocument[];
  onNavigate: (page: PageRoute) => void;
}

export function TutorPage({ documents, onNavigate }: TutorPageProps) {
  const readyDocs = documents.filter((d) => d.status === 'ready');
  const [history, setHistory] = useState<TutorInteraction[]>([]);
  const [mastery, setMastery] = useState<TutorTopicMastery[]>([]);
  const [weakTopics, setWeakTopics] = useState<WeakTopicItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [topic, setTopic] = useState('');
  const [subject, setSubject] = useState('');
  const [question, setQuestion] = useState('');
  const [mode, setMode] = useState<Difficulty>('intermediate');
  const [autoAdjust, setAutoAdjust] = useState(true);
  const [selectedDocs, setSelectedDocs] = useState<string[]>([]);
  const [revealedAnswers, setRevealedAnswers] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getTutorState();
      setHistory(data.history);
      setMastery(data.topicMastery);
      setWeakTopics(data.weakTopics);
      if (!topic && data.weakTopics.length > 0) {
        setTopic(data.weakTopics[0].topic);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load AI tutor state.');
    } finally {
      setLoading(false);
    }
  }, [topic]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim() || !question.trim()) {
      setError('Please enter both a topic and your question.');
      return;
    }
    setSending(true);
    setError(null);
    const qText = question.trim();
    const tText = topic.trim();
    try {
      const result = await api.askAdaptiveTutor({
        topic: tText,
        subject: subject.trim() || 'General',
        question: qText,
        mode,
        autoAdjust,
        documentIds: selectedDocs,
      });
      setHistory((prev) => [
        ...prev,
        {
          id: `local_${Date.now()}`,
          role: 'student',
          content: `[${tText}] ${qText}`,
          mode,
          createdAt: new Date().toISOString(),
        },
        result.entry,
      ]);
      setMastery(result.topicMastery);
      setQuestion('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not get tutor response.');
    } finally {
      setSending(false);
    }
  };

  const handlePracticeFeedback = async (tName: string, correct: boolean) => {
    try {
      const updated = await api.updateTutorMastery({
        topic: tName,
        subject: subject.trim() || undefined,
        practiceCorrect: correct,
      });
      setMastery(updated.topicMastery);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update understanding score.');
    }
  };

  return (
    <div className="space-y-6">
      <HudSectionHeader
        eyebrow="JARVIS Learning Intelligence · TUT-14"
        title="Adaptive AI Tutor"
        subtitle="A personal teacher that adapts explanations using beginner, intermediate, or advanced modes and your real quiz performance."
        action={
          <button
            type="button"
            onClick={() => onNavigate('weak-topics')}
            className="hud-btn-secondary rounded-lg px-3.5 py-2 text-xs font-semibold"
          >
            View Weak Topics
          </button>
        }
      />

      {error && (
        <div className="rounded-xl border border-[#FF5263]/40 bg-[#FF5263]/10 px-4 py-3 text-sm text-[#FF99A3]">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Main Tutor Workspace */}
        <div className="space-y-5 lg:col-span-8">
          <HudPanel corners glow className="p-5">
            <form onSubmit={(e) => void handleAsk(e)} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-mono text-[10px] tracking-wider text-[#9CEFFF] uppercase">
                    Topic to Learn
                  </label>
                  <input
                    type="text"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="e.g., Virtual Memory Paging"
                    className="hud-input w-full rounded-lg px-3 py-2 text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block font-mono text-[10px] tracking-wider text-[#9CEFFF] uppercase">
                    Subject (optional)
                  </label>
                  <input
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="e.g., Operating Systems"
                    className="hud-input w-full rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 rounded-lg border border-[#00E5FF]/20 bg-[#02070D]/60 p-1">
                  {(['beginner', 'intermediate', 'advanced'] as Difficulty[]).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setMode(lvl)}
                      className={`rounded-md px-3 py-1.5 font-mono text-[11px] font-medium uppercase transition-colors ${
                        mode === lvl
                          ? 'bg-[#00E5FF] text-[#02070D]'
                          : 'text-[#8BA8B8] hover:text-[#EAFBFF]'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#9CEFFF]">
                  <input
                    type="checkbox"
                    checked={autoAdjust}
                    onChange={(e) => setAutoAdjust(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#00E5FF]"
                  />
                  Auto-adjust difficulty from quiz accuracy
                </label>
              </div>

              {readyDocs.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {readyDocs.slice(0, 6).map((d) => {
                    const active = selectedDocs.includes(d.documentId);
                    return (
                      <button
                        key={d.documentId}
                        type="button"
                        onClick={() =>
                          setSelectedDocs((prev) =>
                            prev.includes(d.documentId)
                              ? prev.filter((id) => id !== d.documentId)
                              : [...prev, d.documentId],
                          )
                        }
                        className={`rounded border px-2 py-1 text-[11px] ${
                          active
                            ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#EAFBFF]'
                            : 'border-[#00E5FF]/18 text-[#8BA8B8] hover:text-[#9CEFFF]'
                        }`}
                      >
                        {d.fileName}
                      </button>
                    );
                  })}
                </div>
              )}

              <div>
                <textarea
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  rows={3}
                  placeholder="Ask your tutor to teach a concept with analogies, step-by-step reasoning, hints, and practice questions..."
                  className="hud-input w-full rounded-lg px-3.5 py-2.5 text-sm"
                  required
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                {sending ? (
                  <TypingIndicator label="Adapting lesson to your level" />
                ) : (
                  <span className="text-xs text-[#8BA8B8]">
                    Responses update your topic mastery tracker automatically.
                  </span>
                )}
                <button
                  type="submit"
                  disabled={sending}
                  className="hud-btn-primary inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold"
                >
                  <Send className="h-3.5 w-3.5" />
                  Teach Me
                </button>
              </div>
            </form>
          </HudPanel>

          {/* Lesson Stream */}
          {loading ? (
            <HudPanel className="flex justify-center p-10">
              <Loader2 className="h-5 w-5 animate-spin text-[#00E5FF]" />
            </HudPanel>
          ) : history.length === 0 ? (
            <HudPanel className="p-8 text-center">
              <BrainCircuit className="mx-auto h-10 w-10 text-[#00E5FF]/70" />
              <p className="mt-3 font-display text-base font-bold text-[#EAFBFF]">
                Start Your First Adaptive Lesson
              </p>
              <p className="mt-1 text-xs text-[#8BA8B8]">
                Enter a topic above or click a weak topic on the right to begin guided coaching.
              </p>
            </HudPanel>
          ) : (
            <div className="space-y-4">
              {[...history].reverse().map((msg) => (
                <HudPanel
                  key={msg.id}
                  className={`p-5 ${
                    msg.role === 'student'
                      ? 'border-[#168BFF]/35 bg-[#168BFF]/8'
                      : 'border-[#00E5FF]/25'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[10px] tracking-[0.16em] text-[#00E5FF] uppercase">
                      {msg.role === 'student' ? 'Student Question' : `Adaptive Tutor · ${msg.mode ?? 'intermediate'}`}
                    </span>
                    {msg.adjustedReason && (
                      <span className="rounded border border-[#FFC857]/40 bg-[#FFC857]/10 px-2 py-0.5 text-[10px] text-[#FFC857]">
                        {msg.adjustedReason}
                      </span>
                    )}
                  </div>

                  <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[#EAFBFF]">
                    {msg.content}
                  </p>

                  {msg.analogies && msg.analogies.length > 0 && (
                    <div className="mt-4 rounded-lg border border-[#00E5FF]/20 bg-[#0B1B2A]/60 p-3.5">
                      <p className="flex items-center gap-1.5 font-mono text-[10px] tracking-wider text-[#9CEFFF] uppercase">
                        <Lightbulb className="h-3.5 w-3.5 text-[#FFC857]" />
                        Analogies & Intuition
                      </p>
                      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-[#EAFBFF]/90">
                        {msg.analogies.map((a, idx) => (
                          <li key={idx}>{a}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {msg.steps && msg.steps.length > 0 && (
                    <div className="mt-4">
                      <p className="font-mono text-[10px] tracking-wider text-[#9CEFFF] uppercase">
                        Step-by-Step Breakdown
                      </p>
                      <ol className="mt-2 space-y-1.5 text-xs text-[#EAFBFF]/90">
                        {msg.steps.map((step, idx) => (
                          <li key={idx} className="flex gap-2">
                            <span className="font-mono font-bold text-[#00E5FF]">{idx + 1}.</span>
                            <span>{step}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {msg.practiceQuestions && msg.practiceQuestions.length > 0 && (
                    <div className="mt-4 space-y-2 border-t border-[#00E5FF]/15 pt-4">
                      <p className="font-mono text-[10px] tracking-wider text-[#00F5B0] uppercase">
                        Check Your Understanding
                      </p>
                      {msg.practiceQuestions.map((pq, idx) => {
                        const ansKey = `${msg.id}_${idx}`;
                        const shown = Boolean(revealedAnswers[ansKey]);
                        return (
                          <div
                            key={ansKey}
                            className="rounded-lg border border-[#00E5FF]/18 bg-[#02070D]/60 p-3"
                          >
                            <p className="text-xs font-medium text-[#EAFBFF]">{pq.question}</p>
                            <p className="mt-1 text-[11px] text-[#8BA8B8]">Hint: {pq.hint}</p>
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setRevealedAnswers((prev) => ({ ...prev, [ansKey]: !shown }))
                                }
                                className="hud-btn-secondary rounded px-2.5 py-1 text-[11px]"
                              >
                                {shown ? 'Hide Answer' : 'Show Answer'}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handlePracticeFeedback(topic || 'General', true)}
                                className="inline-flex items-center gap-1 rounded border border-[#00F5B0]/40 bg-[#00F5B0]/10 px-2 py-1 text-[11px] text-[#00F5B0] hover:bg-[#00F5B0]/20"
                              >
                                <ThumbsUp className="h-3 w-3" /> Got it
                              </button>
                              <button
                                type="button"
                                onClick={() => void handlePracticeFeedback(topic || 'General', false)}
                                className="inline-flex items-center gap-1 rounded border border-[#FF5263]/40 bg-[#FF5263]/10 px-2 py-1 text-[11px] text-[#FF5263] hover:bg-[#FF5263]/20"
                              >
                                <ThumbsDown className="h-3 w-3" /> Need practice
                              </button>
                            </div>
                            {shown && (
                              <p className="mt-2 rounded border border-[#00F5B0]/25 bg-[#00F5B0]/8 p-2 text-xs text-[#EAFBFF]">
                                <CheckCircle2 className="mr-1 inline h-3.5 w-3.5 text-[#00F5B0]" />
                                {pq.answer}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {msg.citations && msg.citations.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5 border-t border-[#00E5FF]/12 pt-3">
                      {msg.citations.map((c, i) => (
                        <span
                          key={i}
                          className="rounded border border-[#00E5FF]/25 bg-[#0B1B2A] px-2 py-0.5 font-mono text-[10px] text-[#9CEFFF]"
                        >
                          {c.fileName} · {c.unitLabel === 'slide' ? 'Slide' : 'Page'} {c.pageNumber}
                        </span>
                      ))}
                    </div>
                  )}
                </HudPanel>
              ))}
            </div>
          )}
        </div>

        {/* Side Column: Topic Mastery & Quick Weak Topics */}
        <div className="space-y-4 lg:col-span-4">
          <HudPanel corners className="p-5">
            <h3 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#9CEFFF] uppercase">
              Topic Understanding Tracker
            </h3>
            {mastery.length === 0 ? (
              <p className="mt-3 text-xs text-[#8BA8B8]">
                Complete a tutoring session to track topic-by-topic mastery.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {mastery.map((m) => (
                  <div
                    key={m.topicKey}
                    className="rounded-lg border border-[#00E5FF]/15 bg-[#0B1B2A]/60 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setTopic(m.topic);
                          setSubject(m.subject);
                          setMode(m.currentDifficulty);
                        }}
                        className="truncate text-left text-xs font-semibold text-[#EAFBFF] hover:text-[#00E5FF]"
                      >
                        {m.topic}
                      </button>
                      <span className="font-mono text-xs font-bold text-[#00E5FF]">
                        {m.understandingScore}%
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#02070D]">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${m.understandingScore}%`,
                          backgroundColor:
                            m.understandingScore >= 75
                              ? '#00F5B0'
                              : m.understandingScore >= 45
                                ? '#FFC857'
                                : '#FF5263',
                        }}
                      />
                    </div>
                    <p className="mt-1.5 font-mono text-[10px] text-[#8BA8B8]">
                      {m.currentDifficulty} · {m.sessionsCount} sessions
                    </p>
                  </div>
                ))}
              </div>
            )}
          </HudPanel>

          <HudPanel className="p-5">
            <h3 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#FFC857] uppercase">
              Focus Recommendations
            </h3>
            {weakTopics.length === 0 ? (
              <p className="mt-3 text-xs text-[#8BA8B8]">
                Take quizzes or review flashcards to populate personalized weak topic suggestions.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {weakTopics.map((wt) => (
                  <button
                    key={wt.topicKey}
                    type="button"
                    onClick={() => {
                      setTopic(wt.topic);
                      setMode(wt.accuracyPercent < 50 ? 'beginner' : 'intermediate');
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#00E5FF]/15 bg-[#0B1B2A]/50 px-3 py-2 text-left hover:border-[#00E5FF]/40"
                  >
                    <span className="truncate text-xs text-[#EAFBFF]">{wt.topic}</span>
                    <span
                      className={`shrink-0 font-mono text-[11px] font-bold ${
                        wt.level === 'critical'
                          ? 'text-[#FF5263]'
                          : wt.level === 'needs_improvement'
                            ? 'text-[#FFC857]'
                            : 'text-[#00F5B0]'
                      }`}
                    >
                      {wt.accuracyPercent}%
                    </span>
                  </button>
                ))}
              </div>
            )}
          </HudPanel>
        </div>
      </div>
    </div>
  );
}
