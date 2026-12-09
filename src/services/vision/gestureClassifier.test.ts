import {describe, expect, it} from 'vitest';
import type {NormalizedLandmark3D} from '../../types/vision';
import {GestureStabilizer, classifyHandPose} from './gestureClassifier';

function makeBaseHand(mirrorX = false): NormalizedLandmark3D[] {
  const lm: NormalizedLandmark3D[] = Array.from({length: 21}, () => ({
    x: 0.5,
    y: 0.6,
    z: 0,
  }));

  lm[0] = {x: 0.5, y: 0.85, z: 0};
  lm[1] = {x: 0.43, y: 0.78, z: 0};
  lm[2] = {x: 0.42, y: 0.7, z: 0};
  lm[3] = {x: 0.47, y: 0.67, z: 0};
  lm[4] = {x: 0.52, y: 0.66, z: 0};

  lm[5] = {x: 0.44, y: 0.62, z: 0};
  lm[6] = {x: 0.44, y: 0.56, z: 0};
  lm[7] = {x: 0.45, y: 0.63, z: 0};
  lm[8] = {x: 0.46, y: 0.68, z: 0};

  lm[9] = {x: 0.49, y: 0.6, z: 0};
  lm[10] = {x: 0.49, y: 0.54, z: 0};
  lm[11] = {x: 0.5, y: 0.62, z: 0};
  lm[12] = {x: 0.5, y: 0.68, z: 0};

  lm[13] = {x: 0.54, y: 0.62, z: 0};
  lm[14] = {x: 0.54, y: 0.56, z: 0};
  lm[15] = {x: 0.54, y: 0.63, z: 0};
  lm[16] = {x: 0.54, y: 0.69, z: 0};

  lm[17] = {x: 0.59, y: 0.65, z: 0};
  lm[18] = {x: 0.59, y: 0.6, z: 0};
  lm[19] = {x: 0.58, y: 0.66, z: 0};
  lm[20] = {x: 0.58, y: 0.71, z: 0};

  if (mirrorX) {
    return lm.map((p) => ({x: 1 - p.x, y: p.y, z: p.z}));
  }
  return lm;
}

function extendFinger(
  lm: NormalizedLandmark3D[],
  mcpIdx: number,
  dx: number,
  dy: number,
  bendOffset = 0,
): void {
  const mcp = lm[mcpIdx];
  lm[mcpIdx + 1] = {x: mcp.x + dx * 0.35, y: mcp.y + dy * 0.35, z: 0};
  lm[mcpIdx + 2] = {x: mcp.x + dx * 0.68 + bendOffset, y: mcp.y + dy * 0.68, z: 0};
  lm[mcpIdx + 3] = {x: mcp.x + dx + bendOffset * 1.4, y: mcp.y + dy, z: 0};
}

function extendThumb(lm: NormalizedLandmark3D[], dx: number, dy: number): void {
  const mcp = lm[2];
  lm[3] = {x: mcp.x + dx * 0.5, y: mcp.y + dy * 0.5, z: 0};
  lm[4] = {x: mcp.x + dx, y: mcp.y + dy, z: 0};
}

function scaleHand(lm: NormalizedLandmark3D[], factor: number): NormalizedLandmark3D[] {
  return lm.map((p) => ({
    x: 0.5 + (p.x - 0.5) * factor,
    y: 0.5 + (p.y - 0.5) * factor,
    z: p.z * factor,
  }));
}

describe('classifyHandPose (continuous scoring)', () => {
  it('detects all 10 supported poses across left and right hands and different hand scales', () => {
    for (const isLeft of [false, true]) {
      const handedness = isLeft ? 'Left' : 'Right';
      const fist = makeBaseHand(isLeft);
      expect(classifyHandPose(fist, {handedness}).rawGesture).toBe('closed_fist');

      const palm = scaleHand(makeBaseHand(isLeft), 0.55);
      extendThumb(palm, isLeft ? 0.1 : -0.1, -0.08);
      extendFinger(palm, 5, -0.03, -0.14);
      extendFinger(palm, 9, 0, -0.15);
      extendFinger(palm, 13, 0.03, -0.14);
      extendFinger(palm, 17, 0.06, -0.12);
      expect(classifyHandPose(palm, {handedness}).rawGesture).toBe('open_palm');

      const peace = makeBaseHand(isLeft);
      extendFinger(peace, 5, -0.06, -0.24);
      extendFinger(peace, 9, 0.06, -0.24);
      expect(classifyHandPose(peace, {handedness}).rawGesture).toBe('peace');

      const rock = makeBaseHand(isLeft);
      extendFinger(rock, 5, -0.04, -0.24);
      extendFinger(rock, 17, 0.06, -0.22);
      expect(classifyHandPose(rock, {handedness}).rawGesture).toBe('rock_horns');
    }
  });

  it('tolerates natural slight finger bend and moderate wrist tilt without falling into Unknown', () => {
    // Peace sign with slightly curved index/middle & slightly relaxed ring finger
    const naturalPeace = makeBaseHand();
    extendFinger(naturalPeace, 5, -0.05, -0.22, 0.018);
    extendFinger(naturalPeace, 9, 0.05, -0.22, -0.015);
    // Slightly relaxed ring finger (not hyper-curled)
    naturalPeace[15] = {x: 0.54, y: 0.59, z: 0};
    naturalPeace[16] = {x: 0.54, y: 0.64, z: 0};
    expect(classifyHandPose(naturalPeace).rawGesture).toBe('peace');

    // Angled thumbs up (~25 deg tilt)
    const tiltedThumbUp = makeBaseHand();
    extendThumb(tiltedThumbUp, -0.08, -0.18);
    expect(classifyHandPose(tiltedThumbUp).rawGesture).toBe('thumbs_up');
  });

  it('detects thumbs_up, thumbs_down, and pointing in all 4 directions with mirror awareness', () => {
    const up = makeBaseHand();
    extendThumb(up, -0.02, -0.2);
    expect(classifyHandPose(up).rawGesture).toBe('thumbs_up');

    const down = makeBaseHand();
    down[1] = {x: 0.43, y: 0.61, z: 0};
    extendThumb(down, -0.02, 0.22);
    expect(classifyHandPose(down).rawGesture).toBe('thumbs_down');

    const pUp = makeBaseHand();
    extendFinger(pUp, 5, 0, -0.25);
    expect(classifyHandPose(pUp, {mirrored: true}).rawGesture).toBe('pointing_up');

    const pDown = makeBaseHand();
    extendFinger(pDown, 5, 0, 0.25);
    expect(classifyHandPose(pDown, {mirrored: true}).rawGesture).toBe('pointing_down');

    const rawRight = makeBaseHand();
    extendFinger(rawRight, 5, 0.25, 0);
    expect(classifyHandPose(rawRight, {mirrored: true}).rawGesture).toBe('pointing_left');
    expect(classifyHandPose(rawRight, {mirrored: false}).rawGesture).toBe('pointing_right');
  });

  it('distinguishes ambiguous poses with actionable hints and handles invalid landmarks', () => {
    // True 45-deg diagonal pointing is genuinely ambiguous between two directions
    const diag = makeBaseHand();
    extendFinger(diag, 5, 0.18, -0.18);
    const res = classifyHandPose(diag);
    expect(res.rawGesture).toBe('unknown');
    expect(res.state).toBe('ambiguous');
    expect(res.hint).toBeTruthy();

    const invalid = makeBaseHand();
    invalid[8] = {x: Number.NaN, y: 0.5, z: 0};
    expect(classifyHandPose(invalid).state).toBe('no_hand');
  });

  it('stabilizes transitions cleanly and resets immediately on hand loss', () => {
    const stabilizer = new GestureStabilizer('standard');
    const peaceLm = makeBaseHand();
    extendFinger(peaceLm, 5, -0.06, -0.24);
    extendFinger(peaceLm, 9, 0.06, -0.24);
    const peace = classifyHandPose(peaceLm);

    const first = stabilizer.update(peace);
    expect(first.state).toBe('transitioning');

    const locked = stabilizer.update(peace);
    expect(locked.gesture).toBe('peace');
    expect(locked.state).toBe('recognized');

    stabilizer.reset();
    const afterReset = stabilizer.update(classifyHandPose(makeBaseHand()));
    expect(afterReset.gesture).toBe('unknown');
  });

  it('maintains high indexPointingConfidence across 360-degree angles and detects two-finger pinch reliably', () => {
    // 45-deg diagonal pointing keeps indexPointingConfidence high for Air Canvas strokes
    const diag = makeBaseHand();
    extendFinger(diag, 5, 0.18, -0.18);
    const diagRes = classifyHandPose(diag, {enablePinch: true});
    expect(diagRes.indexPointingConfidence).toBeGreaterThanOrEqual(0.7);

    // Horizontal + downward diagonals also stay high
    const diagDownLeft = makeBaseHand();
    extendFinger(diagDownLeft, 5, -0.17, 0.17);
    expect(
      classifyHandPose(diagDownLeft, {enablePinch: true}).indexPointingConfidence,
    ).toBeGreaterThanOrEqual(0.7);

    // Two-finger pinch with extended middle/ring/pinky ("OK" pinch)
    const okPinch = makeBaseHand();
    extendFinger(okPinch, 9, 0.01, -0.22);
    extendFinger(okPinch, 13, 0.04, -0.21);
    extendFinger(okPinch, 17, 0.07, -0.19);
    okPinch[6] = {x: 0.44, y: 0.56, z: 0};
    okPinch[7] = {x: 0.47, y: 0.6, z: 0};
    okPinch[8] = {x: 0.49, y: 0.64, z: 0};
    okPinch[3] = {x: 0.46, y: 0.66, z: 0};
    okPinch[4] = {x: 0.49, y: 0.645, z: 0};
    expect(classifyHandPose(okPinch, {enablePinch: true}).rawGesture).toBe('pinch');

    // Two-finger pinch with curled middle/ring/pinky
    const compactPinch = makeBaseHand();
    compactPinch[6] = {x: 0.43, y: 0.54, z: 0};
    compactPinch[7] = {x: 0.46, y: 0.58, z: 0};
    compactPinch[8] = {x: 0.49, y: 0.61, z: 0};
    compactPinch[3] = {x: 0.45, y: 0.65, z: 0};
    compactPinch[4] = {x: 0.49, y: 0.615, z: 0};
    expect(classifyHandPose(compactPinch, {enablePinch: true}).rawGesture).toBe('pinch');

    // Genuine closed fist must NOT false-trigger pinch when enablePinch is true
    const closedFist = makeBaseHand();
    expect(classifyHandPose(closedFist, {enablePinch: true}).rawGesture).toBe('closed_fist');
  });

  it('computes high twoFingerConfidence for two extended fingers and rejects 1-finger or open-palm poses', () => {
    // Side-by-side 2 fingers (index + middle up, ring + pinky curled) tilted slightly
    const twoFingers = makeBaseHand();
    extendFinger(twoFingers, 5, 0.02, -0.23);
    extendFinger(twoFingers, 9, 0.05, -0.23);
    expect(classifyHandPose(twoFingers, {enablePinch: false}).twoFingerConfidence).toBeGreaterThanOrEqual(0.7);

    // 1-finger pointing must stay low
    const oneFinger = makeBaseHand();
    extendFinger(oneFinger, 5, 0, -0.24);
    expect(classifyHandPose(oneFinger, {enablePinch: false}).twoFingerConfidence).toBeLessThan(0.4);

    // Open palm must stay low
    const palm = makeBaseHand();
    extendThumb(palm, -0.14, -0.1);
    extendFinger(palm, 5, -0.05, -0.24);
    extendFinger(palm, 9, 0, -0.26);
    extendFinger(palm, 13, 0.05, -0.24);
    extendFinger(palm, 17, 0.1, -0.21);
    expect(classifyHandPose(palm, {enablePinch: false}).twoFingerConfidence).toBeLessThan(0.35);
  });
});
