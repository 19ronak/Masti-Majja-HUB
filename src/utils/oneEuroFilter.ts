import type {Point2D} from '../types/vision';

export interface OneEuroOptions {
  /** Minimum cutoff frequency in Hz. Lower = more smoothing when stationary. */
  minCutoff: number;
  /** Speed coefficient. Higher = less lag during fast movement. */
  beta: number;
  /** Cutoff frequency for derivative estimation in Hz. */
  dCutoff: number;
}

class LowPassFilter {
  private initialized = false;
  private prevFiltered = 0;

  filter(value: number, alpha: number): number {
    if (!this.initialized) {
      this.initialized = true;
      this.prevFiltered = value;
      return value;
    }
    const filtered = alpha * value + (1 - alpha) * this.prevFiltered;
    this.prevFiltered = filtered;
    return filtered;
  }

  lastValue(): number {
    return this.prevFiltered;
  }

  isInitialized(): boolean {
    return this.initialized;
  }

  reset(): void {
    this.initialized = false;
    this.prevFiltered = 0;
  }
}

function smoothingFactor(dtSec: number, cutoffHz: number): number {
  const r = 2 * Math.PI * cutoffHz * dtSec;
  return r / (r + 1);
}

/**
 * 1D One Euro Filter (Casiez et al., CHI 2012) for low-jitter, low-latency pointer tracking.
 */
export class OneEuroFilter1D {
  private readonly xFilter = new LowPassFilter();
  private readonly dxFilter = new LowPassFilter();
  private lastTimestampMs: number | null = null;
  private options: OneEuroOptions;

  constructor(options: Partial<OneEuroOptions> = {}) {
    this.options = {
      minCutoff: options.minCutoff ?? 1.4,
      beta: options.beta ?? 0.08,
      dCutoff: options.dCutoff ?? 1.0,
    };
  }

  updateOptions(options: Partial<OneEuroOptions>): void {
    this.options = {...this.options, ...options};
  }

  filter(value: number, timestampMs: number): number {
    if (!Number.isFinite(value) || !Number.isFinite(timestampMs)) {
      return this.xFilter.isInitialized() ? this.xFilter.lastValue() : 0;
    }

    if (this.lastTimestampMs === null || !this.xFilter.isInitialized()) {
      this.lastTimestampMs = timestampMs;
      this.dxFilter.filter(0, 1);
      return this.xFilter.filter(value, 1);
    }

    const dtMs = Math.max(1, timestampMs - this.lastTimestampMs);
    const dtSec = dtMs / 1000;
    this.lastTimestampMs = timestampMs;

    const dx = (value - this.xFilter.lastValue()) / dtSec;
    const edx = this.dxFilter.filter(dx, smoothingFactor(dtSec, this.options.dCutoff));
    const cutoff = this.options.minCutoff + this.options.beta * Math.abs(edx);

    return this.xFilter.filter(value, smoothingFactor(dtSec, cutoff));
  }

  reset(): void {
    this.xFilter.reset();
    this.dxFilter.reset();
    this.lastTimestampMs = null;
  }
}

/**
 * 2D One Euro Filter tuned for normalized [0..1] fingertip coordinates.
 */
export class OneEuroFilter2D {
  private readonly xFilter: OneEuroFilter1D;
  private readonly yFilter: OneEuroFilter1D;

  constructor(options: Partial<OneEuroOptions> = {}) {
    // Tuned for normalized [0..1] coordinates:
    // minCutoff ~ 1.6 Hz suppresses stationary tremor; beta ~ 4.5 reacts fast on rapid strokes.
    const resolved: OneEuroOptions = {
      minCutoff: options.minCutoff ?? 1.6,
      beta: options.beta ?? 4.5,
      dCutoff: options.dCutoff ?? 1.2,
    };
    this.xFilter = new OneEuroFilter1D(resolved);
    this.yFilter = new OneEuroFilter1D(resolved);
  }

  filter(point: Point2D, timestampMs: number): Point2D {
    return {
      x: this.xFilter.filter(point.x, timestampMs),
      y: this.yFilter.filter(point.y, timestampMs),
    };
  }

  reset(): void {
    this.xFilter.reset();
    this.yFilter.reset();
  }
}
