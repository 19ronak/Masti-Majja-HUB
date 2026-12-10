import type {AppSettings} from '../../types/vision';

const STORAGE_KEY = 'masti-majja-hub.settings.v1';

export const DEFAULT_SETTINGS: AppSettings = {
  selectedDeviceId: '',
  handSensitivity: 'standard',
  showLandmarks: true,
  showPerformancePanel: false,
  defaultBrushSize: 6,
  defaultEraserSize: 22,
  theme: 'dark',
  reducedMotion: false,
  mirrorCamera: true,
};

export function loadSettings(): AppSettings {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return {...DEFAULT_SETTINGS};
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {...DEFAULT_SETTINGS};
    }
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      selectedDeviceId:
        typeof parsed.selectedDeviceId === 'string'
          ? parsed.selectedDeviceId
          : DEFAULT_SETTINGS.selectedDeviceId,
      handSensitivity:
        parsed.handSensitivity === 'low' ||
        parsed.handSensitivity === 'standard' ||
        parsed.handSensitivity === 'high'
          ? parsed.handSensitivity
          : DEFAULT_SETTINGS.handSensitivity,
      showLandmarks:
        typeof parsed.showLandmarks === 'boolean'
          ? parsed.showLandmarks
          : DEFAULT_SETTINGS.showLandmarks,
      showPerformancePanel:
        typeof parsed.showPerformancePanel === 'boolean'
          ? parsed.showPerformancePanel
          : DEFAULT_SETTINGS.showPerformancePanel,
      defaultBrushSize:
        typeof parsed.defaultBrushSize === 'number' &&
        Number.isFinite(parsed.defaultBrushSize) &&
        parsed.defaultBrushSize >= 2 &&
        parsed.defaultBrushSize <= 48
          ? parsed.defaultBrushSize
          : DEFAULT_SETTINGS.defaultBrushSize,
      defaultEraserSize:
        typeof parsed.defaultEraserSize === 'number' &&
        Number.isFinite(parsed.defaultEraserSize) &&
        parsed.defaultEraserSize >= 6 &&
        parsed.defaultEraserSize <= 80
          ? parsed.defaultEraserSize
          : DEFAULT_SETTINGS.defaultEraserSize,
      theme: parsed.theme === 'light' || parsed.theme === 'dark' ? parsed.theme : DEFAULT_SETTINGS.theme,
      reducedMotion:
        typeof parsed.reducedMotion === 'boolean'
          ? parsed.reducedMotion
          : DEFAULT_SETTINGS.reducedMotion,
      mirrorCamera:
        typeof parsed.mirrorCamera === 'boolean'
          ? parsed.mirrorCamera
          : DEFAULT_SETTINGS.mirrorCamera,
    };
  } catch {
    return {...DEFAULT_SETTINGS};
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private-browsing failures without breaking app
  }
}

export function resetSettingsStorage(): AppSettings {
  const next = {...DEFAULT_SETTINGS};
  saveSettings(next);
  return next;
}
