import {useCallback, useEffect, useRef, useState} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Info,
  Loader2,
  Mic,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Square,
} from 'lucide-react';
import type {AudioChunkPayload} from '../../services/speech/audioChunker';
import {
  blocksFromPlainText,
  computeCharCount,
  computeWordCount,
  createBlankVoiceDocument,
  purgeLegacyPersistentVoiceData,
} from '../../services/speech/documentDb';
import {
  mergeTranscriptChunk,
  postProcessTranscript,
} from '../../services/speech/postProcessor';
import {
  type AudioCaptureDiagnostics,
  type AudioCaptureHandle,
  type MappedMicrophoneError,
  type MicrophoneDiagnostics,
  type SpeechRecognitionInstanceLike,
  type VoiceServerHealth,
  enumerateAudioInputDevices,
  fetchVoiceServerHealth,
  getMicrophoneDiagnostics,
  getSpeechRecognitionConstructor,
  isSpeechRecognitionSupported,
  mapMicrophoneError,
  startMicrophoneAnalyser,
} from '../../services/speech/speechRecognitionService';
import {
  type QueuedAudioChunk,
  type SchedulerMetrics,
  type SchedulerOptions,
  TranscriptionScheduler,
} from '../../services/speech/transcriptionScheduler';
import {
  convertTranscriptScript,
  resolveSpeechLocale,
} from '../../services/speech/transliterator';
import type {
  AudioDeviceInfo,
  DocumentBlock,
  ExportFormat,
  InputLanguage,
  OutputScript,
  SpeechEngineMode,
  VoiceDocument,
  VoiceRecordingStatus,
} from '../../types/voice';
import {DocumentEditor} from './DocumentEditor';
import {ExportPreviewModal} from './ExportPreviewModal';

const METER_TEXT_UPDATE_INTERVAL_MS = 140;
const DIAGNOSTICS_POLL_MS = 250;

function formatTimer(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function formatTimestamp(ts: number | null): string {
  if (!ts) return 'None';
  try {
    return new Date(ts).toLocaleTimeString();
  } catch {
    return String(ts);
  }
}

const EMPTY_CAPTURE_DIAGNOSTICS: AudioCaptureDiagnostics = {
  trackState: 'none',
  trackEnabled: false,
  trackLabel: 'None',
  audioContextState: 'idle',
  sampleRate: 0,
  capturedSampleCount: 0,
  capturedDurationSec: 0,
  bufferedSamples: 0,
  generatedChunkCount: 0,
  lastChunkDurationMs: 0,
  lastChunkBytes: 0,
  peakRms: 0,
  actualAudioDetected: false,
  noiseFloorRms: 0,
  speechDetected: false,
  inputQuality: 'no-signal',
};

export interface VoiceStudioWorkspaceProps {
  /** Optional scheduler overrides for deterministic tests */
  schedulerOptions?: SchedulerOptions;
  /** Optional document builder override for error/retry testing */
  generateDocumentFn?: (
    transcriptText: string,
    outputScript: OutputScript,
    inputLanguage: InputLanguage,
  ) => DocumentBlock[];
}

export function VoiceStudioWorkspace({
  schedulerOptions,
  generateDocumentFn,
}: VoiceStudioWorkspaceProps = {}) {
  const [activeDoc, setActiveDoc] = useState<VoiceDocument>(() =>
    createBlankVoiceDocument('mixed', 'mixed'),
  );

  const [audioDevices, setAudioDevices] = useState<AudioDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>('');
  const [recordingStatus, setRecordingStatus] =
    useState<VoiceRecordingStatus>('idle');
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const [mappedMicError, setMappedMicError] =
    useState<MappedMicrophoneError | null>(null);
  const [micDiagnostics, setMicDiagnostics] =
    useState<MicrophoneDiagnostics | null>(null);
  const [captureDiagnostics, setCaptureDiagnostics] =
    useState<AudioCaptureDiagnostics>(EMPTY_CAPTURE_DIAGNOSTICS);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [interimText, setInterimText] = useState('');

  const [serverHealth, setServerHealth] = useState<VoiceServerHealth | null>(
    null,
  );
  const [enginePreference, setEnginePreference] =
    useState<SpeechEngineMode>('hybrid');
  const [pendingChunksCount, setPendingChunksCount] = useState(0);
  const [rateLimitedWaitSec, setRateLimitedWaitSec] = useState(0);
  const [retryingFailed, setRetryingFailed] = useState(false);
  const [failedChunks, setFailedChunks] = useState<QueuedAudioChunk[]>([]);
  const [schedulerMetrics, setSchedulerMetrics] = useState<SchedulerMetrics | null>(
    null,
  );
  const [browserSegmentCount, setBrowserSegmentCount] = useState(0);
  const [browserSpeechNotice, setBrowserSpeechNotice] = useState<string | null>(
    null,
  );

  const [docGenNotice, setDocGenNotice] = useState<string | null>(null);
  const [docGenError, setDocGenError] = useState<string | null>(null);
  const [docGenSuccess, setDocGenSuccess] = useState<string | null>(null);
  const [exportFormat, setExportFormat] = useState<ExportFormat | null>(null);

  const speechSupported = isSpeechRecognitionSupported();
  const effectiveEngineMode: SpeechEngineMode = (() => {
    const serverReady = Boolean(serverHealth?.serverTranscribeConfigured);
    if (enginePreference === 'browser') {
      return speechSupported ? 'browser' : serverReady ? 'server' : 'browser';
    }
    if (enginePreference === 'server') {
      return serverReady ? 'server' : 'browser';
    }
    if (serverReady && speechSupported) return 'hybrid';
    if (serverReady) return 'server';
    return 'browser';
  })();

  const waveformCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const levelBarRef = useRef<HTMLDivElement | null>(null);
  const levelPercentRef = useRef<HTMLSpanElement | null>(null);
  const lastMeterTextUpdateRef = useRef(0);

  const captureHandleRef = useRef<AudioCaptureHandle | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const consecutiveRecErrorsRef = useRef(0);
  const hybridInterimBufferRef = useRef('');
  const recordingStatusRef = useRef<VoiceRecordingStatus>('idle');
  const activeDocRef = useRef<VoiceDocument>(activeDoc);
  const elapsedSecRef = useRef(elapsedSec);
  const effectiveEngineRef = useRef<SpeechEngineMode>(effectiveEngineMode);
  const baseSessionTranscriptRef = useRef('');
  const sessionEpochRef = useRef(0);

  const rafWaveRef = useRef<number | null>(null);
  const timerIntervalRef = useRef<number | null>(null);
  const diagIntervalRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const requestCancelledRef = useRef(false);

  useEffect(() => {
    recordingStatusRef.current = recordingStatus;
  }, [recordingStatus]);

  useEffect(() => {
    activeDocRef.current = activeDoc;
  }, [activeDoc]);

  useEffect(() => {
    elapsedSecRef.current = elapsedSec;
  }, [elapsedSec]);

  useEffect(() => {
    effectiveEngineRef.current = effectiveEngineMode;
  }, [effectiveEngineMode]);

  const schedulerRef = useRef<TranscriptionScheduler | null>(null);
  if (!schedulerRef.current) {
    schedulerRef.current = new TranscriptionScheduler(
      {
        getPreviousTail: () =>
          activeDocRef.current.originalTranscript.slice(-160),
        onSegmentFinalized: (orderedFullTranscript) => {
          if (!mountedRef.current) return;
          hybridInterimBufferRef.current = '';
          setInterimText('');
          setRecordingError(null);
          setActiveDoc((prev) => {
            const combinedOriginal = baseSessionTranscriptRef.current
              ? mergeTranscriptChunk(
                  baseSessionTranscriptRef.current,
                  orderedFullTranscript,
                ).merged
              : orderedFullTranscript;
            const converted = convertTranscriptScript(
              combinedOriginal,
              prev.outputScript,
              prev.inputLanguage,
            );
            const next: VoiceDocument = {
              ...prev,
              originalTranscript: combinedOriginal,
              convertedTranscript: converted,
              updatedAt: Date.now(),
            };
            activeDocRef.current = next;
            return next;
          });
        },
        onStatusChange: ({pendingCount, retryWaitMs, rateLimited, metrics}) => {
          if (!mountedRef.current) return;
          setPendingChunksCount(pendingCount);
          setSchedulerMetrics(metrics);
          setRateLimitedWaitSec(
            rateLimited && retryWaitMs > 0
              ? Math.max(1, Math.ceil(retryWaitMs / 1000))
              : 0,
          );
        },
        onChunkFailed: (chunk, errorMessage) => {
          if (!mountedRef.current) return;
          setRecordingError(errorMessage);
          setFailedChunks((prev) => {
            if (prev.some((c) => c.seq === chunk.seq && c.digest === chunk.digest)) {
              return prev;
            }
            return [...prev, chunk];
          });
        },
      },
      schedulerOptions,
    );
  }

  const syncCaptureDiagnosticsSnapshot = useCallback(() => {
    if (!mountedRef.current) return;
    if (captureHandleRef.current) {
      setCaptureDiagnostics(captureHandleRef.current.getDiagnostics());
    }
    if (schedulerRef.current) {
      setSchedulerMetrics(schedulerRef.current.getMetrics());
    }
  }, []);

  const refreshDiagnosticsAndMics = useCallback(async () => {
    const [diag, devs] = await Promise.all([
      getMicrophoneDiagnostics(),
      enumerateAudioInputDevices(),
    ]);
    if (!mountedRef.current) return;
    setMicDiagnostics(diag);
    setAudioDevices(devs);
    syncCaptureDiagnosticsSnapshot();
  }, [syncCaptureDiagnosticsSnapshot]);

  useEffect(() => {
    mountedRef.current = true;
    purgeLegacyPersistentVoiceData();
    void refreshDiagnosticsAndMics();
    void fetchVoiceServerHealth().then((health) => {
      if (mountedRef.current) {
        setServerHealth(health);
      }
    });

    const mediaDevs =
      typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    const handleDeviceChange = () => {
      void refreshDiagnosticsAndMics();
    };
    mediaDevs?.addEventListener?.('devicechange', handleDeviceChange);

    const handleBeforeUnload = () => {
      requestCancelledRef.current = true;
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore cleanup error
      }
      captureHandleRef.current?.stop();
      captureHandleRef.current = null;
      schedulerRef.current?.dispose();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      mountedRef.current = false;
      requestCancelledRef.current = true;
      mediaDevs?.removeEventListener?.('devicechange', handleDeviceChange);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (timerIntervalRef.current !== null) {
        window.clearInterval(timerIntervalRef.current);
      }
      if (diagIntervalRef.current !== null) {
        window.clearInterval(diagIntervalRef.current);
      }
      if (rafWaveRef.current !== null) {
        cancelAnimationFrame(rafWaveRef.current);
      }
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore abort cleanup error
      }
      captureHandleRef.current?.stop();
      captureHandleRef.current = null;
      schedulerRef.current?.dispose();
      schedulerRef.current = null;
    };
  }, [refreshDiagnosticsAndMics]);

  useEffect(() => {
    if (recordingStatus === 'recording' || recordingStatus === 'finalizing') {
      if (diagIntervalRef.current !== null) {
        window.clearInterval(diagIntervalRef.current);
      }
      diagIntervalRef.current = window.setInterval(() => {
        syncCaptureDiagnosticsSnapshot();
      }, DIAGNOSTICS_POLL_MS);
    } else if (diagIntervalRef.current !== null) {
      window.clearInterval(diagIntervalRef.current);
      diagIntervalRef.current = null;
    }
    return () => {
      if (diagIntervalRef.current !== null) {
        window.clearInterval(diagIntervalRef.current);
        diagIntervalRef.current = null;
      }
    };
  }, [recordingStatus, syncCaptureDiagnosticsSnapshot]);

  const updateMeterDom = useCallback((norm: number) => {
    const clamped = Math.max(0, Math.min(1, norm));
    if (levelBarRef.current) {
      levelBarRef.current.style.transform = `scaleX(${clamped})`;
    }
    const now = performance.now();
    if (
      levelPercentRef.current &&
      (clamped === 0 ||
        now - lastMeterTextUpdateRef.current >= METER_TEXT_UPDATE_INTERVAL_MS)
    ) {
      lastMeterTextUpdateRef.current = now;
      levelPercentRef.current.textContent = `${Math.round(clamped * 100)}%`;
    }
  }, []);

  const drawWaveformFrame = useCallback(() => {
    const canvas = waveformCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(156, 163, 175, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    const handle = captureHandleRef.current;
    if (handle && recordingStatusRef.current === 'recording') {
      const bins = new Uint8Array(128);
      const ok = handle.getWaveformBins(bins);
      updateMeterDom(handle.getLevelNorm());
      if (ok) {
        ctx.strokeStyle = '#E5A032';
        ctx.lineWidth = 2;
        ctx.beginPath();
        const sliceW = w / bins.length;
        for (let i = 0; i < bins.length; i += 1) {
          const norm = bins[i] / 128.0;
          const y = (norm * h) / 2;
          const x = i * sliceW;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } else {
      updateMeterDom(0);
    }

    if (recordingStatusRef.current === 'recording') {
      rafWaveRef.current = requestAnimationFrame(drawWaveformFrame);
    } else {
      rafWaveRef.current = null;
    }
  }, [updateMeterDom]);

  useEffect(() => {
    drawWaveformFrame();
  }, [drawWaveformFrame]);

  const handleDocChange = useCallback(
    (updater: (prev: VoiceDocument) => VoiceDocument) => {
      setActiveDoc((prev) => {
        const next = updater(prev);
        const withMeta: VoiceDocument = {
          ...next,
          wordCount: computeWordCount(next.blocks),
        };
        activeDocRef.current = withMeta;
        return withMeta;
      });
    },
    [],
  );

  const appendBrowserTranscript = useCallback(
    (rawText: string) => {
      const cleaned = postProcessTranscript(rawText);
      if (!cleaned) return;
      setBrowserSegmentCount((c) => c + 1);
      handleDocChange((prev) => {
        const {merged, addedSegment} = mergeTranscriptChunk(
          prev.originalTranscript,
          cleaned,
        );
        if (!addedSegment) return prev;
        baseSessionTranscriptRef.current = merged;
        return {
          ...prev,
          originalTranscript: merged,
          convertedTranscript: convertTranscriptScript(
            merged,
            prev.outputScript,
            prev.inputLanguage,
          ),
          updatedAt: Date.now(),
        };
      });
    },
    [handleDocChange],
  );

  const handleAudioChunkCaptured = useCallback(
    (chunk: AudioChunkPayload) => {
      syncCaptureDiagnosticsSnapshot();
      if (effectiveEngineRef.current === 'browser') {
        return;
      }
      const scheduler = schedulerRef.current;
      if (!scheduler) return;
      scheduler.enqueue({
        seq: chunk.seq,
        audioBase64: chunk.base64,
        mimeType: chunk.mimeType,
        inputLanguage: activeDocRef.current.inputLanguage,
        outputScript: activeDocRef.current.outputScript,
        durationMs: chunk.durationMs,
      });
    },
    [syncCaptureDiagnosticsSnapshot],
  );

  const startSpeechEngine = useCallback(
    (inputLanguage: InputLanguage, outputScript: OutputScript) => {
      if (effectiveEngineRef.current === 'server') {
        return;
      }
      const RecognitionCtor = getSpeechRecognitionConstructor();
      if (!RecognitionCtor) return;

      // Guard against duplicate recognition instances
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore abort cleanup
        }
        recognitionRef.current = null;
      }

      consecutiveRecErrorsRef.current = 0;
      hybridInterimBufferRef.current = '';
      setBrowserSpeechNotice(null);

      const rec = new RecognitionCtor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.lang = resolveSpeechLocale(inputLanguage, outputScript);

      rec.onstart = () => {
        consecutiveRecErrorsRef.current = 0;
        if (mountedRef.current) setBrowserSpeechNotice(null);
      };
      rec.onaudiostart = () => {
        if (mountedRef.current) setBrowserSpeechNotice(null);
      };
      rec.onspeechstart = () => {
        if (mountedRef.current) setBrowserSpeechNotice(null);
      };
      rec.onspeechend = () => {
        // Speech boundary detected by browser speech engine
      };
      rec.onaudioend = () => {
        // Audio capture ended on recognition instance
      };

      rec.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result[0]?.transcript ?? '';
          if (result.isFinal) {
            if (effectiveEngineRef.current === 'browser') {
              appendBrowserTranscript(text);
            } else {
              // In hybrid mode, hold finalized local text ONLY as interim live preview while server finalizes
              const piece = text.trim();
              if (piece) {
                hybridInterimBufferRef.current = hybridInterimBufferRef.current
                  ? `${hybridInterimBufferRef.current} ${piece}`
                  : piece;
              }
            }
          } else {
            interim += text;
          }
        }
        const displayInterim =
          effectiveEngineRef.current === 'hybrid'
            ? [hybridInterimBufferRef.current, interim.trim()]
                .filter(Boolean)
                .join(' ')
            : interim.trim();
        setInterimText(displayInterim);
      };

      rec.onerror = (ev) => {
        if (ev.error === 'aborted' || ev.error === 'no-speech') return;
        consecutiveRecErrorsRef.current += 1;
        if (effectiveEngineRef.current === 'hybrid') {
          setBrowserSpeechNotice(`Browser live preview notice: ${ev.error}`);
          return;
        }
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          setRecordingError('Browser Speech recognition permission was blocked.');
        } else {
          setRecordingError(`Browser Speech error: ${ev.error}`);
        }
      };

      rec.onend = () => {
        if (
          recordingStatusRef.current === 'recording' &&
          recognitionRef.current === rec &&
          consecutiveRecErrorsRef.current < 3
        ) {
          try {
            rec.start();
          } catch {
            // Ignore race if stopped right at boundary
          }
        }
      };

      recognitionRef.current = rec;
      try {
        rec.start();
      } catch (err) {
        recognitionRef.current = null;
        const message = err instanceof Error ? err.message : '';
        if (effectiveEngineRef.current === 'browser' && mountedRef.current) {
          setRecordingError(
            message
              ? `Browser speech recognition could not start: ${message}`
              : 'Browser speech recognition could not start. Check browser speech permissions and try again.',
          );
        } else if (effectiveEngineRef.current === 'hybrid' && mountedRef.current) {
          setBrowserSpeechNotice('Live browser preview could not start; server transcription will continue.');
        }
      }
    },
    [appendBrowserTranscript],
  );

  const stopRecordingAll = useCallback(
    (targetMode: 'complete' | 'paused') => {
      if (timerIntervalRef.current !== null) {
        window.clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
      if (rafWaveRef.current !== null) {
        cancelAnimationFrame(rafWaveRef.current);
        rafWaveRef.current = null;
      }

      const rec = recognitionRef.current;
      recognitionRef.current = null;
      if (rec) {
        try {
          rec.stop();
        } catch {
          // Ignore stop error
        }
      }

      if (targetMode === 'paused') {
        captureHandleRef.current?.setPaused(true);
        syncCaptureDiagnosticsSnapshot();
        setInterimText('');
        updateMeterDom(0);
        setRecordingStatus('paused');
        recordingStatusRef.current = 'paused';
        drawWaveformFrame();
        return;
      }

      // Synchronously flush trailing audio and capture final diagnostics BEFORE closing handle
      captureHandleRef.current?.flushBufferedAudio();
      if (captureHandleRef.current) {
        setCaptureDiagnostics(captureHandleRef.current.getDiagnostics());
      }
      captureHandleRef.current?.stop();
      captureHandleRef.current = null;

      updateMeterDom(0);
      drawWaveformFrame();

      const finalDuration = elapsedSecRef.current;
      const epochAtStop = sessionEpochRef.current;
      const scheduler = schedulerRef.current;
      const pending = scheduler?.getMetrics().pendingCount ?? 0;

      if (scheduler && pending > 0) {
        setRecordingStatus('finalizing');
        recordingStatusRef.current = 'finalizing';
        void scheduler.drain().finally(() => {
          if (!mountedRef.current || sessionEpochRef.current !== epochAtStop) {
            return;
          }
          setSchedulerMetrics(scheduler.getMetrics());
          setInterimText('');
          setActiveDoc((latest) => {
            const finalized: VoiceDocument = {
              ...latest,
              durationSec: finalDuration,
              updatedAt: Date.now(),
            };
            activeDocRef.current = finalized;
            return finalized;
          });
          setRecordingStatus('complete');
          recordingStatusRef.current = 'complete';
        });
      } else {
        if (scheduler) {
          setSchedulerMetrics(scheduler.getMetrics());
        }
        setInterimText('');
        setActiveDoc((latest) => {
          const finalized: VoiceDocument = {
            ...latest,
            durationSec: finalDuration,
            updatedAt: Date.now(),
          };
          activeDocRef.current = finalized;
          return finalized;
        });
        setRecordingStatus('complete');
        recordingStatusRef.current = 'complete';
      }
    },
    [drawWaveformFrame, syncCaptureDiagnosticsSnapshot, updateMeterDom],
  );

  const handleMicTrackEnded = useCallback(async () => {
    if (!mountedRef.current) return;
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (rafWaveRef.current !== null) {
      cancelAnimationFrame(rafWaveRef.current);
      rafWaveRef.current = null;
    }
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      try {
        rec.stop();
      } catch {
        // Ignore stop error
      }
    }
    captureHandleRef.current?.flushBufferedAudio();
    if (captureHandleRef.current) {
      setCaptureDiagnostics(captureHandleRef.current.getDiagnostics());
    }
    captureHandleRef.current?.stop();
    captureHandleRef.current = null;

    const diag = await getMicrophoneDiagnostics();
    if (!mountedRef.current) return;
    setMicDiagnostics(diag);
    const mapped = mapMicrophoneError(
      Object.assign(new Error('Active microphone disconnected.'), {
        name: 'DeviceDisconnectedError',
      }),
      diag,
    );
    setMappedMicError(mapped);
    setRecordingError(mapped.message);
    setRecordingStatus('unavailable');
    recordingStatusRef.current = 'unavailable';
    setInterimText('');
    updateMeterDom(0);
    drawWaveformFrame();
  }, [drawWaveformFrame, updateMeterDom]);

  const handleStartRecording = async () => {
    requestCancelledRef.current = false;
    setRecordingError(null);
    setMappedMicError(null);
    setBrowserSpeechNotice(null);
    setDocGenNotice(null);
    setRecordingStatus('requesting');
    recordingStatusRef.current = 'requesting';

    captureHandleRef.current?.stop();
    captureHandleRef.current = null;

    baseSessionTranscriptRef.current = activeDocRef.current.originalTranscript;
    schedulerRef.current?.reset();
    setFailedChunks([]);
    setBrowserSegmentCount(0);

    try {
      const handle = await startMicrophoneAnalyser(
        selectedMicId || undefined,
        () => {
          void handleMicTrackEnded();
        },
        handleAudioChunkCaptured,
      );

      if (!mountedRef.current || requestCancelledRef.current) {
        handle.stop();
        return;
      }

      if (!handle.isActive()) {
        handle.stop();
        throw Object.assign(new Error('Microphone stream is not live.'), {
          name: 'NotReadableError',
        });
      }

      captureHandleRef.current = handle;
      setCaptureDiagnostics(handle.getDiagnostics());
      await refreshDiagnosticsAndMics();

      if (!mountedRef.current || requestCancelledRef.current) {
        handle.stop();
        captureHandleRef.current = null;
        return;
      }

      setRecordingStatus('recording');
      recordingStatusRef.current = 'recording';

      if (timerIntervalRef.current !== null) {
        window.clearInterval(timerIntervalRef.current);
      }
      timerIntervalRef.current = window.setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);

      drawWaveformFrame();
      startSpeechEngine(activeDoc.inputLanguage, activeDoc.outputScript);
    } catch (err) {
      if (!mountedRef.current) return;
      const diag = await getMicrophoneDiagnostics();
      if (!mountedRef.current) return;
      setMicDiagnostics(diag);
      const mapped = mapMicrophoneError(err, diag);
      setMappedMicError(mapped);
      setRecordingStatus(mapped.code);
      recordingStatusRef.current = mapped.code;
      setRecordingError(mapped.message);
    }
  };

  const handlePauseRecording = () => {
    stopRecordingAll('paused');
  };

  const handleResumeRecording = async () => {
    setRecordingError(null);
    setMappedMicError(null);

    if (!captureHandleRef.current || !captureHandleRef.current.isActive()) {
      await handleStartRecording();
      return;
    }

    captureHandleRef.current.setPaused(false);
    setCaptureDiagnostics(captureHandleRef.current.getDiagnostics());
    setRecordingStatus('recording');
    recordingStatusRef.current = 'recording';

    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
    }
    timerIntervalRef.current = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);

    drawWaveformFrame();
    startSpeechEngine(activeDoc.inputLanguage, activeDoc.outputScript);
  };

  const handleStopRecording = () => {
    requestCancelledRef.current = true;
    stopRecordingAll('complete');
  };

  const handleRetryFailedChunks = async () => {
    const scheduler = schedulerRef.current;
    if (!scheduler || failedChunks.length === 0 || retryingFailed) return;
    setRetryingFailed(true);
    setRecordingError(null);
    const toRetry = [...failedChunks];
    setFailedChunks([]);
    for (const chunk of toRetry) {
      scheduler.retryChunk(chunk);
    }
    await scheduler.drain();
    if (mountedRef.current) {
      setSchedulerMetrics(scheduler.getMetrics());
      setRetryingFailed(false);
    }
  };

  const handleLanguageChange = (nextInputLang: InputLanguage) => {
    handleDocChange((prev) => {
      const converted = convertTranscriptScript(
        prev.originalTranscript,
        prev.outputScript,
        nextInputLang,
      );
      return {
        ...prev,
        inputLanguage: nextInputLang,
        convertedTranscript: converted,
        updatedAt: Date.now(),
      };
    });
  };

  const handleOutputScriptChange = (nextOutputScript: OutputScript) => {
    handleDocChange((prev) => {
      const converted = convertTranscriptScript(
        prev.originalTranscript,
        nextOutputScript,
        prev.inputLanguage,
      );
      return {
        ...prev,
        outputScript: nextOutputScript,
        convertedTranscript: converted,
        updatedAt: Date.now(),
      };
    });
  };

  const handleTranscriptManualEdit = (nextText: string) => {
    baseSessionTranscriptRef.current = nextText;
    setDocGenNotice(null);
    handleDocChange((prev) => ({
      ...prev,
      originalTranscript: nextText,
      convertedTranscript: convertTranscriptScript(
        nextText,
        prev.outputScript,
        prev.inputLanguage,
      ),
      updatedAt: Date.now(),
    }));
  };

  const handleGenerateDocument = () => {
    setDocGenNotice(null);
    setDocGenError(null);
    setDocGenSuccess(null);

    const rawTranscript = activeDoc.originalTranscript.trim();
    if (!rawTranscript) {
      setDocGenNotice(
        'Record speech or type text in Step 3 before generating a document.',
      );
      return;
    }

    try {
      const converted = convertTranscriptScript(
        rawTranscript,
        activeDoc.outputScript,
        activeDoc.inputLanguage,
      );
      const nextBlocks = generateDocumentFn
        ? generateDocumentFn(
            converted,
            activeDoc.outputScript,
            activeDoc.inputLanguage,
          )
        : blocksFromPlainText(converted);

      if (!nextBlocks || nextBlocks.length === 0) {
        throw new Error('Generated document contained no readable text.');
      }

      handleDocChange((prev) => ({
        ...prev,
        convertedTranscript: converted,
        blocks: nextBlocks,
        updatedAt: Date.now(),
      }));
      setDocGenSuccess(
        'Document generated from your transcript. Edit, copy, or download below.',
      );
    } catch (err) {
      setDocGenError(
        err instanceof Error
          ? err.message
          : 'Document generation failed. Your transcript is preserved — try again.',
      );
    }
  };

  const handleClearSession = () => {
    sessionEpochRef.current += 1;
    requestCancelledRef.current = true;
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (rafWaveRef.current !== null) {
      cancelAnimationFrame(rafWaveRef.current);
      rafWaveRef.current = null;
    }
    try {
      recognitionRef.current?.abort();
    } catch {
      // Ignore speech cleanup error
    }
    recognitionRef.current = null;
    captureHandleRef.current?.stop();
    captureHandleRef.current = null;
    schedulerRef.current?.reset();

    baseSessionTranscriptRef.current = '';
    hybridInterimBufferRef.current = '';
    setElapsedSec(0);
    setInterimText('');
    setPendingChunksCount(0);
    setRateLimitedWaitSec(0);
    setFailedChunks([]);
    setRecordingError(null);
    setMappedMicError(null);
    setBrowserSpeechNotice(null);
    setBrowserSegmentCount(0);
    setCaptureDiagnostics(EMPTY_CAPTURE_DIAGNOSTICS);
    setSchedulerMetrics(schedulerRef.current?.getMetrics() ?? null);
    setDocGenNotice(null);
    setDocGenError(null);
    setDocGenSuccess(null);
    setExportFormat(null);
    setRecordingStatus('idle');
    recordingStatusRef.current = 'idle';
    updateMeterDom(0);

    const blank = createBlankVoiceDocument(
      activeDoc.inputLanguage,
      activeDoc.outputScript,
    );
    activeDocRef.current = blank;
    setActiveDoc(blank);
  };

  const hasTranscriptText = activeDoc.originalTranscript.trim().length > 0;

  const transcriptStatusLabel = (() => {
    if (recordingStatus === 'finalizing') {
      return 'Finalizing transcript...';
    }
    if (rateLimitedWaitSec > 0) {
      return `Waiting due to rate limit (${rateLimitedWaitSec}s)...`;
    }
    if (recordingStatus === 'recording' && pendingChunksCount > 0) {
      return 'Processing audio & Transcribing...';
    }
    switch (recordingStatus) {
      case 'requesting':
        return 'Waiting for microphone...';
      case 'recording':
        return 'Recording & Listening...';
      case 'paused':
        return 'Recording paused';
      case 'complete':
        if (hasTranscriptText) return 'Transcript ready';
        if (recordingError) return 'Recognition failed';
        return 'No speech recognized';
      case 'not-permitted':
        return 'Permission blocked';
      case 'unavailable':
        return 'Microphone unavailable';
      case 'error':
        return 'Recognition failed';
      default:
        return hasTranscriptText ? 'Transcript ready' : 'Standby';
    }
  })();

  const permissionStatusBadge = (() => {
    if (recordingStatus === 'recording') {
      return {
        label: 'Recording active',
        tone: 'text-[#2E7D5B] border-[#2E7D5B]/40 bg-[#2E7D5B]/10 dark:text-[#4EAD82] dark:border-[#4EAD82]/40',
      };
    }
    if (recordingStatus === 'finalizing') {
      return {
        label: 'Finalizing transcript',
        tone: 'text-[#B5700F] border-[#B5700F]/40 bg-[#B5700F]/10 dark:text-[#E5A032] dark:border-[#E5A032]/40',
      };
    }
    if (
      recordingStatus === 'not-permitted' ||
      micDiagnostics?.permissionsPolicyMic === false ||
      micDiagnostics?.permissionState === 'denied'
    ) {
      return {
        label: 'Permission blocked',
        tone: 'text-[#B83A3A] border-[#B83A3A]/40 bg-[#B83A3A]/10 dark:text-[#E05D5D] dark:border-[#E05D5D]/40',
      };
    }
    if (
      recordingStatus === 'unavailable' ||
      (micDiagnostics !== null &&
        (!micDiagnostics.hasMediaDevices || !micDiagnostics.hasGetUserMedia))
    ) {
      return {
        label: 'Microphone unavailable',
        tone: 'text-[#B5700F] border-[#B5700F]/40 bg-[#B5700F]/10 dark:text-[#E5A032] dark:border-[#E5A032]/40',
      };
    }
    if (micDiagnostics?.permissionState === 'granted') {
      return {
        label: 'Permission granted',
        tone: 'text-[#2E7D5B] border-[#2E7D5B]/40 bg-[#2E7D5B]/10 dark:text-[#4EAD82] dark:border-[#4EAD82]/40',
      };
    }
    if (
      recordingStatus === 'requesting' ||
      micDiagnostics?.permissionState === 'prompt'
    ) {
      return {
        label: 'Permission required',
        tone: 'text-[#B5700F] border-[#B5700F]/40 bg-[#B5700F]/10 dark:text-[#E5A032] dark:border-[#E5A032]/40',
      };
    }
    return {
      label: 'Not requested',
      tone: 'text-[#52525B] border-[#E4E4E7] bg-[#F4F4F5] dark:text-[#9CA3AF] dark:border-[#272B33] dark:bg-[#1D2026]',
    };
  })();

  const totalFinalizedSegments =
    (schedulerMetrics?.completedSegmentsCount ?? 0) + browserSegmentCount;

  const diagnosticVerdict = (() => {
    if (
      recordingStatus === 'not-permitted' ||
      micDiagnostics?.permissionsPolicyMic === false ||
      micDiagnostics?.permissionState === 'denied'
    ) {
      return 'Microphone permission unavailable.';
    }
    if (recordingStatus === 'unavailable') {
      return 'Microphone hardware unavailable or disconnected.';
    }
    if (schedulerMetrics?.lastHttpStatus === 429 || rateLimitedWaitSec > 0) {
      return 'Provider rate limit reached (HTTP 429).';
    }
    if (schedulerMetrics?.lastHttpStatus === 400) {
      return 'Provider rejected the audio format or request payload.';
    }
    if (schedulerMetrics?.lastError) {
      return `Transcription request failed: ${schedulerMetrics.lastError}`;
    }
    if (
      recordingStatus === 'recording' &&
      captureDiagnostics.capturedSampleCount > 0 &&
      !captureDiagnostics.actualAudioDetected
    ) {
      return 'Microphone connected but no audible voice samples detected yet.';
    }
    if (
      captureDiagnostics.capturedSampleCount > 0 &&
      captureDiagnostics.generatedChunkCount === 0 &&
      effectiveEngineMode !== 'browser'
    ) {
      return 'Audio captured in buffer; awaiting phrase pause or Stop to emit chunk.';
    }
    if (
      (schedulerMetrics?.requestsSent ?? 0) > 0 &&
      schedulerMetrics?.lastHttpStatus === 200 &&
      !hasTranscriptText
    ) {
      return 'Transcription completed with empty text (audio contained no intelligible words).';
    }
    if (hasTranscriptText) {
      return 'All capture and transcription stages active and healthy.';
    }
    return 'Standby — click Start Recording to initialize microphone pipeline.';
  })();

  const engineDisclosureText = (() => {
    if (effectiveEngineMode === 'hybrid') {
      return `Hybrid mode (${serverHealth?.model ?? 'gemini-3.1-flash-lite'}): browser SpeechRecognition shows live preview while captured WAV audio chunks are sent to /api/voice/transcribe for multilingual accuracy.`;
    }
    if (effectiveEngineMode === 'server') {
      return `Server Multilingual mode (${serverHealth?.model ?? 'gemini-3.1-flash-lite'}): captured WAV audio chunks are sent to /api/voice/transcribe during recording and cleared on refresh.`;
    }
    return speechSupported
      ? 'Browser Speech mode active (depends on browser vendor speech service; no chunks sent to /api/voice/transcribe).'
      : 'Browser Speech is unavailable in this browser and server transcription is unconfigured. You can type or edit text directly in Step 3.';
  })();

  const activeWordCount = computeWordCount(activeDoc.blocks);
  const activeCharCount = computeCharCount(activeDoc.blocks);

  return (
    <div className="hub-workspace-page voice-studio-shell mx-auto max-w-[1280px] px-4 py-6 sm:px-6">
      {/* Header */}
      <header className="voice-studio-hero flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E4E4E7] px-5 py-5 shadow-sm dark:border-[#272B33]">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-xl font-semibold tracking-tight text-[#111315] dark:text-[#F3F4F6]">
              Voice Studio
            </h1>
            <span className="rounded-md border border-[#E4E4E7] bg-[#F4F4F5] px-2 py-0.5 text-[11px] font-medium text-[#52525B] dark:border-[#272B33] dark:bg-[#1D2026] dark:text-[#9CA3AF]">
              Session only — clears on refresh
            </span>
          </div>
          <p className="mt-0.5 text-sm text-[#52525B] dark:text-[#9CA3AF]">
            Speak in English, Hindi, Marathi, or Mixed speech, verify your transcript, then generate and export your document.
          </p>
        </div>

        <button
          type="button"
          onClick={handleClearSession}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#111315] transition-colors hover:bg-[#F4F4F5] dark:border-[#272B33] dark:bg-[#14161A] dark:text-[#F3F4F6] dark:hover:bg-[#1D2026]"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Clear Session
        </button>
      </header>

      {/* Simplified 4-Step Workflow */}
      <div className="mt-6 flex flex-col gap-5">
        {/* STEP 1 — Language */}
        <section
          aria-label="Step 1 — Language"
          className="voice-panel rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] p-5 shadow-[0_12px_30px_rgba(17,19,21,0.05)] dark:border-[#272B33] dark:bg-[#14161A] dark:shadow-none"
        >
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#C27814]/15 font-mono text-xs font-bold text-[#C27814] dark:bg-[#E5A032]/15 dark:text-[#E5A032]">
              1
            </span>
            <h2 className="font-display text-sm font-semibold text-[#111315] dark:text-[#F3F4F6]">
              Step 1 — Language
            </h2>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block text-xs">
              <span className="font-medium text-[#111315] dark:text-[#F3F4F6]">
                Input Language
              </span>
              <select
                aria-label="Input language"
                value={activeDoc.inputLanguage}
                onChange={(e) =>
                  handleLanguageChange(e.target.value as InputLanguage)
                }
                className="mt-1.5 w-full rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3 py-2 text-xs text-[#111315] dark:border-[#272B33] dark:bg-[#0D0E11] dark:text-[#F3F4F6]"
              >
                <option value="mixed">Mixed (Hindi / Marathi / English)</option>
                <option value="auto">Auto Detect</option>
                <option value="en">English</option>
                <option value="hi">Hindi</option>
                <option value="mr">Marathi</option>
              </select>
            </label>

            <label className="block text-xs">
              <span className="font-medium text-[#111315] dark:text-[#F3F4F6]">
                Output Script
              </span>
              <select
                aria-label="Output script"
                value={activeDoc.outputScript}
                onChange={(e) =>
                  handleOutputScriptChange(e.target.value as OutputScript)
                }
                className="mt-1.5 w-full rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3 py-2 text-xs text-[#111315] dark:border-[#272B33] dark:bg-[#0D0E11] dark:text-[#F3F4F6]"
              >
                <option value="mixed">Mixed (Keep Natural Scripts)</option>
                <option value="english">English</option>
                <option value="devanagari_hindi">Devanagari Hindi (देवनागरी हिंदी)</option>
                <option value="hinglish">Hinglish (Roman Hindi)</option>
                <option value="devanagari_marathi">Devanagari Marathi (देवनागरी मराठी)</option>
                <option value="roman_marathi">Roman Marathi</option>
              </select>
            </label>

            <label className="block text-xs">
              <span className="font-medium text-[#111315] dark:text-[#F3F4F6]">
                Recognition Engine
              </span>
              <select
                aria-label="Recognition engine"
                value={enginePreference}
                onChange={(e) =>
                  setEnginePreference(e.target.value as SpeechEngineMode)
                }
                className="mt-1.5 w-full rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3 py-2 text-xs text-[#111315] dark:border-[#272B33] dark:bg-[#0D0E11] dark:text-[#F3F4F6]"
              >
                <option value="hybrid">Hybrid (Server + Live Preview)</option>
                <option value="server">Server Multilingual</option>
                <option value="browser">Browser Speech</option>
              </select>
            </label>

            <label className="block text-xs">
              <span className="font-medium text-[#111315] dark:text-[#F3F4F6]">
                Microphone
              </span>
              <select
                aria-label="Microphone device"
                value={selectedMicId}
                onChange={(e) => setSelectedMicId(e.target.value)}
                disabled={recordingStatus === 'recording'}
                className="mt-1.5 w-full rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3 py-2 text-xs text-[#111315] disabled:opacity-60 dark:border-[#272B33] dark:bg-[#0D0E11] dark:text-[#F3F4F6]"
              >
                <option value="">System Default Microphone</option>
                {audioDevices.map((dev) => (
                  <option key={dev.deviceId} value={dev.deviceId}>
                    {dev.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="mt-3 flex flex-col gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#F4F4F5]/70 px-3 py-2 text-[11px] text-[#52525B] dark:border-[#272B33] dark:bg-[#0D0E11]/70 dark:text-[#9CA3AF]">
            <p className="flex items-start gap-1.5">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C27814] dark:text-[#E5A032]" />
              <span>
                <strong className="text-[#111315] dark:text-[#F3F4F6]">Mixed language</strong> supports speaking and switching between Hindi, Marathi, and English within the same sentence.
              </span>
            </p>
            <p className="pl-5">{engineDisclosureText}</p>
          </div>
        </section>

        {/* STEP 2 — Record */}
        <section
          aria-label="Step 2 — Record"
          className="voice-panel rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] p-5 shadow-[0_12px_30px_rgba(17,19,21,0.05)] dark:border-[#272B33] dark:bg-[#14161A] dark:shadow-none"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#C27814]/15 font-mono text-xs font-bold text-[#C27814] dark:bg-[#E5A032]/15 dark:text-[#E5A032]">
                2
              </span>
              <h2 className="font-display text-sm font-semibold text-[#111315] dark:text-[#F3F4F6]">
                Step 2 — Record
              </h2>

              <span className="mx-1 text-[#E4E4E7] dark:text-[#272B33]">|</span>

              {recordingStatus === 'finalizing' || pendingChunksCount > 0 ? (
                <Loader2
                  className="h-4 w-4 animate-spin text-[#C27814] dark:text-[#E5A032]"
                  aria-hidden="true"
                />
              ) : (
                <Mic
                  className={`h-4 w-4 ${
                    recordingStatus === 'recording'
                      ? 'text-[#B83A3A] dark:text-[#E05D5D]'
                      : 'text-[#C27814] dark:text-[#E5A032]'
                  }`}
                  aria-hidden="true"
                />
              )}

              <span
                data-testid="recording-status-text"
                className="text-xs font-semibold text-[#111315] dark:text-[#F3F4F6]"
              >
                {transcriptStatusLabel}
              </span>

              <span className="font-mono text-xs tabular-nums text-[#52525B] dark:text-[#9CA3AF]">
                {formatTimer(elapsedSec)}
              </span>

              <span
                data-testid="mic-permission-status"
                className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${permissionStatusBadge.tone}`}
              >
                {permissionStatusBadge.label}
              </span>

              {pendingChunksCount > 0 && (
                <span className="font-mono text-[11px] tabular-nums text-[#C27814] dark:text-[#E5A032]">
                  Pending audio: {pendingChunksCount}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={
                  recordingStatus === 'recording' ||
                  recordingStatus === 'paused' ||
                  recordingStatus === 'requesting' ||
                  recordingStatus === 'finalizing'
                }
                onClick={() => void handleStartRecording()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#C27814] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#A3620D] disabled:opacity-45 whitespace-nowrap shrink-0 dark:bg-[#E5A032] dark:text-[#0D0E11] dark:hover:bg-[#EEB24D]"
              >
                <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                Start Recording
              </button>

              {recordingStatus === 'paused' ? (
                <button
                  type="button"
                  onClick={() => void handleResumeRecording()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2E7D5B] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#25664A] dark:bg-[#4EAD82] dark:text-[#0D0E11]"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  Resume
                </button>
              ) : (
                <button
                  type="button"
                  disabled={recordingStatus !== 'recording'}
                  onClick={handlePauseRecording}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] px-3.5 py-2 text-xs font-semibold text-[#111315] hover:bg-[#F4F4F5] disabled:opacity-45 dark:border-[#272B33] dark:text-[#F3F4F6] dark:hover:bg-[#1D2026]"
                >
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  Pause
                </button>
              )}

              <button
                type="button"
                disabled={
                  recordingStatus !== 'recording' && recordingStatus !== 'paused'
                }
                onClick={handleStopRecording}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#B83A3A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C94A4A] disabled:opacity-45"
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                Stop
              </button>
            </div>
          </div>

          {/* Real-Time Waveform & Signal Level */}
          <div className="mt-4 flex flex-col gap-2">
            <div className="overflow-hidden rounded-lg border border-[#E4E4E7] bg-[#0D0E11] px-2 py-1 dark:border-[#272B33]">
              <canvas
                ref={waveformCanvasRef}
                width={820}
                height={56}
                aria-label="Real-time microphone audio waveform"
                className="h-12 w-full"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
              <div className="flex items-center gap-2">
                <span>Input level</span>
                <div className="h-1.5 w-24 overflow-hidden rounded-full bg-[#E4E4E7] dark:bg-[#272B33]">
                  <div
                    ref={levelBarRef}
                    className="h-full w-full origin-left bg-[#C27814] transition-transform duration-75 dark:bg-[#E5A032]"
                    style={{transform: 'scaleX(0)'}}
                  />
                </div>
                <span className="font-mono text-[10px] text-[#71717A]">{captureDiagnostics.inputQuality}</span>
                <strong
                  ref={levelPercentRef}
                  className="font-mono tabular-nums text-[#111315] dark:text-[#F3F4F6]"
                >
                  0%
                </strong>
              </div>

              <button
                type="button"
                onClick={() => {
                  syncCaptureDiagnosticsSnapshot();
                  setShowDiagnostics((v) => !v);
                }}
                aria-expanded={showDiagnostics}
                className="inline-flex items-center gap-1 font-medium text-[#C27814] hover:underline dark:text-[#E5A032]"
              >
                <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                Mic Diagnostics
                {showDiagnostics ? (
                  <ChevronUp className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3 w-3" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {rateLimitedWaitSec > 0 && (
            <div
              role="status"
              className="mt-3 flex items-center gap-2 rounded-lg border border-[#B5700F]/40 bg-[#B5700F]/10 px-3 py-2 text-xs text-[#B5700F] dark:text-[#E5A032]"
            >
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
              <span>
                Waiting {rateLimitedWaitSec}s due to speech service rate limit. Queued audio and existing transcript are preserved.
              </span>
            </div>
          )}

          {browserSpeechNotice && (
            <p className="mt-2 text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
              {browserSpeechNotice}
            </p>
          )}

          {recordingError && (
            <div
              role="alert"
              className="mt-3 flex flex-col gap-2 rounded-lg border border-[#B83A3A]/40 bg-[#B83A3A]/10 px-3 py-2.5 text-xs text-[#B83A3A] dark:text-[#E05D5D]"
            >
              <div className="flex items-start gap-2 font-medium">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{recordingError}</span>
              </div>
              {mappedMicError?.actionHint && (
                <p className="pl-6 text-[11px] text-[#52525B] dark:text-[#D1D5DB]">
                  {mappedMicError.actionHint}
                </p>
              )}
              {(failedChunks.length > 0 ||
                (speechSupported && effectiveEngineMode !== 'browser')) && (
                <div className="flex flex-wrap items-center gap-2 pl-6">
                  {failedChunks.length > 0 && (
                    <button
                      type="button"
                      disabled={retryingFailed}
                      onClick={() => void handleRetryFailedChunks()}
                      className="inline-flex items-center gap-1.5 rounded border border-[#B83A3A]/40 bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#111315] hover:bg-[#F4F4F5] disabled:opacity-50 dark:bg-[#14161A] dark:text-[#F3F4F6]"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${retryingFailed ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      {retryingFailed
                        ? 'Retrying Pending Audio...'
                        : `Retry Pending Audio (${failedChunks.length})`}
                    </button>
                  )}
                  {speechSupported &&
                    effectiveEngineMode !== 'browser' &&
                    !mappedMicError && (
                      <button
                        type="button"
                        onClick={() => setEnginePreference('browser')}
                        className="rounded border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#111315] hover:bg-[#F4F4F5] dark:border-[#272B33] dark:bg-[#14161A] dark:text-[#F3F4F6]"
                      >
                        Switch to Browser Speech
                      </button>
                    )}
                </div>
              )}
              {micDiagnostics?.isEmbeddedIframe &&
                (mappedMicError?.code === 'not-permitted' ||
                  micDiagnostics.permissionsPolicyMic === false) &&
                micDiagnostics.currentUrl && (
                  <div className="pl-6">
                    <a
                      href={micDiagnostics.currentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded border border-[#E4E4E7] bg-[#FFFFFF] px-2 py-1 text-[11px] font-semibold text-[#111315] hover:bg-[#F4F4F5] dark:border-[#272B33] dark:bg-[#14161A] dark:text-[#F3F4F6] dark:hover:bg-[#1D2026]"
                    >
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      Open Masti मज्जा HUB in Standalone Tab
                    </a>
                  </div>
                )}
            </div>
          )}

          {/* Full 4-Stage Real Pipeline Diagnostics */}
          {showDiagnostics && (
            <div
              data-testid="mic-diagnostics-panel"
              className="mt-3 space-y-3 rounded-lg border border-[#E4E4E7] bg-[#F4F4F5]/70 p-3.5 text-[11px] text-[#52525B] dark:border-[#272B33] dark:bg-[#1D2026]/60 dark:text-[#9CA3AF]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E4E7] pb-2 font-semibold text-[#111315] dark:border-[#272B33] dark:text-[#F3F4F6]">
                <span>Voice Pipeline Stage Diagnostics (Real Runtime Telemetry)</span>
                <button
                  type="button"
                  onClick={() => void refreshDiagnosticsAndMics()}
                  className="inline-flex items-center gap-1 font-medium text-[#C27814] hover:underline dark:text-[#E5A032]"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  Re-check
                </button>
              </div>

              <div
                data-testid="pipeline-diagnostic-verdict"
                className="rounded border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 py-1.5 font-medium text-[#111315] dark:border-[#272B33] dark:bg-[#0D0E11] dark:text-[#F3F4F6]"
              >
                Stage Status: {diagnosticVerdict}
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {/* Microphone */}
                <div className="rounded border border-[#E4E4E7] bg-[#FFFFFF]/80 p-2.5 dark:border-[#272B33] dark:bg-[#0D0E11]/60">
                  <div className="font-semibold text-[#111315] dark:text-[#F3F4F6]">
                    Microphone
                  </div>
                  <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1">
                    <div>
                      <dt className="text-[#71717A]">Permission Status</dt>
                      <dd className="font-mono text-[#111315] dark:text-[#F3F4F6]">
                        {micDiagnostics?.permissionState ?? 'checking'} (policy:{' '}
                        {micDiagnostics?.permissionsPolicyMic === true
                          ? 'allowed'
                          : micDiagnostics?.permissionsPolicyMic === false
                            ? 'blocked'
                            : 'unreported'}
                        )
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#71717A]">Selected Device</dt>
                      <dd className="font-mono text-[#111315] dark:text-[#F3F4F6]">
                        {captureDiagnostics.trackLabel !== 'None'
                          ? captureDiagnostics.trackLabel
                          : selectedMicId || 'System Default'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#71717A]">Track Status</dt>
                      <dd className="font-mono text-[#111315] dark:text-[#F3F4F6]">
                        {captureDiagnostics.trackState} (enabled:{' '}
                        {captureDiagnostics.trackEnabled ? 'yes' : 'no'})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#71717A]">Audio Input Detected</dt>
                      <dd className="font-mono text-[#111315] dark:text-[#F3F4F6]">
                        {captureDiagnostics.actualAudioDetected
                          ? `Yes · ${captureDiagnostics.inputQuality} (Peak RMS ${captureDiagnostics.peakRms.toFixed(4)})`
                          : `No (${captureDiagnostics.peakRms.toFixed(4)} RMS)`}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Audio Capture */}
                <div className="rounded border border-[#E4E4E7] bg-[#FFFFFF]/80 p-2.5 dark:border-[#272B33] dark:bg-[#0D0E11]/60">
                  <div className="font-semibold text-[#111315] dark:text-[#F3F4F6]">
                    Audio Capture
                  </div>
                  <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1">
                    <div>
                      <dt className="text-[#71717A]">AudioContext State</dt>
                      <dd className="font-mono text-[#111315] dark:text-[#F3F4F6]">
                        {captureDiagnostics.audioContextState}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#71717A]">Sample Rate</dt>
                      <dd className="font-mono text-[#111315] dark:text-[#F3F4F6]">
                        {captureDiagnostics.sampleRate > 0
                          ? `${captureDiagnostics.sampleRate} Hz -> 16000 Hz`
                          : '0 Hz'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#71717A]">Captured Samples / Dur</dt>
                      <dd className="font-mono text-[#111315] dark:text-[#F3F4F6]">
                        {captureDiagnostics.capturedSampleCount} (
                        {captureDiagnostics.capturedDurationSec}s)
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#71717A]">Buffer / Chunks</dt>
                      <dd className="font-mono text-[#111315] dark:text-[#F3F4F6]">
                        {captureDiagnostics.bufferedSamples} buf ·{' '}
                        {captureDiagnostics.generatedChunkCount} chunks
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#71717A]">Adaptive Noise Floor</dt>
                      <dd className="font-mono text-[#111315] dark:text-[#F3F4F6]">
                        {captureDiagnostics.noiseFloorRms.toFixed(4)} RMS ·{' '}
                        {captureDiagnostics.speechDetected ? 'speech detected' : 'quiet / waiting'}
                      </dd>
                    </div>

                    <div className="col-span-2">
                      <dt className="text-[#71717A]">Last Chunk</dt>
                      <dd className="font-mono text-[#111315] dark:text-[#F3F4F6]">
                        {captureDiagnostics.lastChunkDurationMs} ms ·{' '}
                        {captureDiagnostics.lastChunkBytes} bytes
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Transcription */}
                <div className="rounded border border-[#E4E4E7] bg-[#FFFFFF]/80 p-2.5 dark:border-[#272B33] dark:bg-[#0D0E11]/60">
                  <div className="font-semibold text-[#111315] dark:text-[#F3F4F6]">
                    Transcription
                  </div>
                  <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1">
                    <div>
                      <dt className="text-[#71717A]">Active Engine</dt>
                      <dd className="font-mono text-[#111315] dark:text-[#F3F4F6]">
                        {effectiveEngineMode} (
                        {serverHealth?.model ?? 'browser'})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#71717A]">Request Status</dt>
                      <dd className="font-mono text-[#111315] dark:text-[#F3F4F6]">
                        {schedulerMetrics?.requestStatus ?? 'idle'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#71717A]">Last Req / HTTP</dt>
                      <dd className="font-mono text-[#111315] dark:text-[#F3F4F6]">
                        {formatTimestamp(schedulerMetrics?.lastRequestTimestamp ?? null)} ·{' '}
                        {schedulerMetrics?.lastHttpStatus ?? '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#71717A]">Latency / Avg</dt>
                      <dd className="font-mono text-[#111315] dark:text-[#F3F4F6]">
                        {schedulerMetrics?.lastLatencyMs ?? '—'}ms /{' '}
                        {schedulerMetrics?.averageLatencyMs ?? '—'}ms
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#71717A]">Queue / Retries / Cooldown</dt>
                      <dd className="font-mono text-[#111315] dark:text-[#F3F4F6]">
                        Q:{pendingChunksCount} · R:
                        {schedulerMetrics?.retriesPerformed ?? 0} · CD:
                        {Math.ceil((schedulerMetrics?.cooldownRemainingMs ?? 0) / 1000)}s
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#71717A]">Last Error</dt>
                      <dd className="truncate font-mono text-[#B83A3A] dark:text-[#E05D5D]">
                        {schedulerMetrics?.lastError ?? 'None'}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Transcript */}
                <div className="rounded border border-[#E4E4E7] bg-[#FFFFFF]/80 p-2.5 dark:border-[#272B33] dark:bg-[#0D0E11]/60">
                  <div className="font-semibold text-[#111315] dark:text-[#F3F4F6]">
                    Transcript
                  </div>
                  <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1">
                    <div>
                      <dt className="text-[#71717A]">Interim Length</dt>
                      <dd className="font-mono text-[#111315] dark:text-[#F3F4F6]">
                        {interimText.length} chars
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#71717A]">Final Length</dt>
                      <dd className="font-mono text-[#111315] dark:text-[#F3F4F6]">
                        {activeDoc.originalTranscript.length} chars
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#71717A]">Finalized Segments</dt>
                      <dd className="font-mono text-[#111315] dark:text-[#F3F4F6]">
                        {totalFinalizedSegments}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#71717A]">Final Chunk Processed</dt>
                      <dd className="font-mono text-[#111315] dark:text-[#F3F4F6]">
                        {pendingChunksCount > 0
                          ? 'Pending'
                          : schedulerMetrics?.finalChunkProcessed ||
                              browserSegmentCount > 0
                            ? 'Yes'
                            : 'No'}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* STEP 3 — Transcript */}
        <section
          aria-label="Step 3 — Transcript"
          className="voice-panel rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] p-5 shadow-[0_12px_30px_rgba(17,19,21,0.05)] dark:border-[#272B33] dark:bg-[#14161A] dark:shadow-none"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#C27814]/15 font-mono text-xs font-bold text-[#C27814] dark:bg-[#E5A032]/15 dark:text-[#E5A032]">
                3
              </span>
              <h2 className="font-display text-sm font-semibold text-[#111315] dark:text-[#F3F4F6]">
                Step 3 — Transcript
              </h2>
            </div>

            <span className="text-xs text-[#52525B] dark:text-[#9CA3AF]">
              Edit recognized words here before generating your document.
            </span>
          </div>

          {interimText && (
            <div
              aria-live="polite"
              data-testid="live-interim-transcript"
              className="mt-3 rounded-lg border border-dashed border-[#C27814]/40 bg-[#C27814]/5 px-3 py-2 text-xs italic text-[#52525B] dark:border-[#E5A032]/40 dark:bg-[#E5A032]/5 dark:text-[#D1D5DB]"
            >
              Hearing now: {interimText}
            </div>
          )}

          <div className="mt-3">
            <label htmlFor="voice-transcript-textarea" className="sr-only">
              Spoken transcript
            </label>
            <textarea
              id="voice-transcript-textarea"
              aria-label="Spoken transcript"
              rows={8}
              value={activeDoc.originalTranscript}
              onChange={(e) => handleTranscriptManualEdit(e.target.value)}
              placeholder="Your spoken English, Hindi, Marathi, or Mixed speech will appear here as you speak. You can also type or edit directly..."
              className="voice-transcript-area w-full rounded-xl border border-[#E4E4E7] bg-[#F4F4F5]/50 p-5 text-[17px] leading-8 text-[#111315] outline-none focus:border-[#C27814] dark:border-[#272B33] dark:bg-[#0D0E11] dark:text-[#F3F4F6] dark:focus:border-[#E5A032]"
            />
          </div>

          {activeDoc.outputScript !== 'mixed' && activeDoc.originalTranscript.trim() && (
            <div
              data-testid="converted-script-preview"
              className="mt-3 rounded-lg border border-[#E4E4E7] bg-[#F4F4F5]/60 p-3 text-xs dark:border-[#272B33] dark:bg-[#0D0E11]/60"
            >
              <div className="font-semibold text-[#111315] dark:text-[#F3F4F6]">
                Script Conversion Preview ({activeDoc.outputScript.replace('_', ' ')})
              </div>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-[#52525B] dark:text-[#D1D5DB]">
                {activeDoc.convertedTranscript}
              </p>
            </div>
          )}
        </section>

        {/* STEP 4 — Document */}
        <section
          aria-label="Step 4 — Document"
          className="voice-panel rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] p-5 shadow-[0_12px_30px_rgba(17,19,21,0.05)] dark:border-[#272B33] dark:bg-[#14161A] dark:shadow-none"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#C27814]/15 font-mono text-xs font-bold text-[#C27814] dark:bg-[#E5A032]/15 dark:text-[#E5A032]">
                4
              </span>
              <div>
                <h2 className="font-display text-sm font-semibold text-[#111315] dark:text-[#F3F4F6]">
                  Step 4 — Document
                </h2>
                <p className="text-xs text-[#52525B] dark:text-[#9CA3AF]">
                  Generate your formatted document ({activeWordCount} words · {activeCharCount} chars), refine it, and export.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleGenerateDocument}
              className="inline-flex items-center gap-2 rounded-lg bg-[#C27814] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#A3620D] whitespace-nowrap shrink-0 dark:bg-[#E5A032] dark:text-[#0D0E11] dark:hover:bg-[#EEB24D]"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Generate Document
            </button>
          </div>

          {docGenNotice && (
            <div
              role="status"
              className="mb-3 flex items-center gap-2 rounded-lg border border-[#B5700F]/40 bg-[#B5700F]/10 px-3 py-2 text-xs text-[#B5700F] dark:text-[#E5A032]"
            >
              <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{docGenNotice}</span>
            </div>
          )}

          {docGenError && (
            <div
              role="alert"
              className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#B83A3A]/40 bg-[#B83A3A]/10 px-3 py-2 text-xs text-[#B83A3A] dark:text-[#E05D5D]"
            >
              <span className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                {docGenError}
              </span>
              <button
                type="button"
                onClick={handleGenerateDocument}
                className="rounded border border-[#B83A3A]/40 bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#111315] dark:bg-[#14161A] dark:text-[#F3F4F6]"
              >
                Retry Generate Document
              </button>
            </div>
          )}

          {docGenSuccess && (
            <div
              role="status"
              className="mb-3 flex items-center gap-2 rounded-lg border border-[#2E7D5B]/40 bg-[#2E7D5B]/10 px-3 py-2 text-xs text-[#2E7D5B] dark:text-[#4EAD82]"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{docGenSuccess}</span>
            </div>
          )}

          <DocumentEditor
            doc={activeDoc}
            onChangeDoc={handleDocChange}
            onRequestExport={(fmt) => setExportFormat(fmt)}
          />
        </section>
      </div>

      {/* Export Preview Modal (Mandatory before downloading) */}
      {exportFormat && (
        <ExportPreviewModal
          doc={activeDoc}
          format={exportFormat}
          onClose={() => setExportFormat(null)}
        />
      )}
    </div>
  );
}
