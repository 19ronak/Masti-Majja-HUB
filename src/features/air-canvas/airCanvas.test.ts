import {describe, expect, it, vi} from 'vitest';
import type {DrawingStroke, StrokePoint} from '../../types/vision';
import {AirCanvasStateMachine} from './airCanvasStateMachine';
import {
  StrokeHistoryManager,
  exportArtworkToPngDataUrl,
  renderStrokesToContext,
} from './canvasEngine';

function pt(x: number, y: number, timestamp: number): StrokePoint {
  return {x, y, timestamp, velocity: 0};
}

describe('AirCanvasStateMachine (in-camera finger toolbar)', () => {
  it('traces figure-eight curves continuously without breaking', () => {
    const sm = new AirCanvasStateMachine();
    const history = new StrokeHistoryManager();

    for (let i = 0; i < 60; i += 1) {
      const t = (i / 60) * Math.PI * 2;
      const x = 0.5 + 0.2 * Math.sin(t);
      const y = 0.4 + 0.12 * Math.sin(2 * t);
      const out = sm.step({
        handDetected: true,
        gesture: 'pointing_up',
        pointerNorm: {x, y},
        isOverToolbar: false,
        hoverTarget: null,
        timestampMs: 100 + i * 16,
      });

      for (const ev of out.events) {
        if (ev.type === 'start_stroke') {
          history.startStroke('brush', '#d96b43', 6, ev.point);
        } else if (ev.type === 'append_point') {
          history.appendPoint(ev.point);
        } else if (ev.type === 'end_stroke') {
          history.commitActiveStroke();
        }
      }
    }

    expect(history.getActiveStroke()).not.toBeNull();
    expect(history.getActiveStroke()!.points.length).toBeGreaterThan(30);
  });

  it('suppresses stationary fingertip jitter', () => {
    const sm = new AirCanvasStateMachine();
    sm.step({
      handDetected: true,
      gesture: 'pointing_up',
      pointerNorm: {x: 0.5, y: 0.4},
      isOverToolbar: false,
      hoverTarget: null,
      timestampMs: 100,
    });
    const started = sm.step({
      handDetected: true,
      gesture: 'pointing_up',
      pointerNorm: {x: 0.5, y: 0.4},
      isOverToolbar: false,
      hoverTarget: null,
      timestampMs: 116,
    });
    expect(started.penState).toBe('DRAWING');

    const jitter = sm.step({
      handDetected: true,
      gesture: 'pointing_up',
      pointerNorm: {x: 0.5005, y: 0.4005},
      isOverToolbar: false,
      hoverTarget: null,
      timestampMs: 132,
    });
    expect(jitter.penState).toBe('STATIONARY');
    expect(jitter.events).toHaveLength(0);
  });

  it('hovers 2 fingers for 3 seconds over toolbar options and color swatches to select without drawing or repeating', () => {
    const sm = new AirCanvasStateMachine();
    // Start drawing 1-finger at (0.3, 0.3)
    sm.step({handDetected: true, gesture: 'pointing_up', isIndexPointing: true, pointerNorm: {x: 0.3, y: 0.3}, isOverToolbar: false, hoverTarget: null, timestampMs: 10});
    const s1 = sm.step({handDetected: true, gesture: 'pointing_up', isIndexPointing: true, pointerNorm: {x: 0.3, y: 0.3}, isOverToolbar: false, hoverTarget: null, timestampMs: 26});
    expect(s1.penState).toBe('DRAWING');

    // Switch to 2 fingers over Color button -> ends active stroke immediately, starts 3s dwell at 0
    const hoverStart = sm.step({
      handDetected: true,
      gesture: 'peace',
      isTwoFingerHover: true,
      pointerNorm: {x: 0.25, y: 0.06},
      isOverToolbar: true,
      hoverTarget: {id: 'open-palette', kind: 'button'},
      timestampMs: 1000,
    });
    expect(hoverStart.mode).toBe('TOOLBAR_MODE');
    expect(hoverStart.dwellProgress).toBe(0);
    expect(hoverStart.events).toEqual([{type: 'end_stroke'}]);

    // At 1.5s -> 50% progress, not yet clicked
    const hoverHalf = sm.step({
      handDetected: true,
      gesture: 'peace',
      isTwoFingerHover: true,
      pointerNorm: {x: 0.25, y: 0.06},
      isOverToolbar: true,
      hoverTarget: {id: 'open-palette', kind: 'button'},
      timestampMs: 2500,
    });
    expect(hoverHalf.dwellProgress).toBeCloseTo(0.5, 2);
    expect(hoverHalf.events).toHaveLength(0);

    // At 3.0s -> clicks open-palette once
    const hoverOpen = sm.step({
      handDetected: true,
      gesture: 'peace',
      isTwoFingerHover: true,
      pointerNorm: {x: 0.25, y: 0.06},
      isOverToolbar: true,
      hoverTarget: {id: 'open-palette', kind: 'button'},
      timestampMs: 4000,
    });
    expect(hoverOpen.dwellProgress).toBe(1);
    expect(hoverOpen.events).toEqual([{type: 'toolbar_click', targetId: 'open-palette'}]);

    // Holding longer on same button does NOT re-trigger
    const holdAfter = sm.step({
      handDetected: true,
      gesture: 'peace',
      isTwoFingerHover: true,
      pointerNorm: {x: 0.25, y: 0.06},
      isOverToolbar: true,
      hoverTarget: {id: 'open-palette', kind: 'button'},
      timestampMs: 4600,
    });
    expect(holdAfter.events).toHaveLength(0);

    // Move 2 fingers onto a color swatch -> starts fresh 3s dwell for color selection
    const swatch0 = sm.step({
      handDetected: true,
      gesture: 'peace',
      isTwoFingerHover: true,
      pointerNorm: {x: 0.45, y: 0.22},
      isOverToolbar: true,
      hoverTarget: {id: 'color-teal', kind: 'button'},
      timestampMs: 5000,
    });
    expect(swatch0.dwellProgress).toBe(0);

    const swatchDone = sm.step({
      handDetected: true,
      gesture: 'peace',
      isTwoFingerHover: true,
      pointerNorm: {x: 0.45, y: 0.22},
      isOverToolbar: true,
      hoverTarget: {id: 'color-teal', kind: 'button'},
      timestampMs: 8000,
    });
    expect(swatchDone.events).toEqual([{type: 'toolbar_click', targetId: 'color-teal'}]);

    // Exit to 1-finger pointing -> enters RESUMING first, then starts new stroke without bridging
    const exiting = sm.step({
      handDetected: true,
      gesture: 'pointing_up',
      isIndexPointing: true,
      isTwoFingerHover: false,
      pointerNorm: {x: 0.7, y: 0.4},
      isOverToolbar: false,
      hoverTarget: null,
      timestampMs: 8100,
    });
    expect(exiting.penState).toBe('RESUMING');
    expect(exiting.events).toHaveLength(0);

    const resumed = sm.step({
      handDetected: true,
      gesture: 'pointing_up',
      isIndexPointing: true,
      isTwoFingerHover: false,
      pointerNorm: {x: 0.72, y: 0.4},
      isOverToolbar: false,
      hoverTarget: null,
      timestampMs: 8120,
    });
    expect(resumed.penState).toBe('DRAWING');
    expect(resumed.events[0].type).toBe('start_stroke');
  });

  it('slides brush & eraser sliders left-right with 2 fingers and cancels cleanly on exit or tracking loss', () => {
    const sm = new AirCanvasStateMachine();
    const dragLeft = sm.step({
      handDetected: true,
      gesture: 'peace',
      isTwoFingerHover: true,
      pointerNorm: {x: 0.3, y: 0.08},
      isOverToolbar: true,
      hoverTarget: {id: 'slider-brush', kind: 'slider'},
      timestampMs: 100,
    });
    expect(dragLeft.penState).toBe('SLIDER_DRAG');
    expect(dragLeft.events[0]).toMatchObject({type: 'slider_drag', targetId: 'slider-brush'});

    const dragRight = sm.step({
      handDetected: true,
      gesture: 'peace',
      isTwoFingerHover: true,
      pointerNorm: {x: 0.55, y: 0.08},
      isOverToolbar: true,
      hoverTarget: {id: 'slider-brush', kind: 'slider'},
      timestampMs: 120,
    });
    expect(dragRight.penState).toBe('SLIDER_DRAG');
    expect(dragRight.events[0]).toMatchObject({type: 'slider_drag', targetId: 'slider-brush'});

    // Tracking loss cancels slider drag immediately
    const lost = sm.step({
      handDetected: false,
      gesture: 'unknown',
      pointerNorm: null,
      isOverToolbar: false,
      hoverTarget: null,
      timestampMs: 140,
    });
    expect(lost.mode).toBe('TRACKING_LOST');
    expect(lost.penState).toBe('TRACKING_LOST');
  });

  it('does not click buttons when hovering 1 finger over toolbar', () => {
    const sm = new AirCanvasStateMachine();
    const out = sm.step({
      handDetected: true,
      gesture: 'pointing_up',
      isIndexPointing: true,
      isTwoFingerHover: false,
      pointerNorm: {x: 0.2, y: 0.06},
      isOverToolbar: true,
      hoverTarget: {id: 'undo', kind: 'button'},
      timestampMs: 5000,
    });
    expect(out.mode).toBe('TOOLBAR_MODE');
    expect(out.dwellProgress).toBe(0);
    expect(out.events).toHaveLength(0);
  });

  it('never activates temporary eraser on closed_fist and preserves diagonal strokes without breaking', () => {
    const sm = new AirCanvasStateMachine();
    // Closed fist must pause, never activate eraser
    const fist = sm.step({
      handDetected: true,
      gesture: 'closed_fist',
      isIndexPointing: false,
      pointerNorm: {x: 0.5, y: 0.5},
      isOverToolbar: false,
      hoverTarget: null,
      timestampMs: 100,
    });
    expect(fist.mode).toBe('PAUSED');
    expect(fist.activeToolOverride).toBeNull();
    expect(fist.events).toHaveLength(0);

    // Diagonal index pointing (rawGesture 'unknown' with isIndexPointing=true) draws continuously
    sm.step({
      handDetected: true,
      gesture: 'pointing_up',
      isIndexPointing: true,
      pointerNorm: {x: 0.3, y: 0.3},
      isOverToolbar: false,
      hoverTarget: null,
      timestampMs: 120,
    });
    const start = sm.step({
      handDetected: true,
      gesture: 'unknown',
      isIndexPointing: true,
      pointerNorm: {x: 0.32, y: 0.32},
      isOverToolbar: false,
      hoverTarget: null,
      timestampMs: 136,
    });
    expect(start.penState).toBe('DRAWING');
    expect(start.events[0]).toMatchObject({type: 'start_stroke', toolOverride: null});

    const diagMove = sm.step({
      handDetected: true,
      gesture: 'unknown',
      isIndexPointing: true,
      pointerNorm: {x: 0.36, y: 0.36},
      isOverToolbar: false,
      hoverTarget: null,
      timestampMs: 152,
    });
    expect(diagMove.penState).toBe('DRAWING');
    expect(diagMove.events[0]).toMatchObject({type: 'append_point'});
  });

  it('bridges 1-frame micro-hiccup when close, but ends stroke without bridging across large spatial jumps or sustained loss', () => {
    const sm = new AirCanvasStateMachine();
    sm.step({handDetected: true, gesture: 'pointing_up', pointerNorm: {x: 0.3, y: 0.3}, isOverToolbar: false, hoverTarget: null, timestampMs: 100});
    sm.step({handDetected: true, gesture: 'pointing_up', pointerNorm: {x: 0.31, y: 0.31}, isOverToolbar: false, hoverTarget: null, timestampMs: 116});

    // 1-frame drop -> grace, no end_stroke yet
    const drop1 = sm.step({handDetected: false, gesture: 'unknown', pointerNorm: null, isOverToolbar: false, hoverTarget: null, timestampMs: 132});
    expect(drop1.events).toHaveLength(0);

    // Close recovery -> seamlessly appends without ending stroke
    const closeRecover = sm.step({handDetected: true, gesture: 'pointing_up', pointerNorm: {x: 0.325, y: 0.32}, isOverToolbar: false, hoverTarget: null, timestampMs: 148});
    expect(closeRecover.penState).toBe('DRAWING');
    expect(closeRecover.events.some((e) => e.type === 'end_stroke')).toBe(false);

    // Another 1-frame drop followed by far teleport -> MUST end stroke cleanly without bridging
    sm.step({handDetected: false, gesture: 'unknown', pointerNorm: null, isOverToolbar: false, hoverTarget: null, timestampMs: 164});
    const farJump = sm.step({handDetected: true, gesture: 'pointing_up', pointerNorm: {x: 0.85, y: 0.75}, isOverToolbar: false, hoverTarget: null, timestampMs: 180});
    expect(farJump.events).toEqual([{type: 'end_stroke'}]);
    expect(farJump.penState).toBe('RESUMING');
  });

  it('debounces single-frame pose jitter during 2-finger slider sliding without aborting', () => {
    const sm = new AirCanvasStateMachine();
    sm.step({handDetected: true, gesture: 'peace', isTwoFingerHover: true, pointerNorm: {x: 0.4, y: 0.08}, isOverToolbar: true, hoverTarget: {id: 'slider-eraser', kind: 'slider'}, timestampMs: 100});
    const blip = sm.step({handDetected: true, gesture: 'unknown', isTwoFingerHover: false, pointerNorm: {x: 0.45, y: 0.08}, isOverToolbar: true, hoverTarget: {id: 'slider-eraser', kind: 'slider'}, timestampMs: 116});
    expect(blip.penState).toBe('SLIDER_DRAG');

    const release2 = sm.step({handDetected: true, gesture: 'unknown', isTwoFingerHover: false, pointerNorm: {x: 0.45, y: 0.08}, isOverToolbar: true, hoverTarget: {id: 'slider-eraser', kind: 'slider'}, timestampMs: 132});
    expect(release2.penState).toBe('TOOLBAR_HOVER');
  });
});

describe('StrokeHistoryManager & Canvas Engine', () => {
  it('preserves stroke properties independently and supports undo/redo/clear', () => {
    const history = new StrokeHistoryManager();
    history.startStroke('brush', '#d96b43', 8, pt(0.1, 0.1, 1));
    history.appendPoint(pt(0.2, 0.2, 2));
    history.commitActiveStroke();

    history.startStroke('eraser', '#000000', 24, pt(0.15, 0.15, 3));
    history.appendPoint(pt(0.25, 0.25, 4));
    history.commitActiveStroke();

    expect(history.getCommittedStrokes()).toHaveLength(2);
    expect(history.undo()).toBe(true);
    expect(history.getCommittedStrokes()).toHaveLength(1);
    expect(history.redo()).toBe(true);
    expect(history.getCommittedStrokes()).toHaveLength(2);
    history.clear();
    expect(history.getCommittedStrokes()).toHaveLength(0);
  });

  it('renders proportional strokes and destination-out erasing', () => {
    const ops: string[] = [];
    const widths: number[] = [];
    const mockCtx = {
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(() => {
        ops.push(mockCtx.globalCompositeOperation);
        widths.push(mockCtx.lineWidth);
      }),
      globalCompositeOperation: 'source-over',
      strokeStyle: '#000',
      fillStyle: '#000',
      lineWidth: 1,
      lineCap: 'round',
      lineJoin: 'round',
    } as unknown as CanvasRenderingContext2D;

    const strokes: DrawingStroke[] = [
      {
        id: 's1',
        tool: 'brush',
        color: '#d96b43',
        size: 10,
        points: [pt(0.1, 0.1, 1), pt(0.2, 0.2, 2), pt(0.3, 0.25, 3)],
      },
      {
        id: 's2',
        tool: 'eraser',
        color: '#000000',
        size: 20,
        points: [pt(0.1, 0.1, 4), pt(0.2, 0.2, 5)],
      },
    ];

    renderStrokesToContext(mockCtx, 1000, 600, strokes);
    renderStrokesToContext(mockCtx, 500, 300, strokes);

    expect(ops).toEqual(['source-over', 'destination-out', 'source-over', 'destination-out']);
    expect(widths[0]).toBeCloseTo(10, 1);
    expect(widths[2]).toBeCloseTo(5, 1);
  });

  it('exports clean PNG data URL', () => {
    const fakeCtx = {
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      stroke: vi.fn(),
    };
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: () => fakeCtx,
          toDataURL: () => 'data:image/png;base64,MOCK',
        } as unknown as HTMLCanvasElement;
      }
      return origCreate(tag);
    });

    const url = exportArtworkToPngDataUrl([], {
      width: 800,
      height: 500,
      background: 'dark',
    });
    expect(url).toBe('data:image/png;base64,MOCK');
    vi.restoreAllMocks();
  });
});
