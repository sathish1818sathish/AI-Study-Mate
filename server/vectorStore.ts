import fs from 'fs';
import path from 'path';
import type { ExtractedPage, OcrStatus, SupportedFileType } from './documentExtractor.ts';
import { EMBEDDING_DIMENSION, EMBEDDING_MODEL } from './gemini.ts';

export type ProcessingStage =
  | 'uploaded'
  | 'uploading'
  | 'validating'
  | 'extracting'
  | 'ocr_processing'
  | 'chunking'
  | 'embedding'
  | 'indexing'
  | 'completed'
  | 'failed'
  | 'retrying';

export interface IndexedDocumentMeta {
  documentId: string;
  userId: string;
  fileName: string;
  fileType: SupportedFileType;
  mimeType: string;
  unitLabel: 'page' | 'slide';
  fileSizeBytes: number;
  totalPages: number;
  extractedPages: number;
  chunkCount: number;
  contentHash: string;
  status: 'ready' | 'processing' | 'failed';
  ocrStatus: OcrStatus;
  ocrMessage?: string;
  processingStage: ProcessingStage;
  processingProgress: number;
  processingError?: string;
  embeddingModel?: string;
  embeddingDimension?: number;
  summaryPreview: string;
  uploadedAt: string;
  processedAt?: string;
  updatedAt: string;
}

export interface VectorChunk {
  chunkId: string;
  documentId: string;
  userId: string;
  fileName: string;
  unitLabel: 'page' | 'slide';
  pageNumber: number;
  chunkIndex: number;
  text: string;
  embedding: number[];
  embeddingModel?: string;
  embeddingDimension?: number;
}

export interface SearchHit {
  chunk: VectorChunk;
  score: number;
}

interface StoreShape {
  embeddingModel?: string;
  embeddingDimension?: number;
  documents: Record<string, IndexedDocumentMeta>;
  chunks: VectorChunk[];
}

const BASE_DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.resolve(BASE_DATA_DIR, 'uploads');
const EXTRACTED_DIR = path.resolve(BASE_DATA_DIR, 'extracted');
const STORE_PATH = path.resolve(BASE_DATA_DIR, 'vectors.json');

function assertConfined(target: string, base: string): string {
  const resolved = path.resolve(target);
  if (!resolved.startsWith(base + path.sep)) {
    throw new Error('Resolved storage path escaped its intended directory.');
  }
  return resolved;
}

function safeDocId(documentId: string): string {
  if (!/^[a-zA-Z0-9_-]{3,128}$/.test(documentId)) {
    throw new Error('Invalid document identifier.');
  }
  return documentId;
}

function ensureDirs(): void {
  for (const dir of [BASE_DATA_DIR, UPLOADS_DIR, EXTRACTED_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

let memoryStore: StoreShape | null = null;

function ensureStore(): StoreShape {
  if (memoryStore) return memoryStore;
  ensureDirs();
  if (fs.existsSync(STORE_PATH)) {
    try {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as StoreShape;
      memoryStore = {
        embeddingModel: parsed.embeddingModel ?? EMBEDDING_MODEL,
        embeddingDimension: parsed.embeddingDimension ?? EMBEDDING_DIMENSION,
        documents: parsed.documents ?? {},
        chunks: Array.isArray(parsed.chunks) ? parsed.chunks : [],
      };
      return memoryStore;
    } catch {
      // Recover cleanly if corrupted
    }
  }
  memoryStore = {
    embeddingModel: EMBEDDING_MODEL,
    embeddingDimension: EMBEDDING_DIMENSION,
    documents: {},
    chunks: [],
  };
  return memoryStore;
}

function persistStore(store: StoreShape): void {
  ensureDirs();
  const tmpPath = assertConfined(
    path.resolve(BASE_DATA_DIR, `vectors.${process.pid}.${Date.now()}.tmp`),
    BASE_DATA_DIR,
  );
  fs.writeFileSync(tmpPath, JSON.stringify(store), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

// Raw uploaded file persistence for Preview & Retry
export function saveRawUpload(documentId: string, buffer: Buffer): void {
  ensureDirs();
  const filePath = assertConfined(path.resolve(UPLOADS_DIR, `${safeDocId(documentId)}.bin`), UPLOADS_DIR);
  fs.writeFileSync(filePath, buffer);
}

export function readRawUpload(documentId: string): Buffer | null {
  try {
    const filePath = assertConfined(path.resolve(UPLOADS_DIR, `${safeDocId(documentId)}.bin`), UPLOADS_DIR);
    if (!fs.existsSync(filePath)) return null;
    return fs.readFileSync(filePath);
  } catch {
    return null;
  }
}

export function getRawUploadPath(documentId: string): string | null {
  try {
    const filePath = assertConfined(path.resolve(UPLOADS_DIR, `${safeDocId(documentId)}.bin`), UPLOADS_DIR);
    return fs.existsSync(filePath) ? filePath : null;
  } catch {
    return null;
  }
}

export function saveExtractedPages(documentId: string, pages: ExtractedPage[]): void {
  ensureDirs();
  const filePath = assertConfined(
    path.resolve(EXTRACTED_DIR, `${safeDocId(documentId)}.json`),
    EXTRACTED_DIR,
  );
  fs.writeFileSync(filePath, JSON.stringify(pages), 'utf8');
}

export function readExtractedPages(documentId: string): ExtractedPage[] {
  try {
    const filePath = assertConfined(
      path.resolve(EXTRACTED_DIR, `${safeDocId(documentId)}.json`),
      EXTRACTED_DIR,
    );
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function chunkPages(
  documentId: string,
  userId: string,
  fileName: string,
  unitLabel: 'page' | 'slide',
  pages: ExtractedPage[],
  chunkSize = 900,
  overlap = 160,
): Array<Omit<VectorChunk, 'embedding'>> {
  const chunks: Array<Omit<VectorChunk, 'embedding'>> = [];
  let globalIdx = 0;

  for (const page of pages) {
    const text = page.text.trim();
    if (!text) continue;

    if (text.length <= chunkSize) {
      chunks.push({
        chunkId: `${documentId}_p${page.pageNumber}_c${globalIdx}`,
        documentId,
        userId,
        fileName,
        unitLabel,
        pageNumber: page.pageNumber,
        chunkIndex: globalIdx,
        text,
      });
      globalIdx++;
      continue;
    }

    let start = 0;
    while (start < text.length) {
      let end = Math.min(start + chunkSize, text.length);
      if (end < text.length) {
        const lastPeriod = text.lastIndexOf('. ', end);
        const lastNewline = text.lastIndexOf('\n', end);
        const breakAt = Math.max(lastPeriod, lastNewline);
        if (breakAt > start + chunkSize * 0.5) {
          end = breakAt + 1;
        }
      }
      const slice = text.slice(start, end).trim();
      if (slice.length >= 20) {
        chunks.push({
          chunkId: `${documentId}_p${page.pageNumber}_c${globalIdx}`,
          documentId,
          userId,
          fileName,
          unitLabel,
          pageNumber: page.pageNumber,
          chunkIndex: globalIdx,
          text: slice,
        });
        globalIdx++;
      }
      if (end >= text.length) break;
      start = Math.max(0, end - overlap);
    }
  }

  return chunks;
}

export function updateDocumentMeta(meta: IndexedDocumentMeta): void {
  const store = ensureStore();
  store.documents[`${meta.userId}::${meta.documentId}`] = meta;
  persistStore(store);
}

export function saveIndexedDocument(meta: IndexedDocumentMeta, newChunks: VectorChunk[]): void {
  if (newChunks.length === 0) {
    throw new Error('Vector database insertion failed: no document chunks were produced for indexing.');
  }

  for (let i = 0; i < newChunks.length; i++) {
    const chunk = newChunks[i];
    if (!Array.isArray(chunk.embedding) || chunk.embedding.length !== EMBEDDING_DIMENSION) {
      throw new Error(
        `Vector database insertion failed: embedding dimension mismatch on chunk ${i + 1} (expected ${EMBEDDING_DIMENSION}, received ${Array.isArray(chunk.embedding) ? chunk.embedding.length : 0}).`,
      );
    }
    for (let j = 0; j < chunk.embedding.length; j++) {
      if (typeof chunk.embedding[j] !== 'number' || !Number.isFinite(chunk.embedding[j])) {
        throw new Error(`Vector database insertion failed: non-numeric embedding value on chunk ${i + 1}.`);
      }
    }
  }

  const stampedChunks: VectorChunk[] = newChunks.map((c) => ({
    ...c,
    embeddingModel: EMBEDDING_MODEL,
    embeddingDimension: EMBEDDING_DIMENSION,
  }));

  const stampedMeta: IndexedDocumentMeta = {
    ...meta,
    chunkCount: stampedChunks.length,
    embeddingModel: EMBEDDING_MODEL,
    embeddingDimension: EMBEDDING_DIMENSION,
  };

  const store = ensureStore();
  store.embeddingModel = EMBEDDING_MODEL;
  store.embeddingDimension = EMBEDDING_DIMENSION;
  store.chunks = store.chunks.filter(
    (c) => !(c.userId === meta.userId && c.documentId === meta.documentId),
  );
  store.documents[`${meta.userId}::${meta.documentId}`] = stampedMeta;
  store.chunks.push(...stampedChunks);
  persistStore(store);
}

export function getIncompatibleDocumentIds(userId: string, documentIds?: string[]): string[] {
  const store = ensureStore();
  const filterSet = documentIds && documentIds.length > 0 ? new Set(documentIds) : null;
  const incompatible = new Set<string>();

  for (const chunk of store.chunks) {
    if (chunk.userId !== userId) continue;
    if (filterSet && !filterSet.has(chunk.documentId)) continue;
    const dim = Array.isArray(chunk.embedding) ? chunk.embedding.length : 0;
    if (
      dim !== EMBEDDING_DIMENSION ||
      (chunk.embeddingModel && chunk.embeddingModel !== EMBEDDING_MODEL)
    ) {
      incompatible.add(chunk.documentId);
    }
  }

  return Array.from(incompatible);
}

export function findDuplicateDocument(
  userId: string,
  contentHash: string,
): IndexedDocumentMeta | null {
  if (!contentHash) return null;
  const store = ensureStore();
  const match = Object.values(store.documents).find(
    (d) =>
      d.userId === userId &&
      d.contentHash === contentHash &&
      d.status === 'ready' &&
      d.chunkCount > 0 &&
      (d.embeddingDimension === undefined ? false : d.embeddingDimension === EMBEDDING_DIMENSION) &&
      (d.embeddingModel === undefined ? false : d.embeddingModel === EMBEDDING_MODEL),
  );
  return match ?? null;
}

export function listUserDocuments(userId: string): IndexedDocumentMeta[] {
  const store = ensureStore();
  return Object.values(store.documents)
    .filter((d) => d.userId === userId)
    .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}

export function getUserDocument(userId: string, documentId: string): IndexedDocumentMeta | null {
  const store = ensureStore();
  const doc = store.documents[`${userId}::${documentId}`];
  return doc && doc.userId === userId ? doc : null;
}

export function deleteUserDocument(userId: string, documentId: string): boolean {
  const store = ensureStore();
  const key = `${userId}::${documentId}`;
  const existed = Boolean(store.documents[key]);
  delete store.documents[key];
  const before = store.chunks.length;
  store.chunks = store.chunks.filter(
    (c) => !(c.userId === userId && c.documentId === documentId),
  );
  const removedChunks = before !== store.chunks.length;

  try {
    const rawPath = assertConfined(path.resolve(UPLOADS_DIR, `${safeDocId(documentId)}.bin`), UPLOADS_DIR);
    if (fs.existsSync(rawPath)) fs.unlinkSync(rawPath);
    const extPath = assertConfined(
      path.resolve(EXTRACTED_DIR, `${safeDocId(documentId)}.json`),
      EXTRACTED_DIR,
    );
    if (fs.existsSync(extPath)) fs.unlinkSync(extPath);
  } catch {
    // Ignore missing cleanup files
  }

  if (existed || removedChunks) {
    persistStore(store);
  }
  return existed || removedChunks;
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

function lexicalOverlapScore(query: string, text: string): number {
  const stop = new Set([
    'the', 'is', 'in', 'at', 'of', 'on', 'for', 'to', 'a', 'an', 'and', 'or', 'what', 'how',
    'why', 'when', 'where', 'explain', 'define', 'describe', 'about', 'with', 'this', 'that',
    'from', 'are', 'was', 'were', 'been', 'being', 'does', 'did', 'can', 'could', 'would',
    'should', 'into', 'give', 'tell', 'me', 'my', 'your',
  ]);
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !stop.has(t));
  if (tokens.length === 0) return 0;
  const hay = text.toLowerCase();
  let matched = 0;
  for (const tok of tokens) {
    if (hay.includes(tok)) matched++;
  }
  return matched / tokens.length;
}

export function searchUserChunks(options: {
  userId: string;
  queryText: string;
  queryEmbedding: number[];
  documentIds?: string[];
  topK?: number;
}): SearchHit[] {
  const store = ensureStore();
  const filterSet =
    options.documentIds && options.documentIds.length > 0
      ? new Set(options.documentIds)
      : null;

  const candidates = store.chunks.filter(
    (c) =>
      c.userId === options.userId &&
      (!filterSet || filterSet.has(c.documentId)) &&
      Array.isArray(c.embedding) &&
      c.embedding.length === options.queryEmbedding.length,
  );

  const scored = candidates.map((chunk) => {
    const sem = cosineSimilarity(options.queryEmbedding, chunk.embedding);
    const lex = lexicalOverlapScore(options.queryText, chunk.text);
    const score = sem * 0.85 + lex * 0.15;
    return { chunk, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, options.topK ?? 6);
}

export function getDocumentSampleChunks(options: {
  userId: string;
  documentId: string;
  limit?: number;
}): VectorChunk[] {
  const store = ensureStore();
  const chunks = store.chunks
    .filter((c) => c.userId === options.userId && c.documentId === options.documentId)
    .sort((a, b) => a.pageNumber - b.pageNumber || a.chunkIndex - b.chunkIndex);

  const max = options.limit ?? 10;
  if (chunks.length <= max) return chunks;
  const picked: VectorChunk[] = [];
  for (let i = 0; i < max; i++) {
    const idx = Math.floor((i * (chunks.length - 1)) / (max - 1));
    picked.push(chunks[idx]);
  }
  return picked;
}

export function getMultiDocumentSampleChunks(options: {
  userId: string;
  documentIds?: string[];
  limit?: number;
}): VectorChunk[] {
  const store = ensureStore();
  const filterSet =
    options.documentIds && options.documentIds.length > 0
      ? new Set(options.documentIds)
      : null;

  const chunks = store.chunks
    .filter((c) => c.userId === options.userId && (!filterSet || filterSet.has(c.documentId)))
    .sort((a, b) => a.documentId.localeCompare(b.documentId) || a.pageNumber - b.pageNumber || a.chunkIndex - b.chunkIndex);

  const max = options.limit ?? 12;
  if (chunks.length <= max) return chunks;
  const picked: VectorChunk[] = [];
  for (let i = 0; i < max; i++) {
    const idx = Math.floor((i * (chunks.length - 1)) / (max - 1));
    picked.push(chunks[idx]);
  }
  return picked;
}

export function listDocumentChunks(userId: string, documentId: string): Array<Omit<VectorChunk, 'embedding'>> {
  const store = ensureStore();
  return store.chunks
    .filter((c) => c.userId === userId && c.documentId === documentId)
    .sort((a, b) => a.pageNumber - b.pageNumber || a.chunkIndex - b.chunkIndex)
    .map(({ embedding: _emb, ...rest }) => rest);
}

export function getUserVectorStats(userId: string): {
  indexedDocuments: number;
  indexedChunks: number;
  totalPages: number;
} {
  const docs = listUserDocuments(userId);
  return {
    indexedDocuments: docs.length,
    indexedChunks: docs.reduce((sum, d) => sum + d.chunkCount, 0),
    totalPages: docs.reduce((sum, d) => sum + d.totalPages, 0),
  };
}
