import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Bookmark, BookOpen, Check, Copy, Download, Loader2 } from 'lucide-react';
import { api } from '../services/api';
import { saveStudyNote } from '../services/firestoreService';
import { useAuth } from '../context/AuthContext';
import { copyToClipboard, downloadTextFile } from '../utils/format';
import { HudPanel, HudSectionHeader } from '../components/HudPrimitives';
import type { PageRoute, StudyDocument, SummaryMode, TopicSummary } from '../types';

interface SummarizerPageProps {
  documents: StudyDocument[];
  preselectedDocId: string | null;
  onNotesChanged: () => Promise<void>;
  onNavigate: (page: PageRoute) => void;
}

export function SummarizerPage({
  documents,
  preselectedDocId,
  onNotesChanged,
  onNavigate,
}: SummarizerPageProps) {
  const { user } = useAuth();
  const readyDocs = useMemo(() => documents.filter((d) => d.status === 'ready'), [documents]);
  const [documentId, setDocumentId] = useState(
    preselectedDocId || readyDocs[0]?.documentId || '',
  );
  const [topic, setTopic] = useState('');
  const [mode, setMode] = useState<SummaryMode>('detailed');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TopicSummary | null>(null);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (preselectedDocId && readyDocs.some((d) => d.documentId === preselectedDocId)) {
      setDocumentId(preselectedDocId);
    } else if (!documentId && readyDocs[0]) {
      setDocumentId(readyDocs[0].documentId);
    }
  }, [preselectedDocId, readyDocs, documentId]);

  const toMarkdown = (s: TopicSummary): string => {
    return [
      `# ${s.title}`,
      `Source: ${s.documentName} · Pages: ${s.pagesReferenced.join(', ')}`,
      '',
      '## Summary',
      s.summary,
      '',
      '## Important Points',
      ...s.importantPoints.map((p) => `- ${p}`),
      '',
      '## Key Definitions',
      ...s.definitions.map((d) => `- **${d.term}**: ${d.definition}`),
      '',
      '## Revision Notes',
      ...s.revisionNotes.map((r) => `- ${r}`),
    ].join('\n');
  };

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (!documentId) return;
    setError(null);
    setSaved(false);
    setLoading(true);
    try {
      const res = await api.summarizeTopic({
        documentId,
        topic: topic.trim() || undefined,
        mode,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to summarize this document.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!result) return;
    if (await copyToClipboard(toMarkdown(result))) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };

  const handleDownload = () => {
    if (!result) return;
    downloadTextFile(`${result.title}-summary.md`, toMarkdown(result));
  };

  const handleSave = async () => {
    if (!result || !user?.emailVerified) return;
    try {
      await saveStudyNote({
        userId: user.uid,
        documentId,
        documentName: result.documentName,
        topic: result.title,
        kind: 'summary',
        mode: result.mode,
        content: toMarkdown(result),
      });
      setSaved(true);
      await onNotesChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save summary.');
    }
  };

  return (
    <div className="space-y-6">
      <HudSectionHeader
        eyebrow="Briefing Synthesis Module"
        title="Topic Summarizer"
        subtitle="Compress dense lecture chapters into executive overviews, detailed breakdowns, or crisp revision notes ready to save and download."
      />

      {readyDocs.length === 0 ? (
        <HudPanel className="p-10 text-center">
          <BookOpen className="mx-auto h-9 w-9 text-[#00E5FF]/60" />
          <p className="mt-3 font-display text-base font-bold text-[#EAFBFF]">
            No indexed documents available yet
          </p>
          <p className="mt-1 text-xs text-[#8BA8B8]">
            Upload and index a document to generate structured summaries and revision sheets.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('documents')}
            className="hud-btn-primary mt-5 rounded-lg px-5 py-2 text-xs tracking-wider uppercase"
          >
            Open Documents
          </button>
        </HudPanel>
      ) : (
        <HudPanel corners className="p-6">
          <form onSubmit={handleGenerate} className="space-y-4">
            <div className="grid gap-4 md:grid-cols-12">
              <div className="md:col-span-4">
                <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                  Select Document
                </label>
                <select
                  value={documentId}
                  onChange={(e) => setDocumentId(e.target.value)}
                  required
                  className="hud-input w-full rounded-lg px-3 py-2.5 text-sm"
                >
                  {readyDocs.map((d) => (
                    <option key={d.documentId} value={d.documentId}>
                      {d.fileName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-4">
                <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                  Focus Topic (optional)
                </label>
                <input
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="Leave blank for entire document"
                  className="hud-input w-full rounded-lg px-3.5 py-2.5 text-sm"
                />
              </div>

              <div className="md:col-span-4">
                <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                  Summary Format
                </label>
                <div className="grid grid-cols-3 rounded-lg border border-[#00E5FF]/22 bg-[#02070D]/70 p-1">
                  {(
                    [
                      ['short', 'Short'],
                      ['detailed', 'Detailed'],
                      ['revision_notes', 'Revision'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setMode(val)}
                      className={`rounded-md py-1.5 font-mono text-[11px] uppercase transition-colors ${
                        mode === val
                          ? 'bg-[#00E5FF]/20 text-[#EAFBFF]'
                          : 'text-[#8BA8B8] hover:text-[#9CEFFF]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {error && (
              <p className="rounded-lg border border-[#FF5263]/40 bg-[#FF5263]/10 px-3 py-2 text-xs text-[#FF5263]">
                {error}
              </p>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={loading || !documentId}
                className="hud-btn-primary inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs tracking-wider uppercase disabled:opacity-55"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <BookOpen className="h-4 w-4" />}
                {loading ? 'Synthesizing...' : 'Generate Summary'}
              </button>
            </div>
          </form>
        </HudPanel>
      )}

      {result && (
        <HudPanel glow corners className="space-y-6 p-6 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#00E5FF]/15 pb-4">
            <div>
              <p className="font-mono text-[11px] tracking-[0.14em] text-[#00E5FF] uppercase">
                {result.documentName} · Pages {result.pagesReferenced.join(', ')}
              </p>
              <h3 className="mt-1 font-display text-2xl font-bold text-[#EAFBFF]">
                {result.title}
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="hud-btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[#00F5B0]" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="hud-btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs"
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saved || !user?.emailVerified}
                className="hud-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs uppercase disabled:opacity-55"
              >
                {saved ? <Check className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
                {saved ? 'Saved' : 'Save Note'}
              </button>
            </div>
          </div>

          <section>
            <h4 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#9CEFFF] uppercase">
              Summary
            </h4>
            <p className="mt-2 max-w-3xl whitespace-pre-line text-sm leading-relaxed text-[#EAFBFF]">
              {result.summary}
            </p>
          </section>

          <div className="grid gap-6 md:grid-cols-2">
            <section>
              <h4 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#9CEFFF] uppercase">
                Important Points
              </h4>
              <ul className="mt-2.5 list-disc space-y-1.5 pl-5 text-sm text-[#EAFBFF]">
                {result.importantPoints.map((pt, i) => (
                  <li key={i}>{pt}</li>
                ))}
              </ul>
            </section>

            <section>
              <h4 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#9CEFFF] uppercase">
                Key Definitions
              </h4>
              <dl className="mt-2.5 space-y-2.5">
                {result.definitions.map((d, i) => (
                  <div key={i} className="border-b border-[#00E5FF]/12 pb-2 last:border-b-0">
                    <dt className="text-sm font-semibold text-[#EAFBFF]">{d.term}</dt>
                    <dd className="mt-0.5 text-xs leading-relaxed text-[#8BA8B8]">
                      {d.definition}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>

          <section className="rounded-xl border border-[#00E5FF]/22 bg-[#02070D]/60 p-4">
            <h4 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#00E5FF] uppercase">
              Revision Notes
            </h4>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-[#EAFBFF]">
              {result.revisionNotes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          </section>
        </HudPanel>
      )}
    </div>
  );
}
