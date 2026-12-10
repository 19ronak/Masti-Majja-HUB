import {HandLandmarker} from '@mediapipe/tasks-vision';
import type {NormalizedLandmark3D} from '../../types/vision';
import {mapLandmarkToCanvas} from '../../utils/coordinates';

const FALLBACK_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const FINGERTIP_INDICES = new Set([4, 8, 12, 16, 20]);

function getConnections(): Array<[number, number]> {
  const conns = HandLandmarker.HAND_CONNECTIONS;
  if (Array.isArray(conns) && conns.length > 0) {
    return conns.map((c) => [c.start, c.end]);
  }
  return FALLBACK_CONNECTIONS;
}

export interface HandOverlayOptions {
  videoWidth: number;
  videoHeight: number;
  mirrored: boolean;
  opacity?: number;
  highlightIndexTip?: boolean;
  accentColor?: string;
}

export function drawHandSkeleton(
  ctx: CanvasRenderingContext2D,
  cssWidth: number,
  cssHeight: number,
  hands: NormalizedLandmark3D[][],
  options: HandOverlayOptions,
): void {
  const opacity = options.opacity ?? 1;
  if (opacity <= 0.01 || hands.length === 0) return;

  const connections = getConnections();
  const accent = options.accentColor ?? '#D96B43';

  ctx.save();
  ctx.globalAlpha = opacity;

  for (const landmarks of hands) {
    if (landmarks.length < 21) continue;

    // Draw bones
    ctx.strokeStyle = 'rgba(245, 242, 235, 0.72)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.beginPath();
    for (const [startIdx, endIdx] of connections) {
      const a = mapLandmarkToCanvas(
        landmarks[startIdx].x,
        landmarks[startIdx].y,
        options.videoWidth,
        options.videoHeight,
        cssWidth,
        cssHeight,
        options.mirrored,
      );
      const b = mapLandmarkToCanvas(
        landmarks[endIdx].x,
        landmarks[endIdx].y,
        options.videoWidth,
        options.videoHeight,
        cssWidth,
        cssHeight,
        options.mirrored,
      );
      if (a && b) {
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
    }
    ctx.stroke();

    // Draw joints
    for (let i = 0; i < 21; i += 1) {
      const pt = mapLandmarkToCanvas(
        landmarks[i].x,
        landmarks[i].y,
        options.videoWidth,
        options.videoHeight,
        cssWidth,
        cssHeight,
        options.mirrored,
      );
      if (!pt) continue;

      const isWrist = i === 0;
      const isTip = FINGERTIP_INDICES.has(i);
      const isIndexTip = i === 8 && options.highlightIndexTip;

      ctx.beginPath();
      if (isIndexTip) {
        ctx.arc(pt.x, pt.y, 7, 0, Math.PI * 2);
        ctx.fillStyle = accent;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#F5F2EB';
        ctx.stroke();
      } else if (isTip) {
        ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
        ctx.fillStyle = accent;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#111110';
        ctx.stroke();
      } else if (isWrist) {
        ctx.arc(pt.x, pt.y, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = '#D99B38';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#111110';
        ctx.stroke();
      } else {
        ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
        ctx.fillStyle = '#E6E0D4';
        ctx.fill();
      }
    }
  }

  ctx.restore();
}
