export type WorkspaceId =
  | 'overview'
  | 'gesture-lab'
  | 'face-tracking'
  | 'air-canvas'
  | 'voice-studio'
  | 'settings';

export type CameraStatus =
  | 'idle'
  | 'requesting'
  | 'active'
  | 'denied'
  | 'unavailable'
  | 'busy'
  | 'interrupted'
  | 'stopped'
  | 'error';

export interface CameraDeviceInfo {
  deviceId: string;
  label: string;
}

export interface CameraErrorInfo {
  code:
    | 'permission-denied'
    | 'not-found'
    | 'device-busy'
    | 'overconstrained'
    | 'unsupported'
    | 'insecure-context'
    | 'stream-interrupted'
    | 'unknown';
  title: string;
  message: string;
  recoveryActionLabel: string;
}

export interface CameraState {
  status: CameraStatus;
  stream: MediaStream | null;
  devices: CameraDeviceInfo[];
  activeDeviceId: string | null;
  error: CameraErrorInfo | null;
  isTabVisible: boolean;
  resolution: {width: number; height: number} | null;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface NormalizedLandmark3D {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export type HandednessLabel = 'Left' | 'Right' | 'Unknown';

export type GestureId =
  | 'peace'
  | 'thumbs_up'
  | 'thumbs_down'
  | 'open_palm'
  | 'closed_fist'
  | 'pointing_up'
  | 'pointing_down'
  | 'pointing_left'
  | 'pointing_right'
  | 'rock_horns'
  | 'pinch'
  | 'unknown';

export type GestureClassificationState =
  | 'no_hand'
  | 'transitioning'
  | 'recognized'
  | 'ambiguous'
  | 'unsupported'
  | 'tracking_lost';

export type FingerName = 'thumb' | 'index' | 'middle' | 'ring' | 'pinky';

export interface FingerGeometryDetail {
  extended: boolean;
  curled: boolean;
  extensionScore: number;
  curlScore: number;
}

export type FingerExtensionMap = Record<FingerName, boolean>;

export type FingerDetailMap = Record<FingerName, FingerGeometryDetail>;

export interface GestureCandidateScore {
  gesture: GestureId;
  label: string;
  score: number;
}

export interface GestureClassification {
  gesture: GestureId;
  label: string;
  rawGesture: GestureId;
  state: GestureClassificationState;
  /** Short actionable hint when ambiguous or unsupported */
  hint: string | null;
  /** Proportion of recent temporal frames agreeing on this pose (0..1) */
  stability: number;
  /** Documented geometric match score (0..1) */
  geometricConfidence: number;
  handedness: HandednessLabel;
  palmFacing: 'camera' | 'away' | 'side' | 'unknown';
  fingers: FingerExtensionMap;
  fingerDetails: FingerDetailMap;
  candidateScores: GestureCandidateScore[];
  pinchDistanceNorm: number;
  /** Continuous [0..1] confidence that index is extended and middle/ring/pinky are curled regardless of angle */
  indexPointingConfidence: number;
  /** Continuous [0..1] confidence that index + middle are extended and ring/pinky are curled (two-finger hover/slider control) */
  twoFingerConfidence: number;
  isAmbiguous: boolean;
}

export interface TrackedHand {
  index: number;
  landmarks: NormalizedLandmark3D[];
  handedness: HandednessLabel;
  classification: GestureClassification;
}

/**
 * User-facing anatomical head direction convention:
 * - Your Left: user turns their head toward their own anatomical left
 * - Your Right: user turns their head toward their own anatomical right
 * - Up: user tilts/turns face upward
 * - Down: user tilts/turns face downward
 * - Center: neutral dead zone around calibrated center
 */
export type HeadDirection =
  | 'Center'
  | 'Your Left'
  | 'Your Right'
  | 'Up'
  | 'Down';

export interface HeadCalibrationOffset {
  yawDeg: number;
  pitchDeg: number;
  calibrated: boolean;
  sampleCount: number;
}

export interface HeadPoseEstimate {
  valid: boolean;
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  rawYawDeg: number;
  rawPitchDeg: number;
  direction: HeadDirection;
  source: 'transformation-matrix' | 'landmark-geometry' | 'unavailable';
  calibrated: boolean;
}

export type EmotionClassId =
  | 'happy'
  | 'sad'
  | 'angry'
  | 'fear'
  | 'surprise'
  | 'disgust'
  | 'neutral';

export interface EmotionScoreItem {
  id: EmotionClassId;
  label: string;
  emoji: string;
  /** Softmax relative class score (0..1) from ONNX FER+ CNN */
  score: number;
}

export interface FacialExpressionResult {
  status: 'available' | 'uncertain' | 'loading' | 'unavailable';
  primaryEmotion: EmotionClassId | 'uncertain';
  primaryLabel: string;
  primaryEmoji: string;
  /** Softmax top-class score; NOT a calibrated psychological probability */
  topScore: number;
  /** Margin between top-1 and top-2 softmax scores */
  margin: number;
  scores: EmotionScoreItem[];
  secondaryEmotions: EmotionClassId[];
  uncertaintyReason: string | null;
  inferenceTimeMs: number | null;
  timestampMs: number;
  modelName: string;
}

export interface AnalysisHistoryEntry {
  id: number;
  timestampMs: number;
  primaryEmotion: EmotionClassId | 'uncertain';
  primaryLabel: string;
  headDirection: HeadDirection | 'Unavailable';
  topScore: number;
}

export type AirCanvasMode =
  | 'DRAW_MODE'
  | 'TOOLBAR_MODE'
  | 'PAUSED'
  | 'TRACKING_LOST';

export type PenState =
  | 'DRAWING'
  | 'STATIONARY'
  | 'TOOLBAR_HOVER'
  | 'TOOLBAR_PRESSED'
  | 'SLIDER_DRAG'
  | 'PAUSED'
  | 'TRACKING_LOST'
  | 'RESUMING';

export type DrawingTool = 'brush' | 'eraser';

export interface StrokePoint {
  /** Normalized stage coordinates [0..1] for DPR/resize-independent rendering */
  x: number;
  y: number;
  timestamp: number;
  velocity: number;
}

export interface DrawingStroke {
  id: string;
  tool: DrawingTool;
  color: string;
  /** Stroke width in reference 1000px-wide stage units so width scales cleanly */
  size: number;
  points: StrokePoint[];
}

export type HandSensitivity = 'low' | 'standard' | 'high';

export type ThemeMode = 'dark' | 'light';

export interface AppSettings {
  selectedDeviceId: string;
  handSensitivity: HandSensitivity;
  showLandmarks: boolean;
  showPerformancePanel: boolean;
  defaultBrushSize: number;
  defaultEraserSize: number;
  theme: ThemeMode;
  reducedMotion: boolean;
  mirrorCamera: boolean;
}

export interface PerformanceMetrics {
  inferenceFps: number;
  renderFps: number;
  avgInferenceMs: number;
  recentInferenceMs: number;
  worstInferenceMs: number;
  droppedFrames: number;
  modelLoadMs: number | null;
  totalProcessedFrames: number;
}

export type ModelStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface ModelLoadState {
  status: ModelStatus;
  source: 'local' | 'cdn' | null;
  error: string | null;
  loadDurationMs: number | null;
}
