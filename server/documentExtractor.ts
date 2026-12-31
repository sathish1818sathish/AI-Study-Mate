import path from 'path';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import WordExtractor from 'word-extractor';
import { extractText, getDocumentProxy } from 'unpdf';
import { PDFDocument } from 'pdf-lib';
import { generateMultimodalStructuredJson } from './gemini.ts';

export type SupportedFileType =
  | 'pdf'
  | 'docx'
  | 'doc'
  | 'txt'
  | 'pptx'
  | 'ppt'
  | 'png'
  | 'jpg'
  | 'webp';

export type OcrStatus = 'not_needed' | 'completed' | 'partial' | 'failed';

export interface ExtractedPage {
  pageNumber: number;
  text: string;
  ocrUsed?: boolean;
}

export interface DocumentExtractionResult {
  fileType: SupportedFileType;
  mimeType: string;
  unitLabel: 'page' | 'slide';
  totalPages: number;
  extractedPages: number;
  pages: ExtractedPage[];
  ocrStatus: OcrStatus;
  ocrMessage?: string;
  previewText: string;
}

const MIME_BY_TYPE: Record<SupportedFileType, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  txt: 'text/plain',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppt: 'application/vnd.ms-powerpoint',
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
};

const ALLOWED_EXTENSIONS = new Set([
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

export function isSupportedFilename(originalName: string): boolean {
  const ext = path.extname(originalName).toLowerCase();
  return ALLOWED_EXTENSIONS.has(ext);
}

function isZipBuffer(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05);
}

function isOle2Buffer(buf: Buffer): boolean {
  return (
    buf.length >= 8 &&
    buf[0] === 0xd0 &&
    buf[1] === 0xcf &&
    buf[2] === 0x11 &&
    buf[3] === 0xe0 &&
    buf[4] === 0xa1 &&
    buf[5] === 0xb1 &&
    buf[6] === 0x1a &&
    buf[7] === 0xe1
  );
}

function isPdfBuffer(buf: Buffer): boolean {
  if (buf.length < 5) return false;
  // Allow optional whitespace/BOM before %PDF-
  const head = buf.subarray(0, Math.min(1024, buf.length)).toString('ascii');
  return head.includes('%PDF-');
}

function isPngBuffer(buf: Buffer): boolean {
  return (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  );
}

function isJpegBuffer(buf: Buffer): boolean {
  return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

function isWebpBuffer(buf: Buffer): boolean {
  return (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

export function detectFileType(fileName: string, buffer: Buffer): SupportedFileType {
  const ext = path.extname(fileName).toLowerCase();

  if (isPdfBuffer(buffer)) return 'pdf';
  if (isPngBuffer(buffer)) return 'png';
  if (isJpegBuffer(buffer)) return 'jpg';
  if (isWebpBuffer(buffer)) return 'webp';

  if (isZipBuffer(buffer)) {
    if (ext === '.pptx') return 'pptx';
    if (ext === '.docx') return 'docx';
    throw new Error('Unsupported compressed archive. Please upload a .docx or .pptx file.');
  }

  if (isOle2Buffer(buffer)) {
    if (ext === '.ppt') return 'ppt';
    if (ext === '.doc') return 'doc';
    throw new Error('Unsupported binary office document. Please upload a .doc or .docx file.');
  }

  if (ext === '.txt') return 'txt';
  if (ext === '.doc') {
    // Some .doc files are actually RTF or plain text
    const sample = buffer.subarray(0, 200).toString('utf8');
    if (sample.startsWith('{\\rtf') || !buffer.subarray(0, 512).includes(0)) {
      return 'doc';
    }
  }

  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(
      'Unsupported file format. Supported formats: PDF, DOCX, DOC, TXT, PPTX, PPT, PNG, JPG, JPEG, WEBP.',
    );
  }

  throw new Error(
    `The file content does not match a valid ${ext.toUpperCase().slice(1)} document. The file may be corrupted or renamed.`,
  );
}

function cleanText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function paginateLongText(raw: string, charsPerPage = 2400): ExtractedPage[] {
  const cleaned = cleanText(raw);
  if (!cleaned) return [];
  if (cleaned.length <= charsPerPage) {
    return [{ pageNumber: 1, text: cleaned }];
  }

  const paragraphs = cleaned.split(/\n{2,}/);
  const pages: ExtractedPage[] = [];
  let current = '';

  for (const para of paragraphs) {
    if (current && current.length + para.length + 2 > charsPerPage) {
      pages.push({ pageNumber: pages.length + 1, text: current.trim() });
      current = para;
    } else {
      current = current ? `${current}\n\n${para}` : para;
    }
  }
  if (current.trim()) {
    pages.push({ pageNumber: pages.length + 1, text: current.trim() });
  }
  return pages;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, n) => String.fromCharCode(parseInt(n, 16)));
}

function htmlToReadableText(html: string): string {
  return cleanText(
    html
      .replace(/<\/tr>/gi, '\n')
      .replace(/<\/(td|th)>/gi, ' | ')
      .replace(/<\/(p|div|li|h[1-6]|blockquote)>/gi, '\n\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/\|\s*\n/g, '\n'),
  );
}

export interface ExtractionStageInfo {
  stage: 'validating' | 'extracting' | 'ocr_processing';
  totalPages?: number;
  extractedPages?: number;
  detail?: string;
}

async function runOcrOnMiniPdf(
  pdfBytes: Uint8Array,
  originalPageNumbers: number[],
): Promise<ExtractedPage[]> {
  const base64Data = Buffer.from(pdfBytes).toString('base64');
  const pageListStr = originalPageNumbers.join(', ');
  const ocrResult = await generateMultimodalStructuredJson<{
    pages: Array<{ pageNumber: number; text: string }>;
  }>({
    systemInstruction:
      'You are an accurate academic OCR transcription engine. Transcribe ALL readable text verbatim from every page of the attached PDF document, including scanned images, headings, tables, bullet points, footnotes, and mathematical formulas. Return one entry per page in order (1-based index within the attached document). Do NOT summarize or omit content. If a page is truly blank with no readable text, return an empty string for that page.',
    mediaType: 'document',
    mimeType: 'application/pdf',
    base64Data,
    prompt: `Transcribe all verbatim text from the ${originalPageNumbers.length} attached page(s), which correspond to original document page number(s): ${pageListStr}. Return JSON { pages: [{ pageNumber, text }] } with ${originalPageNumbers.length} items in order.`,
    schema: {
      type: 'object',
      properties: {
        pages: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              pageNumber: { type: 'integer' },
              text: { type: 'string' },
            },
            required: ['pageNumber', 'text'],
          },
        },
      },
      required: ['pages'],
    },
    thinkingLevel: 'low',
  });

  const returned = Array.isArray(ocrResult?.pages) ? ocrResult.pages : [];
  const mapped: ExtractedPage[] = [];

  for (let i = 0; i < originalPageNumbers.length; i++) {
    const targetPageNum = originalPageNumbers[i];
    const exactMatch = returned.find((p) => Math.round(p.pageNumber) === targetPageNum);
    const localMatch =
      returned.length === originalPageNumbers.length ? returned[i] : returned.find((p) => Math.round(p.pageNumber) === i + 1);
    const candidate = exactMatch ?? localMatch;
    const text = cleanText(candidate?.text ?? '');
    if (text.length > 0) {
      mapped.push({
        pageNumber: targetPageNum,
        text,
        ocrUsed: true,
      });
    }
  }

  return mapped;
}

async function runOcrOnImage(buffer: Buffer, mimeType: string): Promise<ExtractedPage[]> {
  if (buffer.length > 15 * 1024 * 1024) {
    throw new Error('Image exceeds the 15 MB OCR limit. Please upload a smaller image.');
  }
  const ocrResult = await generateMultimodalStructuredJson<{
    extractedText: string;
    hasText: boolean;
  }>({
    systemInstruction:
      'You are an accurate academic OCR engine. Transcribe ALL readable text from the image verbatim—including printed text, handwritten notes, slide bullets, labels inside diagrams, tables, and equations. Preserve layout structure cleanly using line breaks. Do NOT summarize or invent text that is not visible in the image.',
    mediaType: 'image',
    mimeType,
    base64Data: buffer.toString('base64'),
    prompt: 'Extract all visible text from this image accurately. Set hasText to false if no readable text exists.',
    schema: {
      type: 'object',
      properties: {
        extractedText: { type: 'string' },
        hasText: { type: 'boolean' },
      },
      required: ['extractedText', 'hasText'],
    },
    thinkingLevel: 'low',
  });

  const text = cleanText(ocrResult.extractedText ?? '');
  if (!ocrResult.hasText || text.length < 3) {
    return [];
  }
  return [{ pageNumber: 1, text, ocrUsed: true }];
}

async function runOcrOnPdfPages(
  buffer: Buffer,
  targetPageNumbers: number[],
  totalPages: number,
  onProgress?: (completedCount: number, totalTarget: number, currentPages: number[]) => void,
): Promise<{ pages: ExtractedPage[]; failedPages: number[]; fatalError?: string }> {
  if (buffer.length > 25 * 1024 * 1024) {
    throw new Error(
      'This scanned PDF is larger than 25 MB for automatic OCR. Please split it into smaller PDFs and upload again.',
    );
  }

  // Slice target scanned pages cleanly using pdf-lib so multi-page PDFs never truncate
  let sourcePdf: PDFDocument | null = null;
  try {
    sourcePdf = await PDFDocument.load(buffer, { ignoreEncryption: true });
  } catch {
    sourcePdf = null;
  }

  // Fallback to single-request OCR if pdf-lib cannot parse the PDF structure
  if (!sourcePdf || sourcePdf.getPageCount() === 0) {
    const singleResult = await runOcrOnMiniPdf(
      new Uint8Array(buffer),
      targetPageNumbers.length > 0
        ? targetPageNumbers
        : Array.from({ length: Math.max(1, totalPages) }, (_, i) => i + 1),
    );
    return { pages: singleResult, failedPages: [] };
  }

  const pageCount = sourcePdf.getPageCount();
  const validTargets = targetPageNumbers.filter((n) => n >= 1 && n <= pageCount);
  const extractedMap = new Map<number, ExtractedPage>();
  const failedPages: number[] = [];
  let fatalError: string | undefined;
  let processedCount = 0;

  const BATCH_SIZE = validTargets.length > 6 ? 2 : 1;
  for (let i = 0; i < validTargets.length; i += BATCH_SIZE) {
    const batchPageNums = validTargets.slice(i, i + BATCH_SIZE);
    onProgress?.(processedCount, validTargets.length, batchPageNums);

    try {
      const miniPdf = await PDFDocument.create();
      const copied = await miniPdf.copyPages(
        sourcePdf,
        batchPageNums.map((p) => p - 1),
      );
      for (const page of copied) {
        miniPdf.addPage(page);
      }
      const miniBytes = await miniPdf.save();
      const batchResults = await runOcrOnMiniPdf(miniBytes, batchPageNums);

      for (const res of batchResults) {
        extractedMap.set(res.pageNumber, res);
      }

      // If batch > 1 and any page was missing, retry those missing pages individually
      if (batchPageNums.length > 1) {
        const missing = batchPageNums.filter((pn) => !extractedMap.has(pn));
        for (const singleNum of missing) {
          try {
            const singlePdf = await PDFDocument.create();
            const [singlePage] = await singlePdf.copyPages(sourcePdf, [singleNum - 1]);
            singlePdf.addPage(singlePage);
            const singleBytes = await singlePdf.save();
            const singleRes = await runOcrOnMiniPdf(singleBytes, [singleNum]);
            for (const sr of singleRes) {
              extractedMap.set(sr.pageNumber, sr);
            }
          } catch (singleErr) {
            const msg = singleErr instanceof Error ? singleErr.message : String(singleErr);
            if (msg.includes('GEMINI_API_KEY') || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
              throw singleErr;
            }
            failedPages.push(singleNum);
            fatalError = msg;
          }
        }
      }
    } catch (batchErr) {
      const msg = batchErr instanceof Error ? batchErr.message : String(batchErr);
      if (
        msg.includes('GEMINI_API_KEY') ||
        msg.includes('API_KEY_INVALID') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('403')
      ) {
        throw batchErr;
      }
      // Try single-page OCR fallback for multi-page batches
      if (batchPageNums.length > 1) {
        for (const singleNum of batchPageNums) {
          try {
            const singlePdf = await PDFDocument.create();
            const [singlePage] = await singlePdf.copyPages(sourcePdf, [singleNum - 1]);
            singlePdf.addPage(singlePage);
            const singleBytes = await singlePdf.save();
            const singleRes = await runOcrOnMiniPdf(singleBytes, [singleNum]);
            for (const sr of singleRes) {
              extractedMap.set(sr.pageNumber, sr);
            }
          } catch (singleErr) {
            failedPages.push(singleNum);
            fatalError = singleErr instanceof Error ? singleErr.message : String(singleErr);
          }
        }
      } else {
        failedPages.push(...batchPageNums);
        fatalError = msg;
      }
    }

    processedCount += batchPageNums.length;
    onProgress?.(processedCount, validTargets.length, batchPageNums);
  }

  return {
    pages: Array.from(extractedMap.values()).sort((a, b) => a.pageNumber - b.pageNumber),
    failedPages,
    fatalError,
  };
}

async function extractPdfWithAutoOcr(
  buffer: Buffer,
  onStage?: (info: ExtractionStageInfo) => void,
): Promise<DocumentExtractionResult> {
  onStage?.({ stage: 'extracting', detail: 'Reading PDF text layer...' });
  const nativeMap = new Map<number, ExtractedPage>();
  let totalPages = 0;

  try {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { totalPages: tp, text } = await extractText(pdf, { mergePages: false });
    const pageTexts = Array.isArray(text) ? text : [String(text ?? '')];
    totalPages = tp || pageTexts.length;

    for (let i = 0; i < totalPages; i++) {
      const cleaned = cleanText(pageTexts[i] ?? '');
      if (cleaned.length >= 35) {
        nativeMap.set(i + 1, { pageNumber: i + 1, text: cleaned, ocrUsed: false });
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('password') || msg.toLowerCase().includes('encrypted')) {
      throw new Error(
        'This PDF is password-protected. Please remove the password protection and upload again.',
      );
    }
    throw new Error(
      'This PDF appears to be corrupted or unreadable. Please verify the file and try again.',
    );
  }

  // Detect every page that lacks meaningful selectable text (full scanned OR mixed PDFs)
  const scannedPageNumbers: number[] = [];
  for (let p = 1; p <= Math.max(1, totalPages); p++) {
    if (!nativeMap.has(p)) {
      scannedPageNumbers.push(p);
    }
  }

  const allNative = nativeMap.size === Math.max(1, totalPages);
  const fullOcrNeeded = nativeMap.size === 0;

  let finalPages: ExtractedPage[] = Array.from(nativeMap.values()).sort(
    (a, b) => a.pageNumber - b.pageNumber,
  );
  let ocrStatus: OcrStatus = 'not_needed';
  let ocrMessage: string | undefined;

  if (!allNative && scannedPageNumbers.length > 0) {
    onStage?.({
      stage: 'ocr_processing',
      totalPages: Math.max(1, totalPages),
      extractedPages: nativeMap.size,
      detail: `Running automatic OCR on ${scannedPageNumbers.length} scanned page${scannedPageNumbers.length === 1 ? '' : 's'}...`,
    });

    try {
      const ocrOutcome = await runOcrOnPdfPages(
        buffer,
        scannedPageNumbers,
        Math.max(1, totalPages),
        (doneCount, totalTarget) => {
          onStage?.({
            stage: 'ocr_processing',
            totalPages: Math.max(1, totalPages),
            extractedPages: nativeMap.size + doneCount,
            detail: `OCR processing page ${Math.min(doneCount + 1, totalTarget)} of ${totalTarget}...`,
          });
        },
      );

      let ocrAdded = 0;
      for (const op of ocrOutcome.pages) {
        if (!nativeMap.has(op.pageNumber) || (nativeMap.get(op.pageNumber)?.text.length ?? 0) < 35) {
          nativeMap.set(op.pageNumber, op);
          ocrAdded++;
        }
      }

      finalPages = Array.from(nativeMap.values()).sort((a, b) => a.pageNumber - b.pageNumber);

      if (fullOcrNeeded) {
        if (ocrAdded > 0) {
          ocrStatus = ocrOutcome.failedPages.length > 0 ? 'partial' : 'completed';
          ocrMessage =
            ocrOutcome.failedPages.length > 0
              ? `Automatic OCR extracted ${ocrAdded} of ${totalPages} page${totalPages === 1 ? '' : 's'} (${ocrOutcome.failedPages.length} failed or blank).`
              : `Automatic OCR extracted text from ${ocrAdded} scanned page${ocrAdded === 1 ? '' : 's'}.`;
        } else {
          ocrStatus = 'failed';
          ocrMessage = ocrOutcome.fatalError
            ? `Automatic OCR failed: ${ocrOutcome.fatalError}`
            : 'No readable text could be detected even after automatic OCR.';
        }
      } else {
        ocrStatus = ocrAdded > 0 || ocrOutcome.failedPages.length > 0 ? 'partial' : 'not_needed';
        if (ocrAdded > 0) {
          ocrMessage = `Direct text extracted + automatic OCR recovered ${ocrAdded} scanned page${ocrAdded === 1 ? '' : 's'}.`;
        } else if (ocrOutcome.failedPages.length > 0) {
          ocrMessage = `Selectable text pages were extracted; OCR could not recover ${ocrOutcome.failedPages.length} page${ocrOutcome.failedPages.length === 1 ? '' : 's'}.`;
        }
      }
    } catch (ocrErr) {
      const msg = ocrErr instanceof Error ? ocrErr.message : 'OCR processing failed.';
      if (fullOcrNeeded) {
        throw new Error(`Automatic OCR failed for this scanned PDF: ${msg}`);
      }
      ocrStatus = 'partial';
      ocrMessage = `Text pages were extracted; automatic OCR could not process ${scannedPageNumbers.length} scanned page(s): ${msg}`;
    }
  }

  const maxPage = finalPages.reduce((m, p) => Math.max(m, p.pageNumber), 0);
  const resolvedTotalPages = Math.max(totalPages, maxPage, 1);

  return {
    fileType: 'pdf',
    mimeType: MIME_BY_TYPE.pdf,
    unitLabel: 'page',
    totalPages: resolvedTotalPages,
    extractedPages: finalPages.length,
    pages: finalPages,
    ocrStatus,
    ocrMessage,
    previewText: finalPages
      .slice(0, 2)
      .map((p) => p.text)
      .join(' ')
      .slice(0, 300)
      .trim(),
  };
}

async function extractDocx(buffer: Buffer): Promise<DocumentExtractionResult> {
  const htmlResult = await mammoth.convertToHtml({ buffer });
  const textFromHtml = htmlToReadableText(htmlResult.value ?? '');
  const rawResult = await mammoth.extractRawText({ buffer });
  const fallbackText = cleanText(rawResult.value ?? '');
  const bestText = textFromHtml.length >= fallbackText.length * 0.8 ? textFromHtml : fallbackText;
  const pages = paginateLongText(bestText);

  return {
    fileType: 'docx',
    mimeType: MIME_BY_TYPE.docx,
    unitLabel: 'page',
    totalPages: Math.max(1, pages.length),
    extractedPages: pages.length,
    pages,
    ocrStatus: 'not_needed',
    previewText: pages[0]?.text.slice(0, 300).trim() ?? '',
  };
}

async function extractDoc(buffer: Buffer): Promise<DocumentExtractionResult> {
  let extracted = '';
  try {
    const extractor = new WordExtractor();
    const doc = await extractor.extract(buffer);
    const body = doc.getBody() ?? '';
    const headers = doc.getHeaders?.() ?? '';
    const footers = doc.getFooters?.() ?? '';
    extracted = cleanText([headers, body, footers].filter(Boolean).join('\n\n'));
  } catch {
    // Fallback for plain text / RTF files saved with .doc extension
    const asText = buffer.toString('utf8');
    if (asText.startsWith('{\\rtf')) {
      extracted = cleanText(
        asText
          .replace(/\\par[d]?/g, '\n')
          .replace(/\\'[0-9a-fA-F]{2}/g, ' ')
          .replace(/\\[a-z]+-?\d* ?/g, '')
          .replace(/[{}]/g, ''),
      );
    } else if (!buffer.subarray(0, 512).includes(0)) {
      extracted = cleanText(asText);
    } else {
      throw new Error(
        'Unable to extract text from this legacy .doc file. Please re-save it as .docx or PDF and upload again.',
      );
    }
  }

  const pages = paginateLongText(extracted);
  return {
    fileType: 'doc',
    mimeType: MIME_BY_TYPE.doc,
    unitLabel: 'page',
    totalPages: Math.max(1, pages.length),
    extractedPages: pages.length,
    pages,
    ocrStatus: 'not_needed',
    previewText: pages[0]?.text.slice(0, 300).trim() ?? '',
  };
}

function decodeTextBuffer(buffer: Buffer): string {
  // Handle UTF-16 LE / BE BOM
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.subarray(2).toString('utf16le');
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    const swapped = Buffer.alloc(buffer.length - 2);
    for (let i = 2; i + 1 < buffer.length; i += 2) {
      swapped[i - 2] = buffer[i + 1];
      swapped[i - 1] = buffer[i];
    }
    return swapped.toString('utf16le');
  }
  // Strip UTF-8 BOM if present
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return buffer.subarray(3).toString('utf8');
  }
  return buffer.toString('utf8');
}

function extractTxt(buffer: Buffer): DocumentExtractionResult {
  const raw = decodeTextBuffer(buffer);
  const pages = paginateLongText(raw);
  return {
    fileType: 'txt',
    mimeType: MIME_BY_TYPE.txt,
    unitLabel: 'page',
    totalPages: Math.max(1, pages.length),
    extractedPages: pages.length,
    pages,
    ocrStatus: 'not_needed',
    previewText: pages[0]?.text.slice(0, 300).trim() ?? '',
  };
}

async function extractPptx(buffer: Buffer): Promise<DocumentExtractionResult> {
  const zip = await JSZip.loadAsync(buffer);
  const slideEntries = Object.keys(zip.files)
    .map((name) => {
      const m = name.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
      return m ? { name, slideNumber: Number(m[1]) } : null;
    })
    .filter((x): x is { name: string; slideNumber: number } => Boolean(x))
    .sort((a, b) => a.slideNumber - b.slideNumber);

  if (slideEntries.length === 0) {
    throw new Error('No slides were found inside this PPTX presentation.');
  }

  const pages: ExtractedPage[] = [];
  for (const entry of slideEntries) {
    const xml = await zip.files[entry.name].async('text');
    const paragraphs = xml.split(/<\/a:p>/i);
    const lines: string[] = [];
    for (const para of paragraphs) {
      const matches = Array.from(para.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/gi));
      if (matches.length === 0) continue;
      const line = decodeXmlEntities(matches.map((m) => m[1]).join(' '))
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\s+([.,;:!?)\]])/g, '$1')
        .trim();
      if (line) lines.push(line);
    }

    // Also include speaker notes if present
    const notesPath = `ppt/notesSlides/notesSlide${entry.slideNumber}.xml`;
    if (zip.files[notesPath]) {
      const noteXml = await zip.files[notesPath].async('text');
      const noteMatches = Array.from(noteXml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/gi));
      const noteText = decodeXmlEntities(noteMatches.map((m) => m[1]).join(' ')).trim();
      if (noteText && noteText.length > 2) {
        lines.push(`Speaker notes: ${noteText}`);
      }
    }

    const slideText = cleanText(lines.join('\n'));
    if (slideText) {
      pages.push({ pageNumber: entry.slideNumber, text: slideText, ocrUsed: false });
    }
  }

  return {
    fileType: 'pptx',
    mimeType: MIME_BY_TYPE.pptx,
    unitLabel: 'slide',
    totalPages: slideEntries.length,
    extractedPages: pages.length,
    pages,
    ocrStatus: 'not_needed',
    previewText: pages
      .slice(0, 2)
      .map((p) => p.text)
      .join(' ')
      .slice(0, 300)
      .trim(),
  };
}

function extractPptFallback(buffer: Buffer): DocumentExtractionResult {
  // Attempt best-effort extraction of UTF-16LE / ASCII text runs from legacy OLE2 .ppt
  const utf16Runs = buffer
    .toString('utf16le')
    .match(/[A-Za-z0-9][A-Za-z0-9 ,.;:!?'"()\-/\n]{12,}/g) ?? [];
  const filtered = utf16Runs
    .map((s) => cleanText(s))
    .filter((s) => s.length >= 16 && !/Times New Roman|Calibri|Arial|PowerPoint|Root Entry/i.test(s));

  const combined = Array.from(new Set(filtered)).join('\n\n');
  if (combined.length < 40) {
    throw new Error(
      'Legacy binary .ppt slides could not be reliably extracted. Please save the presentation as .pptx or export it as PDF and upload again.',
    );
  }
  const pages = paginateLongText(combined, 1800);
  return {
    fileType: 'ppt',
    mimeType: MIME_BY_TYPE.ppt,
    unitLabel: 'slide',
    totalPages: Math.max(1, pages.length),
    extractedPages: pages.length,
    pages,
    ocrStatus: 'not_needed',
    previewText: pages[0]?.text.slice(0, 300).trim() ?? '',
  };
}

export async function extractAnyDocument(
  fileName: string,
  buffer: Buffer,
  onStage?: (info: ExtractionStageInfo) => void,
): Promise<DocumentExtractionResult> {
  onStage?.({ stage: 'validating', detail: 'Validating file type and structure...' });
  if (!buffer || buffer.length === 0) {
    throw new Error('The uploaded file is empty.');
  }

  const fileType = detectFileType(fileName, buffer);
  const mimeType = MIME_BY_TYPE[fileType];

  if (fileType === 'pdf') {
    return extractPdfWithAutoOcr(buffer, onStage);
  }

  if (fileType === 'png' || fileType === 'jpg' || fileType === 'webp') {
    onStage?.({
      stage: 'ocr_processing',
      totalPages: 1,
      extractedPages: 0,
      detail: 'Running automatic OCR on uploaded image...',
    });
    const pages = await runOcrOnImage(buffer, mimeType);
    return {
      fileType,
      mimeType,
      unitLabel: 'page',
      totalPages: 1,
      extractedPages: pages.length,
      pages,
      ocrStatus: pages.length > 0 ? 'completed' : 'failed',
      ocrMessage:
        pages.length > 0
          ? 'Automatic OCR extracted readable text from the uploaded image.'
          : 'No readable text was detected in this image.',
      previewText: pages[0]?.text.slice(0, 300).trim() ?? '',
    };
  }

  onStage?.({ stage: 'extracting', detail: `Extracting text from ${fileType.toUpperCase()}...` });
  if (fileType === 'docx') return extractDocx(buffer);
  if (fileType === 'doc') return extractDoc(buffer);
  if (fileType === 'txt') return extractTxt(buffer);
  if (fileType === 'pptx') return extractPptx(buffer);
  return extractPptFallback(buffer);
}
