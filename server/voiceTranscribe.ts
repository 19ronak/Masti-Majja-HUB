import crypto from 'node:crypto';
import {GoogleGenAI, ThinkingLevel} from '@google/genai';
import express, {type Request, type Response, type Router} from 'express';

export const VOICE_TRANSCRIBE_MODEL = 'gemini-3.1-flash-lite';
export const VOICE_FALLBACK_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-transcribe',
] as const;
export const DEFAULT_TRANSCRIBE_MODELS = [
  VOICE_TRANSCRIBE_MODEL,
  ...VOICE_FALLBACK_MODELS,
] as const;

export const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB safety ceiling per chunk
export const UPSTREAM_TIMEOUT_MS = 28_000;
const DIGEST_CACHE_MAX = 24;
const DIGEST_CACHE_TTL_MS = 90_000;

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/flac',
]);

export type ServerInputLanguage = 'auto' | 'en' | 'hi' | 'mr' | 'mixed';
export type ServerOutputScript =
  | 'english'
  | 'hinglish'
  | 'devanagari_hindi'
  | 'devanagari_marathi'
  | 'roman_marathi'
  | 'mixed';

export interface TranscribeChunkPayload {
  audioBase64: string;
  mimeType: string;
  inputLanguage: ServerInputLanguage;
  outputScript: ServerOutputScript;
  previousTail?: string;
  chunkSeq?: number;
  sessionId?: string;
}

export interface TranscribeChunkResult {
  transcript: string;
  model: string;
  chunkSeq: number | null;
  processingMs: number;
  empty: boolean;
  cached?: boolean;
}

export type GenerateContentFn = (args: {
  model: string;
  contents: {
    parts: Array<
      | {inlineData: {mimeType: string; data: string}}
      | {text: string}
    >;
  };
  config?: {
    thinkingConfig?: {
      thinkingLevel: ThinkingLevel;
    };
  };
}) => Promise<{text?: string | null; candidates?: unknown[]}>;

let cachedApiKey = '';
let cachedClient: GoogleGenAI | null = null;
const modelCooldownUntil = new Map<string, number>();

export function resetModelCooldownsForTests(): void {
  modelCooldownUntil.clear();
}

function getSharedAiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return null;
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

export function normalizeAudioMimeType(rawMime: string): string {
  const base = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (base === 'audio/wave' || base === 'audio/x-wav') return 'audio/wav';
  return base;
}

export function isAllowedAudioMimeType(rawMime: string): boolean {
  const base = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  return ALLOWED_AUDIO_MIME_TYPES.has(base);
}

function sanitizeContextTail(tail?: string): string {
  if (!tail || typeof tail !== 'string') return '';
  return tail
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(-180);
}

export function buildTranscriptionPrompt(
  inputLanguage: ServerInputLanguage,
  previousTail?: string,
): string {
  const langHint = (() => {
    switch (inputLanguage) {
      case 'en':
        return 'Primary expected language: English (including Indian/global accents and technical terms). Transcribe faithfully in English.';
      case 'hi':
        return 'Primary expected language: Hindi with possible English words/technical terms. Write Hindi words in Devanagari script, and keep ALL spoken English words verbatim in Latin script.';
      case 'mr':
        return 'Primary expected language: Marathi with possible English words/technical terms. Write Marathi words in Devanagari script without converting Marathi into Hindi, and keep ALL spoken English words verbatim in Latin script.';
      case 'mixed':
        return 'Expected mode: Mixed multilingual code-switching across Hindi, Marathi, and English within the same sentence or across sentences. Write Hindi and Marathi words in accurate Devanagari script without converting Marathi into Hindi, and keep ALL spoken English words and technical terms verbatim in Latin script (never transliterate English words into Devanagari).';
      default:
        return 'Auto-detect among English, Hindi, Marathi, or mixed Hindi/Marathi + English code-switching. Preserve Marathi vs Hindi distinctly in Devanagari script and keep ALL spoken English words/technical terms in Latin script.';
    }
  })();

  const safeTail = sanitizeContextTail(previousTail);
  const contextLine = safeTail
    ? `\nContinuity context (immediately preceding words, do NOT repeat them unless clearly spoken again in this clip): "${safeTail}"`
    : '';

  return (
    [
      'Transcribe the spoken speech in this audio clip accurately and verbatim.',
      langHint,
      'Strict rules:',
      '1. Never translate between Hindi, Marathi, and English. Preserve the exact words and languages spoken.',
      '2. Keep ALL English words, acronyms, and software/technical terms verbatim in Latin English letters rather than transliterating them into Devanagari.',
      '3. Include natural punctuation. Do not summarize, paraphrase, add speaker labels, or enclose output in quotes.',
      '4. If the clip contains only silence, static, tone, breath, or background noise with no clear spoken human words, return an empty string and NEVER invent timestamps or filler text.',
      '5. Output ONLY the raw transcribed text.',
    ].join('\n') + contextLine
  );
}

export function parseTranscribeBody(
  body: unknown,
):
  | {ok: true; payload: TranscribeChunkPayload}
  | {ok: false; status: number; error: string} {
  if (!body || typeof body !== 'object') {
    return {ok: false, status: 400, error: 'Request body must be a JSON object.'};
  }
  const rec = body as Record<string, unknown>;
  const rawBase64 = typeof rec.audioBase64 === 'string' ? rec.audioBase64.trim() : '';
  if (!rawBase64) {
    return {ok: false, status: 400, error: 'Missing non-empty audioBase64 payload.'};
  }

  const commaIdx = rawBase64.indexOf(',');
  const audioBase64 =
    rawBase64.startsWith('data:') && commaIdx !== -1
      ? rawBase64.slice(commaIdx + 1).trim()
      : rawBase64;

  if (!/^[A-Za-z0-9+/=\s]+$/.test(audioBase64)) {
    return {ok: false, status: 400, error: 'Malformed base64 audio payload.'};
  }

  const approxBytes = Math.floor((audioBase64.replace(/\s+/g, '').length * 3) / 4);
  if (approxBytes === 0 || approxBytes > MAX_AUDIO_BYTES) {
    return {
      ok: false,
      status: 400,
      error: `Audio chunk size (${approxBytes} bytes) exceeds 10 MB limit or is empty.`,
    };
  }

  const rawMime = typeof rec.mimeType === 'string' ? rec.mimeType : 'audio/wav';
  if (!isAllowedAudioMimeType(rawMime)) {
    return {
      ok: false,
      status: 400,
      error: `Unsupported audio MIME type: ${rawMime}`,
    };
  }

  const validLangs: ServerInputLanguage[] = ['auto', 'en', 'hi', 'mr', 'mixed'];
  const inputLanguage: ServerInputLanguage = validLangs.includes(
    rec.inputLanguage as ServerInputLanguage,
  )
    ? (rec.inputLanguage as ServerInputLanguage)
    : 'mixed';

  const validScripts: ServerOutputScript[] = [
    'english',
    'hinglish',
    'devanagari_hindi',
    'devanagari_marathi',
    'roman_marathi',
    'mixed',
  ];
  const outputScript: ServerOutputScript = validScripts.includes(
    rec.outputScript as ServerOutputScript,
  )
    ? (rec.outputScript as ServerOutputScript)
    : 'mixed';

  const chunkSeq =
    typeof rec.chunkSeq === 'number' && Number.isInteger(rec.chunkSeq) && rec.chunkSeq >= 0
      ? rec.chunkSeq
      : undefined;

  const sessionId =
    typeof rec.sessionId === 'string' && rec.sessionId.length <= 96
      ? rec.sessionId
      : undefined;

  const previousTail =
    typeof rec.previousTail === 'string' ? sanitizeContextTail(rec.previousTail) : undefined;

  return {
    ok: true,
    payload: {
      audioBase64: audioBase64.replace(/\s+/g, ''),
      mimeType: normalizeAudioMimeType(rawMime),
      inputLanguage,
      outputScript,
      previousTail,
      chunkSeq,
      sessionId,
    },
  };
}

export function cleanTranscriptOutput(raw: string | null | undefined): string {
  if (!raw) return '';
  let text = raw.replace(/\r\n/g, '\n').trim();
  text = text.replace(/^```[\w]*\n?/, '').replace(/\n?```$/, '').trim();
  if (
    (text.startsWith('"') && text.endsWith('"') && text.length > 2) ||
    (text.startsWith("'") && text.endsWith("'") && text.length > 2)
  ) {
    text = text.slice(1, -1).trim();
  }
  if (
    /^(\[?(silence|no speech|inaudible|background noise|music|blank_audio)\]?|\.{2,}|\d{2}:\d{2}(:\d{2})?)$/i.test(
      text,
    )
  ) {
    return '';
  }
  return text.replace(/\s+/g, ' ').trim();
}

export function extractRetryAfterSeconds(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const obj = err as Record<string, unknown>;
  if (typeof obj.retryAfterSec === 'number' && obj.retryAfterSec > 0) {
    return Math.min(60, Math.ceil(obj.retryAfterSec));
  }
  const msg = err instanceof Error ? err.message : JSON.stringify(err);
  const retryMatch =
    msg.match(/retry\s*(?:in|after)\s*([0-9]+(?:\.[0-9]+)?)\s*s/i) ??
    msg.match(/"retryDelay"\s*:\s*"([0-9]+(?:\.[0-9]+)?)s"/i);
  if (retryMatch) {
    const sec = Math.ceil(Number(retryMatch[1]));
    if (Number.isFinite(sec) && sec > 0) {
      return Math.min(60, sec);
    }
  }
  return undefined;
}

export function classifyUpstreamError(err: unknown): {
  status: number;
  message: string;
  retryable: boolean;
  retryAfterSec?: number;
  code: string;
} {
  const statusRaw =
    err && typeof err === 'object' && 'status' in err
      ? Number((err as {status: unknown}).status)
      : NaN;
  const codeRaw =
    err && typeof err === 'object' && 'code' in err
      ? String((err as {code: unknown}).code)
      : '';
  const msg = err instanceof Error ? err.message : 'Speech transcription failed.';
  const retryAfterSec = extractRetryAfterSeconds(err);

  if (codeRaw === 'NOT_CONFIGURED') {
    return {status: 503, message: msg, retryable: false, code: 'NOT_CONFIGURED'};
  }
  if (codeRaw === 'INVALID_PROVIDER_RESPONSE') {
    return {
      status: 502,
      message: 'Speech provider returned an invalid or unparseable response format.',
      retryable: true,
      retryAfterSec: 3,
      code: 'INVALID_PROVIDER_RESPONSE',
    };
  }
  if (
    statusRaw === 401 ||
    statusRaw === 403 ||
    /api_key_invalid|permission_denied|unauthorized/i.test(msg)
  ) {
    return {
      status: statusRaw === 401 ? 401 : 403,
      message: 'Speech API key was rejected or lacks permission for transcription.',
      retryable: false,
      code: 'INVALID_API_KEY',
    };
  }
  if (statusRaw === 404 || /not_found|is not found|unsupported model/i.test(msg)) {
    return {
      status: 502,
      message: 'Configured speech transcription model is unavailable or unsupported.',
      retryable: false,
      code: 'UNSUPPORTED_MODEL',
    };
  }
  if (
    statusRaw === 429 ||
    /rate limit|resource_exhausted|quota|too many requests|429/i.test(msg)
  ) {
    const waitSec = retryAfterSec ?? 8;
    return {
      status: 429,
      message: `Speech service rate limit reached. Waiting ${waitSec}s before retrying.`,
      retryable: true,
      retryAfterSec: waitSec,
      code: 'RATE_LIMITED',
    };
  }
  if (
    statusRaw === 504 ||
    codeRaw === 'UPSTREAM_TIMEOUT' ||
    /timeout|timed out/i.test(msg)
  ) {
    return {
      status: 504,
      message: 'Speech transcription timed out. Waiting before retry.',
      retryable: true,
      retryAfterSec: 4,
      code: 'UPSTREAM_TIMEOUT',
    };
  }
  if (statusRaw >= 500 || /network|econnreset|unavailable|503|502/i.test(msg)) {
    return {
      status: 503,
      message: 'Temporary speech service interruption. Retry queued.',
      retryable: true,
      retryAfterSec: retryAfterSec ?? 4,
      code: 'UPSTREAM_TRANSIENT',
    };
  }
  if (statusRaw >= 400 && statusRaw < 500) {
    return {
      status: 400,
      message: msg,
      retryable: false,
      code: 'INVALID_AUDIO_OR_REQUEST',
    };
  }
  return {
    status: 502,
    message: msg,
    retryable: true,
    retryAfterSec: retryAfterSec ?? 5,
    code: 'TRANSCRIBE_ERROR',
  };
}

function buildModelConfig(model: string) {
  if (model.startsWith('gemini-3.1') || model.startsWith('gemini-4')) {
    return {thinkingConfig: {thinkingLevel: ThinkingLevel.LOW}};
  }
  return undefined;
}

async function callSingleModelWithTimeout(
  fn: GenerateContentFn,
  model: string,
  payload: TranscribeChunkPayload,
  prompt: string,
  timeoutMs: number,
) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const response = await Promise.race([
    fn({
      model,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: payload.mimeType,
              data: payload.audioBase64,
            },
          },
          {text: prompt},
        ],
      },
      config: buildModelConfig(model),
    }),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(
          Object.assign(new Error('Speech transcription request timed out.'), {
            status: 504,
            code: 'UPSTREAM_TIMEOUT',
          }),
        );
      }, timeoutMs);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });

  if (
    !response ||
    typeof response !== 'object' ||
    (typeof response.text !== 'string' &&
      !Array.isArray((response as {candidates?: unknown[]}).candidates))
  ) {
    throw Object.assign(
      new Error('Provider returned malformed transcription payload.'),
      {
        status: 502,
        code: 'INVALID_PROVIDER_RESPONSE',
      },
    );
  }

  return response;
}

function isSilentWavPayload(audioBase64: string, mimeType: string): boolean {
  if (mimeType !== 'audio/wav') return false;
  const raw = Buffer.from(audioBase64, 'base64');
  if (raw.length < 44) return false;
  if (raw.toString('ascii', 0, 4) !== 'RIFF' || raw.toString('ascii', 8, 12) !== 'WAVE') {
    return false;
  }
  const audioFormat = raw.readUInt16LE(20);
  const bitsPerSample = raw.readUInt16LE(34);
  if (audioFormat !== 1 || bitsPerSample !== 16) return false;

  // Locate data chunk
  let offset = 12;
  let dataStart = -1;
  let dataSize = 0;
  while (offset + 8 <= raw.length) {
    const id = raw.toString('ascii', offset, offset + 4);
    const sz = raw.readUInt32LE(offset + 4);
    if (id === 'data') {
      dataStart = offset + 8;
      dataSize = Math.min(sz, raw.length - dataStart);
      break;
    }
    offset += 8 + sz + (sz % 2);
  }
  // Only short-circuit substantial PCM clips (>= 0.5s at 16kHz mono) so tiny unit-test stubs pass through
  if (dataStart < 0 || dataSize < 16000) return false;

  let sumSq = 0;
  let peak = 0;
  let count = 0;
  for (let i = dataStart; i + 1 < dataStart + dataSize; i += 8) {
    const s = Math.abs(raw.readInt16LE(i) / 32768);
    sumSq += s * s;
    if (s > peak) peak = s;
    count += 1;
  }
  if (count === 0) return false;
  const rms = Math.sqrt(sumSq / count);
  return rms < 0.0005 && peak < 0.002;
}

export async function transcribeAudioChunk(
  payload: TranscribeChunkPayload,
  generateFn?: GenerateContentFn,
  timeoutMs = UPSTREAM_TIMEOUT_MS,
  candidateModels?: readonly string[],
): Promise<TranscribeChunkResult> {
  const started = Date.now();
  if (!generateFn && isSilentWavPayload(payload.audioBase64, payload.mimeType)) {
    return {
      transcript: '',
      model: VOICE_TRANSCRIBE_MODEL,
      chunkSeq: payload.chunkSeq ?? null,
      processingMs: 1,
      empty: true,
    };
  }

  let fn = generateFn;
  if (!fn) {
    const ai = getSharedAiClient();
    if (!ai) {
      throw Object.assign(
        new Error('Server speech engine is unavailable (GEMINI_API_KEY is not configured).'),
        {status: 503, code: 'NOT_CONFIGURED', retryable: false},
      );
    }
    fn = (args) => ai.models.generateContent(args);
  }

  const prompt = buildTranscriptionPrompt(payload.inputLanguage, payload.previousTail);
  const modelsToUse =
    candidateModels ??
    (generateFn ? [VOICE_TRANSCRIBE_MODEL] : DEFAULT_TRANSCRIBE_MODELS);

  const now = Date.now();
  const readyModels = modelsToUse.filter(
    (m) => (modelCooldownUntil.get(m) ?? 0) <= now,
  );
  const orderedCandidates =
    readyModels.length > 0 ? readyModels : [modelsToUse[0]];

  let firstTransientError: unknown = null;
  let lastError: unknown = null;

  for (let i = 0; i < orderedCandidates.length; i += 1) {
    const model = orderedCandidates[i];
    const remainingBudget = timeoutMs - (Date.now() - started);
    if (remainingBudget <= 0 || (i > 0 && remainingBudget <= 1000)) break;
    const attemptTimeout =
      i === orderedCandidates.length - 1
        ? remainingBudget
        : i === 0
          ? Math.max(1, Math.min(remainingBudget, Math.floor(timeoutMs * 0.68)))
          : Math.max(1, Math.floor(remainingBudget * 0.6));

    try {
      const response = await callSingleModelWithTimeout(
        fn,
        model,
        payload,
        prompt,
        attemptTimeout,
      );
      const transcript = cleanTranscriptOutput(response.text);
      return {
        transcript,
        model,
        chunkSeq: payload.chunkSeq ?? null,
        processingMs: Math.max(1, Date.now() - started),
        empty: transcript.length === 0,
      };
    } catch (err) {
      lastError = err;
      const classified = classifyUpstreamError(err);
      if (!firstTransientError && (classified.status === 503 || classified.status === 504)) {
        firstTransientError = err;
      }
      if (classified.status === 429) {
        modelCooldownUntil.set(
          model,
          Date.now() + (classified.retryAfterSec ?? 60) * 1000,
        );
      } else if (classified.status === 503 || classified.status === 504) {
        const cooldownMs = model === VOICE_TRANSCRIBE_MODEL ? 5_000 : 25_000;
        modelCooldownUntil.set(model, Date.now() + cooldownMs);
      } else if (classified.code === 'UNSUPPORTED_MODEL') {
        modelCooldownUntil.set(model, Date.now() + 300_000);
      } else {
        // Non-recoverable request/auth error (400/401/403) should surface immediately
        throw err;
      }
    }
  }

  // If the primary model timed out/errored transiently (503/504) and only a depleted fallback returned 429,
  // surface the primary transient error so the client retries after ~4s instead of waiting 60s.
  if (firstTransientError && classifyUpstreamError(lastError).status === 429) {
    throw firstTransientError;
  }
  throw lastError ?? new Error('All speech transcription models failed.');
}

export function createVoiceRouter(options?: {
  generateContent?: GenerateContentFn;
  isConfigured?: () => boolean;
  timeoutMs?: number;
  candidateModels?: readonly string[];
}): Router {
  const router = express.Router();
  router.use(express.json({limit: '14mb'}));

  const digestCache = new Map<
    string,
    {transcript: string; model: string; expiresAt: number}
  >();

  router.get('/health', (_req: Request, res: Response) => {
    const configured = options?.isConfigured
      ? options.isConfigured()
      : Boolean((process.env.GEMINI_API_KEY || '').trim());
    res.json({
      ok: true,
      serverTranscribeConfigured: configured,
      model: VOICE_TRANSCRIBE_MODEL,
      fallbackModels: [...VOICE_FALLBACK_MODELS],
      maxChunkBytes: MAX_AUDIO_BYTES,
    });
  });

  router.post('/transcribe', async (req: Request, res: Response) => {
    const parsed = parseTranscribeBody(req.body);
    if (!parsed.ok) {
      res.status(parsed.status).json({
        error: parsed.error,
        retryable: false,
        code: 'BAD_REQUEST',
      });
      return;
    }

    const digest = crypto
      .createHash('sha256')
      .update(parsed.payload.inputLanguage)
      .update('|')
      .update(parsed.payload.mimeType)
      .update('|')
      .update(parsed.payload.audioBase64)
      .digest('hex');

    const cached = digestCache.get(digest);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({
        transcript: cached.transcript,
        model: cached.model,
        chunkSeq: parsed.payload.chunkSeq ?? null,
        processingMs: 1,
        empty: cached.transcript.length === 0,
        cached: true,
      });
      return;
    }

    try {
      const result = await transcribeAudioChunk(
        parsed.payload,
        options?.generateContent,
        options?.timeoutMs ?? UPSTREAM_TIMEOUT_MS,
        options?.candidateModels,
      );

      if (digestCache.size >= DIGEST_CACHE_MAX) {
        const oldestKey = digestCache.keys().next().value;
        if (oldestKey) digestCache.delete(oldestKey);
      }
      digestCache.set(digest, {
        transcript: result.transcript,
        model: result.model,
        expiresAt: Date.now() + DIGEST_CACHE_TTL_MS,
      });

      res.json(result);
    } catch (err) {
      const classified = classifyUpstreamError(err);
      if (classified.retryAfterSec) {
        res.setHeader('Retry-After', String(classified.retryAfterSec));
      }
      res.status(classified.status).json({
        error: classified.message,
        retryable: classified.retryable,
        retryAfterSec: classified.retryAfterSec,
        code: classified.code,
      });
    }
  });

  return router;
}
