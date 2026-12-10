import type {NormalizedLandmark3D, Point2D} from '../types/vision';

export interface ViewportTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
  renderedWidth: number;
  renderedHeight: number;
}

/**
 * Computes how an intrinsic video frame (videoWidth x videoHeight) maps onto a
 * target canvas/container (canvasWidth x canvasHeight) using object-cover or object-contain.
 */
export function computeVideoViewportTransform(
  videoWidth: number,
  videoHeight: number,
  canvasWidth: number,
  canvasHeight: number,
  fit: 'cover' | 'contain' = 'cover',
): ViewportTransform {
  if (
    !Number.isFinite(videoWidth) ||
    !Number.isFinite(videoHeight) ||
    !Number.isFinite(canvasWidth) ||
    !Number.isFinite(canvasHeight) ||
    videoWidth <= 0 ||
    videoHeight <= 0 ||
    canvasWidth <= 0 ||
    canvasHeight <= 0
  ) {
    return {
      scale: 1,
      offsetX: 0,
      offsetY: 0,
      renderedWidth: Math.max(0, canvasWidth),
      renderedHeight: Math.max(0, canvasHeight),
    };
  }

  const scaleX = canvasWidth / videoWidth;
  const scaleY = canvasHeight / videoHeight;
  const scale = fit === 'cover' ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY);

  const renderedWidth = videoWidth * scale;
  const renderedHeight = videoHeight * scale;
  const offsetX = (canvasWidth - renderedWidth) * 0.5;
  const offsetY = (canvasHeight - renderedHeight) * 0.5;

  return {scale, offsetX, offsetY, renderedWidth, renderedHeight};
}

/**
 * Maps a normalized landmark coordinate (x, y in [0..1] of raw video frame)
 * into canvas CSS pixel coordinates, accounting for object-cover/contain cropping
 * and horizontal mirroring.
 */
export function mapLandmarkToCanvas(
  normX: number,
  normY: number,
  videoWidth: number,
  videoHeight: number,
  canvasWidth: number,
  canvasHeight: number,
  mirrored: boolean,
  fit: 'cover' | 'contain' = 'cover',
): Point2D | null {
  if (!Number.isFinite(normX) || !Number.isFinite(normY)) {
    return null;
  }
  const transform = computeVideoViewportTransform(
    videoWidth,
    videoHeight,
    canvasWidth,
    canvasHeight,
    fit,
  );
  const effectiveX = mirrored ? 1 - normX : normX;
  return {
    x: transform.offsetX + effectiveX * transform.renderedWidth,
    y: transform.offsetY + normY * transform.renderedHeight,
  };
}

/**
 * Maps a raw normalized landmark into normalized canvas coordinates [0..1]
 * relative to the visible canvas area, preserving exact alignment under crop & mirror.
 */
export function mapLandmarkToNormalizedCanvas(
  normX: number,
  normY: number,
  videoWidth: number,
  videoHeight: number,
  canvasWidth: number,
  canvasHeight: number,
  mirrored: boolean,
  fit: 'cover' | 'contain' = 'cover',
): Point2D | null {
  if (canvasWidth <= 0 || canvasHeight <= 0) {
    return null;
  }
  const px = mapLandmarkToCanvas(
    normX,
    normY,
    videoWidth,
    videoHeight,
    canvasWidth,
    canvasHeight,
    mirrored,
    fit,
  );
  if (!px) {
    return null;
  }
  return {
    x: clamp01(px.x / canvasWidth),
    y: clamp01(px.y / canvasHeight),
  };
}

export function isValidLandmark(lm: Partial<NormalizedLandmark3D> | undefined): lm is NormalizedLandmark3D {
  if (!lm) return false;
  return (
    typeof lm.x === 'number' &&
    typeof lm.y === 'number' &&
    typeof lm.z === 'number' &&
    Number.isFinite(lm.x) &&
    Number.isFinite(lm.y) &&
    Number.isFinite(lm.z) &&
    lm.x >= -0.25 &&
    lm.x <= 1.25 &&
    lm.y >= -0.25 &&
    lm.y <= 1.25
  );
}

export function isValidLandmarkSet(
  landmarks: readonly NormalizedLandmark3D[] | undefined,
  expectedCount: number,
): landmarks is NormalizedLandmark3D[] {
  if (!Array.isArray(landmarks) || landmarks.length < expectedCount) {
    return false;
  }
  for (let i = 0; i < expectedCount; i += 1) {
    if (!isValidLandmark(landmarks[i])) {
      return false;
    }
  }
  return true;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}
