import type {
  FingerDetailMap,
  FingerExtensionMap,
  GestureCandidateScore,
  GestureClassification,
  GestureClassificationState,
  GestureId,
  HandSensitivity,
  HandednessLabel,
  NormalizedLandmark3D,
} from '../../types/vision';
import {isValidLandmarkSet} from '../../utils/coordinates';

export const GESTURE_LABELS: Record<GestureId, string> = {
  peace: 'Peace Sign',
  thumbs_up: 'Thumbs Up',
  thumbs_down: 'Thumbs Down',
  open_palm: 'Open Palm',
  closed_fist: 'Closed Fist',
  pointing_up: 'Pointing Up',
  pointing_down: 'Pointing Down',
  pointing_left: 'Pointing Left',
  pointing_right: 'Pointing Right',
  rock_horns: 'Rock / Horns',
  pinch: 'Pinch',
  unknown: 'Uncertain / Ambiguous',
};

export interface GestureClassifyOptions {
  handedness?: HandednessLabel;
  mirrored?: boolean;
  sensitivity?: HandSensitivity;
  enablePinch?: boolean;
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function ramp(value: number, low: number, high: number): number {
  if (high <= low) return value >= high ? 1 : 0;
  return clamp01((value - low) / (high - low));
}

function dist2D(a: NormalizedLandmark3D, b: NormalizedLandmark3D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function dist3D(a: NormalizedLandmark3D, b: NormalizedLandmark3D): number {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z - b.z) * 0.7);
}

function jointAngleDeg(
  a: NormalizedLandmark3D,
  b: NormalizedLandmark3D,
  c: NormalizedLandmark3D,
): number {
  const v1x = a.x - b.x;
  const v1y = a.y - b.y;
  const v1z = (a.z - b.z) * 0.65;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const v2z = (c.z - b.z) * 0.65;

  const mag1 = Math.hypot(v1x, v1y, v1z);
  const mag2 = Math.hypot(v2x, v2y, v2z);
  if (mag1 < 1e-6 || mag2 < 1e-6) return 0;

  const dot = (v1x * v2x + v1y * v2y + v1z * v2z) / (mag1 * mag2);
  return (Math.acos(Math.min(1, Math.max(-1, dot))) * 180) / Math.PI;
}

function sensitivityConfig(sensitivity: HandSensitivity): {
  minMatchScore: number;
  minMargin: number;
  extThreshold: number;
  curlThreshold: number;
  pinchThreshold: number;
  axisRatioMin: number;
} {
  if (sensitivity === 'high') {
    return {
      minMatchScore: 0.54,
      minMargin: 0.055,
      extThreshold: 0.48,
      curlThreshold: 0.45,
      pinchThreshold: 0.48,
      axisRatioMin: 1.12,
    };
  }
  if (sensitivity === 'low') {
    return {
      minMatchScore: 0.68,
      minMargin: 0.11,
      extThreshold: 0.62,
      curlThreshold: 0.58,
      pinchThreshold: 0.35,
      axisRatioMin: 1.42,
    };
  }
  return {
    minMatchScore: 0.6,
    minMargin: 0.075,
    extThreshold: 0.54,
    curlThreshold: 0.5,
    pinchThreshold: 0.42,
    axisRatioMin: 1.2,
  };
}

function scoreFinger(
  lm: NormalizedLandmark3D[],
  mcpIdx: number,
  pipIdx: number,
  dipIdx: number,
  tipIdx: number,
  palmScale: number,
  palmCenter: NormalizedLandmark3D,
  cfg: ReturnType<typeof sensitivityConfig>,
) {
  const mcp = lm[mcpIdx];
  const pip = lm[pipIdx];
  const dip = lm[dipIdx];
  const tip = lm[tipIdx];

  const pipAngle = jointAngleDeg(mcp, pip, dip);
  const dipAngle = jointAngleDeg(pip, dip, tip);
  const avgAngle = pipAngle * 0.6 + dipAngle * 0.4;

  const tipToMcp = dist3D(tip, mcp) / palmScale;
  const pipToMcp = dist3D(pip, mcp) / palmScale;
  const tipToPalm = dist3D(tip, palmCenter) / palmScale;
  const pipToPalm = dist3D(pip, palmCenter) / palmScale;

  // Continuous extension score (handles slight rotation, depth foreshortening, back-of-hand)
  const angleExt = ramp(avgAngle, 108, 166);
  const reachExt = ramp(tipToMcp, 0.38, 0.88);
  const ratioExt = ramp(tipToMcp / Math.max(0.08, pipToMcp), 1.18, 1.85);
  const palmExt = ramp(tipToPalm - pipToPalm, -0.02, 0.32);

  const extensionScore = clamp01(
    angleExt * 0.42 + reachExt * 0.28 + ratioExt * 0.18 + palmExt * 0.12,
  );
  const curlScore = clamp01(1 - extensionScore);

  return {
    extended: extensionScore >= cfg.extThreshold,
    curled: curlScore >= cfg.curlThreshold,
    extensionScore: Math.round(extensionScore * 100) / 100,
    curlScore: Math.round(curlScore * 100) / 100,
  };
}

function scoreThumb(
  lm: NormalizedLandmark3D[],
  palmScale: number,
  cfg: ReturnType<typeof sensitivityConfig>,
) {
  const cmc = lm[1];
  const mcp = lm[2];
  const ip = lm[3];
  const tip = lm[4];
  const indexMcp = lm[5];
  const pinkyMcp = lm[17];

  const mcpAngle = jointAngleDeg(cmc, mcp, ip);
  const ipAngle = jointAngleDeg(mcp, ip, tip);
  const avgAngle = (mcpAngle + ipAngle) * 0.5;

  const tipToMcp = dist3D(tip, mcp) / palmScale;
  const tipToIndexMcp = dist3D(tip, indexMcp) / palmScale;
  const tipToPinkyMcp = dist3D(tip, pinkyMcp) / palmScale;

  const angleExt = ramp(avgAngle, 114, 165);
  const reachExt = ramp(tipToMcp, 0.36, 0.72);
  const spreadExt = Math.max(
    ramp(tipToIndexMcp, 0.34, 0.78),
    ramp(tipToPinkyMcp, 0.74, 1.25),
  );

  const extensionScore = clamp01(angleExt * 0.42 + reachExt * 0.28 + spreadExt * 0.3);
  const curlScore = clamp01(1 - extensionScore);

  return {
    extended: extensionScore >= cfg.extThreshold,
    curled: curlScore >= cfg.curlThreshold,
    extensionScore: Math.round(extensionScore * 100) / 100,
    curlScore: Math.round(curlScore * 100) / 100,
  };
}

function estimatePalmFacing(
  lm: NormalizedLandmark3D[],
  handedness: HandednessLabel,
  mirrored: boolean,
): 'camera' | 'away' | 'side' | 'unknown' {
  const wrist = lm[0];
  const indexMcp = lm[5];
  const pinkyMcp = lm[17];

  const v1x = indexMcp.x - wrist.x;
  const v1y = indexMcp.y - wrist.y;
  const v2x = pinkyMcp.x - wrist.x;
  const v2y = pinkyMcp.y - wrist.y;

  const crossZ = v1x * v2y - v1y * v2x;
  const palmWidth = dist2D(indexMcp, pinkyMcp);
  const palmLength = Math.max(1e-4, dist2D(wrist, lm[9]));

  if (palmWidth / palmLength < 0.26) return 'side';
  if (handedness === 'Unknown') {
    return Math.abs(crossZ) > 0.002 ? 'camera' : 'side';
  }
  const mirrorSign = mirrored ? -1 : 1;
  const handSign = handedness === 'Right' ? 1 : -1;
  const metric = crossZ * handSign * mirrorSign;
  if (metric > 0.0008) return 'camera';
  if (metric < -0.0008) return 'away';
  return 'side';
}

function buildHintForAmbiguity(
  top: GestureCandidateScore | undefined,
  runnerUp: GestureCandidateScore | undefined,
  details: FingerDetailMap,
): string {
  if (!top || top.score < 0.44) {
    return 'Unsupported or transitional pose — try Open Palm, Fist, Peace, Pointing, or Thumbs Up/Down.';
  }
  if (runnerUp && top.score - runnerUp.score < 0.08 && runnerUp.score >= 0.48) {
    if (
      (top.gesture === 'peace' && runnerUp.gesture === 'open_palm') ||
      (top.gesture === 'open_palm' && runnerUp.gesture === 'peace')
    ) {
      return 'Separate Peace vs Open Palm by curling your ring and pinky fingers clearly.';
    }
    if (top.gesture.startsWith('pointing_') && runnerUp.gesture.startsWith('pointing_')) {
      return 'Point more clearly along Up, Down, Left, or Right rather than diagonally.';
    }
    return `Pose is between ${top.label} and ${runnerUp.label} — exaggerate finger separation.`;
  }
  if (details.index.extensionScore > 0.4 && details.index.extensionScore < 0.62) {
    return 'Extend your index finger straighter toward your target pose.';
  }
  return `Hold ${top.label} slightly clearer so all joints separate cleanly.`;
}

function emptyDetails(): FingerDetailMap {
  const zero = {extended: false, curled: false, extensionScore: 0, curlScore: 0};
  return {
    thumb: {...zero},
    index: {...zero},
    middle: {...zero},
    ring: {...zero},
    pinky: {...zero},
  };
}

export function classifyHandPose(
  landmarks: readonly NormalizedLandmark3D[],
  options: GestureClassifyOptions = {},
): GestureClassification {
  const handedness = options.handedness ?? 'Unknown';
  const mirrored = options.mirrored ?? true;
  const sensitivity = options.sensitivity ?? 'standard';
  const enablePinch = options.enablePinch ?? false;

  const emptyFingers: FingerExtensionMap = {
    thumb: false,
    index: false,
    middle: false,
    ring: false,
    pinky: false,
  };

  if (!isValidLandmarkSet(landmarks, 21)) {
    return {
      gesture: 'unknown',
      rawGesture: 'unknown',
      label: GESTURE_LABELS.unknown,
      state: 'no_hand',
      hint: null,
      stability: 0,
      geometricConfidence: 0,
      handedness,
      palmFacing: 'unknown',
      fingers: emptyFingers,
      fingerDetails: emptyDetails(),
      candidateScores: [],
      pinchDistanceNorm: 1,
      indexPointingConfidence: 0,
      twoFingerConfidence: 0,
      isAmbiguous: true,
    };
  }

  const lm = landmarks as NormalizedLandmark3D[];
  const palmScale = Math.max(dist3D(lm[0], lm[9]), dist3D(lm[5], lm[17]), 1e-4);
  const palmCenter: NormalizedLandmark3D = {
    x: (lm[0].x + lm[5].x + lm[9].x + lm[13].x + lm[17].x) / 5,
    y: (lm[0].y + lm[5].y + lm[9].y + lm[13].y + lm[17].y) / 5,
    z: (lm[0].z + lm[5].z + lm[9].z + lm[13].z + lm[17].z) / 5,
  };

  const cfg = sensitivityConfig(sensitivity);
  const thumb = scoreThumb(lm, palmScale, cfg);
  const index = scoreFinger(lm, 5, 6, 7, 8, palmScale, palmCenter, cfg);
  const middle = scoreFinger(lm, 9, 10, 11, 12, palmScale, palmCenter, cfg);
  const ring = scoreFinger(lm, 13, 14, 15, 16, palmScale, palmCenter, cfg);
  const pinky = scoreFinger(lm, 17, 18, 19, 20, palmScale, palmCenter, cfg);

  const fingerDetails: FingerDetailMap = {thumb, index, middle, ring, pinky};
  const fingers: FingerExtensionMap = {
    thumb: thumb.extended,
    index: index.extended,
    middle: middle.extended,
    ring: ring.extended,
    pinky: pinky.extended,
  };

  const pinchDistNorm = dist3D(lm[4], lm[8]) / palmScale;
  const palmFacing = estimatePalmFacing(lm, handedness, mirrored);

  const candidates: GestureCandidateScore[] = [];

  // 1. Pinch (when enabled for Air Canvas)
  // Reliable regardless of whether middle/ring/pinky are curled or extended ("OK" pinch)
  let pinchBoostSuppress = 0;
  if (enablePinch) {
    const pinchClose = ramp(cfg.pinchThreshold - pinchDistNorm, -0.02, 0.2);
    // Distinguish active thumb+index pinch from a tight closed fist:
    // either the index forms an open arch or middle/ring are extended (OK-pinch).
    const thumbLoopReach = dist3D(lm[4], lm[2]) / palmScale;
    const indexArch = ramp(index.extensionScore, 0.18, 0.46);
    const otherExtended = Math.max(middle.extensionScore, ring.extensionScore);
    const tightContact = ramp(0.18 - pinchDistNorm, 0, 0.12);
    const tipAwayFromWrist = ramp(dist3D(lm[8], lm[0]) / palmScale, 0.78, 1.02);
    const palmNotFistFactor = clamp01(
      Math.max(indexArch, ramp(otherExtended, 0.35, 0.75), tightContact * tipAwayFromWrist),
    );
    const loopOpenFactor = clamp01(
      0.34 + 0.54 * palmNotFistFactor + 0.12 * ramp(thumbLoopReach, 0.3, 0.6),
    );
    // Avoid false pinch when index is fully extended straight away from thumb
    const notFullPoint = 1 - ramp(pinchDistNorm, cfg.pinchThreshold * 0.85, cfg.pinchThreshold * 1.45);
    const pinchScore = clamp01(pinchClose * loopOpenFactor * (0.7 + 0.3 * notFullPoint));
    if (pinchScore >= 0.65) {
      pinchBoostSuppress = 0.28 * pinchScore;
    }
    candidates.push({
      gesture: 'pinch',
      label: GESTURE_LABELS.pinch,
      score: pinchScore,
    });
  }

  // 2. Open Palm
  const fourExt =
    (index.extensionScore +
      middle.extensionScore +
      ring.extensionScore +
      pinky.extensionScore) *
    0.25;
  const spreadScore = ramp(dist3D(lm[8], lm[20]) / palmScale, 0.32, 0.85);
  const openPalmScore = clamp01(
    fourExt * 0.7 + thumb.extensionScore * 0.18 + spreadScore * 0.12 - pinchBoostSuppress,
  );
  candidates.push({
    gesture: 'open_palm',
    label: GESTURE_LABELS.open_palm,
    score: openPalmScore,
  });

  // 3. Peace Sign (index + middle extended, ring + pinky curled, V separation)
  const vGap = ramp(dist3D(lm[8], lm[12]) / palmScale, 0.14, 0.42);
  const peaceScore = clamp01(
    index.extensionScore * 0.3 +
      middle.extensionScore * 0.3 +
      ring.curlScore * 0.17 +
      pinky.curlScore * 0.15 +
      vGap * 0.08 -
      (ring.extensionScore > 0.7 ? 0.2 : 0) -
      pinchBoostSuppress,
  );
  candidates.push({
    gesture: 'peace',
    label: GESTURE_LABELS.peace,
    score: peaceScore,
  });

  // 4. Rock / Horns (index + pinky extended, middle + ring curled)
  const rockScore = clamp01(
    index.extensionScore * 0.31 +
      pinky.extensionScore * 0.31 +
      middle.curlScore * 0.19 +
      ring.curlScore * 0.19 -
      (middle.extensionScore > 0.7 ? 0.2 : 0) -
      pinchBoostSuppress,
  );
  candidates.push({
    gesture: 'rock_horns',
    label: GESTURE_LABELS.rock_horns,
    score: rockScore,
  });

  // 5. Pointing (index extended, middle + ring + pinky curled, directional axis)
  const otherThreeCurl =
    (middle.curlScore + ring.curlScore + pinky.curlScore) / 3;
  const pointerBaseScore = clamp01(
    index.extensionScore * 0.52 +
      otherThreeCurl * 0.48 -
      (middle.extensionScore > 0.68 ? 0.25 : 0) -
      pinchBoostSuppress,
  );

  const rawDx = lm[8].x - lm[5].x;
  const dx = mirrored ? -rawDx : rawDx;
  const dy = lm[8].y - lm[5].y;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  const pLen = Math.hypot(dx, dy);

  let upScore = 0;
  let downScore = 0;
  let leftScore = 0;
  let rightScore = 0;
  if (pLen > 0.18 * palmScale) {
    const ratioY = absY / Math.max(1e-4, absX);
    const ratioX = absX / Math.max(1e-4, absY);
    const vertFactor = ramp(ratioY, 0.95, cfg.axisRatioMin + 0.45);
    const horizFactor = ramp(ratioX, 0.95, cfg.axisRatioMin + 0.45);

    if (dy < 0) upScore = clamp01(pointerBaseScore * (0.55 + 0.45 * vertFactor));
    if (dy > 0) downScore = clamp01(pointerBaseScore * (0.55 + 0.45 * vertFactor));
    if (dx < 0) leftScore = clamp01(pointerBaseScore * (0.55 + 0.45 * horizFactor));
    if (dx > 0) rightScore = clamp01(pointerBaseScore * (0.55 + 0.45 * horizFactor));
  }
  candidates.push(
    {gesture: 'pointing_up', label: GESTURE_LABELS.pointing_up, score: upScore},
    {gesture: 'pointing_down', label: GESTURE_LABELS.pointing_down, score: downScore},
    {gesture: 'pointing_left', label: GESTURE_LABELS.pointing_left, score: leftScore},
    {gesture: 'pointing_right', label: GESTURE_LABELS.pointing_right, score: rightScore},
  );

  // 6. Thumbs Up / Thumbs Down
  const fourCurl =
    (index.curlScore + middle.curlScore + ring.curlScore + pinky.curlScore) * 0.25;
  const thumbDx = lm[4].x - lm[2].x;
  const thumbDy = lm[4].y - lm[2].y;
  const thumbLen = Math.hypot(thumbDx, thumbDy);
  const thumbVertRatio = Math.abs(thumbDy) / Math.max(1e-4, Math.abs(thumbDx));
  const thumbVertFactor = ramp(thumbVertRatio, 0.85, 1.5);
  const thumbPoseBase = clamp01(
    thumb.extensionScore * 0.48 +
      fourCurl * 0.42 +
      thumbVertFactor * 0.1 -
      (index.extensionScore > 0.65 ? 0.25 : 0),
  );
  const thumbUpScore =
    thumbLen > 0.18 * palmScale && thumbDy < 0 ? thumbPoseBase : 0;
  const thumbDownScore =
    thumbLen > 0.18 * palmScale && thumbDy > 0 ? thumbPoseBase : 0;
  candidates.push(
    {gesture: 'thumbs_up', label: GESTURE_LABELS.thumbs_up, score: thumbUpScore},
    {gesture: 'thumbs_down', label: GESTURE_LABELS.thumbs_down, score: thumbDownScore},
  );

  // 7. Closed Fist (4 fingers curled + thumb not strongly pointing vertically)
  const thumbVerticalStickout = Math.max(thumbUpScore, thumbDownScore);
  const fistScore = clamp01(
    fourCurl * 0.78 +
      thumb.curlScore * 0.22 -
      (thumbVerticalStickout > 0.64 ? 0.25 : 0) -
      pinchBoostSuppress,
  );
  candidates.push({
    gesture: 'closed_fist',
    label: GESTURE_LABELS.closed_fist,
    score: fistScore,
  });

  const sorted = [...candidates]
    .map((c) => ({...c, score: Math.round(c.score * 100) / 100}))
    .sort((a, b) => b.score - a.score);

  const top = sorted[0];
  const runnerUp = sorted[1];
  const margin = top && runnerUp ? top.score - runnerUp.score : top ? top.score : 0;

  const isSupported =
    top &&
    top.score >= cfg.minMatchScore &&
    (margin >= cfg.minMargin || top.score >= 0.82);

  const indexPointingConfidence = Math.round(pointerBaseScore * 100) / 100;
  const minTwoExt = Math.min(index.extensionScore, middle.extensionScore);
  const twoFingerRaw = clamp01(
    minTwoExt * 0.68 +
      ((ring.curlScore + pinky.curlScore) * 0.5) * 0.32 -
      (minTwoExt < 0.3 ? 0.25 : 0) -
      (ring.extensionScore > 0.65 ? 0.25 : 0) -
      (pinky.extensionScore > 0.65 ? 0.25 : 0),
  );
  const twoFingerConfidence = Math.round(twoFingerRaw * 100) / 100;

  if (!isSupported) {
    const state: GestureClassificationState =
      top && top.score >= 0.44 ? 'ambiguous' : 'unsupported';
    return {
      gesture: 'unknown',
      rawGesture: 'unknown',
      label: GESTURE_LABELS.unknown,
      state,
      hint: buildHintForAmbiguity(top, runnerUp, fingerDetails),
      stability: 0,
      geometricConfidence: top ? top.score : 0,
      handedness,
      palmFacing,
      fingers,
      fingerDetails,
      candidateScores: sorted.slice(0, 4),
      pinchDistanceNorm: pinchDistNorm,
      indexPointingConfidence,
      twoFingerConfidence,
      isAmbiguous: true,
    };
  }

  return {
    gesture: top.gesture,
    rawGesture: top.gesture,
    label: top.label,
    state: 'recognized',
    hint: null,
    stability: 1,
    geometricConfidence: top.score,
    handedness,
    palmFacing,
    fingers,
    fingerDetails,
    candidateScores: sorted.slice(0, 4),
    pinchDistanceNorm: pinchDistNorm,
    indexPointingConfidence,
    twoFingerConfidence,
    isAmbiguous: false,
  };
}

/**
 * Temporal rolling-vote filter with fast recognition lock and immediate hand-loss reset.
 * Keeps stability separate from geometric match score.
 */
export class GestureStabilizer {
  private window: GestureId[] = [];
  private currentGesture: GestureId = 'unknown';
  private windowSize: number;

  constructor(sensitivity: HandSensitivity = 'standard') {
    this.windowSize = this.resolveWindowSize(sensitivity);
  }

  setSensitivity(sensitivity: HandSensitivity): void {
    this.windowSize = this.resolveWindowSize(sensitivity);
    if (this.window.length > this.windowSize) {
      this.window = this.window.slice(-this.windowSize);
    }
  }

  private resolveWindowSize(sensitivity: HandSensitivity): number {
    if (sensitivity === 'high') return 4;
    if (sensitivity === 'low') return 7;
    return 5;
  }

  update(classification: GestureClassification): GestureClassification {
    this.window.push(classification.rawGesture);
    if (this.window.length > this.windowSize) {
      this.window.shift();
    }

    const counts = new Map<GestureId, number>();
    for (const g of this.window) {
      counts.set(g, (counts.get(g) ?? 0) + 1);
    }

    let topGesture: GestureId = 'unknown';
    let topCount = 0;
    for (const [g, count] of counts.entries()) {
      if (count > topCount) {
        topGesture = g;
        topCount = count;
      }
    }

    const total = this.window.length;
    const topRatio = total > 0 ? topCount / total : 0;
    const currentRatio = total > 0 ? (counts.get(this.currentGesture) ?? 0) / total : 0;

    if (topGesture === this.currentGesture) {
      // maintain
    } else if (topGesture !== 'unknown' && topRatio >= 0.5 && topCount >= 2) {
      this.currentGesture = topGesture;
    } else if (topGesture === 'unknown' && topRatio >= 0.65) {
      this.currentGesture = 'unknown';
    } else if (currentRatio < 0.35) {
      this.currentGesture = 'unknown';
    }

    const activeVotes = counts.get(this.currentGesture) ?? 0;
    const stability = total > 0 ? Math.round((activeVotes / total) * 100) / 100 : 0;

    let state: GestureClassificationState = classification.state;
    if (this.currentGesture !== 'unknown') {
      state = 'recognized';
    } else if (classification.rawGesture !== 'unknown') {
      state = 'transitioning';
    }

    return {
      ...classification,
      gesture: this.currentGesture,
      label: GESTURE_LABELS[this.currentGesture],
      state,
      hint:
        this.currentGesture === 'unknown'
          ? state === 'transitioning'
            ? 'Hold pose steady for a moment to lock recognition.'
            : classification.hint
          : null,
      stability,
      isAmbiguous: this.currentGesture === 'unknown',
    };
  }

  reset(): void {
    this.window = [];
    this.currentGesture = 'unknown';
  }
}
