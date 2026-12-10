import type {InputLanguage, OutputScript, TranscriptSegment} from '../../types/voice';
import {
  mergeTranscriptChunk,
  postProcessTranscript,
} from './postProcessor';
import {
  ServerTranscribeError,
  type ServerTranscribeResponse,
  transcribeChunkViaServer,
} from './speechRecognitionService';

export interface QueuedAudioChunk {
  seq: number;
  audioBase64: string;
  mimeType: string;
  inputLanguage: InputLanguage;
  outputScript: OutputScript;
  durationMs: number;
  digest: string;
  sessionId?: string;
}

export type SchedulerRequestStatus =
  | 'idle'
  | 'sending'
  | 'rate_limited'
  | 'error'
  | 'completed';

export interface SchedulerMetrics {
  requestsSent: number;
  duplicatesBlocked: number;
  retriesPerformed: number;
  rateLimitedCount: number;
  maxQueueDepth: number;
  droppedChunks: number;
  pendingCount: number;
  lastLatencyMs: number | null;
  averageLatencyMs: number | null;
  lastRequestTimestamp: number | null;
  lastHttpStatus: number | null;
  lastError: string | null;
  requestStatus: SchedulerRequestStatus;
  cooldownRemainingMs: number;
  completedSegmentsCount: number;
  finalChunkProcessed: boolean;
}

export interface SchedulerCallbacks {
  onSegmentFinalized: (
    orderedFullTranscript: string,
    latestSegment: TranscriptSegment,
    allSegments: TranscriptSegment[],
  ) => void;
  onStatusChange?: (state: {
    pendingCount: number;
    retryWaitMs: number;
    rateLimited: boolean;
    metrics: SchedulerMetrics;
  }) => void;
  onChunkFailed: (chunk: QueuedAudioChunk, errorMessage: string, retryable: boolean) => void;
  getPreviousTail: () => string;
}

export interface SchedulerOptions {
  maxQueueSize?: number;
  minIntervalMs?: number;
  maxRetries?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  /** Disable random jitter cleanly in deterministic unit tests */
  jitterFraction?: number;
  transcribeFn?: (req: {
    audioBase64: string;
    mimeType: string;
    inputLanguage: InputLanguage;
    outputScript: OutputScript;
    previousTail?: string;
    chunkSeq?: number;
    sessionId?: string;
  }) => Promise<ServerTranscribeResponse>;
  sleepFn?: (ms: number) => Promise<void>;
  nowFn?: () => number;
  sessionId?: string;
}

export function computeAudioDigest(seq: number, base64: string): string {
  let hash = 2166136261;
  const step = Math.max(1, Math.floor(base64.length / 256));
  for (let i = 0; i < base64.length; i += step) {
    hash ^= base64.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${seq}:${base64.length}:${(hash >>> 0).toString(16)}`;
}

export class TranscriptionScheduler {
  private readonly maxQueueSize: number;
  private readonly minIntervalMs: number;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly jitterFraction: number;
  private readonly transcribeFn: NonNullable<SchedulerOptions['transcribeFn']>;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly nowFn: () => number;
  private sessionId: string;

  private queue: QueuedAudioChunk[] = [];
  private seenDigests = new Set<string>();
  private seenSeqs = new Set<number>();
  private completedSegments = new Map<number, TranscriptSegment>();
  private runningPromise: Promise<void> | null = null;
  private disposed = false;
  private epoch = 0;
  private lastRequestEndMs = 0;
  private cooldownUntilMs = 0;
  private totalLatencyMs = 0;
  private successfulResponses = 0;

  private metrics: SchedulerMetrics = this.createInitialMetrics();

  constructor(
    private readonly callbacks: SchedulerCallbacks,
    options?: SchedulerOptions,
  ) {
    this.maxQueueSize = options?.maxQueueSize ?? 12;
    this.minIntervalMs = options?.minIntervalMs ?? 1600;
    this.maxRetries = options?.maxRetries ?? 3;
    this.baseBackoffMs = options?.baseBackoffMs ?? 2000;
    this.maxBackoffMs = options?.maxBackoffMs ?? 20_000;
    this.jitterFraction = options?.jitterFraction ?? 0.25;
    this.transcribeFn = options?.transcribeFn ?? transcribeChunkViaServer;
    this.sleepFn =
      options?.sleepFn ??
      ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.nowFn = options?.nowFn ?? (() => Date.now());
    this.sessionId = options?.sessionId ?? this.createSessionId();
  }

  private createInitialMetrics(): SchedulerMetrics {
    return {
      requestsSent: 0,
      duplicatesBlocked: 0,
      retriesPerformed: 0,
      rateLimitedCount: 0,
      maxQueueDepth: 0,
      droppedChunks: 0,
      pendingCount: 0,
      lastLatencyMs: null,
      averageLatencyMs: null,
      lastRequestTimestamp: null,
      lastHttpStatus: null,
      lastError: null,
      requestStatus: 'idle',
      cooldownRemainingMs: 0,
      completedSegmentsCount: 0,
      finalChunkProcessed: false,
    };
  }

  enqueue(
    chunk: Omit<QueuedAudioChunk, 'digest'>,
  ): {accepted: boolean; reason?: 'duplicate' | 'queue_full' | 'disposed' | 'empty'} {
    if (this.disposed) {
      return {accepted: false, reason: 'disposed'};
    }
    if (!chunk.audioBase64 || chunk.durationMs <= 0) {
      return {accepted: false, reason: 'empty'};
    }

    const digest = computeAudioDigest(chunk.seq, chunk.audioBase64);
    if (this.seenSeqs.has(chunk.seq) || this.seenDigests.has(digest)) {
      this.metrics.duplicatesBlocked += 1;
      return {accepted: false, reason: 'duplicate'};
    }

    if (this.queue.length >= this.maxQueueSize) {
      this.metrics.droppedChunks += 1;
      return {accepted: false, reason: 'queue_full'};
    }

    this.seenSeqs.add(chunk.seq);
    this.seenDigests.add(digest);
    this.queue.push({...chunk, digest, sessionId: this.sessionId});
    this.metrics.finalChunkProcessed = false;
    this.metrics.pendingCount = this.queue.length + (this.runningPromise ? 1 : 0);
    if (this.queue.length > this.metrics.maxQueueDepth) {
      this.metrics.maxQueueDepth = this.queue.length;
    }

    this.notifyStatus(0, false);
    this.ensureRunning();
    return {accepted: true};
  }

  async drain(): Promise<void> {
    while (this.runningPromise) {
      await this.runningPromise;
    }
  }

  retryChunk(chunk: QueuedAudioChunk): boolean {
    if (this.disposed || this.queue.length >= this.maxQueueSize) {
      return false;
    }
    this.seenSeqs.delete(chunk.seq);
    this.seenDigests.delete(chunk.digest);
    this.cooldownUntilMs = 0;
    this.metrics.lastError = null;
    return this.enqueue(chunk).accepted;
  }

  reset(): void {
    this.epoch += 1;
    this.sessionId = this.createSessionId();
    this.queue = [];
    this.seenDigests.clear();
    this.seenSeqs.clear();
    this.completedSegments.clear();
    this.lastRequestEndMs = 0;
    this.cooldownUntilMs = 0;
    this.totalLatencyMs = 0;
    this.successfulResponses = 0;
    this.metrics = this.createInitialMetrics();
    this.notifyStatus(0, false);
  }

  dispose(): void {
    this.disposed = true;
    this.epoch += 1;
    this.queue = [];
    this.metrics.pendingCount = 0;
  }

  private createSessionId(): string {
    return `voice-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  getMetrics(): SchedulerMetrics {
    const cooldownRemainingMs = Math.max(0, this.cooldownUntilMs - this.nowFn());
    return {
      ...this.metrics,
      cooldownRemainingMs,
    };
  }

  getOrderedTranscript(): {text: string; segments: TranscriptSegment[]} {
    const ordered = [...this.completedSegments.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, seg]) => seg);

    let merged = '';
    for (const seg of ordered) {
      merged = mergeTranscriptChunk(merged, seg.text).merged;
    }
    return {text: merged, segments: ordered};
  }

  private ensureRunning(): void {
    if (this.runningPromise) return;
    const runEpoch = this.epoch;
    this.runningPromise = this.processLoop(runEpoch).finally(() => {
      this.runningPromise = null;
      if (this.epoch === runEpoch) {
        this.metrics.pendingCount = this.queue.length;
        if (this.queue.length === 0 && !this.disposed) {
          this.metrics.finalChunkProcessed = this.metrics.requestsSent > 0;
          if (this.metrics.requestStatus === 'sending') {
            this.metrics.requestStatus = 'completed';
          }
        }
        this.notifyStatus(0, false);
        if (!this.disposed && this.queue.length > 0) {
          this.ensureRunning();
        }
      }
    });
  }

  private notifyStatus(retryWaitMs: number, rateLimited: boolean): void {
    this.callbacks.onStatusChange?.({
      pendingCount: this.metrics.pendingCount,
      retryWaitMs,
      rateLimited,
      metrics: this.getMetrics(),
    });
  }

  private async waitForPacingAndCooldown(runEpoch: number): Promise<void> {
    if (this.disposed || this.epoch !== runEpoch) return;
    const now = this.nowFn();
    const pacingWait =
      this.lastRequestEndMs > 0
        ? Math.max(0, this.lastRequestEndMs + this.minIntervalMs - now)
        : 0;
    const cooldownWait = Math.max(0, this.cooldownUntilMs - now);
    const waitMs = Math.max(pacingWait, cooldownWait);
    if (waitMs > 0) {
      if (cooldownWait > 0) {
        this.metrics.requestStatus = 'rate_limited';
      }
      this.notifyStatus(waitMs, cooldownWait > 0);
      await this.sleepFn(waitMs);
    }
  }

  private computeBackoffMs(attempt: number, retryAfterSec?: number): number {
    const exp = Math.min(
      this.maxBackoffMs,
      this.baseBackoffMs * Math.pow(2, attempt - 1),
    );
    const jitter =
      this.jitterFraction > 0
        ? exp * this.jitterFraction * Math.random()
        : 0;
    const serverFloor = retryAfterSec ? retryAfterSec * 1000 : 0;
    return Math.min(this.maxBackoffMs, Math.max(serverFloor, Math.round(exp + jitter)));
  }

  private async processLoop(runEpoch: number): Promise<void> {
    while (!this.disposed && this.epoch === runEpoch && this.queue.length > 0) {
      const chunk = this.queue.shift()!;
      this.metrics.pendingCount = this.queue.length + 1;
      let attempt = 0;
      let completed = false;

      while (!this.disposed && this.epoch === runEpoch && !completed) {
        await this.waitForPacingAndCooldown(runEpoch);
        if (this.disposed || this.epoch !== runEpoch) break;

        this.metrics.requestsSent += 1;
        this.metrics.requestStatus = 'sending';
        const t0 = this.nowFn();
        this.metrics.lastRequestTimestamp = t0;
        this.notifyStatus(0, false);

        try {
          const res = await this.transcribeFn({
            audioBase64: chunk.audioBase64,
            mimeType: chunk.mimeType,
            inputLanguage: chunk.inputLanguage,
            outputScript: chunk.outputScript,
            previousTail: this.callbacks.getPreviousTail(),
            chunkSeq: chunk.seq,
            sessionId: chunk.sessionId,
          });
          if (this.disposed || this.epoch !== runEpoch) break;

          this.lastRequestEndMs = this.nowFn();
          const latency = res.processingMs || Math.max(1, this.lastRequestEndMs - t0);
          this.metrics.lastLatencyMs = latency;
          this.totalLatencyMs += latency;
          this.successfulResponses += 1;
          this.metrics.averageLatencyMs = Math.round(
            this.totalLatencyMs / this.successfulResponses,
          );
          this.metrics.lastHttpStatus = 200;
          this.metrics.lastError = null;
          this.metrics.requestStatus = 'completed';

          const cleaned = postProcessTranscript(res.transcript);
          if (cleaned) {
            const seg: TranscriptSegment = {
              seq: chunk.seq,
              text: cleaned,
              timestampMs: this.lastRequestEndMs,
              engine: 'server',
              processingMs: latency,
            };
            this.completedSegments.set(chunk.seq, seg);
            this.metrics.completedSegmentsCount = this.completedSegments.size;
            const ordered = this.getOrderedTranscript();
            this.callbacks.onSegmentFinalized(
              ordered.text,
              seg,
              ordered.segments,
            );
          }
          completed = true;
        } catch (err) {
          if (this.disposed || this.epoch !== runEpoch) break;

          this.lastRequestEndMs = this.nowFn();
          const isServerErr = err instanceof ServerTranscribeError;
          const retryable = isServerErr ? err.retryable : true;
          const status = isServerErr ? err.status : 0;
          const retryAfterSec = isServerErr ? err.retryAfterSec : undefined;
          const msg =
            err instanceof Error ? err.message : 'Audio chunk transcription failed.';

          this.metrics.lastHttpStatus = status || null;
          this.metrics.lastError = msg;

          if (status === 429) {
            this.metrics.rateLimitedCount += 1;
          }

          if (retryable && attempt < this.maxRetries) {
            attempt += 1;
            this.metrics.retriesPerformed += 1;
            const backoffMs = this.computeBackoffMs(attempt, retryAfterSec);
            this.cooldownUntilMs = this.nowFn() + backoffMs;
            this.metrics.requestStatus = status === 429 ? 'rate_limited' : 'error';
            this.notifyStatus(backoffMs, status === 429);
            await this.sleepFn(backoffMs);
            continue;
          }

          this.metrics.requestStatus = status === 429 ? 'rate_limited' : 'error';
          const userMsg =
            status === 429
              ? 'Speech service quota is temporarily full. Your audio chunk and existing transcript remain safely in session memory — wait briefly, retry manually, or switch to Browser Speech.'
              : msg;
          this.callbacks.onChunkFailed(chunk, userMsg, retryable);
          completed = true;
        }
      }
    }
  }
}
