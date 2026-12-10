import {
  BoundedAudioChunker,
  type AudioChunkPayload,
} from './audioChunker';
import type {
  AudioDeviceInfo,
  InputLanguage,
  OutputScript,
} from '../../types/voice';

export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

export interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

export interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart?: (() => void) | null;
  onaudiostart?: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
  onaudioend?: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

export type MicrophonePermissionQueryState =
  | 'granted'
  | 'denied'
  | 'prompt'
  | 'unsupported';

export interface MicrophoneDiagnostics {
  isSecureContext: boolean;
  hasMediaDevices: boolean;
  hasGetUserMedia: boolean;
  isEmbeddedIframe: boolean;
  permissionsPolicyMic: boolean | null;
  permissionState: MicrophonePermissionQueryState;
  currentUrl: string;
}

export type MicrophoneErrorReason =
  | 'insecure-context'
  | 'api-unsupported'
  | 'iframe-policy-blocked'
  | 'browser-denied'
  | 'prompt-dismissed-or-blocked'
  | 'no-device'
  | 'hardware-busy'
  | 'overconstrained'
  | 'security-error'
  | 'aborted'
  | 'device-disconnected'
  | 'unknown';

export interface MappedMicrophoneError {
  code: 'not-permitted' | 'unavailable' | 'error';
  reason: MicrophoneErrorReason;
  errorName: string;
  message: string;
  actionHint: string;
}

export interface VoiceServerHealth {
  ok: boolean;
  serverTranscribeConfigured: boolean;
  model: string;
  fallbackModels?: string[];
  maxChunkBytes: number;
}

export interface ServerTranscribeRequest {
  audioBase64: string;
  mimeType: string;
  inputLanguage: InputLanguage;
  outputScript: OutputScript;
  previousTail?: string;
  chunkSeq?: number;
  /** Per-recording identity used to reject/trace stale work end-to-end. */
  sessionId?: string;
}

export interface ServerTranscribeResponse {
  transcript: string;
  model: string;
  chunkSeq: number | null;
  sessionId?: string;
  processingMs: number;
  empty: boolean;
}

export class ServerTranscribeError extends Error {
  readonly status: number;
  readonly retryable: boolean;
  readonly retryAfterSec?: number;
  readonly code: string;

  constructor(
    message: string,
    opts?: {
      status?: number;
      retryable?: boolean;
      retryAfterSec?: number;
      code?: string;
    },
  ) {
    super(message);
    this.name = 'ServerTranscribeError';
    this.status = opts?.status ?? 500;
    this.retryable = opts?.retryable ?? true;
    this.retryAfterSec = opts?.retryAfterSec;
    this.code = opts?.code ?? 'TRANSCRIBE_ERROR';
  }
}

export function getSpeechRecognitionConstructor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionConstructor() !== null;
}

export function detectEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function readMicrophonePermissionsPolicy(): boolean | null {
  if (typeof document === 'undefined') return null;
  const docAny = document as unknown as {
    permissionsPolicy?: {allowsFeature?: (feature: string) => boolean};
    featurePolicy?: {allowsFeature?: (feature: string) => boolean};
  };
  try {
    if (typeof docAny.permissionsPolicy?.allowsFeature === 'function') {
      return docAny.permissionsPolicy.allowsFeature('microphone');
    }
    if (typeof docAny.featurePolicy?.allowsFeature === 'function') {
      return docAny.featurePolicy.allowsFeature('microphone');
    }
  } catch {
    return null;
  }
  return null;
}

export async function fetchVoiceServerHealth(): Promise<VoiceServerHealth> {
  if (typeof fetch !== 'function') {
    return {
      ok: false,
      serverTranscribeConfigured: false,
      model: 'gemini-3.5-transcribe',
      maxChunkBytes: 0,
    };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch('/api/voice/health', {
      method: 'GET',
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        serverTranscribeConfigured: false,
        model: 'gemini-3.5-transcribe',
        maxChunkBytes: 0,
      };
    }
    return (await res.json()) as VoiceServerHealth;
  } catch {
    return {
      ok: false,
      serverTranscribeConfigured: false,
      model: 'gemini-3.5-transcribe',
      maxChunkBytes: 0,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function transcribeChunkViaServer(
  request: ServerTranscribeRequest,
): Promise<ServerTranscribeResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 35_000);
  let res: Response;
  try {
    res = await fetch('/api/voice/transcribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(request),
      signal: controller.signal,
    });
  } catch (err) {
    if (controller.signal.aborted) {
      throw new ServerTranscribeError(
        'Speech transcription request timed out. The queued audio can be retried.',
        {status: 504, retryable: true, code: 'UPSTREAM_TIMEOUT'},
      );
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }

  let data: {
    transcript?: unknown;
    model?: unknown;
    chunkSeq?: number | null;
    processingMs?: number;
    empty?: boolean;
    error?: string;
    retryable?: boolean;
    retryAfterSec?: number;
    code?: string;
  };
  try {
    data = (await res.json()) as typeof data;
  } catch {
    throw new ServerTranscribeError(
      res.ok
        ? 'Transcription server returned invalid JSON response.'
        : `Speech transcription request failed (${res.status}).`,
      {
        status: res.status || 502,
        retryable: res.status >= 500 || res.status === 429,
        code: res.ok ? 'INVALID_PROVIDER_RESPONSE' : 'HTTP_ERROR',
      },
    );
  }

  if (!res.ok) {
    const headerRetry = Number(res.headers?.get?.('Retry-After'));
    const retryAfterSec =
      typeof data.retryAfterSec === 'number' && data.retryAfterSec > 0
        ? data.retryAfterSec
        : Number.isFinite(headerRetry) && headerRetry > 0
          ? headerRetry
          : undefined;

    throw new ServerTranscribeError(
      data.error || `Speech transcription request failed (${res.status}).`,
      {
        status: res.status,
        retryable: Boolean(data.retryable),
        retryAfterSec,
        code: data.code || 'HTTP_ERROR',
      },
    );
  }

  if (!data || typeof data.transcript !== 'string') {
    throw new ServerTranscribeError(
      'Transcription response was missing expected transcript field.',
      {
        status: 502,
        retryable: false,
        code: 'INVALID_PROVIDER_RESPONSE',
      },
    );
  }

  return {
    transcript: data.transcript,
    model: typeof data.model === 'string' ? data.model : 'gemini-3.1-flash-lite',
    chunkSeq: data.chunkSeq ?? request.chunkSeq ?? null,
    sessionId: request.sessionId,
    processingMs: typeof data.processingMs === 'number' ? data.processingMs : 0,
    empty: Boolean(data.empty),
  };
}

/**
 * Queries read-only browser & iframe microphone capability state without ever
 * calling getUserMedia().
 */
export async function getMicrophoneDiagnostics(): Promise<MicrophoneDiagnostics> {
  const isSecureContext =
    typeof window !== 'undefined' ? Boolean(window.isSecureContext) : true;
  const hasMediaDevices =
    typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices);
  const hasGetUserMedia =
    hasMediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === 'function';
  const isEmbeddedIframe = detectEmbeddedIframe();
  const permissionsPolicyMic = readMicrophonePermissionsPolicy();
  const currentUrl =
    typeof window !== 'undefined' ? window.location.href : '';

  let permissionState: MicrophonePermissionQueryState = 'unsupported';
  if (
    typeof navigator !== 'undefined' &&
    navigator.permissions &&
    typeof navigator.permissions.query === 'function'
  ) {
    try {
      const status = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });
      if (
        status.state === 'granted' ||
        status.state === 'denied' ||
        status.state === 'prompt'
      ) {
        permissionState = status.state;
      }
    } catch {
      permissionState = 'unsupported';
    }
  }

  return {
    isSecureContext,
    hasMediaDevices,
    hasGetUserMedia,
    isEmbeddedIframe,
    permissionsPolicyMic,
    permissionState,
    currentUrl,
  };
}

export async function enumerateAudioInputDevices(): Promise<AudioDeviceInfo[]> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.enumerateDevices !== 'function'
  ) {
    return [];
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === 'audioinput')
      .map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label || `Microphone ${idx + 1}`,
      }));
  } catch {
    return [];
  }
}

export interface AudioCaptureDiagnostics {
  trackState: 'live' | 'ended' | 'none';
  trackEnabled: boolean;
  trackLabel: string;
  audioContextState: string;
  sampleRate: number;
  capturedSampleCount: number;
  capturedDurationSec: number;
  bufferedSamples: number;
  generatedChunkCount: number;
  lastChunkDurationMs: number;
  lastChunkBytes: number;
  peakRms: number;
  actualAudioDetected: boolean;
  noiseFloorRms: number;
  speechDetected: boolean;
  inputQuality: 'no-signal' | 'quiet' | 'usable' | 'strong';
}

export interface AudioCaptureHandle {
  stream: MediaStream;
  audioContext: AudioContext | null;
  analyser: AnalyserNode | null;
  isActive: () => boolean;
  getLevelNorm: () => number;
  getWaveformBins: (target: Uint8Array) => boolean;
  getDiagnostics: () => AudioCaptureDiagnostics;
  setPaused: (paused: boolean) => void;
  flushBufferedAudio: () => AudioChunkPayload | null;
  stop: () => void;
}

export function mapMicrophoneError(
  err: unknown,
  diagnostics?: Partial<MicrophoneDiagnostics>,
): MappedMicrophoneError {
  const isSecure =
    diagnostics?.isSecureContext ??
    (typeof window !== 'undefined' ? Boolean(window.isSecureContext) : true);
  const hasMedia =
    diagnostics?.hasMediaDevices ??
    (typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices));
  const hasGUM =
    diagnostics?.hasGetUserMedia ??
    (hasMedia && typeof navigator.mediaDevices.getUserMedia === 'function');
  const isEmbeddedIframe =
    diagnostics?.isEmbeddedIframe ?? detectEmbeddedIframe();
  const permissionsPolicyMic =
    diagnostics?.permissionsPolicyMic ?? readMicrophonePermissionsPolicy();
  const permissionState = diagnostics?.permissionState ?? 'unsupported';

  const errorName =
    err && typeof err === 'object' && 'name' in err
      ? String((err as {name: unknown}).name)
      : err instanceof Error
        ? err.name
        : 'Error';
  const rawMsg =
    err && typeof err === 'object' && 'message' in err
      ? String((err as {message: unknown}).message || '')
      : '';

  if (!isSecure) {
    return {
      code: 'error',
      reason: 'insecure-context',
      errorName,
      message: 'Microphone access requires a secure context (HTTPS or localhost).',
      actionHint: 'Open this application over HTTPS or localhost and try again.',
    };
  }

  if (!hasMedia || !hasGUM) {
    return {
      code: 'unavailable',
      reason: 'api-unsupported',
      errorName,
      message:
        'Audio capture is unsupported because navigator.mediaDevices.getUserMedia is unavailable in this browser.',
      actionHint:
        'Use a modern Chromium/Chrome, Edge, or Firefox browser with MediaDevices support.',
    };
  }

  if (
    permissionsPolicyMic === false &&
    (errorName === 'NotAllowedError' ||
      errorName === 'PermissionDeniedError' ||
      errorName === 'SecurityError' ||
      !err)
  ) {
    return {
      code: 'not-permitted',
      reason: 'iframe-policy-blocked',
      errorName,
      message:
        'Embedded preview frame is blocking microphone access (iframe Permissions Policy disallowed microphone).',
      actionHint:
        'Enable microphone frame permission in the host preview or open Masti मज्जा HUB in a standalone browser tab.',
    };
  }

  if (errorName === 'NotAllowedError' || errorName === 'PermissionDeniedError') {
    if (permissionState === 'denied') {
      return {
        code: 'not-permitted',
        reason: 'browser-denied',
        errorName,
        message:
          'Microphone permission is blocked in your browser site settings.',
        actionHint:
          'Click the lock/microphone icon in your browser address bar, set Microphone to Allow, and retry.',
      };
    }

    if (isEmbeddedIframe && /policy|permissions|disallowed|feature/i.test(rawMsg)) {
      return {
        code: 'not-permitted',
        reason: 'iframe-policy-blocked',
        errorName,
        message:
          'Embedded preview host blocked microphone permission before a browser prompt could open.',
        actionHint:
          'Open the preview URL in a standalone browser tab or enable frame microphone delegation.',
      };
    }

    return {
      code: 'not-permitted',
      reason: 'prompt-dismissed-or-blocked',
      errorName,
      message: isEmbeddedIframe
        ? 'Microphone permission was not granted inside the preview frame.'
        : 'Microphone permission was dismissed or blocked by the browser.',
      actionHint: isEmbeddedIframe
        ? 'Allow the browser microphone prompt if shown, or open Masti मज्जा HUB in a standalone tab.'
        : 'Click Start Recording again and choose Allow when Chrome prompts for microphone access.',
    };
  }

  if (errorName === 'SecurityError') {
    return {
      code: 'not-permitted',
      reason: 'security-error',
      errorName,
      message: 'Browser security policy blocked microphone capture.',
      actionHint:
        'Verify HTTPS context and iframe Permissions-Policy settings, or open in a standalone tab.',
    };
  }

  if (errorName === 'NotFoundError' || errorName === 'DevicesNotFoundError') {
    return {
      code: 'unavailable',
      reason: 'no-device',
      errorName,
      message:
        'No microphone input device was detected. Connect a microphone and try again.',
      actionHint:
        'Check your OS audio input settings, plug in a microphone, and click Refresh Microphones.',
    };
  }

  if (errorName === 'NotReadableError' || errorName === 'TrackStartError') {
    return {
      code: 'error',
      reason: 'hardware-busy',
      errorName,
      message:
        'Microphone hardware is busy, muted at the OS level, or locked by another app.',
      actionHint:
        'Close other video/audio apps using the microphone and retry recording.',
    };
  }

  if (
    errorName === 'OverconstrainedError' ||
    errorName === 'ConstraintNotSatisfiedError'
  ) {
    return {
      code: 'error',
      reason: 'overconstrained',
      errorName,
      message:
        'The selected microphone device is unavailable or cannot satisfy the audio request.',
      actionHint:
        'Switch Microphone Device back to System Default Microphone and try again.',
    };
  }

  if (errorName === 'AbortError') {
    return {
      code: 'error',
      reason: 'aborted',
      errorName,
      message: 'Microphone initialization was interrupted before audio capture began.',
      actionHint: 'Click Start Recording to try acquiring the microphone again.',
    };
  }

  if (errorName === 'DeviceDisconnectedError') {
    return {
      code: 'unavailable',
      reason: 'device-disconnected',
      errorName,
      message: 'Active microphone was disconnected during recording.',
      actionHint:
        'Reconnect your microphone or select System Default Microphone to continue.',
    };
  }

  return {
    code: 'error',
    reason: 'unknown',
    errorName,
    message: rawMsg || 'Unable to access microphone.',
    actionHint: 'Check microphone connection and browser permissions, then retry.',
  };
}

export async function startMicrophoneAnalyser(
  deviceId?: string,
  onTrackEnded?: () => void,
  onAudioChunk?: (chunk: AudioChunkPayload) => void,
): Promise<AudioCaptureHandle> {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    throw Object.assign(
      new Error('Microphone access requires HTTPS or localhost.'),
      {name: 'SecurityError'},
    );
  }
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    throw Object.assign(
      new Error('navigator.mediaDevices.getUserMedia is unavailable.'),
      {name: 'NotFoundError'},
    );
  }

  // Request simplest clean audio constraint by default on user action
  const audio = {
    ...(deviceId ? {deviceId: {exact: deviceId}} : {}),
    channelCount: {ideal: 1},
    sampleRate: {ideal: 16000},
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  };
  const constraints: MediaStreamConstraints = {audio};

  const stream = await navigator.mediaDevices.getUserMedia(constraints);

  let audioContext: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let processorNode: ScriptProcessorNode | null = null;
  let silentGainNode: GainNode | null = null;
  let stopped = false;
  let paused = false;
  let capturedSampleCount = 0;
  let sourceSampleRate = 16000;
  let capturePeakRms = 0;

  const chunker = onAudioChunk
    ? new BoundedAudioChunker({
        onChunk: onAudioChunk,
        minPauseCutSec: 1.8,
        silenceTriggerSec: 0.62,
        maxSegmentSec: 9.5,
        overlapSec: 0.3,
        speechRmsThreshold: 0.0035,
        noiseFloorMultiplier: 3.2,
      })
    : null;

  const tracks = stream.getAudioTracks();
  if (tracks.length === 0) {
    stream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        // Ignore cleanup errors
      }
    });
    throw Object.assign(new Error('No active audio track returned by microphone.'), {
      name: 'NotFoundError',
    });
  }

  const handleEnded = () => {
    if (stopped) return;
    onTrackEnded?.();
  };
  tracks.forEach((track) => {
    track.addEventListener?.('ended', handleEnded);
  });

  try {
    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext ||
          (window as unknown as {webkitAudioContext?: typeof AudioContext})
            .webkitAudioContext
        : undefined;
    if (AudioCtx) {
      audioContext = new AudioCtx();
      if (audioContext.state === 'suspended') {
        await audioContext.resume();
      }
      sourceSampleRate = audioContext.sampleRate || 48000;
      sourceNode = audioContext.createMediaStreamSource(stream);
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      sourceNode.connect(analyser);

      if (
        chunker &&
        typeof audioContext.createScriptProcessor === 'function' &&
        typeof audioContext.createGain === 'function'
      ) {
        processorNode = audioContext.createScriptProcessor(4096, 1, 1);
        silentGainNode = audioContext.createGain();
        silentGainNode.gain.value = 0;
        processorNode.onaudioprocess = (ev) => {
          if (stopped || paused) return;
          const channel = ev.inputBuffer?.getChannelData(0);
          if (channel && channel.length > 0) {
            capturedSampleCount += channel.length;
            let sumSq = 0;
            for (let i = 0; i < channel.length; i += 1) {
              sumSq += channel[i] * channel[i];
            }
            const frameRms = Math.sqrt(sumSq / channel.length);
            if (frameRms > capturePeakRms) {
              capturePeakRms = frameRms;
            }
            chunker.pushFrame(channel, sourceSampleRate);
          }
        };
        sourceNode.connect(processorNode);
        processorNode.connect(silentGainNode);
        silentGainNode.connect(audioContext.destination);
      }
    }
  } catch {
    // Allow recording even if AudioContext visualization is restricted
    if (audioContext && audioContext.state !== 'closed') {
      void audioContext.close().catch(() => undefined);
    }
    audioContext = null;
    analyser = null;
    sourceNode = null;
    processorNode = null;
    silentGainNode = null;
  }

  const scratchBins = analyser ? new Uint8Array(analyser.frequencyBinCount) : null;

  return {
    stream,
    audioContext,
    analyser,
    isActive: () => {
      if (stopped) return false;
      const currentTracks = stream.getAudioTracks();
      return (
        currentTracks.length > 0 &&
        currentTracks.some((t) => t.readyState === 'live')
      );
    },
    getLevelNorm: () => {
      if (!analyser || !scratchBins || stopped || paused) return 0;
      analyser.getByteTimeDomainData(scratchBins);
      let sumSq = 0;
      for (let i = 0; i < scratchBins.length; i += 1) {
        const centered = (scratchBins[i] - 128) / 128;
        sumSq += centered * centered;
      }
      return Math.min(1, Math.sqrt(sumSq / scratchBins.length) * 2.4);
    },
    getWaveformBins: (target: Uint8Array) => {
      if (!analyser || stopped || paused) return false;
      const buf = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteTimeDomainData(buf);
      const limit = Math.min(target.length, buf.length);
      for (let i = 0; i < limit; i += 1) {
        target[i] = buf[i];
      }
      return true;
    },
    getDiagnostics: () => {
      const activeTrack = stream.getAudioTracks()[0];
      const chunkStats = chunker?.getStats();
      const peakRms = Math.max(capturePeakRms, chunkStats?.peakRms ?? 0);
      return {
        trackState: activeTrack
          ? activeTrack.readyState === 'live'
            ? 'live'
            : 'ended'
          : 'none',
        trackEnabled: Boolean(activeTrack?.enabled),
        trackLabel: activeTrack?.label || 'System Default Microphone',
        audioContextState: audioContext ? audioContext.state : 'unavailable',
        sampleRate: audioContext ? sourceSampleRate : 0,
        capturedSampleCount,
        capturedDurationSec:
          sourceSampleRate > 0
            ? Number((capturedSampleCount / sourceSampleRate).toFixed(2))
            : 0,
        bufferedSamples: chunkStats?.bufferedSamples ?? 0,
        generatedChunkCount: chunkStats?.generatedChunks ?? 0,
        lastChunkDurationMs: chunkStats?.lastChunkDurationMs ?? 0,
        lastChunkBytes: chunkStats?.lastChunkBytes ?? 0,
        peakRms,
        actualAudioDetected: capturedSampleCount > 0 && peakRms >= 0.003,
        noiseFloorRms: chunkStats?.noiseFloorRms ?? 0,
        speechDetected: chunkStats?.hasDetectedSpeech ?? false,
        inputQuality:
          capturedSampleCount === 0 || peakRms < 0.0015
            ? 'no-signal'
            : peakRms < 0.006
              ? 'quiet'
              : peakRms < 0.08
                ? 'usable'
                : 'strong',
      };
    },
    setPaused: (nextPaused: boolean) => {
      if (paused === nextPaused) return;
      if (nextPaused) {
        paused = true;
        chunker?.flush();
      } else {
        paused = false;
        if (audioContext && audioContext.state === 'suspended') {
          void audioContext.resume().catch(() => undefined);
        }
      }
    },
    flushBufferedAudio: () => {
      return chunker?.flush() ?? null;
    },
    stop: () => {
      if (stopped) return;
      stopped = true;
      tracks.forEach((track) => {
        track.removeEventListener?.('ended', handleEnded);
      });
      try {
        if (processorNode) {
          processorNode.onaudioprocess = null;
          processorNode.disconnect();
        }
        silentGainNode?.disconnect();
        sourceNode?.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      chunker?.reset();
      if (audioContext && audioContext.state !== 'closed') {
        void audioContext.close().catch(() => undefined);
      }
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
    },
  };
}
