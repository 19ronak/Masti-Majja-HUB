/**
 * Bounded 16 kHz mono PCM16 WAV audio chunker.
 *
 * Tuned from real microphone RMS measurements:
 * - Room silence floor after WebRTC AEC/NS is ~0.0002–0.0020 RMS.
 * - Quiet laptop/headset speech is ~0.005–0.015 RMS; normal speech is ~0.015–0.12 RMS.
 * - minPauseCutSec=2.4s + silenceTriggerSec=0.75s provides responsive sentence cuts
 *   without overwhelming API quotas, while flush() preserves short <1s recordings.
 */

export const TARGET_SAMPLE_RATE = 16000;

export interface AudioChunkPayload {
  seq: number;
  wavBytes: Uint8Array;
  base64: string;
  mimeType: 'audio/wav';
  durationMs: number;
  hasOverlapLead: boolean;
  rmsPeak: number;
}

export interface ChunkerStats {
  bufferedSamples: number;
  generatedChunks: number;
  lastChunkDurationMs: number;
  lastChunkBytes: number;
  peakRms: number;
  noiseFloorRms: number;
  hasDetectedSpeech: boolean;
}

export interface ChunkerOptions {
  targetSampleRate?: number;
  /** Minimum speech duration before pause-based boundary cut (default 2.4s) */
  minPauseCutSec?: number;
  /** Silence duration that triggers a clean sentence/phrase cut (default 0.75s) */
  silenceTriggerSec?: number;
  /** Maximum segment length before forced overlap cut (default 10.0s) */
  maxSegmentSec?: number;
  /** Overlap tail kept only after forced mid-speech cuts (default 0.25s) */
  overlapSec?: number;
  /** Minimum RMS floor; the effective threshold adapts to the measured ambient noise floor. */
  speechRmsThreshold?: number;
  /** Multiplier applied to the adaptive ambient noise floor. */
  noiseFloorMultiplier?: number;
  onChunk: (chunk: AudioChunkPayload) => void;
}

export function resampleLinear(
  input: Float32Array,
  fromRate: number,
  toRate: number,
): Float32Array {
  if (input.length === 0 || fromRate <= 0 || toRate <= 0) {
    return new Float32Array(0);
  }
  if (fromRate === toRate) {
    return input;
  }
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const srcIdx = i * ratio;
    const low = Math.floor(srcIdx);
    const high = Math.min(input.length - 1, low + 1);
    const frac = srcIdx - low;
    out[i] = input[low] * (1 - frac) + input[high] * frac;
  }
  return out;
}

export function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const v = samples[i];
    sumSq += v * v;
  }
  return Math.sqrt(sumSq / samples.length);
}

export function encodeWavPcm16(
  samples: Float32Array,
  sampleRate = TARGET_SAMPLE_RATE,
): Uint8Array {
  const dataBytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

export function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export class BoundedAudioChunker {
  private readonly targetRate: number;
  private readonly minPauseCutSamples: number;
  private readonly silenceTriggerSamples: number;
  private readonly maxSegmentSamples: number;
  private readonly overlapSamples: number;
  private readonly speechRmsThreshold: number;
  private readonly noiseFloorMultiplier: number;
  private noiseFloorRms = 0.0012;
  private readonly onChunk: (chunk: AudioChunkPayload) => void;

  private chunks: Float32Array[] = [];
  private totalSamples = 0;
  private voicedSamples = 0;
  private trailingSilenceSamples = 0;
  private peakRms = 0;
  private sessionPeakRms = 0;
  private hasDetectedSpeech = false;
  private nextSeq = 0;
  private nextChunkHasOverlap = false;
  private generatedChunks = 0;
  private lastChunkDurationMs = 0;
  private lastChunkBytes = 0;

  constructor(options: ChunkerOptions) {
    this.targetRate = options.targetSampleRate ?? TARGET_SAMPLE_RATE;
    this.minPauseCutSamples = Math.round((options.minPauseCutSec ?? 2.4) * this.targetRate);
    this.silenceTriggerSamples = Math.round(
      (options.silenceTriggerSec ?? 0.75) * this.targetRate,
    );
    this.maxSegmentSamples = Math.round((options.maxSegmentSec ?? 10.0) * this.targetRate);
    this.overlapSamples = Math.round((options.overlapSec ?? 0.25) * this.targetRate);
    this.speechRmsThreshold = options.speechRmsThreshold ?? 0.0035;
    this.noiseFloorMultiplier = options.noiseFloorMultiplier ?? 3.2;
    this.onChunk = options.onChunk;
  }

  pushFrame(frame: Float32Array, sourceSampleRate: number): void {
    if (frame.length === 0) return;
    const mono16k = resampleLinear(frame, sourceSampleRate, this.targetRate);
    if (mono16k.length === 0) return;

    const rms = computeRms(mono16k);
    if (rms > this.peakRms) {
      this.peakRms = rms;
    }
    if (rms > this.sessionPeakRms) {
      this.sessionPeakRms = rms;
    }

    // Track quieter ambient conditions continuously, but never let the adaptive
    // floor rise above the minimum speech floor. This preserves quiet consonants
    // while rejecting stable room noise and fan hum.
    if (rms < this.speechRmsThreshold * 1.6 && !this.hasDetectedSpeech) {
      this.noiseFloorRms = this.noiseFloorRms * 0.92 + rms * 0.08;
    }
    const adaptiveThreshold = Math.max(
      this.speechRmsThreshold,
      Math.min(0.035, this.noiseFloorRms * this.noiseFloorMultiplier),
    );
    if (rms >= adaptiveThreshold) {
      this.hasDetectedSpeech = true;
      this.voicedSamples += mono16k.length;
      this.trailingSilenceSamples = 0;
    } else {
      this.trailingSilenceSamples += mono16k.length;
    }

    const copy = new Float32Array(mono16k.length);
    copy.set(mono16k);
    this.chunks.push(copy);
    this.totalSamples += copy.length;

    // Drop idle silence tail so quiet microphones don't accumulate stale silence buffers
    if (!this.hasDetectedSpeech && this.totalSamples > this.targetRate * 2) {
      this.keepOnlyTail(Math.round(this.targetRate * 0.35));
      this.nextChunkHasOverlap = false;
      return;
    }

    // Natural pause cut after phrase speech (>= 2.4s) & silence boundary (>= 0.75s)
    if (
      this.hasDetectedSpeech &&
      this.totalSamples >= this.minPauseCutSamples &&
      this.trailingSilenceSamples >= this.silenceTriggerSamples
    ) {
      if (this.voicedSamples >= Math.round(this.targetRate * 0.12)) {
        this.emitSegment(false);
      } else {
        this.resetBuffer();
      }
      return;
    }

    // Forced cut during continuous speech -> retain short 0.25s overlap lead
    if (this.hasDetectedSpeech && this.totalSamples >= this.maxSegmentSamples) {
      if (this.voicedSamples >= Math.round(this.targetRate * 0.15)) {
        this.emitSegment(true);
      } else {
        this.resetBuffer();
      }
    }
  }

  flush(): AudioChunkPayload | null {
    // Emit short spoken utterances >= 0.22s cleanly on Pause or Stop
    if (
      !this.hasDetectedSpeech ||
      this.totalSamples < Math.round(this.targetRate * 0.22) ||
      this.voicedSamples < Math.round(this.targetRate * 0.08)
    ) {
      this.resetBuffer();
      return null;
    }
    return this.emitSegment(false);
  }

  reset(): void {
    this.resetBuffer();
    this.nextSeq = 0;
    this.nextChunkHasOverlap = false;
    this.generatedChunks = 0;
    this.lastChunkDurationMs = 0;
    this.lastChunkBytes = 0;
    this.sessionPeakRms = 0;
    this.noiseFloorRms = 0.0012;
  }

  getStats(): ChunkerStats {
    return {
      bufferedSamples: this.totalSamples,
      generatedChunks: this.generatedChunks,
      lastChunkDurationMs: this.lastChunkDurationMs,
      lastChunkBytes: this.lastChunkBytes,
      peakRms: this.sessionPeakRms,
      noiseFloorRms: this.noiseFloorRms,
      hasDetectedSpeech: this.hasDetectedSpeech || this.generatedChunks > 0,
    };
  }

  private concatBuffer(): Float32Array {
    const combined = new Float32Array(this.totalSamples);
    let offset = 0;
    for (const c of this.chunks) {
      combined.set(c, offset);
      offset += c.length;
    }
    return combined;
  }

  private keepOnlyTail(sampleCount: number): void {
    if (sampleCount <= 0 || this.totalSamples === 0) {
      this.resetBuffer();
      return;
    }
    const all = this.concatBuffer();
    const start = Math.max(0, all.length - sampleCount);
    const tail = all.slice(start);
    this.chunks = tail.length > 0 ? [tail] : [];
    this.totalSamples = tail.length;
    this.voicedSamples = 0;
    this.trailingSilenceSamples = 0;
    this.peakRms = computeRms(tail);
    this.hasDetectedSpeech = false;
  }

  private resetBuffer(): void {
    this.chunks = [];
    this.totalSamples = 0;
    this.voicedSamples = 0;
    this.trailingSilenceSamples = 0;
    this.peakRms = 0;
    this.hasDetectedSpeech = false;
  }

  private emitSegment(keepOverlapTail: boolean): AudioChunkPayload {
    const combined = this.concatBuffer();
    const wavBytes = encodeWavPcm16(combined, this.targetRate);
    const durationMs = Math.round((combined.length / this.targetRate) * 1000);
    const payload: AudioChunkPayload = {
      seq: this.nextSeq++,
      wavBytes,
      base64: uint8ToBase64(wavBytes),
      mimeType: 'audio/wav',
      durationMs,
      hasOverlapLead: this.nextChunkHasOverlap,
      rmsPeak: this.peakRms,
    };

    this.generatedChunks += 1;
    this.lastChunkDurationMs = durationMs;
    this.lastChunkBytes = wavBytes.byteLength;

    if (keepOverlapTail && combined.length > this.overlapSamples) {
      const tail = combined.slice(combined.length - this.overlapSamples);
      this.chunks = [tail];
      this.totalSamples = tail.length;
      this.voicedSamples = 0;
      this.trailingSilenceSamples = 0;
      this.peakRms = computeRms(tail);
      this.hasDetectedSpeech = false;
      this.nextChunkHasOverlap = true;
    } else {
      this.resetBuffer();
      this.nextChunkHasOverlap = false;
    }

    this.onChunk(payload);
    return payload;
  }
}
