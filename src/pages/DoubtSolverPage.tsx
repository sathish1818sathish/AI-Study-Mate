import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  HelpCircle,
  ImagePlus,
  Loader2,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { HudPanel, HudSectionHeader, TypingIndicator } from '../components/HudPrimitives';
import { api } from '../services/api';
import { formatShortDate } from '../utils/format';
import type { DoubtEntry, DoubtMode, StudyDocument } from '../types';

interface DoubtSolverPageProps {
  documents: StudyDocument[];
}

const MODES: Array<{ id: DoubtMode; label: string }> = [
  { id: 'simple', label: 'Simple Explanation' },
  { id: 'detailed', label: 'Detailed Explanation' },
  { id: 'step_by_step', label: 'Step-by-Step Solution' },
  { id: 'example_based', label: 'Example-Based' },
  { id: 'exam_oriented', label: 'Exam-Oriented Answer' },
];

export function DoubtSolverPage({ documents }: DoubtSolverPageProps) {
  const readyDocs = documents.filter((d) => d.status === 'ready');
  const [doubts, setDoubts] = useState<DoubtEntry[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [solving, setSolving] = useState(false);
  const [askingFollowUp, setAskingFollowUp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [onlyBookmarks, setOnlyBookmarks] = useState(false);

  // Composer state
  const [question, setQuestion] = useState('');
  const [mode, setMode] = useState<DoubtMode>('step_by_step');
  const [selectedDocs, setSelectedDocs] = useState<string[]>([]);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [followUp, setFollowUp] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.getDoubts();
      setDoubts(list);
      if (list.length > 0 && !activeId) setActiveId(list[0].doubtId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load doubt history.');
    } finally {
      setLoading(false);
    }
  }, [activeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleImagePick = (file: File | null) => {
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    if (!file) {
      setImageFile(null);
      setImagePreview(null);
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Image must be 10 MB or smaller.');
      return;
    }
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  };

  const handleSolve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim() && !imageFile) {
      setError('Type a question or attach an image/screenshot.');
      return;
    }
    setSolving(true);
    setError(null);
    try {
      const solved = await api.solveDoubt({
        question: question.trim(),
        mode,
        documentIds: selectedDocs,
        imageFile,
      });
      setDoubts((prev) => [solved, ...prev]);
      setActiveId(solved.doubtId);
      setQuestion('');
      handleImagePick(null);
      if (fileRef.current) fileRef.current.value = '';
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to solve doubt.');
    } finally {
      setSolving(false);
    }
  };

  const handleBookmark = async (doubt: DoubtEntry) => {
    try {
      const updated = await api.updateDoubt(doubt.doubtId, { bookmarked: !doubt.bookmarked });
      setDoubts((prev) => prev.map((d) => (d.doubtId === updated.doubtId ? updated : d)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update bookmark.');
    }
  };

  const handleFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    const current = doubts.find((d) => d.doubtId === activeId);
    if (!current || !followUp.trim()) return;
    setAskingFollowUp(true);
    setError(null);
    try {
      const updated = await api.updateDoubt(current.doubtId, {
        followUpQuestion: followUp.trim(),
      });
      setDoubts((prev) => prev.map((d) => (d.doubtId === updated.doubtId ? updated : d)));
      setFollowUp('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Follow-up failed.');
    } finally {
      setAskingFollowUp(false);
    }
  };

  const handleDelete = async (doubtId: string) => {
    try {
      await api.deleteDoubt(doubtId);
      setDoubts((prev) => {
        const next = prev.filter((d) => d.doubtId !== doubtId);
        if (activeId === doubtId) setActiveId(next[0]?.doubtId ?? null);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete doubt.');
    }
  };

  const filteredList = doubts.filter((d) => !onlyBookmarks || d.bookmarked);
  const activeDoubt = doubts.find((d) => d.doubtId === activeId) ?? filteredList[0] ?? null;

  return (
    <div className="space-y-6">
      <HudSectionHeader
        eyebrow="JARVIS Learning Intelligence · DBT-19"
        title="AI Doubt Solver"
        subtitle="Ask text questions, upload screenshots/diagrams, or reference indexed PDFs with 5 explanation modes and follow-ups."
      />

      {error && (
        <div className="rounded-xl border border-[#FF5263]/40 bg-[#FF5263]/10 px-4 py-3 text-sm text-[#FF99A3]">
          {error}
        </div>
      )}

      {/* Composer */}
      <HudPanel corners glow className="p-5">
        <form onSubmit={(e) => void handleSolve(e)} className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`rounded-lg border px-2.5 py-1.5 font-mono text-[11px] transition-colors ${
                  mode === m.id
                    ? 'border-[#00E5FF] bg-[#00E5FF] font-semibold text-[#02070D]'
                    : 'border-[#00E5FF]/20 bg-[#0B1B2A]/60 text-[#8BA8B8] hover:text-[#EAFBFF]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            rows={3}
            placeholder="Paste a difficult question, equation, derivation, or describe the uploaded screenshot..."
            className="hud-input w-full rounded-lg px-3.5 py-2.5 text-sm"
          />

          {readyDocs.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-[10px] tracking-wider text-[#8BA8B8] uppercase">
                Cite from:
              </span>
              {readyDocs.slice(0, 6).map((d) => {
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
                    className={`rounded border px-2 py-1 text-[11px] ${
                      selected
                        ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#EAFBFF]'
                        : 'border-[#00E5FF]/18 text-[#8BA8B8]'
                    }`}
                  >
                    {d.fileName}
                  </button>
                );
              })}
            </div>
          )}

          {imagePreview && (
            <div className="inline-flex items-center gap-3 rounded-lg border border-[#00E5FF]/30 bg-[#0B1B2A] p-2">
              <img
                src={imagePreview}
                alt="Doubt attachment"
                className="h-14 w-14 rounded object-cover"
              />
              <span className="max-w-[180px] truncate text-xs text-[#9CEFFF]">
                {imageFile?.name}
              </span>
              <button
                type="button"
                onClick={() => handleImagePick(null)}
                className="rounded p-1 text-[#8BA8B8] hover:text-[#FF5263]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => handleImagePick(e.target.files?.[0] ?? null)}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="hud-btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                Attach Image / Screenshot
              </button>
            </div>

            {solving ? (
              <TypingIndicator label="Solving doubt" />
            ) : (
              <button
                type="submit"
                className="hud-btn-primary inline-flex items-center gap-2 rounded-lg px-5 py-2 text-xs font-semibold"
              >
                <Send className="h-3.5 w-3.5" />
                Solve Doubt
              </button>
            )}
          </div>
        </form>
      </HudPanel>

      {/* History & Active Solution */}
      {loading ? (
        <HudPanel className="flex justify-center p-10">
          <Loader2 className="h-5 w-5 animate-spin text-[#00E5FF]" />
        </HudPanel>
      ) : doubts.length === 0 ? (
        <HudPanel className="p-10 text-center">
          <HelpCircle className="mx-auto h-10 w-10 text-[#00E5FF]/70" />
          <p className="mt-3 font-display text-lg font-bold text-[#EAFBFF]">No Doubts Solved Yet</p>
          <p className="mt-1 text-sm text-[#8BA8B8]">
            Submit any question or upload a textbook photo above to build your searchable doubt notebook.
          </p>
        </HudPanel>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Saved History List */}
          <HudPanel className="space-y-3 p-4 lg:col-span-4">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] tracking-[0.16em] text-[#9CEFFF] uppercase">
                Doubt History ({filteredList.length})
              </span>
              <button
                type="button"
                onClick={() => setOnlyBookmarks((b) => !b)}
                className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] ${
                  onlyBookmarks
                    ? 'border-[#FFC857] bg-[#FFC857]/15 text-[#FFC857]'
                    : 'border-[#00E5FF]/20 text-[#8BA8B8]'
                }`}
              >
                <Bookmark className="h-3 w-3" /> Saved
              </button>
            </div>
            <div className="max-h-[480px] space-y-2 overflow-y-auto pr-1">
              {filteredList.map((d) => (
                <button
                  key={d.doubtId}
                  type="button"
                  onClick={() => setActiveId(d.doubtId)}
                  className={`w-full rounded-lg border p-3 text-left transition-colors ${
                    activeDoubt?.doubtId === d.doubtId
                      ? 'border-[#00E5FF]/55 bg-[#00E5FF]/12'
                      : 'border-[#00E5FF]/14 bg-[#0B1B2A]/45 hover:border-[#00E5FF]/35'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="line-clamp-2 text-xs font-semibold text-[#EAFBFF]">
                      {d.question}
                    </p>
                    {d.bookmarked && (
                      <BookmarkCheck className="h-3.5 w-3.5 shrink-0 text-[#FFC857]" />
                    )}
                  </div>
                  <p className="mt-1 font-mono text-[10px] text-[#8BA8B8]">
                    {d.topic} · {d.mode.replace('_', ' ')} · {formatShortDate(d.createdAt)}
                  </p>
                </button>
              ))}
            </div>
          </HudPanel>

          {/* Solution Viewer */}
          {activeDoubt && (
            <HudPanel corners className="space-y-4 p-5 lg:col-span-8">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#00E5FF]/15 pb-3">
                <div>
                  <p className="font-mono text-[10px] tracking-[0.16em] text-[#00E5FF] uppercase">
                    {activeDoubt.topic} · {activeDoubt.mode.replace('_', ' ')}
                    {activeDoubt.hasImage ? ` · Image: ${activeDoubt.imageName}` : ''}
                  </p>
                  <h3 className="mt-1 font-display text-lg font-bold text-[#EAFBFF]">
                    {activeDoubt.question}
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleBookmark(activeDoubt)}
                    className={`rounded-lg border p-2 ${
                      activeDoubt.bookmarked
                        ? 'border-[#FFC857]/50 bg-[#FFC857]/12 text-[#FFC857]'
                        : 'border-[#00E5FF]/20 text-[#8BA8B8] hover:text-[#FFC857]'
                    }`}
                  >
                    {activeDoubt.bookmarked ? (
                      <BookmarkCheck className="h-4 w-4" />
                    ) : (
                      <Bookmark className="h-4 w-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(activeDoubt.doubtId)}
                    className="rounded-lg border border-[#FF5263]/30 p-2 text-[#FF5263] hover:bg-[#FF5263]/10"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="whitespace-pre-wrap text-sm leading-relaxed text-[#EAFBFF]">
                {activeDoubt.answer}
              </div>

              {activeDoubt.steps.length > 0 && (
                <div className="rounded-lg border border-[#00E5FF]/18 bg-[#0B1B2A]/55 p-4">
                  <p className="font-mono text-[10px] tracking-wider text-[#9CEFFF] uppercase">
                    Step-by-Step Derivation
                  </p>
                  <ol className="mt-2 space-y-1.5 text-xs text-[#EAFBFF]">
                    {activeDoubt.steps.map((s, idx) => (
                      <li key={idx} className="flex gap-2">
                        <span className="font-mono font-bold text-[#00E5FF]">{idx + 1}.</span>
                        <span>{s}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {activeDoubt.formulas.length > 0 && (
                <div className="rounded-lg border border-[#168BFF]/30 bg-[#168BFF]/10 p-4">
                  <p className="font-mono text-[10px] tracking-wider text-[#9CEFFF] uppercase">
                    Key Formulas
                  </p>
                  <div className="mt-2 space-y-1 font-mono text-xs text-[#EAFBFF]">
                    {activeDoubt.formulas.map((f, idx) => (
                      <p key={idx}>{f}</p>
                    ))}
                  </div>
                </div>
              )}

              {activeDoubt.examples.length > 0 && (
                <div>
                  <p className="font-mono text-[10px] tracking-wider text-[#00F5B0] uppercase">
                    Examples
                  </p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[#EAFBFF]/90">
                    {activeDoubt.examples.map((ex, idx) => (
                      <li key={idx}>{ex}</li>
                    ))}
                  </ul>
                </div>
              )}

              {activeDoubt.examTips.length > 0 && (
                <div className="rounded-lg border border-[#FFC857]/30 bg-[#FFC857]/8 p-3.5">
                  <p className="font-mono text-[10px] tracking-wider text-[#FFC857] uppercase">
                    Exam Tips
                  </p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[#EAFBFF]/90">
                    {activeDoubt.examTips.map((tip, idx) => (
                      <li key={idx}>{tip}</li>
                    ))}
                  </ul>
                </div>
              )}

              {activeDoubt.citations.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {activeDoubt.citations.map((c, idx) => (
                    <span
                      key={idx}
                      className="rounded border border-[#00E5FF]/25 bg-[#02070D] px-2 py-0.5 font-mono text-[10px] text-[#9CEFFF]"
                    >
                      {c.fileName} · {c.unitLabel === 'slide' ? 'Slide' : 'Page'} {c.pageNumber}
                    </span>
                  ))}
                </div>
              )}

              {/* Follow-up Thread */}
              <div className="space-y-3 border-t border-[#00E5FF]/15 pt-4">
                <p className="font-mono text-[10px] tracking-wider text-[#9CEFFF] uppercase">
                  Follow-up Questions
                </p>
                {activeDoubt.followUps.map((fu) => (
                  <div
                    key={fu.id}
                    className="rounded-lg border border-[#00E5FF]/15 bg-[#02070D]/60 p-3 text-xs"
                  >
                    <p className="font-semibold text-[#9CEFFF]">Q: {fu.question}</p>
                    <p className="mt-1.5 whitespace-pre-wrap text-[#EAFBFF]">{fu.answer}</p>
                  </div>
                ))}
                <form onSubmit={(e) => void handleFollowUp(e)} className="flex gap-2">
                  <input
                    type="text"
                    value={followUp}
                    onChange={(e) => setFollowUp(e.target.value)}
                    placeholder="Ask a follow-up question..."
                    className="hud-input flex-1 rounded-lg px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={askingFollowUp}
                    className="hud-btn-primary inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold"
                  >
                    {askingFollowUp ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    Ask
                  </button>
                </form>
              </div>
            </HudPanel>
          )}
        </div>
      )}
    </div>
  );
}
