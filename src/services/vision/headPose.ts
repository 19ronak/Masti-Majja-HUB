import type {
  HeadCalibrationOffset,
  HeadDirection,
  HeadPoseEstimate,
  NormalizedLandmark3D,
} from '../../types/vision';
import {isValidLandmark} from '../../utils/coordinates';

export interface MatrixLike {
  rows: number;
  columns: number;
  data: ArrayLike<number>;
}

const YAW_ENTER_DEG = 11.5;
const YAW_EXIT_DEG = 8.0;
const PITCH_ENTER_DEG = 9.5;
const PITCH_EXIT_DEG = 6.5;
const CALIBRATION_SAMPLES = 10;

function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/**
 * Extracts raw anatomical yaw, pitch, and roll from MediaPipe's 4x4 facial
 * transformation matrix or 3D landmark geometry.
 *
 * Coordinate Convention (strictly anatomical, independent of preview mirroring):
 * - yawDeg < 0   => Your Left  (subject turns toward their own anatomical left)
 * - yawDeg > 0   => Your Right (subject turns toward their own anatomical right)
 * - pitchDeg < 0 => Up         (subject tilts/looks upward)
 * - pitchDeg > 0 => Down       (subject tilts/looks downward)
 *
 * In MediaPipe OpenGL camera coordinates (raw unmirrored frame):
 *   +X = image right (subject's anatomical left when facing camera)
 *   +Y = image up    (top of head)
 *   +Z = toward camera
 *
 * Note: Preview mirroring (`-scale-x-100`) only flips the displayed video and canvas;
 * it NEVER alters anatomical head direction.
 */
export function estimateRawHeadPose(
  landmarks: readonly NormalizedLandmark3D[] | undefined,
  transformationMatrix: MatrixLike | undefined,
): HeadPoseEstimate {
  if (
    transformationMatrix &&
    transformationMatrix.rows >= 3 &&
    transformationMatrix.columns >= 3 &&
    transformationMatrix.data.length >= 12
  ) {
    const m = transformationMatrix.data;
    const isFiniteMatrix =
      Number.isFinite(m[0]) &&
      Number.isFinite(m[1]) &&
      Number.isFinite(m[2]) &&
      Number.isFinite(m[4]) &&
      Number.isFinite(m[5]) &&
      Number.isFinite(m[6]) &&
      Number.isFinite(m[8]) &&
      Number.isFinite(m[9]) &&
      Number.isFinite(m[10]);

    if (isFiniteMatrix) {
      // Detect column-major (MediaPipe MatrixData default: translation in m[12..14])
      // vs row-major (translation in m[3], m[7], m[11])
      const colTransNorm =
        m.length >= 15
          ? Math.abs(m[12]) + Math.abs(m[13]) + Math.abs(m[14])
          : 0;
      const rowTransNorm = Math.abs(m[3]) + Math.abs(m[7]) + Math.abs(m[11]);
      const columnMajor = colTransNorm >= rowTransNorm;

      let rx = columnMajor ? m[0] : m[0];
      let ry = columnMajor ? m[1] : m[4];
      let fx = columnMajor ? m[8] : m[2];
      let fy = columnMajor ? m[9] : m[6];
      let fz = columnMajor ? m[10] : m[10];

      const fNorm = Math.hypot(fx, fy, fz);
      const rNorm = Math.hypot(rx, ry, columnMajor ? m[2] : m[8]);

      if (fNorm > 0.2 && fNorm < 3.0 && rNorm > 0.2 && rNorm < 3.0) {
        fx /= fNorm;
        fy /= fNorm;
        fz /= fNorm;

        // Ensure forward vector points toward camera (+Z in OpenGL face frame)
        if (fz < 0) {
          fx = -fx;
          fy = -fy;
          fz = -fz;
        }

        // Cross-check yaw polarity against 2D/3D landmarks if available:
        // In OpenGL camera frame (+X = image right = subject's anatomical left):
        // Turning Your Left makes nose forward vector point toward +X (fx > 0),
        // so yawDeg = atan2(-fx, fz) < 0 -> 'Your Left'.
        // Turning Your Right makes fx < 0, so yawDeg > 0 -> 'Your Right'.
        // Looking Up makes nose forward vector point toward +Y (fy > 0),
        // so pitchDeg = atan2(-fy, hypot(fx, fz)) < 0 -> 'Up'.
        // Looking Down makes fy < 0, so pitchDeg > 0 -> 'Down'.
        const rawYawDeg = Math.round(radToDeg(Math.atan2(-fx, fz)) * 10) / 10;
        const rawPitchDeg =
          Math.round(radToDeg(Math.atan2(-fy, Math.hypot(fx, fz))) * 10) / 10;

        // Roll from right-vector projection (invariant to forward nose tilt)
        const rLen2d = Math.hypot(rx, ry);
        const rollDeg =
          rLen2d > 1e-4 ? Math.round(radToDeg(Math.atan2(ry, rx)) * 10) / 10 : 0;

        if (
          Number.isFinite(rawYawDeg) &&
          Number.isFinite(rawPitchDeg) &&
          Number.isFinite(rollDeg)
        ) {
          return {
            valid: true,
            yawDeg: rawYawDeg,
            pitchDeg: rawPitchDeg,
            rawYawDeg,
            rawPitchDeg,
            rollDeg,
            direction: classifyDirectionStateless(rawYawDeg, rawPitchDeg),
            source: 'transformation-matrix',
            calibrated: false,
          };
        }
      }
    }
  }

  // Fallback: 3D landmark geometry using nose tip (#1), nose bridge (#168),
  // subject right eye outer (#33), subject left eye outer (#263), forehead (#10), chin (#152)
  if (landmarks && landmarks.length > 263) {
    const nose = landmarks[1];
    const noseBridge = landmarks[168];
    const rightEye = landmarks[33]; // image left = subject's anatomical right
    const leftEye = landmarks[263]; // image right = subject's anatomical left
    const forehead = landmarks[10];
    const chin = landmarks[152];

    if (
      isValidLandmark(nose) &&
      isValidLandmark(rightEye) &&
      isValidLandmark(leftEye) &&
      isValidLandmark(forehead) &&
      isValidLandmark(chin)
    ) {
      const eyeVecX = leftEye.x - rightEye.x;
      const eyeVecY = leftEye.y - rightEye.y;
      const eyeSpan = Math.max(0.02, Math.hypot(eyeVecX, eyeVecY));
      const rollRad = Math.atan2(eyeVecY, eyeVecX);
      const cosR = Math.cos(-rollRad);
      const sinR = Math.sin(-rollRad);

      // De-rotate nose & face anchors into head-upright plane so roll doesn't pollute yaw/pitch
      const eyeMidX = (rightEye.x + leftEye.x) * 0.5;
      const eyeMidY = (rightEye.y + leftEye.y) * 0.5;
      const noseRelX = nose.x - eyeMidX;
      const noseRelY = nose.y - eyeMidY;
      const uprightNoseX = noseRelX * cosR - noseRelY * sinR;
      const uprightNoseY = noseRelX * sinR + noseRelY * cosR;

      // Positive uprightNoseX = nose shifted toward image right (subject's anatomical left) => negative yawDeg
      const yaw2D = -(uprightNoseX / (eyeSpan * 0.5)) * 38;
      // Depth cue: turning Your Left brings rightEye (#33) closer (smaller z) and leftEye (#263) farther (larger z)
      const eyeDepthDiff = (leftEye.z - rightEye.z) / eyeSpan;
      const yawDepth = -eyeDepthDiff * 42;
      const rawYawDeg =
        Math.round(Math.max(-65, Math.min(65, yaw2D * 0.65 + yawDepth * 0.35)) * 10) / 10;

      const faceHeight = Math.max(
        0.04,
        Math.hypot(chin.x - forehead.x, chin.y - forehead.y),
      );
      const anchorY = isValidLandmark(noseBridge)
        ? (noseBridge.y - eyeMidY) * cosR + faceHeight * 0.14
        : faceHeight * 0.16;
      const pitchRatio = (uprightNoseY - anchorY) / (faceHeight * 0.35);
      // Depth cue: looking Up tilts forehead back (+z) and chin forward (-z)
      const depthPitch = ((chin.z - forehead.z) / faceHeight) * 40;
      const rawPitchDeg =
        Math.round(
          Math.max(-50, Math.min(50, pitchRatio * 28 + depthPitch * 0.35)) * 10,
        ) / 10;

      const rollDeg = Math.round(radToDeg(rollRad) * 10) / 10;

      return {
        valid: true,
        yawDeg: rawYawDeg,
        pitchDeg: rawPitchDeg,
        rawYawDeg,
        rawPitchDeg,
        rollDeg,
        direction: classifyDirectionStateless(rawYawDeg, rawPitchDeg),
        source: 'landmark-geometry',
        calibrated: false,
      };
    }
  }

  return {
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
}

export function classifyDirectionStateless(
  yawDeg: number,
  pitchDeg: number,
): HeadDirection {
  const absYaw = Math.abs(yawDeg);
  const absPitch = Math.abs(pitchDeg);

  if (absYaw < YAW_ENTER_DEG && absPitch < PITCH_ENTER_DEG) {
    return 'Center';
  }
  const yawNorm = absYaw / YAW_ENTER_DEG;
  const pitchNorm = absPitch / PITCH_ENTER_DEG;
  if (yawNorm >= pitchNorm) {
    return yawDeg < 0 ? 'Your Left' : 'Your Right';
  }
  return pitchDeg < 0 ? 'Up' : 'Down';
}

/**
 * Stateful tracker adding EMA smoothing, dead-zone hysteresis, neutral-pose
 * calibration, and immediate reset on face loss.
 */
export class HeadPoseTracker {
  private smoothedYaw: number | null = null;
  private smoothedPitch: number | null = null;
  private smoothedRoll: number | null = null;
  private currentDirection: HeadDirection = 'Center';
  private calibration: HeadCalibrationOffset = {
    yawDeg: 0,
    pitchDeg: 0,
    calibrated: false,
    sampleCount: 0,
  };
  private calibrating = false;
  private calibrationSamples: Array<{yaw: number; pitch: number}> = [];

  startNeutralCalibration(): void {
    this.calibrating = true;
    this.calibrationSamples = [];
  }

  resetCalibration(): void {
    this.calibrating = false;
    this.calibrationSamples = [];
    this.calibration = {
      yawDeg: 0,
      pitchDeg: 0,
      calibrated: false,
      sampleCount: 0,
    };
  }

  getCalibrationStatus(): {
    inProgress: boolean;
    progress: number;
    offset: HeadCalibrationOffset;
  } {
    return {
      inProgress: this.calibrating,
      progress: this.calibrating
        ? Math.min(1, this.calibrationSamples.length / CALIBRATION_SAMPLES)
        : this.calibration.calibrated
          ? 1
          : 0,
      offset: {...this.calibration},
    };
  }

  update(
    landmarks: readonly NormalizedLandmark3D[] | undefined,
    transformationMatrix: MatrixLike | undefined,
  ): HeadPoseEstimate {
    const raw = estimateRawHeadPose(landmarks, transformationMatrix);
    if (!raw.valid) {
      this.resetTrackingOnly();
      return raw;
    }

    if (this.calibrating) {
      this.calibrationSamples.push({yaw: raw.rawYawDeg, pitch: raw.rawPitchDeg});
      if (this.calibrationSamples.length >= CALIBRATION_SAMPLES) {
        const sum = this.calibrationSamples.reduce(
          (acc, s) => ({yaw: acc.yaw + s.yaw, pitch: acc.pitch + s.pitch}),
          {yaw: 0, pitch: 0},
        );
        this.calibration = {
          yawDeg: Math.round((sum.yaw / CALIBRATION_SAMPLES) * 10) / 10,
          pitchDeg: Math.round((sum.pitch / CALIBRATION_SAMPLES) * 10) / 10,
          calibrated: true,
          sampleCount: CALIBRATION_SAMPLES,
        };
        this.calibrating = false;
        this.calibrationSamples = [];
      }
    }

    const adjYaw = raw.rawYawDeg - this.calibration.yawDeg;
    const adjPitch = raw.rawPitchDeg - this.calibration.pitchDeg;

    const alpha = 0.38;
    this.smoothedYaw =
      this.smoothedYaw === null
        ? adjYaw
        : alpha * adjYaw + (1 - alpha) * this.smoothedYaw;
    this.smoothedPitch =
      this.smoothedPitch === null
        ? adjPitch
        : alpha * adjPitch + (1 - alpha) * this.smoothedPitch;
    this.smoothedRoll =
      this.smoothedRoll === null
        ? raw.rollDeg
        : alpha * raw.rollDeg + (1 - alpha) * this.smoothedRoll;

    const yawDeg = Math.round(this.smoothedYaw * 10) / 10;
    const pitchDeg = Math.round(this.smoothedPitch * 10) / 10;
    const rollDeg = Math.round(this.smoothedRoll * 10) / 10;

    this.currentDirection = this.applyHysteresis(yawDeg, pitchDeg);

    return {
      valid: true,
      yawDeg,
      pitchDeg,
      rawYawDeg: raw.rawYawDeg,
      rawPitchDeg: raw.rawPitchDeg,
      rollDeg,
      direction: this.currentDirection,
      source: raw.source,
      calibrated: this.calibration.calibrated,
    };
  }

  resetTrackingOnly(): void {
    this.smoothedYaw = null;
    this.smoothedPitch = null;
    this.smoothedRoll = null;
    this.currentDirection = 'Center';
  }

  private applyHysteresis(yawDeg: number, pitchDeg: number): HeadDirection {
    const absYaw = Math.abs(yawDeg);
    const absPitch = Math.abs(pitchDeg);

    // If currently in a directional state, hold until crossing inner exit threshold
    if (this.currentDirection === 'Your Left' && yawDeg < -YAW_EXIT_DEG) {
      if (absPitch / PITCH_ENTER_DEG > (absYaw / YAW_EXIT_DEG) * 1.35) {
        return pitchDeg < 0 ? 'Up' : 'Down';
      }
      return 'Your Left';
    }
    if (this.currentDirection === 'Your Right' && yawDeg > YAW_EXIT_DEG) {
      if (absPitch / PITCH_ENTER_DEG > (absYaw / YAW_EXIT_DEG) * 1.35) {
        return pitchDeg < 0 ? 'Up' : 'Down';
      }
      return 'Your Right';
    }
    if (this.currentDirection === 'Up' && pitchDeg < -PITCH_EXIT_DEG) {
      if (absYaw / YAW_ENTER_DEG > (absPitch / PITCH_EXIT_DEG) * 1.35) {
        return yawDeg < 0 ? 'Your Left' : 'Your Right';
      }
      return 'Up';
    }
    if (this.currentDirection === 'Down' && pitchDeg > PITCH_EXIT_DEG) {
      if (absYaw / YAW_ENTER_DEG > (absPitch / PITCH_EXIT_DEG) * 1.35) {
        return yawDeg < 0 ? 'Your Left' : 'Your Right';
      }
      return 'Down';
    }

    return classifyDirectionStateless(yawDeg, pitchDeg);
  }
}
