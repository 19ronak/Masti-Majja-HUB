import {PerformanceTracker} from '../performance/performanceTracker';

export interface FrameSchedulerCallbacks {
  isReady: () => boolean;
  onFrame: (timestampMs: number) => void;
  onError: (err: unknown) => void;
}

/**
 * Controlled single-loop inference scheduler.
 * - Prevents overlapping inference calls
 * - Skips duplicate video frames (unchanged video.currentTime)
 * - Enforces monotonic timestamps for MediaPipe VIDEO mode
 * - Throttles work automatically when inference duration exceeds frame budget
 * - Pauses cleanly when tab is hidden
 */
export class FrameScheduler {
  private rafId: number | null = null;
  private running = false;
  private paused = false;
  private inFlight = false;
  private lastVideoTime = -1;
  private lastMonotonicTimestampMs = 0;
  private nextAllowedInferenceAt = 0;

  constructor(
    private readonly videoProvider: () => HTMLVideoElement | null,
    private readonly callbacks: FrameSchedulerCallbacks,
    private readonly perf: PerformanceTracker,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastVideoTime = -1;
    this.nextAllowedInferenceAt = 0;
    this.scheduleNext();
  }

  stop(): void {
    this.running = false;
    this.inFlight = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  isRunning(): boolean {
    return this.running;
  }

  private scheduleNext(): void {
    if (!this.running) return;
    this.rafId = requestAnimationFrame((nowMs) => {
      this.tick(nowMs);
    });
  }

  private tick(nowMs: number): void {
    if (!this.running) return;

    try {
      if (this.paused) {
        this.scheduleNext();
        return;
      }

      const video = this.videoProvider();
      if (
        !video ||
        video.readyState < 2 ||
        video.videoWidth === 0 ||
        video.videoHeight === 0 ||
        !this.callbacks.isReady()
      ) {
        this.scheduleNext();
        return;
      }

      if (this.inFlight) {
        this.perf.recordDroppedFrame();
        this.scheduleNext();
        return;
      }

      // Skip identical video frames
      if (video.currentTime === this.lastVideoTime) {
        this.scheduleNext();
        return;
      }

      // Adaptive hardware throttling: avoid saturating main thread if inference is slow
      if (nowMs < this.nextAllowedInferenceAt) {
        this.perf.recordDroppedFrame();
        this.scheduleNext();
        return;
      }

      this.inFlight = true;
      this.lastVideoTime = video.currentTime;

      const candidateTs = Math.floor(nowMs);
      const monotonicTs =
        candidateTs > this.lastMonotonicTimestampMs
          ? candidateTs
          : this.lastMonotonicTimestampMs + 1;
      this.lastMonotonicTimestampMs = monotonicTs;

      const t0 = performance.now();
      this.callbacks.onFrame(monotonicTs);
      const elapsed = performance.now() - t0;

      this.perf.recordInference(elapsed);
      this.perf.recordRenderFrame();

      // If inference took > 24ms, leave breathing room for UI & browser events
      if (elapsed > 24) {
        this.nextAllowedInferenceAt = performance.now() + Math.min(45, elapsed * 0.65);
      }

      this.inFlight = false;
      this.scheduleNext();
    } catch (err) {
      this.inFlight = false;
      this.stop();
      this.callbacks.onError(err);
    }
  }
}
