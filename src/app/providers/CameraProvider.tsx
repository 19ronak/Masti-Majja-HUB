import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {CameraService} from '../../services/camera/cameraService';
import type {CameraState} from '../../types/vision';
import {useSettings} from './SettingsProvider';

interface CameraContextValue {
  camera: CameraState;
  startCamera: (deviceId?: string) => Promise<MediaStream | null>;
  stopCamera: () => void;
  switchDevice: (deviceId: string) => Promise<MediaStream | null>;
  refreshDevices: () => Promise<void>;
}

const CameraContext = createContext<CameraContextValue | null>(null);

export function CameraProvider({children}: {children: React.ReactNode}) {
  const {settings, updateSettings} = useSettings();
  const serviceRef = useRef<CameraService | null>(null);
  if (!serviceRef.current) {
    serviceRef.current = new CameraService();
  }

  const [camera, setCamera] = useState<CameraState>(() =>
    serviceRef.current!.getState(),
  );

  useEffect(() => {
    const service = serviceRef.current!;
    const unsubscribe = service.subscribe(setCamera);

    const handleVisibility = () => {
      service.setTabVisible(document.visibilityState !== 'hidden');
    };
    const handleUnload = () => {
      service.stopCamera();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handleUnload);

    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handleUnload);
      service.dispose();
    };
  }, []);

  const startCamera = useCallback(
    async (deviceId?: string) => {
      const targetId = deviceId ?? (settings.selectedDeviceId || undefined);
      return serviceRef.current!.startCamera(targetId);
    },
    [settings.selectedDeviceId],
  );

  const stopCamera = useCallback(() => {
    serviceRef.current!.stopCamera();
  }, []);

  const switchDevice = useCallback(
    async (deviceId: string) => {
      updateSettings({selectedDeviceId: deviceId});
      return serviceRef.current!.switchDevice(deviceId);
    },
    [updateSettings],
  );

  const refreshDevices = useCallback(async () => {
    await serviceRef.current!.refreshDevices();
  }, []);

  const value = useMemo<CameraContextValue>(
    () => ({
      camera,
      startCamera,
      stopCamera,
      switchDevice,
      refreshDevices,
    }),
    [camera, startCamera, stopCamera, switchDevice, refreshDevices],
  );

  return (
    <CameraContext.Provider value={value}>{children}</CameraContext.Provider>
  );
}

export function useCamera(): CameraContextValue {
  const ctx = useContext(CameraContext);
  if (!ctx) {
    throw new Error('useCamera must be used within CameraProvider');
  }
  return ctx;
}
