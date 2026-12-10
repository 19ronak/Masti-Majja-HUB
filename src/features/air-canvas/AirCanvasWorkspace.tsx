import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Eraser,
  Maximize2,
  Minimize2,
  Paintbrush,
  Palette,
  Redo2,
  Trash2,
  Undo2,
  VideoOff,
  X,
} from 'lucide-react';
import {useCamera} from '../../app/providers/CameraProvider';
import {useSettings} from '../../app/providers/SettingsProvider';
import {CameraStateOverlay} from '../../components/camera/CameraStateOverlay';
import {PerformancePanel} from '../../components/feedback/PerformancePanel';
import {PerformanceTracker} from '../../services/performance/performanceTracker';
import {FrameScheduler} from '../../services/vision/frameScheduler';
import {
  GESTURE_LABELS,
  GestureStabilizer,
  classifyHandPose,
} from '../../services/vision/gestureClassifier';
import {visionModelService} from '../../services/vision/visionModelService';
import type {
  AirCanvasMode,
  DrawingTool,
  GestureId,
  HandednessLabel,
  ModelLoadState,
  NormalizedLandmark3D,
  PenState,
  PerformanceMetrics,
  Point2D,
} from '../../types/vision';
import {clamp01, mapLandmarkToNormalizedCanvas} from '../../utils/coordinates';
import {drawHandSkeleton} from '../gesture-lab/handOverlay';
import {
  AirCanvasStateMachine,
  type ToolbarHoverTarget,
} from './airCanvasStateMachine';
import {
  StrokeHistoryManager,
  exportArtworkToPngDataUrl,
  renderStrokesToContext,
} from './canvasEngine';

export interface PaletteSwatch {
  id: string;
  name: string;
  hex: string;
}

export const AIR_CANVAS_PALETTE: ReadonlyArray<PaletteSwatch> = [
  // Row 1: Neutrals & Earths
  {id: 'black', name: 'Black', hex: '#000000'},
  {id: 'dark-grey', name: 'Dark Grey', hex: '#374151'},
  {id: 'grey', name: 'Grey', hex: '#6B7280'},
  {id: 'light-grey', name: 'Light Grey', hex: '#D1D5DB'},
  {id: 'white', name: 'White', hex: '#FFFFFF'},
  {id: 'beige', name: 'Beige', hex: '#E8DCC4'},
  {id: 'brown', name: 'Brown', hex: '#8B5A2B'},
  {id: 'dark-brown', name: 'Dark Brown', hex: '#4A2C11'},
  // Row 2: Reds, Oranges, Golds & Yellows
  {id: 'dark-red', name: 'Dark Red', hex: '#8B0000'},
  {id: 'red', name: 'Red', hex: '#EF4444'},
  {id: 'coral', name: 'Coral', hex: '#FF6F61'},
  {id: 'peach', name: 'Peach', hex: '#FDBA74'},
  {id: 'orange', name: 'Orange', hex: '#F97316'},
  {id: 'gold', name: 'Gold', hex: '#D4AF37'},
  {id: 'yellow', name: 'Yellow', hex: '#FACC15'},
  {id: 'lime', name: 'Lime', hex: '#84CC16'},
  // Row 3: Greens, Teals & Blues
  {id: 'dark-green', name: 'Dark Green', hex: '#14532D'},
  {id: 'green', name: 'Green', hex: '#22C55E'},
  {id: 'mint', name: 'Mint', hex: '#6EE7B7'},
  {id: 'teal', name: 'Teal', hex: '#0D9488'},
  {id: 'turquoise', name: 'Turquoise', hex: '#2DD4BF'},
  {id: 'cyan', name: 'Cyan', hex: '#06B6D4'},
  {id: 'light-blue', name: 'Light Blue', hex: '#7DD3FC'},
  {id: 'blue', name: 'Blue', hex: '#2563EB'},
  // Row 4: Navy, Purples & Pinks
  {id: 'dark-blue', name: 'Dark Blue', hex: '#1E40AF'},
  {id: 'navy', name: 'Navy', hex: '#1E1B4B'},
  {id: 'purple', name: 'Purple', hex: '#9333EA'},
  {id: 'violet', name: 'Violet', hex: '#7C3AED'},
  {id: 'lavender', name: 'Lavender', hex: '#C4B5FD'},
  {id: 'pink', name: 'Pink', hex: '#F9A8D4'},
  {id: 'hot-pink', name: 'Hot Pink', hex: '#EC4899'},
  {id: 'magenta', name: 'Magenta', hex: '#D946EF'},
];

interface AirCanvasWorkspaceProps {
  onExitWorkspace: () => void;
}

export function AirCanvasWorkspace({onExitWorkspace}: AirCanvasWorkspaceProps) {
  const {camera, startCamera, stopCamera} = useCamera();
  const {settings} = useSettings();

  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const brushSliderRef = useRef<HTMLDivElement | null>(null);
  const eraserSliderRef = useRef<HTMLDivElement | null>(null);

  const perfRef = useRef(new PerformanceTracker());
  const stabilizerRef = useRef(new GestureStabilizer(settings.handSensitivity));
  const stateMachineRef = useRef(new AirCanvasStateMachine());
  const historyRef = useRef(new StrokeHistoryManager());
  const pointerDrawingActiveRef = useRef(false);
  const activeMouseSliderRef = useRef<'brush' | 'eraser' | null>(null);
  const pressedTargetIdRef = useRef<string | null>(null);
  const lastUiSyncRef = useRef(0);

  const [tool, setTool] = useState<DrawingTool>('brush');
  const [color, setColor] = useState<string>('#E5A032');
  const [brushSize, setBrushSize] = useState<number>(settings.defaultBrushSize);
  const [eraserSize, setEraserSize] = useState<number>(settings.defaultEraserSize);
  const [exportBg, setExportBg] = useState<'dark' | 'light' | 'transparent'>('dark');

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [toolbarCollapsed, setToolbarCollapsed] = useState(false);

  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [strokeCount, setStrokeCount] = useState(0);
  const [confirmClear, setConfirmClear] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [canvasError, setCanvasError] = useState<string | null>(null);

  const [hoveredTargetId, setHoveredTargetId] = useState<string | null>(null);
  const [pressedTargetId, setPressedTargetId] = useState<string | null>(null);
  const [dwellProgress, setDwellProgress] = useState(0);

  const [modelState, setModelState] = useState<ModelLoadState>({
    status: 'idle',
    source: null,
    error: null,
    loadDurationMs: null,
  });
  const [airMode, setAirMode] = useState<AirCanvasMode>('TRACKING_LOST');
  const [penState, setPenState] = useState<PenState>('TRACKING_LOST');
  const [currentGesture, setCurrentGesture] = useState<GestureId>('unknown');
  const [metrics, setMetrics] = useState<PerformanceMetrics>(() =>
    perfRef.current.getMetrics(),
  );

  // Synchronous ref + React state setters so strokes never read stale color/width
  const toolConfigRef = useRef({tool, color, brushSize, eraserSize});
  useEffect(() => {
    toolConfigRef.current = {tool, color, brushSize, eraserSize};
  }, [tool, color, brushSize, eraserSize]);

  const selectTool = useCallback((nextTool: DrawingTool) => {
    toolConfigRef.current = {...toolConfigRef.current, tool: nextTool};
    setTool(nextTool);
  }, []);

  const selectColor = useCallback((nextHex: string, closeDrawer = false) => {
    toolConfigRef.current = {
      ...toolConfigRef.current,
      color: nextHex,
      tool: 'brush',
    };
    setColor(nextHex);
    setTool('brush');
    if (closeDrawer) {
      setPaletteOpen(false);
    }
  }, []);

  const updateBrushSize = useCallback((nextSize: number) => {
    const clamped = Math.max(2, Math.min(48, Math.round(nextSize)));
    toolConfigRef.current = {...toolConfigRef.current, brushSize: clamped};
    setBrushSize(clamped);
  }, []);

  const updateEraserSize = useCallback((nextSize: number) => {
    const clamped = Math.max(6, Math.min(80, Math.round(nextSize)));
    toolConfigRef.current = {...toolConfigRef.current, eraserSize: clamped};
    setEraserSize(clamped);
  }, []);

  useEffect(() => {
    stabilizerRef.current.setSensitivity(settings.handSensitivity);
  }, [settings.handSensitivity]);

  const syncHistoryFlags = useCallback(() => {
    const h = historyRef.current;
    setCanUndo(h.canUndo());
    setCanRedo(h.canRedo());
    setStrokeCount(h.getCommittedStrokes().length);
  }, []);

  const redrawArtwork = useCallback(() => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setCanvasError('Unable to initialize 2D drawing context in this browser.');
      return;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = canvas.width / dpr;
    const cssH = canvas.height / dpr;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderStrokesToContext(
      ctx,
      cssW,
      cssH,
      historyRef.current.getAllRenderableStrokes(),
    );
    ctx.restore();
  }, []);

  // Resize both drawing and overlay canvases cleanly while preserving artwork
  useEffect(() => {
    const stage = stageRef.current;
    const drawCanvas = drawCanvasRef.current;
    const overlayCanvas = overlayCanvasRef.current;
    if (!stage || !drawCanvas || !overlayCanvas) return;

    const syncSizes = () => {
      const rect = stage.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));

      if (drawCanvas.width !== targetW || drawCanvas.height !== targetH) {
        drawCanvas.width = targetW;
        drawCanvas.height = targetH;
      }
      if (overlayCanvas.width !== targetW || overlayCanvas.height !== targetH) {
        overlayCanvas.width = targetW;
        overlayCanvas.height = targetH;
      }
      redrawArtwork();
    };

    syncSizes();
    const observer = new ResizeObserver(syncSizes);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [redrawArtwork]);

  // Attach camera stream
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (camera.status === 'active' && camera.stream) {
      if (video.srcObject !== camera.stream) {
        video.srcObject = camera.stream;
        void video.play().catch(() => undefined);
      }
    } else {
      video.srcObject = null;
      if (historyRef.current.getActiveStroke()) {
        historyRef.current.commitActiveStroke();
        syncHistoryFlags();
        redrawArtwork();
      }
      stateMachineRef.current.reset();
      stabilizerRef.current.reset();
      pressedTargetIdRef.current = null;
      setAirMode('TRACKING_LOST');
      setPenState('TRACKING_LOST');
      setCurrentGesture('unknown');
      setHoveredTargetId(null);
      setPressedTargetId(null);
      setDwellProgress(0);
      const ov = overlayCanvasRef.current;
      if (ov) {
        ov.getContext('2d')?.clearRect(0, 0, ov.width, ov.height);
      }
    }
  }, [camera.status, camera.stream, redrawArtwork, syncHistoryFlags]);

  const loadHandModel = useCallback(async () => {
    try {
      await visionModelService.acquireHandLandmarker(1, (next) => {
        setModelState(next);
        if (next.loadDurationMs !== null) {
          perfRef.current.setModelLoadDuration(next.loadDurationMs);
        }
      });
    } catch {
      // Handled via modelState error UI
    }
  }, []);

  useEffect(() => {
    if (camera.status === 'active' && modelState.status === 'idle') {
      void loadHandModel();
    }
  }, [camera.status, modelState.status, loadHandModel]);

  // Actions
  const handleUndo = useCallback(() => {
    if (historyRef.current.undo()) {
      syncHistoryFlags();
      redrawArtwork();
    }
  }, [redrawArtwork, syncHistoryFlags]);

  const handleRedo = useCallback(() => {
    if (historyRef.current.redo()) {
      syncHistoryFlags();
      redrawArtwork();
    }
  }, [redrawArtwork, syncHistoryFlags]);

  const handleClearConfirmed = useCallback(() => {
    historyRef.current.clear();
    setConfirmClear(false);
    syncHistoryFlags();
    redrawArtwork();
    setStatusNotice('Canvas cleared.');
  }, [redrawArtwork, syncHistoryFlags]);

  const handleExport = useCallback(() => {
    const stage = stageRef.current;
    const width = stage ? Math.max(800, Math.round(stage.clientWidth * 2)) : 1600;
    const height = stage ? Math.max(500, Math.round(stage.clientHeight * 2)) : 1000;

    const url = exportArtworkToPngDataUrl(historyRef.current.getAllRenderableStrokes(), {
      width,
      height,
      background: exportBg,
    });
    if (!url) {
      setCanvasError('Export failed: unable to generate PNG output.');
      return;
    }

    const link = document.createElement('a');
    link.href = url;
    link.download = `masti-majja-hub-air-canvas-${Date.now()}.png`;
    link.click();
    setStatusNotice('Exported artwork PNG (overlays excluded).');
  }, [exportBg]);

  const cycleExportBg = useCallback(() => {
    setExportBg((prev) =>
      prev === 'dark' ? 'light' : prev === 'light' ? 'transparent' : 'dark',
    );
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = stageWrapRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      void el.requestFullscreen?.().catch(() => undefined);
    } else {
      void document.exitFullscreen?.().catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (!statusNotice) return;
    const id = window.setTimeout(() => setStatusNotice(null), 2600);
    return () => window.clearTimeout(id);
  }, [statusNotice]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (
        (mod && e.key.toLowerCase() === 'z' && e.shiftKey) ||
        (mod && e.key.toLowerCase() === 'y')
      ) {
        e.preventDefault();
        handleRedo();
      } else if (!mod && e.key.toLowerCase() === 'b') {
        selectTool('brush');
      } else if (!mod && e.key.toLowerCase() === 'e') {
        selectTool('eraser');
      } else if (!mod && e.key === '[') {
        if (toolConfigRef.current.tool === 'brush') {
          updateBrushSize(toolConfigRef.current.brushSize - 2);
        } else {
          updateEraserSize(toolConfigRef.current.eraserSize - 4);
        }
      } else if (!mod && e.key === ']') {
        if (toolConfigRef.current.tool === 'brush') {
          updateBrushSize(toolConfigRef.current.brushSize + 2);
        } else {
          updateEraserSize(toolConfigRef.current.eraserSize + 4);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRedo, handleUndo, selectTool, updateBrushSize, updateEraserSize]);

  // Two-finger hover DOM hit-testing inside the stage with sticky horizontal band for active slider
  const hitTestToolbar = useCallback(
    (
      pointerNorm: Point2D | null,
    ): {isOverToolbar: boolean; hoverTarget: ToolbarHoverTarget | null} => {
      const stage = stageRef.current;
      if (!stage || !pointerNorm) {
        return {isOverToolbar: false, hoverTarget: null};
      }
      const stageRect = stage.getBoundingClientRect();
      const clientX = stageRect.left + pointerNorm.x * stageRect.width;
      const clientY = stageRect.top + pointerNorm.y * stageRect.height;

      // Keep locked to active slider across full horizontal sweep as long as 2 fingers stay near that row
      const activeTargetId = pressedTargetIdRef.current;
      if (
        activeTargetId === 'slider-brush' ||
        activeTargetId === 'slider-eraser'
      ) {
        const activeSliderEl = stage.querySelector<HTMLElement>(
          `[data-air-slider="${activeTargetId}"]`,
        );
        if (activeSliderEl) {
          const r = activeSliderEl.getBoundingClientRect();
          if (
            clientX >= r.left - 72 &&
            clientX <= r.right + 72 &&
            clientY >= r.top - 28 &&
            clientY <= r.bottom + 28
          ) {
            return {
              isOverToolbar: true,
              hoverTarget: {id: activeTargetId, kind: 'slider'},
            };
          }
        }
      }

      const panels = stage.querySelectorAll<HTMLElement>('[data-air-panel]');
      let isOverToolbar = false;
      panels.forEach((panel) => {
        const r = panel.getBoundingClientRect();
        if (
          clientX >= r.left - 8 &&
          clientX <= r.right + 8 &&
          clientY >= r.top - 8 &&
          clientY <= r.bottom + 8
        ) {
          isOverToolbar = true;
        }
      });

      // Check sliders first (generous grab box so hovering 2 fingers onto track engages smoothly)
      const sliders = stage.querySelectorAll<HTMLElement>('[data-air-slider]');
      for (const el of sliders) {
        const r = el.getBoundingClientRect();
        if (
          clientX >= r.left - 12 &&
          clientX <= r.right + 12 &&
          clientY >= r.top - 14 &&
          clientY <= r.bottom + 14
        ) {
          return {
            isOverToolbar: true,
            hoverTarget: {id: el.dataset.airSlider!, kind: 'slider'},
          };
        }
      }

      // Check selectable buttons & color swatches
      const buttons = stage.querySelectorAll<HTMLElement>('[data-air-button]');
      for (const btn of buttons) {
        if ((btn as HTMLButtonElement).disabled) continue;
        const id = btn.dataset.airButton!;
        const pad = 4;
        const r = btn.getBoundingClientRect();
        if (
          clientX >= r.left - pad &&
          clientX <= r.right + pad &&
          clientY >= r.top - pad &&
          clientY <= r.bottom + pad
        ) {
          return {
            isOverToolbar: true,
            hoverTarget: {id, kind: 'button'},
          };
        }
      }

      return {isOverToolbar, hoverTarget: null};
    },
    [],
  );

  const handleSliderDrag = useCallback(
    (targetId: string, pointerNorm: Point2D) => {
      const stage = stageRef.current;
      if (!stage) return;
      const stageRect = stage.getBoundingClientRect();
      const clientX = stageRect.left + pointerNorm.x * stageRect.width;

      const sliderEl =
        targetId === 'slider-brush'
          ? brushSliderRef.current
          : targetId === 'slider-eraser'
            ? eraserSliderRef.current
            : null;
      if (!sliderEl) return;

      const rect = sliderEl.getBoundingClientRect();
      const ratio = clamp01((clientX - rect.left) / Math.max(1, rect.width));
      if (targetId === 'slider-brush') {
        updateBrushSize(2 + ratio * 46);
      } else {
        updateEraserSize(6 + ratio * 74);
      }
    },
    [updateBrushSize, updateEraserSize],
  );

  const triggerAirButton = useCallback((targetId: string) => {
    const stage = stageRef.current;
    if (!stage) return;
    const btn = stage.querySelector<HTMLButtonElement>(
      `[data-air-button="${CSS.escape(targetId)}"]`,
    );
    if (btn && !btn.disabled) {
      btn.click();
      if (targetId.startsWith('color-')) {
        setPaletteOpen(false);
        setStatusNotice('Colour selected — point 1 finger to draw.');
      }
    }
  }, []);

  // Inference scheduler loop
  useEffect(() => {
    const perf = perfRef.current;
    const scheduler = new FrameScheduler(
      () => videoRef.current,
      {
        isReady: () =>
          camera.status === 'active' && modelState.status === 'ready',
        onFrame: (timestampMs) => {
          const video = videoRef.current;
          const overlay = overlayCanvasRef.current;
          const stage = stageRef.current;
          if (!video || !overlay || !stage) return;

          const result = visionModelService.detectHandForVideo(video, timestampMs);
          const hands = (result?.landmarks ?? []) as NormalizedLandmark3D[][];
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const cssW = overlay.width / dpr;
          const cssH = overlay.height / dpr;

          let handDetected = false;
          let gesture: GestureId = 'unknown';
          let isIndexPointing = false;
          let isTwoFingerHover = false;
          let pointerNorm: Point2D | null = null;

          if (hands.length > 0) {
            const rawHandedness = result?.handedness?.[0]?.[0]?.categoryName;
            const handedness: HandednessLabel =
              rawHandedness === 'Left' || rawHandedness === 'Right'
                ? rawHandedness
                : 'Unknown';

            const rawClass = classifyHandPose(hands[0], {
              handedness,
              mirrored: settings.mirrorCamera,
              sensitivity: settings.handSensitivity,
              enablePinch: false,
            });
            const stabilized = stabilizerRef.current.update(rawClass);
            gesture = stabilized.gesture;

            const isStopPose =
              gesture === 'open_palm' || gesture === 'closed_fist';

            // 2-finger hover mode (index + middle extended, ring + pinky curled)
            isTwoFingerHover =
              !isStopPose &&
              (gesture === 'peace' || rawClass.twoFingerConfidence >= 0.56);

            // 1-finger angle-invariant drawing pose (never overlaps 2-finger hover or stop poses)
            const isCardinalPointing =
              gesture === 'pointing_up' ||
              gesture === 'pointing_down' ||
              gesture === 'pointing_left' ||
              gesture === 'pointing_right';
            isIndexPointing =
              !isStopPose &&
              !isTwoFingerHover &&
              (isCardinalPointing || rawClass.indexPointingConfidence >= 0.56);

            // Track midpoint of index + middle fingertips when 2-finger hovering; index tip when 1-finger drawing
            const tip = isTwoFingerHover
              ? {
                  x: (hands[0][8].x + hands[0][12].x) * 0.5,
                  y: (hands[0][8].y + hands[0][12].y) * 0.5,
                }
              : hands[0][8];

            pointerNorm = mapLandmarkToNormalizedCanvas(
              tip.x,
              tip.y,
              video.videoWidth,
              video.videoHeight,
              cssW,
              cssH,
              settings.mirrorCamera,
            );
            handDetected = pointerNorm !== null;
          } else {
            stabilizerRef.current.reset();
          }

          const hit = hitTestToolbar(pointerNorm);
          const stepOut = stateMachineRef.current.step({
            handDetected,
            gesture,
            isIndexPointing,
            isTwoFingerHover,
            pointerNorm,
            isOverToolbar: hit.isOverToolbar,
            hoverTarget: hit.hoverTarget,
            timestampMs,
          });
          pressedTargetIdRef.current = stepOut.pressedTargetId;

          let needsArtworkRedraw = false;
          for (const ev of stepOut.events) {
            if (ev.type === 'start_stroke') {
              const cfg = toolConfigRef.current;
              const effectiveTool = ev.toolOverride ?? cfg.tool;
              const size =
                effectiveTool === 'eraser' ? cfg.eraserSize : cfg.brushSize;
              historyRef.current.startStroke(effectiveTool, cfg.color, size, ev.point);
              needsArtworkRedraw = true;
            } else if (ev.type === 'append_point') {
              historyRef.current.appendPoint(ev.point);
              needsArtworkRedraw = true;
            } else if (ev.type === 'end_stroke') {
              historyRef.current.commitActiveStroke();
              syncHistoryFlags();
              needsArtworkRedraw = true;
            } else if (ev.type === 'toolbar_click') {
              triggerAirButton(ev.targetId);
            } else if (ev.type === 'slider_drag') {
              handleSliderDrag(ev.targetId, ev.point);
            }
          }

          if (needsArtworkRedraw) {
            redrawArtwork();
          }

          // Render skeleton + fingertip cursor + dwell arc on overlay canvas
          const ctx = overlay.getContext('2d');
          if (ctx) {
            ctx.save();
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, cssW, cssH);

            if (hands.length > 0 && settings.showLandmarks) {
              drawHandSkeleton(ctx, cssW, cssH, hands, {
                videoWidth: video.videoWidth,
                videoHeight: video.videoHeight,
                mirrored: settings.mirrorCamera,
                opacity: 0.62,
                highlightIndexTip: false,
                accentColor: '#E5A032',
              });
            }

            if (stepOut.filteredPointer) {
              const px = stepOut.filteredPointer.x * cssW;
              const py = stepOut.filteredPointer.y * cssH;
              const effectiveTool = toolConfigRef.current.tool;
              const cursorRadius =
                stepOut.mode === 'TOOLBAR_MODE'
                  ? 11
                  : Math.max(
                      5,
                      ((effectiveTool === 'eraser'
                        ? toolConfigRef.current.eraserSize
                        : toolConfigRef.current.brushSize) *
                        (cssW / 1000)) *
                        0.5,
                    );

              ctx.beginPath();
              ctx.arc(px, py, cursorRadius, 0, Math.PI * 2);
              if (
                stepOut.penState === 'TOOLBAR_PRESSED' ||
                stepOut.penState === 'SLIDER_DRAG'
              ) {
                ctx.fillStyle = 'rgba(229, 160, 50, 0.55)';
                ctx.strokeStyle = '#F3F4F6';
                ctx.lineWidth = 2.5;
              } else if (stepOut.mode === 'TOOLBAR_MODE') {
                ctx.fillStyle = 'rgba(229, 160, 50, 0.35)';
                ctx.strokeStyle = '#E5A032';
                ctx.lineWidth = 2.5;
              } else if (stepOut.mode === 'PAUSED') {
                ctx.fillStyle = 'rgba(156, 163, 175, 0.25)';
                ctx.strokeStyle = '#9CA3AF';
                ctx.lineWidth = 2;
              } else if (effectiveTool === 'eraser') {
                ctx.fillStyle = 'rgba(224, 93, 93, 0.22)';
                ctx.strokeStyle = '#E05D5D';
                ctx.lineWidth = 2;
              } else {
                ctx.fillStyle = toolConfigRef.current.color;
                ctx.strokeStyle = '#F3F4F6';
                ctx.lineWidth = 2;
              }
              ctx.fill();
              ctx.stroke();

              // 3-second two-finger dwell progress ring + slider horizontal guide arrows
              if (stepOut.dwellProgress > 0.01) {
                ctx.beginPath();
                ctx.arc(
                  px,
                  py,
                  cursorRadius + 6,
                  0,
                  Math.PI * 2,
                );
                ctx.strokeStyle = 'rgba(243, 244, 246, 0.28)';
                ctx.lineWidth = 3;
                ctx.stroke();

                ctx.beginPath();
                ctx.arc(
                  px,
                  py,
                  cursorRadius + 6,
                  -Math.PI / 2,
                  -Math.PI / 2 + Math.PI * 2 * stepOut.dwellProgress,
                );
                ctx.strokeStyle = '#E5A032';
                ctx.lineWidth = 3.5;
                ctx.stroke();
              } else if (stepOut.penState === 'SLIDER_DRAG') {
                ctx.fillStyle = '#E5A032';
                ctx.font = 'bold 12px sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('◀   ▶', px, py - cursorRadius - 10);
              }
            }

            ctx.restore();
          }

          const now = performance.now();
          const syncInterval =
            stepOut.dwellProgress > 0 || stepOut.penState === 'SLIDER_DRAG'
              ? 40
              : 70;
          if (now - lastUiSyncRef.current >= syncInterval) {
            lastUiSyncRef.current = now;
            setAirMode(stepOut.mode);
            setPenState(stepOut.penState);
            setCurrentGesture(gesture);
            setHoveredTargetId(stepOut.hoveredTargetId);
            setPressedTargetId(stepOut.pressedTargetId);
            setDwellProgress(stepOut.dwellProgress);
            setMetrics(perf.getMetrics(now));
          }
        },
        onError: (err) => {
          if (historyRef.current.getActiveStroke()) {
            historyRef.current.commitActiveStroke();
            syncHistoryFlags();
            redrawArtwork();
          }
          setModelState({
            status: 'error',
            source: null,
            error:
              err instanceof Error
                ? err.message
                : 'Air Canvas hand inference encountered a runtime error.',
            loadDurationMs: null,
          });
        },
      },
      perf,
    );

    scheduler.setPaused(!camera.isTabVisible);
    if (camera.status === 'active' && modelState.status === 'ready') {
      scheduler.start();
    }

    return () => {
      scheduler.stop();
    };
  }, [
    camera.status,
    camera.isTabVisible,
    modelState.status,
    settings.mirrorCamera,
    settings.showLandmarks,
    settings.handSensitivity,
    redrawArtwork,
    syncHistoryFlags,
    hitTestToolbar,
    handleSliderDrag,
    triggerAirButton,
  ]);

  // Dispose cleanly on unmount
  useEffect(() => {
    return () => {
      if (historyRef.current.getActiveStroke()) {
        historyRef.current.commitActiveStroke();
      }
      visionModelService.disposeHandLandmarker();
      stateMachineRef.current.reset();
      stabilizerRef.current.reset();
    };
  }, []);

  // Mouse / touch conventional drawing handlers
  const getNormalizedPointerEvent = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: clamp01((e.clientX - rect.left) / Math.max(1, rect.width)),
      y: clamp01((e.clientY - rect.top) / Math.max(1, rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerDrawingActiveRef.current = true;
    const pt = getNormalizedPointerEvent(e);
    const cfg = toolConfigRef.current;
    const size = cfg.tool === 'eraser' ? cfg.eraserSize : cfg.brushSize;
    historyRef.current.startStroke(cfg.tool, cfg.color, size, {
      ...pt,
      timestamp: performance.now(),
      velocity: 0,
    });
    redrawArtwork();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointerDrawingActiveRef.current) return;
    const pt = getNormalizedPointerEvent(e);
    historyRef.current.appendPoint({
      ...pt,
      timestamp: performance.now(),
      velocity: 0,
    });
    redrawArtwork();
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointerDrawingActiveRef.current) return;
    pointerDrawingActiveRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture already released
    }
    historyRef.current.commitActiveStroke();
    syncHistoryFlags();
    redrawArtwork();
  };

  // Mouse/touch pointer handlers for horizontal in-stage sliders
  const updateSliderFromClientX = (
    kind: 'brush' | 'eraser',
    clientX: number,
    el: HTMLDivElement,
  ) => {
    const rect = el.getBoundingClientRect();
    const ratio = clamp01((clientX - rect.left) / Math.max(1, rect.width));
    if (kind === 'brush') {
      updateBrushSize(2 + ratio * 46);
    } else {
      updateEraserSize(6 + ratio * 74);
    }
  };

  const buttonClass = (id: string, active = false, danger = false) => {
    const isPressed = pressedTargetId === id;
    const isHovered = hoveredTargetId === id;

    let style =
      'border-[#272B33] bg-[#14161A]/95 text-[#F3F4F6] hover:bg-[#1D2026]';
    if (danger) {
      style =
        'border-[#E05D5D]/50 bg-[#14161A]/95 text-[#F08A8A] hover:bg-[#E05D5D]/20';
    } else if (active) {
      style = 'border-[#E5A032] bg-[#E5A032] text-[#0D0E11] font-semibold';
    }

    if (isPressed) {
      style += ' ring-2 ring-[#F3F4F6] scale-95';
    } else if (isHovered) {
      style += ' ring-2 ring-[#E5A032]';
    }

    return `relative overflow-hidden inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-all disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A032] ${style}`;
  };

  const renderDwellOverlay = (id: string) => {
    if (hoveredTargetId !== id || dwellProgress <= 0.01) return null;
    const pct = Math.round(dwellProgress * 100);
    return (
      <>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 bg-[#E5A032]/25 transition-none"
          style={{width: `${pct}%`}}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-[#E5A032]"
          style={{width: `${pct}%`}}
        />
      </>
    );
  };

  const brushPct = ((brushSize - 2) / 46) * 100;
  const eraserPct = ((eraserSize - 6) / 74) * 100;
  const brushDotPreviewPx = Math.max(4, Math.min(20, Math.round(brushSize * 0.42)));
  const eraserDotPreviewPx = Math.max(6, Math.min(22, Math.round(eraserSize * 0.28)));

  return (
    <div className="hub-workspace-page mx-auto flex max-w-[1440px] flex-col gap-4 px-4 py-5 sm:px-6">
      {/* Studio Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold tracking-tight text-[#111315] dark:text-[#F3F4F6]">
            Air Canvas
          </h1>
          <p className="text-sm text-[#52525B] dark:text-[#9CA3AF]">
            Top-stage 1-finger drawing &amp; 2-finger 3s hover studio with horizontal brush/eraser sliders, 32-colour palette, mouse, and touch
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <span
            role="status"
            aria-live="polite"
            className={`font-mono font-medium ${
              airMode === 'DRAW_MODE'
                ? 'text-[#2E7D5B] dark:text-[#4EAD82]'
                : airMode === 'TOOLBAR_MODE'
                  ? 'text-[#B5700F] dark:text-[#E5A032]'
                  : 'text-[#52525B] dark:text-[#9CA3AF]'
            }`}
          >
            {airMode} · {penState}
          </span>
          <span className="text-[#52525B] dark:text-[#9CA3AF]">
            Pose: {GESTURE_LABELS[currentGesture]}
          </span>
          <button
            type="button"
            onClick={onExitWorkspace}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] px-3 py-1.5 font-medium text-[#111315] transition-colors hover:bg-[#E4E4E7]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C27814] dark:border-[#272B33] dark:text-[#F3F4F6] dark:hover:bg-[#1D2026] dark:focus-visible:outline-[#E5A032]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Exit Studio
          </button>
        </div>
      </div>

      {canvasError && (
        <div
          role="alert"
          className="rounded-lg border border-[#E05D5D]/50 bg-[#E05D5D]/10 px-4 py-2.5 text-sm text-[#B83A3A] dark:text-[#F08A8A]"
        >
          {canvasError}
        </div>
      )}

      {/* Full-Width Drawing & Camera Stage with TOP In-Stage Finger-Operated Toolbar */}
      <div ref={stageWrapRef} className="flex flex-col gap-3">
        <div
          ref={stageRef}
          data-air-stage="true"
          className="relative aspect-[16/9] min-h-[520px] w-full overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#0D0E11] sm:min-h-[580px] dark:border-[#272B33]"
        >
          <video
            ref={videoRef}
            playsInline
            muted
            className={`h-full w-full object-cover opacity-80 ${
              settings.mirrorCamera ? '-scale-x-100' : ''
            }`}
          />

          {/* Drawing Surface */}
          <canvas
            ref={drawCanvasRef}
            aria-label="Air Canvas drawing surface"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUpOrCancel}
            onPointerCancel={handlePointerUpOrCancel}
            className="absolute inset-0 z-10 h-full w-full touch-none cursor-crosshair"
          />

          {/* Hand Skeleton & Fingertip Pointer Overlay */}
          <canvas
            ref={overlayCanvasRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-20 h-full w-full"
          />

          {/* TOP IN-STAGE TOOLBAR & DROP-DOWN PALETTE / CLEAR CONFIRMATION */}
          <div
            data-air-toolbar-region="top"
            className="pointer-events-none absolute inset-x-3 top-3 z-30 flex flex-col items-center gap-2"
          >
            {toolbarCollapsed ? (
              <div
                data-air-panel="collapsed-dock"
                className="pointer-events-auto"
              >
                <button
                  type="button"
                  data-air-button="toolbar-expand"
                  onClick={() => setToolbarCollapsed(false)}
                  className={buttonClass('toolbar-expand')}
                >
                  {renderDwellOverlay('toolbar-expand')}
                  <ChevronDown className="relative h-3.5 w-3.5" aria-hidden="true" />
                  <span className="relative">Show Toolbar</span>
                </button>
              </div>
            ) : (
              <div
                data-air-panel="main-dock"
                aria-label="Top in-stage drawing toolbar"
                className="pointer-events-auto flex w-full max-w-[1260px] flex-wrap items-center justify-center gap-1.5 rounded-xl border border-[#272B33] bg-[#14161A]/92 px-2.5 py-2 shadow-lg backdrop-blur-md"
              >
                <button
                  type="button"
                  data-air-button="tool-brush"
                  aria-pressed={tool === 'brush'}
                  onClick={() => selectTool('brush')}
                  className={buttonClass('tool-brush', tool === 'brush')}
                >
                  {renderDwellOverlay('tool-brush')}
                  <Paintbrush className="relative h-3.5 w-3.5" aria-hidden="true" />
                  <span className="relative">Brush</span>
                </button>

                <button
                  type="button"
                  data-air-button="tool-eraser"
                  aria-pressed={tool === 'eraser'}
                  onClick={() => selectTool('eraser')}
                  className={buttonClass('tool-eraser', tool === 'eraser', tool === 'eraser')}
                >
                  {renderDwellOverlay('tool-eraser')}
                  <Eraser className="relative h-3.5 w-3.5" aria-hidden="true" />
                  <span className="relative">Eraser</span>
                </button>

                <button
                  type="button"
                  data-air-button="open-palette"
                  aria-expanded={paletteOpen}
                  onClick={() => setPaletteOpen((open) => !open)}
                  className={buttonClass('open-palette', paletteOpen)}
                >
                  {renderDwellOverlay('open-palette')}
                  <span
                    className="relative h-4 w-4 rounded-full border border-[#F3F4F6]/80"
                    style={{backgroundColor: color}}
                    aria-hidden="true"
                  />
                  <Palette className="relative h-3.5 w-3.5" aria-hidden="true" />
                  <span className="relative">Color</span>
                </button>

                {/* Visible Horizontal Brush Size Slider (2-Finger Left/Right Slide + Pointer + Keyboard) */}
                <div className="flex items-center gap-2 rounded-lg border border-[#272B33] bg-[#0D0E11]/90 px-2.5 py-1">
                  <div className="flex items-center gap-1.5 text-[11px] text-[#F3F4F6]">
                    <span
                      aria-hidden="true"
                      className="inline-block shrink-0 rounded-full border border-[#F3F4F6]/60"
                      style={{
                        width: `${brushDotPreviewPx}px`,
                        height: `${brushDotPreviewPx}px`,
                        backgroundColor: color,
                      }}
                    />
                    <span className="font-medium">Brush</span>
                    <span className="font-mono tabular-nums text-[#E5A032]">
                      {brushSize}px
                    </span>
                  </div>
                  <div
                    ref={brushSliderRef}
                    data-air-slider="slider-brush"
                    role="slider"
                    tabIndex={0}
                    aria-label="Brush size"
                    aria-valuemin={2}
                    aria-valuemax={48}
                    aria-valuenow={brushSize}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      activeMouseSliderRef.current = 'brush';
                      updateSliderFromClientX('brush', e.clientX, e.currentTarget);
                    }}
                    onPointerMove={(e) => {
                      if (activeMouseSliderRef.current === 'brush') {
                        updateSliderFromClientX('brush', e.clientX, e.currentTarget);
                      }
                    }}
                    onPointerUp={() => {
                      activeMouseSliderRef.current = null;
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowRight') updateBrushSize(brushSize + 2);
                      if (e.key === 'ArrowLeft') updateBrushSize(brushSize - 2);
                    }}
                    className={`relative flex h-7 w-24 cursor-ew-resize items-center rounded-md border bg-[#14161A] px-1 touch-none sm:w-28 ${
                      pressedTargetId === 'slider-brush'
                        ? 'border-[#F3F4F6] ring-2 ring-[#E5A032]'
                        : hoveredTargetId === 'slider-brush'
                          ? 'border-[#E5A032]'
                          : 'border-[#272B33]'
                    }`}
                  >
                    <div className="relative h-2 w-full rounded-full bg-[#272B33]">
                      <div
                        className="h-full rounded-full bg-[#E5A032]"
                        style={{width: `${brushPct}%`}}
                      />
                      <div
                        className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0D0E11] bg-[#F3F4F6] shadow"
                        style={{left: `${brushPct}%`}}
                      />
                    </div>
                  </div>
                </div>

                {/* Visible Horizontal Eraser Size Slider (2-Finger Left/Right Slide + Pointer + Keyboard) */}
                <div className="flex items-center gap-2 rounded-lg border border-[#272B33] bg-[#0D0E11]/90 px-2.5 py-1">
                  <div className="flex items-center gap-1.5 text-[11px] text-[#F3F4F6]">
                    <span
                      aria-hidden="true"
                      className="inline-block shrink-0 rounded-full border-2 border-[#E05D5D] bg-[#E05D5D]/20"
                      style={{
                        width: `${eraserDotPreviewPx}px`,
                        height: `${eraserDotPreviewPx}px`,
                      }}
                    />
                    <span className="font-medium">Eraser</span>
                    <span className="font-mono tabular-nums text-[#F08A8A]">
                      {eraserSize}px
                    </span>
                  </div>
                  <div
                    ref={eraserSliderRef}
                    data-air-slider="slider-eraser"
                    role="slider"
                    tabIndex={0}
                    aria-label="Eraser size"
                    aria-valuemin={6}
                    aria-valuemax={80}
                    aria-valuenow={eraserSize}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      activeMouseSliderRef.current = 'eraser';
                      updateSliderFromClientX('eraser', e.clientX, e.currentTarget);
                    }}
                    onPointerMove={(e) => {
                      if (activeMouseSliderRef.current === 'eraser') {
                        updateSliderFromClientX('eraser', e.clientX, e.currentTarget);
                      }
                    }}
                    onPointerUp={() => {
                      activeMouseSliderRef.current = null;
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowRight') updateEraserSize(eraserSize + 4);
                      if (e.key === 'ArrowLeft') updateEraserSize(eraserSize - 4);
                    }}
                    className={`relative flex h-7 w-24 cursor-ew-resize items-center rounded-md border bg-[#14161A] px-1 touch-none sm:w-28 ${
                      pressedTargetId === 'slider-eraser'
                        ? 'border-[#F3F4F6] ring-2 ring-[#E05D5D]'
                        : hoveredTargetId === 'slider-eraser'
                          ? 'border-[#E5A032]'
                          : 'border-[#272B33]'
                    }`}
                  >
                    <div className="relative h-2 w-full rounded-full bg-[#272B33]">
                      <div
                        className="h-full rounded-full bg-[#E05D5D]"
                        style={{width: `${eraserPct}%`}}
                      />
                      <div
                        className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0D0E11] bg-[#F3F4F6] shadow"
                        style={{left: `${eraserPct}%`}}
                      />
                    </div>
                  </div>
                </div>

                <div className="mx-0.5 hidden h-5 w-px bg-[#272B33] sm:block" aria-hidden="true" />

                <button
                  type="button"
                  data-air-button="undo"
                  disabled={!canUndo}
                  onClick={handleUndo}
                  className={buttonClass('undo')}
                  title="Undo (Ctrl+Z)"
                >
                  {renderDwellOverlay('undo')}
                  <Undo2 className="relative h-3.5 w-3.5" aria-hidden="true" />
                  <span className="relative">Undo</span>
                </button>

                <button
                  type="button"
                  data-air-button="redo"
                  disabled={!canRedo}
                  onClick={handleRedo}
                  className={buttonClass('redo')}
                  title="Redo (Ctrl+Shift+Z)"
                >
                  {renderDwellOverlay('redo')}
                  <Redo2 className="relative h-3.5 w-3.5" aria-hidden="true" />
                  <span className="relative">Redo</span>
                </button>

                <button
                  type="button"
                  data-air-button="clear-request"
                  disabled={strokeCount === 0}
                  onClick={() => setConfirmClear(true)}
                  className={buttonClass('clear-request', false, true)}
                >
                  {renderDwellOverlay('clear-request')}
                  <Trash2 className="relative h-3.5 w-3.5" aria-hidden="true" />
                  <span className="relative">Clear</span>
                </button>

                <button
                  type="button"
                  data-air-button="export-bg-cycle"
                  onClick={cycleExportBg}
                  className={buttonClass('export-bg-cycle')}
                  title="Cycle PNG export background"
                >
                  {renderDwellOverlay('export-bg-cycle')}
                  <span className="relative">
                    BG: {exportBg === 'dark' ? 'Dark' : exportBg === 'light' ? 'White' : 'Clear'}
                  </span>
                </button>

                <button
                  type="button"
                  data-air-button="export"
                  onClick={handleExport}
                  className={buttonClass('export')}
                >
                  {renderDwellOverlay('export')}
                  <Download className="relative h-3.5 w-3.5" aria-hidden="true" />
                  <span className="relative">PNG</span>
                </button>

                <button
                  type="button"
                  data-air-button="fullscreen"
                  onClick={toggleFullscreen}
                  className={buttonClass('fullscreen')}
                  aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                >
                  {renderDwellOverlay('fullscreen')}
                  {isFullscreen ? (
                    <Minimize2 className="relative h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Maximize2 className="relative h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>

                {camera.status === 'active' && (
                  <button
                    type="button"
                    data-air-button="stop-camera"
                    onClick={stopCamera}
                    className={buttonClass('stop-camera', false, true)}
                    title="Stop Camera"
                    aria-label="Stop camera"
                  >
                    {renderDwellOverlay('stop-camera')}
                    <VideoOff className="relative h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}

                <button
                  type="button"
                  data-air-button="toolbar-collapse"
                  onClick={() => {
                    setPaletteOpen(false);
                    setToolbarCollapsed(true);
                  }}
                  className={buttonClass('toolbar-collapse')}
                  title="Collapse toolbar"
                  aria-label="Collapse toolbar"
                >
                  {renderDwellOverlay('toolbar-collapse')}
                  <ChevronUp className="relative h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {/* Expanded 32-Colour Palette Drawer dropping cleanly below Top Toolbar */}
            {!toolbarCollapsed && paletteOpen && (
              <div
                data-air-panel="palette-drawer"
                aria-label="Color palette drawer"
                className="pointer-events-auto w-[min(96%,700px)] rounded-xl border border-[#272B33] bg-[#14161A]/95 p-3 text-[#F3F4F6] shadow-xl backdrop-blur-md"
              >
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-4 w-4 rounded-full border border-[#F3F4F6]/70"
                      style={{backgroundColor: color}}
                      aria-hidden="true"
                    />
                    <span className="font-medium text-[#9CA3AF]">
                      Palette ({AIR_CANVAS_PALETTE.length} colours · Active:{' '}
                      <span className="font-mono text-[#F3F4F6]">{color.toUpperCase()}</span>)
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[#9CA3AF]">
                      <span>Custom Hex</span>
                      <input
                        type="color"
                        aria-label="Custom brush color hex"
                        value={color}
                        onChange={(e) => selectColor(e.target.value, false)}
                        className="h-6 w-7 cursor-pointer rounded border border-[#272B33] bg-transparent p-0"
                      />
                    </label>
                    <button
                      type="button"
                      data-air-button="close-drawer"
                      onClick={() => setPaletteOpen(false)}
                      className={buttonClass('close-drawer')}
                    >
                      {renderDwellOverlay('close-drawer')}
                      <span className="relative">Done</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-8 gap-1.5 sm:gap-2">
                  {AIR_CANVAS_PALETTE.map((sw) => {
                    const id = `color-${sw.id}`;
                    const selected = color.toLowerCase() === sw.hex.toLowerCase();
                    const hovered = hoveredTargetId === id;
                    const pressed = pressedTargetId === id;
                    const ringOffset = 69.115 * (1 - (hovered ? dwellProgress : 0));
                    return (
                      <button
                        key={sw.id}
                        type="button"
                        data-air-button={id}
                        aria-label={`Select ${sw.name} color`}
                        aria-pressed={selected}
                        title={sw.name}
                        onClick={() => selectColor(sw.hex, false)}
                        className={`relative flex h-9 min-w-[32px] items-center justify-center overflow-hidden rounded-lg border-2 transition-all ${
                          pressed
                            ? 'scale-95 border-[#F3F4F6] ring-2 ring-[#F3F4F6]'
                            : selected
                              ? 'border-[#E5A032] ring-2 ring-[#E5A032]/80'
                              : hovered
                                ? 'border-[#E5A032] ring-2 ring-[#E5A032]/65'
                                : 'border-[#272B33]'
                        }`}
                        style={{backgroundColor: sw.hex}}
                      >
                        <span className="sr-only">{sw.name}</span>
                        {hovered && dwellProgress > 0.01 && (
                          <svg
                            viewBox="0 0 28 28"
                            aria-hidden="true"
                            className="pointer-events-none h-7 w-7 -rotate-90 drop-shadow"
                          >
                            <circle
                              cx="14"
                              cy="14"
                              r="11"
                              fill="rgba(13,14,17,0.55)"
                              stroke="rgba(243,244,246,0.35)"
                              strokeWidth="2.5"
                            />
                            <circle
                              cx="14"
                              cy="14"
                              r="11"
                              fill="none"
                              stroke="#E5A032"
                              strokeWidth="3"
                              strokeDasharray="69.115"
                              strokeDashoffset={ringOffset}
                              strokeLinecap="round"
                            />
                          </svg>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* In-Stage Clear Confirmation Modal (2-Finger 3s Hover or Pointer Operable) */}
            {confirmClear && (
              <div
                data-air-panel="clear-modal"
                role="dialog"
                aria-label="Confirm clear canvas"
                className="hub-air-confirm pointer-events-auto flex items-center gap-3 rounded-xl border border-[#E05D5D]/60 bg-[#14161A]/95 px-4 py-2.5 text-xs text-[#F3F4F6] shadow-xl backdrop-blur-md"
              >
                <span className="font-medium">Clear all {strokeCount} strokes?</span>
                <button
                  type="button"
                  data-air-button="clear-confirm"
                  onClick={handleClearConfirmed}
                  className={buttonClass('clear-confirm', false, true)}
                >
                  {renderDwellOverlay('clear-confirm')}
                  <span className="relative">Confirm Clear</span>
                </button>
                <button
                  type="button"
                  data-air-button="clear-cancel"
                  onClick={() => setConfirmClear(false)}
                  className={buttonClass('clear-cancel')}
                >
                  {renderDwellOverlay('clear-cancel')}
                  <span className="relative">Cancel</span>
                </button>
              </div>
            )}
          </div>

          {/* Non-blocking camera-inactive prompt anchored at bottom so it never overlaps Top Toolbar */}
          {camera.status !== 'active' && (
            <div className="pointer-events-none absolute inset-x-4 bottom-3 z-30 flex flex-wrap items-center justify-between gap-2">
              <div className="pointer-events-auto rounded-lg border border-[#272B33] bg-[#14161A]/92 px-3 py-1.5 text-xs text-[#F3F4F6] backdrop-blur-sm">
                {camera.error
                  ? `${camera.error.title} — draw with mouse/touch or retry camera`
                  : 'Draw directly with mouse or touch, or enable camera for fingertip tracking'}
              </div>
              <button
                type="button"
                onClick={() => void startCamera()}
                className="pointer-events-auto rounded-lg bg-[#E5A032] px-3 py-1.5 text-xs font-semibold text-[#0D0E11] transition-colors hover:bg-[#EEB24D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A032]"
              >
                {camera.status === 'requesting' ? 'Requesting...' : 'Enable Camera'}
              </button>
            </div>
          )}

          {camera.status === 'active' && modelState.status !== 'ready' && (
            <CameraStateOverlay
              camera={camera}
              modelState={modelState}
              workspaceName="Air Canvas"
              onStartCamera={() => void startCamera()}
              onRetryModel={() => void loadHandModel()}
            />
          )}

          {/* Bottom-right Transient Notice */}
          {statusNotice && (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-none absolute bottom-3 right-4 z-30 rounded-lg border border-[#272B33] bg-[#14161A]/95 px-3 py-1.5 text-xs text-[#F3F4F6]"
            >
              {statusNotice}
            </div>
          )}

          {/* Bottom-left Toolbar interaction status hint */}
          {airMode === 'TOOLBAR_MODE' && (
            <div className="pointer-events-none absolute bottom-3 left-4 z-30 rounded-lg border border-[#E5A032]/60 bg-[#14161A]/92 px-3 py-1.5 text-xs font-medium text-[#E5A032]">
              {penState === 'SLIDER_DRAG'
                ? `Sliding ${pressedTargetId === 'slider-eraser' ? 'Eraser' : 'Brush'} size — move 2 fingers left / right`
                : hoveredTargetId && dwellProgress > 0.02
                  ? `Loading selection (${Math.round(dwellProgress * 100)}% · ${Math.max(0, 3 * (1 - dwellProgress)).toFixed(1)}s)...`
                  : '2-Finger Hover — hold 3s on option/color to select, or slide left/right on sliders'}
            </div>
          )}
        </div>

        {/* Concise Bottom Guide & Telemetry */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] px-4 py-2.5 text-xs text-[#52525B] dark:border-[#272B33] dark:bg-[#14161A] dark:text-[#9CA3AF]">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono">
            <span>1 FINGER POINT — DRAW</span>
            <span>OPEN PALM / FIST — PAUSE</span>
            <span>2 FINGERS HOVER (3s) — SELECT OPTION / COLOR</span>
            <span>2 FINGERS SLIDE (◀ ▶) — BRUSH &amp; ERASER SIZE</span>
          </div>
          <span className="font-mono tabular-nums text-[#52525B] dark:text-[#9CA3AF]">
            Strokes: {strokeCount} · Brush ({brushSize}px) / Eraser ({eraserSize}px)
          </span>
        </div>

        <PerformancePanel
          metrics={metrics}
          modelState={modelState}
          defaultExpanded={settings.showPerformancePanel}
        />
      </div>
    </div>
  );
}
