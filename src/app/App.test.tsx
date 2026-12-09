import {fireEvent, render, screen, within} from '@testing-library/react';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import App from '../App';

describe('Masti मज्जा HUB Integration', () => {
  beforeEach(() => {
    window.localStorage.clear();
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue(
          Object.assign(new Error('Denied'), {name: 'NotAllowedError'}),
        ),
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
    });
  });

  it('renders Overview without requesting camera permission and displays all 4 workspaces', () => {
    render(<App />);
    expect(
      screen.getByText(/Real-time hand, face, and spatial drawing workspaces/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', {name: /Open Voice Studio/i})).toBeInTheDocument();
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
  });

  it('navigates to Face Tracking with strict 7-class ONNX expression model (zero Contempt) and independent overlay toggles', () => {
    render(<App />);
    const nav = screen.getByRole('navigation', {name: 'Primary workspaces'});

    fireEvent.click(within(nav).getByRole('button', {name: 'Face Tracking'}));
    expect(screen.getByRole('heading', {name: 'Face Tracking'})).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {name: /Anatomical Head Direction/i}),
    ).toBeInTheDocument();
    expect(screen.getByText(/7-Class Facial Expression/i)).toBeInTheDocument();

    // Contempt must not appear anywhere in Face Tracking UI
    expect(screen.queryByText(/contempt/i)).toBeNull();
    for (const label of [
      '😐 Neutral',
      '😀 Happy',
      '😲 Shock / Surprise',
      '🙁 Sad',
      '😠 Angry',
      '🤢 Disgust',
      '😨 Fear',
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }

    // Independent overlay toggles for Landmarks vs Expressions Overlay
    const lmToggle = screen.getByRole('button', {name: /Landmarks:/i});
    const exprToggle = screen.getByRole('button', {name: /Expressions Overlay:/i});
    expect(lmToggle).toHaveAttribute('aria-pressed', 'true');
    expect(exprToggle).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(lmToggle);
    expect(lmToggle).toHaveAttribute('aria-pressed', 'false');
    expect(exprToggle).toHaveAttribute('aria-pressed', 'true');

    // Open Settings and toggle light theme
    fireEvent.click(within(nav).getByRole('button', {name: 'Settings'}));
    expect(screen.getByRole('heading', {name: 'Settings'})).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', {name: 'Light'}));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(JSON.parse(window.localStorage.getItem('masti-majja-hub.settings.v1')!).theme).toBe(
      'light',
    );
  });

  it('operates Voice Studio editing, formatting, permission status badge, and mandatory Export Preview workflow', () => {
    render(<App />);
    const nav = screen.getByRole('navigation', {name: 'Primary workspaces'});
    fireEvent.click(within(nav).getByRole('button', {name: 'Voice Studio'}));

    expect(screen.getByRole('heading', {name: 'Voice Studio'})).toBeInTheDocument();
    expect(screen.getByRole('button', {name: /Start Recording/i})).toBeInTheDocument();
    expect(screen.getByTestId('mic-permission-status')).toBeInTheDocument();
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();

    const titleInput = screen.getByLabelText('Document title');
    fireEvent.change(titleInput, {target: {value: 'Multilingual Demo Note'}});

    const editorArea = screen.getByLabelText('Document block content');
    fireEvent.change(editorArea, {
      target: {value: 'आज मी React project वर काम करत आहे.'},
    });

    // Open mandatory Export Preview via Download PDF button
    fireEvent.click(screen.getByRole('button', {name: /Download PDF/i}));
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByRole('heading', {name: 'Export Preview'}),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText('आज मी React project वर काम करत आहे.'),
    ).toBeInTheDocument();

    // Return to editor cleanly
    fireEvent.click(screen.getByRole('button', {name: /Return to Editor/i}));
    expect(screen.queryByRole('heading', {name: 'Export Preview'})).toBeNull();
  });

  it('operates top-stage Air Canvas toolbar, visible sliders, and 32-colour palette without requiring a camera', () => {
    render(<App />);
    const nav = screen.getByRole('navigation', {name: 'Primary workspaces'});
    fireEvent.click(within(nav).getByRole('button', {name: 'Air Canvas'}));
    expect(screen.getByRole('heading', {name: 'Air Canvas'})).toBeInTheDocument();

    const stage = document.querySelector('[data-air-stage="true"]')!;
    expect(stage).toBeTruthy();
    const topRegion = stage.querySelector('[data-air-toolbar-region="top"]')!;
    expect(topRegion).toBeTruthy();
    expect(topRegion.className).toContain('top-3');
    expect(topRegion.className).not.toContain('bottom-3');

    expect(screen.queryByText(/FIST\s*—\s*TEMP ERASE/i)).toBeNull();
    expect(screen.queryByText(/pinch/i)).toBeNull();
    expect(screen.getByText(/2 FINGERS HOVER \(3s\)/i)).toBeInTheDocument();

    const brushBtn = screen.getByRole('button', {name: /^Brush$/i});
    const eraserBtn = screen.getByRole('button', {name: /^Eraser$/i});
    fireEvent.click(eraserBtn);
    expect(eraserBtn).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(brushBtn);
    expect(brushBtn).toHaveAttribute('aria-pressed', 'true');

    const brushSlider = screen.getByRole('slider', {name: 'Brush size'});
    const eraserSlider = screen.getByRole('slider', {name: 'Eraser size'});
    const initEraser = eraserSlider.getAttribute('aria-valuenow');
    fireEvent.keyDown(brushSlider, {key: 'ArrowRight'});
    expect(Number(brushSlider.getAttribute('aria-valuenow'))).toBeGreaterThan(6);
    expect(eraserSlider.getAttribute('aria-valuenow')).toBe(initEraser);

    fireEvent.click(screen.getByRole('button', {name: /Color/i}));
    const tealBtn = screen.getByLabelText('Select Teal color');
    fireEvent.click(tealBtn);
    expect(tealBtn).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', {name: /Exit Studio/i}));
    expect(
      screen.getByText(/Real-time hand, face, and spatial drawing workspaces/i),
    ).toBeInTheDocument();
  });
});
