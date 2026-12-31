import { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Calendar, CheckCircle2, Layers, Loader2, Repeat, RotateCcw } from 'lucide-react';
import { AnimatedCounter, CircularGauge, HudPanel, HudSectionHeader } from '../components/HudPrimitives';
import { api } from '../services/api';
import { formatShortDate } from '../utils/format';
import type { PageRoute, ReviewRating, RevisionOverviewResponse } from '../types';

interface RevisionCentrePageProps {
  onNavigate: (page: PageRoute) => void;
  onCardsChanged?: () => void;
}

const RATINGS: Array<{ id: ReviewRating; label: string; hint: string; cls: string }> = [
  {
    id: 'again',
    label: 'Again',
    hint: 'Reset · 1d',
    cls: 'border-[#FF5263]/50 bg-[#FF5263]/14 text-[#FF5263] hover:bg-[#FF5263]/24',
  },
  {
    id: 'hard',
    label: 'Hard',
    hint: 'Shorter gap',
    cls: 'border-[#FFC857]/50 bg-[#FFC857]/14 text-[#FFC857] hover:bg-[#FFC857]/24',
  },
  {
    id: 'good',
    label: 'Good',
    hint: 'Standard SM-2',
    cls: 'border-[#00E5FF]/50 bg-[#00E5FF]/14 text-[#00E5FF] hover:bg-[#00E5FF]/24',
  },
  {
    id: 'easy',
    label: 'Easy',
    hint: 'Longer gap',
    cls: 'border-[#00F5B0]/50 bg-[#00F5B0]/14 text-[#00F5B0] hover:bg-[#00F5B0]/24',
  },
];

export function RevisionCentrePage({ onNavigate, onCardsChanged }: RevisionCentrePageProps) {
  const [data, setData] = useState<RevisionOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFeedback, setLastFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getRevisionOverview();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Revision Centre.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const dueQueue = data?.queue.filter((c) => c.isDue) ?? [];
  const activeCard = dueQueue[0] ?? null;

  const handleRate = async (rating: ReviewRating) => {
    if (!activeCard || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await api.reviewFlashcardCard({
        cardId: activeCard.cardId,
        topic: activeCard.topic,
        setId: activeCard.setId,
        rating,
      });
      setLastFeedback(
        `Scheduled "${activeCard.topic}" in ${result.schedule.intervalDays} day(s) (EF ${result.schedule.easeFactor.toFixed(2)}).`,
      );
      setFlipped(false);
      await load();
      onCardsChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save SM-2 review.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <HudSectionHeader
        eyebrow="JARVIS Learning Intelligence · REV-16"
        title="Revision Centre (SM-2)"
        subtitle="Spaced repetition review queue powered by the SM-2 algorithm for durable long-term memory retention."
        action={
          <button
            type="button"
            onClick={() => onNavigate('flashcards')}
            className="hud-btn-secondary inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold"
          >
            <Layers className="h-3.5 w-3.5" />
            Flashcard Studio
          </button>
        }
      />

      {error && (
        <div className="rounded-xl border border-[#FF5263]/40 bg-[#FF5263]/10 px-4 py-3 text-sm text-[#FF99A3]">
          {error}
        </div>
      )}

      {lastFeedback && (
        <div className="rounded-xl border border-[#00F5B0]/35 bg-[#00F5B0]/10 px-4 py-2.5 text-xs text-[#00F5B0]">
          {lastFeedback}
        </div>
      )}

      {loading ? (
        <HudPanel className="flex justify-center p-12">
          <Loader2 className="h-6 w-6 animate-spin text-[#00E5FF]" />
        </HudPanel>
      ) : !data ? null : (
        <>
          {/* Summary KPI Strip */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <HudPanel corners className="p-4">
              <p className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
                Due Today
              </p>
              <p className="mt-2 font-mono text-3xl font-bold text-[#FFC857]">
                <AnimatedCounter value={data.summary.dueToday} />
              </p>
              <p className="mt-1 text-xs text-[#8BA8B8]">cards ready for review</p>
            </HudPanel>

            <HudPanel corners className="p-4">
              <p className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
                Reviewed Today
              </p>
              <p className="mt-2 font-mono text-3xl font-bold text-[#00E5FF]">
                <AnimatedCounter value={data.summary.reviewedToday} />
              </p>
              <p className="mt-1 text-xs text-[#8BA8B8]">
                {data.summary.totalReviewsLogged} total logged
              </p>
            </HudPanel>

            <HudPanel corners className="p-4">
              <p className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
                Mastered Cards
              </p>
              <p className="mt-2 font-mono text-3xl font-bold text-[#00F5B0]">
                <AnimatedCounter value={data.summary.masteredCards} />
              </p>
              <p className="mt-1 text-xs text-[#8BA8B8]">
                {data.summary.learningCards} learning · {data.summary.newCards} new
              </p>
            </HudPanel>

            <HudPanel corners className="flex items-center justify-between p-4">
              <div>
                <p className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
                  Retention Rate
                </p>
                <p className="mt-1 text-xs text-[#8BA8B8]">last 50 SM-2 reviews</p>
              </div>
              <CircularGauge
                value={data.summary.retentionRate}
                size={76}
                strokeWidth={6}
                color={data.summary.retentionRate >= 75 ? '#00F5B0' : '#00E5FF'}
              />
            </HudPanel>
          </div>

          {/* Active SM-2 Review Card */}
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7">
              {data.summary.totalCards === 0 ? (
                <HudPanel className="p-10 text-center">
                  <Repeat className="mx-auto h-10 w-10 text-[#00E5FF]/70" />
                  <p className="mt-3 font-display text-lg font-bold text-[#EAFBFF]">
                    No Flashcards in Queue
                  </p>
                  <p className="mt-1 text-sm text-[#8BA8B8]">
                    Generate flashcards from any uploaded document to start SM-2 spaced repetition.
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('flashcards')}
                    className="hud-btn-primary mt-5 rounded-lg px-4 py-2 text-xs font-semibold"
                  >
                    Create Flashcards
                  </button>
                </HudPanel>
              ) : !activeCard ? (
                <HudPanel glow corners className="p-10 text-center">
                  <CheckCircle2 className="mx-auto h-12 w-12 text-[#00F5B0]" />
                  <p className="mt-3 font-display text-xl font-bold text-[#EAFBFF]">
                    All Due Reviews Complete!
                  </p>
                  <p className="mt-1 text-sm text-[#8BA8B8]">
                    You have cleared today’s SM-2 queue. Check your upcoming schedule to stay ahead.
                  </p>
                </HudPanel>
              ) : (
                <HudPanel corners glow className="p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[10px] tracking-[0.16em] text-[#00E5FF] uppercase">
                      {activeCard.topic} · {dueQueue.length} due
                    </span>
                    <span className="font-mono text-[10px] text-[#8BA8B8]">
                      EF {activeCard.schedule.easeFactor.toFixed(2)} · Rep {activeCard.schedule.repetitions} · Interval {activeCard.schedule.intervalDays}d
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setFlipped((f) => !f)}
                    className="mt-4 flex min-h-[210px] w-full flex-col items-center justify-center rounded-xl border border-[#00E5FF]/28 bg-[#02070D]/70 p-6 text-center transition-colors hover:border-[#00E5FF]/55"
                  >
                    <p className="font-mono text-[10px] tracking-[0.18em] text-[#8BA8B8] uppercase">
                      {flipped ? 'Answer' : 'Question · Tap to Reveal'}
                    </p>
                    <p className="mt-3 text-lg font-semibold text-[#EAFBFF]">
                      {flipped ? activeCard.back : activeCard.front}
                    </p>
                    {flipped && activeCard.explanation && (
                      <p className="mt-3 max-w-lg text-xs text-[#9CEFFF]/85">
                        {activeCard.explanation}
                      </p>
                    )}
                    <p className="mt-4 inline-flex items-center gap-1 font-mono text-[10px] text-[#00E5FF]/80">
                      <RotateCcw className="h-3 w-3" />
                      {activeCard.documentName} · p.{activeCard.pageRef}
                    </p>
                  </button>

                  {flipped ? (
                    <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      {RATINGS.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleRate(r.id)}
                          className={`rounded-lg border px-3 py-2.5 text-center transition-colors ${r.cls}`}
                        >
                          <p className="font-display text-sm font-bold">{r.label}</p>
                          <p className="font-mono text-[10px] opacity-80">{r.hint}</p>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setFlipped(true)}
                      className="hud-btn-primary mt-5 w-full rounded-lg py-2.5 text-sm font-semibold"
                    >
                      Show Answer & Rate Recall
                    </button>
                  )}
                </HudPanel>
              )}
            </div>

            {/* Upcoming 14-Day Schedule */}
            <div className="space-y-4 lg:col-span-5">
              <HudPanel corners className="p-5">
                <h3 className="flex items-center gap-2 font-mono text-xs font-semibold tracking-[0.16em] text-[#9CEFFF] uppercase">
                  <Calendar className="h-3.5 w-3.5 text-[#00E5FF]" />
                  Upcoming 14-Day Schedule
                </h3>
                <div className="mt-4 h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.upcomingSchedule}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,229,255,0.1)" />
                      <XAxis
                        dataKey="date"
                        stroke="#8BA8B8"
                        fontSize={10}
                        tickFormatter={(d: string) => d.slice(5)}
                      />
                      <YAxis allowDecimals={false} stroke="#8BA8B8" fontSize={10} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#061321',
                          border: '1px solid rgba(0,229,255,0.35)',
                          borderRadius: '8px',
                          color: '#EAFBFF',
                        }}
                      />
                      <Bar dataKey="count" name="Cards Due" fill="#00E5FF" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </HudPanel>

              <HudPanel className="p-5">
                <h3 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#9CEFFF] uppercase">
                  Recent Revision History
                </h3>
                {data.recentHistory.length === 0 ? (
                  <p className="mt-3 text-xs text-[#8BA8B8]">No reviews logged yet.</p>
                ) : (
                  <div className="mt-3 max-h-56 space-y-2 overflow-y-auto pr-1">
                    {data.recentHistory.slice(0, 12).map((log) => (
                      <div
                        key={log.logId}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[#00E5FF]/12 bg-[#0B1B2A]/50 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-[#EAFBFF]">{log.topic}</p>
                          <p className="font-mono text-[10px] text-[#8BA8B8]">
                            {log.previousIntervalDays}d → {log.nextIntervalDays}d · {formatShortDate(log.reviewedAt)}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 font-mono text-[10px] font-bold uppercase ${
                            log.rating === 'again'
                              ? 'text-[#FF5263]'
                              : log.rating === 'hard'
                                ? 'text-[#FFC857]'
                                : log.rating === 'easy'
                                  ? 'text-[#00F5B0]'
                                  : 'text-[#00E5FF]'
                          }`}
                        >
                          {log.rating}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </HudPanel>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
