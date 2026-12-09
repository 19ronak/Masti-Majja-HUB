# MASTER PROMPT — Masti मज्जा HUB
## Complete Greenfield Build Specification for a Production-Quality Browser-Based Computer-Vision Application

---

# 0. Mission and operating rules

Act as a principal software architect, senior computer-vision engineer, MediaPipe Tasks Vision specialist, facial-expression research engineer, real-time graphics engineer, React/TypeScript engineer, UX/UI designer, accessibility engineer, performance engineer, test engineer and technical writer.

Build **Masti मज्जा HUB from an empty project directory**. This is a greenfield implementation, not a patch to an existing application. Do not assume that source files, components, services, routes, styles, tests, or configuration already exist. Create the complete application, its architecture, all required files, documentation and tests.

The result must be a working browser-based computer-vision application with three distinct workspaces:

1. **Gesture Lab** — real-time hand landmark tracking and hand-gesture recognition.
2. **Face Tracking** — real-time face landmark tracking, head-direction estimation and carefully qualified facial-expression/action analysis.
3. **Air Canvas** — natural, low-latency, fingertip-controlled freehand drawing with reliable gesture-operated controls.

Also build a coherent Overview, navigation system and Settings area.

This is an engineering deliverable, not a UI mock-up. A button must perform its stated action. A detection must come from real model output. A metric must be measured. A model limitation must be disclosed. Do not simulate functionality to make the interface appear complete.

## Absolute rules

- Build the complete application, not a landing-page-only mock-up.
- Do not use fake camera footage, fabricated landmarks, random expression scores, hardcoded FPS, placeholder detections or simulated success states.
- Do not present a feature as implemented merely because its UI exists.
- Do not silently replace real computer vision with static illustrations or demo data.
- Do not add a backend, user account system, database, analytics service or camera-upload service. The default architecture is browser-only and on-device.
- Do not transmit camera frames, face landmarks, hand landmarks or derived biometric data to a server.
- Do not use Ollama or require a local model server.
- Do not add external APIs for image analysis.
- Use maintained, browser-compatible libraries and pin compatible dependency versions.
- Do not add large dependencies without a clear technical reason.
- Do not leave TODOs, non-functional controls, dead navigation, placeholder panels or fake settings in the final result.
- Do not claim clinical, psychological or identity-level inference.
- Do not claim that synthetic tests prove real-world camera accuracy.
- Do not claim that a successful build proves that webcam tracking works.
- If a requested capability cannot be implemented reliably with available models, explain the limitation in the UI and README instead of fabricating it.
- Make sensible engineering decisions without repeatedly asking the user to choose routine implementation details.
- Do not stop after scaffolding. Continue until the full feature set, validation, documentation and build are complete.

---

# 1. Product definition and user experience

Masti मज्जा HUB should feel like a polished desktop-grade computer-vision studio running in a browser.

## 1.1 Core experience

The user should be able to:

- Open the application and understand its three workspaces immediately.
- Enter a workspace and grant camera permission only when needed.
- See the live camera feed and accurate tracking feedback.
- Understand what the application currently detects.
- Understand when tracking is uncertain, unavailable or lost.
- Switch workspaces without duplicate camera streams or inference loops.
- Adjust supported settings without restarting the application unnecessarily.
- Use Air Canvas with either hand gestures or conventional mouse, touch and keyboard controls.
- Understand that processing is performed locally in the browser.

## 1.2 Product quality

The application must prioritize, in this order:

1. Correct computer-vision behavior.
2. Responsiveness and low interaction latency.
3. Clear interaction rules.
4. Reliable camera and model lifecycle.
5. Visual quality and coherent design.
6. Accessibility and documentation.

Do not sacrifice tracking reliability or drawing fidelity for decorative effects.

## 1.3 Application sections

Create these top-level sections:

- Overview
- Gesture Lab
- Face Tracking
- Air Canvas
- Settings

Each workspace must have its own clear purpose, controls, status indicators, help guidance and error states.

---

# 2. Technology stack and project architecture

Use the following stack unless a specific incompatibility is demonstrated and documented:

- **React** for the user interface.
- **TypeScript** with strict type checking.
- **Vite** for development and production builds.
- **MediaPipe Tasks Vision** for hand and face landmark inference.
- **Canvas 2D** for high-frequency landmark overlays and Air Canvas rendering.
- **CSS** or a lightweight styling system for the design system and responsive layouts.
- **Vitest** for unit and component tests.
- **Playwright** for browser-level integration tests where practical.

Use a current stable Node.js LTS release compatible with all selected dependencies. Choose one package manager and use it consistently. Generate and commit the matching lockfile. Do not mix npm, pnpm and yarn commands.

## 2.1 TypeScript quality

- Enable strict TypeScript settings.
- Avoid `any` unless there is a documented interoperability reason.
- Define typed interfaces for camera state, inference results, landmarks, gesture state, expression evidence, drawing points, strokes, settings and performance metrics.
- Validate external/model outputs before using them.
- Handle missing, malformed, non-finite and out-of-range values.
- Keep model-specific data types separate from UI view models.

## 2.2 Suggested project structure

Create a maintainable structure similar to:

```text
Masti मज्जा HUB/
├── public/
│   ├── models/
│   └── assets/
├── src/
│   ├── app/
│   │   ├── App.tsx
│   │   ├── routes.tsx
│   │   └── providers/
│   ├── components/
│   │   ├── layout/
│   │   ├── navigation/
│   │   ├── camera/
│   │   ├── feedback/
│   │   └── ui/
│   ├── features/
│   │   ├── overview/
│   │   ├── gesture-lab/
│   │   ├── face-tracking/
│   │   ├── air-canvas/
│   │   └── settings/
│   ├── hooks/
│   ├── services/
│   │   ├── camera/
│   │   ├── vision/
│   │   └── performance/
│   ├── utils/
│   ├── types/
│   ├── styles/
│   └── test/
├── README.md
├── package.json
├── lockfile
├── tsconfig.json
└── vite.config.ts
```

The exact structure may differ if the architecture remains modular, understandable and testable.

## 2.3 Separation of concerns

Separate these responsibilities:

- Camera acquisition and lifecycle.
- Model loading and disposal.
- Frame scheduling.
- Hand inference.
- Face inference.
- Landmark coordinate transforms.
- Gesture classification.
- Head-direction estimation.
- Facial-action/expression analysis.
- Temporal filtering.
- Canvas input state machine.
- Canvas rendering.
- UI state and presentation.
- Performance measurement.

Do not place all inference, drawing, camera and UI logic inside one large React component.

---

# 3. Initial implementation plan

Before writing the application, define the architecture and identify the technical dependencies and model assets required.

Then implement in this order:

1. Project setup, design tokens and application shell.
2. Shared camera service and lifecycle.
3. MediaPipe model loading and inference scheduling.
4. Gesture Lab.
5. Face Tracking and its explicitly qualified analysis pipeline.
6. Air Canvas input state machine and drawing engine.
7. Overview, navigation and Settings.
8. Accessibility, responsive behavior and error recovery.
9. Unit, integration and browser tests.
10. Production build, README and final verification.

Do not spend the entire task designing the landing page. Build and validate the actual vision pipeline early.

---

# 4. Camera lifecycle and privacy

## 4.1 Single camera owner

Implement a shared camera service or provider that owns `MediaStream` acquisition and release.

Requirements:

- Request camera permission only after the user enters a camera-based workspace or explicitly starts the camera.
- Do not request camera permission on the Overview screen.
- Prevent duplicate `getUserMedia` calls when a stream is already active.
- Handle permission denial, unavailable devices, busy devices, unsupported browsers and insecure origins.
- Allow the user to select an available camera device.
- Handle device changes where supported.
- Stop camera tracks when the user stops the camera or leaves camera-based work, unless an intentional and documented reuse strategy is active.
- Ensure only the active workspace runs its required inference task.
- Reset workspace-specific tracking state on workspace changes.
- Dispose model instances and cancel scheduled loops when no longer needed.
- Handle component unmount, route changes, errors and browser-tab visibility changes.
- Do not leave a camera indicator active after the stream has stopped.
- Provide a visible camera status and a clear Stop Camera action.

## 4.2 Privacy requirements

- Process frames locally in the browser.
- Do not upload camera frames or derived face/hand data.
- Do not store face images, face embeddings, hand landmarks or expression history beyond the active session unless the user explicitly exports a non-sensitive artifact.
- Do not add telemetry that records biometric or camera data.
- Document all network requests needed for model assets.
- If model files are downloaded, explain where they come from and whether they are cached by the browser.
- Do not describe the application as completely offline if it needs to download model assets on first use.

## 4.3 Camera UI states

Implement explicit states:

- Camera not started.
- Permission requested.
- Camera active.
- Permission denied.
- No camera available.
- Camera busy or unavailable.
- Camera interrupted.
- Camera stopped.
- Camera error.

Every state must have accurate text and a useful next action.

---

# 5. Real-time inference architecture and performance

## 5.1 Frame scheduling

Use one controlled inference scheduler per active workspace.

Requirements:

- Use `requestAnimationFrame` or a video-frame-aware scheduler where supported.
- Prevent overlapping inference calls.
- Do not process the same video frame repeatedly.
- Use valid, monotonic timestamps as required by MediaPipe.
- Throttle inference based on actual hardware performance.
- Pause or reduce work when the browser tab is hidden.
- Resume safely when the tab becomes visible.
- Handle model loading and inference errors without leaving a dead loop running.
- Do not increase inference frequency beyond what the camera and hardware can sustain.

## 5.2 Model configuration

Use MediaPipe Tasks Vision Hand Landmarker and Face Landmarker where suitable.

Hand Landmarker:

- Use video running mode.
- Consume actual hand landmarks.
- Use all 21 hand landmarks.
- Configure hand count according to the active workspace.
- Tune detection, presence and tracking thresholds through testing.
- Do not invent fallback landmarks.

Face Landmarker:

- Use video running mode.
- Enable real face landmarks.
- Enable face blendshape output when using blendshape evidence.
- Keep head-direction estimation independent from facial-expression/action analysis.
- Do not infer emotion directly from head direction.

Select CPU/WASM or GPU delegates only after verifying browser compatibility, model support and performance. Do not assume GPU is always faster.

Do not introduce Web Workers, OffscreenCanvas or another execution architecture without verifying that the chosen MediaPipe runtime supports it correctly.

## 5.3 Rendering and React performance

High-frequency data must not trigger unnecessary React tree updates.

Use:

- Refs for current landmarks and pointer coordinates.
- Dedicated canvas rendering for high-frequency overlays.
- Stable callbacks and carefully scoped state.
- Memoization only where it measurably helps.
- Throttled UI updates for textual summaries.
- Bounded histories and buffers.
- Explicit cleanup for animation frames, listeners and observers.

The navigation, settings and unrelated panels must not rerender on every camera frame.

## 5.4 Performance instrumentation

Measure real values. Do not hardcode them.

Where measurable, track:

- Inference FPS.
- Rendering FPS.
- Average inference duration.
- Recent and worst inference latency.
- Skipped or dropped processing frames.
- Model load duration.
- Main-thread responsiveness where measurable.

Label each metric accurately. If a metric cannot be measured reliably, omit it rather than inventing it.

Provide a compact performance panel that can be expanded for technical details. Avoid displaying noisy metrics prominently by default.

---

# 6. Gesture Lab — hand tracking and recognition

## 6.1 Required behavior

Gesture Lab must use real hand landmarks to identify supported gestures.

Support these gestures when they can be distinguished reliably:

- Peace sign.
- Thumbs up.
- Thumbs down.
- Open palm.
- Closed fist.
- Pointing up.
- Pointing down.
- Pointing left.
- Pointing right.
- Rock/horns sign.

Do not claim support for a gesture until its classifier and tests are implemented.

## 6.2 Classification logic

Do not rely only on counting extended fingers.

Use a combination of:

- Finger extension state.
- Joint angles.
- Relative landmark geometry.
- Finger-tip and finger-joint relationships.
- Palm orientation.
- Wrist-relative directions.
- Handedness when reliable.
- Mirrored-preview-aware coordinate interpretation.
- Temporal stability and confidence-aware transitions.

Design the classifier to handle:

- Left and right hands.
- Rotated hands.
- Different distances from the camera.
- Partial occlusion.
- Ambiguous hand poses.
- Natural landmark noise.
- Brief tracking interruptions.

If two gestures are geometrically ambiguous, report an uncertain/unknown pose rather than forcing a false label.

## 6.3 Temporal stabilization

Implement:

- A short rolling vote or equivalent temporal filter.
- Hysteresis between gesture states.
- A minimum stable duration.
- Fast release when a hand disappears.
- A controlled transition to Unknown when evidence is ambiguous.

Do not let an old gesture remain displayed indefinitely.

## 6.4 Tracking-loss behavior

When the hand is no longer detected:

- Clear the current gesture promptly.
- Clear or briefly fade the skeleton for a short bounded interval.
- Remove the fingertip marker.
- Display “Hand not detected” or an equivalent accurate state.
- Reset any gesture-specific interaction state.
- Do not freeze the previous skeleton.

## 6.5 Gesture Lab interface

Include:

- A large live camera panel.
- A smooth 21-point hand skeleton overlay.
- Clear fingertip and wrist landmarks.
- Current recognized gesture.
- Hand count.
- Tracking status.
- Stability indicator when based on temporal votes.
- Confidence only if it is a genuine model/classifier confidence with a documented calculation.
- Actual processing FPS.
- A visual guide showing supported poses.
- Brief instructions on camera distance, lighting and hand placement.
- Optional technical landmark detail behind a working toggle.

Do not confuse stability with model confidence. Label them separately.

---

# 7. Face Tracking — landmarks, head direction and expression evidence

This module must be technically honest. Facial movements are observable signals; they do not reveal a person's internal emotional state with certainty.

## 7.1 Independent outputs

Face Tracking must provide separate outputs for:

1. Face detection status and face count.
2. Face landmark overlay.
3. Head-direction estimate.
4. Facial-action or expression-model output, subject to the model's real capabilities.
5. Uncertainty and model availability state.
6. Bounded recent analysis history.

Head direction must be calculated independently. Looking left, right, up or down must not automatically change the expression result.

## 7.2 Facial-expression model selection — mandatory research and validation

Do not assume MediaPipe Face Landmarker is an emotion classifier. Its landmarks and blendshapes describe facial geometry and movement-related features; they are not, by themselves, a validated psychological-emotion model.

Before choosing an expression classifier:

- Identify actual browser-compatible candidate models.
- Inspect the model card and label definitions.
- Verify the model architecture and inference format.
- Verify its license and redistribution requirements.
- Identify the training and evaluation datasets.
- Inspect known dataset limitations and demographic/generalization caveats.
- Check whether labels represent categorical emotions, facial action units or another target.
- Check whether output is single-label or multi-label.
- Verify model size, loading time and expected browser performance.
- Verify whether inference can run fully on-device.
- Verify compatibility with the chosen runtime.
- Do not claim an accuracy figure unless it is supported by a relevant published evaluation.
- Do not use a model solely because its demo looks convincing.

Prefer a model with documented evaluation and a license compatible with this project.

If no suitable model meets these conditions, implement a transparent **facial-action-pattern analysis** using MediaPipe blendshapes. Label it as an estimate of visible facial-action patterns, not as reliable emotion recognition.

Do not invent a classifier, fabricate model provenance or claim validation that has not been performed.

## 7.3 Category policy

The interface may display categories such as:

- Happiness.
- Sadness.
- Anger.
- Surprise.
- Fear.
- Disgust.
- Contempt.
- Confusion.
- Frustration.
- Distress.
- Neutral.

However:

- Only display categories that the selected model actually supports or that can be defensibly estimated from documented features.
- Do not pretend that all categories are supported merely because they appear in this list.
- Do not infer complex states such as confusion, frustration or distress from one isolated facial movement.
- Do not label a person as crying based only on a sad-expression score.
- Do not describe any output as a diagnosis or a definitive statement about how a person feels.
- Explain that facial expression varies across people and contexts and that the output can be wrong.

## 7.4 Blendshape/action evidence

If using MediaPipe blendshapes, use combinations of relevant signals rather than single-feature shortcuts.

Potential observable cues include:

- Smile-related cheek and mouth-corner movement.
- Mouth-corner depression.
- Brow lowering or raising.
- Eye widening or narrowing.
- Nose sneer.
- Lip pressing, stretching, funneling or tightening.
- Jaw opening.
- Left/right asymmetry.
- Persistence and co-occurrence of multiple actions.

These signals can support an action-pattern estimate; they do not prove a psychological state.

Do not classify isolated jaw opening as surprise. Do not classify looking down as sadness. Do not classify a single brow movement as anger or confusion.

If required features are missing, malformed or non-finite, return an unavailable/uncertain result. Do not silently replace invalid inputs with zero and continue as though the input were valid.

## 7.5 Scores, mixed outputs and normalization

Keep raw model outputs or raw feature evidence separate from presentation values.

If the model is multi-label:

- Preserve independent category scores.
- Allow more than one category to have meaningful evidence.
- Do not force the raw scores to sum to 100%.
- Do not apply a one-hot softmax that removes valid mixed evidence.
- Calibrate scores only when there is a defensible calibration method.
- Clearly label uncalibrated outputs as model scores or estimates, not probabilities.

If a normalized visual composition is useful:

- Compute it as a separate presentation layer.
- Document the normalization method.
- Do not overwrite the independent raw scores.
- Do not imply that a normalized bar is a scientifically measured emotional composition.

Neutral handling:

- Neutral must have positive evidence from the model or a documented low-action/relaxed configuration estimator.
- Never calculate Neutral as `100 - sum(other categories)`.
- Never make Neutral the automatic fallback when the classifier is uncertain.
- Low confidence must produce an uncertain state, not an artificially high Neutral score.

Keep these concepts separate:

- Raw model score or feature evidence.
- Display contribution.
- Dominant supported category.
- Secondary supported categories.
- Model confidence, if genuinely available.
- Overall uncertainty.

Do not call a heuristic score “confidence” unless its statistical meaning is defined and justified.

## 7.6 Temporal behavior

Use time-based filtering appropriate to the model:

- Smooth short-term score noise.
- Avoid excessive lag when the face changes.
- Use hysteresis for dominant-category changes.
- Reset state on face loss.
- Handle reacquisition without carrying stale scores forward.
- Keep history bounded.
- Do not display a stale expression as current after tracking is lost.

Required UI states:

- No face detected.
- Face detected; analysis loading.
- Face detected; result uncertain.
- Supported analysis available.
- Model unavailable or failed.
- Camera unavailable.

Example copy:

```text
No face detected — position your face inside the camera frame.
Analysis uncertain — hold a clear, front-facing position.
```

Do not replace uncertainty with Neutral.

## 7.7 Crying-related cues

Crying is a behavior, not a core emotion category.

Do not claim validated crying detection unless a suitable model has been found, its label is genuinely supported and its limitations are documented.

If the model supports relevant visible cues, a separate indicator may say:

```text
Possible visible crying-related cues
```

This indicator must be separate from Sadness and may coexist with other supported outputs. Do not infer tears when the camera/model cannot observe them. If the capability is unsupported, say so clearly.

## 7.8 Face Tracking interface

Create a dedicated analysis workspace with:

- Large live camera panel.
- Smooth face landmark overlay.
- Face detection status.
- Subtle scan/analysis indicator that does not obscure facial features.
- Primary supported result or action-pattern summary.
- Secondary supported results where the model permits them.
- Category score panel with honest labels.
- Clear uncertainty and model-status display.
- Bounded recent-history timeline.
- Independent head-direction panel: Left, Right, Up, Down and Center.
- Actual performance metrics in a compact technical area.
- Clear explanation of what the model can and cannot infer.
- Recovery actions for camera/model errors.

Do not spawn random emojis or notifications. Any visual transition must be driven by a real change in model output.

---

# 8. Air Canvas — natural hand-controlled drawing studio

Air Canvas must be a complete drawing workspace, not a camera preview with a line overlay.

## 8.1 Primary interaction model

Keep the hand controls simple and consistent:

- **Index finger extended:** draw using the currently selected tool.
- **Open palm:** pause drawing / pen up.
- **Pinch (thumb + index):** enter toolbar interaction mode to select controls or adjust a slider.
- **Closed fist:** optional temporary eraser gesture only if it can be distinguished reliably and does not conflict with other states. If implemented, show its active state clearly.

The visible guide must exactly match the implemented behavior.

Do not require a peace sign and two fingertips for ordinary color selection.

Do not make the same hand pose trigger drawing and toolbar selection simultaneously.

## 8.2 Toolbar interaction state machine

Implement explicit modes such as:

- DRAW_MODE
- TOOLBAR_MODE
- PAUSED
- TRACKING_LOST

When pinch enters TOOLBAR_MODE:

1. End the current drawing stroke.
2. Display a clear toolbar-interaction indicator.
3. Map the fingertip to the visible toolbar coordinate space.
4. Allow a stable pinch-and-release selection for buttons/swatches.
5. Allow controlled pinch-drag for sliders.
6. Require release or a defined exit gesture before returning to DRAW_MODE.
7. Prevent accidental activation from fingertip proximity alone.

Use dwell only where it materially improves accessibility or reliability. If dwell is used, show a visible progress indicator and make the dwell duration configurable.

Do not make toolbar selection depend on hidden timing rules.

## 8.3 Drawing input and coordinates

Use index fingertip landmark 8 as the primary drawing point.

Implement:

- Correct camera mirroring.
- Correct mapping between the video element, visible camera crop and canvas.
- Cover/crop-aware coordinate transforms.
- Responsive resize handling.
- Device-pixel-ratio-aware canvas dimensions.
- Consistent coordinates across camera and drawing layers.
- Validity checks before accepting a point.
- Immediate pen-up on invalid tracking input.
- No use of predicted coordinates as actual drawing input.

The hand skeleton may use a short visual fade for continuity, but drawing must stop immediately when the tracking input becomes invalid.

## 8.4 Smoothing without lag

Use a One Euro filter or another documented velocity-aware filter.

Requirements:

- Preserve small movements.
- Preserve sharp turns and corners.
- Respond quickly to fast motion.
- Reduce stationary fingertip jitter.
- Avoid excessive smoothing that causes cursor lag.
- Keep raw input points separate from filtered/rendered points when useful.
- Tune filter parameters through actual drawing tests, not arbitrary assumptions.

## 8.5 Explicit pen states

Implement and test these states:

- IDLE
- DRAWING
- STATIONARY
- PEN_UP
- PAUSED
- TOOLBAR_MODE
- TRACKING_LOST
- RESUMING

Rules:

- A stationary fingertip must not produce visible jitter or drifting.
- Small real movements must still be captured.
- Open palm ends the current stroke and pauses drawing.
- Pinch ends the current stroke before toolbar interaction.
- Tracking loss ends the current stroke immediately.
- Reacquisition must establish a valid stable point before drawing resumes.
- Never connect a new stroke to an old point after a pause or tracking interruption.
- A continuous figure-eight remains one connected stroke if the drawing pose stays valid.
- Intentional pen-up movement must create a blank gap.
- Do not bridge a gap with a straight line.

## 8.6 Freehand rendering fidelity

The drawing must follow the user's actual finger path.

Implement:

- Distance-aware point sampling.
- Adaptive interpolation.
- Smooth quadratic Bezier or equivalent curve rendering.
- Round line caps and joins.
- Velocity-aware rendering.
- Preservation of meaningful corners, loops and small handwriting details.
- Proper handling of fast and slow movement.
- No automatic shape recognition or path beautification.
- No conversion of freehand paths into circles, rectangles or other geometric primitives.
- No connecting points across tracking gaps.

Store stroke data in a form that supports redraw, undo, redo and export.

## 8.7 Drawing tools

Provide working controls for:

- Brush.
- Eraser.
- Brush size.
- Eraser size.
- Color palette.
- Custom color selection if practical.
- Current selected color.
- Undo.
- Redo.
- Clear canvas with confirmation or a safe undo path.
- Save/export.
- Fullscreen.
- Exit workspace.

Rules:

- Tool, color and size changes affect future strokes only.
- Completed artwork must not change when the user changes brush settings.
- Erasing must use correct canvas compositing or an equivalent robust implementation.
- Undo and redo must restore the correct artwork and tool-independent stroke history.
- Export must match the visible artwork and intended background behavior.
- Disable or explain controls that are unavailable in a given state.

## 8.8 Conventional input alternatives

Air Canvas must remain usable without hand gestures.

Support:

- Mouse drawing.
- Touch drawing.
- Keyboard-accessible toolbar controls.
- Keyboard undo/redo.
- Keyboard-accessible clear and export actions.
- Visible focus states.

Do not make hand tracking the only way to operate the canvas.

## 8.9 Air Canvas layout

Create a dedicated studio layout containing:

- Large central drawing stage.
- Camera feed aligned with the drawing canvas.
- Transparent drawing layer.
- Hand skeleton overlay.
- Accurate fingertip cursor.
- Compact floating toolbar or a clear side toolbar.
- Current tool and color.
- Brush and eraser size controls.
- Undo and redo.
- Clear and export.
- Camera/tracking status.
- Current gesture.
- Current pen state.
- A concise gesture guide.

The drawing stage must remain the visual priority. Controls and help panels must not cover important drawing space.

Suggested guide:

```text
INDEX FINGER — DRAW
OPEN PALM — PAUSE
PINCH — TOOLBAR / ADJUST
FIST — TEMPORARY ERASE (only if implemented)
```

If fist erasing is not implemented, remove it from the guide.

---

# 9. Canvas engine, history and export

Use Canvas 2D unless a measured requirement justifies another renderer.

Requirements:

- Separate input collection from rendering.
- Avoid unnecessary full-canvas redraws.
- Preserve artwork when the canvas resizes.
- Apply correct device-pixel-ratio transforms.
- Maintain bounded undo/redo history.
- Correctly handle active strokes during pause, tool changes, tracking loss and unmount.
- Use robust eraser compositing.
- Handle context creation or rendering failures visibly.
- Export the actual canvas output.
- Ensure camera overlays are excluded from exported artwork unless the user explicitly chooses to include them.
- Preserve correct stroke widths across display scaling.
- Avoid memory growth from unbounded point and history arrays.

Test canvas resize and export on different viewport sizes and device-pixel ratios.

---

# 10. Overview, navigation and Settings

## 10.1 Overview

The Overview must explain:

- What Masti मज्जा HUB is.
- What Gesture Lab does.
- What Face Tracking does.
- What Air Canvas does.
- That camera processing is on-device.
- Why camera permission is needed.
- Basic lighting and camera-position guidance.
- Which workspace the user can open next.

Use concise feature cards with meaningful visuals and clear calls to action. Do not initialize the camera or load all models on the Overview screen.

## 10.2 Navigation

Provide:

- Clear active-section indication.
- Consistent navigation across workspaces.
- Responsive desktop and mobile layouts.
- Clear page titles and contextual help.
- Correct cleanup when leaving a workspace.
- No duplicate camera or model initialization during navigation.
- No loss of completed Air Canvas artwork during an ordinary panel interaction.

## 10.3 Settings

Only include settings that genuinely work.

Include appropriate options such as:

- Camera device.
- Hand tracking sensitivity, if it changes actual classifier behavior.
- Landmark overlay visibility.
- Performance detail visibility.
- Default brush size.
- Default eraser size.
- Theme.
- Reduced motion.
- Optional camera mirroring preference, if coordinate mapping remains correct.

Persist appropriate non-sensitive preferences locally. Do not persist camera frames, facial analysis or biometric data.

Every setting must have a real effect and a clear label. Do not include decorative toggles.

---

# 11. Visual design system

Create a cohesive, premium Masti मज्जा HUB visual identity. The interface should feel like a modern computer-vision workstation rather than a generic admin dashboard.

## 11.1 Visual direction

Use:

- A refined dark-first interface with a carefully designed light theme if both are implemented.
- Strong typography hierarchy.
- Readable font sizes.
- Consistent spacing and alignment.
- Restrained gradients and accent colors.
- Layered surfaces and subtle glass effects where appropriate.
- Clear panel boundaries.
- Soft, controlled shadows.
- Carefully applied depth and 3D-like visual treatment.
- Smooth but restrained transitions.
- Consistent iconography.
- Clear active, hover, focus, disabled and loading states.

3D depth should come from visual hierarchy, layered surfaces, perspective used sparingly, subtle shadows and lighting—not excessive spinning objects or distracting animation.

Use 3D-style emoji or illustrative accents only where they improve recognition and do not undermine the professional interface.

## 11.2 Workspace-specific visual identity

- Gesture Lab: technical, responsive, focused on hand pose and live feedback.
- Face Tracking: analytical, calm, focused on the face view and transparent result interpretation.
- Air Canvas: creative studio, focused on drawing space and simple tools.
- Overview: clear product introduction and workspace selection.
- Settings: minimal, organized and practical.

## 11.3 UI behavior

- Use tooltips for unfamiliar icons.
- Use confirmation for destructive actions.
- Use small, purposeful notifications for completed actions and recoverable errors.
- Use event-driven popups only when they communicate a real state change.
- Never show fake success messages.
- Never obscure the camera, face or drawing stage with decoration.
- Do not use excessive animated backgrounds.
- Do not animate every card independently.
- Respect `prefers-reduced-motion`.
- Maintain accessible contrast and keyboard focus.

## 11.4 Responsive behavior

Test at:

- Typical laptop desktop width.
- Smaller laptop viewport.
- Tablet width.
- Mobile width.

Camera and drawing stages must retain usable aspect ratios. Side panels may collapse into drawers or stacked panels on narrow screens.

---

# 12. Accessibility and usability

Implement:

- Semantic HTML.
- Accessible names for icon-only buttons.
- Labels for inputs and sliders.
- Keyboard access to all controls.
- Visible focus indicators.
- Appropriate live regions for important status changes.
- Sufficient color contrast.
- No color-only status communication.
- Reduced-motion support.
- Touch targets suitable for touch devices.
- Clear error recovery instructions.
- Instructions that do not rely only on emoji or color.

Do not announce every camera frame or every changing score through screen-reader live regions. Announce meaningful state changes only.

---

# 13. Error handling and recovery

Handle errors deliberately across the application.

Examples include:

- Camera permission denied.
- Camera not found.
- Camera disconnected.
- Browser does not support required APIs.
- Insecure origin blocks camera access.
- Model asset download failed.
- Model initialization failed.
- Inference failed.
- Invalid landmark output.
- Canvas context unavailable.
- Export failed.
- Unsupported device or performance constraints.

For every error:

1. Stop or reset the affected operation safely.
2. Release resources when appropriate.
3. Show a clear, truthful explanation.
4. Offer a relevant recovery action.
5. Avoid an endless loading state.
6. Avoid silently switching to fake data.

---

# 14. Testing and acceptance criteria

Build automated tests throughout development. Do not leave all testing until the end.

## 14.1 Unit tests — camera and lifecycle

Test:

- Permission success and denial.
- Missing camera.
- Stream stop and release.
- Device switching.
- Workspace changes.
- Duplicate acquisition prevention.
- Duplicate inference-loop prevention.
- Model disposal.
- Tab visibility pause/resume.
- Error recovery.

## 14.2 Unit tests — Gesture Lab

Test:

- Every supported gesture.
- Left and right hand geometry.
- Rotated poses.
- Joint bending.
- Landmark jitter.
- Ambiguous poses.
- Gesture transitions.
- Temporal stabilization.
- Tracking loss.
- Stale landmark clearing.
- Mirrored coordinate interpretation.

## 14.3 Unit tests — Face Tracking

Test:

- Face detected and no-face states.
- Head direction independently from expression analysis.
- Missing and non-finite blendshape values.
- Supported model labels and output parsing.
- Independent score bounds.
- Multi-label outputs where supported.
- Normalized display composition as a separate presentation calculation.
- Neutral not used as a fallback for uncertainty.
- Temporal smoothing and hysteresis.
- Face-loss reset and reacquisition.
- Unsupported categories omitted or labeled unavailable.
- Crying-related indicator absent unless genuinely supported.

Synthetic tests must validate code behavior, not be presented as proof of model accuracy.

## 14.4 Unit tests — Air Canvas

Test:

- Straight line.
- Circle.
- Figure-eight.
- Spiral.
- Handwriting-like path.
- Fast and slow movement.
- Small movement.
- Stationary fingertip.
- Jitter suppression.
- Open-palm pause.
- Pinch toolbar entry and exit.
- Color selection.
- Slider adjustment.
- Tool selection.
- Tracking interruption.
- Reacquisition.
- Intentional pen-up gap.
- No line bridging.
- Brush size.
- Eraser size.
- Undo and redo.
- Clear.
- Export.
- Canvas resize.
- Device-pixel-ratio scaling.
- Mouse and touch drawing.

## 14.5 Integration and browser tests

Validate:

- First-time camera permission flow.
- Camera start and stop.
- Model loading and failure recovery.
- Repeated workspace switching.
- No duplicate streams.
- No duplicate animation loops.
- Correct resource cleanup.
- No cross-module inference.
- No stale hand or face overlay after tracking loss.
- Air Canvas artwork survives normal toolbar interactions.
- No console errors during normal operation.
- Responsive layouts.
- Keyboard operation of controls.

Use mocked camera/video input only for deterministic automated tests. Clearly distinguish those tests from physical webcam validation.

## 14.6 Real-camera validation

When a real webcam is available, manually test:

- Gesture recognition under ordinary indoor lighting.
- Left and right hand behavior.
- Hand movement at different distances.
- Face tracking and head direction.
- Expression/action analysis limitations.
- Air Canvas straight lines, circles, figure-eights and handwriting.
- Pause and resume behavior.
- Toolbar selection and slider adjustment.
- Repeated module switching.
- Performance on ordinary laptop hardware.

If physical webcam testing cannot be performed in the build environment, state that explicitly and provide a reproducible manual test checklist. Never claim it passed.

## 14.7 Performance validation

Record measured results on the available test device:

- Inference FPS.
- Render FPS where measurable.
- Average and worst inference latency.
- Skipped frames.
- Model load time.
- CPU/memory observations where measurable.
- Responsiveness during workspace switching.

Do not promise a fixed FPS across all computers. Provide graceful degradation on slower hardware.

---

# 15. Build, package and deployment

## 15.1 Build requirements

- Use the selected package manager consistently.
- Include the matching lockfile.
- Install from the lockfile in clean environments.
- Run linting if configured.
- Run TypeScript checks.
- Run unit tests.
- Run production build.
- Fix build errors rather than suppressing them.
- Do not ignore TypeScript errors with broad compiler flags.
- Do not hide runtime errors with empty catch blocks.

The exact commands must match the package manager and scripts actually defined in `package.json`. Do not write commands for a package manager that the project does not use.

At minimum, provide working scripts for:

- Development server.
- Production build.
- Production preview.
- Unit tests.
- Type checking.
- Linting, if configured.

## 15.2 Clean installation verification

Verify that the project can be installed and built from a clean checkout using the committed lockfile.

Do not rely on an existing `node_modules` folder.

## 15.3 Deployment documentation

Provide deployment instructions for GitHub and Vercel.

Document:

- Required Node.js version.
- Package manager and version.
- Install command.
- Build command.
- Output directory.
- Environment variables, if any.
- Camera HTTPS/secure-context requirement.
- Browser permission behavior.
- Model asset hosting and download behavior.
- Any hosting limitations relevant to model files.

Do not deploy automatically unless explicitly requested.

---

# 16. README and user documentation

Create a complete README that includes:

1. Project overview.
2. Feature descriptions.
3. Technology stack.
4. Project structure.
5. Prerequisites.
6. Installation steps.
7. Development command.
8. Production build command.
9. Test and type-check commands.
10. Camera permission requirements.
11. Supported browser guidance.
12. Model asset sources and licenses.
13. Privacy and on-device processing explanation.
14. Facial-expression/action-analysis limitations.
15. Known limitations.
16. GitHub and Vercel deployment steps.
17. Troubleshooting.

Include exact commands that match the generated project. Do not include commands that have not been verified.

---

# 17. Final deliverables

The completed project must contain:

- Full React + TypeScript application.
- Working Overview.
- Working Gesture Lab.
- Working Face Tracking.
- Working Air Canvas.
- Working Settings.
- Shared camera lifecycle.
- Real MediaPipe inference.
- Functional drawing engine and history.
- Responsive visual design.
- Accessibility support.
- Unit and integration tests.
- Production build configuration.
- README and deployment guide.
- Required model assets or documented model download process.
- No secrets or private credentials.

Do not provide only snippets or a high-level plan. Create all required files in the project workspace.

---

# 18. Final engineering report

At completion, provide a concise but evidence-based report containing:

1. Architecture implemented.
2. Technology stack and versions.
3. Main files and modules created.
4. Camera lifecycle and privacy behavior.
5. Models used, their sources and licenses.
6. Gesture Lab behavior and supported gestures.
7. Face landmark and head-direction behavior.
8. Expression/action model choice and its actual limitations.
9. Which expression categories are genuinely supported.
10. How scores, mixed outputs and uncertainty are represented.
11. Whether crying-related cues are supported.
12. Air Canvas gesture mapping.
13. Drawing smoothing and stroke-separation behavior.
14. Undo/redo and export behavior.
15. UI/UX and accessibility work.
16. Automated tests executed and results.
17. Type-check and lint results.
18. Production build result.
19. Real webcam tests performed, if any.
20. Tests not performed and why.
21. Known limitations.
22. Exact local run instructions.
23. Exact GitHub/Vercel deployment instructions.

Separate verified facts from unverified claims. Do not report a test as passed unless it was actually run.

---

# 19. Definition of done

Masti मज्जा HUB is complete only when all applicable conditions below are satisfied:

- The application is created from a clean project directory.
- All five application sections work.
- Camera permission is requested at the correct time.
- Camera streams and model instances are not duplicated or leaked.
- Gesture Lab uses real hand landmarks and clears stale results.
- Gesture classification handles ambiguous poses honestly.
- Face Tracking separates landmarks, head direction and expression/action analysis.
- Expression outputs are based on a documented model or transparently labeled feature estimates.
- Unsupported expression categories are not fabricated.
- Neutral is not used as an uncertainty fallback.
- Mixed scores are represented according to the selected model's actual output semantics.
- Air Canvas follows the fingertip with low-latency, faithful drawing.
- Pause, toolbar interaction and tracking loss create proper stroke boundaries.
- No accidental line bridges occur after tracking interruptions.
- Color, tool and size selection work reliably.
- Undo, redo, clear and export work.
- Mouse, touch and keyboard alternatives work.
- The UI is coherent, responsive, accessible and visually polished.
- Performance metrics are measured rather than hardcoded.
- Automated tests pass.
- Clean installation and production build succeed.
- README and deployment instructions match the actual project.
- Real-camera testing is reported honestly.

**Build the complete application. Do not stop at a plan, mock-up, dashboard shell or partially functional prototype.**
