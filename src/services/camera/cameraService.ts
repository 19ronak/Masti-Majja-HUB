import type {
  CameraDeviceInfo,
  CameraErrorInfo,
  CameraState,
  CameraStatus,
} from '../../types/vision';

export interface MediaDevicesLike {
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>;
  enumerateDevices(): Promise<MediaDeviceInfo[]>;
  addEventListener?(type: string, listener: EventListenerOrEventListenerObject): void;
  removeEventListener?(type: string, listener: EventListenerOrEventListenerObject): void;
}

export interface CameraServiceEnvironment {
  mediaDevices?: MediaDevicesLike;
  isSecureContext: boolean;
}

function getDefaultEnvironment(): CameraServiceEnvironment {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const win = typeof window !== 'undefined' ? window : undefined;
  return {
    mediaDevices: nav?.mediaDevices,
    isSecureContext: win ? win.isSecureContext : true,
  };
}

export function mapCameraError(err: unknown, env: CameraServiceEnvironment): {
  status: CameraStatus;
  error: CameraErrorInfo;
} {
  if (!env.isSecureContext) {
    return {
      status: 'error',
      error: {
        code: 'insecure-context',
        title: 'Secure context required',
        message:
          'Camera access requires HTTPS or localhost. Serve this app over HTTPS or http://localhost to enable webcam tracking.',
        recoveryActionLabel: 'Review connection',
      },
    };
  }

  if (!env.mediaDevices || typeof env.mediaDevices.getUserMedia !== 'function') {
    return {
      status: 'error',
      error: {
        code: 'unsupported',
        title: 'Camera API unavailable',
        message:
          'This browser does not support navigator.mediaDevices.getUserMedia. Use a current Chromium, Firefox, or Safari release.',
        recoveryActionLabel: 'Retry check',
      },
    };
  }

  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as {name: unknown}).name)
      : '';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return {
      status: 'denied',
      error: {
        code: 'permission-denied',
        title: 'Camera permission denied',
        message:
          'Allow camera access in your browser site settings, then try starting the camera again.',
        recoveryActionLabel: 'Try again',
      },
    };
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      status: 'unavailable',
      error: {
        code: 'not-found',
        title: 'No camera detected',
        message:
          'No video input device was found. Connect a webcam or verify system camera privacy permissions.',
        recoveryActionLabel: 'Check for devices',
      },
    };
  }

  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      status: 'busy',
      error: {
        code: 'device-busy',
        title: 'Camera is busy or unavailable',
        message:
          'Another application or browser tab may be using the camera. Close other video apps and retry.',
        recoveryActionLabel: 'Retry camera',
      },
    };
  }

  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return {
      status: 'error',
      error: {
        code: 'overconstrained',
        title: 'Selected camera settings unsupported',
        message:
          'The chosen camera could not satisfy the requested constraints. Try switching devices or resetting to default camera.',
        recoveryActionLabel: 'Use default camera',
      },
    };
  }

  if (name === 'SecurityError') {
    return {
      status: 'denied',
      error: {
        code: 'insecure-context',
        title: 'Camera blocked by browser policy',
        message:
          'Browser security policy blocked webcam access on this origin or iframe.',
        recoveryActionLabel: 'Retry check',
      },
    };
  }

  return {
    status: 'error',
    error: {
      code: 'unknown',
      title: 'Unable to start camera',
      message:
        err instanceof Error && err.message
          ? err.message
          : 'An unexpected error occurred while accessing the camera.',
      recoveryActionLabel: 'Retry camera',
    },
  };
}

export type CameraStateListener = (state: CameraState) => void;

export class CameraService {
  private env: CameraServiceEnvironment;
  private state: CameraState;
  private listeners = new Set<CameraStateListener>();
  private pendingAcquisition: Promise<MediaStream | null> | null = null;
  private boundTrackEndHandlers = new Map<MediaStreamTrack, () => void>();
  private deviceChangeHandler: (() => void) | null = null;

  constructor(env?: Partial<CameraServiceEnvironment>) {
    const defaults = getDefaultEnvironment();
    this.env = {
      mediaDevices: env?.mediaDevices ?? defaults.mediaDevices,
      isSecureContext: env?.isSecureContext ?? defaults.isSecureContext,
    };
    this.state = {
      status: 'idle',
      stream: null,
      devices: [],
      activeDeviceId: null,
      error: null,
      isTabVisible:
        typeof document !== 'undefined' ? document.visibilityState !== 'hidden' : true,
      resolution: null,
    };

    if (this.env.mediaDevices?.addEventListener) {
      this.deviceChangeHandler = () => {
        void this.refreshDevices();
      };
      this.env.mediaDevices.addEventListener('devicechange', this.deviceChangeHandler);
    }
  }

  getState(): CameraState {
    return this.state;
  }

  subscribe(listener: CameraStateListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setTabVisible(visible: boolean): void {
    if (this.state.isTabVisible === visible) return;
    this.updateState({isTabVisible: visible});
  }

  async refreshDevices(): Promise<CameraDeviceInfo[]> {
    if (!this.env.mediaDevices || typeof this.env.mediaDevices.enumerateDevices !== 'function') {
      return [];
    }
    try {
      const all = await this.env.mediaDevices.enumerateDevices();
      const cameras: CameraDeviceInfo[] = all
        .filter((d) => d.kind === 'videoinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Camera ${idx + 1}`,
        }));
      this.updateState({devices: cameras});
      return cameras;
    } catch {
      return this.state.devices;
    }
  }

  async startCamera(preferredDeviceId?: string): Promise<MediaStream | null> {
    const requestedId = preferredDeviceId || '';

    // Prevent duplicate concurrent getUserMedia calls
    if (this.pendingAcquisition) {
      return this.pendingAcquisition;
    }

    // Reuse existing active stream if same device (or no specific device requested)
    if (this.state.status === 'active' && this.state.stream) {
      const hasLiveTrack = this.state.stream
        .getVideoTracks()
        .some((t) => t.readyState === 'live');
      if (hasLiveTrack && (!requestedId || requestedId === this.state.activeDeviceId)) {
        return this.state.stream;
      }
    }

    if (!this.env.isSecureContext) {
      const mapped = mapCameraError(new Error('Insecure context'), this.env);
      this.updateState({status: mapped.status, error: mapped.error, stream: null});
      return null;
    }

    if (!this.env.mediaDevices || typeof this.env.mediaDevices.getUserMedia !== 'function') {
      const mapped = mapCameraError(new Error('Unsupported'), this.env);
      this.updateState({status: mapped.status, error: mapped.error, stream: null});
      return null;
    }

    // Stop any previous stream cleanly before acquiring a new one (e.g. device switch)
    this.releaseStreamInternal();
    this.updateState({status: 'requesting', error: null});

    const videoConstraint: MediaTrackConstraints = {
      width: {ideal: 1280},
      height: {ideal: 720},
      frameRate: {ideal: 30, max: 60},
    };
    if (requestedId) {
      videoConstraint.deviceId = {exact: requestedId};
    } else {
      videoConstraint.facingMode = 'user';
    }

    const acquisition = (async () => {
      try {
        const stream = await this.env.mediaDevices!.getUserMedia({
          video: videoConstraint,
          audio: false,
        });

        const tracks = stream.getVideoTracks();
        if (tracks.length === 0) {
          stream.getTracks().forEach((t) => t.stop());
          this.updateState({
            status: 'unavailable',
            stream: null,
            error: {
              code: 'not-found',
              title: 'No video track returned',
              message: 'The camera opened without an active video track.',
              recoveryActionLabel: 'Retry camera',
            },
          });
          return null;
        }

        const primaryTrack = tracks[0];
        const settings =
          typeof primaryTrack.getSettings === 'function' ? primaryTrack.getSettings() : {};
        const activeDeviceId =
          typeof settings.deviceId === 'string' && settings.deviceId.length > 0
            ? settings.deviceId
            : requestedId || null;

        const resolution =
          typeof settings.width === 'number' && typeof settings.height === 'number'
            ? {width: settings.width, height: settings.height}
            : null;

        tracks.forEach((track) => {
          const onEnded = () => {
            this.handleTrackInterrupted();
          };
          this.boundTrackEndHandlers.set(track, onEnded);
          track.addEventListener('ended', onEnded);
        });

        this.updateState({
          status: 'active',
          stream,
          activeDeviceId,
          error: null,
          resolution,
        });

        void this.refreshDevices();
        return stream;
      } catch (err) {
        const mapped = mapCameraError(err, this.env);
        this.updateState({
          status: mapped.status,
          stream: null,
          error: mapped.error,
          resolution: null,
        });
        return null;
      } finally {
        this.pendingAcquisition = null;
      }
    })();

    this.pendingAcquisition = acquisition;
    return acquisition;
  }

  async switchDevice(deviceId: string): Promise<MediaStream | null> {
    if (deviceId === this.state.activeDeviceId && this.state.status === 'active') {
      return this.state.stream;
    }
    return this.startCamera(deviceId);
  }

  stopCamera(): void {
    this.releaseStreamInternal();
    const nextStatus: CameraStatus =
      this.state.status === 'idle' ? 'idle' : 'stopped';
    this.updateState({
      status: nextStatus,
      stream: null,
      error: null,
      resolution: null,
    });
  }

  dispose(): void {
    this.releaseStreamInternal();
    if (this.env.mediaDevices?.removeEventListener && this.deviceChangeHandler) {
      this.env.mediaDevices.removeEventListener('devicechange', this.deviceChangeHandler);
      this.deviceChangeHandler = null;
    }
    this.listeners.clear();
  }

  private handleTrackInterrupted(): void {
    this.releaseStreamInternal();
    this.updateState({
      status: 'interrupted',
      stream: null,
      resolution: null,
      error: {
        code: 'stream-interrupted',
        title: 'Camera connection interrupted',
        message:
          'The camera stream ended unexpectedly (device disconnected or revoked). Reconnect your camera and restart.',
        recoveryActionLabel: 'Restart camera',
      },
    });
  }

  private releaseStreamInternal(): void {
    for (const [track, handler] of this.boundTrackEndHandlers.entries()) {
      track.removeEventListener('ended', handler);
    }
    this.boundTrackEndHandlers.clear();

    if (this.state.stream) {
      this.state.stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors during cleanup
        }
      });
    }
  }

  private updateState(partial: Partial<CameraState>): void {
    this.state = {...this.state, ...partial};
    this.listeners.forEach((listener) => listener(this.state));
  }
}
