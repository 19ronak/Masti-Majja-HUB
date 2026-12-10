import {useCallback, useEffect, useRef, useState} from 'react';
import {Eye, EyeOff, Hand} from 'lucide-react';
import {useCamera} from '../../app/providers/CameraProvider';
import {useSettings} from '../../app/providers/SettingsProvider';
import {CameraStateOverlay} from '../../components/camera/CameraStateOverlay';
import {PerformancePanel} from '../../components/feedback/PerformancePanel';
import {PerformanceTracker} from '../../services/performance/performanceTracker';
import {FrameScheduler} from '../../services/vision/frameScheduler';
import {
  GESTURE_LABELS,
  GestureStabilizer,
  classifyHandPose,
} from '../../services/vision/gestureClassifier';
import {visionModelService} from '../../services/vision/visionModelService';
import type {
  FingerName,
  GestureClassification,
  GestureId,
  HandednessLabel,
  ModelLoadState,
  NormalizedLandmark3D,
  PerformanceMetrics,
} from '../../types/vision';
import {drawHandSkeleton} from './handOverlay';

const SUPPORTED_GESTURE_GUIDE: Array<{name: string; cue: string}> = [
  {name: 'Peace Sign', cue: 'Index + middle extended in a V, ring & pinky curled'},
  {name: 'Thumbs Up / Down', cue: 'Thumb vertical up or down, four fingers curled'},
  {name: 'Open Palm', cue: 'All five digits extended and comfortably spread'},
  {name: 'Closed Fist', cue: 'Four fingers curled cleanly with thumb tucked'},
  {name: 'Pointing (Up / Down / Left / Right)', cue: 'Index extended cleanly along one axis'},
  {name: 'Rock / Horns', cue: 'Index + pinky extended, middle + ring curled'},
];

const FINGER_NAMES: FingerName[] = ['thumb', 'index', 'middle', 'ring', 'pinky'];
const GESTURE_FEEDBACK_ICONS: Partial<Record<GestureId, string>> = {
  peace: '✌️',
  thumbs_up: '👍',
  thumbs_down: '👎',
  open_palm: '✋',
  closed_fist: '✊',
  pointing_up: '☝️',
  pointing_down: '👇',
  pointing_left: '👈',
  pointing_right: '👉',
  rock_horns: '🤘',
  pinch: '🤏',
};

export function GestureLabWorkspace() {
  const {camera, startCamera} = useCamera();
  const {settings} = useSettings();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const perfRef = useRef(new PerformanceTracker());
  const stabilizerRef = useRef(new GestureStabilizer(settings.handSensitivity));
  const schedulerRef = useRef<FrameScheduler | null>(null);
  const lastUiSyncRef = useRef(0);
  const mountedRef = useRef(true);
  const lastValidHandsRef = useRef<{
    hands: NormalizedLandmark3D[][];
    lostAt: number | null;
  }>({hands: [], lostAt: null});

  const [modelState, setModelState] = useState<ModelLoadState>({
    status: 'idle',
    source: null,
    error: null,
    loadDurationMs: null,
  });
  const [showTechnicalDetail, setShowTechnicalDetail] = useState(false);
  const [handCount, setHandCount] = useState(0);
  const [classification, setClassification] = useState<GestureClassification | null>(null);
  const [gestureFeedback, setGestureFeedback] = useState<{gesture: GestureId; label: string; visible: boolean} | null>(null);
  const lastFeedbackGestureRef = useRef<GestureId | null>(null);
  const gestureFeedbackTimerRef = useRef<number | null>(null);
  const [wristSample, setWristSample] = useState<NormalizedLandmark3D | null>(null);
  const [hadTrackingLoss, setHadTrackingLoss] = useState(false);
  const [metrics, setMetrics] = useState<PerformanceMetrics>(() =>
    perfRef.current.getMetrics(),
  );

  useEffect(() => {
    stabilizerRef.current.setSensitivity(settings.handSensitivity);
  }, [settings.handSensitivity]);

  // Attach MediaStream to video element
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
      lastValidHandsRef.current = {hands: [], lostAt: null};
      stabilizerRef.current.reset();
      setHandCount(0);
      setClassification(null);
      setWristSample(null);
      setHadTrackingLoss(false);
      const canvas = overlayCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
  }, [camera.status, camera.stream]);

  const loadHandModel = useCallback(async () => {
    try {
      await visionModelService.acquireHandLandmarker(2, (next) => {
        if (!mountedRef.current) return;
        setModelState(next);
        if (next.loadDurationMs !== null) {
          perfRef.current.setModelLoadDuration(next.loadDurationMs);
        }
      });
    } catch {
      // Model state already captures error message for UI recovery
    }
  }, []);

  useEffect(() => {
    if (camera.status === 'active' && modelState.status === 'idle') {
      void loadHandModel();
    }
  }, [camera.status, modelState.status, loadHandModel]);

  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) return;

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
          camera.status === 'active' && modelState.status === 'ready',
        onFrame: (timestampMs) => {
          const video = videoRef.current;
          const canvas = overlayCanvasRef.current;
          if (!video || !canvas) return;

          const result = visionModelService.detectHandForVideo(video, timestampMs);
          const ctx = canvas.getContext('2d');
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const cssW = canvas.width / dpr;
          const cssH = canvas.height / dpr;

          const hands = (result?.landmarks ?? []) as NormalizedLandmark3D[][];
          const now = performance.now();

          if (ctx) {
            ctx.save();
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, cssW, cssH);

            if (hands.length > 0) {
              lastValidHandsRef.current = {hands, lostAt: null};
              if (settings.showLandmarks) {
                drawHandSkeleton(ctx, cssW, cssH, hands, {
                  videoWidth: video.videoWidth,
                  videoHeight: video.videoHeight,
                  mirrored: settings.mirrorCamera,
                  opacity: 1,
                  accentColor: '#E5A032',
                });
              }
            } else {
              if (
                lastValidHandsRef.current.hands.length > 0 &&
                lastValidHandsRef.current.lostAt === null
              ) {
                lastValidHandsRef.current.lostAt = now;
              }
              const lostAt = lastValidHandsRef.current.lostAt;
              if (lostAt !== null && now - lostAt < 200 && settings.showLandmarks) {
                const fade = 1 - (now - lostAt) / 200;
                drawHandSkeleton(ctx, cssW, cssH, lastValidHandsRef.current.hands, {
                  videoWidth: video.videoWidth,
                  videoHeight: video.videoHeight,
                  mirrored: settings.mirrorCamera,
                  opacity: fade * 0.45,
                  accentColor: '#E5A032',
                });
              } else {
                lastValidHandsRef.current = {hands: [], lostAt: null};
              }
            }
            ctx.restore();
          }

          if (hands.length > 0) {
            const rawHandedness = result?.handedness?.[0]?.[0]?.categoryName;
            const handedness: HandednessLabel =
              rawHandedness === 'Left' || rawHandedness === 'Right'
                ? rawHandedness
                : 'Unknown';

            const rawClass = classifyHandPose(hands[0], {
              handedness,
              mirrored: settings.mirrorCamera,
              sensitivity: settings.handSensitivity,
              enablePinch: false,
            });
            const stabilized = stabilizerRef.current.update(rawClass);

            if (now - lastUiSyncRef.current >= 90) {
              lastUiSyncRef.current = now;
              setHandCount(hands.length);
              setClassification(stabilized);
              setWristSample(hands[0][0] ?? null);
              setHadTrackingLoss(false);
              setMetrics(perf.getMetrics(now));
            }
          } else {
            stabilizerRef.current.reset();
            if (now - lastUiSyncRef.current >= 90) {
              lastUiSyncRef.current = now;
              setHandCount((prev) => {
                if (prev > 0) setHadTrackingLoss(true);
                return 0;
              });
              setClassification(null);
              setWristSample(null);
              setMetrics(perf.getMetrics(now));
            }
          }
        },
        onError: (err) => {
          setModelState({
            status: 'error',
            source: null,
            error:
              err instanceof Error
                ? err.message
                : 'Hand inference stopped due to a runtime error.',
            loadDurationMs: null,
          });
        },
      },
      perf,
    );

    schedulerRef.current = scheduler;
    scheduler.setPaused(!camera.isTabVisible);
    if (camera.status === 'active' && modelState.status === 'ready') {
      scheduler.start();
    }

    return () => {
      scheduler.stop();
    };
  }, [
    camera.status,
    camera.isTabVisible,
    modelState.status,
    settings.mirrorCamera,
    settings.showLandmarks,
    settings.handSensitivity,
  ]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (gestureFeedbackTimerRef.current !== null) window.clearTimeout(gestureFeedbackTimerRef.current);
      visionModelService.disposeHandLandmarker();
      stabilizerRef.current.reset();
    };
  }, []);

  // GestureStabilizer already filters frame noise; react only to stable, supported transitions.
  useEffect(() => {
    if (camera.status !== 'active' || handCount === 0) {
      lastFeedbackGestureRef.current = null;
      setGestureFeedback(null);
      if (gestureFeedbackTimerRef.current !== null) window.clearTimeout(gestureFeedbackTimerRef.current);
      gestureFeedbackTimerRef.current = null;
      return;
    }
    if (classification?.state !== 'recognized' || classification.gesture === 'unknown') return;
    const gesture = classification.gesture;
    if (lastFeedbackGestureRef.current === gesture) return;
    lastFeedbackGestureRef.current = gesture;
    if (gestureFeedbackTimerRef.current !== null) window.clearTimeout(gestureFeedbackTimerRef.current);
    setGestureFeedback({gesture, label: GESTURE_LABELS[gesture], visible: true});
    gestureFeedbackTimerRef.current = window.setTimeout(() => {
      setGestureFeedback((current) => current?.gesture === gesture ? {...current, visible: false} : current);
      gestureFeedbackTimerRef.current = window.setTimeout(() => setGestureFeedback((current) => current?.gesture === gesture ? null : current), 240);
    }, 1850);
  }, [camera.status, handCount, classification?.state, classification?.gesture]);

  const stateBadge = (() => {
    if (camera.status !== 'active') return '○ Camera inactive';
    if (modelState.status === 'loading') return '○ Loading hand model';
    if (modelState.status === 'error') return '✖ Model error';
    if (handCount === 0) {
      return hadTrackingLoss ? '○ Tracking lost' : '○ No hand detected';
    }
    switch (classification?.state) {
      case 'recognized':
        return '● Supported gesture recognized';
      case 'transitioning':
        return '◐ Transitioning pose';
      case 'ambiguous':
        return '▲ Ambiguous pose';
      case 'unsupported':
        return '▲ Unsupported pose';
      default:
        return '○ Tracking';
    }
  })();

  return (
    <div className="hub-workspace-page mx-auto grid max-w-[1440px] grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12">
      {/* Primary Camera Stage */}
      <div className="flex flex-col gap-4 lg:col-span-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-semibold tracking-tight text-[#111315] dark:text-[#F3F4F6]">
              Gesture Lab
            </h1>
            <p className="text-sm text-[#52525B] dark:text-[#9CA3AF]">
              Continuous 21-point hand scoring with adaptive palm scale and temporal vote stabilization
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs">
            <span
              role="status"
              aria-live="polite"
              className={`font-medium ${
                handCount > 0 && classification?.state === 'recognized'
                  ? 'text-[#2E7D5B] dark:text-[#4EAD82]'
                  : classification?.isAmbiguous
                    ? 'text-[#B5700F] dark:text-[#E5A032]'
                    : 'text-[#52525B] dark:text-[#9CA3AF]'
              }`}
            >
              {stateBadge}
            </span>
            <span className="font-mono tabular-nums text-[#52525B] dark:text-[#9CA3AF]">
              {metrics.inferenceFps.toFixed(1)} fps
            </span>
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
            aria-label="Hand landmark skeleton overlay"
            className="pointer-events-none absolute inset-0 h-full w-full"
          />
          {gestureFeedback && (
            <div
              role="status"
              aria-live="polite"
              className={`recognition-toast absolute left-1/2 top-4 z-20 flex items-center gap-2.5 rounded-xl border border-white/15 bg-[#17191D]/90 px-4 py-2.5 text-sm font-semibold text-white shadow-[0_12px_30px_rgba(0,0,0,.28)] backdrop-blur-sm ${gestureFeedback.visible ? 'recognition-toast-enter' : 'recognition-toast-exit'}`}
            >
              <span className="recognition-toast-icon" aria-hidden="true">{GESTURE_FEEDBACK_ICONS[gestureFeedback.gesture] ?? '●'}</span>
              <span>{gestureFeedback.label}</span>
            </div>
          )}
          <CameraStateOverlay
            camera={camera}
            modelState={modelState}
            workspaceName="Gesture Lab"
            onStartCamera={() => void startCamera()}
            onRetryModel={() => void loadHandModel()}
          />
        </div>

        {/* Guidance + Toggle for Technical Landmark & Scoring Telemetry */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] px-4 py-3 text-xs text-[#52525B] dark:border-[#272B33] dark:bg-[#14161A] dark:text-[#9CA3AF]">
          <span>
            Hold your hand 40–70 cm from the camera against balanced front lighting. Natural wrist tilts are supported.
          </span>
          <button
            type="button"
            onClick={() => setShowTechnicalDetail((v) => !v)}
            className="inline-flex items-center gap-1.5 font-medium text-[#A3620D] hover:text-[#C27814] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C27814] dark:text-[#E5A032] dark:hover:text-[#F3F4F6]"
          >
            {showTechnicalDetail ? (
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {showTechnicalDetail ? 'Hide technical debug' : 'Show technical debug'}
          </button>
        </div>

        {showTechnicalDetail && (
          <div className="space-y-4 rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-4 text-xs dark:border-[#272B33] dark:bg-[#14161A]">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-[#111315] dark:text-[#F3F4F6]">
                Live Landmark &amp; Candidate Scoring (Primary Hand)
              </h2>
              {wristSample && (
                <span className="font-mono tabular-nums text-[#52525B] dark:text-[#9CA3AF]">
                  Wrist ({wristSample.x.toFixed(2)}, {wristSample.y.toFixed(2)}, {wristSample.z.toFixed(2)})
                </span>
              )}
            </div>

            {classification ? (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  {FINGER_NAMES.map((fn) => {
                    const d = classification.fingerDetails[fn];
                    return (
                      <div
                        key={fn}
                        className="rounded-lg border border-[#E4E4E7] bg-[#F4F4F5] p-2.5 dark:border-[#272B33] dark:bg-[#1D2026]"
                      >
                        <div className="flex items-center justify-between font-medium capitalize text-[#111315] dark:text-[#F3F4F6]">
                          <span>{fn}</span>
                          <span className="font-mono text-[11px] text-[#A3620D] dark:text-[#E5A032]">
                            {d.extended ? 'EXT' : d.curled ? 'CURL' : 'MID'}
                          </span>
                        </div>
                        <div className="mt-1 font-mono text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
                          Ext {Math.round(d.extensionScore * 100)}% · Curl{' '}
                          {Math.round(d.curlScore * 100)}%
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 gap-3 border-t border-[#E4E4E7] pt-3 sm:grid-cols-2 dark:border-[#272B33]">
                  <div>
                    <div className="mb-1.5 text-[#52525B] dark:text-[#9CA3AF]">
                      Top Candidate Scores
                    </div>
                    <ul className="space-y-1 font-mono">
                      {classification.candidateScores.map((c) => (
                        <li key={c.gesture} className="flex justify-between">
                          <span className="text-[#111315] dark:text-[#F3F4F6]">
                            {c.label}
                          </span>
                          <span className="tabular-nums text-[#52525B] dark:text-[#9CA3AF]">
                            {Math.round(c.score * 100)}%
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="space-y-1.5 font-mono">
                    <div className="text-[#52525B] dark:text-[#9CA3AF]">
                      Palm Facing:{' '}
                      <span className="text-[#111315] dark:text-[#F3F4F6]">
                        {classification.palmFacing}
                      </span>
                    </div>
                    <div className="text-[#52525B] dark:text-[#9CA3AF]">
                      Thumb–Index Gap:{' '}
                      <span className="text-[#111315] dark:text-[#F3F4F6]">
                        {classification.pinchDistanceNorm.toFixed(2)}
                      </span>
                    </div>
                    <div className="text-[#52525B] dark:text-[#9CA3AF]">
                      Raw Candidate:{' '}
                      <span className="text-[#111315] dark:text-[#F3F4F6]">
                        {GESTURE_LABELS[classification.rawGesture]}
                      </span>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <p className="text-[#52525B] dark:text-[#9CA3AF]">
                No hand landmarks currently in frame.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Right Inspection Column */}
      <aside className="flex flex-col gap-4 lg:col-span-4">
        <section className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-5 dark:border-[#272B33] dark:bg-[#14161A]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#52525B] dark:text-[#9CA3AF]">
              Recognized Gesture
            </span>
            <span className="font-mono text-xs tabular-nums text-[#52525B] dark:text-[#9CA3AF]">
              Hands: {handCount}
            </span>
          </div>

          <div className="mt-3 flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E4E4E7] bg-[#F4F4F5] text-[#C27814] dark:border-[#272B33] dark:bg-[#1D2026] dark:text-[#E5A032]">
              <Hand className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="truncate font-display text-xl font-semibold text-[#111315] dark:text-[#F3F4F6]">
                {handCount === 0
                  ? hadTrackingLoss
                    ? 'Tracking lost'
                    : 'No hand detected'
                  : classification?.label ?? GESTURE_LABELS.unknown}
              </div>
              <div className="text-xs text-[#52525B] dark:text-[#9CA3AF]">
                {handCount > 0 && classification
                  ? `Subject hand: ${classification.handedness}`
                  : 'Present one or two hands clearly'}
              </div>
            </div>
          </div>

          {handCount > 0 && classification?.hint && (
            <div className="mt-3 rounded-lg border border-[#E5A032]/40 bg-[#E5A032]/10 px-3 py-2 text-xs text-[#8A5B0E] dark:text-[#E5A032]">
              {classification.hint}
            </div>
          )}

          {/* Separate Temporal Stability vs Geometric Fit */}
          <div className="mt-5 grid grid-cols-2 gap-4 border-t border-[#E4E4E7] pt-4 dark:border-[#272B33]">
            <div>
              <div className="text-xs text-[#52525B] dark:text-[#9CA3AF]">
                Temporal Stability
              </div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#111315] dark:text-[#F3F4F6]">
                {classification ? `${Math.round(classification.stability * 100)}%` : '—'}
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E4E4E7] dark:bg-[#1D2026]">
                <div
                  className="h-full bg-[#C27814] transition-all dark:bg-[#E5A032]"
                  style={{
                    width: `${classification ? Math.round(classification.stability * 100) : 0}%`,
                  }}
                />
              </div>
            </div>
            <div>
              <div className="text-xs text-[#52525B] dark:text-[#9CA3AF]">
                Geometric Fit
              </div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#111315] dark:text-[#F3F4F6]">
                {classification
                  ? `${Math.round(classification.geometricConfidence * 100)}%`
                  : '—'}
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E4E4E7] dark:bg-[#1D2026]">
                <div
                  className="h-full bg-[#2E7D5B] transition-all dark:bg-[#4EAD82]"
                  style={{
                    width: `${
                      classification
                        ? Math.round(classification.geometricConfidence * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-[#52525B] dark:text-[#9CA3AF]">
            Temporal stability measures rolling frame-vote agreement; geometric fit measures continuous 21-landmark separation from ambiguous poses.
          </p>
        </section>

        <section className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-5 dark:border-[#272B33] dark:bg-[#14161A]">
          <h2 className="font-display text-sm font-semibold text-[#111315] dark:text-[#F3F4F6]">
            Supported Poses (10)
          </h2>
          <ul className="mt-3 divide-y divide-[#E4E4E7] text-xs dark:divide-[#272B33]">
            {SUPPORTED_GESTURE_GUIDE.map((item) => (
              <li key={item.name} className="py-2 first:pt-0 last:pb-0">
                <div className="font-medium text-[#111315] dark:text-[#F3F4F6]">
                  {item.name}
                </div>
                <div className="text-[#52525B] dark:text-[#9CA3AF]">{item.cue}</div>
              </li>
            ))}
          </ul>
        </section>

        <PerformancePanel
          metrics={metrics}
          modelState={modelState}
          defaultExpanded={settings.showPerformancePanel}
        />
      </aside>
    </div>
  );
}
