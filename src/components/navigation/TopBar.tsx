import {useCamera} from '../../app/providers/CameraProvider';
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
    <header className="sticky top-0 z-40 border-b border-[#E4E4E7] bg-[#FFFFFF]/95 backdrop-blur-sm dark:border-[#272B33] dark:bg-[#0D0E11]/95">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-4 py-3 sm:px-6">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('overview')}
          className="font-display text-lg font-bold tracking-tight text-[#111315] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C27814] dark:text-[#F3F4F6] dark:focus-visible:outline-[#E5A032]"
        >
          Masti मज्जा HUB
        </button>

        {/* Zone 2: Clean single-line text navigation links */}
        <nav
          aria-label="Primary workspaces"
          className="hidden items-center gap-6 md:flex"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeWorkspace === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`border-b-2 py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C27814] dark:focus-visible:outline-[#E5A032] ${
                  active
                    ? 'border-[#C27814] text-[#111315] dark:border-[#E5A032] dark:text-[#F3F4F6]'
                    : 'border-transparent text-[#52525B] hover:text-[#111315] dark:text-[#9CA3AF] dark:hover:text-[#F3F4F6]'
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
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C27814] dark:focus-visible:outline-[#E5A032] ${
              isCameraWorkspace && camera.status === 'active'
                ? 'bg-[#B83A3A] text-white hover:bg-[#C94A4A]'
                : 'bg-[#C27814] text-white hover:bg-[#A3620D] dark:bg-[#E5A032] dark:text-[#0D0E11] dark:hover:bg-[#EEB24D]'
            }`}
          >
            {primaryLabel}
          </button>
        </div>
      </div>

      {/* Compact mobile navigation strip */}
      <nav
        aria-label="Mobile workspace navigation"
        className="flex items-center gap-4 overflow-x-auto border-t border-[#E4E4E7] px-4 py-2 md:hidden dark:border-[#272B33]"
      >
        {NAV_ITEMS.map((item) => {
          const active = activeWorkspace === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`border-b-2 pb-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                active
                  ? 'border-[#C27814] text-[#111315] dark:border-[#E5A032] dark:text-[#F3F4F6]'
                  : 'border-transparent text-[#52525B] dark:text-[#9CA3AF]'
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
