import {
  FaceLandmarker,
  FilesetResolver,
  HandLandmarker,
  type FaceLandmarkerResult,
  type HandLandmarkerResult,
} from '@mediapipe/tasks-vision';
import type {ModelLoadState} from '../../types/vision';

const LOCAL_WASM_PATH = '/mediapipe/wasm';
const CDN_WASM_PATH =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32/wasm';

const HAND_MODEL_LOCAL = '/models/hand_landmarker.task';
const HAND_MODEL_CDN =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const FACE_MODEL_LOCAL = '/models/face_landmarker.task';
const FACE_MODEL_CDN =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

type WasmFileset = Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;

async function withFilteredMediaPipeInfoLogs<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof console === 'undefined' || typeof console.error !== 'function') {
    return fn();
  }
  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    const first = args[0];
    if (
      typeof first === 'string' &&
      /^INFO:\s+Created TensorFlow Lite/i.test(first)
    ) {
      console.info(...args);
      return;
    }
    originalError.apply(console, args);
  };
  try {
    return await fn();
  } finally {
    console.error = originalError;
  }
}

function withFilteredMediaPipeInfoLogsSync<T>(fn: () => T): T {
  if (typeof console === 'undefined' || typeof console.error !== 'function') {
    return fn();
  }
  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    const first = args[0];
    if (
      typeof first === 'string' &&
      /^INFO:\s+Created TensorFlow Lite/i.test(first)
    ) {
      console.info(...args);
      return;
    }
    originalError.apply(console, args);
  };
  try {
    return fn();
  } finally {
    console.error = originalError;
  }
}

export interface VisionModelManagerOptions {
  loadFileset?: (path: string) => Promise<WasmFileset>;
  createHandLandmarker?: typeof HandLandmarker.createFromOptions;
  createFaceLandmarker?: typeof FaceLandmarker.createFromOptions;
}

export class VisionModelService {
  private wasmFileset: WasmFileset | null = null;
  private handLandmarker: HandLandmarker | null = null;
  private handNumHands = 0;
  private faceLandmarker: FaceLandmarker | null = null;
  private pendingHandLoad: Promise<HandLandmarker> | null = null;
  private pendingFaceLoad: Promise<FaceLandmarker> | null = null;

  private readonly loadFilesetFn: (path: string) => Promise<WasmFileset>;
  private readonly createHandFn: typeof HandLandmarker.createFromOptions;
  private readonly createFaceFn: typeof FaceLandmarker.createFromOptions;

  constructor(options: VisionModelManagerOptions = {}) {
    this.loadFilesetFn =
      options.loadFileset ?? ((path) => FilesetResolver.forVisionTasks(path));
    this.createHandFn =
      options.createHandLandmarker ?? HandLandmarker.createFromOptions;
    this.createFaceFn =
      options.createFaceLandmarker ?? FaceLandmarker.createFromOptions;
  }

  private async ensureWasmFileset(): Promise<WasmFileset> {
    if (this.wasmFileset) {
      return this.wasmFileset;
    }
    try {
      this.wasmFileset = await withFilteredMediaPipeInfoLogs(() =>
        this.loadFilesetFn(LOCAL_WASM_PATH),
      );
      return this.wasmFileset;
    } catch {
      this.wasmFileset = await withFilteredMediaPipeInfoLogs(() =>
        this.loadFilesetFn(CDN_WASM_PATH),
      );
      return this.wasmFileset;
    }
  }

  async acquireHandLandmarker(
    numHands: number,
    onStatus?: (state: ModelLoadState) => void,
  ): Promise<HandLandmarker> {
    // Dispose face model when switching to hand-only workspace to avoid keeping both loaded
    this.disposeFaceLandmarker();

    if (this.handLandmarker && this.handNumHands === numHands) {
      onStatus?.({
        status: 'ready',
        source: 'local',
        error: null,
        loadDurationMs: null,
      });
      return this.handLandmarker;
    }

    if (this.handLandmarker && this.handNumHands !== numHands) {
      await this.handLandmarker.setOptions({numHands});
      this.handNumHands = numHands;
      onStatus?.({
        status: 'ready',
        source: 'local',
        error: null,
        loadDurationMs: null,
      });
      return this.handLandmarker;
    }

    if (this.pendingHandLoad) {
      return this.pendingHandLoad;
    }

    onStatus?.({status: 'loading', source: null, error: null, loadDurationMs: null});
    const startedAt = performance.now();

    const loadPromise = (async () => {
      try {
        const fileset = await this.ensureWasmFileset();
        const {instance, source} = await this.createHandWithFallback(fileset, numHands);
        this.handLandmarker = instance;
        this.handNumHands = numHands;
        const durationMs = Math.round(performance.now() - startedAt);
        onStatus?.({
          status: 'ready',
          source,
          error: null,
          loadDurationMs: durationMs,
        });
        return instance;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to load Hand Landmarker model.';
        onStatus?.({
          status: 'error',
          source: null,
          error: message,
          loadDurationMs: null,
        });
        throw err;
      } finally {
        this.pendingHandLoad = null;
      }
    })();

    this.pendingHandLoad = loadPromise;
    return loadPromise;
  }

  async acquireFaceLandmarker(
    onStatus?: (state: ModelLoadState) => void,
  ): Promise<FaceLandmarker> {
    this.disposeHandLandmarker();

    if (this.faceLandmarker) {
      onStatus?.({
        status: 'ready',
        source: 'local',
        error: null,
        loadDurationMs: null,
      });
      return this.faceLandmarker;
    }

    if (this.pendingFaceLoad) {
      return this.pendingFaceLoad;
    }

    onStatus?.({status: 'loading', source: null, error: null, loadDurationMs: null});
    const startedAt = performance.now();

    const loadPromise = (async () => {
      try {
        const fileset = await this.ensureWasmFileset();
        const {instance, source} = await this.createFaceWithFallback(fileset);
        this.faceLandmarker = instance;
        const durationMs = Math.round(performance.now() - startedAt);
        onStatus?.({
          status: 'ready',
          source,
          error: null,
          loadDurationMs: durationMs,
        });
        return instance;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to load Face Landmarker model.';
        onStatus?.({
          status: 'error',
          source: null,
          error: message,
          loadDurationMs: null,
        });
        throw err;
      } finally {
        this.pendingFaceLoad = null;
      }
    })();

    this.pendingFaceLoad = loadPromise;
    return loadPromise;
  }

  detectHandForVideo(video: HTMLVideoElement, timestampMs: number): HandLandmarkerResult | null {
    if (!this.handLandmarker) return null;
    return withFilteredMediaPipeInfoLogsSync(() =>
      this.handLandmarker!.detectForVideo(video, timestampMs),
    );
  }

  detectFaceForVideo(video: HTMLVideoElement, timestampMs: number): FaceLandmarkerResult | null {
    if (!this.faceLandmarker) return null;
    return withFilteredMediaPipeInfoLogsSync(() =>
      this.faceLandmarker!.detectForVideo(video, timestampMs),
    );
  }

  disposeHandLandmarker(): void {
    if (this.handLandmarker) {
      try {
        this.handLandmarker.close();
      } catch {
        // Ignore close errors during teardown
      }
      this.handLandmarker = null;
      this.handNumHands = 0;
    }
  }

  disposeFaceLandmarker(): void {
    if (this.faceLandmarker) {
      try {
        this.faceLandmarker.close();
      } catch {
        // Ignore close errors during teardown
      }
      this.faceLandmarker = null;
    }
  }

  disposeAll(): void {
    this.disposeHandLandmarker();
    this.disposeFaceLandmarker();
  }

  private async createHandWithFallback(
    fileset: WasmFileset,
    numHands: number,
  ): Promise<{instance: HandLandmarker; source: 'local' | 'cdn'}> {
    const attempts: Array<{
      modelAssetPath: string;
      delegate: 'GPU' | 'CPU';
      source: 'local' | 'cdn';
    }> = [
      {modelAssetPath: HAND_MODEL_LOCAL, delegate: 'GPU', source: 'local'},
      {modelAssetPath: HAND_MODEL_LOCAL, delegate: 'CPU', source: 'local'},
      {modelAssetPath: HAND_MODEL_CDN, delegate: 'GPU', source: 'cdn'},
      {modelAssetPath: HAND_MODEL_CDN, delegate: 'CPU', source: 'cdn'},
    ];

    let lastError: unknown;
    for (const attempt of attempts) {
      try {
        const instance = await withFilteredMediaPipeInfoLogs(() =>
          this.createHandFn(fileset, {
            baseOptions: {
              modelAssetPath: attempt.modelAssetPath,
              delegate: attempt.delegate,
            },
            runningMode: 'VIDEO',
            numHands,
            minHandDetectionConfidence: 0.55,
            minHandPresenceConfidence: 0.55,
            minTrackingConfidence: 0.5,
          }),
        );
        return {instance, source: attempt.source};
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError ?? new Error('All HandLandmarker initialization attempts failed.');
  }

  private async createFaceWithFallback(
    fileset: WasmFileset,
  ): Promise<{instance: FaceLandmarker; source: 'local' | 'cdn'}> {
    const attempts: Array<{
      modelAssetPath: string;
      delegate: 'GPU' | 'CPU';
      source: 'local' | 'cdn';
    }> = [
      {modelAssetPath: FACE_MODEL_LOCAL, delegate: 'GPU', source: 'local'},
      {modelAssetPath: FACE_MODEL_LOCAL, delegate: 'CPU', source: 'local'},
      {modelAssetPath: FACE_MODEL_CDN, delegate: 'GPU', source: 'cdn'},
      {modelAssetPath: FACE_MODEL_CDN, delegate: 'CPU', source: 'cdn'},
    ];

    let lastError: unknown;
    for (const attempt of attempts) {
      try {
        const instance = await withFilteredMediaPipeInfoLogs(() =>
          this.createFaceFn(fileset, {
            baseOptions: {
              modelAssetPath: attempt.modelAssetPath,
              delegate: attempt.delegate,
            },
            runningMode: 'VIDEO',
            numFaces: 3,
            minFaceDetectionConfidence: 0.55,
            minFacePresenceConfidence: 0.55,
            minTrackingConfidence: 0.5,
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: true,
          }),
        );
        return {instance, source: attempt.source};
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError ?? new Error('All FaceLandmarker initialization attempts failed.');
  }
}

export const visionModelService = new VisionModelService();
