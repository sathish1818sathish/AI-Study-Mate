import { GoogleGenAI } from '@google/genai';

export const TEXT_MODEL = 'gemini-helium';
export const FAST_TEXT_MODEL = 'gemini-3.5-flash-lite';
export const EMBEDDING_MODEL = 'gemini-embedding-2';
export const EMBEDDING_DIMENSION = 768;

let cachedClient: GoogleGenAI | null = null;

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets and restart the server.',
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isDailyQuota =
        msg.toLowerCase().includes('per day') ||
        msg.toLowerCase().includes('daily') ||
        msg.toLowerCase().includes('free tier');
      const isTransient =
        !isDailyQuota &&
        (msg.includes('429') ||
          msg.includes('500') ||
          msg.includes('502') ||
          msg.includes('503') ||
          msg.includes('504') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('DEADLINE_EXCEEDED') ||
          msg.includes('ECONNRESET') ||
          msg.includes('ETIMEDOUT') ||
          msg.includes('GEMINI_TIMEOUT') ||
          msg.includes('fetch failed'));
      if (!isTransient || i === attempts - 1) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 700 * Math.pow(2, i)));
    }
  }
  throw lastError;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs = 35000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error('GEMINI_TIMEOUT: AI request timed out. Please try again.'));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function validateEmbeddingVector(raw: unknown, chunkLabel: string): number[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(`Invalid embedding response: empty vector received for ${chunkLabel}.`);
  }
  if (raw.length !== EMBEDDING_DIMENSION) {
    throw new Error(
      `Embedding dimension mismatch for ${chunkLabel}: expected ${EMBEDDING_DIMENSION}, received ${raw.length}.`,
    );
  }
  let hasNonZero = false;
  const vec = new Array<number>(raw.length);
  for (let i = 0; i < raw.length; i++) {
    const val = raw[i];
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      throw new Error(`Invalid embedding response: non-numeric value received for ${chunkLabel}.`);
    }
    if (val !== 0) hasNonZero = true;
    vec[i] = val;
  }
  if (!hasNonZero) {
    throw new Error(`Invalid embedding response: zero vector received for ${chunkLabel}.`);
  }
  return vec;
}

async function embedSingleText(ai: GoogleGenAI, text: string, chunkLabel: string): Promise<number[]> {
  let result;
  try {
    result = await withRetry(() =>
      ai.models.embedContent({
        model: EMBEDDING_MODEL,
        contents: { parts: [{ text }] },
        config: { outputDimensionality: EMBEDDING_DIMENSION },
      }),
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Embedding API unavailable: ${msg}`);
  }

  const embeddings = result?.embeddings;
  if (!Array.isArray(embeddings) || embeddings.length !== 1) {
    throw new Error(
      `Invalid embedding response from Gemini embedding service for ${chunkLabel} (expected 1 vector, received ${Array.isArray(embeddings) ? embeddings.length : 0}).`,
    );
  }
  return validateEmbeddingVector(embeddings[0]?.values, chunkLabel);
}

export async function embedTexts(
  texts: string[],
  onBatchProgress?: (completed: number, total: number) => void,
): Promise<number[][]> {
  if (texts.length === 0) return [];
  const ai = getGeminiClient();

  const normalized = texts.map((t, idx) => {
    const trimmed = typeof t === 'string' ? t.trim() : '';
    if (!trimmed) {
      throw new Error(`Invalid embedding input: chunk ${idx + 1} is empty.`);
    }
    return trimmed;
  });

  // Controlled batch size so every chunk maps 1:1 to a Content object ({ parts: [{ text }] })
  const BATCH_SIZE = 16;
  const vectors: number[][] = [];

  for (let start = 0; start < normalized.length; start += BATCH_SIZE) {
    const batch = normalized.slice(start, start + BATCH_SIZE);
    let result;
    try {
      result = await withRetry(() =>
        ai.models.embedContent({
          model: EMBEDDING_MODEL,
          // IMPORTANT: Each text MUST be wrapped as a separate Content object.
          // Passing string[] merges all items into a single Content and returns only 1 embedding.
          contents: batch.map((text) => ({ parts: [{ text }] })),
          config: { outputDimensionality: EMBEDDING_DIMENSION },
        }),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('GEMINI_API_KEY') || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403') || msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        throw err;
      }
      throw new Error(`Embedding API unavailable: ${msg}`);
    }

    const embeddings = result?.embeddings;
    if (Array.isArray(embeddings) && embeddings.length === batch.length) {
      for (let i = 0; i < batch.length; i++) {
        vectors.push(validateEmbeddingVector(embeddings[i]?.values, `chunk ${start + i + 1}`));
      }
    } else {
      // Safe fallback: embed each chunk in this batch individually to guarantee exact 1:1 correspondence
      for (let i = 0; i < batch.length; i++) {
        vectors.push(await embedSingleText(ai, batch[i], `chunk ${start + i + 1}`));
      }
    }

    onBatchProgress?.(vectors.length, normalized.length);
  }

  if (vectors.length !== normalized.length) {
    throw new Error(
      `Embedding response size mismatch from Gemini embedding service (expected ${normalized.length}, received ${vectors.length}).`,
    );
  }

  return vectors;
}

export async function embedQuery(queryText: string): Promise<number[]> {
  const cleaned = queryText.trim();
  if (!cleaned) {
    throw new Error('Cannot generate embedding for an empty question.');
  }
  const [vec] = await embedTexts([cleaned]);
  return validateEmbeddingVector(vec, 'query');
}

export async function generateStructuredJson<T>(options: {
  systemInstruction: string;
  prompt: string;
  schema: Record<string, unknown>;
  model?: string;
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
  timeoutMs?: number;
  retries?: number;
}): Promise<T> {
  const ai = getGeminiClient();
  const targetModel = options.model || TEXT_MODEL;
  const perAttemptMs = options.timeoutMs ?? 60000;
  const interaction = await withRetry(
    () =>
      withTimeout(
        ai.interactions.create({
          model: targetModel,
          system_instruction: options.systemInstruction,
          input: options.prompt,
          store: false,
          generation_config:
            options.thinkingLevel && targetModel !== FAST_TEXT_MODEL
              ? { thinking_level: options.thinkingLevel }
              : undefined,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: options.schema,
          },
        }),
        perAttemptMs,
      ),
    options.retries ?? 2,
  );

  const raw = interaction.output_text?.trim();
  if (!raw) {
    throw new Error('Gemini returned an empty response. Please try again.');
  }

  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error('Unable to parse structured AI response. Please retry your request.');
  }
}

export async function generateMultimodalStructuredJson<T>(options: {
  systemInstruction: string;
  mediaType: 'document' | 'image';
  mimeType: string;
  base64Data: string;
  prompt: string;
  schema: Record<string, unknown>;
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
}): Promise<T> {
  const ai = getGeminiClient();
  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: TEXT_MODEL,
      system_instruction: options.systemInstruction,
      input: [
        {
          type: options.mediaType,
          mime_type: options.mimeType,
          data: options.base64Data,
        },
        {
          type: 'text',
          text: options.prompt,
        },
      ],
      store: false,
      generation_config: options.thinkingLevel
        ? { thinking_level: options.thinkingLevel }
        : undefined,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: options.schema,
      },
    }),
  );

  const raw = interaction.output_text?.trim();
  if (!raw) {
    throw new Error('OCR service returned an empty transcription. Please retry.');
  }

  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error('Unable to parse OCR transcription response. Please retry processing.');
  }
}

export function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('GEMINI_API_KEY is not configured')) {
    return { status: 503, message: raw };
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 502,
      message: 'Please check your GEMINI_API_KEY in Settings > Secrets and try again.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    const isDailyQuota =
      raw.toLowerCase().includes('per day') || raw.toLowerCase().includes('free tier');
    return {
      status: 429,
      message: isDailyQuota
        ? 'Daily Gemini AI quota reached for this API key. Please wait for the quota reset or upgrade the Gemini API tier, then retry.'
        : 'AI rate limit reached. Please wait a moment and try again.',
    };
  }
  if (raw.includes('GEMINI_TIMEOUT') || raw.toLowerCase().includes('timed out')) {
    return {
      status: 504,
      message: 'The AI service took too long to respond. Please try again.',
    };
  }
  if (raw.includes('UNAVAILABLE') || raw.includes('503') || raw.includes('ECONNRESET') || raw.includes('ETIMEDOUT')) {
    return {
      status: 503,
      message: raw.startsWith('Embedding API unavailable')
        ? raw
        : 'Embedding API unavailable or temporarily overloaded. Please retry in a moment.',
    };
  }
  if (raw.includes('copyright') || raw.includes('recitation')) {
    return {
      status: 422,
      message: 'That phrasing triggered a safety/recitation filter. Try rephrasing your question slightly and click Retry.',
    };
  }
  return { status: 500, message: raw || 'Unexpected AI processing error.' };
}
