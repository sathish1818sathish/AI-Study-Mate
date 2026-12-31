import { useMemo, useState, type FormEvent } from 'react';
import { Bookmark, Check, Copy, FileText, Loader2, Sparkles } from 'lucide-react';
import { api } from '../services/api';
import { saveStudyNote } from '../services/firestoreService';
import { useAuth } from '../context/AuthContext';
import { copyToClipboard } from '../utils/format';
import { HudPanel, HudSectionHeader } from '../components/HudPrimitives';
import type { ConceptExplanation, Difficulty, StudyDocument } from '../types';

interface ExplainerPageProps {
  documents: StudyDocument[];
  onNotesChanged: () => Promise<void>;
}

export function ExplainerPage({ documents, onNotesChanged }: ExplainerPageProps) {
  const { user } = useAuth();
  const readyDocs = useMemo(() => documents.filter((d) => d.status === 'ready'), [documents]);
  const [topic, setTopic] = useState('');
  const [difficulty, setDifficulty] = useState<Difficulty>('intermediate');
  const [documentId, setDocumentId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ConceptExplanation | null>(null);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!topic.trim()) return;
    setError(null);
    setSaved(false);
    setLoading(true);
    try {
      const res = await api.explainConcept({
        topic: topic.trim(),
        difficulty,
        documentId: documentId || undefined,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate explanation.');
    } finally {
      setLoading(false);
    }
  };

  const toMarkdown = (exp: ConceptExplanation): string => {
    return [
      `# ${exp.title} (${difficulty})`,
      '',
      exp.overview,
      '',
      '## Simple Example',
      exp.simpleExample,
      '',
      '## Important Definitions',
      ...exp.definitions.map((d) => `- **${d.term}**: ${d.definition}`),
      '',
      '## Key Points',
      ...exp.keyPoints.map((p) => `- ${p}`),
      '',
      '## Real-World Applications',
      ...exp.realWorldApplications.map((a) => `- ${a}`),
    ].join('\n');
  };

  const handleCopy = async () => {
    if (!result) return;
    if (await copyToClipboard(toMarkdown(result))) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };

  const handleSave = async () => {
    if (!result || !user?.emailVerified) return;
    const docObj = readyDocs.find((d) => d.documentId === documentId);
    try {
      await saveStudyNote({
        userId: user.uid,
        documentId: docObj?.documentId ?? '',
        documentName: docObj?.fileName ?? 'General Knowledge',
        topic: result.title,
        kind: 'explanation',
        mode: difficulty,
        content: toMarkdown(result),
      });
      setSaved(true);
      await onNotesChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save explanation.');
    }
  };

  return (
    <div className="space-y-6">
      <HudSectionHeader
        eyebrow="Concept Deconstruction Engine"
        title="Concept Explainer"
        subtitle="Break down difficult academic topics at your preferred depth, grounded in your indexed documents whenever available."
      />

      <HudPanel corners className="p-6">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 md:grid-cols-12">
            <div className="md:col-span-6">
              <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                Topic or Concept
              </label>
              <input
                type="text"
                required
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. Database Normalization, Backpropagation, Dijkstra's Algorithm"
                className="hud-input w-full rounded-lg px-3.5 py-2.5 text-sm"
              />
            </div>

            <div className="md:col-span-3">
              <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                Source File (optional)
              </label>
              <select
                value={documentId}
                onChange={(e) => setDocumentId(e.target.value)}
                className="hud-input w-full rounded-lg px-3 py-2.5 text-sm"
              >
                <option value="">All uploaded documents</option>
                {readyDocs.map((d) => (
                  <option key={d.documentId} value={d.documentId}>
                    {d.fileName}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                Depth Level
              </label>
              <div className="grid grid-cols-3 rounded-lg border border-[#00E5FF]/22 bg-[#02070D]/70 p-1">
                {(['beginner', 'intermediate', 'advanced'] as Difficulty[]).map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setDifficulty(level)}
                    className={`rounded-md py-1.5 font-mono text-[11px] uppercase transition-colors ${
                      difficulty === level
                        ? 'bg-[#00E5FF]/20 text-[#EAFBFF]'
                        : 'text-[#8BA8B8] hover:text-[#9CEFFF]'
                    }`}
                  >
                    {level === 'beginner' ? 'Basic' : level === 'intermediate' ? 'Inter.' : 'Adv.'}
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
              disabled={loading || !topic.trim()}
              className="hud-btn-primary inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs tracking-wider uppercase disabled:opacity-55"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {loading ? 'Analyzing Concept...' : 'Explain Concept'}
            </button>
          </div>
        </form>
      </HudPanel>

      {result && (
        <HudPanel glow corners className="space-y-6 p-6 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#00E5FF]/15 pb-4">
            <div>
              <p className="font-mono text-[11px] tracking-[0.16em] text-[#00E5FF] uppercase">
                {difficulty} level ·{' '}
                {result.groundedInDocuments ? 'Grounded in your vault' : 'General intelligence'}
              </p>
              <h3 className="mt-1 font-display text-2xl font-bold text-[#EAFBFF]">
                {result.title}
              </h3>
            </div>
            <div className="flex items-center gap-2">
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
              Overview
            </h4>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[#EAFBFF]">
              {result.overview}
            </p>
          </section>

          <section className="rounded-xl border border-[#00E5FF]/25 bg-[#00E5FF]/8 p-4">
            <h4 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#00E5FF] uppercase">
              Simple Example
            </h4>
            <p className="mt-1.5 text-sm leading-relaxed text-[#EAFBFF]">
              {result.simpleExample}
            </p>
          </section>

          <div className="grid gap-6 md:grid-cols-2">
            <section>
              <h4 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#9CEFFF] uppercase">
                Important Definitions
              </h4>
              <dl className="mt-3 space-y-3">
                {result.definitions.map((d, i) => (
                  <div key={`${d.term}-${i}`} className="border-b border-[#00E5FF]/12 pb-2.5 last:border-b-0">
                    <dt className="text-sm font-semibold text-[#EAFBFF]">{d.term}</dt>
                    <dd className="mt-0.5 text-xs leading-relaxed text-[#8BA8B8]">
                      {d.definition}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>

            <section className="space-y-5">
              <div>
                <h4 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#9CEFFF] uppercase">
                  Key Takeaways
                </h4>
                <ul className="mt-2.5 list-disc space-y-1.5 pl-5 text-sm text-[#EAFBFF]">
                  {result.keyPoints.map((pt, i) => (
                    <li key={i}>{pt}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h4 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#9CEFFF] uppercase">
                  Real-World Applications
                </h4>
                <ul className="mt-2.5 list-disc space-y-1.5 pl-5 text-sm text-[#EAFBFF]">
                  {result.realWorldApplications.map((app, i) => (
                    <li key={i}>{app}</li>
                  ))}
                </ul>
              </div>
            </section>
          </div>

          {result.citations.length > 0 && (
            <div className="border-t border-[#00E5FF]/15 pt-4">
              <p className="mb-2 font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
                Referenced Documents
              </p>
              <div className="flex flex-wrap gap-3 font-mono text-xs text-[#9CEFFF]">
                {result.citations.map((c, idx) => (
                  <span key={`${c.documentId}-${c.pageNumber}-${idx}`} className="inline-flex items-center gap-1">
                    <FileText className="h-3.5 w-3.5 text-[#00E5FF]" />
                    {c.fileName} (p. {c.pageNumber})
                  </span>
                ))}
              </div>
            </div>
          )}
        </HudPanel>
      )}
    </div>
  );
}
