import {useCallback, useEffect, useState} from 'react';
import {CameraProvider, useCamera} from './app/providers/CameraProvider';
import {SettingsProvider} from './app/providers/SettingsProvider';
import {TopBar} from './components/navigation/TopBar';
import {AirCanvasWorkspace} from './features/air-canvas/AirCanvasWorkspace';
import {FaceTrackingWorkspace} from './features/face-tracking/FaceTrackingWorkspace';
import {GestureLabWorkspace} from './features/gesture-lab/GestureLabWorkspace';
import {OverviewPage} from './features/overview/OverviewPage';
import {SettingsPage} from './features/settings/SettingsPage';
import {VoiceStudioWorkspace} from './features/voice-studio/VoiceStudioWorkspace';
import type {WorkspaceId} from './types/vision';

function MastiMajjaHubShell() {
  const [workspace, setWorkspace] = useState<WorkspaceId>('overview');
  const {camera, stopCamera} = useCamera();

  const handleNavigate = useCallback(
    (next: WorkspaceId) => {
      if (
        (next === 'overview' || next === 'voice-studio' || next === 'settings') &&
        camera.status === 'active'
      ) {
        stopCamera();
      }
      setWorkspace(next);
    },
    [camera.status, stopCamera],
  );

  useEffect(() => {
    const titles: Record<WorkspaceId, string> = {
      overview: 'Masti Majja HUB — Overview',
      'gesture-lab': 'Masti Majja HUB — Gesture Lab',
      'face-tracking': 'Masti Majja HUB — Face Tracking',
      'air-canvas': 'Masti Majja HUB — Air Canvas',
      'voice-studio': 'Masti Majja HUB — Voice Studio',
      settings: 'Masti Majja HUB — Settings',
    };
    document.title = titles[workspace];
  }, [workspace]);

  return (
    <div className="hub-app-shell min-h-screen bg-[#F4F4F5] text-[#111315] dark:bg-[#0D0E11] dark:text-[#F3F4F6]">
      <TopBar activeWorkspace={workspace} onNavigate={handleNavigate} />
      <main id="main-content">
        {workspace === 'overview' && (
          <OverviewPage onOpenWorkspace={handleNavigate} />
        )}
        {workspace === 'gesture-lab' && <GestureLabWorkspace />}
        {workspace === 'face-tracking' && <FaceTrackingWorkspace />}
        {workspace === 'air-canvas' && (
          <AirCanvasWorkspace onExitWorkspace={() => handleNavigate('overview')} />
        )}
        {workspace === 'voice-studio' && <VoiceStudioWorkspace />}
        {workspace === 'settings' && <SettingsPage />}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <SettingsProvider>
      <CameraProvider>
        <MastiMajjaHubShell />
      </CameraProvider>
    </SettingsProvider>
  );
}
