import {useCallback, useEffect, useRef, useState} from 'react';
import {
  Compass,
  Crosshair,
  Eye,
  EyeOff,
  Info,
  RotateCcw,
  ScanFace,
  Users,
} from 'lucide-react';
import {useCamera} from '../../app/providers/CameraProvider';
import {useSettings} from '../../app/providers/SettingsProvider';
import {CameraStateOverlay} from '../../components/camera/CameraStateOverlay';
import {PerformancePanel} from '../../components/feedback/PerformancePanel';
import {PerformanceTracker} from '../../services/performance/performanceTracker';
import {
  EMOTION_MODEL_CARD,
  MultiFaceTracker,
  type TrackedFaceSnapshot,
  buildEmptyExpressionScores,
  emotionModelService,
} from '../../services/vision/emotionModelService';
import {FrameScheduler} from '../../services/vision/frameScheduler';
import {visionModelService} from '../../services/vision/visionModelService';
import type {
  AnalysisHistoryEntry,
  EmotionClassId,
  FacialExpressionResult,
  HeadPoseEstimate,
  ModelLoadState,
  NormalizedLandmark3D,
  PerformanceMetrics,
} from '../../types/vision';
import {drawFaceOverlay} from './faceOverlay';

const MAX_HISTORY = 20;
const EXPRESSION_CADENCE_MS = 140; // ~7 Hz non-blocking ONNX FER+ cycle across tracked faces

const EMPTY_POSE: HeadPoseEstimate = {
  valid: false,
  yawDeg: 0,
  pitchDeg: 0,
  rawYawDeg: 0,
  rawPitchDeg: 0,
  rollDeg: 0,
  direction: 'Center',
  source: 'unavailable',
  calibrated: false,
};

export function FaceTrackingWorkspace() {
  const {camera, startCamera} = useCamera();
  const {settings} = useSettings();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const perfRef = useRef(new PerformanceTracker());
  const multiFaceTrackerRef = useRef(new MultiFaceTracker());
  const emotionBusyRef = useRef(false);
  const lastEmotionRunRef = useRef(0);
  const mountedRef = useRef(true);

  const lastUiSyncRef = useRef(0);
  const lastHistoryPushRef = useRef(0);
  const historyIdRef = useRef(1);

  const [showLandmarksOverlay, setShowLandmarksOverlay] = useState(
    settings.showLandmarks,
  );
  const [showExpressionOverlay, setShowExpressionOverlay] = useState(true);
  const [selectedTrackId, setSelectedTrackId] = useState<number | null>(null);

  const [faceModelState, setFaceModelState] = useState<ModelLoadState>({
    status: 'idle',
    source: null,
    error: null,
    loadDurationMs: null,
  });
  const [emotionModelState, setEmotionModelState] = useState<ModelLoadState>({
    status: 'idle',
    source: null,
    error: null,
    loadDurationMs: null,
  });

  const [trackedFaces, setTrackedFaces] = useState<TrackedFaceSnapshot[]>([]);
  const [calibrationStatus, setCalibrationStatus] = useState(() =>
    multiFaceTrackerRef.current.getCalibrationStatus(1),
  );
  const [history, setHistory] = useState<AnalysisHistoryEntry[]>([]);
  const [emotionFeedback, setEmotionFeedback] = useState<{trackId: number; emotion: EmotionClassId; text: string; visible: boolean} | null>(null);
  const emotionCandidateRef = useRef<{trackId: number; emotion: EmotionClassId; count: number} | null>(null);
  const lastEmotionFeedbackKeyRef = useRef<string | null>(null);
  const lastEmotionFeedbackAtRef = useRef(0);
  const emotionFeedbackTimerRef = useRef<number | null>(null);
  const [metrics, setMetrics] = useState<PerformanceMetrics>(() =>
    perfRef.current.getMetrics(),
  );

  // Sync local overlay toggle if Settings changes
  useEffect(() => {
    setShowLandmarksOverlay(settings.showLandmarks);
  }, [settings.showLandmarks]);

  const activeFace: TrackedFaceSnapshot | null =
    trackedFaces.find((f) => f.trackId === selectedTrackId) ??
    trackedFaces.find((f) => f.isPrimary) ??
    trackedFaces[0] ??
    null;

  // Attach camera stream
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (camera.status === 'active' && camera.stream) {
      if (video.srcObject !== camera.stream) {
        video.srcObject = camera.stream;
        void video.play().catch(() => undefined);
      }
    } else {
      video.srcObject = null;
      multiFaceTrackerRef.current.reset();
      setTrackedFaces([]);
      setSelectedTrackId(null);
      setCalibrationStatus(multiFaceTrackerRef.current.getCalibrationStatus(1));
      const canvas = overlayCanvasRef.current;
      if (canvas) {
        canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
  }, [camera.status, camera.stream]);

  const loadModels = useCallback(async () => {
    await Promise.allSettled([
      visionModelService.acquireFaceLandmarker((next) => {
        if (!mountedRef.current) return;
        setFaceModelState(next);
        if (next.loadDurationMs !== null) {
          perfRef.current.setModelLoadDuration(next.loadDurationMs);
        }
      }),
      emotionModelService.acquireModel((next) => {
        if (!mountedRef.current) return;
        setEmotionModelState(next);
      }),
    ]);
  }, []);

  useEffect(() => {
    if (camera.status === 'active' && faceModelState.status === 'idle') {
      void loadModels();
    }
  }, [camera.status, faceModelState.status, loadModels]);

  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return;

    const syncSize = () => {
      const rect = parent.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    };

    syncSize();
    const observer = new ResizeObserver(syncSize);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const perf = perfRef.current;
    const scheduler = new FrameScheduler(
      () => videoRef.current,
      {
        isReady: () =>
          camera.status === 'active' && faceModelState.status === 'ready',
        onFrame: (timestampMs) => {
          const video = videoRef.current;
          const canvas = overlayCanvasRef.current;
          if (!video || !canvas) return;

          const result = visionModelService.detectFaceForVideo(video, timestampMs);
          const ctx = canvas.getContext('2d');
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const cssW = canvas.width / dpr;
          const cssH = canvas.height / dpr;

          const faces = (result?.faceLandmarks ?? []) as NormalizedLandmark3D[][];
          const now = performance.now();

          const snapshots = multiFaceTrackerRef.current.updateDetections(
            faces,
            result?.facialTransformationMatrixes,
          );

          if (ctx) {
            ctx.save();
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, cssW, cssH);
            if (snapshots.length > 0 && (showLandmarksOverlay || showExpressionOverlay)) {
              drawFaceOverlay(
                ctx,
                cssW,
                cssH,
                snapshots.map((s) => ({
                  trackId: s.trackId,
                  landmarks: s.landmarks,
                  isPrimary: s.isPrimary,
                  expression: s.expression,
                })),
                {
                  videoWidth: video.videoWidth,
                  videoHeight: video.videoHeight,
                  mirrored: settings.mirrorCamera,
                  showLandmarks: showLandmarksOverlay,
                  showExpressions: showExpressionOverlay,
                },
              );
            }
            ctx.restore();
          }

          if (snapshots.length > 0) {
            // Non-blocking per-face 7-class ONNX FER+ pass (independent stabilizer per face ID)
            if (
              emotionModelService.isReady() &&
              !emotionBusyRef.current &&
              now - lastEmotionRunRef.current >= EXPRESSION_CADENCE_MS
            ) {
              emotionBusyRef.current = true;
              lastEmotionRunRef.current = now;
              const targets = snapshots.map((s) => ({
                trackId: s.trackId,
                landmarks: s.landmarks,
              }));

              void (async () => {
                try {
                  for (const target of targets) {
                    if (!mountedRef.current) break;
                    const rawExpr = await emotionModelService.classifyVideoFace(
                      video,
                      target.landmarks,
                      timestampMs,
                    );
                    if (!mountedRef.current) break;
                    multiFaceTrackerRef.current.recordExpression(
                      target.trackId,
                      rawExpr,
                    );
                  }
                } catch {
                  // Preserves per-face uncertainty handling without crashing scheduler
                } finally {
                  emotionBusyRef.current = false;
                }
              })();
            }

            if (now - lastUiSyncRef.current >= 95) {
              lastUiSyncRef.current = now;
              setTrackedFaces(snapshots);
              const targetTrackId =
                snapshots.find((s) => s.trackId === selectedTrackId)?.trackId ??
                snapshots[0].trackId;
              setCalibrationStatus(
                multiFaceTrackerRef.current.getCalibrationStatus(targetTrackId),
              );
              setMetrics(perf.getMetrics(now));
            }

            const primarySnap = snapshots[0];
            const exprSnap = primarySnap?.expression;
            if (
              exprSnap &&
              exprSnap.status !== 'loading' &&
              now - lastHistoryPushRef.current >= 1400
            ) {
              lastHistoryPushRef.current = now;
              const entry: AnalysisHistoryEntry = {
                id: historyIdRef.current++,
                timestampMs: Date.now(),
                primaryEmotion: exprSnap.primaryEmotion,
                primaryLabel: `Face #${primarySnap.trackId}: ${
                  exprSnap.primaryEmoji
                    ? `${exprSnap.primaryLabel} ${exprSnap.primaryEmoji}`
                    : exprSnap.primaryLabel
                }`,
                headDirection: primarySnap.pose.valid
                  ? primarySnap.pose.direction
                  : 'Unavailable',
                topScore: exprSnap.topScore,
              };
              setHistory((prev) => [entry, ...prev].slice(0, MAX_HISTORY));
            }
          } else {
            if (now - lastUiSyncRef.current >= 95) {
              lastUiSyncRef.current = now;
              setTrackedFaces([]);
              setCalibrationStatus(
                multiFaceTrackerRef.current.getCalibrationStatus(1),
              );
              setMetrics(perf.getMetrics(now));
            }
          }
        },
        onError: (err) => {
          setFaceModelState({
            status: 'error',
            source: null,
            error:
              err instanceof Error
                ? err.message
                : 'Face tracking inference stopped due to a runtime error.',
            loadDurationMs: null,
          });
        },
      },
      perf,
    );

    scheduler.setPaused(!camera.isTabVisible);
    if (camera.status === 'active' && faceModelState.status === 'ready') {
      scheduler.start();
    }

    return () => scheduler.stop();
  }, [
    camera.status,
    camera.isTabVisible,
    faceModelState.status,
    selectedTrackId,
    settings.mirrorCamera,
    showExpressionOverlay,
    showLandmarksOverlay,
  ]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (emotionFeedbackTimerRef.current !== null) window.clearTimeout(emotionFeedbackTimerRef.current);
      visionModelService.disposeFaceLandmarker();
      emotionModelService.dispose();
      multiFaceTrackerRef.current.reset();
    };
  }, []);

  const handleCalibrateNeutral = () => {
    const id = activeFace?.trackId ?? 1;
    multiFaceTrackerRef.current.startCalibrationForTrack(id);
    setCalibrationStatus(multiFaceTrackerRef.current.getCalibrationStatus(id));
  };

  const handleResetCalibration = () => {
    const id = activeFace?.trackId ?? 1;
    multiFaceTrackerRef.current.resetCalibrationForTrack(id);
    setCalibrationStatus(multiFaceTrackerRef.current.getCalibrationStatus(id));
  };

  const faceCount = trackedFaces.length;
  const activeExpression: FacialExpressionResult | null = activeFace?.expression ?? null;
  const activePose: HeadPoseEstimate = activeFace?.pose ?? EMPTY_POSE;

  // The model already applies confidence gating and temporal hysteresis. Require three
  // successive UI snapshots as an additional presentation-only debounce.
  useEffect(() => {
    if (camera.status !== 'active' || !activeFace || activeExpression?.status !== 'available') {
      emotionCandidateRef.current = null;
      if (!activeFace || camera.status !== 'active') {
        lastEmotionFeedbackKeyRef.current = null;
        setEmotionFeedback(null);
        if (emotionFeedbackTimerRef.current !== null) window.clearTimeout(emotionFeedbackTimerRef.current);
        emotionFeedbackTimerRef.current = null;
      }
      return;
    }
    const emotion = activeExpression.primaryEmotion;
    if (emotion === 'uncertain' || activeExpression.topScore < 0.5 || activeExpression.margin < 0.06) {
      emotionCandidateRef.current = null;
      return;
    }
    const candidate = emotionCandidateRef.current;
    const count = candidate?.trackId === activeFace.trackId && candidate.emotion === emotion
      ? candidate.count + 1
      : 1;
    emotionCandidateRef.current = {trackId: activeFace.trackId, emotion, count};
    const key = `${activeFace.trackId}:${emotion}`;
    if (count < 3 || lastEmotionFeedbackKeyRef.current === key || Date.now() - lastEmotionFeedbackAtRef.current < 800) return;

    lastEmotionFeedbackKeyRef.current = key;
    lastEmotionFeedbackAtRef.current = Date.now();
    if (emotionFeedbackTimerRef.current !== null) window.clearTimeout(emotionFeedbackTimerRef.current);
    const text = emotion === 'neutral' ? `${activeExpression.primaryEmoji || '😐'} Neutral` : `${activeExpression.primaryEmoji} ${activeExpression.primaryLabel} detected`;
    setEmotionFeedback({trackId: activeFace.trackId, emotion, text, visible: true});
    emotionFeedbackTimerRef.current = window.setTimeout(() => {
      setEmotionFeedback((current) => current?.trackId === activeFace.trackId && current.emotion === emotion ? {...current, visible: false} : current);
      emotionFeedbackTimerRef.current = window.setTimeout(() => setEmotionFeedback((current) => current?.trackId === activeFace.trackId && current.emotion === emotion ? null : current), 240);
    }, 1850);
  }, [camera.status, activeFace?.trackId, activeExpression?.status, activeExpression?.primaryEmotion, activeExpression?.primaryEmoji, activeExpression?.primaryLabel, activeExpression?.topScore, activeExpression?.margin, activeExpression?.timestampMs]);

  const statusIndicator = (() => {
    if (camera.status !== 'active') return '○ Camera inactive';
    if (faceModelState.status === 'loading') return '○ Loading face landmarker';
    if (faceModelState.status === 'error') return '✖ Face model error';
    if (faceCount === 0) return '○ No face detected';
    if (emotionModelState.status === 'loading') return '● Face tracked · Loading expression CNN';
    if (activeExpression?.status === 'uncertain') {
      return '▲ Expression uncertain';
    }
    return `● ${faceCount} face${faceCount > 1 ? 's' : ''} & 7-class expression CNN active`;
  })();

  const scoresToRender = activeExpression?.scores ?? buildEmptyExpressionScores();

  return (
    <div className="hub-workspace-page mx-auto grid max-w-[1440px] grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12">
      {/* Left: Video Feed + Independent Overlay Controls + Head Direction + Model Card */}
      <div className="flex flex-col gap-4 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-semibold tracking-tight text-[#111315] dark:text-[#F3F4F6]">
              Face Tracking
            </h1>
            <p className="text-sm text-[#52525B] dark:text-[#9CA3AF]">
              Multi-face tracking (up to 3), 478 landmarks, anatomical head direction &amp; 7-class ONNX facial expression analysis
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs">
            <span
              role="status"
              aria-live="polite"
              className={`font-medium ${
                faceCount > 0 && activeExpression?.status === 'available'
                  ? 'text-[#2E7D5B] dark:text-[#4EAD82]'
                  : activeExpression?.status === 'uncertain'
                    ? 'text-[#B5700F] dark:text-[#E5A032]'
                    : 'text-[#52525B] dark:text-[#9CA3AF]'
              }`}
            >
              {statusIndicator}
            </span>
            <span className="font-mono tabular-nums text-[#52525B] dark:text-[#9CA3AF]">
              Faces: {faceCount} · {metrics.inferenceFps.toFixed(1)} fps
            </span>
          </div>
        </div>

        {/* Independent Overlay Toggles */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] px-4 py-2.5 text-xs dark:border-[#272B33] dark:bg-[#14161A]">
          <span className="font-medium text-[#52525B] dark:text-[#9CA3AF]">
            Overlay Layers (Independent)
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={showLandmarksOverlay}
              onClick={() => setShowLandmarksOverlay((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C27814] ${
                showLandmarksOverlay
                  ? 'border-[#C27814] bg-[#C27814]/10 text-[#A3620D] dark:border-[#E5A032] dark:bg-[#E5A032]/15 dark:text-[#E5A032]'
                  : 'border-[#E4E4E7] text-[#52525B] hover:text-[#111315] dark:border-[#272B33] dark:text-[#9CA3AF] dark:hover:text-[#F3F4F6]'
              }`}
            >
              {showLandmarksOverlay ? (
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Landmarks: {showLandmarksOverlay ? 'On' : 'Off'}
            </button>

            <button
              type="button"
              aria-pressed={showExpressionOverlay}
              onClick={() => setShowExpressionOverlay((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C27814] ${
                showExpressionOverlay
                  ? 'border-[#2E7D5B] bg-[#2E7D5B]/10 text-[#2E7D5B] dark:border-[#4EAD82] dark:bg-[#4EAD82]/15 dark:text-[#4EAD82]'
                  : 'border-[#E4E4E7] text-[#52525B] hover:text-[#111315] dark:border-[#272B33] dark:text-[#9CA3AF] dark:hover:text-[#F3F4F6]'
              }`}
            >
              <ScanFace className="h-3.5 w-3.5" aria-hidden="true" />
              Expressions Overlay: {showExpressionOverlay ? 'On' : 'Off'}
            </button>
          </div>
        </div>

        <div className="camera-stage relative aspect-[16/10] w-full overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#0D0E11] dark:border-[#272B33]">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`h-full w-full object-cover ${
              settings.mirrorCamera ? '-scale-x-100' : ''
            }`}
          />
          <canvas
            ref={overlayCanvasRef}
            aria-label="Face landmark contour and per-face expression overlay"
            className="pointer-events-none absolute inset-0 h-full w-full"
          />
          {emotionFeedback && faceCount > 0 && (
            <div
              role="status"
              aria-live="polite"
              className={`recognition-toast absolute left-1/2 top-4 z-20 flex max-w-[calc(100%-1.5rem)] items-center gap-2.5 rounded-xl border border-white/15 bg-[#17191D]/90 px-4 py-2.5 text-sm font-semibold text-white shadow-[0_12px_30px_rgba(0,0,0,.28)] backdrop-blur-sm ${emotionFeedback.visible ? 'recognition-toast-enter' : 'recognition-toast-exit'}`}
            >
              <span className="recognition-toast-icon" aria-hidden="true">{emotionFeedback.text.split(' ')[0]}</span>
              <span className="truncate">{emotionFeedback.text.slice(emotionFeedback.text.indexOf(' ') + 1)}</span>
            </div>
          )}
          <CameraStateOverlay
            camera={camera}
            modelState={faceModelState}
            workspaceName="Face Tracking"
            onStartCamera={() => void startCamera()}
            onRetryModel={() => void loadModels()}
          />
        </div>

        {/* Multi-Face Tracked Cards (when >= 1 face detected, isolate per-face readings) */}
        {trackedFaces.length > 0 && (
          <section className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-4 dark:border-[#272B33] dark:bg-[#14161A]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#111315] dark:text-[#F3F4F6]">
                <Users className="h-4 w-4 text-[#C27814] dark:text-[#E5A032]" aria-hidden="true" />
                <span>Tracked Faces ({trackedFaces.length} / 3 max)</span>
              </div>
              <span className="text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
                Independent temporal smoothing per face · Click a card to inspect
              </span>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {trackedFaces.map((face) => {
                const isInspected = activeFace?.trackId === face.trackId;
                const expr = face.expression;
                return (
                  <button
                    key={face.trackId}
                    type="button"
                    onClick={() => setSelectedTrackId(face.trackId)}
                    className={`rounded-lg border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C27814] ${
                      isInspected
                        ? 'border-[#C27814] bg-[#C27814]/5 dark:border-[#E5A032] dark:bg-[#E5A032]/10'
                        : 'border-[#E4E4E7] bg-[#F4F4F5]/60 hover:bg-[#F4F4F5] dark:border-[#272B33] dark:bg-[#1D2026]/60 dark:hover:bg-[#1D2026]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-[#111315] dark:text-[#F3F4F6]">
                        Face #{face.trackId}
                      </span>
                      <span className="text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
                        {face.isPrimary ? 'Primary' : 'Secondary'}
                      </span>
                    </div>
                    <div className="mt-1.5 truncate font-display text-sm font-semibold text-[#111315] dark:text-[#F3F4F6]">
                      {expr?.status === 'available'
                        ? `${expr.primaryEmoji} ${expr.primaryLabel}`
                        : expr?.status === 'uncertain'
                          ? 'Uncertain'
                          : 'Analyzing...'}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#52525B] dark:text-[#9CA3AF]">
                      {expr?.status === 'available'
                        ? `${Math.round(expr.topScore * 100)}%`
                        : '—'}{' '}
                      · {face.pose.valid ? face.pose.direction : 'Pose pending'}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Anatomical Head-Direction Panel + Neutral Calibration */}
        <section className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-5 dark:border-[#272B33] dark:bg-[#14161A]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Compass
                className="h-4 w-4 text-[#C27814] dark:text-[#E5A032]"
                aria-hidden="true"
              />
              <h2 className="font-display text-sm font-semibold text-[#111315] dark:text-[#F3F4F6]">
                Anatomical Head Direction
                {activeFace ? ` (Face #${activeFace.trackId})` : ''}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={faceCount === 0}
                onClick={handleCalibrateNeutral}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] px-2.5 py-1 text-xs font-medium text-[#111315] transition-colors hover:bg-[#F4F4F5] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C27814] dark:border-[#272B33] dark:text-[#F3F4F6] dark:hover:bg-[#1D2026] dark:focus-visible:outline-[#E5A032]"
              >
                <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
                {calibrationStatus.inProgress
                  ? `Calibrating (${Math.round(calibrationStatus.progress * 100)}%)`
                  : 'Calibrate Neutral'}
              </button>
              {calibrationStatus.offset.calibrated && (
                <button
                  type="button"
                  onClick={handleResetCalibration}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E4E4E7] px-2 py-1 text-xs text-[#52525B] transition-colors hover:bg-[#F4F4F5] dark:border-[#272B33] dark:text-[#9CA3AF] dark:hover:bg-[#1D2026]"
                  title="Reset neutral calibration offset"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  Reset
                </button>
              )}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <div className="text-xs text-[#52525B] dark:text-[#9CA3AF]">Direction</div>
              <div className="mt-1 font-display text-lg font-semibold text-[#111315] dark:text-[#F3F4F6]">
                {faceCount > 0 && activePose.valid ? activePose.direction : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#52525B] dark:text-[#9CA3AF]">Yaw (L− / R+)</div>
              <div className="mt-1 font-mono text-base font-medium tabular-nums text-[#111315] dark:text-[#F3F4F6]">
                {activePose.valid ? `${activePose.yawDeg.toFixed(1)}°` : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#52525B] dark:text-[#9CA3AF]">Pitch (Up− / Dn+)</div>
              <div className="mt-1 font-mono text-base font-medium tabular-nums text-[#111315] dark:text-[#F3F4F6]">
                {activePose.valid ? `${activePose.pitchDeg.toFixed(1)}°` : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#52525B] dark:text-[#9CA3AF]">Roll Tilt</div>
              <div className="mt-1 font-mono text-base font-medium tabular-nums text-[#111315] dark:text-[#F3F4F6]">
                {activePose.valid ? `${activePose.rollDeg.toFixed(1)}°` : '—'}
              </div>
            </div>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-[#52525B] dark:text-[#9CA3AF]">
            Anatomical convention: turning toward your own left reports{' '}
            <strong className="font-medium text-[#111315] dark:text-[#F3F4F6]">Your Left</strong>,
            toward your own right reports{' '}
            <strong className="font-medium text-[#111315] dark:text-[#F3F4F6]">Your Right</strong>
            , regardless of preview mirroring ({activePose.valid ? activePose.source : 'waiting for face'}).
          </p>
        </section>

        {/* Honest Model Provenance & Non-Biometric Boundary */}
        <section className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-5 dark:border-[#272B33] dark:bg-[#14161A]">
          <div className="flex items-center gap-2 text-[#111315] dark:text-[#F3F4F6]">
            <Info className="h-4 w-4 text-[#C27814] dark:text-[#E5A032]" aria-hidden="true" />
            <h2 className="font-display text-sm font-semibold">
              What This Model Can and Cannot Infer
            </h2>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[#52525B] dark:text-[#9CA3AF]">
            {EMOTION_MODEL_CARD.limitations}
          </p>
          <dl className="mt-3 grid grid-cols-1 gap-2 border-t border-[#E4E4E7] pt-3 text-xs sm:grid-cols-2 dark:border-[#272B33]">
            <div>
              <dt className="font-medium text-[#111315] dark:text-[#F3F4F6]">Model</dt>
              <dd className="text-[#52525B] dark:text-[#9CA3AF]">
                {EMOTION_MODEL_CARD.name} ({EMOTION_MODEL_CARD.license})
              </dd>
            </div>
            <div>
              <dt className="font-medium text-[#111315] dark:text-[#F3F4F6]">Input &amp; Output</dt>
              <dd className="text-[#52525B] dark:text-[#9CA3AF]">
                ONNX Runtime Web · 7-class expression softmax (non-biometric)
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="font-medium text-[#111315] dark:text-[#F3F4F6]">Reference Paper</dt>
              <dd className="text-[#52525B] dark:text-[#9CA3AF]">{EMOTION_MODEL_CARD.paper}</dd>
            </div>
          </dl>
        </section>
      </div>

      {/* Right: 7-Class ONNX Expression Probabilities + Timeline + Telemetry */}
      <aside className="flex flex-col gap-4 lg:col-span-5">
        <section className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-5 dark:border-[#272B33] dark:bg-[#14161A]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#52525B] dark:text-[#9CA3AF]">
              7-Class Facial Expression (ONNX CNN)
            </span>
            <span className="font-mono text-xs tabular-nums text-[#52525B] dark:text-[#9CA3AF]">
              {emotionModelState.status === 'ready'
                ? activeExpression?.inferenceTimeMs != null
                  ? `${activeExpression.inferenceTimeMs.toFixed(1)} ms`
                  : 'Model Ready'
                : emotionModelState.status === 'loading'
                  ? 'Loading Model...'
                  : emotionModelState.status === 'error'
                    ? 'Model Error'
                    : `Faces: ${faceCount}`}
            </span>
          </div>

          <div className="mt-3 flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[#E4E4E7] bg-[#F4F4F5] text-xl dark:border-[#272B33] dark:bg-[#1D2026]">
              {faceCount > 0 && activeExpression?.primaryEmoji ? (
                <span aria-hidden="true">{activeExpression.primaryEmoji}</span>
              ) : (
                <ScanFace
                  className="h-5 w-5 text-[#C27814] dark:text-[#E5A032]"
                  aria-hidden="true"
                />
              )}
            </div>
            <div className="min-w-0">
              <div className="font-display text-lg font-semibold text-[#111315] dark:text-[#F3F4F6]">
                {faceCount === 0
                  ? 'No face detected'
                  : emotionModelState.status === 'error'
                    ? 'Expression model unavailable'
                    : emotionModelState.status === 'loading'
                      ? 'Loading facial expression model...'
                      : activeExpression
                        ? `${activeExpression.primaryLabel}${activeExpression.primaryEmoji ? ` ${activeExpression.primaryEmoji}` : ''}`
                        : 'Analyzing upright face crop...'}
              </div>
              <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#9CA3AF]">
                {faceCount === 0
                  ? 'Position one or more faces clearly inside the camera frame.'
                  : emotionModelState.error
                    ? emotionModelState.error
                    : activeExpression?.status === 'uncertain'
                      ? activeExpression.uncertaintyReason ??
                        'Low class margin or poor lighting quality.'
                      : activeExpression && activeExpression.secondaryEmotions.length > 0
                        ? `Face #${activeFace?.trackId ?? 1} secondary activity: ${activeExpression.secondaryEmotions.join(', ')}`
                        : `Face #${activeFace?.trackId ?? 1} · 7-class softmax distribution (non-biometric)`}
              </p>
              {emotionModelState.status === 'error' && (
                <button
                  type="button"
                  onClick={() => void loadModels()}
                  className="mt-2 inline-flex items-center gap-1 rounded-md border border-[#E4E4E7] px-2.5 py-1 text-xs font-medium text-[#111315] hover:bg-[#F4F4F5] dark:border-[#272B33] dark:text-[#F3F4F6] dark:hover:bg-[#1D2026]"
                >
                  Retry expression model
                </button>
              )}
            </div>
          </div>

          {/* 7 Softmax Class Bars */}
          <div className="mt-4 space-y-2.5 border-t border-[#E4E4E7] pt-3 dark:border-[#272B33]">
            <div className="flex items-center justify-between text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
              <span>7-Class Softmax Scores (Sum = 100%)</span>
              <span className="font-mono">
                {activeExpression && faceCount > 0
                  ? `Margin ${Math.round(activeExpression.margin * 100)}%`
                  : '—'}
              </span>
            </div>

            {scoresToRender.map((item) => {
              const pct = Math.round(item.score * 100);
              const isPrimary =
                faceCount > 0 && activeExpression?.primaryEmotion === item.id;

              return (
                <div key={item.id}>
                  <div className="flex items-center justify-between text-xs">
                    <span
                      className={
                        isPrimary
                          ? 'font-semibold text-[#111315] dark:text-[#F3F4F6]'
                          : 'text-[#52525B] dark:text-[#9CA3AF]'
                      }
                    >
                      {item.emoji} {item.label}
                    </span>
                    <span className="font-mono tabular-nums text-[#111315] dark:text-[#F3F4F6]">
                      {faceCount > 0 && activeExpression ? `${pct}%` : '—'}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#E4E4E7] dark:bg-[#1D2026]">
                    <div
                      className={`h-full transition-all ${
                        isPrimary
                          ? 'bg-[#C27814] dark:bg-[#E5A032]'
                          : item.id === 'neutral'
                            ? 'bg-[#71717A] dark:bg-[#6B7280]'
                            : 'bg-[#4EAD82]/80'
                      }`}
                      style={{
                        width: faceCount > 0 && activeExpression ? `${pct}%` : '0%',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Bounded Recent History */}
        <section className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-5 dark:border-[#272B33] dark:bg-[#14161A]">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[#111315] dark:text-[#F3F4F6]">
              Recent Analysis Timeline (Max {MAX_HISTORY})
            </h2>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => setHistory([])}
                className="text-xs text-[#52525B] hover:text-[#111315] dark:text-[#9CA3AF] dark:hover:text-[#F3F4F6]"
              >
                Clear
              </button>
            )}
          </div>
          {history.length === 0 ? (
            <p className="mt-2 text-xs text-[#52525B] dark:text-[#9CA3AF]">
              No session snapshots recorded yet. Snapshots stay in memory only and clear on exit.
            </p>
          ) : (
            <ul className="mt-3 max-h-48 divide-y divide-[#E4E4E7] overflow-y-auto text-xs dark:divide-[#272B33]">
              {history.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-2 py-1.5"
                >
                  <span className="truncate font-medium text-[#111315] dark:text-[#F3F4F6]">
                    {item.primaryLabel}
                  </span>
                  <span className="shrink-0 font-mono tabular-nums text-[#52525B] dark:text-[#9CA3AF]">
                    {item.headDirection} · {Math.round(item.topScore * 100)}%
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <PerformancePanel
          metrics={metrics}
          modelState={faceModelState}
          defaultExpanded={settings.showPerformancePanel}
        />
      </aside>
    </div>
  );
}
