import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Plus,
  Target,
  Trash2,
} from 'lucide-react';
import { CircularGauge, HudPanel, HudSectionHeader, TypingIndicator } from '../components/HudPrimitives';
import { api } from '../services/api';
import { formatShortDate } from '../utils/format';
import type { ExamPlanView, PageRoute, StudyDocument } from '../types';

interface ExamPrepPageProps {
  documents: StudyDocument[];
  onNavigate: (page: PageRoute) => void;
}

export function ExamPrepPage({ documents, onNavigate }: ExamPrepPageProps) {
  const readyDocs = documents.filter((d) => d.status === 'ready');
  const [exams, setExams] = useState<ExamPlanView[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [showBuilder, setShowBuilder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openAnswers, setOpenAnswers] = useState<Record<string, boolean>>({});

  // Create form
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [examDate, setExamDate] = useState(() => {
    const d = new Date(Date.now() + 21 * 24 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 10);
  });
  const [syllabusDocIds, setSyllabusDocIds] = useState<string[]>([]);
  const [pyqDocIds, setPyqDocIds] = useState<string[]>([]);
  const [syllabusText, setSyllabusText] = useState('');

  // Quick mock exam logger
  const [mockTitle, setMockTitle] = useState('');
  const [mockCorrect, setMockCorrect] = useState(0);
  const [mockTotal, setMockTotal] = useState(20);
  const [mockWeak, setMockWeak] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.getExamPlans();
      setExams(list);
      if (list.length > 0 && !activeId) setActiveId(list[0].examId);
      if (list.length === 0) setShowBuilder(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load exam plans.');
    } finally {
      setLoading(false);
    }
  }, [activeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const activeExam = exams.find((e) => e.examId === activeId) ?? exams[0] ?? null;

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !subject.trim()) return;
    setGenerating(true);
    setError(null);
    try {
      const created = await api.generateExamPlan({
        title: title.trim(),
        subject: subject.trim(),
        examDate,
        syllabusDocIds,
        pyqDocIds,
        syllabusText: syllabusText.trim() || undefined,
      });
      setExams((prev) => [created, ...prev]);
      setActiveId(created.examId);
      setShowBuilder(false);
      setTitle('');
      setSubject('');
      setSyllabusText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate exam prep roadmap.');
    } finally {
      setGenerating(false);
    }
  };

  const handleToggleTopic = async (examId: string, topicId: string, completed: boolean) => {
    try {
      const updated = await api.updateExamPlan(examId, { topicId, completed: !completed });
      setExams((prev) => prev.map((ex) => (ex.examId === updated.examId ? updated : ex)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update topic completion.');
    }
  };

  const handleLogMock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeExam || !mockTitle.trim()) return;
    try {
      const updated = await api.recordExamMock(activeExam.examId, {
        title: mockTitle.trim(),
        totalQuestions: Math.max(1, mockTotal),
        correctAnswers: Math.max(0, Math.min(mockTotal, mockCorrect)),
        weakTopics: mockWeak.split(',').map((s) => s.trim()).filter(Boolean),
      });
      setExams((prev) => prev.map((ex) => (ex.examId === updated.examId ? updated : ex)));
      setMockTitle('');
      setMockWeak('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record mock exam.');
    }
  };

  const handleDelete = async (examId: string) => {
    try {
      await api.deleteExamPlan(examId);
      setExams((prev) => {
        const next = prev.filter((e) => e.examId !== examId);
        if (activeId === examId) setActiveId(next[0]?.examId ?? null);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete exam plan.');
    }
  };

  const toggleArr = (list: string[], id: string, setter: (v: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  return (
    <div className="space-y-6">
      <HudSectionHeader
        eyebrow="JARVIS Learning Intelligence · EXM-18"
        title="Exam Preparation Mode"
        subtitle="Evidence-based exam roadmaps, syllabus prioritization, mock score tracking, and readiness diagnostics."
        action={
          <button
            type="button"
            onClick={() => setShowBuilder((s) => !s)}
            className="hud-btn-primary inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" />
            {showBuilder ? 'Close Builder' : 'New Exam Plan'}
          </button>
        }
      />

      {/* Explicit Transparency Disclaimer */}
      <div className="flex items-start gap-2.5 rounded-xl border border-[#FFC857]/35 bg-[#FFC857]/8 px-4 py-3 text-xs text-[#FFC857]">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          Study priorities and practice questions are evidence-based preparation aids generated from your syllabus and reference materials. They do not predict or guarantee actual exam questions.
        </span>
      </div>

      {error && (
        <div className="rounded-xl border border-[#FF5263]/40 bg-[#FF5263]/10 px-4 py-3 text-sm text-[#FF99A3]">
          {error}
        </div>
      )}

      {showBuilder && (
        <HudPanel corners glow className="p-5 sm:p-6">
          <h3 className="font-display text-lg font-bold text-[#EAFBFF]">Create Exam Roadmap</h3>
          <form onSubmit={(e) => void handleGenerate(e)} className="mt-4 grid gap-4 md:grid-cols-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Exam title (e.g., Midterm Examination)"
              className="hud-input rounded-lg px-3 py-2.5 text-sm"
              required
            />
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Subject (e.g., DBMS)"
              className="hud-input rounded-lg px-3 py-2.5 text-sm"
              required
            />
            <input
              type="date"
              value={examDate}
              onChange={(e) => setExamDate(e.target.value)}
              className="hud-input rounded-lg px-3 py-2.5 text-sm"
              required
            />

            {readyDocs.length > 0 && (
              <>
                <div className="md:col-span-3">
                  <p className="mb-1.5 font-mono text-[10px] tracking-wider text-[#9CEFFF] uppercase">
                    Select Syllabus / Lecture Documents
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {readyDocs.map((d) => (
                      <button
                        key={`syl_${d.documentId}`}
                        type="button"
                        onClick={() => toggleArr(syllabusDocIds, d.documentId, setSyllabusDocIds)}
                        className={`rounded-lg border px-2.5 py-1 text-xs ${
                          syllabusDocIds.includes(d.documentId)
                            ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#EAFBFF]'
                            : 'border-[#00E5FF]/20 text-[#8BA8B8]'
                        }`}
                      >
                        {d.fileName}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="md:col-span-3">
                  <p className="mb-1.5 font-mono text-[10px] tracking-wider text-[#FFC857] uppercase">
                    Select Previous-Year Question Papers (optional)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {readyDocs.map((d) => (
                      <button
                        key={`pyq_${d.documentId}`}
                        type="button"
                        onClick={() => toggleArr(pyqDocIds, d.documentId, setPyqDocIds)}
                        className={`rounded-lg border px-2.5 py-1 text-xs ${
                          pyqDocIds.includes(d.documentId)
                            ? 'border-[#FFC857] bg-[#FFC857]/15 text-[#EAFBFF]'
                            : 'border-[#FFC857]/25 text-[#8BA8B8]'
                        }`}
                      >
                        {d.fileName}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            <div className="md:col-span-3">
              <textarea
                value={syllabusText}
                onChange={(e) => setSyllabusText(e.target.value)}
                rows={3}
                placeholder="Or paste your syllabus topics / units directly here..."
                className="hud-input w-full rounded-lg px-3.5 py-2.5 text-sm"
              />
            </div>

            <div className="flex justify-end md:col-span-3">
              {generating ? (
                <TypingIndicator label="Building exam strategy" />
              ) : (
                <button
                  type="submit"
                  className="hud-btn-primary inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold"
                >
                  <Target className="h-4 w-4" />
                  Build Exam Roadmap
                </button>
              )}
            </div>
          </form>
        </HudPanel>
      )}

      {loading ? (
        <HudPanel className="flex justify-center p-12">
          <Loader2 className="h-6 w-6 animate-spin text-[#00E5FF]" />
        </HudPanel>
      ) : !activeExam ? (
        <HudPanel className="p-10 text-center">
          <Target className="mx-auto h-10 w-10 text-[#00E5FF]/70" />
          <p className="mt-3 font-display text-lg font-bold text-[#EAFBFF]">No Exam Plans Created</p>
          <p className="mt-1 text-sm text-[#8BA8B8]">
            Select your syllabus or paste topics above to build a countdown exam roadmap.
          </p>
        </HudPanel>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-4">
            <HudPanel corners glow className="p-5">
              <div className="flex items-center justify-between gap-4">
                <CircularGauge
                  value={activeExam.readiness.readinessScore}
                  size={108}
                  color={
                    activeExam.readiness.readinessScore >= 80
                      ? '#00F5B0'
                      : activeExam.readiness.readinessScore >= 55
                        ? '#00E5FF'
                        : '#FFC857'
                  }
                  sublabel="Readiness"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-mono text-[10px] tracking-wider text-[#00E5FF] uppercase">
                    {activeExam.readiness.statusLabel}
                  </p>
                  <p className="font-display text-2xl font-bold text-[#EAFBFF]">
                    {Math.max(0, activeExam.readiness.daysRemaining)} Days
                  </p>
                  <p className="text-xs text-[#8BA8B8]">
                    until {formatShortDate(activeExam.examDate)}
                  </p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-lg border border-[#00E5FF]/15 bg-[#0B1B2A]/55 p-2.5">
                  <p className="text-[#8BA8B8]">Syllabus Done</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-[#00E5FF]">
                    {activeExam.readiness.syllabusCompletionPercent}%
                  </p>
                </div>
                <div className="rounded-lg border border-[#00E5FF]/15 bg-[#0B1B2A]/55 p-2.5">
                  <p className="text-[#8BA8B8]">Accuracy</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-[#00F5B0]">
                    {activeExam.readiness.accuracyPercent}%
                  </p>
                </div>
                <div className="rounded-lg border border-[#00E5FF]/15 bg-[#0B1B2A]/55 p-2.5">
                  <p className="text-[#8BA8B8]">High-Priority Left</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-[#FFC857]">
                    {activeExam.readiness.highPriorityPending}
                  </p>
                </div>
                <div className="rounded-lg border border-[#00E5FF]/15 bg-[#0B1B2A]/55 p-2.5">
                  <p className="text-[#8BA8B8]">Weak Topics</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-[#FF5263]">
                    {activeExam.readiness.weakCount}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('quiz')}
                  className="hud-btn-primary flex-1 rounded-lg py-2 text-xs font-semibold"
                >
                  Run Revision Quiz
                </button>
                <button
                  type="button"
                  aria-label="Delete exam plan"
                  onClick={() => void handleDelete(activeExam.examId)}
                  className="rounded-lg border border-[#FF5263]/30 px-2.5 text-[#FF5263] hover:bg-[#FF5263]/10"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </HudPanel>

            {/* Log Mock Exam Result */}
            <HudPanel className="p-5">
              <h3 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#9CEFFF] uppercase">
                Log Mock Exam Score
              </h3>
              <form onSubmit={(e) => void handleLogMock(e)} className="mt-3 space-y-2.5">
                <input
                  type="text"
                  value={mockTitle}
                  onChange={(e) => setMockTitle(e.target.value)}
                  placeholder="Mock paper name"
                  className="hud-input w-full rounded-lg px-3 py-2 text-xs"
                  required
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={0}
                    value={mockCorrect}
                    onChange={(e) => setMockCorrect(Number(e.target.value) || 0)}
                    placeholder="Correct"
                    className="hud-input rounded-lg px-3 py-2 text-xs"
                  />
                  <input
                    type="number"
                    min={1}
                    value={mockTotal}
                    onChange={(e) => setMockTotal(Number(e.target.value) || 20)}
                    placeholder="Total Qs"
                    className="hud-input rounded-lg px-3 py-2 text-xs"
                  />
                </div>
                <input
                  type="text"
                  value={mockWeak}
                  onChange={(e) => setMockWeak(e.target.value)}
                  placeholder="Weak topics (comma separated)"
                  className="hud-input w-full rounded-lg px-3 py-2 text-xs"
                />
                <button type="submit" className="hud-btn-secondary w-full rounded-lg py-2 text-xs font-semibold">
                  Record Mock Result
                </button>
              </form>

              {activeExam.mockResults.length > 0 && (
                <div className="mt-4 space-y-2 border-t border-[#00E5FF]/15 pt-3">
                  {activeExam.mockResults.slice(0, 5).map((m) => (
                    <div key={m.mockId} className="flex items-center justify-between text-xs">
                      <span className="truncate text-[#EAFBFF]">{m.title}</span>
                      <span className="font-mono font-bold text-[#00E5FF]">{m.scorePercent}%</span>
                    </div>
                  ))}
                </div>
              )}
            </HudPanel>

            {exams.length > 1 && (
              <HudPanel className="p-4">
                <p className="mb-2 font-mono text-[10px] tracking-wider text-[#8BA8B8] uppercase">
                  Other Exams
                </p>
                <div className="space-y-1.5">
                  {exams.map((ex) => (
                    <button
                      key={ex.examId}
                      type="button"
                      onClick={() => setActiveId(ex.examId)}
                      className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-xs ${
                        ex.examId === activeExam.examId
                          ? 'border-[#00E5FF]/50 bg-[#00E5FF]/12 text-[#EAFBFF]'
                          : 'border-[#00E5FF]/15 text-[#8BA8B8]'
                      }`}
                    >
                      <span className="truncate">{ex.subject}</span>
                      <span className="font-mono">{ex.readiness.daysRemaining}d</span>
                    </button>
                  ))}
                </div>
              </HudPanel>
            )}
          </div>

          {/* Chapters & Evidence-Based Practice Questions */}
          <div className="space-y-4 lg:col-span-8">
            {activeExam.chapters.map((ch, cIdx) => (
              <HudPanel key={cIdx} corners className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#00E5FF]/15 pb-3">
                  <div>
                    <p className="font-mono text-[10px] tracking-wider text-[#00E5FF] uppercase">
                      Chapter {cIdx + 1}
                    </p>
                    <h3 className="font-display text-lg font-bold text-[#EAFBFF]">
                      {ch.chapterName}
                    </h3>
                  </div>
                  <span className="text-xs text-[#8BA8B8]">{ch.weightNote}</span>
                </div>

                <div className="mt-4 space-y-3">
                  {ch.topics.map((t) => (
                    <div
                      key={t.topicId}
                      className="rounded-xl border border-[#00E5FF]/16 bg-[#0B1B2A]/50 p-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            void handleToggleTopic(activeExam.examId, t.topicId, t.completed)
                          }
                          className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                        >
                          <CheckCircle2
                            className={`mt-0.5 h-4.5 w-4.5 shrink-0 ${
                              t.completed ? 'text-[#00F5B0]' : 'text-[#8BA8B8]/50'
                            }`}
                          />
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`text-sm font-semibold ${
                                  t.completed ? 'text-[#8BA8B8] line-through' : 'text-[#EAFBFF]'
                                }`}
                              >
                                {t.topic}
                              </span>
                              <span
                                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                                  t.priority === 'high'
                                    ? 'border-[#FF5263]/40 bg-[#FF5263]/12 text-[#FF5263]'
                                    : t.priority === 'medium'
                                      ? 'border-[#FFC857]/40 bg-[#FFC857]/12 text-[#FFC857]'
                                      : 'border-[#00E5FF]/25 text-[#9CEFFF]'
                                }`}
                              >
                                {t.priority} priority
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-[#8BA8B8]">{t.priorityReason}</p>
                          </div>
                        </button>
                      </div>

                      {t.practiceQuestions.length > 0 && (
                        <div className="mt-3 space-y-2 border-t border-[#00E5FF]/10 pt-3">
                          {t.practiceQuestions.map((pq, qIdx) => {
                            const key = `${t.topicId}_${qIdx}`;
                            const shown = Boolean(openAnswers[key]);
                            return (
                              <div
                                key={key}
                                className="rounded-lg border border-[#00E5FF]/12 bg-[#02070D]/60 p-3 text-xs"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <p className="font-medium text-[#EAFBFF]">{pq.question}</p>
                                  <span className="shrink-0 font-mono text-[10px] text-[#9CEFFF]">
                                    {pq.marks}m
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenAnswers((prev) => ({ ...prev, [key]: !shown }))
                                  }
                                  className="mt-2 font-mono text-[10px] text-[#00E5FF] hover:underline"
                                >
                                  {shown ? 'Hide Answer Outline' : 'Show Answer Outline'}
                                </button>
                                {shown && (
                                  <p className="mt-1.5 text-[#9CEFFF]/90">{pq.answerOutline}</p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </HudPanel>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
