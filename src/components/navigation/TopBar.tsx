import {useCamera} from '../../app/providers/CameraProvider';
import {Sparkles} from 'lucide-react';
import type {WorkspaceId} from '../../types/vision';

interface TopBarProps {
  activeWorkspace: WorkspaceId;
  onNavigate: (workspace: WorkspaceId) => void;
}

const NAV_ITEMS: ReadonlyArray<{id: WorkspaceId; label: string}> = [
  {id: 'overview', label: 'Overview'},
  {id: 'gesture-lab', label: 'Gesture Lab'},
  {id: 'face-tracking', label: 'Face Tracking'},
  {id: 'air-canvas', label: 'Air Canvas'},
  {id: 'voice-studio', label: 'Voice Studio'},
  {id: 'settings', label: 'Settings'},
];

export function TopBar({activeWorkspace, onNavigate}: TopBarProps) {
  const {camera, startCamera, stopCamera} = useCamera();
  const isCameraWorkspace =
    activeWorkspace === 'gesture-lab' ||
    activeWorkspace === 'face-tracking' ||
    activeWorkspace === 'air-canvas';

  const handlePrimaryAction = () => {
    if (!isCameraWorkspace) {
      onNavigate('gesture-lab');
      return;
    }
    if (camera.status === 'active') {
      stopCamera();
    } else {
      void startCamera();
    }
  };

  const primaryLabel = !isCameraWorkspace
    ? 'Open Gesture Lab'
    : camera.status === 'active'
      ? 'Stop Camera'
      : camera.status === 'requesting'
        ? 'Requesting...'
        : 'Start Camera';

  return (
    <header className="hub-topbar sticky top-0 z-40 border-b border-white/60 bg-white/80 backdrop-blur-xl dark:border-[#272B33] dark:bg-[#111016]/85">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:gap-6">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('overview')}
          className="hub-brand flex items-center gap-2 font-display text-base font-extrabold tracking-tight text-[#29233B] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6C4CC2] sm:text-lg dark:text-[#F3F4F6]"
        >
          <span className="hub-brand-mark"><Sparkles className="h-4 w-4" aria-hidden="true" /></span>
          <span>Masti Majja <span className="hub-brand-hub">HUB</span></span>
        </button>

        {/* Zone 2: Clean single-line text navigation links */}
        <nav
          aria-label="Primary workspaces"
          className="hub-desktop-nav hidden items-center gap-1 rounded-full border border-[#E9E3F4] bg-white/65 p-1 md:flex"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeWorkspace === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`rounded-full px-3 py-2 text-xs font-bold transition-all whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6C4CC2] lg:px-3.5 ${
                  active
                    ? 'bg-[#6C4CC2] text-white shadow-[0_5px_14px_rgba(89,57,169,.2)] dark:bg-[#8668D2] dark:text-white'
                    : 'text-[#696276] hover:bg-[#F2EEF9] hover:text-[#33294C] dark:text-[#B7B0C5] dark:hover:bg-[#292437] dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action button */}
        <div className="shrink-0">
          <button
            type="button"
            disabled={camera.status === 'requesting'}
            onClick={handlePrimaryAction}
            className={`hub-header-action rounded-full px-4 py-2.5 text-xs font-bold transition-all whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6C4CC2] ${
              isCameraWorkspace && camera.status === 'active'
                ? 'bg-[#E2696B] text-white hover:bg-[#CA5356]'
                : 'bg-[#6C4CC2] text-white hover:bg-[#5637A5] dark:bg-[#8668D2] dark:text-white dark:hover:bg-[#7355C2]'
            }`}
          >
            {primaryLabel}
          </button>
        </div>
      </div>

      {/* Compact mobile navigation strip */}
      <nav
        aria-label="Mobile workspace navigation"
        className="hub-mobile-nav flex items-center gap-1.5 overflow-x-auto border-t border-[#EAE6F1] px-3 py-2 md:hidden dark:border-[#272B33]"
      >
        {NAV_ITEMS.map((item) => {
          const active = activeWorkspace === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`rounded-full px-3 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-[#6C4CC2] text-white dark:bg-[#8668D2]'
                  : 'bg-transparent text-[#696276] hover:bg-[#F2EEF9] dark:text-[#B7B0C5] dark:hover:bg-[#292437]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
