import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Cpu,
  Download,
  Eye,
  FileImage,
  FileText,
  GraduationCap,
  Layers,
  Loader2,
  MessageSquareText,
  Presentation,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import {
  deleteStudyDocumentRecord,
  saveStudyDocument,
  updateStudyDocumentRecord,
} from '../services/firestoreService';
import { useAuth } from '../context/AuthContext';
import {
  copyToClipboard,
  downloadTextFile,
  formatFileSize,
  formatShortDate,
} from '../utils/format';
import { HudPanel, HudSectionHeader } from '../components/HudPrimitives';
import type { ExtractedPageView, PageRoute, StudyDocument } from '../types';

interface DocumentsPageProps {
  documents: StudyDocument[];
  onDocumentsChanged: () => Promise<void>;
  onSelectDocumentAction: (docId: string, target: PageRoute) => void;
}

const ACCEPTED_EXTENSIONS =
  '.pdf,.docx,.doc,.txt,.pptx,.ppt,.png,.jpg,.jpeg,.webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,text/plain,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-powerpoint,image/png,image/jpeg,image/webp';

const SUPPORTED_EXT_SET = new Set([
  '.pdf',
  '.docx',
  '.doc',
  '.txt',
  '.pptx',
  '.ppt',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
]);

type DocFilter = 'all' | 'ready' | 'ocr' | 'failed' | 'pdf' | 'docs' | 'slides' | 'images';

interface UploadItem {
  name: string;
  progress: number;
  stageLabel: string;
  stageStep: number; // 1..5
  status: 'processing' | 'done' | 'ocr_done' | 'duplicate' | 'error';
  message?: string;
}

const PIPELINE_STAGES = [
  { step: 1, code: '01', label: 'FILE RECEIVED' },
  { step: 2, code: '02', label: 'TEXT EXTRACTION' },
  { step: 3, code: '03', label: 'OCR PROCESSING' },
  { step: 4, code: '04', label: 'AI INDEXING' },
  { step: 5, code: '05', label: 'READY FOR JARVIS' },
] as const;

function getFileExtLabel(doc: StudyDocument): string {
  if (doc.fileType) return doc.fileType.toUpperCase();
  const dot = doc.fileName.lastIndexOf('.');
  if (dot >= 0) return doc.fileName.slice(dot + 1).toUpperCase();
  return 'FILE';
}

function FileIconForDoc({ doc }: { doc: StudyDocument }) {
  const ext = getFileExtLabel(doc).toLowerCase();
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp') {
    return <FileImage className="h-5 w-5" />;
  }
  if (ext === 'pptx' || ext === 'ppt') {
    return <Presentation className="h-5 w-5" />;
  }
  return <FileText className="h-5 w-5" />;
}

const STAGE_LABELS: Record<string, string> = {
  uploaded: 'File received',
  uploading: 'Uploading stream',
  validating: 'Validating schema',
  extracting: 'Text extraction',
  ocr_processing: 'OCR processing',
  chunking: 'Semantic chunking',
  embedding: 'Vector embedding',
  indexing: 'AI indexing',
  completed: 'Ready for JARVIS',
  failed: 'Processing failed',
  retrying: 'Retrying pipeline',
};

function getStatusText(doc: StudyDocument): { label: string; tone: 'ready' | 'ocr' | 'failed' | 'processing' } {
  if (doc.status === 'processing') {
    const stageText = doc.processingStage ? STAGE_LABELS[doc.processingStage] ?? 'Processing' : 'Processing';
    return {
      label: doc.processingProgress ? `${stageText} · ${doc.processingProgress}%` : stageText,
      tone: 'processing',
    };
  }
  if (doc.status === 'failed') {
    return { label: 'Processing failed', tone: 'failed' };
  }
  if (doc.status === 'ocr_required') {
    return { label: 'Pending OCR retry', tone: 'failed' };
  }
  if (doc.status === 'ready' && doc.chunkCount === 0) {
    return { label: 'Re-indexing required', tone: 'failed' };
  }
  if (doc.ocrStatus === 'completed') {
    return {
      label: `OCR completed · ${doc.extractedPages}/${doc.totalPages || doc.extractedPages} ${doc.unitLabel === 'slide' ? 'slides' : 'pages'}`,
      tone: 'ocr',
    };
  }
  if (doc.ocrStatus === 'partial') {
    return {
      label: `Partial OCR · ${doc.extractedPages}/${doc.totalPages || doc.extractedPages} ${doc.unitLabel === 'slide' ? 'slides' : 'pages'}`,
      tone: 'ocr',
    };
  }
  return { label: 'Ready for JARVIS', tone: 'ready' };
}

export function DocumentsPage({
  documents,
  onDocumentsChanged,
  onSelectDocumentAction,
}: DocumentsPageProps) {
  const { user } = useAuth();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<DocFilter>('all');
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [retryStatusMap, setRetryStatusMap] = useState<Record<string, { stage: string; progress: number; detail?: string }>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Preview Modal State
  const [previewDoc, setPreviewDoc] = useState<StudyDocument | null>(null);
  const [previewTab, setPreviewTab] = useState<'text' | 'original'>('text');
  const [previewPages, setPreviewPages] = useState<ExtractedPageView[]>([]);
  const [previewPageIdx, setPreviewPageIdx] = useState(0);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [previewHasRaw, setPreviewHasRaw] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [copiedPage, setCopiedPage] = useState(false);

  const activeStageStep = useMemo(() => {
    const running = uploads.find((u) => u.status === 'processing');
    if (running) return running.stageStep;
    if (uploads.some((u) => u.status === 'done' || u.status === 'ocr_done' || u.status === 'duplicate')) return 5;
    if (documents.some((d) => d.status === 'ready')) return 5;
    return 0;
  }, [uploads, documents]);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((d) => {
      const ext = getFileExtLabel(d).toLowerCase();
      if (filter === 'ready' && d.status !== 'ready') return false;
      if (filter === 'ocr' && d.ocrStatus !== 'completed' && d.ocrStatus !== 'partial') return false;
      if (
        filter === 'failed' &&
        d.status !== 'failed' &&
        d.status !== 'ocr_required' &&
        !(d.status === 'ready' && d.chunkCount === 0)
      ) {
        return false;
      }
      if (filter === 'pdf' && ext !== 'pdf') return false;
      if (filter === 'docs' && ext !== 'docx' && ext !== 'doc' && ext !== 'txt') return false;
      if (filter === 'slides' && ext !== 'pptx' && ext !== 'ppt') return false;
      if (filter === 'images' && ext !== 'png' && ext !== 'jpg' && ext !== 'jpeg' && ext !== 'webp') return false;
      if (!q) return true;
      return (
        d.fileName.toLowerCase().includes(q) ||
        (d.fileType ?? '').toLowerCase().includes(q) ||
        d.summaryPreview.toLowerCase().includes(q)
      );
    });
  }, [documents, searchQuery, filter]);

  useEffect(() => {
    return () => {
      if (previewBlobUrl) URL.revokeObjectURL(previewBlobUrl);
    };
  }, [previewBlobUrl]);

  const closePreview = () => {
    if (previewBlobUrl) {
      URL.revokeObjectURL(previewBlobUrl);
      setPreviewBlobUrl(null);
    }
    setPreviewDoc(null);
    setPreviewPages([]);
    setPreviewPageIdx(0);
    setPreviewError(null);
  };

  const openPreview = async (doc: StudyDocument) => {
    setPreviewDoc(doc);
    setPreviewPages([]);
    setPreviewPageIdx(0);
    setPreviewError(null);
    setPreviewLoading(true);
    const ext = getFileExtLabel(doc).toLowerCase();
    const canInlinePreview = ext === 'pdf' || ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp';
    setPreviewTab(canInlinePreview ? 'original' : 'text');

    try {
      const content = await api.getDocumentContent(doc.documentId);
      setPreviewPages(content.pages);
      setPreviewHasRaw(content.hasRawFile);

      if (content.hasRawFile && canInlinePreview) {
        const blobUrl = await api.fetchDocumentBlobUrl(doc.documentId);
        setPreviewBlobUrl(blobUrl);
      } else {
        setPreviewTab('text');
      }
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'Unable to load preview for this document.');
      setPreviewTab('text');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleFiles = async (fileList: FileList | File[]) => {
    if (!user) return;
    const rawFiles = Array.from(fileList);
    const validFiles: File[] = [];
    const rejected: UploadItem[] = [];

    for (const f of rawFiles) {
      const dot = f.name.lastIndexOf('.');
      const ext = dot >= 0 ? f.name.slice(dot).toLowerCase() : '';
      if (!SUPPORTED_EXT_SET.has(ext)) {
        rejected.push({
          name: f.name,
          progress: 0,
          stageLabel: 'Unsupported format',
          stageStep: 1,
          status: 'error',
          message: 'Allowed: PDF, DOCX, DOC, TXT, PPTX, PPT, PNG, JPG, JPEG, WEBP.',
        });
      } else if (f.size === 0) {
        rejected.push({
          name: f.name,
          progress: 0,
          stageLabel: 'Empty file',
          stageStep: 1,
          status: 'error',
          message: 'This file is empty (0 bytes).',
        });
      } else if (f.size > 30 * 1024 * 1024) {
        rejected.push({
          name: f.name,
          progress: 0,
          stageLabel: 'Too large',
          stageStep: 1,
          status: 'error',
          message: 'File exceeds the 30 MB size limit.',
        });
      } else {
        validFiles.push(f);
      }
    }

    const activeItems: UploadItem[] = validFiles.map((f) => ({
      name: f.name,
      progress: 8,
      stageLabel: 'File received',
      stageStep: 1,
      status: 'processing',
      message: 'Receiving file and validating format...',
    }));
    setUploads([...activeItems, ...rejected]);

    for (let i = 0; i < validFiles.length; i++) {
      const file = validFiles[i];
      const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
      const likelyOcr = ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp';

      try {
        const res = await api.uploadDocument(file, (pct) => {
          const step = pct < 25 ? 1 : pct < 50 ? 2 : pct < 75 ? 3 : 4;
          setUploads((prev) =>
            prev.map((item, idx) =>
              idx === i
                ? {
                    ...item,
                    progress: Math.max(item.progress, pct),
                    stageStep: step,
                    stageLabel:
                      pct < 25
                        ? 'File received'
                        : pct < 50
                          ? 'Text extraction'
                          : pct < 75
                            ? likelyOcr
                              ? 'OCR processing'
                              : 'Scanning & OCR check'
                            : 'AI indexing',
                    message:
                      pct < 40
                        ? 'Streaming file to JARVIS ingestion pipeline...'
                        : pct < 80
                          ? likelyOcr
                            ? 'Running optical character recognition...'
                            : 'Extracting selectable text and running OCR on scanned pages...'
                          : 'Generating 768-dim vector embeddings and indexing chunks...',
                  }
                : item,
            ),
          );
        });

        if (res.duplicate) {
          setUploads((prev) =>
            prev.map((item, idx) =>
              idx === i
                ? {
                    ...item,
                    progress: 100,
                    stageStep: 5,
                    stageLabel: 'Already indexed',
                    status: 'duplicate',
                    message: res.message || 'Identical file already exists in your library.',
                  }
                : item,
            ),
          );
          continue;
        }

        if (user.emailVerified) {
          await saveStudyDocument(res.document);
        }

        if (res.document.status === 'failed') {
          setUploads((prev) =>
            prev.map((item, idx) =>
              idx === i
                ? {
                    ...item,
                    progress: 100,
                    stageStep: 3,
                    stageLabel: 'Processing failed',
                    status: 'error',
                    message: res.error || res.document.processingError || 'Processing failed.',
                  }
                : item,
            ),
          );
        } else {
          const ocrDone = res.document.ocrStatus === 'completed' || res.document.ocrStatus === 'partial';
          setUploads((prev) =>
            prev.map((item, idx) =>
              idx === i
                ? {
                    ...item,
                    progress: 100,
                    stageStep: 5,
                    stageLabel: ocrDone ? 'OCR ready for JARVIS' : 'Ready for JARVIS',
                    status: ocrDone ? 'ocr_done' : 'done',
                    message: res.truncatedChunks
                      ? `${res.message} (First ${res.document.chunkCount} chunks indexed.)`
                      : res.message,
                  }
                : item,
            ),
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Upload failed.';
        setUploads((prev) =>
          prev.map((item, idx) =>
            idx === i
              ? { ...item, progress: 100, stageStep: 1, stageLabel: 'Failed', status: 'error', message: msg }
              : item,
          ),
        );
      }
    }

    await onDocumentsChanged();
  };

  const handleRetry = async (doc: StudyDocument) => {
    setRetryingId(doc.documentId);
    setRetryStatusMap((prev) => ({
      ...prev,
      [doc.documentId]: { stage: 'Retrying pipeline', progress: 8 },
    }));

    const pollTimer = window.setInterval(() => {
      void api
        .getDocumentStatus(doc.documentId)
        .then((st) => {
          const stageKey = st.processingStage ?? st.processingStatus ?? 'retrying';
          setRetryStatusMap((prev) => ({
            ...prev,
            [doc.documentId]: {
              stage: STAGE_LABELS[stageKey] ?? 'Processing',
              progress: st.processingProgress ?? 20,
              detail: st.ocrMessage || st.errorMessage || st.processingError,
            },
          }));
        })
        .catch(() => {});
    }, 1500);

    try {
      const res = await api.retryDocument(doc.documentId);

      if (res.requiresReupload) {
        const msg =
          res.error ||
          'Original file is not stored on the server. Please re-upload this file to run automatic OCR and indexing.';
        if (user?.emailVerified) {
          await updateStudyDocumentRecord({
            ...doc,
            status: 'failed',
            ocrStatus: 'failed',
            processingStage: 'failed',
            processingProgress: 100,
            processingError: msg,
          });
        }
        setUploads((prev) => [
          {
            name: doc.fileName,
            progress: 100,
            stageStep: 1,
            stageLabel: 'Re-upload required',
            status: 'error',
            message: msg,
          },
          ...prev.slice(0, 4),
        ]);
        await onDocumentsChanged();
        return;
      }

      if (res.document) {
        if (user?.emailVerified) {
          await updateStudyDocumentRecord(res.document);
        }
        const ocrDone = res.document.ocrStatus === 'completed' || res.document.ocrStatus === 'partial';
        setUploads((prev) => [
          {
            name: doc.fileName,
            progress: 100,
            stageStep: res.document!.status === 'failed' ? 3 : 5,
            stageLabel:
              res.document!.status === 'failed'
                ? 'Retry failed'
                : ocrDone
                  ? 'OCR ready for JARVIS'
                  : 'Ready for JARVIS',
            status:
              res.document!.status === 'failed'
                ? 'error'
                : ocrDone
                  ? 'ocr_done'
                  : 'done',
            message: res.message || res.error || res.document!.processingError,
          },
          ...prev.slice(0, 4),
        ]);
      }
      await onDocumentsChanged();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Retry failed.';
      setUploads((prev) => [
        {
          name: doc.fileName,
          progress: 100,
          stageStep: 1,
          stageLabel: 'Retry failed',
          status: 'error',
          message: msg,
        },
        ...prev.slice(0, 4),
      ]);
    } finally {
      window.clearInterval(pollTimer);
      setRetryingId(null);
      setRetryStatusMap((prev) => {
        const next = { ...prev };
        delete next[doc.documentId];
        return next;
      });
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) {
      void handleFiles(e.dataTransfer.files);
    }
  };

  const handleDelete = async (docId: string) => {
    setDeletingId(docId);
    try {
      await api.deleteIndexedDocument(docId);
      if (user?.emailVerified) {
        await deleteStudyDocumentRecord(docId);
      }
      setConfirmDeleteId(null);
      if (previewDoc?.documentId === docId) closePreview();
      await onDocumentsChanged();
    } catch (err) {
      console.error('Failed to delete document:', err);
    } finally {
      setDeletingId(null);
    }
  };

  const currentPage = previewPages[previewPageIdx] ?? null;
  const previewUnit = previewDoc?.unitLabel === 'slide' ? 'Slide' : 'Page';
  const previewExt = previewDoc ? getFileExtLabel(previewDoc).toLowerCase() : '';
  const isImagePreview =
    previewExt === 'png' || previewExt === 'jpg' || previewExt === 'jpeg' || previewExt === 'webp';

  const filterChips: Array<{ id: DocFilter; label: string }> = [
    { id: 'all', label: `All (${documents.length})` },
    { id: 'ready', label: 'Ready' },
    { id: 'ocr', label: 'OCR' },
    { id: 'failed', label: 'Needs Action' },
    { id: 'pdf', label: 'PDF' },
    { id: 'docs', label: 'Docs' },
    { id: 'slides', label: 'Slides' },
    { id: 'images', label: 'Images' },
  ];

  return (
    <div className="space-y-6">
      <HudSectionHeader
        eyebrow="Knowledge Ingestion Matrix"
        title="Document Library"
        subtitle="Upload PDFs, scanned PDFs, Word (.docx/.doc), PowerPoint (.pptx/.ppt), text (.txt), or images — automatic OCR and vector indexing engage automatically."
        action={
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#00E5FF]/70" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search files or formats..."
              className="hud-input w-full rounded-lg py-2 pr-3 pl-9 text-sm"
            />
          </div>
        }
      />

      {/* Holographic Drag & Drop Scanner Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`hud-scan-overlay relative rounded-2xl border-2 border-dashed p-8 text-center transition-all ${
          dragging
            ? 'border-[#00E5FF] bg-[#00E5FF]/10 shadow-[0_0_32px_rgba(0,229,255,0.22)]'
            : 'border-[#00E5FF]/32 bg-[#0B1B2A]/65 hover:border-[#00E5FF]/60'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_EXTENSIONS}
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              void handleFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl border border-[#00E5FF]/40 bg-[#00E5FF]/12 text-[#00E5FF] shadow-[0_0_20px_rgba(0,229,255,0.2)]">
          <Upload className="h-6 w-6" />
        </div>
        <h3 className="mt-4 font-display text-lg font-bold tracking-wide text-[#EAFBFF]">
          Deploy Study Materials Into Scanner
        </h3>
        <p className="mt-1.5 font-mono text-[11px] tracking-wider text-[#8BA8B8]">
          PDF · SCANNED PDF (AUTO-OCR) · DOCX · DOC · PPTX · PPT · TXT · PNG · JPG · WEBP · MAX 30 MB
        </p>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="hud-btn-primary mt-5 inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs tracking-widest uppercase"
        >
          <Upload className="h-4 w-4" />
          Select Files
        </button>

        {/* 5-Stage Holographic Processing Pipeline */}
        <div className="mt-7 grid grid-cols-2 gap-2 border-t border-[#00E5FF]/15 pt-5 sm:grid-cols-5">
          {PIPELINE_STAGES.map((st) => {
            const done = activeStageStep > st.step || activeStageStep === 5;
            const current = activeStageStep === st.step && uploads.some((u) => u.status === 'processing');
            return (
              <div
                key={st.code}
                className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                  current
                    ? 'border-[#00E5FF] bg-[#00E5FF]/14 shadow-[0_0_12px_rgba(0,229,255,0.2)]'
                    : done
                      ? 'border-[#00F5B0]/35 bg-[#00F5B0]/8'
                      : 'border-[#00E5FF]/15 bg-[#02070D]/50'
                }`}
              >
                <p
                  className={`font-mono text-[10px] font-bold ${
                    current ? 'text-[#00E5FF]' : done ? 'text-[#00F5B0]' : 'text-[#8BA8B8]/70'
                  }`}
                >
                  {st.code}
                </p>
                <p className="mt-0.5 truncate font-mono text-[9px] tracking-[0.12em] text-[#EAFBFF] uppercase">
                  {st.label}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Upload & OCR Processing Activity */}
      {uploads.length > 0 && (
        <HudPanel glow className="space-y-2.5 p-4">
          <div className="flex items-center justify-between">
            <p className="font-mono text-xs font-semibold tracking-[0.16em] text-[#9CEFFF] uppercase">
              Ingestion Stream
            </p>
            <button
              type="button"
              onClick={() => setUploads([])}
              className="font-mono text-[11px] text-[#8BA8B8] hover:text-[#00E5FF]"
            >
              Dismiss
            </button>
          </div>
          {uploads.map((item, idx) => (
            <div
              key={`${item.name}-${idx}`}
              className="space-y-1.5 border-t border-[#00E5FF]/12 pt-2.5 first:border-t-0 first:pt-0"
            >
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="truncate font-medium text-[#EAFBFF]">{item.name}</span>
                <span
                  className={`font-mono text-[11px] font-semibold uppercase ${
                    item.status === 'error'
                      ? 'text-[#FF5263]'
                      : item.status === 'duplicate'
                        ? 'text-[#FFC857]'
                        : item.status === 'done' || item.status === 'ocr_done'
                          ? 'text-[#00F5B0]'
                          : 'text-[#00E5FF]'
                  }`}
                >
                  {item.status === 'processing'
                    ? `${item.stageLabel} · ${item.progress}%`
                    : item.stageLabel}
                </span>
              </div>
              {item.status === 'processing' && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#02070D]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#168BFF] to-[#00E5FF] transition-all duration-300"
                    style={{ width: `${item.progress}%` }}
                  />
                </div>
              )}
              {item.message && <p className="text-xs text-[#8BA8B8]">{item.message}</p>}
            </div>
          ))}
        </HudPanel>
      )}

      {/* Format & Status Filter Tabs */}
      {documents.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {filterChips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setFilter(chip.id)}
              className={`rounded-lg border px-3 py-1.5 font-mono text-[11px] tracking-wider uppercase transition-all ${
                filter === chip.id
                  ? 'border-[#00E5FF]/60 bg-[#00E5FF]/15 text-[#EAFBFF] shadow-[0_0_12px_rgba(0,229,255,0.18)]'
                  : 'border-[#00E5FF]/15 bg-[#0B1B2A]/60 text-[#8BA8B8] hover:border-[#00E5FF]/35 hover:text-[#9CEFFF]'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      )}

      {/* Documents List */}
      {filteredDocs.length === 0 ? (
        <HudPanel className="flex flex-col items-center justify-center px-6 py-14 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#00E5FF]/25 bg-[#00E5FF]/8 text-[#00E5FF]">
            <FileText className="h-7 w-7" />
          </div>
          <h3 className="mt-4 font-display text-lg font-bold text-[#EAFBFF]">
            {searchQuery || filter !== 'all' ? 'No matching files in vault' : 'Knowledge Vault is Empty'}
          </h3>
          <p className="mt-1.5 max-w-md text-sm text-[#8BA8B8]">
            {searchQuery || filter !== 'all'
              ? 'Adjust your search query or clear the active filter.'
              : 'Upload lecture PDFs, scanned notes, Word docs, slides, or images to enable AI indexing.'}
          </p>
        </HudPanel>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filteredDocs.map((doc) => {
            const st = getStatusText(doc);
            const unitText = doc.unitLabel === 'slide' ? 'slides' : 'pages';
            const typeLabel = getFileExtLabel(doc);
            const activeRetry = retryStatusMap[doc.documentId];
            const needsRetry =
              doc.status === 'failed' ||
              doc.status === 'ocr_required' ||
              (doc.status === 'ready' && doc.chunkCount === 0);
            const missingOriginal = Boolean(
              doc.processingError && doc.processingError.toLowerCase().includes('re-upload'),
            );

            return (
              <HudPanel
                key={doc.documentId}
                hover
                corners
                className="flex flex-col justify-between p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#00E5FF]/30 bg-[#00E5FF]/10 text-[#00E5FF]">
                        <FileIconForDoc doc={doc} />
                      </span>
                      <div className="min-w-0">
                        <h3 className="truncate font-display text-sm font-bold tracking-wide text-[#EAFBFF]">
                          {doc.fileName}
                        </h3>
                        <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#8BA8B8]">
                          {typeLabel} · {doc.totalPages} {unitText} · {formatFileSize(doc.fileSizeBytes)} ·{' '}
                          {formatShortDate(doc.uploadedAt)}
                          {doc.status === 'ready' && doc.chunkCount > 0 ? ` · ${doc.chunkCount} chunks` : ''}
                        </p>
                      </div>
                    </div>
                  </div>

                  <p
                    className={`mt-3 font-mono text-[11px] font-semibold tracking-wider uppercase ${
                      activeRetry
                        ? 'text-[#00E5FF]'
                        : st.tone === 'failed'
                          ? 'text-[#FF5263]'
                          : st.tone === 'ocr'
                            ? 'text-[#9CEFFF]'
                            : st.tone === 'processing'
                              ? 'text-[#FFC857]'
                              : 'text-[#00F5B0]'
                    }`}
                  >
                    {activeRetry ? `${activeRetry.stage} · ${activeRetry.progress}%` : st.label}
                  </p>

                  {activeRetry && (
                    <div className="mt-2 space-y-1">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#02070D]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#168BFF] to-[#00E5FF] transition-all duration-300"
                          style={{ width: `${activeRetry.progress}%` }}
                        />
                      </div>
                      {activeRetry.detail && (
                        <p className="text-[11px] text-[#8BA8B8]">{activeRetry.detail}</p>
                      )}
                    </div>
                  )}

                  {!activeRetry && needsRetry ? (
                    <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-[#FFC857]/35 bg-[#FFC857]/8 p-3 text-xs text-[#FFC857]">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        {doc.processingError ||
                          'Automatic OCR has not completed for this file. Retry processing to extract and index it.'}
                      </span>
                    </div>
                  ) : !activeRetry ? (
                    <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#8BA8B8]">
                      {doc.summaryPreview || `${doc.chunkCount} searchable vector chunks indexed.`}
                    </p>
                  ) : null}
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#00E5FF]/14 pt-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {doc.status === 'ready' && (
                      <>
                        <button
                          type="button"
                          onClick={() => onSelectDocumentAction(doc.documentId, 'chat')}
                          className="inline-flex items-center gap-1 rounded-md border border-[#00E5FF]/35 bg-[#00E5FF]/12 px-2.5 py-1.5 font-mono text-[11px] font-medium text-[#9CEFFF] hover:bg-[#00E5FF]/22"
                        >
                          <MessageSquareText className="h-3.5 w-3.5" />
                          Ask
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectDocumentAction(doc.documentId, 'assistant')}
                          className="inline-flex items-center gap-1 rounded-md border border-[#00E5FF]/18 px-2 py-1.5 font-mono text-[11px] text-[#8BA8B8] hover:border-[#00E5FF]/40 hover:text-[#EAFBFF]"
                        >
                          <Cpu className="h-3.5 w-3.5" />
                          JARVIS
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectDocumentAction(doc.documentId, 'summarizer')}
                          className="inline-flex items-center gap-1 rounded-md border border-[#00E5FF]/18 px-2 py-1.5 font-mono text-[11px] text-[#8BA8B8] hover:border-[#00E5FF]/40 hover:text-[#EAFBFF]"
                        >
                          <BookOpen className="h-3.5 w-3.5" />
                          Summary
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectDocumentAction(doc.documentId, 'quiz')}
                          className="inline-flex items-center gap-1 rounded-md border border-[#00E5FF]/18 px-2 py-1.5 font-mono text-[11px] text-[#8BA8B8] hover:border-[#00E5FF]/40 hover:text-[#EAFBFF]"
                        >
                          <GraduationCap className="h-3.5 w-3.5" />
                          Quiz
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectDocumentAction(doc.documentId, 'flashcards')}
                          className="inline-flex items-center gap-1 rounded-md border border-[#00E5FF]/18 px-2 py-1.5 font-mono text-[11px] text-[#8BA8B8] hover:border-[#00E5FF]/40 hover:text-[#EAFBFF]"
                        >
                          <Layers className="h-3.5 w-3.5" />
                          Cards
                        </button>
                      </>
                    )}
                    {needsRetry && (
                      <>
                        {missingOriginal && (
                          <button
                            type="button"
                            onClick={() => inputRef.current?.click()}
                            className="hud-btn-primary inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs uppercase"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            Re-upload
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={retryingId === doc.documentId}
                          onClick={() => void handleRetry(doc)}
                          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium disabled:opacity-60 ${
                            missingOriginal ? 'hud-btn-secondary' : 'hud-btn-primary uppercase'
                          }`}
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${retryingId === doc.documentId ? 'animate-spin' : ''}`}
                          />
                          {retryingId === doc.documentId ? 'Processing...' : 'Retry'}
                        </button>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void openPreview(doc)}
                      aria-label="Preview document"
                      className="flex h-8 w-8 items-center justify-center rounded-md border border-transparent text-[#8BA8B8] hover:border-[#00E5FF]/30 hover:bg-[#00E5FF]/10 hover:text-[#00E5FF]"
                    >
                      <Eye className="h-4 w-4" />
                    </button>
                    {confirmDeleteId === doc.documentId ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={deletingId === doc.documentId}
                          onClick={() => void handleDelete(doc.documentId)}
                          className="rounded-md bg-[#FF5263] px-2 py-1 text-xs font-semibold text-white disabled:opacity-60"
                        >
                          {deletingId === doc.documentId ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            'Confirm'
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-md px-2 py-1 text-xs text-[#8BA8B8] hover:text-[#EAFBFF]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(doc.documentId)}
                        aria-label="Delete document"
                        className="flex h-8 w-8 items-center justify-center rounded-md text-[#8BA8B8] hover:bg-[#FF5263]/12 hover:text-[#FF5263]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </HudPanel>
            );
          })}
        </div>
      )}

      {/* Holographic Document Preview Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#02070D]/80 p-3 backdrop-blur-sm sm:p-6">
          <div className="hud-panel-glow flex h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#00E5FF]/20 px-5 py-4">
              <div className="min-w-0">
                <p className="font-mono text-[10px] tracking-[0.18em] text-[#00E5FF] uppercase">
                  Document Inspector
                </p>
                <h3 className="truncate font-display text-base font-bold text-[#EAFBFF] sm:text-lg">
                  {previewDoc.fileName}
                </h3>
                <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#8BA8B8]">
                  {getFileExtLabel(previewDoc)} · {previewDoc.totalPages}{' '}
                  {previewDoc.unitLabel === 'slide' ? 'slides' : 'pages'} · {previewDoc.chunkCount}{' '}
                  chunks
                  {previewDoc.ocrStatus === 'completed' ? ' · OCR COMPLETE' : ''}
                  {previewDoc.ocrStatus === 'partial' ? ' · PARTIAL OCR' : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {previewHasRaw && (previewExt === 'pdf' || isImagePreview) && (
                  <div className="flex rounded-lg border border-[#00E5FF]/22 bg-[#02070D]/70 p-0.5">
                    <button
                      type="button"
                      onClick={() => setPreviewTab('original')}
                      className={`rounded-md px-3 py-1 font-mono text-xs uppercase transition-colors ${
                        previewTab === 'original'
                          ? 'bg-[#00E5FF]/20 text-[#EAFBFF]'
                          : 'text-[#8BA8B8]'
                      }`}
                    >
                      Original
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewTab('text')}
                      className={`rounded-md px-3 py-1 font-mono text-xs uppercase transition-colors ${
                        previewTab === 'text'
                          ? 'bg-[#00E5FF]/20 text-[#EAFBFF]'
                          : 'text-[#8BA8B8]'
                      }`}
                    >
                      Extracted
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={closePreview}
                  aria-label="Close preview"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#00E5FF]/22 text-[#9CEFFF] hover:bg-[#00E5FF]/12"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto bg-[#02070D]/60 p-4 sm:p-5">
              {previewLoading ? (
                <div className="flex h-full items-center justify-center gap-2 font-mono text-sm text-[#9CEFFF]">
                  <Loader2 className="h-5 w-5 animate-spin text-[#00E5FF]" />
                  Decrypting document preview...
                </div>
              ) : previewError ? (
                <div className="rounded-xl border border-[#FFC857]/35 bg-[#FFC857]/10 p-5 text-sm text-[#FFC857]">
                  {previewError}
                </div>
              ) : previewTab === 'original' && previewBlobUrl ? (
                isImagePreview ? (
                  <div className="flex h-full items-center justify-center overflow-auto rounded-xl border border-[#00E5FF]/20 bg-[#061321] p-3">
                    <img
                      src={previewBlobUrl}
                      alt={previewDoc.fileName}
                      className="max-h-full max-w-full rounded-lg object-contain"
                    />
                  </div>
                ) : (
                  <iframe
                    src={previewBlobUrl}
                    title={previewDoc.fileName}
                    className="h-full w-full rounded-xl border border-[#00E5FF]/20 bg-white"
                  />
                )
              ) : previewPages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center text-sm text-[#8BA8B8]">
                  <p>No extracted text is available for this document yet.</p>
                </div>
              ) : (
                <div className="flex h-full flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#00E5FF]/20 bg-[#0B1B2A]/85 px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={previewPageIdx === 0}
                        onClick={() => setPreviewPageIdx((i) => Math.max(0, i - 1))}
                        className="flex h-8 w-8 items-center justify-center rounded-md border border-[#00E5FF]/25 text-[#9CEFFF] hover:bg-[#00E5FF]/12 disabled:opacity-35"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <span className="font-mono text-xs tabular-nums text-[#EAFBFF]">
                        {previewUnit} {currentPage?.pageNumber ?? previewPageIdx + 1} /{' '}
                        {previewPages.length}
                      </span>
                      <button
                        type="button"
                        disabled={previewPageIdx >= previewPages.length - 1}
                        onClick={() =>
                          setPreviewPageIdx((i) => Math.min(previewPages.length - 1, i + 1))
                        }
                        className="flex h-8 w-8 items-center justify-center rounded-md border border-[#00E5FF]/25 text-[#9CEFFF] hover:bg-[#00E5FF]/12 disabled:opacity-35"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                      {currentPage?.ocrUsed && (
                        <span className="ml-1 font-mono text-[10px] tracking-wider text-[#00E5FF] uppercase">
                          OCR Extracted
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          if (!currentPage) return;
                          if (await copyToClipboard(currentPage.text)) {
                            setCopiedPage(true);
                            setTimeout(() => setCopiedPage(false), 1500);
                          }
                        }}
                        className="hud-btn-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs"
                      >
                        {copiedPage ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        {copiedPage ? 'Copied' : 'Copy'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const all = previewPages
                            .map((p) => `--- ${previewUnit} ${p.pageNumber} ---\n${p.text}`)
                            .join('\n\n');
                          downloadTextFile(`${previewDoc.fileName}-extracted.txt`, all);
                        }}
                        className="hud-btn-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto whitespace-pre-wrap rounded-xl border border-[#00E5FF]/18 bg-[#061321] p-5 font-sans text-sm leading-relaxed text-[#EAFBFF]">
                    {currentPage?.text}
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-[#00E5FF]/20 px-5 py-3">
              <button
                type="button"
                onClick={closePreview}
                className="hud-btn-secondary rounded-lg px-4 py-2 text-xs font-medium uppercase"
              >
                Close
              </button>
              {previewDoc.status === 'ready' && (
                <button
                  type="button"
                  onClick={() => {
                    const id = previewDoc.documentId;
                    closePreview();
                    onSelectDocumentAction(id, 'chat');
                  }}
                  className="hud-btn-primary rounded-lg px-4 py-2 text-xs tracking-wider uppercase"
                >
                  Open in Smart Q&amp;A
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
