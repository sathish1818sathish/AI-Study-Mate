import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { requireFirebaseAuth, type AuthedRequest } from './server/auth.ts';
import {
  EMBEDDING_DIMENSION,
  EMBEDDING_MODEL,
  embedQuery,
  embedTexts,
  FAST_TEXT_MODEL,
  formatGeminiError,
  generateStructuredJson,
  isGeminiConfigured,
} from './server/gemini.ts';
import {
  extractAnyDocument,
  isSupportedFilename,
  type SupportedFileType,
} from './server/documentExtractor.ts';
import {
  chunkPages,
  deleteUserDocument,
  findDuplicateDocument,
  getDocumentSampleChunks,
  getIncompatibleDocumentIds,
  getMultiDocumentSampleChunks,
  getRawUploadPath,
  getUserDocument,
  getUserVectorStats,
  listDocumentChunks,
  listUserDocuments,
  readExtractedPages,
  readRawUpload,
  saveExtractedPages,
  saveIndexedDocument,
  saveRawUpload,
  searchUserChunks,
  updateDocumentMeta,
  type IndexedDocumentMeta,
  type ProcessingStage,
  type VectorChunk,
} from './server/vectorStore.ts';
import {
  deleteStoredChatConversation,
  deleteStoredFlashcardSet,
  getStoredFlashcardSet,
  getStoredQuiz,
  listStoredChatHistory,
  listStoredFlashcards,
  listStoredFlashcardSets,
  listStoredQuizResults,
  listStoredQuizzes,
  saveStoredChatMessage,
  saveStoredFlashcardSetWithCards,
  saveStoredQuiz,
  saveStoredQuizResult,
  updateStoredFlashcardSet,
  type StoredFlashcard,
  type StoredFlashcardSet,
  type StoredQuizQuestion,
} from './server/studyStore.ts';
import { intelligenceRouter } from './server/intelligenceRoutes.ts';

const PORT = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === 'production';
const MAX_UPLOAD_BYTES = 30 * 1024 * 1024; // 30 MB
const MAX_CHUNKS_PER_DOC = 180;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!isSupportedFilename(file.originalname)) {
      cb(
        new Error(
          'Unsupported file format. Supported types: PDF, DOCX, DOC, TXT, PPTX, PPT, PNG, JPG, JPEG, WEBP.',
        ),
      );
      return;
    }
    cb(null, true);
  },
});

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

function isValidDocId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{3,128}$/.test(id);
}

function inferTypeFromExt(fileName: string): SupportedFileType {
  const ext = path.extname(fileName).toLowerCase().slice(1);
  if (ext === 'jpeg') return 'jpg';
  if (
    ext === 'pdf' ||
    ext === 'docx' ||
    ext === 'doc' ||
    ext === 'txt' ||
    ext === 'pptx' ||
    ext === 'ppt' ||
    ext === 'png' ||
    ext === 'jpg' ||
    ext === 'webp'
  ) {
    return ext;
  }
  return 'pdf';
}

const activeProcessingDocs = new Set<string>();

async function runDocumentPipeline(options: {
  userId: string;
  documentId: string;
  fileName: string;
  buffer: Buffer;
  contentHash: string;
  existingUploadedAt?: string;
  isRetry?: boolean;
}): Promise<{
  document: IndexedDocumentMeta;
  truncatedChunks: boolean;
}> {
  const { userId, documentId, fileName, buffer, contentHash, isRetry } = options;
  const uploadedAt = options.existingUploadedAt ?? new Date().toISOString();
  const lockKey = `${userId}::${documentId}`;

  if (activeProcessingDocs.has(lockKey)) {
    throw new Error('CONFLICT_ALREADY_PROCESSING');
  }
  activeProcessingDocs.add(lockKey);

  let latestOcrStatus: IndexedDocumentMeta['ocrStatus'] = 'not_needed';
  let latestOcrMessage: string | undefined;
  let latestFileType: SupportedFileType = inferTypeFromExt(fileName);
  let latestMimeType = 'application/octet-stream';
  let latestUnitLabel: 'page' | 'slide' =
    fileName.toLowerCase().endsWith('.ppt') || fileName.toLowerCase().endsWith('.pptx')
      ? 'slide'
      : 'page';
  let latestTotalPages = 0;
  let latestExtractedPages = 0;
  let latestSummaryPreview = '';

  const updateStage = (stage: ProcessingStage, progress: number, patch?: Partial<IndexedDocumentMeta>) => {
    if (patch?.fileType) latestFileType = patch.fileType;
    if (patch?.mimeType) latestMimeType = patch.mimeType;
    if (patch?.unitLabel) latestUnitLabel = patch.unitLabel;
    if (patch?.totalPages !== undefined) latestTotalPages = patch.totalPages;
    if (patch?.extractedPages !== undefined) latestExtractedPages = patch.extractedPages;
    if (patch?.ocrStatus) latestOcrStatus = patch.ocrStatus;
    if (patch?.ocrMessage !== undefined) latestOcrMessage = patch.ocrMessage;
    if (patch?.summaryPreview !== undefined) latestSummaryPreview = patch.summaryPreview;

    const meta: IndexedDocumentMeta = {
      documentId,
      userId,
      fileName,
      fileType: latestFileType,
      mimeType: latestMimeType,
      unitLabel: latestUnitLabel,
      fileSizeBytes: buffer.length,
      totalPages: latestTotalPages,
      extractedPages: latestExtractedPages,
      chunkCount: patch?.chunkCount ?? 0,
      contentHash,
      status: patch?.status ?? 'processing',
      ocrStatus: latestOcrStatus,
      ocrMessage: latestOcrMessage,
      processingStage: stage,
      processingProgress: progress,
      processingError: patch?.processingError,
      embeddingModel: patch?.embeddingModel ?? EMBEDDING_MODEL,
      embeddingDimension: patch?.embeddingDimension ?? EMBEDDING_DIMENSION,
      summaryPreview: latestSummaryPreview,
      uploadedAt,
      processedAt: patch?.processedAt,
      updatedAt: new Date().toISOString(),
    };
    updateDocumentMeta(meta);
    return meta;
  };

  try {
    updateStage(isRetry ? 'retrying' : 'uploaded', 5);
    updateStage('validating', 10);

    const extraction = await extractAnyDocument(fileName, buffer, (info) => {
      if (info.stage === 'validating') {
        updateStage('validating', 15);
      } else if (info.stage === 'extracting') {
        updateStage('extracting', 28, {
          totalPages: info.totalPages ?? latestTotalPages,
          extractedPages: info.extractedPages ?? latestExtractedPages,
        });
      } else if (info.stage === 'ocr_processing') {
        const totalTarget = Math.max(1, info.totalPages ?? 1);
        const done = info.extractedPages ?? 0;
        const ocrPct = Math.min(60, 35 + Math.round((done / totalTarget) * 25));
        updateStage('ocr_processing', ocrPct, {
          totalPages: info.totalPages ?? latestTotalPages,
          extractedPages: info.extractedPages ?? latestExtractedPages,
          ocrMessage: info.detail,
        });
      }
    });

    if (extraction.pages.length === 0) {
      const errorMsg =
        extraction.ocrMessage ||
        'No readable text could be extracted from this file. The document may be empty or contain unreadable scans.';
      const failedMeta = updateStage('failed', 100, {
        fileType: extraction.fileType,
        mimeType: extraction.mimeType,
        unitLabel: extraction.unitLabel,
        totalPages: extraction.totalPages,
        extractedPages: 0,
        chunkCount: 0,
        status: 'failed',
        ocrStatus: extraction.ocrStatus === 'not_needed' ? 'failed' : extraction.ocrStatus,
        ocrMessage: errorMsg,
        processingError: errorMsg,
        summaryPreview: '',
        processedAt: new Date().toISOString(),
      });
      saveExtractedPages(documentId, []);
      return { document: failedMeta, truncatedChunks: false };
    }

    saveExtractedPages(documentId, extraction.pages);

    updateStage('chunking', 66, {
      fileType: extraction.fileType,
      mimeType: extraction.mimeType,
      unitLabel: extraction.unitLabel,
      totalPages: extraction.totalPages,
      extractedPages: extraction.extractedPages,
      ocrStatus: extraction.ocrStatus,
      ocrMessage: extraction.ocrMessage,
      summaryPreview: extraction.previewText,
    });

    const rawChunks = chunkPages(
      documentId,
      userId,
      fileName,
      extraction.unitLabel,
      extraction.pages,
    );
    const boundedChunks = rawChunks.slice(0, MAX_CHUNKS_PER_DOC);
    if (boundedChunks.length === 0) {
      throw new Error('No meaningful text chunks could be created from the extracted content.');
    }

    updateStage('embedding', 74, {
      fileType: extraction.fileType,
      mimeType: extraction.mimeType,
      unitLabel: extraction.unitLabel,
      totalPages: extraction.totalPages,
      extractedPages: extraction.extractedPages,
      ocrStatus: extraction.ocrStatus,
      ocrMessage: extraction.ocrMessage,
      summaryPreview: extraction.previewText,
    });

    const embeddings = await embedTexts(
      boundedChunks.map((c) => c.text),
      (done, total) => {
        const pct = Math.min(90, 74 + Math.round((done / Math.max(1, total)) * 16));
        updateStage('embedding', pct);
      },
    );

    if (embeddings.length !== boundedChunks.length) {
      throw new Error(
        `Embedding response size mismatch from Gemini embedding service (expected ${boundedChunks.length}, received ${embeddings.length}).`,
      );
    }

    const vectorChunks: VectorChunk[] = boundedChunks.map((chunk, i) => ({
      ...chunk,
      embedding: embeddings[i],
      embeddingModel: EMBEDDING_MODEL,
      embeddingDimension: EMBEDDING_DIMENSION,
    }));

    updateStage('indexing', 94, {
      chunkCount: vectorChunks.length,
    });

    const processedAt = new Date().toISOString();
    const finalMeta: IndexedDocumentMeta = {
      documentId,
      userId,
      fileName,
      fileType: extraction.fileType,
      mimeType: extraction.mimeType,
      unitLabel: extraction.unitLabel,
      fileSizeBytes: buffer.length,
      totalPages: extraction.totalPages,
      extractedPages: extraction.extractedPages,
      chunkCount: vectorChunks.length,
      contentHash,
      status: 'ready',
      ocrStatus: extraction.ocrStatus,
      ocrMessage: extraction.ocrMessage,
      processingStage: 'completed',
      processingProgress: 100,
      embeddingModel: EMBEDDING_MODEL,
      embeddingDimension: EMBEDDING_DIMENSION,
      summaryPreview: extraction.previewText,
      uploadedAt,
      processedAt,
      updatedAt: processedAt,
    };

    saveIndexedDocument(finalMeta, vectorChunks);
    return {
      document: finalMeta,
      truncatedChunks: rawChunks.length > MAX_CHUNKS_PER_DOC,
    };
  } catch (err) {
    const formatted = formatGeminiError(err);
    const failedMeta = updateStage('failed', 100, {
      status: 'failed',
      // Preserve ocrStatus if OCR/extraction succeeded and a later step (embedding/indexing) failed
      ocrStatus: latestExtractedPages > 0 ? latestOcrStatus : 'failed',
      processingError: formatted.message,
      processedAt: new Date().toISOString(),
    });
    return { document: failedMeta, truncatedChunks: false };
  } finally {
    activeProcessingDocs.delete(lockKey);
  }
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'AI StudyMate API',
    aiConfigured: isGeminiConfigured(),
    embeddingModel: EMBEDDING_MODEL,
    embeddingDimension: EMBEDDING_DIMENSION,
    supportedFormats: ['pdf', 'docx', 'doc', 'txt', 'pptx', 'ppt', 'png', 'jpg', 'jpeg', 'webp'],
    timestamp: new Date().toISOString(),
  });
});

// Upload & automatically process any supported document (with automatic OCR for scans & images)
app.post(
  '/api/documents/upload',
  requireFirebaseAuth,
  (req: AuthedRequest, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        const message =
          err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
            ? 'File exceeds the 30 MB upload size limit.'
            : err instanceof Error
              ? err.message
              : 'Invalid file upload.';
        res.status(400).json({ error: message });
        return;
      }
      next();
    });
  },
  async (req: AuthedRequest, res) => {
    try {
      const userId = req.user!.uid;
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Please select a document to upload.' });
        return;
      }

      if (!file.buffer || file.buffer.length === 0) {
        res.status(400).json({ error: 'The uploaded file is empty (0 bytes).' });
        return;
      }

      const rawName = path.basename(file.originalname).replace(/[^\w.\-\s()]/g, '').trim();
      const fileName = (rawName || 'study-document.pdf').slice(0, 180);
      const contentHash = crypto.createHash('sha256').update(file.buffer).digest('hex');

      // Prevent duplicate indexing for identical file content
      const duplicate = findDuplicateDocument(userId, contentHash);
      if (duplicate) {
        res.status(200).json({
          document: duplicate,
          duplicate: true,
          message: `"${duplicate.fileName}" is already uploaded and indexed. Skipped duplicate indexing.`,
        });
        return;
      }

      const documentId = `doc_${crypto.randomBytes(10).toString('hex')}`;
      saveRawUpload(documentId, file.buffer);

      const { document, truncatedChunks } = await runDocumentPipeline({
        userId,
        documentId,
        fileName,
        buffer: file.buffer,
        contentHash,
      });

      const statusCode = document.status === 'failed' ? 422 : 201;
      res.status(statusCode).json({
        document,
        truncatedChunks,
        duplicate: false,
        error: document.status === 'failed' ? document.processingError : undefined,
        message:
          document.status === 'failed'
            ? document.processingError
            : document.ocrStatus === 'completed'
              ? `OCR completed and indexed ${document.extractedPages} ${document.unitLabel}${document.extractedPages === 1 ? '' : 's'}.`
              : document.ocrStatus === 'partial'
                ? document.ocrMessage
                : `Indexed ${document.extractedPages} ${document.unitLabel}${document.extractedPages === 1 ? '' : 's'} (${document.chunkCount} chunks).`,
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  },
);

// List indexed documents for current student
app.get('/api/documents', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const docs = listUserDocuments(req.user!.uid);
  res.json({ documents: docs });
});

// Get single document metadata
app.get('/api/documents/:documentId', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const documentId = String(req.params.documentId ?? '').trim();
  if (!isValidDocId(documentId)) {
    res.status(400).json({ error: 'Invalid document ID.' });
    return;
  }
  const doc = getUserDocument(req.user!.uid, documentId);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  res.json({ document: doc });
});

// Get document processing status
app.get('/api/documents/:documentId/status', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const documentId = String(req.params.documentId ?? '').trim();
  if (!isValidDocId(documentId)) {
    res.status(400).json({ error: 'Invalid document ID.' });
    return;
  }
  const doc = getUserDocument(req.user!.uid, documentId);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  res.json({
    documentId: doc.documentId,
    userId: doc.userId,
    fileName: doc.fileName,
    fileType: doc.fileType,
    status: doc.status,
    ocrStatus: doc.ocrStatus,
    ocrMessage: doc.ocrMessage,
    processingStage: doc.processingStage,
    processingStatus: doc.processingStage,
    processingProgress: doc.processingProgress,
    processingError: doc.processingError,
    errorMessage: doc.processingError,
    embeddingModel: doc.embeddingModel,
    embeddingDimension: doc.embeddingDimension,
    totalPages: doc.totalPages,
    extractedPages: doc.extractedPages,
    chunkCount: doc.chunkCount,
    indexedChunks: doc.chunkCount,
    uploadedAt: doc.uploadedAt,
    processedAt: doc.processedAt,
    hasRawFile: Boolean(getRawUploadPath(documentId)),
  });
});

// Get extracted page/slide content for preview modal
app.get('/api/documents/:documentId/content', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const documentId = String(req.params.documentId ?? '').trim();
  if (!isValidDocId(documentId)) {
    res.status(400).json({ error: 'Invalid document ID.' });
    return;
  }
  const doc = getUserDocument(req.user!.uid, documentId);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  const pages = readExtractedPages(documentId);
  const hasRawFile = Boolean(getRawUploadPath(documentId));
  res.json({
    document: doc,
    pages,
    hasRawFile,
  });
});

// Stream original uploaded file (PDF / image / office / txt) for authenticated preview
app.get('/api/documents/:documentId/file', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const documentId = String(req.params.documentId ?? '').trim();
  if (!isValidDocId(documentId)) {
    res.status(400).json({ error: 'Invalid document ID.' });
    return;
  }
  const doc = getUserDocument(req.user!.uid, documentId);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  const filePath = getRawUploadPath(documentId);
  if (!filePath) {
    res.status(404).json({ error: 'Original file preview is not stored for this document.' });
    return;
  }

  res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `inline; filename="${doc.fileName.replace(/"/g, '')}"`);
  fs.createReadStream(filePath).pipe(res);
});

// Process or retry document from stored raw upload
async function handleReprocess(req: AuthedRequest, res: express.Response) {
  const userId = req.user!.uid;
  const documentId = String(req.params.documentId ?? '').trim();
  if (!isValidDocId(documentId)) {
    res.status(400).json({ error: 'Invalid document ID.' });
    return;
  }
  const existing = getUserDocument(userId, documentId);
  if (!existing) {
    res.status(404).json({
      error:
        'The original uploaded file for this document is not stored on the server. Please re-upload the file to run automatic OCR and indexing.',
      requiresReupload: true,
    });
    return;
  }
  const buffer = readRawUpload(documentId);
  if (!buffer) {
    res.status(404).json({
      error:
        'Original file is not available for reprocessing. Please delete and re-upload this file to run OCR and indexing.',
      requiresReupload: true,
    });
    return;
  }

  if (activeProcessingDocs.has(`${userId}::${documentId}`)) {
    res.status(409).json({
      error: 'This document is already being processed. Please wait for the current run to finish.',
    });
    return;
  }

  let result;
  try {
    result = await runDocumentPipeline({
      userId,
      documentId,
      fileName: existing.fileName,
      buffer,
      contentHash: existing.contentHash,
      existingUploadedAt: existing.uploadedAt,
      isRetry: true,
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'CONFLICT_ALREADY_PROCESSING') {
      res.status(409).json({
        error: 'This document is already being processed. Please wait for the current run to finish.',
      });
      return;
    }
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
    return;
  }

  const { document, truncatedChunks } = result;
  res.status(document.status === 'failed' ? 422 : 200).json({
    document,
    truncatedChunks,
    error: document.status === 'failed' ? document.processingError : undefined,
    message:
      document.status === 'failed'
        ? document.processingError
        : document.ocrStatus === 'completed'
          ? 'Automatic OCR and indexing completed successfully.'
          : document.ocrStatus === 'partial'
            ? document.ocrMessage || 'Partial OCR and indexing completed.'
            : 'Document reprocessed and indexed successfully.',
  });
}

app.post('/api/documents/:documentId/process', requireFirebaseAuth, handleReprocess);
app.post('/api/documents/:documentId/retry', requireFirebaseAuth, handleReprocess);

// List extracted/indexed chunks for a document (without embeddings)
app.get('/api/documents/:documentId/chunks', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const documentId = String(req.params.documentId ?? '').trim();
  if (!isValidDocId(documentId)) {
    res.status(400).json({ error: 'Invalid document ID.' });
    return;
  }
  const doc = getUserDocument(req.user!.uid, documentId);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  const chunks = listDocumentChunks(req.user!.uid, documentId);
  res.json({
    documentId: doc.documentId,
    fileName: doc.fileName,
    chunkCount: chunks.length,
    chunks,
  });
});

// Delete document + vectors + extracted pages + raw upload
app.delete('/api/documents/:documentId', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const documentId = String(req.params.documentId ?? '').trim();
  if (!isValidDocId(documentId)) {
    res.status(400).json({ error: 'Invalid document ID.' });
    return;
  }
  const deleted = deleteUserDocument(req.user!.uid, documentId);
  res.json({ deleted, documentId });
});

// Helper to format verified context block preserving Page vs Slide labels
function buildContextBlock(chunks: VectorChunk[]): string {
  return chunks
    .map((c, idx) => {
      const label = c.unitLabel === 'slide' ? 'Slide' : 'Page';
      return `[Excerpt ${idx + 1}] File: "${c.fileName}" | ${label}: ${c.pageNumber}\n${c.text}`;
    })
    .join('\n\n---\n\n');
}

// RAG Document Q&A + General Academic JARVIS Assistant
const askSchema = z.object({
  question: z.string().trim().min(1).max(2000),
  documentIds: z.array(z.string().regex(/^[a-zA-Z0-9_-]{3,128}$/)).max(20).optional(),
  documentScope: z.enum(['auto', 'none', 'selected', 'all']).optional(),
  mode: z.enum(['assistant', 'qa']).optional(),
  conversationId: z.string().regex(/^[a-zA-Z0-9_-]{3,128}$/).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(2000),
      }),
    )
    .max(10)
    .optional(),
});

app.post('/api/chat/ask', requireFirebaseAuth, async (req: AuthedRequest, res) => {
  try {
    const parsed = askSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid question (1–2000 characters).' });
      return;
    }

    const userId = req.user!.uid;
    const { question, documentIds, documentScope = 'auto', mode = 'qa', history } = parsed.data;
    const conversationId = parsed.data.conversationId || `conv_${userId.slice(0, 8)}`;
    const readyDocs = listUserDocuments(userId).filter((d) => d.status === 'ready');
    const nowIso = new Date().toISOString();
    const historyBlock =
      history && history.length > 0
        ? history
            .map((m) => `${m.role === 'user' ? 'Student' : 'JARVIS'}: ${m.content}`)
            .join('\n')
        : 'None';

    const shouldUseGeneralMode =
      documentScope === 'none' ||
      (readyDocs.length === 0 && (!documentIds || documentIds.length === 0));

    if (shouldUseGeneralMode) {
      const general = await generateStructuredJson<{ answer: string }>({
        systemInstruction:
          'You are JARVIS, an intelligent university academic study assistant inside AI StudyMate. Answer the student’s academic question clearly, accurately, and concisely using structured Markdown headings, bullet points, formulas, or examples where helpful. Do NOT fabricate document names or page citations.',
        prompt: `Recent Conversation:\n${historyBlock}\n\nStudent Question: ${question}`,
        schema: {
          type: 'object',
          properties: {
            answer: { type: 'string' },
          },
          required: ['answer'],
        },
        model: FAST_TEXT_MODEL,
        timeoutMs: 22000,
      });

      saveStoredChatMessage({
        messageId: `msg_${crypto.randomBytes(8).toString('hex')}`,
        conversationId,
        userId,
        role: 'user',
        content: question,
        documentIds: [],
        citations: [],
        foundInDocuments: false,
        createdAt: nowIso,
      });
      saveStoredChatMessage({
        messageId: `msg_${crypto.randomBytes(8).toString('hex')}`,
        conversationId,
        userId,
        role: 'assistant',
        content: general.answer,
        documentIds: [],
        citations: [],
        foundInDocuments: false,
        createdAt: new Date(Date.now() + 1).toISOString(),
      });

      res.json({
        conversationId,
        answer: general.answer,
        foundInDocuments: false,
        answerMode: 'general',
        citations: [],
      });
      return;
    }

    let effectiveDocIds: string[] | undefined = undefined;
    if (documentIds && documentIds.length > 0) {
      const readySet = new Set(readyDocs.map((d) => d.documentId));
      const matched = documentIds.filter((id) => readySet.has(id));
      if (matched.length === 0) {
        res.status(404).json({
          error:
            'The selected document is not indexed on the server yet. Please open Documents and retry processing or re-upload the file.',
          foundInDocuments: false,
        });
        return;
      }
      effectiveDocIds = matched;
    } else if (readyDocs.length === 0) {
      res.status(400).json({
        error:
          'You do not have any indexed documents yet. Upload and index a document or switch to General AI mode.',
        foundInDocuments: false,
      });
      return;
    }

    const incompatibleIds = getIncompatibleDocumentIds(userId, effectiveDocIds);
    const queryEmbedding = await embedQuery(question);
    const hits = searchUserChunks({
      userId,
      queryText: question,
      queryEmbedding,
      documentIds: effectiveDocIds,
      topK: 6,
    });

    const strongHits = hits.filter((h) => h.score >= 0.22);

    if (strongHits.length === 0) {
      // In Assistant mode when searching across all docs without explicit doc lock, answer as general AI transparently
      if (mode === 'assistant' && !effectiveDocIds && incompatibleIds.length === 0) {
        const fallbackGeneral = await generateStructuredJson<{ answer: string }>({
          systemInstruction:
            'You are JARVIS, a university study assistant. The student’s uploaded documents did not contain matching excerpts for this specific question. Answer accurately using general academic knowledge, and do NOT invent any document citations.',
          prompt: `Recent Conversation:\n${historyBlock}\n\nStudent Question: ${question}`,
          schema: {
            type: 'object',
            properties: { answer: { type: 'string' } },
            required: ['answer'],
          },
          model: FAST_TEXT_MODEL,
          timeoutMs: 22000,
        });

        saveStoredChatMessage({
          messageId: `msg_${crypto.randomBytes(8).toString('hex')}`,
          conversationId,
          userId,
          role: 'user',
          content: question,
          documentIds: [],
          citations: [],
          foundInDocuments: false,
          createdAt: nowIso,
        });
        saveStoredChatMessage({
          messageId: `msg_${crypto.randomBytes(8).toString('hex')}`,
          conversationId,
          userId,
          role: 'assistant',
          content: fallbackGeneral.answer,
          documentIds: [],
          citations: [],
          foundInDocuments: false,
          createdAt: new Date(Date.now() + 1).toISOString(),
        });

        res.json({
          conversationId,
          answer: fallbackGeneral.answer,
          foundInDocuments: false,
          answerMode: 'general',
          citations: [],
        });
        return;
      }

      const answerText =
        incompatibleIds.length > 0
          ? 'Some selected documents require re-indexing with the current embedding model before Q&A can search them. Please open Documents and click Retry Processing (or re-upload the file).'
          : 'I could not find relevant information for that question in your selected documents. Try switching to General AI mode, selecting all documents, or rephrasing your question.';

      saveStoredChatMessage({
        messageId: `msg_${crypto.randomBytes(8).toString('hex')}`,
        conversationId,
        userId,
        role: 'user',
        content: question,
        documentIds: effectiveDocIds ?? [],
        citations: [],
        foundInDocuments: true,
        createdAt: nowIso,
      });
      saveStoredChatMessage({
        messageId: `msg_${crypto.randomBytes(8).toString('hex')}`,
        conversationId,
        userId,
        role: 'assistant',
        content: answerText,
        documentIds: effectiveDocIds ?? [],
        citations: [],
        foundInDocuments: false,
        createdAt: new Date(Date.now() + 1).toISOString(),
      });

      res.json({
        conversationId,
        answer: answerText,
        foundInDocuments: false,
        answerMode: 'document',
        citations: [],
        reindexRequired: incompatibleIds.length > 0,
      });
      return;
    }

    const contextChunks = strongHits.map((h) => h.chunk);

    const result = await generateStructuredJson<{
      answer: string;
      foundInDocuments: boolean;
      usedExcerptNumbers: number[];
    }>({
      systemInstruction:
        'You are AI StudyMate (JARVIS), a grounded academic tutor. Answer the student ONLY using the provided numbered document excerpts (which come from PDFs, scanned OCR documents, Word files, slides, text notes, or images). Do NOT fabricate facts outside the excerpts. Cite relevant excerpt numbers inline like [1], [2]. If the excerpts do not actually contain the answer to the student question, set foundInDocuments to false and clearly explain that the requested information was not found in the selected documents. Keep formatting clean with Markdown headings, bullet points, or bold definitions where helpful.',
      prompt: `Recent Conversation:\n${historyBlock}\n\nDocument Excerpts:\n${buildContextBlock(
        contextChunks,
      )}\n\nStudent Question: ${question}`,
      schema: {
        type: 'object',
        properties: {
          answer: { type: 'string' },
          foundInDocuments: { type: 'boolean' },
          usedExcerptNumbers: {
            type: 'array',
            items: { type: 'integer' },
            description: '1-based excerpt numbers directly supporting the answer.',
          },
        },
        required: ['answer', 'foundInDocuments', 'usedExcerptNumbers'],
      },
      model: FAST_TEXT_MODEL,
      timeoutMs: 22000,
    });

    const seenKeys = new Set<string>();
    const citations: Array<{
      documentId: string;
      fileName: string;
      pageNumber: number;
      unitLabel?: 'page' | 'slide';
      snippet: string;
    }> = [];

    if (result.foundInDocuments) {
      const nums = result.usedExcerptNumbers.length > 0 ? result.usedExcerptNumbers : [1];
      for (const n of nums) {
        const chunk = contextChunks[n - 1];
        if (!chunk) continue;
        const key = `${chunk.documentId}:${chunk.pageNumber}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        citations.push({
          documentId: chunk.documentId,
          fileName: chunk.fileName,
          pageNumber: chunk.pageNumber,
          unitLabel: chunk.unitLabel ?? 'page',
          snippet: chunk.text.slice(0, 220).trim(),
        });
        if (citations.length >= 6) break;
      }
    }

    saveStoredChatMessage({
      messageId: `msg_${crypto.randomBytes(8).toString('hex')}`,
      conversationId,
      userId,
      role: 'user',
      content: question,
      documentIds: effectiveDocIds ?? [],
      citations: [],
      foundInDocuments: true,
      createdAt: nowIso,
    });
    saveStoredChatMessage({
      messageId: `msg_${crypto.randomBytes(8).toString('hex')}`,
      conversationId,
      userId,
      role: 'assistant',
      content: result.answer,
      documentIds: effectiveDocIds ?? [],
      citations,
      foundInDocuments: result.foundInDocuments,
      createdAt: new Date(Date.now() + 1).toISOString(),
    });

    res.json({
      conversationId,
      answer: result.answer,
      foundInDocuments: result.foundInDocuments,
      answerMode: 'document',
      citations,
    });
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

// Chat History
app.get('/api/chat/history', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const conversationId =
    typeof req.query.conversationId === 'string' && req.query.conversationId.trim()
      ? req.query.conversationId.trim()
      : undefined;
  const messages = listStoredChatHistory(req.user!.uid, conversationId);
  res.json({ messages });
});

app.delete('/api/chat/history/:conversationId', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const conversationId = String(req.params.conversationId ?? '').trim();
  if (!conversationId || conversationId.length > 128) {
    res.status(400).json({ error: 'Invalid conversation ID.' });
    return;
  }
  const removed = deleteStoredChatConversation(req.user!.uid, conversationId);
  res.json({ deleted: removed > 0, removed, conversationId });
});

// Concept Explanation
const explainSchema = z.object({
  topic: z.string().trim().min(2).max(200),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']),
  documentId: z.string().regex(/^[a-zA-Z0-9_-]{3,128}$/).optional(),
});

app.post('/api/ai/explain', requireFirebaseAuth, async (req: AuthedRequest, res) => {
  try {
    const parsed = explainSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid topic and difficulty level.' });
      return;
    }
    const userId = req.user!.uid;
    const { topic, difficulty, documentId } = parsed.data;

    let contextChunks: VectorChunk[] = [];
    const queryEmbedding = await embedQuery(topic);
    const hits = searchUserChunks({
      userId,
      queryText: topic,
      queryEmbedding,
      documentIds: documentId ? [documentId] : undefined,
      topK: 5,
    });
    contextChunks = hits.filter((h) => h.score >= 0.22).map((h) => h.chunk);

    const hasDocContext = contextChunks.length > 0;
    const result = await generateStructuredJson<{
      title: string;
      overview: string;
      simpleExample: string;
      definitions: Array<{ term: string; definition: string }>;
      keyPoints: string[];
      realWorldApplications: string[];
    }>({
      systemInstruction: `You are an expert university professor explaining academic concepts at the ${difficulty} level. ${
        hasDocContext
          ? 'Ground your explanation in the student’s uploaded document excerpts whenever relevant and clearly emphasize definitions and exam-ready takeaways.'
          : 'No matching excerpt was found in the student’s uploaded documents, so provide a clear, accurate academic explanation of the topic.'
      }`,
      prompt: `Topic: ${topic}\nDifficulty: ${difficulty}\n${
        hasDocContext ? `\nUploaded Document Excerpts:\n${buildContextBlock(contextChunks)}` : ''
      }`,
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          overview: { type: 'string' },
          simpleExample: { type: 'string' },
          definitions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                term: { type: 'string' },
                definition: { type: 'string' },
              },
              required: ['term', 'definition'],
            },
          },
          keyPoints: { type: 'array', items: { type: 'string' } },
          realWorldApplications: { type: 'array', items: { type: 'string' } },
        },
        required: [
          'title',
          'overview',
          'simpleExample',
          'definitions',
          'keyPoints',
          'realWorldApplications',
        ],
      },
      thinkingLevel: 'low',
    });

    const citations = contextChunks.slice(0, 4).map((c) => ({
      documentId: c.documentId,
      fileName: c.fileName,
      pageNumber: c.pageNumber,
      unitLabel: c.unitLabel ?? 'page',
    }));

    res.json({
      ...result,
      groundedInDocuments: hasDocContext,
      citations,
    });
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

// Topic Summarizer
const summarizeSchema = z.object({
  documentId: z.string().regex(/^[a-zA-Z0-9_-]{3,128}$/),
  topic: z.string().trim().max(200).optional(),
  mode: z.enum(['short', 'detailed', 'revision_notes']),
});

app.post('/api/ai/summarize', requireFirebaseAuth, async (req: AuthedRequest, res) => {
  try {
    const parsed = summarizeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please select a valid document and summary mode.' });
      return;
    }
    const userId = req.user!.uid;
    const { documentId, topic, mode } = parsed.data;
    const doc = getUserDocument(userId, documentId);
    if (!doc || doc.status !== 'ready') {
      res.status(404).json({ error: 'Indexed document not found. Please wait for indexing to finish.' });
      return;
    }

    let contextChunks: VectorChunk[];
    if (topic && topic.trim().length >= 2) {
      const emb = await embedQuery(topic);
      const hits = searchUserChunks({
        userId,
        queryText: topic,
        queryEmbedding: emb,
        documentIds: [documentId],
        topK: 7,
      });
      contextChunks =
        hits.length > 0
          ? hits.map((h) => h.chunk)
          : getDocumentSampleChunks({ userId, documentId, limit: 7 });
    } else {
      contextChunks = getDocumentSampleChunks({ userId, documentId, limit: 8 });
    }

    const modeGuide =
      mode === 'short'
        ? 'Produce a concise high-yield overview in 1–2 short paragraphs.'
        : mode === 'detailed'
          ? 'Produce a thorough, structured academic summary covering main arguments, processes, and conclusions.'
          : 'Produce exam-focused revision notes with crisp takeaways, formulas/rules if present, and memory hooks.';

    const result = await generateStructuredJson<{
      title: string;
      summary: string;
      importantPoints: string[];
      definitions: Array<{ term: string; definition: string }>;
      revisionNotes: string[];
    }>({
      systemInstruction: `You are an academic study note writer. Summarize ONLY what is supported by the provided excerpts from "${doc.fileName}". ${modeGuide}`,
      prompt: `${topic ? `Focus Topic: ${topic}\n\n` : ''}Document Excerpts:\n${buildContextBlock(
        contextChunks,
      )}`,
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          summary: { type: 'string' },
          importantPoints: { type: 'array', items: { type: 'string' } },
          definitions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                term: { type: 'string' },
                definition: { type: 'string' },
              },
              required: ['term', 'definition'],
            },
          },
          revisionNotes: { type: 'array', items: { type: 'string' } },
        },
        required: ['title', 'summary', 'importantPoints', 'definitions', 'revisionNotes'],
      },
      thinkingLevel: 'low',
    });

    const uniquePages = Array.from(new Set(contextChunks.map((c) => c.pageNumber))).sort(
      (a, b) => a - b,
    );

    res.json({
      ...result,
      documentName: doc.fileName,
      pagesReferenced: uniquePages,
      mode,
    });
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

// Quiz Generator (shared handler for /api/quiz/generate and /api/ai/quiz/generate)
const quizGenSchema = z.object({
  documentId: z.string().regex(/^(all|[a-zA-Z0-9_-]{3,128})$/),
  topic: z.string().trim().max(200).optional(),
  questionCount: z.number().int().min(3).max(20),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']),
  quizType: z.enum(['mcq', 'true_false', 'short_answer', 'mixed']),
});

function normalizeQuizQuestions(
  raw: Array<{
    type: 'mcq' | 'true_false' | 'short_answer';
    question: string;
    options: string[];
    correctAnswer: string;
    explanation: string;
    topic: string;
    pageRef: number;
    documentName?: string;
  }>,
  fallbackQuizType: 'mcq' | 'true_false' | 'short_answer' | 'mixed',
  fallbackDocName: string,
): StoredQuizQuestion[] {
  const valid: StoredQuizQuestion[] = [];
  for (const q of raw) {
    const questionText = (q.question ?? '').trim();
    const explanation = (q.explanation ?? '').trim() || 'Grounded in your uploaded study material.';
    const topicLabel = (q.topic ?? '').trim() || 'General';
    const pageRef = Math.max(1, Number.isFinite(q.pageRef) ? Math.round(q.pageRef) : 1);
    const type = fallbackQuizType === 'mixed' ? q.type : fallbackQuizType;

    if (!questionText || !(q.correctAnswer ?? '').trim()) continue;

    if (type === 'true_false') {
      const normalized = /^t/i.test(q.correctAnswer.trim()) ? 'True' : 'False';
      valid.push({
        id: `q_${valid.length + 1}`,
        type: 'true_false',
        question: questionText,
        options: ['True', 'False'],
        correctAnswer: normalized,
        explanation,
        topic: topicLabel,
        pageRef,
        documentName: (q.documentName ?? '').trim() || fallbackDocName,
      });
    } else if (type === 'short_answer') {
      valid.push({
        id: `q_${valid.length + 1}`,
        type: 'short_answer',
        question: questionText,
        options: [],
        correctAnswer: q.correctAnswer.trim(),
        explanation,
        topic: topicLabel,
        pageRef,
        documentName: (q.documentName ?? '').trim() || fallbackDocName,
      });
    } else {
      const seen = new Set<string>();
      const cleanedOptions: string[] = [];
      for (const opt of q.options ?? []) {
        const t = String(opt ?? '').trim();
        if (!t) continue;
        const lower = t.toLowerCase();
        if (seen.has(lower)) continue;
        seen.add(lower);
        cleanedOptions.push(t);
      }
      const correctRaw = q.correctAnswer.trim();
      let matchedAnswer = cleanedOptions.find(
        (o) => o.toLowerCase() === correctRaw.toLowerCase(),
      );
      if (!matchedAnswer && cleanedOptions.length >= 2) {
        matchedAnswer = cleanedOptions[0];
      }
      if (!matchedAnswer || cleanedOptions.length < 2) continue;
      valid.push({
        id: `q_${valid.length + 1}`,
        type: 'mcq',
        question: questionText,
        options: cleanedOptions.slice(0, 4),
        correctAnswer: matchedAnswer,
        explanation,
        topic: topicLabel,
        pageRef,
        documentName: (q.documentName ?? '').trim() || fallbackDocName,
      });
    }
  }
  return valid;
}

async function handleQuizGenerate(req: AuthedRequest, res: express.Response) {
  try {
    const parsed = quizGenSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid quiz configuration parameters.' });
      return;
    }
    const userId = req.user!.uid;
    const { documentId, topic, questionCount, difficulty, quizType } = parsed.data;
    const isAllDocs = documentId === 'all';

    let documentName = 'All Uploaded Documents';
    let targetDocIds: string[] | undefined = undefined;

    if (isAllDocs) {
      const readyDocs = listUserDocuments(userId).filter((d) => d.status === 'ready');
      if (readyDocs.length === 0) {
        res.status(404).json({
          error: 'No indexed documents found. Please upload and index a document first.',
        });
        return;
      }
      targetDocIds = readyDocs.map((d) => d.documentId);
      documentName =
        readyDocs.length === 1 ? readyDocs[0].fileName : `All Documents (${readyDocs.length})`;
    } else {
      const doc = getUserDocument(userId, documentId);
      if (!doc || doc.status !== 'ready') {
        res.status(404).json({
          error: 'Selected document is not indexed on the server yet. Please retry processing or re-upload it.',
        });
        return;
      }
      targetDocIds = [documentId];
      documentName = doc.fileName;
    }

    const incompatibleIds = getIncompatibleDocumentIds(userId, targetDocIds);
    const sampleLimit = questionCount >= 15 ? 12 : 10;

    let chunks: VectorChunk[];
    if (topic && topic.trim().length >= 2) {
      const emb = await embedQuery(topic);
      const hits = searchUserChunks({
        userId,
        queryText: topic,
        queryEmbedding: emb,
        documentIds: targetDocIds,
        topK: sampleLimit,
      });
      chunks =
        hits.length > 0
          ? hits.map((h) => h.chunk)
          : isAllDocs
            ? getMultiDocumentSampleChunks({ userId, documentIds: targetDocIds, limit: sampleLimit })
            : getDocumentSampleChunks({ userId, documentId, limit: sampleLimit });
    } else {
      chunks = isAllDocs
        ? getMultiDocumentSampleChunks({ userId, documentIds: targetDocIds, limit: sampleLimit })
        : getDocumentSampleChunks({ userId, documentId, limit: sampleLimit });
    }

    if (chunks.length === 0) {
      res.status(404).json({
        error:
          incompatibleIds.length > 0
            ? 'Selected documents need to be re-indexed before generating a quiz.'
            : 'No readable content chunks were found for quiz generation.',
      });
      return;
    }

    const typeInstruction =
      quizType === 'mcq'
        ? 'Every question must have type "mcq" with exactly 4 distinct options.'
        : quizType === 'true_false'
          ? 'Every question must have type "true_false" with options ["True", "False"].'
          : quizType === 'short_answer'
            ? 'Every question must have type "short_answer" with options [] and a concise model answer in correctAnswer.'
            : 'Include a balanced mix of "mcq" (4 distinct options), "true_false" (["True", "False"]), and "short_answer" (options []).';

    const generated = await generateStructuredJson<{
      quizTitle: string;
      questions: Array<{
        type: 'mcq' | 'true_false' | 'short_answer';
        question: string;
        options: string[];
        correctAnswer: string;
        explanation: string;
        topic: string;
        pageRef: number;
        documentName: string;
      }>;
    }>({
      systemInstruction: `You are an academic assessment creator. Generate exactly ${questionCount} ${difficulty}-level quiz questions based strictly on the provided excerpts from "${documentName}". ${typeInstruction} Make sure correctAnswer EXACTLY matches one of the options for mcq and true_false questions. Assign a concise topic label (2-4 words), the exact source pageRef, and the source documentName from the excerpt.`,
      prompt: `${topic ? `Focus Topic: ${topic}\n\n` : ''}Document Excerpts:\n${buildContextBlock(
        chunks,
      )}`,
      schema: {
        type: 'object',
        properties: {
          quizTitle: { type: 'string' },
          questions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                type: { type: 'string', enum: ['mcq', 'true_false', 'short_answer'] },
                question: { type: 'string' },
                options: { type: 'array', items: { type: 'string' } },
                correctAnswer: { type: 'string' },
                explanation: { type: 'string' },
                topic: { type: 'string' },
                pageRef: { type: 'integer' },
                documentName: { type: 'string' },
              },
              required: [
                'type',
                'question',
                'options',
                'correctAnswer',
                'explanation',
                'topic',
                'pageRef',
                'documentName',
              ],
            },
          },
        },
        required: ['quizTitle', 'questions'],
      },
      thinkingLevel: 'low',
    });

    const normalizedQuestions = normalizeQuizQuestions(
      generated.questions ?? [],
      quizType,
      documentName,
    ).slice(0, questionCount);

    if (normalizedQuestions.length === 0) {
      res.status(502).json({
        error: 'Could not generate valid quiz questions from the selected content. Please try again.',
      });
      return;
    }

    const quizId = `quiz_${crypto.randomBytes(8).toString('hex')}`;
    const storedQuiz = {
      quizId,
      userId,
      documentId,
      documentName,
      topic: topic?.trim() || generated.quizTitle || 'General Review',
      difficulty,
      quizType,
      questionCount: normalizedQuestions.length,
      questions: normalizedQuestions,
      createdAt: new Date().toISOString(),
    };

    saveStoredQuiz(storedQuiz);

    res.json({
      quizId: storedQuiz.quizId,
      documentId: storedQuiz.documentId,
      documentName: storedQuiz.documentName,
      topic: storedQuiz.topic,
      difficulty: storedQuiz.difficulty,
      quizType: storedQuiz.quizType,
      questionCount: storedQuiz.questionCount,
      questions: storedQuiz.questions,
      createdAt: storedQuiz.createdAt,
    });
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
}

app.post('/api/quiz/generate', requireFirebaseAuth, handleQuizGenerate);
app.post('/api/ai/quiz/generate', requireFirebaseAuth, handleQuizGenerate);

// Quiz History (must come BEFORE /api/quiz/:quizId)
app.get('/api/quiz/history', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.uid;
  res.json({
    quizzes: listStoredQuizzes(userId),
    results: listStoredQuizResults(userId),
  });
});

// Quiz Detail
app.get('/api/quiz/:quizId', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const quizId = String(req.params.quizId ?? '').trim();
  if (!isValidDocId(quizId)) {
    res.status(400).json({ error: 'Invalid quiz ID.' });
    return;
  }
  const quiz = getStoredQuiz(req.user!.uid, quizId);
  if (!quiz) {
    res.status(404).json({ error: 'Quiz not found.' });
    return;
  }
  res.json({ quiz });
});

// Quiz Evaluation / Submit
const quizSubmitSchema = z.object({
  quizId: z.string().min(2).max(128),
  documentId: z.string().max(128).optional(),
  documentName: z.string().max(240).optional(),
  topic: z.string().max(240).optional(),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']).optional(),
  questions: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        type: z.enum(['mcq', 'true_false', 'short_answer']),
        question: z.string().max(1000),
        correctAnswer: z.string().max(1000),
        explanation: z.string().max(1500),
        topic: z.string().max(120),
        pageRef: z.number().int().min(1).optional(),
      }),
    )
    .min(1)
    .max(20),
  answers: z.record(z.string(), z.string().max(1500)),
});

app.post('/api/quiz/submit', requireFirebaseAuth, async (req: AuthedRequest, res) => {
  try {
    const parsed = quizSubmitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid quiz submission payload.' });
      return;
    }

    const userId = req.user!.uid;
    const { quizId, questions, answers } = parsed.data;
    const storedQuiz = getStoredQuiz(userId, quizId);
    const shortAnswersToGrade = questions.filter(
      (q) => q.type === 'short_answer' && (answers[q.id] ?? '').trim().length > 0,
    );

    const shortGradeMap = new Map<string, { isCorrect: boolean; feedback: string }>();
    if (shortAnswersToGrade.length > 0) {
      const graded = await generateStructuredJson<{
        grades: Array<{ id: string; isCorrect: boolean; feedback: string }>;
      }>({
        systemInstruction:
          'You are a fair college teaching assistant grading short-answer quiz responses. Mark isCorrect true if the student answer captures the core concept accurately, even with different wording. Provide brief, constructive feedback (1-2 sentences).',
        prompt: JSON.stringify(
          shortAnswersToGrade.map((q) => ({
            id: q.id,
            question: q.question,
            modelAnswer: q.correctAnswer,
            studentAnswer: answers[q.id] ?? '',
          })),
        ),
        schema: {
          type: 'object',
          properties: {
            grades: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  isCorrect: { type: 'boolean' },
                  feedback: { type: 'string' },
                },
                required: ['id', 'isCorrect', 'feedback'],
              },
            },
          },
          required: ['grades'],
        },
        thinkingLevel: 'minimal',
      });
      for (const g of graded.grades) {
        shortGradeMap.set(g.id, { isCorrect: g.isCorrect, feedback: g.feedback });
      }
    }

    let correctCount = 0;
    const topicBuckets = new Map<string, { correct: number; total: number }>();

    const evaluatedAnswers = questions.map((q) => {
      const studentAnswer = (answers[q.id] ?? '').trim();
      let isCorrect = false;
      let feedback = q.explanation;

      if (q.type === 'short_answer') {
        const sg = shortGradeMap.get(q.id);
        isCorrect = sg?.isCorrect ?? false;
        feedback = sg?.feedback || (studentAnswer ? q.explanation : 'No answer provided.');
      } else {
        isCorrect = studentAnswer.toLowerCase() === q.correctAnswer.trim().toLowerCase();
      }

      if (isCorrect) correctCount++;

      const key = q.topic || 'General';
      const bucket = topicBuckets.get(key) ?? { correct: 0, total: 0 };
      bucket.total += 1;
      if (isCorrect) bucket.correct += 1;
      topicBuckets.set(key, bucket);

      return {
        questionId: q.id,
        question: q.question,
        topic: key,
        studentAnswer,
        correctAnswer: q.correctAnswer,
        isCorrect,
        explanation: feedback,
        pageRef: q.pageRef ?? 1,
      };
    });

    const totalQuestions = questions.length;
    const scorePercent = Math.round((correctCount / totalQuestions) * 100);
    const weakTopics = Array.from(topicBuckets.entries())
      .filter(([, b]) => b.correct / b.total < 0.7)
      .map(([topic]) => topic);

    const resultId = `res_${crypto.randomBytes(8).toString('hex')}`;
    saveStoredQuizResult({
      resultId,
      userId,
      quizId,
      documentId: parsed.data.documentId ?? storedQuiz?.documentId ?? 'all',
      documentName: parsed.data.documentName ?? storedQuiz?.documentName ?? 'Study Documents',
      topic: parsed.data.topic ?? storedQuiz?.topic ?? 'Quiz Review',
      difficulty: parsed.data.difficulty ?? storedQuiz?.difficulty ?? 'intermediate',
      totalQuestions,
      correctAnswers: correctCount,
      scorePercent,
      weakTopics,
      evaluatedAnswers,
      completedAt: new Date().toISOString(),
    });

    res.json({
      resultId,
      totalQuestions,
      correctAnswers: correctCount,
      scorePercent,
      weakTopics,
      evaluatedAnswers,
    });
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

// Flashcard Generator
const flashcardGenSchema = z.object({
  documentId: z.string().regex(/^(all|[a-zA-Z0-9_-]{3,128})$/),
  topic: z.string().trim().max(200).optional(),
  cardCount: z.number().int().min(4).max(20),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']).optional(),
});

app.post('/api/ai/flashcards/generate', requireFirebaseAuth, async (req: AuthedRequest, res) => {
  try {
    const parsed = flashcardGenSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid flashcard request parameters.' });
      return;
    }

    const userId = req.user!.uid;
    const { documentId, topic, cardCount } = parsed.data;
    const difficulty = parsed.data.difficulty ?? 'intermediate';
    const isAllDocs = documentId === 'all';

    let documentName = 'All Uploaded Documents';
    let targetDocIds: string[] | undefined = undefined;

    if (isAllDocs) {
      const readyDocs = listUserDocuments(userId).filter((d) => d.status === 'ready');
      if (readyDocs.length === 0) {
        res.status(404).json({
          error: 'No indexed documents found. Please upload and index a document first.',
        });
        return;
      }
      targetDocIds = readyDocs.map((d) => d.documentId);
      documentName =
        readyDocs.length === 1 ? readyDocs[0].fileName : `All Documents (${readyDocs.length})`;
    } else {
      const doc = getUserDocument(userId, documentId);
      if (!doc || doc.status !== 'ready') {
        res.status(404).json({
          error: 'Selected document is not indexed on the server yet. Please retry processing or re-upload it.',
        });
        return;
      }
      targetDocIds = [documentId];
      documentName = doc.fileName;
    }

    const sampleLimit = cardCount >= 15 ? 12 : 10;
    let chunks: VectorChunk[];
    if (topic && topic.trim().length >= 2) {
      const emb = await embedQuery(topic);
      const hits = searchUserChunks({
        userId,
        queryText: topic,
        queryEmbedding: emb,
        documentIds: targetDocIds,
        topK: sampleLimit,
      });
      chunks =
        hits.length > 0
          ? hits.map((h) => h.chunk)
          : isAllDocs
            ? getMultiDocumentSampleChunks({ userId, documentIds: targetDocIds, limit: sampleLimit })
            : getDocumentSampleChunks({ userId, documentId, limit: sampleLimit });
    } else {
      chunks = isAllDocs
        ? getMultiDocumentSampleChunks({ userId, documentIds: targetDocIds, limit: sampleLimit })
        : getDocumentSampleChunks({ userId, documentId, limit: sampleLimit });
    }

    if (chunks.length === 0) {
      res.status(404).json({
        error: 'No readable content chunks were found for flashcard generation.',
      });
      return;
    }

    const generated = await generateStructuredJson<{
      setTitle: string;
      cards: Array<{
        front: string;
        back: string;
        explanation: string;
        topic: string;
        pageRef: number;
        documentName: string;
      }>;
    }>({
      systemInstruction: `Generate exactly ${cardCount} high-yield ${difficulty}-level academic flashcards from the provided excerpts of "${documentName}". Keep the front concise (a clear question, term, or prompt), the back crisp and easy to memorize (1–2 sentences), and provide a short supporting explanation (1–2 sentences) giving extra context or memory intuition. Include the exact topic label, pageRef, and source documentName from the excerpt.`,
      prompt: `${topic ? `Focus Topic: ${topic}\n\n` : ''}Document Excerpts:\n${buildContextBlock(
        chunks,
      )}`,
      schema: {
        type: 'object',
        properties: {
          setTitle: { type: 'string' },
          cards: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                front: { type: 'string' },
                back: { type: 'string' },
                explanation: { type: 'string' },
                topic: { type: 'string' },
                pageRef: { type: 'integer' },
                documentName: { type: 'string' },
              },
              required: ['front', 'back', 'explanation', 'topic', 'pageRef', 'documentName'],
            },
          },
        },
        required: ['setTitle', 'cards'],
      },
      thinkingLevel: 'low',
    });

    const validCards = (generated.cards ?? []).filter(
      (c) => (c.front ?? '').trim().length > 0 && (c.back ?? '').trim().length > 0,
    );
    if (validCards.length === 0) {
      res.status(502).json({
        error: 'Could not generate valid flashcards from the selected content. Please try again.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const setId = `set_${crypto.randomBytes(8).toString('hex')}`;
    const setTitle =
      topic?.trim() ||
      generated.setTitle?.trim() ||
      `${documentName.replace(/\.[^.]+$/, '')} Flashcards`;

    const storedSet: StoredFlashcardSet = {
      setId,
      userId,
      title: setTitle.slice(0, 120),
      documentId,
      documentName,
      topic: topic?.trim() || setTitle.slice(0, 120),
      difficulty,
      cardCount: validCards.length,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const storedCards: StoredFlashcard[] = validCards.slice(0, cardCount).map((c) => ({
      cardId: `card_${crypto.randomBytes(8).toString('hex')}`,
      setId,
      userId,
      documentId,
      documentName: (c.documentName ?? '').trim() || documentName,
      topic: (c.topic ?? '').trim() || storedSet.topic,
      difficulty,
      front: c.front.trim(),
      back: c.back.trim(),
      explanation: (c.explanation ?? '').trim(),
      pageRef: Math.max(1, Number.isFinite(c.pageRef) ? Math.round(c.pageRef) : 1),
      isLearned: false,
      isDifficult: false,
      isFavorite: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    }));
    storedSet.cardCount = storedCards.length;

    saveStoredFlashcardSetWithCards(storedSet, storedCards);

    res.json({
      set: storedSet,
      documentId,
      documentName,
      difficulty,
      cards: storedCards,
    });
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

// Flashcard Sets & Cards CRUD
app.get('/api/flashcards', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.uid;
  const setId =
    typeof req.query.setId === 'string' && req.query.setId.trim()
      ? req.query.setId.trim()
      : undefined;
  res.json({
    sets: listStoredFlashcardSets(userId),
    cards: listStoredFlashcards(userId, setId),
  });
});

app.get('/api/flashcards/:setId', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const setId = String(req.params.setId ?? '').trim();
  if (!isValidDocId(setId)) {
    res.status(400).json({ error: 'Invalid flashcard set ID.' });
    return;
  }
  const set = getStoredFlashcardSet(req.user!.uid, setId);
  if (!set) {
    res.status(404).json({ error: 'Flashcard set not found.' });
    return;
  }
  res.json({
    set,
    cards: listStoredFlashcards(req.user!.uid, setId),
  });
});

const updateSetSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  lastStudiedAt: z.string().max(64).optional(),
});

app.put('/api/flashcards/:setId', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const setId = String(req.params.setId ?? '').trim();
  if (!isValidDocId(setId)) {
    res.status(400).json({ error: 'Invalid flashcard set ID.' });
    return;
  }
  const parsed = updateSetSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid flashcard set update payload.' });
    return;
  }
  const updated = updateStoredFlashcardSet(req.user!.uid, setId, parsed.data);
  if (!updated) {
    res.status(404).json({ error: 'Flashcard set not found.' });
    return;
  }
  res.json({ set: updated });
});

app.delete('/api/flashcards/:setId', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const setId = String(req.params.setId ?? '').trim();
  if (!isValidDocId(setId)) {
    res.status(400).json({ error: 'Invalid flashcard set ID.' });
    return;
  }
  const deleted = deleteStoredFlashcardSet(req.user!.uid, setId);
  if (!deleted) {
    res.status(404).json({ error: 'Flashcard set not found.' });
    return;
  }
  res.json({ deleted: true, setId });
});

// Student vector library progress endpoint
app.get('/api/progress', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const stats = getUserVectorStats(req.user!.uid);
  res.json({
    ...stats,
    aiConfigured: isGeminiConfigured(),
  });
});

// JARVIS Learning Intelligence API (all 8 advanced learning features)
app.use('/api/intelligence', intelligenceRouter);

// Error handler for API routes
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

async function startServer() {
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.resolve(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AI StudyMate server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start AI StudyMate server:', err);
  process.exit(1);
});
