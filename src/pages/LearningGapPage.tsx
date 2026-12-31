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
import { AlertTriangle, Loader2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { CircularGauge, HudPanel, HudSectionHeader, TypingIndicator } from '../components/HudPrimitives';
import { api } from '../services/api';
import type { GapAnalysisResponse, GapStatus, PageRoute, StudyDocument } from '../types';

interface LearningGapPageProps {
  documents: StudyDocument[];
  onNavigate: (page: PageRoute) => void;
}

const GAP_STYLE: Record<GapStatus, { label: string; badge: string }> = {
  completed: {
    label: 'Completed',
    badge: 'border-[#00F5B0]/45 bg-[#00F5B0]/12 text-[#00F5B0]',
  },
  partial: {
    label: 'Partially Completed',
    badge: 'border-[#00E5FF]/40 bg-[#00E5FF]/12 text-[#9CEFFF]',
  },
  unstudied: {
    label: 'Unstudied',
    badge: 'border-[#8BA8B8]/40 bg-[#0B1B2A]/60 text-[#8BA8B8]',
  },
  revision_required: {
    label: 'Revision Required',
    badge: 'border-[#FF5263]/45 bg-[#FF5263]/12 text-[#FF5263]',
  },
};

export function LearningGapPage({ documents, onNavigate }: LearningGapPageProps) {
  const readyDocs = documents.filter((d) => d.status === 'ready');
  const [data, setData] = useState<GapAnalysisResponse | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [extracting, setExtracting] = useState(false);
  const [showBuilder, setShowBuilder] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [subject, setSubject] = useState('');
  const [selectedDocs, setSelectedDocs] = useState<string[]>([]);
  const [syllabusText, setSyllabusText] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getGapAnalysis();
      setData(res);
      if (res.reports.length > 0 && !activeId) setActiveId(res.reports[0].reportId);
      if (res.reports.length === 0) setShowBuilder(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load learning gap analysis.');
    } finally {
      setLoading(false);
    }
  }, [activeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleExtract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim()) return;
    setExtracting(true);
    setError(null);
    try {
      const res = await api.extractSyllabusGaps({
        subject: subject.trim(),
        documentIds: selectedDocs,
        syllabusText: syllabusText.trim() || undefined,
      });
      setData(res);
      if (res.reports.length > 0) setActiveId(res.reports[0].reportId);
      setShowBuilder(false);
      setSubject('');
      setSyllabusText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract syllabus topics.');
    } finally {
      setExtracting(false);
    }
  };

  const handleDelete = async (reportId: string) => {
    try {
      await api.deleteGapReport(reportId);
      setData((prev) => {
        if (!prev) return prev;
        const nextReports = prev.reports.filter((r) => r.reportId !== reportId);
        if (activeId === reportId) setActiveId(nextReports[0]?.reportId ?? null);
        return { ...prev, reports: nextReports };
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete gap report.');
    }
  };

  const activeReport =
    data?.reports.find((r) => r.reportId === activeId) ?? data?.reports[0] ?? null;

  return (
    <div className="space-y-6">
      <HudSectionHeader
        eyebrow="JARVIS Learning Intelligence · GAP-20"
        title="Learning Gap Analysis"
        subtitle="Compares your uploaded syllabus against verified quiz, tutor, roadmap, and revision activity—never assuming mastery from uploads alone."
        action={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void load()}
              className="hud-btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Re-evaluate
            </button>
            <button
              type="button"
              onClick={() => setShowBuilder((s) => !s)}
              className="hud-btn-primary inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" />
              Analyze Syllabus
            </button>
          </div>
        }
      />

      {error && (
        <div className="rounded-xl border border-[#FF5263]/40 bg-[#FF5263]/10 px-4 py-3 text-sm text-[#FF99A3]">
          {error}
        </div>
      )}

      {showBuilder && (
        <HudPanel corners glow className="p-5">
          <h3 className="font-display text-lg font-bold text-[#EAFBFF]">
            Extract Syllabus & Detect Gaps
          </h3>
          <p className="mt-1 text-xs text-[#8BA8B8]">
            Select an uploaded syllabus PDF or paste the unit/chapter list. Topics start as Unstudied until you complete quizzes, flashcards, tutor sessions, or roadmap milestones.
          </p>
          <form onSubmit={(e) => void handleExtract(e)} className="mt-4 space-y-4">
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Subject name (e.g., Data Structures & Algorithms)"
              className="hud-input w-full rounded-lg px-3.5 py-2.5 text-sm"
              required
            />

            {readyDocs.length > 0 && (
              <div>
                <p className="mb-1.5 font-mono text-[10px] tracking-wider text-[#9CEFFF] uppercase">
                  Select Syllabus Documents
                </p>
                <div className="flex flex-wrap gap-2">
                  {readyDocs.map((d) => {
                    const selected = selectedDocs.includes(d.documentId);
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
                        className={`rounded-lg border px-2.5 py-1 text-xs ${
                          selected
                            ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#EAFBFF]'
                            : 'border-[#00E5FF]/20 text-[#8BA8B8]'
                        }`}
                      >
                        {d.fileName}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <textarea
              value={syllabusText}
              onChange={(e) => setSyllabusText(e.target.value)}
              rows={4}
              placeholder="Or paste your complete syllabus (Units, Chapters, Topics) here..."
              className="hud-input w-full rounded-lg px-3.5 py-2.5 text-sm"
            />

            <div className="flex justify-end">
              {extracting ? (
                <TypingIndicator label="Extracting syllabus hierarchy" />
              ) : (
                <button
                  type="submit"
                  className="hud-btn-primary inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold"
                >
                  <AlertTriangle className="h-4 w-4" />
                  Run Gap Analysis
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
      ) : !data || data.reports.length === 0 ? (
        <HudPanel className="p-10 text-center">
          <AlertTriangle className="mx-auto h-10 w-10 text-[#00E5FF]/70" />
          <p className="mt-3 font-display text-lg font-bold text-[#EAFBFF]">
            No Syllabus Reports Yet
          </p>
          <p className="mt-1 text-sm text-[#8BA8B8]">
            Analyze a syllabus above to reveal exact unstudied and revision-required learning gaps.
          </p>
        </HudPanel>
      ) : (
        <>
          {/* Overall Coverage Chart */}
          <div className="grid gap-6 lg:grid-cols-12">
            <HudPanel corners className="flex items-center justify-between gap-4 p-5 lg:col-span-4">
              <div>
                <p className="font-mono text-[10px] tracking-[0.16em] text-[#00E5FF] uppercase">
                  Overall Coverage
                </p>
                <p className="mt-2 font-display text-lg font-bold text-[#EAFBFF]">
                  {data.overall.completed}/{data.overall.totalTopics} Topics
                </p>
                <p className="mt-1 text-xs text-[#8BA8B8]">
                  {data.overall.revisionRequired} need revision · {data.overall.unstudied} unstudied
                </p>
              </div>
              <CircularGauge
                value={data.overall.coveragePercent}
                color={data.overall.coveragePercent >= 75 ? '#00F5B0' : '#00E5FF'}
                size={96}
              />
            </HudPanel>

            <HudPanel corners className="p-5 lg:col-span-8">
              <h3 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#9CEFFF] uppercase">
                Subject-Wise Syllabus Coverage (%)
              </h3>
              <div className="mt-3 h-40">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.reports}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,229,255,0.1)" />
                    <XAxis dataKey="subject" stroke="#8BA8B8" fontSize={11} />
                    <YAxis domain={[0, 100]} stroke="#8BA8B8" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#061321',
                        border: '1px solid rgba(0,229,255,0.35)',
                        borderRadius: '8px',
                        color: '#EAFBFF',
                      }}
                    />
                    <Bar dataKey="coveragePercent" name="Coverage %" fill="#00E5FF" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </HudPanel>
          </div>

          {/* Subject Tabs */}
          <div className="flex flex-wrap gap-2">
            {data.reports.map((r) => (
              <button
                key={r.reportId}
                type="button"
                onClick={() => setActiveId(r.reportId)}
                className={`rounded-lg border px-3.5 py-2 text-xs font-semibold ${
                  activeReport?.reportId === r.reportId
                    ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#EAFBFF]'
                    : 'border-[#00E5FF]/18 bg-[#0B1B2A]/45 text-[#8BA8B8]'
                }`}
              >
                {r.subject} · {r.coveragePercent}%
              </button>
            ))}
          </div>

          {activeReport && (
            <HudPanel corners className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#00E5FF]/15 px-5 py-4">
                <div>
                  <h3 className="font-display text-lg font-bold text-[#EAFBFF]">
                    {activeReport.subject} Gap Report
                  </h3>
                  <p className="mt-0.5 text-xs text-[#8BA8B8]">
                    Source: {activeReport.sourceDocNames.join(', ')}
                    {activeReport.nextRecommended
                      ? ` · Study Next: "${activeReport.nextRecommended.topic}"`
                      : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('tutor')}
                    className="hud-btn-primary rounded-lg px-3 py-1.5 text-xs font-semibold"
                  >
                    Study Next Topic
                  </button>
                  <button
                    type="button"
                    aria-label="Delete report"
                    onClick={() => void handleDelete(activeReport.reportId)}
                    className="rounded-lg border border-[#FF5263]/30 p-1.5 text-[#FF5263] hover:bg-[#FF5263]/10"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="divide-y divide-[#00E5FF]/10">
                {activeReport.items.map((item) => {
                  const st = GAP_STYLE[item.status];
                  return (
                    <div
                      key={item.topicId}
                      className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-medium text-[#EAFBFF]">{item.topic}</p>
                          <span className={`rounded border px-2 py-0.5 font-mono text-[10px] uppercase ${st.badge}`}>
                            {st.label}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#8BA8B8]">
                          {item.unitName} · {item.chapterName} — {item.evidenceSummary}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(item.status === 'revision_required' ? 'weak-topics' : 'quiz')
                        }
                        className="hud-btn-secondary shrink-0 rounded-lg px-3 py-1.5 text-xs"
                      >
                        {item.status === 'revision_required' ? 'Revise Now' : 'Practice'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </HudPanel>
          )}
        </>
      )}
    </div>
  );
}
