import {describe, expect, it} from 'vitest';
import type {NormalizedLandmark3D} from '../../types/vision';
import {HeadPoseTracker, estimateRawHeadPose} from './headPose';

/**
 * Generates a MediaPipe-convention column-major 4x4 transformation matrix.
 * In OpenGL camera coordinates: +X = subject anatomical left, +Y = up, +Z = toward camera.
 * - Turning Your Left: nose forward vector (0, 0, 1) rotates toward +X -> fx > 0
 * - Turning Your Right: nose forward vector rotates toward -X -> fx < 0
 * - Looking Up: nose forward vector rotates toward +Y -> fy > 0
 * - Looking Down: nose forward vector rotates toward -Y -> fy < 0
 */
function makeMediaPipeFaceMatrix(
  anatomicalYawDeg: number,
  anatomicalPitchDeg: number,
  rollDeg = 0,
): {rows: number; columns: number; data: number[]} {
  // Yaw around +Y: positive anatomicalYawDeg (Your Right) moves +Z toward -X => rotation by -yaw
  const y = (-anatomicalYawDeg * Math.PI) / 180;
  // Pitch around +X: negative anatomicalPitchDeg (Up) moves +Z toward +Y => rotation by +pitch
  const p = (anatomicalPitchDeg * Math.PI) / 180;
  const r = (rollDeg * Math.PI) / 180;

  const cy = Math.cos(y);
  const sy = Math.sin(y);
  const cp = Math.cos(p);
  const sp = Math.sin(p);
  const cr = Math.cos(r);
  const sr = Math.sin(r);

  // R = Ry(y) * Rx(p) * Rz(r)
  const r00 = cy * cr + sy * sp * sr;
  const r10 = cp * sr;
  const r20 = -sy * cr + cy * sp * sr;

  const r01 = -cy * sr + sy * sp * cr;
  const r11 = cp * cr;
  const r21 = sy * sr + cy * sp * cr;

  const r02 = sy * cp;
  const r12 = -sp;
  const r22 = cy * cp;

  // Column-major 4x4 with translation z = -60 cm
  return {
    rows: 4,
    columns: 4,
    data: [
      r00, r10, r20, 0,
      r01, r11, r21, 0,
      r02, r12, r22, 0,
      0, 0, -60, 1,
    ],
  };
}

function makeLandmarkFace(overrides: Partial<Record<number, NormalizedLandmark3D>> = {}): NormalizedLandmark3D[] {
  const lm: NormalizedLandmark3D[] = Array.from({length: 468}, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
  }));
  lm[10] = {x: 0.5, y: 0.2, z: 0}; // forehead
  lm[152] = {x: 0.5, y: 0.8, z: 0}; // chin
  lm[33] = {x: 0.35, y: 0.44, z: 0}; // subject right eye outer (raw image left)
  lm[263] = {x: 0.65, y: 0.44, z: 0}; // subject left eye outer (raw image right)
  lm[168] = {x: 0.5, y: 0.45, z: -0.02}; // nose bridge
  lm[1] = {x: 0.5, y: 0.54, z: -0.06}; // nose tip

  for (const [k, v] of Object.entries(overrides)) {
    if (v) lm[Number(k)] = v;
  }
  return lm;
}

describe('estimateRawHeadPose', () => {
  it('maps positive/negative yaw and pitch accurately to Your Left, Your Right, Up, Down, Center', () => {
    expect(estimateRawHeadPose(undefined, makeMediaPipeFaceMatrix(0, 0)).direction).toBe('Center');
    expect(estimateRawHeadPose(undefined, makeMediaPipeFaceMatrix(-22, 0)).direction).toBe('Your Left');
    expect(estimateRawHeadPose(undefined, makeMediaPipeFaceMatrix(22, 0)).direction).toBe('Your Right');
    expect(estimateRawHeadPose(undefined, makeMediaPipeFaceMatrix(0, -18)).direction).toBe('Up');
    expect(estimateRawHeadPose(undefined, makeMediaPipeFaceMatrix(0, 18)).direction).toBe('Down');
  });

  it('keeps head roll from falsely triggering directional changes', () => {
    const rolled = estimateRawHeadPose(undefined, makeMediaPipeFaceMatrix(0, 0, 25));
    expect(rolled.valid).toBe(true);
    expect(rolled.direction).toBe('Center');
    expect(Math.abs(rolled.rollDeg)).toBeGreaterThan(15);
  });

  it('handles combined yaw and pitch picking dominant axis', () => {
    const yawDom = estimateRawHeadPose(undefined, makeMediaPipeFaceMatrix(28, 12));
    expect(yawDom.direction).toBe('Your Right');

    const pitchDom = estimateRawHeadPose(undefined, makeMediaPipeFaceMatrix(-10, -24));
    expect(pitchDom.direction).toBe('Up');
  });

  it('uses landmark fallback consistently with anatomical direction', () => {
    // Nose shifted toward image left (x < eyeMidX) = turning Your Right
    const turnRight = makeLandmarkFace({1: {x: 0.4, y: 0.54, z: -0.05}});
    expect(estimateRawHeadPose(turnRight, undefined).direction).toBe('Your Right');

    // Nose shifted toward image right (x > eyeMidX) = turning Your Left
    const turnLeft = makeLandmarkFace({1: {x: 0.6, y: 0.54, z: -0.05}});
    expect(estimateRawHeadPose(turnLeft, undefined).direction).toBe('Your Left');

    // Nose shifted upward + chin forward = looking Up
    const lookUp = makeLandmarkFace({
      1: {x: 0.5, y: 0.44, z: -0.06},
      10: {x: 0.5, y: 0.2, z: 0.05},
      152: {x: 0.5, y: 0.8, z: -0.05},
    });
    expect(estimateRawHeadPose(lookUp, undefined).direction).toBe('Up');

    // Nose shifted downward + forehead forward = looking Down
    const lookDown = makeLandmarkFace({
      1: {x: 0.5, y: 0.65, z: -0.06},
      10: {x: 0.5, y: 0.2, z: -0.05},
      152: {x: 0.5, y: 0.8, z: 0.05},
    });
    expect(estimateRawHeadPose(lookDown, undefined).direction).toBe('Down');
  });

  it('returns unavailable for invalid or non-finite transformation matrices without fallback', () => {
    const bad = {rows: 4, columns: 4, data: Array(16).fill(Number.NaN)};
    const res = estimateRawHeadPose(undefined, bad);
    expect(res.valid).toBe(false);
    expect(res.source).toBe('unavailable');
  });
});

describe('HeadPoseTracker', () => {
  it('supports neutral calibration offset, hysteresis, and face-loss reset', () => {
    const tracker = new HeadPoseTracker();
    tracker.startNeutralCalibration();

    // Tilted webcam mounting (+14 deg down in raw pose) calibrated as neutral
    const tiltedNeutral = makeMediaPipeFaceMatrix(0, 14);
    for (let i = 0; i < 10; i += 1) {
      tracker.update(undefined, tiltedNeutral);
    }

    const cal = tracker.getCalibrationStatus();
    expect(cal.offset.calibrated).toBe(true);
    expect(cal.offset.pitchDeg).toBeCloseTo(14, 0);

    const atCalibratedNeutral = tracker.update(undefined, tiltedNeutral);
    expect(atCalibratedNeutral.direction).toBe('Center');

    // Reset on face loss clears smoothed state cleanly
    const lost = tracker.update(undefined, undefined);
    expect(lost.valid).toBe(false);
    expect(lost.source).toBe('unavailable');

    // Reacquisition tracks cleanly
    const reacquired = tracker.update(undefined, makeMediaPipeFaceMatrix(-24, 14));
    expect(reacquired.valid).toBe(true);
    expect(reacquired.direction).toBe('Your Left');
  });
});
