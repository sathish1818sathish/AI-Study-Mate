import { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowDownRight, ArrowUpRight, Loader2, RefreshCw, TrendingDown } from 'lucide-react';
import { AnimatedCounter, HudPanel, HudSectionHeader } from '../components/HudPrimitives';
import { api } from '../services/api';
import type { PageRoute, WeakLevel, WeakTopicAnalysisResponse } from '../types';

interface WeakTopicsPageProps {
  onNavigate: (page: PageRoute) => void;
}

const LEVEL_META: Record<WeakLevel, { label: string; color: string; badge: string }> = {
  critical: {
    label: 'Critical',
    color: '#FF5263',
    badge: 'border-[#FF5263]/45 bg-[#FF5263]/12 text-[#FF5263]',
  },
  needs_improvement: {
    label: 'Needs Improvement',
    color: '#FFC857',
    badge: 'border-[#FFC857]/45 bg-[#FFC857]/12 text-[#FFC857]',
  },
  average: {
    label: 'Average',
    color: '#168BFF',
    badge: 'border-[#168BFF]/45 bg-[#168BFF]/12 text-[#7AC0FF]',
  },
  strong: {
    label: 'Strong',
    color: '#00F5B0',
    badge: 'border-[#00F5B0]/45 bg-[#00F5B0]/12 text-[#00F5B0]',
  },
};

export function WeakTopicsPage({ onNavigate }: WeakTopicsPageProps) {
  const [data, setData] = useState<WeakTopicAnalysisResponse | null>(null);
  const [filter, setFilter] = useState<'all' | WeakLevel>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getWeakTopics();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to analyze weak topics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered =
    data?.topics.filter((t) => filter === 'all' || t.level === filter) ?? [];

  return (
    <div className="space-y-6">
      <HudSectionHeader
        eyebrow="JARVIS Learning Intelligence · WTK-15"
        title="Weak Topic Analysis"
        subtitle="Computed live from your real quiz scores, incorrect answers, SM-2 flashcard lapses, and AI tutor practice history."
        action={
          <button
            type="button"
            onClick={() => void load()}
            className="hud-btn-secondary inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Recalculate
          </button>
        }
      />

      {error && (
        <div className="rounded-xl border border-[#FF5263]/40 bg-[#FF5263]/10 px-4 py-3 text-sm text-[#FF99A3]">
          {error}
        </div>
      )}

      {loading ? (
        <HudPanel className="flex justify-center p-12">
          <Loader2 className="h-6 w-6 animate-spin text-[#00E5FF]" />
        </HudPanel>
      ) : !data || !data.hasData ? (
        <HudPanel className="p-10 text-center">
          <TrendingDown className="mx-auto h-10 w-10 text-[#00E5FF]/70" />
          <p className="mt-3 font-display text-lg font-bold text-[#EAFBFF]">
            No Performance Data Recorded Yet
          </p>
          <p className="mx-auto mt-1 max-w-md text-sm text-[#8BA8B8]">
            Weak Topic Analysis never uses fake numbers. Take a quiz, review flashcards in the Revision Centre, or practice in the Adaptive Tutor to generate real diagnostics.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('quiz')}
              className="hud-btn-primary rounded-lg px-4 py-2 text-xs font-semibold"
            >
              Take an AI Quiz
            </button>
            <button
              type="button"
              onClick={() => onNavigate('revision')}
              className="hud-btn-secondary rounded-lg px-4 py-2 text-xs font-semibold"
            >
              Open Revision Centre
            </button>
          </div>
        </HudPanel>
      ) : (
        <>
          {/* Classification Cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {(['critical', 'needs_improvement', 'average', 'strong'] as WeakLevel[]).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setFilter((f) => (f === lvl ? 'all' : lvl))}
                className="text-left"
              >
                <HudPanel
                  corners
                  hover
                  className={`p-4 ${filter === lvl ? 'border-[#00E5FF]' : ''}`}
                >
                  <p className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
                    {LEVEL_META[lvl].label}
                  </p>
                  <p
                    className="mt-2 font-mono text-3xl font-bold tabular-nums"
                    style={{ color: LEVEL_META[lvl].color }}
                  >
                    <AnimatedCounter value={data.counts[lvl]} />
                  </p>
                  <p className="mt-1 text-xs text-[#8BA8B8]">topics classified</p>
                </HudPanel>
              </button>
            ))}
          </div>

          {/* Charts */}
          <div className="grid gap-6 lg:grid-cols-2">
            <HudPanel corners className="p-5">
              <h3 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#9CEFFF] uppercase">
                Topic-Wise Accuracy (%)
              </h3>
              <div className="mt-4 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.topics.slice(0, 8)} layout="vertical" margin={{ left: 10, right: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,229,255,0.1)" />
                    <XAxis type="number" domain={[0, 100]} stroke="#8BA8B8" fontSize={11} />
                    <YAxis
                      type="category"
                      dataKey="topic"
                      width={110}
                      stroke="#8BA8B8"
                      fontSize={10}
                      tickFormatter={(v: string) => (v.length > 15 ? `${v.slice(0, 14)}…` : v)}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#061321',
                        border: '1px solid rgba(0,229,255,0.35)',
                        borderRadius: '8px',
                        color: '#EAFBFF',
                      }}
                    />
                    <Bar dataKey="accuracyPercent" radius={[0, 4, 4, 0]}>
                      {data.topics.slice(0, 8).map((entry) => (
                        <Cell key={entry.topicKey} fill={LEVEL_META[entry.level].color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </HudPanel>

            <HudPanel corners className="p-5">
              <h3 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#9CEFFF] uppercase">
                Improvement Over Time
              </h3>
              <div className="mt-4 h-64">
                {data.history.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-center text-xs text-[#8BA8B8]">
                    Daily accuracy snapshots build automatically as you study.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data.history}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,229,255,0.1)" />
                      <XAxis dataKey="date" stroke="#8BA8B8" fontSize={11} />
                      <YAxis domain={[0, 100]} stroke="#8BA8B8" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#061321',
                          border: '1px solid rgba(0,229,255,0.35)',
                          borderRadius: '8px',
                          color: '#EAFBFF',
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="avgAccuracy"
                        name="Avg Accuracy %"
                        stroke="#00E5FF"
                        strokeWidth={2.5}
                        dot={{ fill: '#00E5FF', r: 3 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </div>
            </HudPanel>
          </div>

          {/* Topic Diagnostics Table */}
          <HudPanel corners className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#00E5FF]/15 px-5 py-4">
              <h3 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#9CEFFF] uppercase">
                Topic Diagnostics & Action Plan ({filtered.length})
              </h3>
              {filter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  className="font-mono text-[11px] text-[#00E5FF] hover:underline"
                >
                  Clear Filter
                </button>
              )}
            </div>
            <div className="divide-y divide-[#00E5FF]/12">
              {filtered.map((t) => {
                const meta = LEVEL_META[t.level];
                return (
                  <div
                    key={t.topicKey}
                    className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-[#EAFBFF]">{t.topic}</p>
                        <span className={`rounded border px-2 py-0.5 font-mono text-[10px] uppercase ${meta.badge}`}>
                          {meta.label}
                        </span>
                        {t.trendDelta !== null && t.trendDelta !== 0 && (
                          <span
                            className={`inline-flex items-center font-mono text-[11px] ${
                              t.trendDelta > 0 ? 'text-[#00F5B0]' : 'text-[#FF5263]'
                            }`}
                          >
                            {t.trendDelta > 0 ? (
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            ) : (
                              <ArrowDownRight className="h-3.5 w-3.5" />
                            )}
                            {Math.abs(t.trendDelta)}%
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-[#8BA8B8]">{t.recommendation}</p>
                      <p className="mt-1 font-mono text-[10px] text-[#8BA8B8]/80">
                        Attempts: {t.attempts} · Mistakes: {t.mistakes} · Sources: {t.sources.join(', ')}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span
                        className="font-mono text-xl font-bold tabular-nums"
                        style={{ color: meta.color }}
                      >
                        {t.accuracyPercent}%
                      </span>
                      <button
                        type="button"
                        onClick={() => onNavigate('tutor')}
                        className="hud-btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium"
                      >
                        Fix in Tutor
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('quiz')}
                        className="hud-btn-primary rounded-lg px-3 py-1.5 text-xs font-semibold"
                      >
                        Practice Quiz
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </HudPanel>
        </>
      )}
    </div>
  );
}
