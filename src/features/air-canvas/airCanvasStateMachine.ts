import type {
  AirCanvasMode,
  DrawingTool,
  GestureId,
  PenState,
  Point2D,
  StrokePoint,
} from '../../types/vision';
import {clamp01} from '../../utils/coordinates';
import {OneEuroFilter2D} from '../../utils/oneEuroFilter';

export interface ToolbarHoverTarget {
  id: string;
  kind: 'button' | 'slider';
}

export interface AirCanvasFrameInput {
  handDetected: boolean;
  gesture: GestureId;
  /** Angle-invariant 1-finger index-pointing signal so diagonal strokes never drop midway */
  isIndexPointing?: boolean;
  /** Angle-invariant 2-finger hover signal (index + middle extended, ring + pinky curled) */
  isTwoFingerHover?: boolean;
  /** Fingertip / 2-finger midpoint landmark already mapped into [0..1] stage coordinates */
  pointerNorm: Point2D | null;
  /** True if pointer is inside the in-camera toolbar container */
  isOverToolbar: boolean;
  /** Hovered control inside the in-camera toolbar, if any */
  hoverTarget: ToolbarHoverTarget | null;
  timestampMs: number;
}

export type AirCanvasEvent =
  | {type: 'start_stroke'; point: StrokePoint; toolOverride: DrawingTool | null}
  | {type: 'append_point'; point: StrokePoint}
  | {type: 'end_stroke'}
  | {type: 'toolbar_click'; targetId: string}
  | {type: 'slider_drag'; targetId: string; point: Point2D};

export interface AirCanvasStepResult {
  mode: AirCanvasMode;
  penState: PenState;
  filteredPointer: Point2D | null;
  activeToolOverride: DrawingTool | null;
  hoveredTargetId: string | null;
  pressedTargetId: string | null;
  /** 0..1 progress for 3-second two-finger hover loading over a button or color swatch */
  dwellProgress: number;
  events: AirCanvasEvent[];
}

export const AIR_CANVAS_DWELL_DURATION_MS = 3000;

const STATIONARY_DEADZONE = 0.002;
const MIN_SAMPLE_DIST = 0.0016;
const RESUME_REQUIRED_FRAMES = 2;
const BUTTON_COOLDOWN_MS = 450;
const MAX_STROKE_GRACE_FRAMES = 2;
const MAX_STROKE_GRACE_MS = 85;
const MAX_RESUME_JUMP_DIST = 0.065;
const MAX_SLIDER_GRACE_FRAMES = 2;

export class AirCanvasStateMachine {
  private mode: AirCanvasMode = 'TRACKING_LOST';
  private penState: PenState = 'TRACKING_LOST';
  private activeStrokeOpen = false;
  private resumeCount = 0;
  private lastAcceptedPoint: StrokePoint | null = null;
  private activeSliderId: string | null = null;
  private sliderGraceFrames = 0;
  private strokeGraceFrames = 0;
  private strokeGraceStartMs = 0;
  private lastClickAtMs = -Infinity;
  private dwellTargetId: string | null = null;
  private dwellStartMs = 0;
  private dwellFiredForTarget = false;

  private readonly filter = new OneEuroFilter2D({
    minCutoff: 1.6,
    beta: 5.5,
    dCutoff: 1.2,
  });

  getState(): {mode: AirCanvasMode; penState: PenState} {
    return {mode: this.mode, penState: this.penState};
  }

  reset(): void {
    this.mode = 'TRACKING_LOST';
    this.penState = 'TRACKING_LOST';
    this.activeStrokeOpen = false;
    this.resumeCount = 0;
    this.lastAcceptedPoint = null;
    this.activeSliderId = null;
    this.sliderGraceFrames = 0;
    this.strokeGraceFrames = 0;
    this.strokeGraceStartMs = 0;
    this.dwellTargetId = null;
    this.dwellStartMs = 0;
    this.dwellFiredForTarget = false;
    this.filter.reset();
  }

  step(input: AirCanvasFrameInput): AirCanvasStepResult {
    const events: AirCanvasEvent[] = [];

    // 1. Tracking loss or invalid coordinates
    if (
      !input.handDetected ||
      !input.pointerNorm ||
      !Number.isFinite(input.pointerNorm.x) ||
      !Number.isFinite(input.pointerNorm.y) ||
      !Number.isFinite(input.timestampMs)
    ) {
      this.activeSliderId = null;
      this.sliderGraceFrames = 0;
      this.dwellTargetId = null;
      this.dwellFiredForTarget = false;

      // Brief bounded grace for 1-2 dropped hand frames mid-stroke (no stale points emitted)
      if (this.activeStrokeOpen) {
        if (this.strokeGraceFrames === 0) {
          this.strokeGraceStartMs = input.timestampMs;
        }
        this.strokeGraceFrames += 1;
        const graceElapsed = Number.isFinite(input.timestampMs)
          ? input.timestampMs - this.strokeGraceStartMs
          : Infinity;
        if (
          this.strokeGraceFrames <= MAX_STROKE_GRACE_FRAMES &&
          graceElapsed <= MAX_STROKE_GRACE_MS
        ) {
          this.mode = 'TRACKING_LOST';
          this.penState = 'TRACKING_LOST';
          return {
            mode: this.mode,
            penState: this.penState,
            filteredPointer: null,
            activeToolOverride: null,
            hoveredTargetId: null,
            pressedTargetId: null,
            dwellProgress: 0,
            events,
          };
        }
        events.push({type: 'end_stroke'});
        this.activeStrokeOpen = false;
      }

      this.strokeGraceFrames = 0;
      this.mode = 'TRACKING_LOST';
      this.penState = 'TRACKING_LOST';
      this.resumeCount = 0;
      this.lastAcceptedPoint = null;
      this.filter.reset();
      return {
        mode: this.mode,
        penState: this.penState,
        filteredPointer: null,
        activeToolOverride: null,
        hoveredTargetId: null,
        pressedTargetId: null,
        dwellProgress: 0,
        events,
      };
    }

    const clampedRaw: Point2D = {
      x: clamp01(input.pointerNorm.x),
      y: clamp01(input.pointerNorm.y),
    };
    const filtered = this.filter.filter(clampedRaw, input.timestampMs);
    const isTwoFinger =
      input.isTwoFingerHover !== undefined
        ? input.isTwoFingerHover
        : input.gesture === 'peace';

    // 2. Active two-finger horizontal slider scrubbing (left <-> right)
    if (this.activeSliderId) {
      const stillOnSlider =
        input.hoverTarget?.kind === 'slider' &&
        input.hoverTarget.id === this.activeSliderId;

      if (isTwoFinger && stillOnSlider) {
        this.sliderGraceFrames = 0;
        this.mode = 'TOOLBAR_MODE';
        this.penState = 'SLIDER_DRAG';
        events.push({
          type: 'slider_drag',
          targetId: this.activeSliderId,
          point: filtered,
        });
        return {
          mode: this.mode,
          penState: this.penState,
          filteredPointer: filtered,
          activeToolOverride: null,
          hoveredTargetId: this.activeSliderId,
          pressedTargetId: this.activeSliderId,
          dwellProgress: 0,
          events,
        };
      }

      // Allow 1 frame pose wobble while sliding horizontally on the same track
      this.sliderGraceFrames += 1;
      if (
        stillOnSlider &&
        input.gesture !== 'open_palm' &&
        input.gesture !== 'closed_fist' &&
        this.sliderGraceFrames < MAX_SLIDER_GRACE_FRAMES
      ) {
        this.mode = 'TOOLBAR_MODE';
        this.penState = 'SLIDER_DRAG';
        events.push({
          type: 'slider_drag',
          targetId: this.activeSliderId,
          point: filtered,
        });
        return {
          mode: this.mode,
          penState: this.penState,
          filteredPointer: filtered,
          activeToolOverride: null,
          hoveredTargetId: this.activeSliderId,
          pressedTargetId: this.activeSliderId,
          dwellProgress: 0,
          events,
        };
      }

      // Disengaged slider (moved vertically away or lowered two fingers)
      this.activeSliderId = null;
      this.sliderGraceFrames = 0;
    }

    // 3. In-camera Toolbar & Two-Finger Hover Mode
    if (isTwoFinger || input.isOverToolbar) {
      if (this.activeStrokeOpen) {
        events.push({type: 'end_stroke'});
        this.activeStrokeOpen = false;
      }
      this.strokeGraceFrames = 0;
      this.lastAcceptedPoint = null;
      this.resumeCount = 0;
      this.mode = 'TOOLBAR_MODE';

      // Two-finger hover engages sliders immediately on left-right motion
      if (isTwoFinger && input.hoverTarget?.kind === 'slider') {
        this.dwellTargetId = null;
        this.dwellFiredForTarget = false;
        this.activeSliderId = input.hoverTarget.id;
        this.sliderGraceFrames = 0;
        this.penState = 'SLIDER_DRAG';
        events.push({
          type: 'slider_drag',
          targetId: this.activeSliderId,
          point: filtered,
        });
        return {
          mode: this.mode,
          penState: this.penState,
          filteredPointer: filtered,
          activeToolOverride: null,
          hoveredTargetId: this.activeSliderId,
          pressedTargetId: this.activeSliderId,
          dwellProgress: 0,
          events,
        };
      }

      // Two-finger 3-second dwell loading over any button or color swatch
      let dwellProgress = 0;
      let justTriggered = false;
      if (isTwoFinger && input.hoverTarget?.kind === 'button') {
        if (this.dwellTargetId !== input.hoverTarget.id) {
          this.dwellTargetId = input.hoverTarget.id;
          this.dwellStartMs = input.timestampMs;
          this.dwellFiredForTarget = false;
          dwellProgress = 0;
        } else if (!this.dwellFiredForTarget) {
          const elapsed = Math.max(0, input.timestampMs - this.dwellStartMs);
          dwellProgress = clamp01(elapsed / AIR_CANVAS_DWELL_DURATION_MS);
          if (
            elapsed >= AIR_CANVAS_DWELL_DURATION_MS &&
            input.timestampMs - this.lastClickAtMs >= BUTTON_COOLDOWN_MS
          ) {
            this.dwellFiredForTarget = true;
            this.lastClickAtMs = input.timestampMs;
            justTriggered = true;
            dwellProgress = 1;
            events.push({type: 'toolbar_click', targetId: input.hoverTarget.id});
          }
        }
      } else {
        this.dwellTargetId = null;
        this.dwellFiredForTarget = false;
      }

      this.penState = justTriggered ? 'TOOLBAR_PRESSED' : 'TOOLBAR_HOVER';
      return {
        mode: this.mode,
        penState: this.penState,
        filteredPointer: filtered,
        activeToolOverride: null,
        hoveredTargetId: isTwoFinger ? (input.hoverTarget?.id ?? null) : null,
        pressedTargetId:
          justTriggered && input.hoverTarget ? input.hoverTarget.id : null,
        dwellProgress,
        events,
      };
    }

    // Outside toolbar and not two-finger hover: reset dwell state
    this.dwellTargetId = null;
    this.dwellFiredForTarget = false;

    // 4. Open Palm or Closed Fist -> immediately PAUSED (pen up; closed fist NEVER activates eraser)
    if (input.gesture === 'open_palm' || input.gesture === 'closed_fist') {
      if (this.activeStrokeOpen) {
        events.push({type: 'end_stroke'});
        this.activeStrokeOpen = false;
      }
      this.strokeGraceFrames = 0;
      this.lastAcceptedPoint = null;
      this.resumeCount = 0;
      this.mode = 'PAUSED';
      this.penState = 'PAUSED';
      return {
        mode: this.mode,
        penState: this.penState,
        filteredPointer: filtered,
        activeToolOverride: null,
        hoveredTargetId: null,
        pressedTargetId: null,
        dwellProgress: 0,
        events,
      };
    }

    // 5. 1-Finger Index Drawing Pose (360-degree angle tolerant; closed fist & 2-finger hover never draw)
    const isCardinalPointing =
      input.gesture === 'pointing_up' ||
      input.gesture === 'pointing_down' ||
      input.gesture === 'pointing_left' ||
      input.gesture === 'pointing_right';
    const isIndexDrawPose =
      input.isIndexPointing !== undefined ? input.isIndexPointing : isCardinalPointing;

    if (!isIndexDrawPose) {
      // Bounded short grace for 1-2 frame motion-blur/pose transition hiccup during active stroke
      if (this.activeStrokeOpen) {
        if (this.strokeGraceFrames === 0) {
          this.strokeGraceStartMs = input.timestampMs;
        }
        this.strokeGraceFrames += 1;
        const graceElapsed = input.timestampMs - this.strokeGraceStartMs;
        if (
          this.strokeGraceFrames <= MAX_STROKE_GRACE_FRAMES &&
          graceElapsed <= MAX_STROKE_GRACE_MS
        ) {
          this.mode = 'PAUSED';
          this.penState = 'PAUSED';
          return {
            mode: this.mode,
            penState: this.penState,
            filteredPointer: filtered,
            activeToolOverride: null,
            hoveredTargetId: null,
            pressedTargetId: null,
            dwellProgress: 0,
            events,
          };
        }
        events.push({type: 'end_stroke'});
        this.activeStrokeOpen = false;
      }

      this.strokeGraceFrames = 0;
      this.lastAcceptedPoint = null;
      this.resumeCount = 0;
      this.mode = 'PAUSED';
      this.penState = 'PAUSED';
      return {
        mode: this.mode,
        penState: this.penState,
        filteredPointer: filtered,
        activeToolOverride: null,
        hoveredTargetId: null,
        pressedTargetId: null,
        dwellProgress: 0,
        events,
      };
    }

    this.mode = 'DRAW_MODE';

    // If recovering from a bounded grace gap, verify spatial continuity so we NEVER bridge distant positions
    if (this.activeStrokeOpen && this.strokeGraceFrames > 0 && this.lastAcceptedPoint) {
      this.strokeGraceFrames = 0;
      const resumeJump = Math.hypot(
        filtered.x - this.lastAcceptedPoint.x,
        filtered.y - this.lastAcceptedPoint.y,
      );
      if (resumeJump > MAX_RESUME_JUMP_DIST) {
        events.push({type: 'end_stroke'});
        this.activeStrokeOpen = false;
        this.lastAcceptedPoint = null;
        this.resumeCount = 1;
        this.penState = 'RESUMING';
        return {
          mode: this.mode,
          penState: this.penState,
          filteredPointer: filtered,
          activeToolOverride: null,
          hoveredTargetId: null,
          pressedTargetId: null,
          dwellProgress: 0,
          events,
        };
      }
    }
    this.strokeGraceFrames = 0;

    // Stabilization gate after pause / toolbar exit / tracking loss (prevents stray bridge lines)
    if (!this.activeStrokeOpen) {
      this.resumeCount += 1;
      if (this.resumeCount < RESUME_REQUIRED_FRAMES) {
        this.penState = 'RESUMING';
        return {
          mode: this.mode,
          penState: this.penState,
          filteredPointer: filtered,
          activeToolOverride: null,
          hoveredTargetId: null,
          pressedTargetId: null,
          dwellProgress: 0,
          events,
        };
      }

      const startPoint: StrokePoint = {
        x: filtered.x,
        y: filtered.y,
        timestamp: input.timestampMs,
        velocity: 0,
      };
      this.activeStrokeOpen = true;
      this.lastAcceptedPoint = startPoint;
      this.penState = 'DRAWING';
      events.push({type: 'start_stroke', point: startPoint, toolOverride: null});
      return {
        mode: this.mode,
        penState: this.penState,
        filteredPointer: filtered,
        activeToolOverride: null,
        hoveredTargetId: null,
        pressedTargetId: null,
        dwellProgress: 0,
        events,
      };
    }

    // Active stroke: stationary deadzone & distance sampling
    const prev = this.lastAcceptedPoint!;
    const dist = Math.hypot(filtered.x - prev.x, filtered.y - prev.y);
    const dtSec = Math.max(0.001, (input.timestampMs - prev.timestamp) / 1000);
    const velocity = dist / dtSec;

    if (dist < STATIONARY_DEADZONE) {
      this.penState = 'STATIONARY';
      return {
        mode: this.mode,
        penState: this.penState,
        filteredPointer: filtered,
        activeToolOverride: null,
        hoveredTargetId: null,
        pressedTargetId: null,
        dwellProgress: 0,
        events,
      };
    }

    if (dist >= MIN_SAMPLE_DIST) {
      const nextPoint: StrokePoint = {
        x: filtered.x,
        y: filtered.y,
        timestamp: input.timestampMs,
        velocity,
      };
      this.lastAcceptedPoint = nextPoint;
      this.penState = 'DRAWING';
      events.push({type: 'append_point', point: nextPoint});
    }

    return {
      mode: this.mode,
      penState: this.penState,
      filteredPointer: filtered,
      activeToolOverride: null,
      hoveredTargetId: null,
      pressedTargetId: null,
      dwellProgress: 0,
      events,
    };
  }
}
