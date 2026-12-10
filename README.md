# Masti मज्जा HUB

Browser-based creative studio built with React, TypeScript, Vite, MediaPipe Tasks Vision, ONNX Runtime Web, and a server-backed multilingual Voice Studio.

## 1. Overview & Features

Masti मज्जा HUB runs entirely in your browser with zero backend servers, zero telemetry uploads, and zero camera-frame transmission. It provides three interactive workspaces alongside an Overview and Settings page:

- **Gesture Lab**: Real-time 21-point hand landmark tracking and continuous geometric scoring across 10 poses (`Peace Sign`, `Thumbs Up`, `Thumbs Down`, `Open Palm`, `Closed Fist`, `Pointing Up`, `Pointing Down`, `Pointing Left`, `Pointing Right`, `Rock / Horns`), with palm-scale normalization, orientation tolerance, rolling temporal vote stabilization, explicit states (`no_hand`, `transitioning`, `recognized`, `ambiguous`, `unsupported`, `tracking_lost`), actionable hints, and an expandable technical scoring panel.
- **Face Tracking**: 478-point face landmark contours, anatomical 3D head-direction tracking (`Center`, `Your Left`, `Your Right`, `Up`, `Down`) with optional 10-frame **Calibrate Neutral** baseline + hysteresis, and real neural facial-expression classification via ONNX Model Zoo `emotion-ferplus-8.onnx` (`Happy 😀`, `Sad 🙁`, `Angry 😠`, `Fear 😨`, `Shock / Surprise 😲`, `Disgust 🤢`, `Neutral 😐`, `Contempt 😏`, or `Uncertain`).
- **Air Canvas**: Full-stage drawing studio driven by index fingertip landmark #8 through a Casiez One Euro Filter, with the entire toolbar anchored inside the camera/drawing stage. Operate Brush, Eraser, Color Palette & Extended Shades, Brush/Eraser width sliders, Undo, Redo, Clear confirmation, PNG Export, Fullscreen, Dwell-to-Click mode, and Toolbar Collapse/Expand using your fingertip + pinch (or mouse, touch, and keyboard).
- **Voice Studio**: English, Hindi, Marathi, and code-switched speech capture; browser live recognition and server-backed audio transcription; editable transcripts; document generation; and TXT, DOCX, and PDF export. Server transcription uses `GEMINI_API_KEY`; browser recognition availability depends on browser support and permissions.
- **Settings**: Non-sensitive preferences persisted locally in `localStorage` (`masti-majja-hub.settings.v1`) for camera device selection, hand sensitivity, landmark overlays, performance panel expansion, default brush/eraser sizes, warm dark/light theme, reduced motion, and camera mirroring.

## 2. Anatomical Head-Direction Convention

Face Tracking reports head direction from the user's **anatomical perspective** regardless of whether preview mirroring (`-scale-x-100`) is turned on or off:

- Turning your head toward your **own left** → **`Your Left`** (`yawDeg < 0`)
- Turning your head toward your **own right** → **`Your Right`** (`yawDeg > 0`)
- Tilting/looking **upward** → **`Up`** (`pitchDeg < 0`)
- Tilting/looking **downward** → **`Down`** (`pitchDeg > 0`)
- Facing forward inside the dead zone → **`Center`**

Use **Calibrate Neutral** while looking naturally at your monitor if your camera is mounted slightly off-axis (for example, above an external display).

## 3. Technology Stack

- **UI & State**: React `19.0.1`, TypeScript `7.0.2` (`strict: true`), Tailwind CSS `4.3.3`, Lucide Icons `0.546.0`
- **Build Tooling**: Vite `8.3.0`, `@vitejs/plugin-react` `6.1.1`
- **Computer Vision & ML**:
  - `@mediapipe/tasks-vision` `1.3.0` (Hand Landmarker & Face Landmarker)
  - `onnxruntime-web` `^1.31.1` (WASM inference for `emotion-ferplus-8.onnx`)
- **Rendering**: HTML5 Canvas 2D (device-pixel-ratio aware)
- **Testing**: Vitest `5.1.2`, `@testing-library/react` `16.3.3`, `jsdom`

## 4. Model Assets, Sources, and Licenses

- **MediaPipe Hand & Face Landmarkers** (`@mediapipe/tasks-vision`, Apache License 2.0):
  - `public/mediapipe/wasm/*`
  - `public/models/hand_landmarker.task`
  - `public/models/face_landmarker.task`
- **Emotion FERPlus CNN** (MIT License, ONNX Model Zoo):
  - Model file: `public/models/emotion-ferplus-8.onnx` (~33.4 MB, opset 8, CNTK VGG-style CNN)
  - WASM runtime: `public/ort/ort-wasm-simd-threaded.wasm` (with JS glue bundled via `onnxruntime-web/wasm`)
  - Reference paper: Barsoum et al., *"Training Deep Networks for Facial Expression Recognition with Crowd-Sourced Label Distribution"* (`arXiv:1608.01041`)
  - Input preprocessing: Upright de-rotated 1:1 square face crop resized to `64×64` grayscale Float32 `[0..255]` (`1 × 1 × 64 × 64`)
  - Output: 8-class softmax distribution (`neutral`, `happiness`, `surprise`, `sadness`, `anger`, `disgust`, `fear`, `contempt`), temporally smoothed with uncertainty thresholds (never defaults to `Neutral` on invalid/ambiguous frames).
  - Fallback: Loads from `/models/` on same origin first, falling back to official MediaPipe / ONNX GitHub CDN URLs if local files are absent.

## 5. Prerequisites

- **Node.js**: `>= 20.19.0` (or `22.x` LTS recommended)
- **Package Manager**: `npm` (`>= 10.x`)
- **Browser**: Current Chrome, Edge, Firefox, or Safari with WebAssembly, Canvas 2D, and WebGL support, plus a webcam for live tracking.

## 6. Local Installation & Commands

1. Install dependencies:

```bash
npm install
```

*(If npm reports an optional peer conflict between `esbuild` versions on Vite 8, run `npm install --legacy-peer-deps`.)*

2. Start the local development server on port `3000`:

```bash
npm run dev
```

Open `http://localhost:3000` in your browser.

For server-backed Voice Studio transcription, copy `.env.example` to `.env` and set your own `GEMINI_API_KEY`. Never distribute or commit `.env`. Microphone capture requires HTTPS or `localhost` and explicit browser permission. When the server key is not configured, Voice Studio uses browser speech recognition when supported; the UI reports when that fallback is unavailable.

3. Run automated tests, TypeScript check, lint, and production build:

```bash
npm test
npm run typecheck
npm run lint
npm run build
npm run preview
```

## 7. Air Canvas In-Stage Controls

- **Inside Camera Stage**: Bottom compact dock + collapsible palette/custom-shades/size-slider drawers and in-stage clear-confirmation dialog.
- **Gestures**:
  - `Pointing` (index finger extended): Draw
  - `Open Palm`: Pause (pen up)
  - `Closed Fist`: Temporary eraser
  - `Pinch` over any in-stage button or slider: Hover, press, release to click, or drag sliders horizontally
  - **Dwell Toggle**: Hold fingertip steady over an in-stage button for `0.85s` to select without pinching
- **Mouse, Touch & Keyboard**: Direct pointer drawing on the canvas, pointer dragging on sliders, `B` (Brush), `E` (Eraser), `[` / `]` (size), `Ctrl+Z` (Undo), `Ctrl+Shift+Z` / `Ctrl+Y` (Redo).

## 8. Physical Webcam Verification Checklist

Automated Vitest suites verify deterministic kinematics, coordinate conventions, state machines, ONNX tensor preprocessing/parsing, and UI wiring without hardware. When testing on a physical webcam at `http://localhost:3000`:

1. **Face Tracking — Head Direction (Mirrored & Unmirrored)**:
   - Turn your head toward your **own left** -> UI displays `Your Left` (`yawDeg < 0`) with Mirror ON and Mirror OFF.
   - Turn your head toward your **own right** -> UI displays `Your Right` (`yawDeg > 0`) with Mirror ON and Mirror OFF.
   - Look upward -> `Up` (`pitchDeg < 0`); look downward -> `Down` (`pitchDeg > 0`).
   - Test **Calibrate Neutral** while facing forward comfortably and confirm `Center` stabilizes around `(0°, 0°)`.
2. **Face Tracking — ONNX FER+ Expression**:
   - Confirm FER+ finishes loading cleanly from `/models/emotion-ferplus-8.onnx` and updates softmax bars smoothly while you smile (`Happy 😀`), look neutral (`Neutral 😐`), open eyes/mouth in surprise (`Shock / Surprise 😲`), or frown (`Sad 🙁` / `Angry 😠`).
   - Cover your face or step partially out of frame and verify the output switches cleanly to `Uncertain expression` or `No face detected` without stale values.
3. **Gesture Lab**:
   - Verify `Open Palm`, `Closed Fist`, `Peace Sign`, `Thumbs Up`, `Thumbs Down`, `Pointing` (4 directions), and `Rock / Horns` lock reliably at normal hand angles and show helpful hints for intermediate/ambiguous poses.
4. **Air Canvas — In-Stage Finger Operation**:
   - Point index finger to draw, open palm to pause without stray bridging lines, pinch inside the bottom dock to open Color & pick a shade, pinch-drag Brush/Eraser sliders, Undo/Redo, Clear with in-stage confirmation, and Export clean PNG without video/overlay landmarks.

## 9. Privacy & Limitations

- All webcam frames, face/hand landmarks, and CNN expression tensors stay in browser memory and are never uploaded.
- ONNX FER+ is trained on 48×48 grayscale portrait crops (`FER+`); rare classes (`Disgust`, `Fear`, `Contempt`), heavy backlighting, occlusion, and angled poses reduce separation and trigger `Uncertain expression`. Facial expression classifiers reflect visible patterns rather than clinical or internal emotional truth.

## 10. Deployment (GitHub & Vercel)

```bash
git add .
git commit -m "Update Masti मज्जा HUB with ONNX FER+, anatomical head pose, and in-stage Air Canvas"
git push -u origin main
```

In **Vercel**: Framework Preset `Vite`, Install Command `npm install`, Build Command `npm run build`, Output Directory `dist`. HTTPS is enabled automatically for `getUserMedia`.
