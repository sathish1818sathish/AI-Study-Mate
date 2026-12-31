import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { AnimatedCounter, HudPanel, HudSectionHeader, TypingIndicator } from '../components/HudPrimitives';
import { api } from '../services/api';
import { formatShortDate } from '../utils/format';
import type {
  PlannerPriority,
  PlannerResponse,
  PlannerTaskKind,
  StudyPlanTask,
} from '../types';

const KIND_STYLES: Record<PlannerTaskKind, string> = {
  study: 'border-[#00E5FF]/35 bg-[#00E5FF]/10 text-[#9CEFFF]',
  revision: 'border-[#00F5B0]/35 bg-[#00F5B0]/10 text-[#00F5B0]',
  practice_test: 'border-[#FFC857]/35 bg-[#FFC857]/10 text-[#FFC857]',
};

const PRIORITY_DOT: Record<PlannerPriority, string> = {
  critical: 'bg-[#FF5263]',
  high: 'bg-[#FFC857]',
  medium: 'bg-[#00E5FF]',
  low: 'bg-[#8BA8B8]',
};

export function StudyPlannerPage() {
  const [data, setData] = useState<PlannerResponse | null>(null);
  const [view, setView] = useState<'today' | 'week' | 'all'>('week');
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [rescheduling, setRescheduling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [showAiGen, setShowAiGen] = useState(false);

  const todayYmd = useMemo(() => new Date().toISOString().slice(0, 10), []);

  // Manual task form
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [kind, setKind] = useState<PlannerTaskKind>('study');
  const [priority, setPriority] = useState<PlannerPriority>('medium');
  const [scheduledDate, setScheduledDate] = useState(todayYmd);
  const [startTime, setStartTime] = useState('18:00');
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [notes, setNotes] = useState('');

  // AI schedule generator form
  const [genSubjects, setGenSubjects] = useState('');
  const [genHours, setGenHours] = useState(2);
  const [genDays, setGenDays] = useState(7);
  const [genExamDate, setGenExamDate] = useState('');
  const [genGoals, setGenGoals] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getPlanner();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load study planner.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !subject.trim()) return;
    setError(null);
    try {
      await api.createPlannerTask({
        title: title.trim(),
        subject: subject.trim(),
        kind,
        priority,
        scheduledDate,
        startTime,
        durationMinutes,
        notes: notes.trim() || undefined,
      });
      setTitle('');
      setNotes('');
      setShowAdd(false);
      setNotice('Task added to your study schedule.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add task.');
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const subjects = genSubjects
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (subjects.length === 0) {
      setError('Enter at least one subject to generate a study plan.');
      return;
    }
    setGenerating(true);
    setError(null);
    try {
      const res = await api.generateStudyPlan({
        subjects,
        dailyHours: genHours,
        days: genDays,
        examDate: genExamDate || undefined,
        goals: genGoals.trim() || undefined,
      });
      setShowAiGen(false);
      setNotice(`Generated ${res.createdCount} balanced study sessions.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate study schedule.');
    } finally {
      setGenerating(false);
    }
  };

  const handleToggle = async (task: StudyPlanTask) => {
    try {
      await api.updatePlannerTask(task.taskId, { completed: !task.completed });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update task.');
    }
  };

  const handleDelete = async (taskId: string) => {
    try {
      await api.deletePlannerTask(taskId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete task.');
    }
  };

  const handleReschedule = async () => {
    setRescheduling(true);
    setError(null);
    try {
      const res = await api.rescheduleOverdueTasks(genHours);
      setNotice(
        res.rescheduledCount > 0
          ? `Auto-rescheduled ${res.rescheduledCount} overdue task(s) into upcoming slots.`
          : 'No overdue unfinished tasks to reschedule.',
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reschedule overdue tasks.');
    } finally {
      setRescheduling(false);
    }
  };

  const visibleTasks = useMemo(() => {
    const all = data?.tasks ?? [];
    if (view === 'today') return all.filter((t) => t.scheduledDate === todayYmd);
    if (view === 'week') {
      const end = new Date(`${todayYmd}T00:00:00.000Z`);
      end.setUTCDate(end.getUTCDate() + 6);
      const endYmd = end.toISOString().slice(0, 10);
      return all.filter((t) => t.scheduledDate <= endYmd);
    }
    return all;
  }, [data, view, todayYmd]);

  const groupedByDate = useMemo(() => {
    const map = new Map<string, StudyPlanTask[]>();
    for (const t of visibleTasks) {
      const arr = map.get(t.scheduledDate) ?? [];
      arr.push(t);
      map.set(t.scheduledDate, arr);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [visibleTasks]);

  return (
    <div className="space-y-6">
      <HudSectionHeader
        eyebrow="JARVIS Learning Intelligence · PLN-17"
        title="AI Study Planner"
        subtitle="Manage daily and weekly study, revision, and practice test sessions with automatic rescheduling."
        action={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={rescheduling}
              onClick={() => void handleReschedule()}
              className="hud-btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${rescheduling ? 'animate-spin' : ''}`} />
              Auto-Reschedule
            </button>
            <button
              type="button"
              onClick={() => {
                setShowAdd((s) => !s);
                setShowAiGen(false);
              }}
              className="hud-btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Task
            </button>
            <button
              type="button"
              onClick={() => {
                setShowAiGen((s) => !s);
                setShowAdd(false);
              }}
              className="hud-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold"
            >
              <Sparkles className="h-3.5 w-3.5" />
              AI Schedule
            </button>
          </div>
        }
      />

      {error && (
        <div className="rounded-xl border border-[#FF5263]/40 bg-[#FF5263]/10 px-4 py-3 text-sm text-[#FF99A3]">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-[#00F5B0]/35 bg-[#00F5B0]/10 px-4 py-2.5 text-xs text-[#00F5B0]">
          {notice}
        </div>
      )}

      {/* KPI Cards */}
      {data && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <HudPanel corners className="p-4">
            <p className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
              Today’s Progress
            </p>
            <p className="mt-2 font-mono text-2xl font-bold text-[#00E5FF]">
              {data.stats.todayCompleted}/{data.stats.todayTotal}
            </p>
            <p className="mt-1 text-xs text-[#8BA8B8]">
              {data.stats.totalMinutesScheduledToday} min scheduled
            </p>
          </HudPanel>
          <HudPanel corners className="p-4">
            <p className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
              Weekly Progress
            </p>
            <p className="mt-2 font-mono text-2xl font-bold text-[#00F5B0]">
              {data.stats.weekCompleted}/{data.stats.weekTotal}
            </p>
            <p className="mt-1 text-xs text-[#8BA8B8]">sessions completed</p>
          </HudPanel>
          <HudPanel corners className="p-4">
            <p className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
              Overdue Tasks
            </p>
            <p
              className={`mt-2 font-mono text-2xl font-bold ${
                data.stats.overdueCount > 0 ? 'text-[#FFC857]' : 'text-[#00F5B0]'
              }`}
            >
              <AnimatedCounter value={data.stats.overdueCount} />
            </p>
            <p className="mt-1 text-xs text-[#8BA8B8]">click Auto-Reschedule to shift</p>
          </HudPanel>
          <HudPanel corners className="p-4">
            <p className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
              Total Planned
            </p>
            <p className="mt-2 font-mono text-2xl font-bold text-[#EAFBFF]">
              <AnimatedCounter value={data.tasks.length} />
            </p>
            <p className="mt-1 text-xs text-[#8BA8B8]">active study sessions</p>
          </HudPanel>
        </div>
      )}

      {/* Manual Add Form */}
      {showAdd && (
        <HudPanel corners glow className="p-5">
          <h3 className="font-display text-base font-bold text-[#EAFBFF]">Add Study Session</h3>
          <form onSubmit={(e) => void handleAddTask(e)} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Session title"
              className="hud-input rounded-lg px-3 py-2 text-sm sm:col-span-2"
              required
            />
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Subject"
              className="hud-input rounded-lg px-3 py-2 text-sm"
              required
            />
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as PlannerTaskKind)}
              className="hud-input rounded-lg px-3 py-2 text-sm"
            >
              <option value="study">Study</option>
              <option value="revision">Revision</option>
              <option value="practice_test">Practice Test</option>
            </select>
            <input
              type="date"
              value={scheduledDate}
              onChange={(e) => setScheduledDate(e.target.value)}
              className="hud-input rounded-lg px-3 py-2 text-sm"
              required
            />
            <input
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="hud-input rounded-lg px-3 py-2 text-sm"
            />
            <input
              type="number"
              min={10}
              max={360}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value) || 45)}
              className="hud-input rounded-lg px-3 py-2 text-sm"
              placeholder="Minutes"
            />
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as PlannerPriority)}
              className="hud-input rounded-lg px-3 py-2 text-sm"
            >
              <option value="low">Low Priority</option>
              <option value="medium">Medium Priority</option>
              <option value="high">High Priority</option>
              <option value="critical">Critical Priority</option>
            </select>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notes (optional)"
              className="hud-input rounded-lg px-3 py-2 text-sm sm:col-span-2 lg:col-span-3"
            />
            <button type="submit" className="hud-btn-primary rounded-lg px-4 py-2 text-xs font-semibold">
              Save Session
            </button>
          </form>
        </HudPanel>
      )}

      {/* AI Generator Form */}
      {showAiGen && (
        <HudPanel corners glow className="p-5">
          <h3 className="font-display text-base font-bold text-[#EAFBFF]">
            Generate AI Study Schedule
          </h3>
          <p className="mt-1 text-xs text-[#8BA8B8]">
            Automatically prioritizes your weakest topics and balances study, revision, and practice tests.
          </p>
          <form onSubmit={(e) => void handleGenerate(e)} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <input
              type="text"
              value={genSubjects}
              onChange={(e) => setGenSubjects(e.target.value)}
              placeholder="Subjects (comma separated)"
              className="hud-input rounded-lg px-3 py-2 text-sm sm:col-span-2"
              required
            />
            <input
              type="number"
              min={0.5}
              max={14}
              step={0.5}
              value={genHours}
              onChange={(e) => setGenHours(Number(e.target.value) || 2)}
              className="hud-input rounded-lg px-3 py-2 text-sm"
              placeholder="Hours/day"
            />
            <select
              value={genDays}
              onChange={(e) => setGenDays(Number(e.target.value))}
              className="hud-input rounded-lg px-3 py-2 text-sm"
            >
              <option value={3}>3 Days</option>
              <option value={7}>7 Days (Weekly)</option>
              <option value={14}>14 Days</option>
            </select>
            <input
              type="date"
              value={genExamDate}
              onChange={(e) => setGenExamDate(e.target.value)}
              className="hud-input rounded-lg px-3 py-2 text-sm"
            />
            <input
              type="text"
              value={genGoals}
              onChange={(e) => setGenGoals(e.target.value)}
              placeholder="Goal focus (optional)"
              className="hud-input rounded-lg px-3 py-2 text-sm sm:col-span-2"
            />
            <div className="flex items-center justify-end">
              {generating ? (
                <TypingIndicator label="Planning" />
              ) : (
                <button type="submit" className="hud-btn-primary w-full rounded-lg px-4 py-2 text-xs font-semibold">
                  Generate Plan
                </button>
              )}
            </div>
          </form>
        </HudPanel>
      )}

      {/* View Switch */}
      <div className="flex items-center gap-2">
        {(['today', 'week', 'all'] as const).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setView(v)}
            className={`rounded-lg border px-3.5 py-1.5 font-mono text-[11px] uppercase transition-colors ${
              view === v
                ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#EAFBFF]'
                : 'border-[#00E5FF]/18 bg-[#0B1B2A]/40 text-[#8BA8B8] hover:text-[#9CEFFF]'
            }`}
          >
            {v === 'today' ? 'Today' : v === 'week' ? 'Next 7 Days' : 'All Sessions'}
          </button>
        ))}
      </div>

      {loading ? (
        <HudPanel className="flex justify-center p-12">
          <Loader2 className="h-6 w-6 animate-spin text-[#00E5FF]" />
        </HudPanel>
      ) : groupedByDate.length === 0 ? (
        <HudPanel className="p-10 text-center">
          <CalendarClock className="mx-auto h-10 w-10 text-[#00E5FF]/70" />
          <p className="mt-3 font-display text-lg font-bold text-[#EAFBFF]">
            No Study Sessions Scheduled
          </p>
          <p className="mt-1 text-sm text-[#8BA8B8]">
            Add a session manually or let JARVIS generate a balanced weekly schedule.
          </p>
        </HudPanel>
      ) : (
        <div className="space-y-4">
          {groupedByDate.map(([dateStr, items]) => {
            const isOverdue = dateStr < todayYmd;
            const isToday = dateStr === todayYmd;
            return (
              <HudPanel key={dateStr} corners className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-[#00E5FF]/15 px-5 py-3">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#EAFBFF]">
                      {isToday ? 'TODAY · ' : ''}
                      {formatShortDate(dateStr)}
                    </span>
                    {isOverdue && (
                      <span className="rounded border border-[#FFC857]/40 bg-[#FFC857]/12 px-1.5 py-0.5 font-mono text-[10px] text-[#FFC857] uppercase">
                        Overdue
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[10px] text-[#8BA8B8]">
                    {items.filter((i) => i.completed).length}/{items.length} done
                  </span>
                </div>
                <div className="divide-y divide-[#00E5FF]/10">
                  {items.map((task) => (
                    <div
                      key={task.taskId}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                    >
                      <button
                        type="button"
                        onClick={() => void handleToggle(task)}
                        className="flex min-w-0 flex-1 items-start gap-3 text-left"
                      >
                        <CheckCircle2
                          className={`mt-0.5 h-5 w-5 shrink-0 ${
                            task.completed ? 'text-[#00F5B0]' : 'text-[#8BA8B8]/50'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`h-2 w-2 rounded-full ${PRIORITY_DOT[task.priority]}`}
                            />
                            <p
                              className={`text-sm font-medium ${
                                task.completed ? 'text-[#8BA8B8] line-through' : 'text-[#EAFBFF]'
                              }`}
                            >
                              {task.title}
                            </p>
                            <span
                              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${KIND_STYLES[task.kind]}`}
                            >
                              {task.kind.replace('_', ' ')}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-[#8BA8B8]">
                            {task.subject}
                            {task.notes ? ` · ${task.notes}` : ''}
                            {task.rescheduledCount > 0 ? ` · rescheduled ${task.rescheduledCount}×` : ''}
                          </p>
                        </div>
                      </button>
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#9CEFFF]">
                          <Clock className="h-3.5 w-3.5" />
                          {task.startTime} · {task.durationMinutes}m
                        </span>
                        <button
                          type="button"
                          aria-label="Delete session"
                          onClick={() => void handleDelete(task.taskId)}
                          className="rounded p-1.5 text-[#8BA8B8] hover:text-[#FF5263]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </HudPanel>
            );
          })}
        </div>
      )}
    </div>
  );
}
