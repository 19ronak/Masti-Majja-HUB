import {useEffect} from 'react';
import {RotateCcw} from 'lucide-react';
import {useCamera} from '../../app/providers/CameraProvider';
import {useSettings} from '../../app/providers/SettingsProvider';
import type {HandSensitivity} from '../../types/vision';

export function SettingsPage() {
  const {settings, updateSettings, resetSettings} = useSettings();
  const {camera, refreshDevices, switchDevice} = useCamera();

  useEffect(() => {
    void refreshDevices();
  }, [refreshDevices]);

  return (
    <div className="hub-workspace-page mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E4E4E7] pb-5 dark:border-[#272B33]">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#111315] dark:text-[#F3F4F6]">
            Settings
          </h1>
          <p className="mt-1 text-sm text-[#52525B] dark:text-[#9CA3AF]">
            Non-sensitive interface and tracking preferences saved locally in your browser.
          </p>
        </div>
        <button
          type="button"
          onClick={resetSettings}
          className="inline-flex items-center gap-2 rounded-lg border border-[#E4E4E7] px-3.5 py-2 text-xs font-medium text-[#111315] transition-colors hover:bg-[#E4E4E7]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C27814] dark:border-[#272B33] dark:text-[#F3F4F6] dark:hover:bg-[#1D2026]"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Reset Defaults
        </button>
      </div>

      <div className="mt-6 space-y-6">
        {/* Camera & Mirroring */}
        <section className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-6 dark:border-[#272B33] dark:bg-[#14161A]">
          <h2 className="font-display text-base font-semibold text-[#111315] dark:text-[#F3F4F6]">
            Camera &amp; Geometry
          </h2>
          <div className="mt-4 space-y-4">
            <div>
              <label
                htmlFor="settings-camera-device"
                className="block text-sm font-medium text-[#111315] dark:text-[#F3F4F6]"
              >
                Preferred Camera Device
              </label>
              <p className="text-xs text-[#52525B] dark:text-[#9CA3AF]">
                Select which video input device to open when starting a workspace camera.
              </p>
              <select
                id="settings-camera-device"
                value={settings.selectedDeviceId}
                onChange={(e) => {
                  const id = e.target.value;
                  updateSettings({selectedDeviceId: id});
                  if (camera.status === 'active' && id) {
                    void switchDevice(id);
                  }
                }}
                className="mt-2 w-full rounded-lg border border-[#E4E4E7] bg-[#F4F4F5] px-3 py-2 text-sm text-[#111315] dark:border-[#272B33] dark:bg-[#1D2026] dark:text-[#F3F4F6]"
              >
                <option value="">System Default Camera</option>
                {camera.devices.map((dev) => (
                  <option key={dev.deviceId} value={dev.deviceId}>
                    {dev.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-[#E4E4E7] pt-4 dark:border-[#272B33]">
              <div>
                <label
                  htmlFor="settings-mirror"
                  className="text-sm font-medium text-[#111315] dark:text-[#F3F4F6]"
                >
                  Mirror Camera Preview
                </label>
                <p className="text-xs text-[#52525B] dark:text-[#9CA3AF]">
                  Mirrors the video preview and canvas pointer visually; anatomical head directions (Your Left / Your Right) always remain true to you.
                </p>
              </div>
              <input
                id="settings-mirror"
                type="checkbox"
                checked={settings.mirrorCamera}
                onChange={(e) => updateSettings({mirrorCamera: e.target.checked})}
                className="h-4 w-4 accent-[#C27814] dark:accent-[#E5A032]"
              />
            </div>

            <div className="border-t border-[#E4E4E7] pt-4 dark:border-[#272B33]">
              <label
                htmlFor="settings-sensitivity"
                className="block text-sm font-medium text-[#111315] dark:text-[#F3F4F6]"
              >
                Hand Tracking Sensitivity
              </label>
              <p className="text-xs text-[#52525B] dark:text-[#9CA3AF]">
                Controls continuous score margins and rolling temporal vote window length.
              </p>
              <select
                id="settings-sensitivity"
                value={settings.handSensitivity}
                onChange={(e) =>
                  updateSettings({handSensitivity: e.target.value as HandSensitivity})
                }
                className="mt-2 w-full rounded-lg border border-[#E4E4E7] bg-[#F4F4F5] px-3 py-2 text-sm text-[#111315] dark:border-[#272B33] dark:bg-[#1D2026] dark:text-[#F3F4F6]"
              >
                <option value="low">Low (Strict separation · 7-frame stability window)</option>
                <option value="standard">Standard (Balanced · 5-frame stability window)</option>
                <option value="high">High (Responsive · 4-frame stability window)</option>
              </select>
            </div>
          </div>
        </section>

        {/* Air Canvas Defaults */}
        <section className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-6 dark:border-[#272B33] dark:bg-[#14161A]">
          <h2 className="font-display text-base font-semibold text-[#111315] dark:text-[#F3F4F6]">
            Air Canvas Defaults
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between text-sm">
                <label
                  htmlFor="settings-brush-size"
                  className="font-medium text-[#111315] dark:text-[#F3F4F6]"
                >
                  Default Brush Size
                </label>
                <span className="font-mono tabular-nums text-[#52525B] dark:text-[#9CA3AF]">
                  {settings.defaultBrushSize} px
                </span>
              </div>
              <input
                id="settings-brush-size"
                type="range"
                min={2}
                max={48}
                value={settings.defaultBrushSize}
                onChange={(e) =>
                  updateSettings({defaultBrushSize: Number(e.target.value)})
                }
                className="mt-2 w-full accent-[#C27814] dark:accent-[#E5A032]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-sm">
                <label
                  htmlFor="settings-eraser-size"
                  className="font-medium text-[#111315] dark:text-[#F3F4F6]"
                >
                  Default Eraser Size
                </label>
                <span className="font-mono tabular-nums text-[#52525B] dark:text-[#9CA3AF]">
                  {settings.defaultEraserSize} px
                </span>
              </div>
              <input
                id="settings-eraser-size"
                type="range"
                min={6}
                max={80}
                value={settings.defaultEraserSize}
                onChange={(e) =>
                  updateSettings({defaultEraserSize: Number(e.target.value)})
                }
                className="mt-2 w-full accent-[#B83A3A] dark:accent-[#E05D5D]"
              />
            </div>
          </div>
        </section>

        {/* Interface & Accessibility */}
        <section className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-6 dark:border-[#272B33] dark:bg-[#14161A]">
          <h2 className="font-display text-base font-semibold text-[#111315] dark:text-[#F3F4F6]">
            Display &amp; Accessibility
          </h2>
          <div className="mt-4 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <span className="text-sm font-medium text-[#111315] dark:text-[#F3F4F6]">
                  Theme
                </span>
                <p className="text-xs text-[#52525B] dark:text-[#9CA3AF]">
                  Choose graphite dark or crisp neutral light studio surfaces.
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-[#E4E4E7] p-1 dark:bg-[#1D2026]">
                <button
                  type="button"
                  onClick={() => updateSettings({theme: 'dark'})}
                  aria-pressed={settings.theme === 'dark'}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    settings.theme === 'dark'
                      ? 'bg-[#272B33] text-[#F3F4F6]'
                      : 'text-[#52525B] hover:text-[#111315] dark:text-[#9CA3AF]'
                  }`}
                >
                  Dark
                </button>
                <button
                  type="button"
                  onClick={() => updateSettings({theme: 'light'})}
                  aria-pressed={settings.theme === 'light'}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    settings.theme === 'light'
                      ? 'bg-[#FFFFFF] text-[#111315] shadow-sm'
                      : 'text-[#52525B] hover:text-[#111315] dark:text-[#9CA3AF]'
                  }`}
                >
                  Light
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-[#E4E4E7] pt-4 dark:border-[#272B33]">
              <div>
                <label
                  htmlFor="settings-landmarks"
                  className="text-sm font-medium text-[#111315] dark:text-[#F3F4F6]"
                >
                  Show Landmark Overlays
                </label>
                <p className="text-xs text-[#52525B] dark:text-[#9CA3AF]">
                  Draws hand skeletons and face contour overlays onto the live stage.
                </p>
              </div>
              <input
                id="settings-landmarks"
                type="checkbox"
                checked={settings.showLandmarks}
                onChange={(e) => updateSettings({showLandmarks: e.target.checked})}
                className="h-4 w-4 accent-[#C27814] dark:accent-[#E5A032]"
              />
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-[#E4E4E7] pt-4 dark:border-[#272B33]">
              <div>
                <label
                  htmlFor="settings-perf-panel"
                  className="text-sm font-medium text-[#111315] dark:text-[#F3F4F6]"
                >
                  Expand Performance Telemetry by Default
                </label>
                <p className="text-xs text-[#52525B] dark:text-[#9CA3AF]">
                  Automatically opens measured FPS and latency metrics inside workspaces.
                </p>
              </div>
              <input
                id="settings-perf-panel"
                type="checkbox"
                checked={settings.showPerformancePanel}
                onChange={(e) =>
                  updateSettings({showPerformancePanel: e.target.checked})
                }
                className="h-4 w-4 accent-[#C27814] dark:accent-[#E5A032]"
              />
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-[#E4E4E7] pt-4 dark:border-[#272B33]">
              <div>
                <label
                  htmlFor="settings-reduced-motion"
                  className="text-sm font-medium text-[#111315] dark:text-[#F3F4F6]"
                >
                  Reduced Motion
                </label>
                <p className="text-xs text-[#52525B] dark:text-[#9CA3AF]">
                  Disables UI transitions in addition to your system prefers-reduced-motion setting.
                </p>
              </div>
              <input
                id="settings-reduced-motion"
                type="checkbox"
                checked={settings.reducedMotion}
                onChange={(e) => updateSettings({reducedMotion: e.target.checked})}
                className="h-4 w-4 accent-[#C27814] dark:accent-[#E5A032]"
              />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
