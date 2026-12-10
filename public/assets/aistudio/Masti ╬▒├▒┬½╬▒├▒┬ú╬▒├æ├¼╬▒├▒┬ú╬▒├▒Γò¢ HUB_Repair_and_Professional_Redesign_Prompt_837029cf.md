# MASTER PROMPT — Masti मज्जा HUB
## Existing Project Repair, Computer-Vision Accuracy Upgrade, Finger-Operated Air Canvas and Professional UI Redesign

---

# 0. Your assignment

Act as a principal software architect, senior computer-vision engineer, MediaPipe specialist, facial-expression recognition engineer, real-time graphics engineer, React/TypeScript engineer, interaction designer, performance engineer and QA engineer.

You are working on the **existing Masti मज्जा HUB project supplied in the ZIP archive**. This is an implementation and repair task, not a request to create a new mock-up and not a greenfield rebuild.

Your task is to inspect the complete existing source, identify the root causes of the reported problems, implement the fixes in the actual codebase, test them, and deliver the complete working project.

The user has identified five major problems:

1. Face-direction labels are reversed in real use: looking right is reported as left, and looking up is reported as down.
2. Facial emotion analysis is inaccurate and feels arbitrary. The user expects recognizable categories such as Happy, Sad, Angry, Fear and Shock/Surprise.
3. Gesture Lab too often reports `Unknown` instead of recognizing supported hand poses reliably.
4. Air Canvas must be operated through the user's fingers. The complete toolbar must be placed inside the camera/drawing stage, and the user must be able to select tools, colors, brush size, eraser size and other controls using their hand.
5. The current blue/cyan visual theme must be replaced with a sophisticated, professional, appealing design that does not look like generic AI-generated dashboard UI.

Do not respond with only recommendations. Modify the project files and deliver the implementation.

---

# 1. Non-negotiable rules

- Inspect the entire ZIP and source tree before editing.
- Work in the supplied existing project. Do not discard working features or replace the app with a new unrelated scaffold.
- Identify the root cause of each reported issue before changing code.
- Make the real behavior work; do not merely change labels or visual appearance.
- Do not fake camera results, hand landmarks, facial expressions, model confidence or FPS.
- Do not suppress `Unknown` by displaying a random or forced gesture.
- Do not call blendshape formulas a trained emotion-recognition model.
- Do not claim that facial expressions reveal a person's internal emotional state with certainty.
- Do not make direction corrections by blindly flipping signs until a test passes. Define the coordinate convention and validate it.
- Do not make Air Canvas controls mouse-only. The user's hand must operate the complete toolbar.
- Do not leave the toolbar outside the camera stage.
- Do not leave important tools inaccessible to the fingertip pointer.
- Do not use the old blue/cyan theme as the dominant accent system.
- Do not replace the blue theme with generic neon purple/blue gradients, excessive glassmorphism, glowing borders, random floating particles or template-like AI dashboard styling.
- Keep camera frames and derived biometric data on-device. Do not add a backend or upload webcam frames.
- Keep all existing working features unless there is a clear technical reason to change them.
- Keep TypeScript strict and avoid broad `any` usage.
- Do not suppress compiler errors or tests to make the project appear successful.
- Do not claim that synthetic tests prove real-world webcam accuracy.
- Run the project's tests and production build after implementation.
- If a requested capability cannot be made reliable with the available model or evidence, disclose the limitation rather than pretending it works.

---

# 2. Existing project: inspect these actual modules first

The supplied project currently includes React, TypeScript, Vite, MediaPipe Tasks Vision and Canvas 2D.

Important existing files include:

```text
src/
├── app/
│   └── providers/
│       ├── CameraProvider.tsx
│       └── SettingsProvider.tsx
├── components/
│   ├── camera/
│   ├── feedback/
│   └── navigation/
│       └── TopBar.tsx
├── features/
│   ├── overview/
│   ├── gesture-lab/
│   │   ├── GestureLabWorkspace.tsx
│   │   └── handOverlay.ts
│   ├── face-tracking/
│   │   ├── FaceTrackingWorkspace.tsx
│   │   └── faceOverlay.ts
│   ├── air-canvas/
│   │   ├── AirCanvasWorkspace.tsx
│   │   ├── airCanvasStateMachine.ts
│   │   ├── canvasEngine.ts
│   │   └── airCanvas.test.ts
│   └── settings/
├── services/
│   ├── camera/
│   ├── performance/
│   ├── settings/
│   └── vision/
│       ├── visionModelService.ts
│       ├── frameScheduler.ts
│       ├── gestureClassifier.ts
│       ├── headPose.ts
│       ├── facialActionAnalyzer.ts
│       └── associated tests
├── types/
│   └── vision.ts
├── utils/
│   ├── coordinates.ts
│   └── oneEuroFilter.ts
└── index.css
```

The file list is a starting point, not a restriction. Trace the actual data flow through hooks, providers, model services, workspaces, state machines and rendering code. Add, move or refactor files where necessary.

## 2.1 Current source observations to verify

The supplied source currently contains:

- `headPose.ts` extracts yaw, pitch and roll from MediaPipe's facial transformation matrix and falls back to landmark geometry.
- Its existing tests use generated rotation matrices. Those tests do not prove that physical left/right/up/down movement is labeled correctly by the actual webcam pipeline.
- `facialActionAnalyzer.ts` uses manually authored formulas over MediaPipe blendshape values. It is an observable facial-action-pattern heuristic, not a trained facial-emotion classifier.
- `gestureClassifier.ts` uses strict geometric conditions and returns `unknown` when none of the conditions match. Some valid real-world poses can therefore fall through the classifier.
- `AirCanvasWorkspace.tsx` already has pinch-related toolbar hit-testing, but its toolbar is a separate area rather than a complete in-camera overlay.
- The current visual system uses slate surfaces and cyan/blue accents in navigation and workspaces.

Treat these as findings to investigate, not permission to make superficial changes.

---

# 3. Fix face-direction recognition

## 3.1 Define the direction convention first

The application must define exactly what Left, Right, Up and Down mean.

Use the following user-facing convention:

- **Your Left** — the user's own anatomical left.
- **Your Right** — the user's own anatomical right.
- **Up** — the user tilts/turns their face upward.
- **Down** — the user tilts/turns their face downward.

If the implementation instead uses screen-relative direction, label it explicitly as “Screen Left/Right.” Do not mix anatomical direction and mirrored-preview direction.

For this application, prefer the user's anatomical left/right and show a small note in the UI explaining that the live preview is mirrored.

## 3.2 Audit the entire transform pipeline

Trace all of the following:

1. MediaPipe Face Landmarker output.
2. Facial transformation matrix format and storage order.
3. Matrix-to-Euler-angle decomposition.
4. Yaw, pitch and roll sign convention.
5. The `mirrored` setting.
6. CSS video mirroring.
7. Landmark overlay mirroring.
8. Head-direction classification.
9. Direction label rendering.

Do not assume that the sign convention used by a synthetic matrix is the same as the convention produced by the actual MediaPipe runtime.

Verify whether the matrix is being interpreted with the correct row/column convention and whether the selected Euler decomposition matches its rotation order. Check axis orientation and handedness before applying sign corrections.

## 3.3 Correct yaw and pitch

Fix the sign and coordinate mapping so the real camera behavior matches the defined convention.

Required behavior:

| User movement | Required result |
|---|---|
| Face straight toward camera | Center |
| Turn own head to the left | Your Left |
| Turn own head to the right | Your Right |
| Look/tilt upward | Up |
| Look/tilt downward | Down |

The result must remain correct with:

- Mirrored preview enabled.
- Mirrored preview disabled.
- Different camera aspect ratios.
- Normal head movement and small rotations.
- Face reacquisition after temporary tracking loss.

Do not change the actual geometric direction merely because the displayed video is mirrored. Rendering coordinates and semantic head direction are separate concerns.

## 3.4 Use calibration and robust geometry

If the transformation matrix is unreliable in the selected runtime, use a validated alternative based on the face geometry or solvePnP-style pose estimation with appropriate 3D reference points and camera assumptions.

Do not use a simplistic nose-to-eye midpoint ratio as the only final solution if it cannot distinguish pitch and yaw robustly.

Add an optional short neutral-pose calibration:

1. Ask the user to face the camera naturally.
2. Capture a stable baseline over several valid frames.
3. Estimate neutral yaw and pitch offsets.
4. Apply offsets to subsequent estimates.
5. Allow recalibration.
6. Reset calibration when camera orientation or relevant settings change.

Calibration must not hide a fundamentally incorrect coordinate transform.

## 3.5 Temporal stability

- Smooth small pose noise without adding noticeable lag.
- Use a dead zone around Center.
- Use hysteresis near direction boundaries.
- Avoid rapid Left/Right or Up/Down flicker.
- Reset stale direction state when the face is lost.
- Do not display Center as a fake fallback when pose estimation is unavailable.

## 3.6 Required tests

Add tests for:

- Positive and negative yaw.
- Positive and negative pitch.
- Combined yaw and pitch.
- Roll without falsely changing direction.
- Mirrored and unmirrored preview.
- Neutral calibration offset.
- Boundary/dead-zone behavior.
- Invalid transformation matrices.
- Landmark fallback.
- Face loss and reacquisition.

Most importantly, provide a physical webcam validation checklist. A synthetic test alone is not sufficient.

---

# 4. Replace the current emotion heuristic with genuine facial-expression recognition

## 4.1 Current problem

The current `facialActionAnalyzer.ts` manually derives labels from MediaPipe blendshapes. This can describe visible facial-action patterns, but it is not a trained facial-expression recognition model.

Do not simply tune the existing hardcoded formulas and call the problem solved.

The user wants recognizable expression categories such as:

- Happy
- Sad
- Angry
- Fear
- Shock / Surprise
- Disgust
- Neutral

Use the exact user-facing labels above where the chosen model supports them. “Shock” may be displayed as **Shock / Surprise** if the model's actual class is Surprise. Do not invent a separate Shock class if the model does not provide one.

## 4.2 Select and integrate a real trained model

Research and select a real facial-expression recognition model that can run entirely in the browser.

Before integration, verify:

- Model architecture and source.
- Actual output labels.
- Training/evaluation datasets.
- Published evaluation evidence and its limitations.
- License and redistribution rights.
- Input image dimensions and preprocessing requirements.
- Whether the model expects grayscale or RGB.
- Normalization and channel order.
- Model size and download behavior.
- Browser runtime compatibility.
- CPU/WASM/WebGL performance.
- Whether the model performs single-label or multi-label classification.

Prefer a model with documented support for the core categories Happy, Sad, Angry, Fear, Surprise, Disgust and Neutral.

A model trained on a facial-expression dataset such as FER2013 or another suitable documented dataset may be considered, but do not assume that dataset name alone proves model quality.

Do not fabricate model accuracy, provenance or license details.

If a suitable model cannot be verified, report the limitation and propose the most defensible alternative. Do not silently continue using blendshape heuristics while claiming that real emotion recognition has been fixed.

## 4.3 Inference pipeline

Use MediaPipe Face Landmarker for face localization/alignment if useful, but use the selected trained classifier for expression classification.

Implement the complete pipeline:

```text
Camera frame
→ face detection
→ face crop / alignment
→ resize to model input dimensions
→ exact model-specific preprocessing
→ on-device model inference
→ output validation
→ score interpretation
→ temporal stabilization
→ expression UI
```

Requirements:

- Correctly crop the face without cutting off important facial regions.
- Preserve the model's expected color space and input normalization.
- Avoid stretching the face.
- Handle partial faces and occlusion.
- Validate tensor dimensions and finite output values.
- Keep inference on-device.
- Avoid running a second full-resolution face detector if MediaPipe already provides the required face crop.
- Do not block the UI thread unnecessarily.
- Reuse model instances and dispose them correctly.
- Provide model-loading and model-failure states.

## 4.4 Expression labels and result UI

Show the primary detected expression prominently:

- 😀 Happy
- 🙁 Sad
- 😠 Angry
- 😨 Fear
- 😲 Shock / Surprise
- 🤢 Disgust
- 😐 Neutral

Use icons/emojis sparingly and consistently. The text label must remain clear and professional.

Show:

- Primary expression.
- Model score for each supported category.
- A confidence/uncertainty indication whose meaning matches the model output.
- Secondary expression scores if the model supports meaningful multi-label output.
- A short history of recent predictions.
- A visible state when no face is detected.
- A visible state when the model is uncertain or unavailable.

Do not make Neutral the automatic fallback when the model is uncertain.

## 4.5 Correct score semantics

If the model produces a softmax distribution:

- Explain that scores are relative model class scores.
- Display the classes according to the model's actual output.
- Do not claim that a 90% score means a 90% probability that the person internally feels that emotion.
- Use uncertainty handling where confidence is low or the top classes are too close.

If the model produces multi-label outputs:

- Preserve independent scores.
- Do not force them to sum to 100%.
- Do not collapse all outputs into a single category.

Do not mix the current blendshape heuristic score with trained-model scores as if they were equivalent.

## 4.6 Temporal stabilization

Implement:

- Short-window score smoothing.
- Hysteresis for primary expression changes.
- A minimum stable duration that does not make the UI sluggish.
- Fast response to clear expression changes.
- Face-loss reset.
- Reacquisition handling.
- Uncertainty when the face is poorly visible.

Do not freeze an old expression indefinitely after the face disappears.

## 4.7 Important interpretation limits

The app may estimate visible facial-expression categories. It must not claim to know a person's internal emotional state with certainty or make clinical/psychological diagnoses.

Do not claim crying detection unless a separate validated capability actually exists.

Do not use head direction as an emotion feature. Looking down must not automatically mean Sad; looking up must not mean Shock; turning away must not become Fear.

---

# 5. Improve Gesture Lab so valid hand poses are recognized

## 5.1 Current issue

The current classifier uses strict geometry checks. When a hand pose misses one threshold, it can fall through to `Unknown`.

Do not fix this by removing Unknown entirely. Unknown is necessary for genuinely ambiguous or unsupported poses. The goal is to make valid supported gestures reliably recognizable and make uncertainty informative rather than the default result.

## 5.2 Supported gestures

Retain and improve these supported gestures:

- Peace Sign.
- Thumbs Up.
- Thumbs Down.
- Open Palm.
- Closed Fist.
- Pointing Up.
- Pointing Down.
- Pointing Left.
- Pointing Right.
- Rock / Horns.
- Pinch where required by Air Canvas.

## 5.3 Replace brittle all-or-nothing decisions

Audit `gestureClassifier.ts`.

Improve classification using a robust combination of:

- 21-point hand landmarks.
- Finger joint angles.
- Finger extension and curl scores.
- Finger-tip-to-palm distances.
- Relative finger spread.
- Thumb opposition.
- Palm orientation.
- Wrist-relative direction vectors.
- Hand scale normalization.
- Handedness when reliable.
- Mirrored-preview-aware direction mapping.

Do not rely only on finger counting.

Use continuous feature scores and candidate gesture scoring where appropriate. A valid pose should not fail solely because one landmark is slightly noisy or a finger is partially occluded.

Use adaptive thresholds based on palm scale and pose geometry. Do not use arbitrary global pixel thresholds.

## 5.4 Orientation robustness

Test each gesture:

- Palm facing camera.
- Back of hand facing camera.
- Hand rotated clockwise and counter-clockwise.
- Hand held at a moderate angle.
- Left hand and right hand.
- Different distances from camera.
- Natural finger spacing.
- Partial occlusion where recognition remains feasible.

For direction gestures, distinguish the direction the index finger points from the direction the entire hand moves.

## 5.5 Classification states

Separate these states:

- No hand detected.
- Hand detected, pose transitioning.
- Supported gesture recognized.
- Pose detected but ambiguous.
- Unsupported pose.
- Tracking lost.

Do not use the same `Unknown` label for all of them.

When the hand is detected but the pose is ambiguous, show a short actionable hint such as “Extend your index finger more clearly” or “Separate your index and middle fingers.”

When a supported gesture is stable, show it immediately and clearly.

## 5.6 Debugging and tuning panel

Add an optional technical panel showing:

- Per-finger extension/curl state.
- Palm orientation.
- Candidate gesture scores.
- Current selected gesture.
- Temporal stability.
- Tracking state.
- Landmark visibility/validity where available.

This panel is for debugging and must not clutter the default interface.

## 5.7 Temporal stabilization

- Stabilize genuine pose changes.
- Do not require an unnecessarily long hold.
- Do not keep the previous gesture after tracking loss.
- Reset the stabilizer when the hand disappears.
- Avoid rapid switching between similar gestures.
- Keep geometric match score and temporal stability separately labeled.

## 5.8 Required tests

Create unit tests for all supported gestures across left/right hands, multiple rotations, different hand scales, landmark jitter, partial occlusion, transitions and tracking loss.

Add recorded or manually captured landmark fixtures only when their provenance and intended pose are documented. Do not generate fake fixtures and present them as real camera validation.

---

# 6. Air Canvas — put the entire toolbar inside the camera stage

This is a major interaction redesign.

## 6.1 Core requirement

The user must be able to operate the complete Air Canvas interface with their fingers in front of the webcam.

**The toolbar must be visually integrated inside the camera/drawing stage.** Do not leave the main toolbar as a separate panel below or beside the camera.

The camera stage should contain:

- Live camera feed.
- Drawing canvas overlay.
- Hand skeleton.
- Fingertip cursor.
- In-camera toolbar.
- Tool and color selection.
- Brush and eraser size controls.
- Undo and redo.
- Clear and export.
- Current interaction mode and short gesture guide.

The toolbar must remain readable and must not cover most of the drawing area. Use a compact dock anchored inside the camera frame, such as a bottom overlay strip plus a collapsible tool/settings panel.

## 6.2 Finger-operated controls

Every important control must be reachable with the hand pointer:

- Brush.
- Eraser.
- All palette colors.
- Custom color if implemented.
- Brush size.
- Eraser size.
- Undo.
- Redo.
- Clear.
- Save/export.
- Fullscreen.
- Toolbar collapse/expand.
- Exit or camera stop where appropriate.

Do not leave a native browser color input as the only way to select custom color if it cannot be controlled through the in-camera pointer. If custom color selection is offered, provide an accessible in-app palette/picker that supports finger interaction.

## 6.3 Simple interaction model

Use a consistent gesture model:

- **Index finger extended:** move the pointer and draw when outside the toolbar.
- **Pinch thumb + index:** click/select a toolbar control.
- **Pinch and hold while moving over a slider:** adjust brush or eraser size.
- **Open palm:** pause drawing / pen up.
- **Closed fist:** optional temporary erase only if it is reliable and clearly indicated.

Do not let a pinch accidentally draw a line.

Do not let the drawing gesture trigger toolbar buttons without a deliberate selection action.

## 6.4 Toolbar pointer behavior

Implement a proper hand-pointer interaction layer:

1. Map index fingertip coordinates to the actual visible camera-stage coordinates.
2. Correct for mirror, crop, object-fit and responsive scaling.
3. Show a visible fingertip cursor when the hand is tracked.
4. Highlight a control when the pointer is hovering over it.
5. Use pinch detection as a deliberate click/press.
6. Provide a visible pressed/selected state.
7. Support pinch-drag for sliders.
8. Release the control correctly when pinch ends.
9. Prevent repeated activation while the user continues holding a pinch.
10. Add a short cooldown/debounce after selection.
11. Provide a clear way to exit toolbar mode and return to drawing.

Dwell selection may be offered as an optional alternative, but it must have a visible progress ring and must not silently trigger controls.

## 6.5 Make controls easy to hit

- Use large hit targets suitable for imperfect webcam pointing.
- Add spacing between adjacent controls.
- Do not use tiny swatches or thin slider tracks.
- Make selected tool and selected color unmistakable.
- Show the current brush/eraser size numerically.
- Show a live brush preview.
- Make slider values change smoothly without jitter.
- Avoid accidental selection when the pointer merely passes over a control.
- Keep the menu legible against varying camera backgrounds using a restrained opaque/translucent surface.

## 6.6 Toolbar organization

Organize the in-camera toolbar into logical groups:

**Tools**
- Brush.
- Eraser.

**Colors**
- A clear palette with several distinct useful colors.
- A visible selected-color indicator.
- Optional custom color picker.

**Size**
- Brush-size slider.
- Eraser-size slider.
- Numeric size readout.
- Live preview.

**Actions**
- Undo.
- Redo.
- Clear.
- Export/save.
- Fullscreen.
- Collapse/expand.

Use compact icons with labels or tooltips. Do not make users guess what an icon does.

## 6.7 Air Canvas state machine

Keep explicit and mutually exclusive states, such as:

- DRAWING
- TOOLBAR_HOVER
- TOOLBAR_PRESSED
- SLIDER_DRAG
- PAUSED
- TRACKING_LOST
- RESUMING

Rules:

- Entering toolbar interaction ends the active drawing stroke.
- A toolbar click changes exactly one intended control.
- A pinch held on a slider changes the value continuously.
- Releasing pinch ends the interaction.
- Leaving the toolbar and returning to drawing must be deliberate and predictable.
- Tracking loss cancels toolbar presses and ends the current stroke.
- No drawing line may connect across a toolbar interaction, pause or tracking interruption.

## 6.8 Drawing fidelity

Preserve the actual fingertip path.

- Use the One Euro filter or a validated velocity-aware alternative.
- Preserve small movements and corners.
- Avoid excessive lag.
- Suppress stationary jitter.
- Use distance-aware sampling and smooth curve rendering.
- Do not auto-straighten or beautify freehand lines.
- Do not replace the user's path with geometric shapes.
- Preserve figure-eight paths as one continuous stroke when the drawing state remains active.
- Create a new stroke after pen-up or tracking loss.
- Never bridge a gap with a straight line.

## 6.9 Conventional controls

Mouse, touch and keyboard operation must continue to work. Hand control must not break accessibility or conventional drawing.

---

# 7. Professional visual redesign — remove the blue theme

## 7.1 Design objective

Replace the current slate/cyan blue-heavy interface with a cohesive, professional, visually appealing design.

The result should feel like a carefully art-directed creative/computer-vision product—not a generic AI dashboard template.

Avoid:

- Dominant cyan or electric blue.
- Blue-purple AI gradients.
- Neon glow everywhere.
- Excessive glassmorphism.
- Random floating blobs or particles.
- Overuse of rounded cards.
- Excessive shadows.
- Huge decorative headings.
- Emoji as the primary visual language.
- Repetitive generic feature cards.
- Inconsistent icon sizes and spacing.

## 7.2 Suggested palette direction

Use a sophisticated warm-neutral foundation with a small number of intentional accents. One possible direction:

- Deep charcoal / ink for dark surfaces.
- Warm ivory / soft stone for light surfaces.
- Muted sage or olive as a calm functional accent.
- Warm coral / terracotta for active creative actions.
- Soft amber for attention and selected states.
- Muted plum or burgundy as a restrained secondary accent.

You may refine these values, but do not bring back the old dominant blue/cyan look.

The palette must have:
- Strong contrast.
- Clear semantic colors for success, warning and error.
- Consistent color tokens.
- Both dark and light theme support if both themes are retained.
- Accessible focus indicators.

## 7.3 Visual language

Use:

- Strong typographic hierarchy.
- A considered display font and readable interface font.
- Consistent spacing scale.
- Subtle borders and restrained depth.
- Sophisticated surface contrast.
- Carefully selected icons.
- Purposeful motion.
- Clear hover, active, focus, disabled and loading states.
- Consistent panel and toolbar geometry.
- Proper alignment and whitespace.
- Visual emphasis on live camera content rather than decorative UI.

The interface may use subtle dimensionality and layered depth, but it must remain restrained and professional.

## 7.4 Workspace-specific design

**Overview**
- Strong product identity.
- Three clear workspace entry points.
- Concise explanation of capabilities.
- No generic dashboard KPI cards that display meaningless numbers.

**Gesture Lab**
- Large camera stage.
- Clear detected gesture.
- Clean gesture reference gallery.
- Technical details available but not always visible.

**Face Tracking**
- Large face camera stage.
- Expression result panel.
- Clear score visualization.
- Independent head-direction panel.
- Model limitations in concise readable language.

**Air Canvas**
- Camera/drawing stage is the main focus.
- Toolbar integrated inside the stage.
- Large, reachable finger-operated controls.
- No side panel that steals the majority of the drawing area.

**Settings**
- Simple, organized preferences.
- No decorative toggles.
- Clear descriptions of each setting.

## 7.5 Design-system implementation

Refactor `src/index.css` and component styles to use centralized CSS variables/design tokens.

Update all relevant components, not only the top navigation. Search for hardcoded cyan/blue classes and replace them consistently.

Do not leave one workspace in the old blue theme while another uses the new palette.

---

# 8. Face Tracking and Gesture Lab visual clarity

## 8.1 Face Tracking

Make it immediately obvious:

- Whether a face is detected.
- Which direction the user is facing.
- Which expression is currently estimated.
- How strong the model's class scores are.
- Whether the result is uncertain.
- Whether the model is loading or unavailable.

Use readable score bars or a compact distribution chart. Do not use fake animated meters.

## 8.2 Gesture Lab

Make it immediately obvious:

- Whether a hand is detected.
- Which hand is being tracked, when reliable.
- Which gesture is recognized.
- Which fingers are considered extended or curled, if technical details are enabled.
- Whether the classifier is uncertain or the hand is lost.

Use a clear gesture reference visual. Do not let the UI show a large `UNKNOWN` panel without explaining what is wrong or what the user should do next.

---

# 9. Performance and lifecycle

Preserve and improve the existing performance architecture.

- One camera lifecycle owner.
- No duplicate streams.
- No duplicate inference loops.
- Only the active workspace runs its required model.
- Dispose model instances correctly.
- Cancel animation frames and listeners on unmount.
- Avoid React state updates on every frame.
- Use refs and direct canvas rendering for high-frequency data.
- Pause unnecessary work when the tab is hidden.
- Keep inference and drawing responsive.
- Measure real FPS and latency.
- Do not hardcode performance metrics.

Emotion inference may be more expensive than landmark inference. Schedule it appropriately and avoid running a heavy expression classifier on every single camera frame if it causes UI lag. Use a measured cadence and reuse the most recent valid result between classifier updates, with an accurate timestamp.

Do not let a slower emotion model reduce the responsiveness of head tracking, gesture tracking or Air Canvas.

---

# 10. Testing requirements

## 10.1 Head direction

Test all five directions, mirrored/unmirrored settings, neutral calibration, pitch/yaw combinations, invalid matrix handling and reacquisition.

Include a manual webcam test where the person physically turns their own head left/right and looks up/down. Record whether the displayed convention is anatomical or screen-relative.

## 10.2 Facial-expression model

Test:

- Model loading.
- Correct input preprocessing.
- Output tensor parsing.
- All model-supported labels.
- Invalid outputs.
- Low-confidence/uncertain state.
- Face loss and reacquisition.
- Temporal stability.
- No fake Neutral fallback.
- No stale predictions after tracking loss.

Use documented test images or fixtures only where licensing permits. Do not claim these tests prove universal emotion-recognition accuracy.

## 10.3 Gesture Lab

Test every supported gesture with:
- Left and right hands.
- Different rotations.
- Different hand sizes/distances.
- Landmark noise.
- Ambiguous poses.
- Partial occlusion.
- Transitions.
- Tracking loss.

Verify that valid poses no longer fall into Unknown because of one overly strict threshold.

## 10.4 Air Canvas finger controls

Test every in-camera control using the webcam hand pointer:

- Brush selection.
- Eraser selection.
- Every color swatch.
- Custom color if available.
- Brush-size slider.
- Eraser-size slider.
- Undo.
- Redo.
- Clear.
- Export.
- Fullscreen.
- Toolbar collapse/expand.
- Return to drawing.

Also test:
- Pinch click.
- Pinch-drag.
- Pinch release.
- Pointer hover.
- Accidental activation prevention.
- Camera mirror on/off.
- Responsive resize.
- Tracking loss during a toolbar action.
- Tracking loss during drawing.
- Figure-eight and handwriting.
- Stationary fingertip jitter.

Do not mark finger-operated toolbar acceptance as passed if only mouse clicks were tested.

## 10.5 Visual and responsive QA

Check:
- Desktop laptop viewport.
- Smaller laptop viewport.
- Tablet.
- Mobile.
- Dark and light themes if both remain.
- Camera stage alignment.
- Toolbar readability over the camera.
- No controls clipped outside the camera stage.
- No old dominant cyan/blue theme remnants.
- Keyboard focus and accessible names.

## 10.6 Build and automated tests

Run the actual package scripts defined by the project. At minimum:

- Unit tests.
- TypeScript type-check.
- Lint, if configured.
- Production build.

Do not invent package scripts. If a script is missing, add it correctly and document it.

---

# 11. Final deliverables

Deliver the complete modified Masti मज्जा HUB project, not just code snippets.

Include:

- Corrected head-direction estimation.
- Physical direction-validation checklist.
- Real trained facial-expression model integration, or an explicit documented blocker if no suitable model can be verified.
- Clear expression labels: Happy, Sad, Angry, Fear, Shock/Surprise, Disgust and Neutral where supported by the model.
- Improved gesture recognition with robust orientation handling.
- Better hand-detection and uncertainty states.
- Fully finger-operated Air Canvas toolbar inside the camera stage.
- Finger-operated color selection and brush/eraser size adjustment.
- Improved drawing state machine and path fidelity.
- New professional color system replacing the blue/cyan theme.
- Consistent redesign across all workspaces.
- Tests and updated documentation.
- A clean production build.

Do not remove mouse/touch/keyboard alternatives.

---

# 12. Final engineering report

After implementation, report:

1. Root cause of reversed head direction.
2. Exact coordinate convention chosen.
3. How mirrored preview is handled.
4. Tests performed for left/right/up/down.
5. Facial-expression model selected, source, license, labels and limitations.
6. Whether outputs are single-label or multi-label.
7. How uncertainty and confidence are handled.
8. Which emotion categories are actually supported.
9. Gesture classifier changes and supported poses.
10. Why valid poses previously fell into Unknown.
11. Air Canvas toolbar placement and finger interaction design.
12. How each toolbar control is selected with the hand.
13. How brush and eraser size are adjusted by hand.
14. Drawing and tracking-loss improvements.
15. New color palette and design-system changes.
16. Files modified and created.
17. Automated test results.
18. Production build result.
19. Physical webcam tests actually performed.
20. Tests that could not be performed.
21. Remaining limitations.
22. Exact local run instructions.

Separate verified results from assumptions. Do not report webcam tests as passed unless they were physically performed.

---

# 13. Definition of done

The task is complete only when:

- Turning the user's head right reports Your Right.
- Turning the user's head left reports Your Left.
- Looking up reports Up.
- Looking down reports Down.
- The above behavior is correct with mirrored and unmirrored preview.
- Facial-expression labels come from a genuine trained classifier, not merely the old hand-authored blendshape formulas.
- Happy, Sad, Angry, Fear, Shock/Surprise, Disgust and Neutral are shown only when supported by the selected model.
- Uncertain output is not falsely labeled Neutral.
- Valid supported hand poses are recognized reliably across normal rotations and both hands.
- Unknown is reserved for genuinely ambiguous, unsupported or invalid poses.
- Air Canvas toolbar is inside the camera/drawing stage.
- The user can select tools, colors, brush size, eraser size and actions using their fingers.
- Pinch selection does not accidentally draw.
- Toolbar interaction does not create unwanted lines.
- Drawing remains smooth and faithful to the fingertip.
- The design no longer uses the old blue/cyan theme as its dominant identity.
- The entire application has a coherent, professional visual system.
- Existing useful functionality remains intact.
- Tests and production build pass.
- Real-camera validation is reported honestly.

**Do not stop after changing labels, colors or layout. Fix the underlying computer-vision logic and finger interaction system, then complete the professional redesign.**
