import {describe, expect, it, vi} from 'vitest';
import {CameraService, type MediaDevicesLike} from './cameraService';

function createMockStream(): {
  stream: MediaStream;
  tracks: Array<{
    readyState: string;
    stop: ReturnType<typeof vi.fn>;
    getSettings: () => MediaTrackSettings;
    addEventListener: (type: string, cb: () => void) => void;
    removeEventListener: (type: string, cb: () => void) => void;
    triggerEnded: () => void;
  }>;
} {
  const listeners = new Map<string, Set<() => void>>();
  const track = {
    readyState: 'live',
    stop: vi.fn(() => {
      track.readyState = 'ended';
    }),
    getSettings: () => ({deviceId: 'cam-1', width: 1280, height: 720}),
    addEventListener: (type: string, cb: () => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(cb);
    },
    removeEventListener: (type: string, cb: () => void) => {
      listeners.get(type)?.delete(cb);
    },
    triggerEnded: () => {
      track.readyState = 'ended';
      listeners.get('ended')?.forEach((cb) => cb());
    },
  };

  const stream = {
    getVideoTracks: () => [track as unknown as MediaStreamTrack],
    getTracks: () => [track as unknown as MediaStreamTrack],
  } as unknown as MediaStream;

  return {stream, tracks: [track]};
}

describe('CameraService', () => {
  it('starts in idle state without requesting permission', () => {
    const getUserMedia = vi.fn();
    const service = new CameraService({
      isSecureContext: true,
      mediaDevices: {
        getUserMedia,
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
    });
    expect(service.getState().status).toBe('idle');
    expect(getUserMedia).not.toHaveBeenCalled();
    service.dispose();
  });

  it('prevents duplicate concurrent getUserMedia calls and reuses active stream', async () => {
    const {stream} = createMockStream();
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    const service = new CameraService({
      isSecureContext: true,
      mediaDevices: {
        getUserMedia,
        enumerateDevices: vi.fn().mockResolvedValue([
          {deviceId: 'cam-1', kind: 'videoinput', label: 'Built-in Webcam', groupId: 'g1', toJSON: () => ({})},
        ] as MediaDeviceInfo[]),
      },
    });

    const [s1, s2] = await Promise.all([service.startCamera(), service.startCamera()]);
    expect(s1).toBe(stream);
    expect(s2).toBe(stream);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(service.getState().status).toBe('active');

    // Calling startCamera again when active reuses the stream
    const s3 = await service.startCamera();
    expect(s3).toBe(stream);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    service.dispose();
  });

  it('maps permission denial, missing camera, and insecure origin cleanly', async () => {
    const deniedErr = Object.assign(new Error('Denied'), {name: 'NotAllowedError'});
    const deniedService = new CameraService({
      isSecureContext: true,
      mediaDevices: {
        getUserMedia: vi.fn().mockRejectedValue(deniedErr),
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
    });
    await deniedService.startCamera();
    expect(deniedService.getState().status).toBe('denied');
    expect(deniedService.getState().error?.code).toBe('permission-denied');
    deniedService.dispose();

    const missingErr = Object.assign(new Error('No device'), {name: 'NotFoundError'});
    const missingService = new CameraService({
      isSecureContext: true,
      mediaDevices: {
        getUserMedia: vi.fn().mockRejectedValue(missingErr),
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
    });
    await missingService.startCamera();
    expect(missingService.getState().status).toBe('unavailable');
    expect(missingService.getState().error?.code).toBe('not-found');
    missingService.dispose();

    const insecureService = new CameraService({
      isSecureContext: false,
      mediaDevices: undefined,
    });
    await insecureService.startCamera();
    expect(insecureService.getState().status).toBe('error');
    expect(insecureService.getState().error?.code).toBe('insecure-context');
    insecureService.dispose();
  });

  it('stops tracks on stopCamera, device switch, and handles track interruption', async () => {
    const first = createMockStream();
    const second = createMockStream();
    const getUserMedia = vi
      .fn<MediaDevicesLike['getUserMedia']>()
      .mockResolvedValueOnce(first.stream)
      .mockResolvedValueOnce(second.stream);

    const service = new CameraService({
      isSecureContext: true,
      mediaDevices: {
        getUserMedia,
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
    });

    await service.startCamera();
    expect(service.getState().status).toBe('active');

    await service.switchDevice('cam-2');
    expect(first.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(service.getState().status).toBe('active');

    second.tracks[0].triggerEnded();
    expect(service.getState().status).toBe('interrupted');
    expect(service.getState().stream).toBeNull();

    service.stopCamera();
    expect(service.getState().status).toBe('stopped');
    service.dispose();
  });

  it('tracks tab visibility updates cleanly', () => {
    const service = new CameraService({
      isSecureContext: true,
      mediaDevices: {
        getUserMedia: vi.fn(),
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
    });
    service.setTabVisible(false);
    expect(service.getState().isTabVisible).toBe(false);
    service.setTabVisible(true);
    expect(service.getState().isTabVisible).toBe(true);
    service.dispose();
  });
});
