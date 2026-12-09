import {AlertTriangle, Camera, RefreshCw, ShieldAlert, VideoOff} from 'lucide-react';
import type {CameraState, ModelLoadState} from '../../types/vision';

interface CameraStateOverlayProps {
  camera: CameraState;
  modelState: ModelLoadState;
  workspaceName: string;
  onStartCamera: () => void;
  onRetryModel?: () => void;
}

export function CameraStateOverlay({
  camera,
  modelState,
  workspaceName,
  onStartCamera,
  onRetryModel,
}: CameraStateOverlayProps) {
  if (camera.status === 'active' && modelState.status === 'ready') {
    return null;
  }

  // Model loading or error while camera is active
  if (camera.status === 'active') {
    if (modelState.status === 'loading') {
      return (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-x-4 bottom-4 z-20 flex items-center justify-between gap-4 rounded-lg border border-[#272B33] bg-[#14161A]/92 px-4 py-3 text-sm text-[#F3F4F6] backdrop-blur-sm"
        >
          <span>Loading on-device vision runtime for {workspaceName}...</span>
          <span className="font-mono text-xs text-[#E5A032]">Initializing</span>
        </div>
      );
    }

    if (modelState.status === 'error') {
      return (
        <div
          role="alert"
          className="absolute inset-0 z-20 flex items-center justify-center bg-[#0D0E11]/88 p-6 backdrop-blur-sm"
        >
          <div className="max-w-md rounded-xl border border-[#E05D5D]/50 bg-[#14161A] p-6 text-[#F3F4F6]">
            <div className="mb-3 flex items-center gap-2 text-[#F08A8A]">
              <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
              <h3 className="font-display text-base font-semibold">
                Vision model failed to load
              </h3>
            </div>
            <p className="mb-5 text-sm leading-relaxed text-[#9CA3AF]">
              {modelState.error ??
                'Unable to initialize the on-device vision model assets in this browser.'}
            </p>
            {onRetryModel && (
              <button
                type="button"
                onClick={onRetryModel}
                className="inline-flex items-center gap-2 rounded-lg bg-[#E5A032] px-4 py-2 text-sm font-medium text-[#0D0E11] transition-colors hover:bg-[#EEB24D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A032]"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Retry model load
              </button>
            )}
          </div>
        </div>
      );
    }
    return null;
  }

  // Camera non-active states
  const isErrorState =
    camera.status === 'denied' ||
    camera.status === 'unavailable' ||
    camera.status === 'busy' ||
    camera.status === 'interrupted' ||
    camera.status === 'error';

  const Icon =
    camera.status === 'denied'
      ? ShieldAlert
      : camera.status === 'unavailable' || camera.status === 'stopped'
        ? VideoOff
        : isErrorState
          ? AlertTriangle
          : Camera;

  const heading = (() => {
    if (camera.error) return camera.error.title;
    switch (camera.status) {
      case 'requesting':
        return 'Waiting for camera permission';
      case 'stopped':
        return 'Camera stopped';
      case 'idle':
      default:
        return `Start camera for ${workspaceName}`;
    }
  })();

  const description = (() => {
    if (camera.error) return camera.error.message;
    switch (camera.status) {
      case 'requesting':
        return 'Approve the browser camera prompt to begin local on-device tracking.';
      case 'stopped':
        return 'The webcam stream has been released. Start the camera again whenever you are ready.';
      case 'idle':
      default:
        return 'All frames stay in your browser and are never uploaded. Grant camera access to begin real-time tracking.';
    }
  })();

  const actionLabel = camera.error
    ? camera.error.recoveryActionLabel
    : camera.status === 'stopped'
      ? 'Restart Camera'
      : 'Start Camera';

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#F4F4F5]/95 p-6 dark:bg-[#0D0E11]/95">
      <div className="max-w-md rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-6 text-[#111315] dark:border-[#272B33] dark:bg-[#14161A] dark:text-[#F3F4F6]">
        <div
          className={`mb-3 flex items-center gap-2.5 ${
            isErrorState
              ? 'text-[#B5700F] dark:text-[#E5A032]'
              : 'text-[#C27814] dark:text-[#E5A032]'
          }`}
        >
          <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
          <h3 className="font-display text-base font-semibold">{heading}</h3>
        </div>
        <p className="mb-5 text-sm leading-relaxed text-[#52525B] dark:text-[#9CA3AF]">
          {description}
        </p>
        <button
          type="button"
          disabled={camera.status === 'requesting'}
          onClick={onStartCamera}
          className="inline-flex items-center gap-2 rounded-lg bg-[#C27814] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#A3620D] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C27814] dark:bg-[#E5A032] dark:text-[#0D0E11] dark:hover:bg-[#EEB24D]"
        >
          <Camera className="h-4 w-4" aria-hidden="true" />
          {camera.status === 'requesting' ? 'Requesting access...' : actionLabel}
        </button>
      </div>
    </div>
  );
}
