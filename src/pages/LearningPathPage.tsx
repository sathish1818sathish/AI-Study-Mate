import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { CircularGauge, HudPanel, HudSectionHeader, TypingIndicator } from '../components/HudPrimitives';
import { api } from '../services/api';
import { formatShortDate } from '../utils/format';
import type { Difficulty, LearningPath, PageRoute, StudyDocument, TopicStatus } from '../types';

interface LearningPathPageProps {
  documents: StudyDocument[];
  onNavigate: (page: PageRoute) => void;
}

const PRIORITY_COLORS: Record<string, string> = {
  critical: 'border-[#FF5263]/45 bg-[#FF5263]/12 text-[#FF5263]',
  high: 'border-[#FFC857]/45 bg-[#FFC857]/12 text-[#FFC857]',
  medium: 'border-[#00E5FF]/35 bg-[#00E5FF]/10 text-[#9CEFFF]',
  low: 'border-[#8BA8B8]/30 bg-[#0B1B2A]/60 text-[#8BA8B8]',
};

const STATUS_CYCLE: Record<TopicStatus, TopicStatus> = {
  pending: 'ongoing',
  ongoing: 'completed',
  completed: 'pending',
};

export function LearningPathPage({ documents, onNavigate }: LearningPathPageProps) {
  const readyDocs = documents.filter((d) => d.status === 'ready');
  const [paths, setPaths] = useState<LearningPath[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showBuilder, setShowBuilder] = useState(false);
  const [expandedSubjects, setExpandedSubjects] = useState<Record<string, boolean>>({});

  // Form state
  const [goal, setGoal] = useState('');
  const [subjectsInput, setSubjectsInput] = useState('');
  const [currentLevel, setCurrentLevel] = useState<Difficulty>('intermediate');
  const [targetDate, setTargetDate] = useState(() => {
    const d = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 10);
  });
  const [dailyHours, setDailyHours] = useState(2);
  const [selectedDocs, setSelectedDocs] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getLearningPaths();
      setPaths(data);
      if (data.length > 0 && !activeId) {
        setActiveId(data[0].pathId);
        const exp: Record<string, boolean> = {};
        for (const s of data[0].roadmap) exp[s.subjectId] = true;
        setExpandedSubjects(exp);
      } else if (data.length === 0) {
        setShowBuilder(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load learning paths.');
    } finally {
      setLoading(false);
    }
  }, [activeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const activePath = paths.find((p) => p.pathId === activeId) ?? paths[0] ?? null;

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const subjects = subjectsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!goal.trim() || subjects.length === 0) {
      setError('Enter your learning goal and at least one subject.');
      return;
    }
    setGenerating(true);
    setError(null);
    try {
      const created = await api.generateLearningPath({
        goal: goal.trim(),
        subjects,
        currentLevel,
        targetDate,
        dailyHours,
        documentIds: selectedDocs,
      });
      setPaths((prev) => [created, ...prev]);
      setActiveId(created.pathId);
      const exp: Record<string, boolean> = {};
      for (const s of created.roadmap) exp[s.subjectId] = true;
      setExpandedSubjects(exp);
      setShowBuilder(false);
      setGoal('');
      setSubjectsInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate learning path.');
    } finally {
      setGenerating(false);
    }
  };

  const handleTopicStatus = async (pathId: string, topicId: string, nextStatus: TopicStatus) => {
    try {
      const updated = await api.updateLearningPath(pathId, { topicId, status: nextStatus });
      setPaths((prev) => prev.map((p) => (p.pathId === updated.pathId ? updated : p)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update topic status.');
    }
  };

  const handleTaskToggle = async (pathId: string, taskId: string, current: TopicStatus) => {
    try {
      const updated = await api.updateLearningPath(pathId, {
        taskId,
        status: current === 'completed' ? 'pending' : 'completed',
      });
      setPaths((prev) => prev.map((p) => (p.pathId === updated.pathId ? updated : p)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update daily task.');
    }
  };

  const handleAutoSync = async (pathId: string) => {
    setSyncing(true);
    setError(null);
    try {
      const updated = await api.updateLearningPath(pathId, { autoSyncPerformance: true });
      setPaths((prev) => prev.map((p) => (p.pathId === updated.pathId ? updated : p)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sync roadmap with performance.');
    } finally {
      setSyncing(false);
    }
  };

  const handleDelete = async (pathId: string) => {
    try {
      await api.deleteLearningPath(pathId);
      setPaths((prev) => {
        const next = prev.filter((p) => p.pathId !== pathId);
        if (activeId === pathId) setActiveId(next[0]?.pathId ?? null);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete learning path.');
    }
  };

  const toggleDoc = (id: string) => {
    setSelectedDocs((prev) =>
      prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id],
    );
  };

  const counts = activePath
    ? activePath.roadmap.flatMap((s) => s.chapters.flatMap((c) => c.topics)).reduce(
        (acc, t) => {
          acc[t.status] += 1;
          return acc;
        },
        { pending: 0, ongoing: 0, completed: 0 },
      )
    : { pending: 0, ongoing: 0, completed: 0 };

  return (
    <div className="space-y-6">
      <HudSectionHeader
        eyebrow="JARVIS Learning Intelligence · LP-13"
        title="Personalized Learning Path"
        subtitle="Build adaptive roadmaps from your goals, uploaded documents, weak topics, and daily study budget."
        action={
          <div className="flex flex-wrap gap-2">
            {activePath && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleAutoSync(activePath.pathId)}
                className="hud-btn-secondary inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                Sync Performance
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowBuilder((b) => !b)}
              className="hud-btn-primary inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {showBuilder ? 'Close Builder' : 'New Roadmap'}
            </button>
          </div>
        }
      />

      {error && (
        <div className="rounded-xl border border-[#FF5263]/40 bg-[#FF5263]/10 px-4 py-3 text-sm text-[#FF99A3]">
          {error}
        </div>
      )}

      {/* Roadmap Builder */}
      {showBuilder && (
        <HudPanel corners glow className="p-5 sm:p-6">
          <h3 className="font-display text-lg font-bold text-[#EAFBFF]">
            Configure Personalized Roadmap
          </h3>
          <p className="mt-1 text-xs text-[#8BA8B8]">
            JARVIS analyzes your selected documents, quiz weak topics, and daily study hours to generate subjects, chapters, topics, and daily tasks.
          </p>

          <form onSubmit={(e) => void handleGenerate(e)} className="mt-5 grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <label className="mb-1.5 block font-mono text-[11px] tracking-wider text-[#9CEFFF] uppercase">
                Learning Goal
              </label>
              <input
                type="text"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder="e.g., Master Operating Systems & DBMS for semester finals"
                className="hud-input w-full rounded-lg px-3.5 py-2.5 text-sm"
                required
              />
            </div>

            <div>
              <label className="mb-1.5 block font-mono text-[11px] tracking-wider text-[#9CEFFF] uppercase">
                Subjects (comma separated)
              </label>
              <input
                type="text"
                value={subjectsInput}
                onChange={(e) => setSubjectsInput(e.target.value)}
                placeholder="Operating Systems, DBMS, Computer Networks"
                className="hud-input w-full rounded-lg px-3.5 py-2.5 text-sm"
                required
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1.5 block font-mono text-[11px] tracking-wider text-[#9CEFFF] uppercase">
                  Level
                </label>
                <select
                  value={currentLevel}
                  onChange={(e) => setCurrentLevel(e.target.value as Difficulty)}
                  className="hud-input w-full rounded-lg px-2.5 py-2.5 text-sm"
                >
                  <option value="beginner">Beginner</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="advanced">Advanced</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block font-mono text-[11px] tracking-wider text-[#9CEFFF] uppercase">
                  Hours/Day
                </label>
                <input
                  type="number"
                  min={0.5}
                  max={14}
                  step={0.5}
                  value={dailyHours}
                  onChange={(e) => setDailyHours(Number(e.target.value) || 2)}
                  className="hud-input w-full rounded-lg px-2.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-mono text-[11px] tracking-wider text-[#9CEFFF] uppercase">
                  Target Date
                </label>
                <input
                  type="date"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className="hud-input w-full rounded-lg px-2 py-2.5 text-sm"
                  required
                />
              </div>
            </div>

            {readyDocs.length > 0 && (
              <div className="md:col-span-2">
                <label className="mb-1.5 block font-mono text-[11px] tracking-wider text-[#9CEFFF] uppercase">
                  Attach Uploaded Documents / Syllabuses (optional)
                </label>
                <div className="flex flex-wrap gap-2">
                  {readyDocs.map((d) => {
                    const selected = selectedDocs.includes(d.documentId);
                    return (
                      <button
                        key={d.documentId}
                        type="button"
                        onClick={() => toggleDoc(d.documentId)}
                        className={`rounded-lg border px-3 py-1.5 text-xs transition-colors ${
                          selected
                            ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#EAFBFF]'
                            : 'border-[#00E5FF]/20 bg-[#0B1B2A]/60 text-[#8BA8B8] hover:text-[#9CEFFF]'
                        }`}
                      >
                        {d.fileName}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 md:col-span-2">
              {generating ? (
                <TypingIndicator label="Generating personalized roadmap" />
              ) : (
                <button
                  type="submit"
                  className="hud-btn-primary inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold"
                >
                  <Compass className="h-4 w-4" />
                  Generate Learning Path
                </button>
              )}
            </div>
          </form>
        </HudPanel>
      )}

      {loading ? (
        <HudPanel className="flex items-center justify-center p-12">
          <Loader2 className="h-6 w-6 animate-spin text-[#00E5FF]" />
        </HudPanel>
      ) : !activePath ? (
        <HudPanel className="p-10 text-center">
          <Compass className="mx-auto h-10 w-10 text-[#00E5FF]/70" />
          <p className="mt-3 font-display text-lg font-bold text-[#EAFBFF]">No Roadmaps Yet</p>
          <p className="mt-1 text-sm text-[#8BA8B8]">
            Fill in your learning goal, subjects, and target date above to generate your first personalized roadmap.
          </p>
        </HudPanel>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Sidebar list of roadmaps */}
          <div className="space-y-4 lg:col-span-4">
            <HudPanel corners className="p-5">
              <div className="flex items-center justify-between gap-4">
                <CircularGauge
                  value={activePath.progressPercent}
                  color={activePath.progressPercent >= 75 ? '#00F5B0' : '#00E5FF'}
                  size={104}
                  sublabel="Progress"
                />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="font-mono text-[10px] tracking-[0.16em] text-[#00E5FF] uppercase">
                    Estimated Finish
                  </p>
                  <p className="font-display text-base font-bold text-[#EAFBFF]">
                    {formatShortDate(activePath.estimatedCompletionDate)}
                  </p>
                  <p className="text-xs text-[#8BA8B8]">
                    Target: {formatShortDate(activePath.targetDate)} · {activePath.dailyHours}h/day
                  </p>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border border-[#00F5B0]/25 bg-[#00F5B0]/8 p-2.5">
                  <p className="font-mono text-lg font-bold text-[#00F5B0]">{counts.completed}</p>
                  <p className="font-mono text-[10px] text-[#8BA8B8] uppercase">Done</p>
                </div>
                <div className="rounded-lg border border-[#FFC857]/25 bg-[#FFC857]/8 p-2.5">
                  <p className="font-mono text-lg font-bold text-[#FFC857]">{counts.ongoing}</p>
                  <p className="font-mono text-[10px] text-[#8BA8B8] uppercase">Ongoing</p>
                </div>
                <div className="rounded-lg border border-[#00E5FF]/20 bg-[#0B1B2A]/60 p-2.5">
                  <p className="font-mono text-lg font-bold text-[#9CEFFF]">{counts.pending}</p>
                  <p className="font-mono text-[10px] text-[#8BA8B8] uppercase">Pending</p>
                </div>
              </div>
            </HudPanel>

            {paths.length > 0 && (
              <HudPanel className="p-4">
                <p className="mb-2 font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
                  Saved Roadmaps ({paths.length})
                </p>
                <div className="space-y-2">
                  {paths.map((p) => {
                    const isActive = p.pathId === activePath.pathId;
                    return (
                      <div
                        key={p.pathId}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 ${
                          isActive
                            ? 'border-[#00E5FF]/50 bg-[#00E5FF]/12'
                            : 'border-[#00E5FF]/15 bg-[#0B1B2A]/40 hover:border-[#00E5FF]/35'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setActiveId(p.pathId)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate text-xs font-semibold text-[#EAFBFF]">{p.title}</p>
                          <p className="font-mono text-[10px] text-[#8BA8B8]">
                            {p.progressPercent}% · {p.currentLevel}
                          </p>
                        </button>
                        <button
                          type="button"
                          aria-label="Delete roadmap"
                          onClick={() => void handleDelete(p.pathId)}
                          className="rounded p-1 text-[#8BA8B8] hover:text-[#FF5263]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </HudPanel>
            )}
          </div>

          {/* Active Roadmap Tree */}
          <div className="space-y-4 lg:col-span-8">
            <HudPanel corners className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-xl font-bold text-[#EAFBFF]">
                    {activePath.title}
                  </h3>
                  <p className="mt-1 text-sm text-[#8BA8B8]">{activePath.goal}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('planner')}
                  className="hud-btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium"
                >
                  Open Study Planner
                </button>
              </div>
            </HudPanel>

            {activePath.roadmap.map((subj) => {
              const isOpen = expandedSubjects[subj.subjectId] ?? true;
              return (
                <HudPanel key={subj.subjectId} className="overflow-hidden">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedSubjects((prev) => ({ ...prev, [subj.subjectId]: !isOpen }))
                    }
                    className="flex w-full items-center justify-between gap-3 border-b border-[#00E5FF]/15 px-5 py-4 text-left hover:bg-[#00E5FF]/6"
                  >
                    <div>
                      <p className="font-mono text-[10px] tracking-[0.16em] text-[#00E5FF] uppercase">
                        Subject
                      </p>
                      <h4 className="font-display text-lg font-bold text-[#EAFBFF]">{subj.name}</h4>
                    </div>
                    {isOpen ? (
                      <ChevronDown className="h-4.5 w-4.5 text-[#9CEFFF]" />
                    ) : (
                      <ChevronRight className="h-4.5 w-4.5 text-[#8BA8B8]" />
                    )}
                  </button>

                  {isOpen && (
                    <div className="space-y-4 p-5">
                      {subj.chapters.map((ch) => (
                        <div key={ch.chapterId} className="space-y-3">
                          <p className="font-mono text-xs font-semibold tracking-wider text-[#9CEFFF] uppercase">
                            Chapter: {ch.title}
                          </p>
                          <div className="space-y-3">
                            {ch.topics.map((topic) => (
                              <div
                                key={topic.topicId}
                                className="rounded-xl border border-[#00E5FF]/18 bg-[#0B1B2A]/55 p-4"
                              >
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <h5 className="text-sm font-semibold text-[#EAFBFF]">
                                        {topic.title}
                                      </h5>
                                      <span
                                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                                          PRIORITY_COLORS[topic.priority] ?? PRIORITY_COLORS.medium
                                        }`}
                                      >
                                        {topic.priority}
                                      </span>
                                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#8BA8B8]">
                                        <Clock className="h-3 w-3" />
                                        {topic.estimatedHours}h
                                      </span>
                                    </div>
                                    <p className="mt-1 text-xs text-[#8BA8B8]">{topic.description}</p>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleTopicStatus(
                                        activePath.pathId,
                                        topic.topicId,
                                        STATUS_CYCLE[topic.status],
                                      )
                                    }
                                    className={`shrink-0 rounded-lg border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase transition-colors ${
                                      topic.status === 'completed'
                                        ? 'border-[#00F5B0]/50 bg-[#00F5B0]/15 text-[#00F5B0]'
                                        : topic.status === 'ongoing'
                                          ? 'border-[#FFC857]/50 bg-[#FFC857]/15 text-[#FFC857]'
                                          : 'border-[#00E5FF]/25 bg-[#02070D]/60 text-[#8BA8B8] hover:text-[#EAFBFF]'
                                    }`}
                                  >
                                    {topic.status}
                                  </button>
                                </div>

                                {topic.dailyTasks.length > 0 && (
                                  <div className="mt-3 space-y-1.5 border-t border-[#00E5FF]/12 pt-3">
                                    {topic.dailyTasks.map((task) => (
                                      <button
                                        key={task.taskId}
                                        type="button"
                                        onClick={() =>
                                          void handleTaskToggle(
                                            activePath.pathId,
                                            task.taskId,
                                            task.status,
                                          )
                                        }
                                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-[#00E5FF]/8"
                                      >
                                        <span className="flex min-w-0 items-center gap-2">
                                          <CheckCircle2
                                            className={`h-4 w-4 shrink-0 ${
                                              task.status === 'completed'
                                                ? 'text-[#00F5B0]'
                                                : 'text-[#8BA8B8]/50'
                                            }`}
                                          />
                                          <span
                                            className={
                                              task.status === 'completed'
                                                ? 'truncate text-[#8BA8B8] line-through'
                                                : 'truncate text-[#EAFBFF]'
                                            }
                                          >
                                            Day {task.dayNumber}: {task.title}
                                          </span>
                                        </span>
                                        <span className="shrink-0 font-mono text-[10px] text-[#8BA8B8]">
                                          {task.durationMinutes}m · {task.kind.replace('_', ' ')}
                                        </span>
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </HudPanel>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
