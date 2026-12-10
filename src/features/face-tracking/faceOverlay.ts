import {FaceLandmarker} from '@mediapipe/tasks-vision';
import type {FacialExpressionResult, NormalizedLandmark3D} from '../../types/vision';
import {mapLandmarkToCanvas} from '../../utils/coordinates';

export interface FaceOverlayItem {
  trackId: number;
  landmarks: NormalizedLandmark3D[];
  isPrimary: boolean;
  expression?: FacialExpressionResult | null;
}

export interface FaceOverlayOptions {
  videoWidth: number;
  videoHeight: number;
  mirrored: boolean;
  primaryIndex?: number;
  showLandmarks?: boolean;
  showExpressions?: boolean;
}

function drawConnectionList(
  ctx: CanvasRenderingContext2D,
  landmarks: NormalizedLandmark3D[],
  connections: Array<{start: number; end: number}> | undefined,
  cssW: number,
  cssH: number,
  options: FaceOverlayOptions,
  strokeStyle: string,
  lineWidth: number,
): void {
  if (!Array.isArray(connections) || connections.length === 0) return;

  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();

  for (const conn of connections) {
    const aLm = landmarks[conn.start];
    const bLm = landmarks[conn.end];
    if (!aLm || !bLm) continue;

    const a = mapLandmarkToCanvas(
      aLm.x,
      aLm.y,
      options.videoWidth,
      options.videoHeight,
      cssW,
      cssH,
      options.mirrored,
    );
    const b = mapLandmarkToCanvas(
      bLm.x,
      bLm.y,
      options.videoWidth,
      options.videoHeight,
      cssW,
      cssH,
      options.mirrored,
    );
    if (a && b) {
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
  }
  ctx.stroke();
}

function drawFaceBoundingBoxAndTag(
  ctx: CanvasRenderingContext2D,
  landmarks: NormalizedLandmark3D[],
  cssW: number,
  cssH: number,
  options: FaceOverlayOptions,
  label: string,
  isPrimary: boolean,
): void {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < Math.min(468, landmarks.length); i += 1) {
    const pt = mapLandmarkToCanvas(
      landmarks[i].x,
      landmarks[i].y,
      options.videoWidth,
      options.videoHeight,
      cssW,
      cssH,
      options.mirrored,
    );
    if (!pt) continue;
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }

  if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) return;

  const pad = 10;
  const x1 = minX - pad;
  const y1 = minY - pad;
  const x2 = maxX + pad;
  const y2 = maxY + pad;
  const corner = Math.min(18, Math.max(8, (x2 - x1) * 0.14));

  ctx.save();
  ctx.strokeStyle = isPrimary ? 'rgba(229, 160, 50, 0.92)' : 'rgba(78, 173, 130, 0.85)';
  ctx.lineWidth = isPrimary ? 2 : 1.5;

  ctx.setLineDash([4, 4]);
  ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
  ctx.setLineDash([]);

  ctx.beginPath();
  ctx.moveTo(x1, y1 + corner);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x1 + corner, y1);
  ctx.moveTo(x2 - corner, y1);
  ctx.lineTo(x2, y1);
  ctx.lineTo(x2, y1 + corner);
  ctx.moveTo(x2, y2 - corner);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x2 - corner, y2);
  ctx.moveTo(x1 + corner, y2);
  ctx.lineTo(x1, y2);
  ctx.lineTo(x1, y2 - corner);
  ctx.stroke();

  ctx.font = '600 11px "JetBrains Mono", monospace';
  const textW = ctx.measureText(label).width;
  const tagY = Math.max(18, y1 - 6);
  ctx.fillStyle = 'rgba(13, 14, 17, 0.84)';
  ctx.fillRect(x1, tagY - 14, textW + 12, 18);
  ctx.fillStyle = isPrimary ? '#E5A032' : '#4EAD82';
  ctx.fillText(label, x1 + 6, tagY - 2);
  ctx.restore();
}

export function drawFaceOverlay(
  ctx: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
  facesInput:
    | FaceOverlayItem[]
    | NormalizedLandmark3D[][]
    | NormalizedLandmark3D[],
  options: FaceOverlayOptions,
): void {
  if (!facesInput || facesInput.length === 0) return;

  const showLandmarks = options.showLandmarks ?? true;
  const showExpressions = options.showExpressions ?? true;
  if (!showLandmarks && !showExpressions) return;

  const items: FaceOverlayItem[] = (() => {
    const first = facesInput[0] as unknown;
    if (first && typeof first === 'object' && 'landmarks' in first) {
      return facesInput as FaceOverlayItem[];
    }
    if (Array.isArray(first)) {
      const primaryIdx = options.primaryIndex ?? 0;
      return (facesInput as NormalizedLandmark3D[][]).map((landmarks, idx) => ({
        trackId: idx + 1,
        landmarks,
        isPrimary: idx === primaryIdx,
        expression: null,
      }));
    }
    return [
      {
        trackId: 1,
        landmarks: facesInput as NormalizedLandmark3D[],
        isPrimary: true,
        expression: null,
      },
    ];
  })();

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const item of items) {
    const {landmarks, trackId, isPrimary, expression} = item;
    if (landmarks.length < 468) continue;

    if (showExpressions) {
      const exprText =
        expression?.status === 'available'
          ? `${expression.primaryEmoji ? `${expression.primaryEmoji} ` : ''}${expression.primaryLabel} ${Math.round(expression.topScore * 100)}%`
          : expression?.status === 'uncertain'
            ? 'Uncertain'
            : 'Analyzing';
      const label = `Face #${trackId}${isPrimary ? ' · Primary' : ''} · ${exprText}`;
      drawFaceBoundingBoxAndTag(ctx, landmarks, cssW, cssH, options, label, isPrimary);
    } else if (showLandmarks) {
      drawFaceBoundingBoxAndTag(
        ctx,
        landmarks,
        cssW,
        cssH,
        options,
        isPrimary ? `Face #${trackId} · Primary` : `Face #${trackId}`,
        isPrimary,
      );
    }

    if (showLandmarks) {
      drawConnectionList(
        ctx,
        landmarks,
        FaceLandmarker.FACE_LANDMARKS_FACE_OVAL,
        cssW,
        cssH,
        options,
        isPrimary ? 'rgba(243, 244, 246, 0.44)' : 'rgba(243, 244, 246, 0.28)',
        isPrimary ? 1.25 : 1,
      );
      drawConnectionList(
        ctx,
        landmarks,
        FaceLandmarker.FACE_LANDMARKS_LEFT_EYEBROW,
        cssW,
        cssH,
        options,
        'rgba(229, 160, 50, 0.85)',
        1.45,
      );
      drawConnectionList(
        ctx,
        landmarks,
        FaceLandmarker.FACE_LANDMARKS_RIGHT_EYEBROW,
        cssW,
        cssH,
        options,
        'rgba(229, 160, 50, 0.85)',
        1.45,
      );
      drawConnectionList(
        ctx,
        landmarks,
        FaceLandmarker.FACE_LANDMARKS_LEFT_EYE,
        cssW,
        cssH,
        options,
        'rgba(78, 173, 130, 0.82)',
        1.25,
      );
      drawConnectionList(
        ctx,
        landmarks,
        FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE,
        cssW,
        cssH,
        options,
        'rgba(78, 173, 130, 0.82)',
        1.25,
      );
      drawConnectionList(
        ctx,
        landmarks,
        FaceLandmarker.FACE_LANDMARKS_LIPS,
        cssW,
        cssH,
        options,
        'rgba(229, 160, 50, 0.75)',
        1.35,
      );

      if (isPrimary && landmarks.length >= 478) {
        for (const irisIdx of [468, 473]) {
          const pt = mapLandmarkToCanvas(
            landmarks[irisIdx].x,
            landmarks[irisIdx].y,
            options.videoWidth,
            options.videoHeight,
            cssW,
            cssH,
            options.mirrored,
          );
          if (pt) {
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, 2.5, 0, Math.PI * 2);
            ctx.fillStyle = '#E5A032';
            ctx.fill();
          }
        }
      }
    }
  }

  ctx.restore();
}
