import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it, vi} from 'vitest';
import type {NormalizedLandmark3D} from '../../types/vision';
import {
  EMOTION_CLASSES,
  EMOTION_INPUT_SIZE,
  EMOTION_LOCAL_MODEL_URL,
  EmotionModelService,
  EmotionStabilizer,
  MultiFaceTracker,
  assessRgbCropQuality,
  computeFaceCropGeometry,
  extractModel7ClassLogits,
  parseEmotionLogits,
  rgbaToEmotiEffTensor,
  softmax,
} from './emotionModelService';

function makeValidFaceLandmarks(
  offsetX = 0,
  offsetY = 0,
  scale = 1,
): NormalizedLandmark3D[] {
  const cx = 0.5 + offsetX;
  const cy = 0.5 + offsetY;
  const lm: NormalizedLandmark3D[] = Array.from({length: 478}, () => ({
    x: cx,
    y: cy,
    z: 0,
  }));
  lm[10] = {x: cx, y: cy - 0.25 * scale, z: 0};
  lm[152] = {x: cx, y: cy + 0.25 * scale, z: 0};
  lm[33] = {x: cx - 0.15 * scale, y: cy - 0.05 * scale, z: 0};
  lm[263] = {x: cx + 0.15 * scale, y: cy - 0.05 * scale, z: 0};
  lm[1] = {x: cx, y: cy + 0.02 * scale, z: -0.05};
  lm[168] = {x: cx, y: cy - 0.05 * scale, z: -0.02};
  return lm;
}

describe('emotionModelService 7-class EmotiEffLib ONNX & multi-face tracking', () => {
  it('defines strictly the 7 allowed emotion classes and excludes Contempt everywhere', () => {
    expect(EMOTION_CLASSES).toHaveLength(7);
    const ids = EMOTION_CLASSES.map((c) => c.id);
    expect(ids).toEqual([
      'neutral',
      'happy',
      'surprise',
      'sad',
      'angry',
      'disgust',
      'fear',
    ]);
    expect(JSON.stringify(EMOTION_CLASSES).toLowerCase()).not.toContain('contempt');
    expect(EMOTION_CLASSES.map((c) => c.rawChannel)).not.toContain(1);
  });

  it('ships local single-file ONNX expression model under 32 MiB', () => {
    const modelFile = path.resolve(
      process.cwd(),
      'public',
      EMOTION_LOCAL_MODEL_URL.replace(/^\//, ''),
    );
    expect(fs.existsSync(modelFile)).toBe(true);
    const bytes = fs.statSync(modelFile).size;
    expect(bytes).toBeGreaterThan(5 * 1024 * 1024);
    expect(bytes).toBeLessThan(32 * 1024 * 1024);
  });

  it('computes upright tight-portrait crop and rejects tiny or clipped faces', () => {
    const valid = computeFaceCropGeometry(makeValidFaceLandmarks(), 1280, 720);
    expect(valid.valid).toBe(true);
    expect(valid.cropSizePx).toBeGreaterThan(300);

    const clipped = computeFaceCropGeometry(makeValidFaceLandmarks(0.46, 0), 1280, 720);
    expect(clipped.valid).toBe(false);
    expect(clipped.reason).toMatch(/outside/i);

    const tiny = computeFaceCropGeometry(makeValidFaceLandmarks(), 40, 40);
    expect(tiny.valid).toBe(false);
  });

  it('rejects dark, washed-out, and flat crops and converts RGB pixels to CHW ImageNet Float32 tensor', () => {
    const dark = new Uint8ClampedArray(EMOTION_INPUT_SIZE * EMOTION_INPUT_SIZE * 4).fill(10);
    expect(assessRgbCropQuality(dark).valid).toBe(false);

    const overexposed = new Uint8ClampedArray(
      EMOTION_INPUT_SIZE * EMOTION_INPUT_SIZE * 4,
    ).fill(248);
    expect(assessRgbCropQuality(overexposed).valid).toBe(false);

    const flatGrey = new Uint8ClampedArray(
      EMOTION_INPUT_SIZE * EMOTION_INPUT_SIZE * 4,
    ).fill(120);
    expect(assessRgbCropQuality(flatGrey).valid).toBe(false);

    const validRgba = new Uint8ClampedArray(
      EMOTION_INPUT_SIZE * EMOTION_INPUT_SIZE * 4,
    );
    for (let i = 0; i < EMOTION_INPUT_SIZE * EMOTION_INPUT_SIZE; i += 1) {
      const b = i * 4;
      validRgba[b] = i % 2 === 0 ? 200 : 80;
      validRgba[b + 1] = i % 2 === 0 ? 150 : 60;
      validRgba[b + 2] = i % 2 === 0 ? 120 : 40;
      validRgba[b + 3] = 255;
    }

    const quality = assessRgbCropQuality(validRgba);
    expect(quality.valid).toBe(true);
    const tensor = rgbaToEmotiEffTensor(validRgba, quality, EMOTION_INPUT_SIZE);
    expect(tensor).toHaveLength(3 * EMOTION_INPUT_SIZE * EMOTION_INPUT_SIZE);
    // Check R channel [0] ImageNet normalization: (200/255 - 0.485) / 0.229
    expect(tensor[0]).toBeCloseTo((200 / 255 - 0.485) / 0.229, 3);
    // Check B channel [2*N] ImageNet normalization: (120/255 - 0.406) / 0.225
    expect(tensor[2 * EMOTION_INPUT_SIZE * EMOTION_INPUT_SIZE]).toBeCloseTo(
      (120 / 255 - 0.406) / 0.225,
      3,
    );
  });

  it('extracts strict 7-class logits from EmotiEffLib 10-channel output, excluding Contempt channel 1 & VA [8,9]', () => {
    for (const meta of EMOTION_CLASSES) {
      const raw10 = new Array(10).fill(-2);
      raw10[1] = 99; // Omitted channel (Contempt) must NEVER influence scores
      raw10[8] = 50; // Valence
      raw10[9] = -50; // Arousal
      raw10[meta.rawChannel] = 5;

      const logits7 = extractModel7ClassLogits(raw10);
      expect(logits7).not.toBeNull();
      expect(logits7).toHaveLength(7);

      const parsed = parseEmotionLogits(logits7!, 100, 12);
      expect(parsed.status).toBe('available');
      expect(parsed.primaryEmotion).toBe(meta.id);
      expect(parsed.primaryLabel).toBe(meta.label);
      expect(parsed.scores).toHaveLength(7);
      expect(parsed.scores.reduce((acc, s) => acc + s.score, 0)).toBeCloseTo(1, 2);
      expect(parsed.topScore).toBeGreaterThan(0.95);
    }
  });

  it('rejects bad dimensions and non-finite outputs, and reports Expression uncertain on low margin', () => {
    const shortProbs = softmax([1, 2, 3]);
    expect(shortProbs).toBeNull();

    const shortRaw = extractModel7ClassLogits([1, 2, 3]);
    expect(shortRaw).toBeNull();

    const bad = parseEmotionLogits([0, Number.NaN, 1, 0, 0, 0, 0], 100, 10);
    expect(bad.status).toBe('unavailable');
    expect(bad.primaryEmotion).toBe('uncertain');

    const ambiguous = parseEmotionLogits(
      [1.08, 1.05, 0.9, 0.8, 0.7, 0.5, 0.5],
      100,
      10,
    );
    expect(ambiguous.status).toBe('uncertain');
    expect(ambiguous.primaryEmotion).toBe('uncertain');
    expect(ambiguous.primaryLabel).toBe('Expression uncertain');
  });

  it('stabilizes transitions across all 7 classes and resets cleanly on face loss', () => {
    const stabilizer = new EmotionStabilizer();
    const angryLogits = [-2, -2, -2, -2, 5, -2, -2];
    const disgustLogits = [-2, -2, -2, -2, -2, 5, -2];
    const fearLogits = [-2, -2, -2, -2, -2, -2, 5];

    const r1 = stabilizer.update(parseEmotionLogits(angryLogits, 100, 10));
    expect(r1.primaryEmotion).toBe('angry');

    // Hysteresis prevents single-frame flicker
    const r2 = stabilizer.update(parseEmotionLogits(disgustLogits, 200, 10));
    expect(r2.primaryEmotion).toBe('angry');

    // Reset immediately clears state so new expression reports cleanly
    stabilizer.reset();
    const afterReset = stabilizer.update(parseEmotionLogits(fearLogits, 300, 10));
    expect(afterReset.primaryEmotion).toBe('fear');
  });

  it('tracks multiple faces independently without expression bleed and cleans exited faces', () => {
    const tracker = new MultiFaceTracker();
    const faceLeft = makeValidFaceLandmarks(-0.25, 0, 0.65);
    const faceRight = makeValidFaceLandmarks(0.25, 0, 0.55);

    const frame1 = tracker.updateDetections([faceLeft, faceRight]);
    expect(frame1).toHaveLength(2);
    const idLeft = frame1[0].trackId;
    const idRight = frame1[1].trackId;
    expect(idLeft).not.toBe(idRight);

    // Record Disgust on left face, Sad on right face
    tracker.recordExpression(
      idLeft,
      parseEmotionLogits([-2, -2, -2, -2, -2, 5, -2], 100, 8),
    );
    tracker.recordExpression(
      idRight,
      parseEmotionLogits([-2, -2, -2, 5, -2, -2, -2], 100, 8),
    );

    const frame2 = tracker.updateDetections([faceRight, faceLeft]);
    expect(frame2).toHaveLength(2);
    const snapLeft = frame2.find((s) => s.trackId === idLeft)!;
    const snapRight = frame2.find((s) => s.trackId === idRight)!;
    expect(snapLeft.expression?.primaryEmotion).toBe('disgust');
    expect(snapRight.expression?.primaryEmotion).toBe('sad');

    const frame3 = tracker.updateDetections([faceLeft]);
    expect(frame3).toHaveLength(1);
    expect(frame3[0].trackId).toBe(idLeft);
    expect(frame3[0].expression?.primaryEmotion).toBe('disgust');
  });

  it('loads and releases ONNX session cleanly with error propagation on load failure', async () => {
    const release = vi.fn().mockResolvedValue(undefined);
    const svc = new EmotionModelService(
      vi.fn().mockResolvedValue({
        inputNames: ['input'],
        outputNames: ['output'],
        run: vi.fn(),
        release,
      }),
    );

    const statuses: string[] = [];
    await svc.acquireModel((s) => statuses.push(s.status));
    expect(statuses).toEqual(['loading', 'ready']);
    expect(svc.isReady()).toBe(true);

    svc.dispose();
    expect(release).toHaveBeenCalledTimes(1);
    expect(svc.isReady()).toBe(false);

    const failingSvc = new EmotionModelService(
      vi.fn().mockRejectedValue(new Error('Simulated network block')),
    );
    let lastErrorStatus = '';
    await expect(
      failingSvc.acquireModel((s) => {
        lastErrorStatus = s.status;
      }),
    ).rejects.toThrow(/Simulated network block/);
    expect(lastErrorStatus).toBe('error');
  });
});
