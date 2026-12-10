import type {DrawingStroke, DrawingTool, StrokePoint} from '../../types/vision';

export const MAX_UNDO_HISTORY = 100;

export class StrokeHistoryManager {
  private strokes: DrawingStroke[] = [];
  private redoStack: DrawingStroke[] = [];
  private activeStroke: DrawingStroke | null = null;
  private strokeSeq = 1;

  getCommittedStrokes(): readonly DrawingStroke[] {
    return this.strokes;
  }

  getActiveStroke(): DrawingStroke | null {
    return this.activeStroke;
  }

  getAllRenderableStrokes(): DrawingStroke[] {
    return this.activeStroke
      ? [...this.strokes, this.activeStroke]
      : [...this.strokes];
  }

  canUndo(): boolean {
    return this.strokes.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  startStroke(tool: DrawingTool, color: string, size: number, startPoint: StrokePoint): void {
    if (this.activeStroke) {
      this.commitActiveStroke();
    }
    this.activeStroke = {
      id: `stroke-${this.strokeSeq++}`,
      tool,
      color,
      size,
      points: [startPoint],
    };
  }

  appendPoint(point: StrokePoint): void {
    if (!this.activeStroke) return;
    // Cap per-stroke points to prevent unbounded memory growth during extreme sessions
    if (this.activeStroke.points.length >= 6000) {
      const last = this.activeStroke.points[this.activeStroke.points.length - 1];
      const nextTool = this.activeStroke.tool;
      const nextColor = this.activeStroke.color;
      const nextSize = this.activeStroke.size;
      this.commitActiveStroke();
      this.startStroke(nextTool, nextColor, nextSize, last);
    }
    this.activeStroke.points.push(point);
  }

  commitActiveStroke(): void {
    if (!this.activeStroke) return;
    this.strokes.push(this.activeStroke);
    if (this.strokes.length > MAX_UNDO_HISTORY) {
      this.strokes.shift();
    }
    this.redoStack = [];
    this.activeStroke = null;
  }

  undo(): boolean {
    if (this.activeStroke) {
      this.commitActiveStroke();
    }
    const popped = this.strokes.pop();
    if (!popped) return false;
    this.redoStack.push(popped);
    if (this.redoStack.length > MAX_UNDO_HISTORY) {
      this.redoStack.shift();
    }
    return true;
  }

  redo(): boolean {
    const restored = this.redoStack.pop();
    if (!restored) return false;
    this.strokes.push(restored);
    return true;
  }

  clear(): void {
    this.activeStroke = null;
    this.strokes = [];
    this.redoStack = [];
  }
}

/**
 * Renders freehand strokes with smooth quadratic Bezier midpoints while preserving
 * corners, loops, and exact path fidelity (no automatic shape beautification).
 */
export function renderStrokesToContext(
  ctx: CanvasRenderingContext2D,
  cssWidth: number,
  cssHeight: number,
  strokes: readonly DrawingStroke[],
): void {
  ctx.clearRect(0, 0, cssWidth, cssHeight);
  if (cssWidth <= 0 || cssHeight <= 0 || strokes.length === 0) return;

  const widthScale = cssWidth / 1000;

  for (const stroke of strokes) {
    const pts = stroke.points;
    if (pts.length === 0) continue;

    const lineWidth = Math.max(1.2, stroke.size * widthScale);

    ctx.save();
    ctx.globalCompositeOperation =
      stroke.tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.strokeStyle = stroke.tool === 'eraser' ? '#000000' : stroke.color;
    ctx.fillStyle = stroke.tool === 'eraser' ? '#000000' : stroke.color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x * cssWidth, pts[0].y * cssHeight, lineWidth * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      continue;
    }

    ctx.beginPath();
    const p0x = pts[0].x * cssWidth;
    const p0y = pts[0].y * cssHeight;
    ctx.moveTo(p0x, p0y);

    if (pts.length === 2) {
      ctx.lineTo(pts[1].x * cssWidth, pts[1].y * cssHeight);
    } else {
      for (let i = 1; i < pts.length - 1; i += 1) {
        const currX = pts[i].x * cssWidth;
        const currY = pts[i].y * cssHeight;
        const nextX = pts[i + 1].x * cssWidth;
        const nextY = pts[i + 1].y * cssHeight;
        const midX = (currX + nextX) * 0.5;
        const midY = (currY + nextY) * 0.5;
        ctx.quadraticCurveTo(currX, currY, midX, midY);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x * cssWidth, last.y * cssHeight);
    }

    ctx.stroke();
    ctx.restore();
  }
}

export interface ExportArtworkOptions {
  width: number;
  height: number;
  background: 'dark' | 'light' | 'transparent';
}

export function exportArtworkToPngDataUrl(
  strokes: readonly DrawingStroke[],
  options: ExportArtworkOptions,
): string | null {
  if (typeof document === 'undefined') return null;
  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = Math.max(1, Math.round(options.width));
  exportCanvas.height = Math.max(1, Math.round(options.height));

  const artworkCanvas = document.createElement('canvas');
  artworkCanvas.width = exportCanvas.width;
  artworkCanvas.height = exportCanvas.height;

  const artCtx = artworkCanvas.getContext('2d');
  const expCtx = exportCanvas.getContext('2d');
  if (!artCtx || !expCtx) return null;

  // Render artwork on isolated transparent layer first so eraser destination-out
  // punches transparent holes rather than erasing the background color!
  renderStrokesToContext(artCtx, artworkCanvas.width, artworkCanvas.height, strokes);

  if (options.background === 'dark') {
    expCtx.fillStyle = '#0D0E11';
    expCtx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
  } else if (options.background === 'light') {
    expCtx.fillStyle = '#FFFFFF';
    expCtx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
  }

  expCtx.drawImage(artworkCanvas, 0, 0);
  return exportCanvas.toDataURL('image/png');
}
