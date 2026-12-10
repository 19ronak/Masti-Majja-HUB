import fs from 'node:fs';
import path from 'node:path';
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {VoiceStudioWorkspace} from '../../features/voice-studio/VoiceStudioWorkspace';
import {
  getMicrophoneDiagnostics,
  mapMicrophoneError,
  startMicrophoneAnalyser,
} from './speechRecognitionService';

function createFakeStream() {
  const listeners = new Map<string, Set<() => void>>();
  const track = {
    kind: 'audio',
    readyState: 'live' as MediaStreamTrackState,
    stop: vi.fn(function (this: {readyState: string}) {
      this.readyState = 'ended';
    }),
    addEventListener: vi.fn((ev: string, cb: () => void) => {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev)!.add(cb);
    }),
    removeEventListener: vi.fn((ev: string, cb: () => void) => {
      listeners.get(ev)?.delete(cb);
    }),
    triggerEnded: function () {
      this.readyState = 'ended';
      listeners.get('ended')?.forEach((cb) => cb());
    },
  };
  const stream = {
    getTracks: () => [track],
    getAudioTracks: () => [track],
  } as unknown as MediaStream;
  return {stream, track};
}

describe('speechRecognitionService & Voice Studio microphone permissions', () => {
  const origIsSecure = window.isSecureContext;

  beforeEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window, 'isSecureContext', {
      configurable: true,
      value: true,
    });
    Object.defineProperty(document, 'permissionsPolicy', {
      configurable: true,
      value: {allowsFeature: vi.fn(() => true)},
    });
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: {
        query: vi.fn().mockResolvedValue({state: 'prompt'}),
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(window, 'isSecureContext', {
      configurable: true,
      value: origIsSecure,
    });
  });

  it('declares both microphone and camera cleanly without duplicates in root metadata.json', () => {
    const raw = fs.readFileSync(
      path.resolve(process.cwd(), 'metadata.json'),
      'utf8',
    );
    const meta = JSON.parse(raw) as {
      name: string;
      requestFramePermissions: string[];
    };
    expect(meta.name).toBe('Masti मज्जा HUB');
    expect(meta.requestFramePermissions).toContain('microphone');
    expect(meta.requestFramePermissions).toContain('camera');
    expect(new Set(meta.requestFramePermissions).size).toBe(
      meta.requestFramePermissions.length,
    );
  });

  it('uses plain { audio: true } when no deviceId is selected and { exact } when selected', async () => {
    const fake = createFakeStream();
    const getUserMedia = vi.fn().mockResolvedValue(fake.stream);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia,
        enumerateDevices: vi.fn().mockResolvedValue([]),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    const handleDefault = await startMicrophoneAnalyser();
    expect(getUserMedia).toHaveBeenLastCalledWith({
      audio: expect.objectContaining({
        channelCount: {ideal: 1},
        sampleRate: {ideal: 16000},
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      }),
    });
    expect(handleDefault.isActive()).toBe(true);
    handleDefault.stop();
    expect(fake.track.stop).toHaveBeenCalledTimes(1);
    expect(handleDefault.isActive()).toBe(false);

    const fake2 = createFakeStream();
    getUserMedia.mockResolvedValueOnce(fake2.stream);
    const handleSpecific = await startMicrophoneAnalyser('mic-usb-1');
    expect(getUserMedia).toHaveBeenLastCalledWith({
      audio: expect.objectContaining({
        deviceId: {exact: 'mic-usb-1'},
        channelCount: {ideal: 1},
        sampleRate: {ideal: 16000},
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      }),
    });
    handleSpecific.stop();
  });

  it('fires onTrackEnded when microphone disconnects mid-recording', async () => {
    const fake = createFakeStream();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue(fake.stream),
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
    });

    const onEnded = vi.fn();
    const handle = await startMicrophoneAnalyser(undefined, onEnded);
    fake.track.triggerEnded();
    expect(onEnded).toHaveBeenCalledTimes(1);
    handle.stop();
  });

  it('collects read-only diagnostics without invoking getUserMedia', async () => {
    const getUserMedia = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia,
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
    });
    const diag = await getMicrophoneDiagnostics();
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(diag.isSecureContext).toBe(true);
    expect(diag.hasMediaDevices).toBe(true);
    expect(diag.hasGetUserMedia).toBe(true);
    expect(diag.permissionsPolicyMic).toBe(true);
    expect(diag.permissionState).toBe('prompt');
  });

  it('distinguishes every microphone failure mode clearly', () => {
    const insecure = mapMicrophoneError(new Error('x'), {
      isSecureContext: false,
    });
    expect(insecure.reason).toBe('insecure-context');

    const noApi = mapMicrophoneError(new Error('x'), {
      isSecureContext: true,
      hasMediaDevices: false,
      hasGetUserMedia: false,
    });
    expect(noApi.reason).toBe('api-unsupported');

    const iframeBlocked = mapMicrophoneError(
      Object.assign(new Error('Denied by policy'), {name: 'NotAllowedError'}),
      {
        isSecureContext: true,
        hasMediaDevices: true,
        hasGetUserMedia: true,
        isEmbeddedIframe: true,
        permissionsPolicyMic: false,
      },
    );
    expect(iframeBlocked.reason).toBe('iframe-policy-blocked');
    expect(iframeBlocked.code).toBe('not-permitted');

    const browserDenied = mapMicrophoneError(
      Object.assign(new Error('Denied'), {name: 'NotAllowedError'}),
      {
        isSecureContext: true,
        hasMediaDevices: true,
        hasGetUserMedia: true,
        permissionsPolicyMic: true,
        permissionState: 'denied',
      },
    );
    expect(browserDenied.reason).toBe('browser-denied');

    const noMic = mapMicrophoneError(
      Object.assign(new Error('None'), {name: 'NotFoundError'}),
      {isSecureContext: true, hasMediaDevices: true, hasGetUserMedia: true},
    );
    expect(noMic.reason).toBe('no-device');
    expect(noMic.code).toBe('unavailable');

    const busy = mapMicrophoneError(
      Object.assign(new Error('In use'), {name: 'NotReadableError'}),
      {isSecureContext: true, hasMediaDevices: true, hasGetUserMedia: true},
    );
    expect(busy.reason).toBe('hardware-busy');

    const overconstrained = mapMicrophoneError(
      Object.assign(new Error('Constraint'), {name: 'OverconstrainedError'}),
      {isSecureContext: true, hasMediaDevices: true, hasGetUserMedia: true},
    );
    expect(overconstrained.reason).toBe('overconstrained');

    const secErr = mapMicrophoneError(
      Object.assign(new Error('Sec'), {name: 'SecurityError'}),
      {
        isSecureContext: true,
        hasMediaDevices: true,
        hasGetUserMedia: true,
        permissionsPolicyMic: true,
      },
    );
    expect(secErr.reason).toBe('security-error');

    const aborted = mapMicrophoneError(
      Object.assign(new Error('Abort'), {name: 'AbortError'}),
      {isSecureContext: true, hasMediaDevices: true, hasGetUserMedia: true},
    );
    expect(aborted.reason).toBe('aborted');

    const disconnected = mapMicrophoneError(
      Object.assign(new Error('Gone'), {name: 'DeviceDisconnectedError'}),
      {isSecureContext: true, hasMediaDevices: true, hasGetUserMedia: true},
    );
    expect(disconnected.reason).toBe('device-disconnected');
  });

  it('handles full Voice Studio lifecycle: no auto-prompt, start, pause, resume, stop, repeated sessions, disconnect & unmount cleanup', async () => {
    const fake1 = createFakeStream();
    const fake2 = createFakeStream();
    const getUserMedia = vi
      .fn()
      .mockResolvedValueOnce(fake1.stream)
      .mockResolvedValueOnce(fake2.stream);

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia,
        enumerateDevices: vi.fn().mockResolvedValue([
          {deviceId: 'mic-1', kind: 'audioinput', label: 'Studio USB Mic'},
        ]),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    const {unmount} = render(<VoiceStudioWorkspace />);
    await waitFor(() => {
      expect(screen.getByTestId('mic-permission-status')).toHaveTextContent(
        'Permission required',
      );
    });
    expect(getUserMedia).not.toHaveBeenCalled();

    // Open diagnostics panel safely without calling getUserMedia
    fireEvent.click(screen.getByRole('button', {name: /Mic Diagnostics/i}));
    expect(screen.getByTestId('mic-diagnostics-panel')).toBeInTheDocument();
    expect(getUserMedia).not.toHaveBeenCalled();

    // Start Recording -> explicit user gesture calls getUserMedia({ audio: true })
    fireEvent.click(screen.getByRole('button', {name: /Start Recording/i}));
    await waitFor(() => {
      expect(screen.getByTestId('mic-permission-status')).toHaveTextContent(
        'Recording active',
      );
    });
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    // Pause -> Resume keeps live track without re-prompting
    fireEvent.click(screen.getByRole('button', {name: /^Pause$/i}));
    await waitFor(() => {
      expect(screen.getByRole('button', {name: /^Resume$/i})).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', {name: /^Resume$/i}));
    await waitFor(() => {
      expect(screen.getByTestId('mic-permission-status')).toHaveTextContent(
        'Recording active',
      );
    });
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    // Stop cleanly stops track 1
    fireEvent.click(screen.getByRole('button', {name: /^Stop$/i}));
    expect(fake1.track.stop).toHaveBeenCalledTimes(1);

    // Start second session cleanly creates track 2; simulate mid-stream hardware disconnect
    fireEvent.click(screen.getByRole('button', {name: /Start Recording/i}));
    await waitFor(() => {
      expect(getUserMedia).toHaveBeenCalledTimes(2);
    });

    await act(async () => {
      fake2.track.triggerEnded();
    });
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/disconnected/i);
    });

    unmount();
    expect(fake2.track.stop).toHaveBeenCalled();
  });
});
