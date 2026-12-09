import * as ort from 'onnxruntime-web/wasm';
import type {
  EmotionClassId,
  EmotionScoreItem,
  FacialExpressionResult,
  HeadPoseEstimate,
  ModelLoadState,
  NormalizedLandmark3D,
} from '../../types/vision';
import {isValidLandmark} from '../../utils/coordinates';
import {HeadPoseTracker, type MatrixLike} from './headPose';

export const EMOTION_LOCAL_MODEL_URL = '/models/enet_b0_8_va_mtl.onnx';
export const EMOTION_ORT_WASM_URL = '/ort/ort-wasm-simd-threaded.wasm';
export const EMOTION_CDN_MODEL_URL =
  'https://raw.githubusercontent.com/sb-ai-lab/EmotiEffLib/main/models/affectnet_emotions/onnx/enet_b0_8_va_mtl.onnx';

export const EMOTION_MODEL_CARD = {
  name: 'EmotiEffLib EfficientNet-B0 7-Class (HSEmotion)',
  architecture: 'EfficientNet-B0 CNN (ONNX Runtime Web, fp32)',
  source: 'https://github.com/sb-ai-lab/EmotiEffLib',
  paper:
    'Savchenko, "MT-EmotiEffNet: Facial Expression and Engagement Recognition with EfficientNet" (AffectNet & RAF-DB)',
  dataset: 'AffectNet + VGGFace2 + RAF-DB aligned facial portraits',
  license: 'Apache-2.0 License',
  inputSpec: '1 x 3 x 224 x 224 RGB Float32 (ImageNet mean/std normalized)',
  outputType:
    '7-class softmax distribution (Neutral, Happy, Shock / Surprise, Sad, Angry, Disgust, Fear)',
  limitations:
    'Analyzes facial landmarks and visible expression geometry only — never performs biometric identity recognition or matches named individuals. Extreme angles, heavy occlusion, severe backlight, and subtle micro-expressions reduce confidence. Ambiguous or low-quality frames report Expression uncertain rather than guessing.',
} as const;

/**
 * Strictly the 7 supported expression categories mapped from EmotiEffLib
 * enet_b0_8_va_mtl raw output channels:
 *   raw[0] Anger -> angry
 *   raw[2] Disgust -> disgust
 *   raw[3] Fear -> fear
 *   raw[4] Happiness -> happy
 *   raw[5] Neutral -> neutral
 *   raw[6] Sadness -> sad
 *   raw[7] Surprise -> surprise
 * Raw channel [1] and valence/arousal channels [8, 9] are omitted before softmax.
 */
export const EMOTION_CLASSES: ReadonlyArray<{
  index: number;
  rawChannel: number;
  id: EmotionClassId;
  label: string;
  emoji: string;
}> = [
  {index: 0, rawChannel: 5, id: 'neutral', label: 'Neutral', emoji: '😐'},
  {index: 1, rawChannel: 4, id: 'happy', label: 'Happy', emoji: '😀'},
  {index: 2, rawChannel: 7, id: 'surprise', label: 'Shock / Surprise', emoji: '😲'},
  {index: 3, rawChannel: 6, id: 'sad', label: 'Sad', emoji: '🙁'},
  {index: 4, rawChannel: 0, id: 'angry', label: 'Angry', emoji: '😠'},
  {index: 5, rawChannel: 2, id: 'disgust', label: 'Disgust', emoji: '🤢'},
  {index: 6, rawChannel: 3, id: 'fear', label: 'Fear', emoji: '😨'},
];

export const EMOTION_INPUT_SIZE = 224;
const IMAGENET_MEAN = [0.485, 0.456, 0.406] as const;
const IMAGENET_STD = [0.229, 0.224, 0.225] as const;

const MIN_FACE_SIZE_PX = 24;
const MIN_IN_FRAME_COVERAGE = 0.7;
const MIN_CROP_MEAN_LUMA = 24;
const MAX_CROP_MEAN_LUMA = 240;
const MIN_CROP_CONTRAST_STD = 11;
const UNCERTAIN_TOP_SCORE_MIN = 0.34;
const UNCERTAIN_MARGIN_MIN = 0.06;

export interface FaceCropGeometry {
  valid: boolean;
  centerX: number;
  centerY: number;
  cropSizePx: number;
  rollRad: number;
  inFrameCoverage: number;
  normalizedCentroidX: number;
  normalizedCentroidY: number;
  normalizedBox: {minX: number; minY: number; maxX: number; maxY: number};
  reason: string | null;
}

export interface CropQualityAssessment {
  valid: boolean;
  meanLuma: number;
  contrastStd: number;
  reason: string | null;
}

/**
 * Computes an upright tight-portrait square crop matching face-detector framing
 * (forehead/eyebrows to chin, cheek to cheek) from MediaPipe's 478 landmarks.
 */
export function computeFaceCropGeometry(
  landmarks: readonly NormalizedLandmark3D[],
  videoWidth: number,
  videoHeight: number,
): FaceCropGeometry {
  const invalidBase: FaceCropGeometry = {
    valid: false,
    centerX: 0,
    centerY: 0,
    cropSizePx: 0,
    rollRad: 0,
    inFrameCoverage: 0,
    normalizedCentroidX: 0.5,
    normalizedCentroidY: 0.5,
    normalizedBox: {minX: 0, minY: 0, maxX: 0, maxY: 0},
    reason: 'Insufficient landmarks or invalid video dimensions.',
  };

  if (
    !Array.isArray(landmarks) ||
    landmarks.length < 468 ||
    !Number.isFinite(videoWidth) ||
    !Number.isFinite(videoHeight) ||
    videoWidth <= 0 ||
    videoHeight <= 0
  ) {
    return invalidBase;
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < 468; i += 1) {
    const lm = landmarks[i];
    if (!isValidLandmark(lm)) {
      return {
        ...invalidBase,
        reason: 'Non-finite or out-of-range face landmark.',
      };
    }
    if (lm.x < minX) minX = lm.x;
    if (lm.x > maxX) maxX = lm.x;
    if (lm.y < minY) minY = lm.y;
    if (lm.y > maxY) maxY = lm.y;
  }

  const normalizedCentroidX = (minX + maxX) * 0.5;
  const normalizedCentroidY = (minY + maxY) * 0.5;
  const normalizedBox = {minX, minY, maxX, maxY};

  const boxW = (maxX - minX) * videoWidth;
  const boxH = (maxY - minY) * videoHeight;
  const baseSize = Math.max(boxW, boxH);
  if (baseSize < MIN_FACE_SIZE_PX) {
    return {
      ...invalidBase,
      cropSizePx: baseSize,
      normalizedCentroidX,
      normalizedCentroidY,
      normalizedBox,
      reason: 'Face is too small in frame; unable to classify expression reliably.',
    };
  }

  // Tight 4% framing preserves eyebrow furrow, nose bridge, and mouth geometry inside 224x224
  const cropSizePx = baseSize * 1.04;
  const centerX = normalizedCentroidX * videoWidth;
  const centerY = normalizedCentroidY * videoHeight;

  const left = centerX - cropSizePx * 0.5;
  const top = centerY - cropSizePx * 0.5;
  const right = centerX + cropSizePx * 0.5;
  const bottom = centerY + cropSizePx * 0.5;

  const interW = Math.max(0, Math.min(videoWidth, right) - Math.max(0, left));
  const interH = Math.max(0, Math.min(videoHeight, bottom) - Math.max(0, top));
  const inFrameCoverage = (interW * interH) / (cropSizePx * cropSizePx);

  if (inFrameCoverage < MIN_IN_FRAME_COVERAGE) {
    return {
      ...invalidBase,
      centerX,
      centerY,
      cropSizePx,
      inFrameCoverage,
      normalizedCentroidX,
      normalizedCentroidY,
      normalizedBox,
      reason: 'Face is partially outside the camera frame.',
    };
  }

  // Eye-line roll for upright alignment (subject right eye #33 -> subject left eye #263)
  const re = landmarks[33];
  const le = landmarks[263];
  const rollRad = Math.atan2(
    (le.y - re.y) * videoHeight,
    (le.x - re.x) * videoWidth,
  );

  return {
    valid: true,
    centerX,
    centerY,
    cropSizePx,
    rollRad,
    inFrameCoverage,
    normalizedCentroidX,
    normalizedCentroidY,
    normalizedBox,
    reason: null,
  };
}

/**
 * Assesses brightness & contrast across the RGBA face crop so dark, washed-out,
 * or occluded frames report uncertainty cleanly instead of guessing.
 */
export function assessRgbCropQuality(rgba: Uint8ClampedArray): CropQualityAssessment {
  const pixelCount = Math.floor(rgba.length / 4);
  if (pixelCount === 0) {
    return {
      valid: false,
      meanLuma: 0,
      contrastStd: 0,
      reason: 'Empty face crop buffer.',
    };
  }

  let sum = 0;
  for (let i = 0; i < pixelCount; i += 1) {
    const base = i * 4;
    const luma =
      0.299 * rgba[base] + 0.587 * rgba[base + 1] + 0.114 * rgba[base + 2];
    sum += luma;
  }
  const meanLuma = sum / pixelCount;

  let sqDiffSum = 0;
  for (let i = 0; i < pixelCount; i += 1) {
    const base = i * 4;
    const luma =
      0.299 * rgba[base] + 0.587 * rgba[base + 1] + 0.114 * rgba[base + 2];
    const d = luma - meanLuma;
    sqDiffSum += d * d;
  }
  const contrastStd = Math.sqrt(sqDiffSum / pixelCount);

  if (meanLuma < MIN_CROP_MEAN_LUMA) {
    return {
      valid: false,
      meanLuma,
      contrastStd,
      reason: 'Lighting is too dark to classify facial expression reliably.',
    };
  }
  if (meanLuma > MAX_CROP_MEAN_LUMA) {
    return {
      valid: false,
      meanLuma,
      contrastStd,
      reason: 'Face lighting is overexposed / washed out.',
    };
  }
  if (contrastStd < MIN_CROP_CONTRAST_STD) {
    return {
      valid: false,
      meanLuma,
      contrastStd,
      reason: 'Low facial contrast or heavy occlusion; improve front lighting.',
    };
  }

  return {
    valid: true,
    meanLuma,
    contrastStd,
    reason: null,
  };
}

/**
 * Converts RGBA pixel buffer (224x224x4) into CHW RGB Float32 tensor
 * normalized with ImageNet mean/std expected by EmotiEffLib EfficientNet-B0.
 * Applies mild contrast stabilization only when dim yet valid.
 */
export function rgbaToEmotiEffTensor(
  rgba: Uint8ClampedArray,
  assessment: CropQualityAssessment,
  size = EMOTION_INPUT_SIZE,
): Float32Array {
  const pixelCount = size * size;
  const out = new Float32Array(3 * pixelCount);
  const needsContrastBoost = assessment.valid && assessment.contrastStd < 26;
  const gain = needsContrastBoost
    ? Math.min(1.65, 32 / Math.max(1, assessment.contrastStd))
    : 1;
  const targetMean = needsContrastBoost
    ? Math.min(132, Math.max(88, assessment.meanLuma))
    : assessment.meanLuma;

  for (let i = 0; i < pixelCount; i += 1) {
    const base = i * 4;
    let r = rgba[base];
    let g = rgba[base + 1];
    let b = rgba[base + 2];

    if (needsContrastBoost) {
      r = Math.max(0, Math.min(255, (r - assessment.meanLuma) * gain + targetMean));
      g = Math.max(0, Math.min(255, (g - assessment.meanLuma) * gain + targetMean));
      b = Math.max(0, Math.min(255, (b - assessment.meanLuma) * gain + targetMean));
    }

    out[i] = (r / 255 - IMAGENET_MEAN[0]) / IMAGENET_STD[0];
    out[pixelCount + i] = (g / 255 - IMAGENET_MEAN[1]) / IMAGENET_STD[1];
    out[2 * pixelCount + i] = (b / 255 - IMAGENET_MEAN[2]) / IMAGENET_STD[2];
  }
  return out;
}

export function extractEmotionInputFromVideo(
  video: HTMLVideoElement,
  landmarks: readonly NormalizedLandmark3D[],
  scratchCanvas: HTMLCanvasElement,
): {tensorData: Float32Array | null; reason: string | null} {
  const geom = computeFaceCropGeometry(
    landmarks,
    video.videoWidth,
    video.videoHeight,
  );
  if (!geom.valid) {
    return {tensorData: null, reason: geom.reason};
  }

  if (
    scratchCanvas.width !== EMOTION_INPUT_SIZE ||
    scratchCanvas.height !== EMOTION_INPUT_SIZE
  ) {
    scratchCanvas.width = EMOTION_INPUT_SIZE;
    scratchCanvas.height = EMOTION_INPUT_SIZE;
  }

  const ctx = scratchCanvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) {
    return {
      tensorData: null,
      reason: '2D canvas context unavailable for preprocessing.',
    };
  }

  // Align upright square face crop onto 224x224 buffer without aspect distortion
  const scale = EMOTION_INPUT_SIZE / geom.cropSizePx;
  ctx.save();
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, EMOTION_INPUT_SIZE, EMOTION_INPUT_SIZE);
  ctx.translate(EMOTION_INPUT_SIZE * 0.5, EMOTION_INPUT_SIZE * 0.5);
  ctx.rotate(-geom.rollRad);
  ctx.scale(scale, scale);
  ctx.drawImage(video, -geom.centerX, -geom.centerY);
  ctx.restore();

  const imgData = ctx.getImageData(0, 0, EMOTION_INPUT_SIZE, EMOTION_INPUT_SIZE);
  const quality = assessRgbCropQuality(imgData.data);
  if (!quality.valid) {
    return {tensorData: null, reason: quality.reason};
  }

  return {
    tensorData: rgbaToEmotiEffTensor(imgData.data, quality, EMOTION_INPUT_SIZE),
    reason: null,
  };
}

/**
 * Maps raw enet_b0_8_va_mtl outputs (length >= 8, where channel 1 & 8..9 are excluded)
 * into canonical 7-class logit vector aligned to EMOTION_CLASSES.
 */
export function extractModel7ClassLogits(
  rawOutputs: ArrayLike<number>,
): number[] | null {
  if (!rawOutputs || rawOutputs.length < 8) {
    return null;
  }
  const out: number[] = [];
  for (const meta of EMOTION_CLASSES) {
    const v = rawOutputs[meta.rawChannel];
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      return null;
    }
    out.push(v);
  }
  return out;
}

/**
 * Stable 7-class softmax over canonical EMOTION_CLASSES:
 * [Neutral, Happy, Shock / Surprise, Sad, Angry, Disgust, Fear].
 */
export function softmax(logits: ArrayLike<number>): number[] | null {
  if (!logits || logits.length < EMOTION_CLASSES.length) {
    return null;
  }
  let maxVal = -Infinity;
  for (let i = 0; i < EMOTION_CLASSES.length; i += 1) {
    const v = logits[i];
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      return null;
    }
    if (v > maxVal) maxVal = v;
  }

  const exps: number[] = [];
  let sum = 0;
  for (let i = 0; i < EMOTION_CLASSES.length; i += 1) {
    const e = Math.exp(logits[i] - maxVal);
    exps.push(e);
    sum += e;
  }

  if (!Number.isFinite(sum) || sum <= 0) {
    return null;
  }
  return exps.map((e) => e / sum);
}

export function buildEmptyExpressionScores(): EmotionScoreItem[] {
  return EMOTION_CLASSES.map((c) => ({
    id: c.id,
    label: c.label,
    emoji: c.emoji,
    score: 0,
  }));
}

export function interpretEmotionProbabilities(
  probs: readonly number[],
  timestampMs: number,
  inferenceTimeMs: number | null,
): FacialExpressionResult {
  if (
    probs.length < EMOTION_CLASSES.length ||
    probs.some((p) => !Number.isFinite(p))
  ) {
    return {
      status: 'unavailable',
      primaryEmotion: 'uncertain',
      primaryLabel: 'Model output invalid',
      primaryEmoji: '',
      topScore: 0,
      margin: 0,
      scores: buildEmptyExpressionScores(),
      secondaryEmotions: [],
      uncertaintyReason: 'Model produced non-finite or malformed output tensor.',
      inferenceTimeMs,
      timestampMs,
      modelName: EMOTION_MODEL_CARD.name,
    };
  }

  const scores: EmotionScoreItem[] = EMOTION_CLASSES.map((meta) => ({
    id: meta.id,
    label: meta.label,
    emoji: meta.emoji,
    score: Math.round(probs[meta.index] * 1000) / 1000,
  }));

  const sorted = [...scores].sort((a, b) => b.score - a.score);
  const top = sorted[0];
  const runnerUp = sorted[1];
  const margin = Math.round((top.score - runnerUp.score) * 1000) / 1000;

  const isUncertain =
    top.score < UNCERTAIN_TOP_SCORE_MIN ||
    (margin < UNCERTAIN_MARGIN_MIN && top.score < 0.52);

  const secondaryEmotions = sorted
    .slice(1)
    .filter((item) => item.score >= 0.14)
    .map((item) => item.id);

  if (isUncertain) {
    return {
      status: 'uncertain',
      primaryEmotion: 'uncertain',
      primaryLabel: 'Expression uncertain',
      primaryEmoji: '',
      topScore: top.score,
      margin,
      scores,
      secondaryEmotions,
      uncertaintyReason:
        top.score < UNCERTAIN_TOP_SCORE_MIN
          ? `Top class score (${Math.round(top.score * 100)}%) is below confidence threshold.`
          : `Top classes (${top.label} vs ${runnerUp.label}) are too close (${Math.round(margin * 100)}% margin).`,
      inferenceTimeMs,
      timestampMs,
      modelName: EMOTION_MODEL_CARD.name,
    };
  }

  return {
    status: 'available',
    primaryEmotion: top.id,
    primaryLabel: top.label,
    primaryEmoji: top.emoji,
    topScore: top.score,
    margin,
    scores,
    secondaryEmotions,
    uncertaintyReason: null,
    inferenceTimeMs,
    timestampMs,
    modelName: EMOTION_MODEL_CARD.name,
  };
}

export function parseEmotionLogits(
  logits7: ArrayLike<number>,
  timestampMs: number,
  inferenceTimeMs: number | null,
): FacialExpressionResult {
  const probs = softmax(logits7);
  if (!probs) {
    return interpretEmotionProbabilities([], timestampMs, inferenceTimeMs);
  }
  return interpretEmotionProbabilities(probs, timestampMs, inferenceTimeMs);
}

/**
 * Temporal probability smoother + hysteresis for primary expression label.
 * Clears state cleanly on face loss; never falls back to Neutral on uncertainty.
 */
export class EmotionStabilizer {
  private smoothedProbs: number[] | null = null;
  private currentPrimary: EmotionClassId | 'uncertain' = 'uncertain';
  private candidatePrimary: EmotionClassId | 'uncertain' = 'uncertain';
  private candidateStreak = 0;

  update(raw: FacialExpressionResult): FacialExpressionResult {
    if (raw.status === 'unavailable' || raw.scores.length < EMOTION_CLASSES.length) {
      this.reset();
      return raw;
    }

    // If frame crop failed quality checks (too small/dark/clipped), reset streak & report reliably
    if (
      raw.status === 'uncertain' &&
      raw.topScore === 0 &&
      raw.scores.every((s) => s.score === 0)
    ) {
      this.reset();
      return raw;
    }

    const alpha = 0.5;
    const rawVec = EMOTION_CLASSES.map(
      (meta) => raw.scores.find((s) => s.id === meta.id)?.score ?? 0,
    );

    if (!this.smoothedProbs) {
      this.smoothedProbs = [...rawVec];
    } else {
      this.smoothedProbs = this.smoothedProbs.map(
        (prev, i) => alpha * rawVec[i] + (1 - alpha) * prev,
      );
    }

    const interpreted = interpretEmotionProbabilities(
      this.smoothedProbs,
      raw.timestampMs,
      raw.inferenceTimeMs,
    );

    // Hysteresis: require 2 consecutive updates to switch active primary expression
    if (interpreted.primaryEmotion === this.currentPrimary) {
      this.candidatePrimary = interpreted.primaryEmotion;
      this.candidateStreak = 0;
    } else if (interpreted.primaryEmotion === this.candidatePrimary) {
      this.candidateStreak += 1;
      if (this.candidateStreak >= 2 || this.currentPrimary === 'uncertain') {
        this.currentPrimary = interpreted.primaryEmotion;
        this.candidateStreak = 0;
      }
    } else {
      this.candidatePrimary = interpreted.primaryEmotion;
      this.candidateStreak = 1;
      if (this.currentPrimary === 'uncertain') {
        this.currentPrimary = interpreted.primaryEmotion;
        this.candidateStreak = 0;
      }
    }

    if (this.currentPrimary === 'uncertain') {
      return {
        ...interpreted,
        status: 'uncertain',
        primaryEmotion: 'uncertain',
        primaryLabel: 'Expression uncertain',
        primaryEmoji: '',
      };
    }

    const meta = EMOTION_CLASSES.find((c) => c.id === this.currentPrimary)!;
    return {
      ...interpreted,
      status: 'available',
      primaryEmotion: this.currentPrimary,
      primaryLabel: meta.label,
      primaryEmoji: meta.emoji,
      uncertaintyReason: null,
    };
  }

  reset(): void {
    this.smoothedProbs = null;
    this.currentPrimary = 'uncertain';
    this.candidatePrimary = 'uncertain';
    this.candidateStreak = 0;
  }
}

export interface TrackedFaceSnapshot {
  trackId: number;
  landmarks: NormalizedLandmark3D[];
  centroidX: number;
  centroidY: number;
  area: number;
  isPrimary: boolean;
  pose: HeadPoseEstimate;
  expression: FacialExpressionResult | null;
}

interface InternalTrackedFace {
  trackId: number;
  centroidX: number;
  centroidY: number;
  area: number;
  poseTracker: HeadPoseTracker;
  emotionStabilizer: EmotionStabilizer;
  lastPose: HeadPoseEstimate;
  lastExpression: FacialExpressionResult | null;
  lastEmotionRunAt: number;
}

const MAX_MATCH_CENTROID_DIST = 0.18;

const EMPTY_POSE_INIT: HeadPoseEstimate = {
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

function computeFaceCentroidAndArea(landmarks: readonly NormalizedLandmark3D[]): {
  cx: number;
  cy: number;
  area: number;
} {
  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;
  for (let i = 0; i < Math.min(468, landmarks.length); i += 8) {
    const lm = landmarks[i];
    if (lm.x < minX) minX = lm.x;
    if (lm.x > maxX) maxX = lm.x;
    if (lm.y < minY) minY = lm.y;
    if (lm.y > maxY) maxY = lm.y;
  }
  return {
    cx: (minX + maxX) * 0.5,
    cy: (minY + maxY) * 0.5,
    area: Math.max(0, (maxX - minX) * (maxY - minY)),
  };
}

/**
 * Multi-face tracker maintaining stable persistent IDs, independent HeadPoseTracker,
 * and independent EmotionStabilizer per face so multiple visible people never leak labels.
 */
export class MultiFaceTracker {
  private tracks = new Map<number, InternalTrackedFace>();
  private nextTrackId = 1;

  updateDetections(
    faces: NormalizedLandmark3D[][],
    matrices?: Array<MatrixLike | undefined>,
  ): TrackedFaceSnapshot[] {
    if (faces.length === 0) {
      this.reset();
      return [];
    }

    const candidates = faces.map((landmarks, index) => {
      const {cx, cy, area} = computeFaceCentroidAndArea(landmarks);
      return {
        index,
        landmarks,
        matrix: matrices?.[index],
        cx,
        cy,
        area,
      };
    });

    // Nearest-centroid bipartite matching preserving existing face track IDs
    const assignedTrackIds = new Array<number | null>(candidates.length).fill(null);
    const usedTracks = new Set<number>();

    const pairs: Array<{candIdx: number; trackId: number; dist: number}> = [];
    for (let i = 0; i < candidates.length; i += 1) {
      for (const [trackId, track] of this.tracks.entries()) {
        const dist = Math.hypot(
          candidates[i].cx - track.centroidX,
          candidates[i].cy - track.centroidY,
        );
        if (dist <= MAX_MATCH_CENTROID_DIST) {
          pairs.push({candIdx: i, trackId, dist});
        }
      }
    }
    pairs.sort((a, b) => a.dist - b.dist);

    for (const pair of pairs) {
      if (assignedTrackIds[pair.candIdx] !== null || usedTracks.has(pair.trackId)) {
        continue;
      }
      assignedTrackIds[pair.candIdx] = pair.trackId;
      usedTracks.add(pair.trackId);
    }

    // Prune tracks for faces that left the camera view so stale data disappears cleanly
    for (const trackId of [...this.tracks.keys()]) {
      if (!usedTracks.has(trackId)) {
        const stale = this.tracks.get(trackId)!;
        stale.poseTracker.resetTrackingOnly();
        stale.emotionStabilizer.reset();
        this.tracks.delete(trackId);
      }
    }

    // Create tracks for newly entered faces
    for (let i = 0; i < candidates.length; i += 1) {
      if (assignedTrackIds[i] === null) {
        const id = this.nextTrackId++;
        assignedTrackIds[i] = id;
        this.tracks.set(id, {
          trackId: id,
          centroidX: candidates[i].cx,
          centroidY: candidates[i].cy,
          area: candidates[i].area,
          poseTracker: new HeadPoseTracker(),
          emotionStabilizer: new EmotionStabilizer(),
          lastPose: EMPTY_POSE_INIT,
          lastExpression: null,
          lastEmotionRunAt: 0,
        });
      }
    }

    // Determine largest area face as primary
    let bestArea = -1;
    let primaryTrackId = assignedTrackIds[0]!;
    for (let i = 0; i < candidates.length; i += 1) {
      if (candidates[i].area > bestArea) {
        bestArea = candidates[i].area;
        primaryTrackId = assignedTrackIds[i]!;
      }
    }

    const snapshots: TrackedFaceSnapshot[] = [];
    for (let i = 0; i < candidates.length; i += 1) {
      const trackId = assignedTrackIds[i]!;
      const track = this.tracks.get(trackId)!;
      track.centroidX = candidates[i].cx;
      track.centroidY = candidates[i].cy;
      track.area = candidates[i].area;
      track.lastPose = track.poseTracker.update(
        candidates[i].landmarks,
        candidates[i].matrix,
      );

      snapshots.push({
        trackId,
        landmarks: candidates[i].landmarks,
        centroidX: track.centroidX,
        centroidY: track.centroidY,
        area: track.area,
        isPrimary: trackId === primaryTrackId,
        pose: track.lastPose,
        expression: track.lastExpression,
      });
    }

    snapshots.sort((a, b) =>
      a.isPrimary === b.isPrimary ? a.trackId - b.trackId : a.isPrimary ? -1 : 1,
    );
    return snapshots;
  }

  recordExpression(
    trackId: number,
    raw: FacialExpressionResult,
  ): FacialExpressionResult | null {
    const track = this.tracks.get(trackId);
    if (!track) return null;
    const stabilized = track.emotionStabilizer.update(raw);
    track.lastExpression = stabilized;
    return stabilized;
  }

  getSnapshotList(faces: NormalizedLandmark3D[][]): TrackedFaceSnapshot[] {
    return faces.map((_, idx) => {
      const entries = [...this.tracks.values()];
      const track = entries[idx];
      return {
        trackId: track?.trackId ?? idx + 1,
        landmarks: faces[idx],
        centroidX: track?.centroidX ?? 0.5,
        centroidY: track?.centroidY ?? 0.5,
        area: track?.area ?? 0,
        isPrimary: idx === 0,
        pose: track?.lastPose ?? EMPTY_POSE_INIT,
        expression: track?.lastExpression ?? null,
      };
    });
  }

  startCalibrationForTrack(trackId: number): void {
    this.tracks.get(trackId)?.poseTracker.startNeutralCalibration();
  }

  resetCalibrationForTrack(trackId: number): void {
    this.tracks.get(trackId)?.poseTracker.resetCalibration();
  }

  getCalibrationStatus(trackId: number) {
    return (
      this.tracks.get(trackId)?.poseTracker.getCalibrationStatus() ?? {
        inProgress: false,
        progress: 0,
        offset: {yawDeg: 0, pitchDeg: 0, calibrated: false, sampleCount: 0},
      }
    );
  }

  reset(): void {
    for (const track of this.tracks.values()) {
      track.poseTracker.resetTrackingOnly();
      track.emotionStabilizer.reset();
    }
    this.tracks.clear();
  }
}

export interface OnnxSessionLike {
  inputNames: readonly string[];
  outputNames: readonly string[];
  run(feeds: Record<string, ort.Tensor>): Promise<Record<string, ort.Tensor>>;
  release(): Promise<void>;
}

let cachedOrtWasmBinary: ArrayBuffer | null = null;
let cachedModelBytes: Uint8Array | null = null;

function looksLikeHtml(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 6) return false;
  let idx = 0;
  while (idx < Math.min(32, bytes.byteLength) && bytes[idx] <= 32) {
    idx += 1;
  }
  return bytes[idx] === 0x3c;
}

async function ensureOnnxWasmReady(): Promise<void> {
  ort.env.wasm.wasmPaths = {
    wasm: EMOTION_ORT_WASM_URL,
  };
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;

  if (!cachedOrtWasmBinary) {
    const res = await fetch(EMOTION_ORT_WASM_URL, {credentials: 'same-origin'});
    if (!res.ok) {
      throw new Error(
        `Failed to fetch ONNX WASM runtime (${res.status} ${res.statusText}).`,
      );
    }
    const buf = await res.arrayBuffer();
    const head = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
    const isWasmMagic =
      head.length === 4 &&
      head[0] === 0x00 &&
      head[1] === 0x61 &&
      head[2] === 0x73 &&
      head[3] === 0x6d;
    if (!isWasmMagic) {
      throw new Error(
        `Invalid ONNX WASM binary served from ${EMOTION_ORT_WASM_URL}.`,
      );
    }
    cachedOrtWasmBinary = buf;
  }

  ort.env.wasm.wasmBinary = cachedOrtWasmBinary;
}

async function fetchLocalEmotionBytes(): Promise<Uint8Array> {
  if (cachedModelBytes) {
    return cachedModelBytes;
  }

  const res = await fetch(EMOTION_LOCAL_MODEL_URL, {credentials: 'same-origin'});
  if (!res.ok) {
    throw new Error(
      `Failed to fetch local expression model ${EMOTION_LOCAL_MODEL_URL} (${res.status}).`,
    );
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength < 1024 * 1024 || looksLikeHtml(bytes)) {
    throw new Error(
      `Invalid expression model payload served from ${EMOTION_LOCAL_MODEL_URL}.`,
    );
  }

  cachedModelBytes = bytes;
  return bytes;
}

export class EmotionModelService {
  private session: OnnxSessionLike | null = null;
  private pendingLoad: Promise<OnnxSessionLike> | null = null;
  private scratchCanvas: HTMLCanvasElement | null = null;
  private epoch = 0;

  constructor(
    private readonly createSessionFn?: (
      url: string,
    ) => Promise<OnnxSessionLike>,
  ) {}

  async acquireModel(
    onStatus?: (state: ModelLoadState) => void,
  ): Promise<OnnxSessionLike> {
    if (this.session) {
      onStatus?.({
        status: 'ready',
        source: 'local',
        error: null,
        loadDurationMs: null,
      });
      return this.session;
    }

    if (this.pendingLoad) {
      return this.pendingLoad;
    }

    onStatus?.({status: 'loading', source: null, error: null, loadDurationMs: null});
    const startedAt = performance.now();
    const loadEpoch = this.epoch;

    const loadPromise = (async () => {
      try {
        let source: 'local' | 'cdn' = 'local';
        let session: OnnxSessionLike;

        if (this.createSessionFn) {
          try {
            session = await this.createSessionFn(EMOTION_LOCAL_MODEL_URL);
          } catch {
            source = 'cdn';
            session = await this.createSessionFn(EMOTION_CDN_MODEL_URL);
          }
        } else {
          await ensureOnnxWasmReady();
          const sessionOptions: ort.InferenceSession.SessionOptions = {
            executionProviders: ['wasm'],
            graphOptimizationLevel: 'all',
          };

          let localError: unknown = null;
          try {
            const bytes = await fetchLocalEmotionBytes();
            session = (await ort.InferenceSession.create(
              bytes,
              sessionOptions,
            )) as OnnxSessionLike;
          } catch (err) {
            localError = err;
            try {
              source = 'cdn';
              session = (await ort.InferenceSession.create(
                EMOTION_CDN_MODEL_URL,
                sessionOptions,
              )) as OnnxSessionLike;
            } catch (cdnErr) {
              const localMsg =
                localError instanceof Error ? localError.message : String(localError);
              const cdnMsg =
                cdnErr instanceof Error ? cdnErr.message : String(cdnErr);
              throw new Error(
                `Local expression ONNX failed (${localMsg}); CDN fallback failed (${cdnMsg}).`,
              );
            }
          }
        }

        if (this.epoch !== loadEpoch) {
          void session.release().catch(() => undefined);
          throw new Error('Model initialization cancelled before completion.');
        }

        this.session = session;
        const durationMs = Math.round(performance.now() - startedAt);
        onStatus?.({
          status: 'ready',
          source,
          error: null,
          loadDurationMs: durationMs,
        });
        return session;
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Failed to load ONNX facial-expression model.';
        onStatus?.({
          status: 'error',
          source: null,
          error: message,
          loadDurationMs: null,
        });
        throw err;
      } finally {
        this.pendingLoad = null;
      }
    })();

    this.pendingLoad = loadPromise;
    return loadPromise;
  }

  isReady(): boolean {
    return this.session !== null;
  }

  async classifyVideoFace(
    video: HTMLVideoElement,
    landmarks: readonly NormalizedLandmark3D[],
    timestampMs: number,
  ): Promise<FacialExpressionResult> {
    if (!this.session) {
      return {
        status: 'unavailable',
        primaryEmotion: 'uncertain',
        primaryLabel: 'Expression model not loaded',
        primaryEmoji: '',
        topScore: 0,
        margin: 0,
        scores: buildEmptyExpressionScores(),
        secondaryEmotions: [],
        uncertaintyReason: 'ONNX facial-expression model is not initialized.',
        inferenceTimeMs: null,
        timestampMs,
        modelName: EMOTION_MODEL_CARD.name,
      };
    }

    if (!this.scratchCanvas && typeof document !== 'undefined') {
      this.scratchCanvas = document.createElement('canvas');
      this.scratchCanvas.width = EMOTION_INPUT_SIZE;
      this.scratchCanvas.height = EMOTION_INPUT_SIZE;
    }
    if (!this.scratchCanvas) {
      return {
        status: 'unavailable',
        primaryEmotion: 'uncertain',
        primaryLabel: 'Preprocessing unavailable',
        primaryEmoji: '',
        topScore: 0,
        margin: 0,
        scores: buildEmptyExpressionScores(),
        secondaryEmotions: [],
        uncertaintyReason: 'Canvas environment unavailable.',
        inferenceTimeMs: null,
        timestampMs,
        modelName: EMOTION_MODEL_CARD.name,
      };
    }

    const prep = extractEmotionInputFromVideo(
      video,
      landmarks,
      this.scratchCanvas,
    );
    if (!prep.tensorData) {
      return {
        status: 'uncertain',
        primaryEmotion: 'uncertain',
        primaryLabel: 'Expression uncertain',
        primaryEmoji: '',
        topScore: 0,
        margin: 0,
        scores: buildEmptyExpressionScores(),
        secondaryEmotions: [],
        uncertaintyReason: prep.reason ?? 'Face crop invalid for classification.',
        inferenceTimeMs: null,
        timestampMs,
        modelName: EMOTION_MODEL_CARD.name,
      };
    }

    const t0 = performance.now();
    const inputName = this.session.inputNames[0] ?? 'input';
    const outputName = this.session.outputNames[0] ?? 'output';
    const tensor = new ort.Tensor('float32', prep.tensorData, [
      1,
      3,
      EMOTION_INPUT_SIZE,
      EMOTION_INPUT_SIZE,
    ]);
    const outputs = await this.session.run({[inputName]: tensor});
    const elapsed = Math.round((performance.now() - t0) * 10) / 10;

    const outTensor = outputs[outputName] ?? Object.values(outputs)[0];
    if (!outTensor || !outTensor.data) {
      return parseEmotionLogits([], timestampMs, elapsed);
    }

    const logits7 = extractModel7ClassLogits(outTensor.data as Float32Array);
    if (!logits7) {
      return parseEmotionLogits([], timestampMs, elapsed);
    }

    return parseEmotionLogits(logits7, timestampMs, elapsed);
  }

  dispose(): void {
    this.epoch += 1;
    if (this.session) {
      const s = this.session;
      this.session = null;
      void s.release().catch(() => undefined);
    }
    this.scratchCanvas = null;
  }
}

export const emotionModelService = new EmotionModelService();
