import type {PerformanceMetrics} from '../../types/vision';

const WINDOW_MS = 2000;
const MAX_SAMPLES = 90;

export class PerformanceTracker {
  private inferenceTimestamps: number[] = [];
  private renderTimestamps: number[] = [];
  private inferenceDurationsMs: number[] = [];
  private droppedFrames = 0;
  private modelLoadMs: number | null = null;
  private totalProcessedFrames = 0;
  private worstInferenceMs = 0;
  private recentInferenceMs = 0;

  setModelLoadDuration(durationMs: number | null): void {
    this.modelLoadMs =
      durationMs !== null && Number.isFinite(durationMs) && durationMs >= 0
        ? Math.round(durationMs)
        : null;
  }

  recordInference(durationMs: number, nowMs: number = performance.now()): void {
    if (!Number.isFinite(durationMs) || durationMs < 0) return;

    this.totalProcessedFrames += 1;
    this.recentInferenceMs = durationMs;
    if (durationMs > this.worstInferenceMs) {
      this.worstInferenceMs = durationMs;
    }

    this.inferenceDurationsMs.push(durationMs);
    if (this.inferenceDurationsMs.length > MAX_SAMPLES) {
      this.inferenceDurationsMs.shift();
    }

    this.inferenceTimestamps.push(nowMs);
    this.pruneWindow(this.inferenceTimestamps, nowMs);
  }

  recordRenderFrame(nowMs: number = performance.now()): void {
    this.renderTimestamps.push(nowMs);
    this.pruneWindow(this.renderTimestamps, nowMs);
  }

  recordDroppedFrame(): void {
    this.droppedFrames += 1;
  }

  getMetrics(nowMs: number = performance.now()): PerformanceMetrics {
    this.pruneWindow(this.inferenceTimestamps, nowMs);
    this.pruneWindow(this.renderTimestamps, nowMs);

    const inferenceFps = this.computeRate(this.inferenceTimestamps, nowMs);
    const renderFps = this.computeRate(this.renderTimestamps, nowMs);

    const avgInferenceMs =
      this.inferenceDurationsMs.length > 0
        ? this.inferenceDurationsMs.reduce((acc, v) => acc + v, 0) /
          this.inferenceDurationsMs.length
        : 0;

    return {
      inferenceFps: Math.round(inferenceFps * 10) / 10,
      renderFps: Math.round(renderFps * 10) / 10,
      avgInferenceMs: Math.round(avgInferenceMs * 10) / 10,
      recentInferenceMs: Math.round(this.recentInferenceMs * 10) / 10,
      worstInferenceMs: Math.round(this.worstInferenceMs * 10) / 10,
      droppedFrames: this.droppedFrames,
      modelLoadMs: this.modelLoadMs,
      totalProcessedFrames: this.totalProcessedFrames,
    };
  }

  reset(): void {
    this.inferenceTimestamps = [];
    this.renderTimestamps = [];
    this.inferenceDurationsMs = [];
    this.droppedFrames = 0;
    this.totalProcessedFrames = 0;
    this.worstInferenceMs = 0;
    this.recentInferenceMs = 0;
  }

  private pruneWindow(timestamps: number[], nowMs: number): void {
    const cutoff = nowMs - WINDOW_MS;
    while (timestamps.length > 0 && timestamps[0] < cutoff) {
      timestamps.shift();
    }
  }

  private computeRate(timestamps: number[], nowMs: number): number {
    if (timestamps.length < 2) return 0;
    const spanMs = Math.max(250, nowMs - timestamps[0]);
    return (timestamps.length - 1) / (spanMs / 1000);
  }
}
