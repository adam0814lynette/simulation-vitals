# Simulated Patient Monitor – Codex Handoff

**Current iteration: v1.0.5**

## Project Purpose

Build a browser-based simulated patient monitor for healthcare simulation training.

The application should visually resemble a bedside patient monitor and allow an operator to preconfigure a set of numbered stages/presets, then switch between those stages during a simulation.

The student-facing display should show realistic-looking vital signs and animated waveforms while keeping operator notes and scenario details hidden.

The first goal is **not** to build every advanced feature at once. The immediate goal is to produce a **simple, polished, reliable Version 1** with smooth animation, correct display behavior, and dependable preset transitions.

---

# Core Use Case

The monitor will typically be:

1. Configured by an operator in a simulation control room.
2. Displayed in a browser.
3. Screen-mirrored or otherwise presented to a simulation room.
4. Controlled by the operator using numbered presets.
5. Viewed by students as though it were a real bedside patient monitor.

The student should **not** be able to infer the scenario condition from preset names or labels.

For example:

- Preset 1 might represent baseline.
- Preset 2 might represent atrial fibrillation.
- Preset 3 might represent hypotension.
- Preset 4 might represent deterioration.
- Preset 5 might represent recovery.

However, on the student-facing monitor, only the numbers should be visible:

`1  2  3  4  5`

No descriptive titles should appear next to the preset buttons.

---

# Version 1 Scope

Keep Version 1 intentionally simple.

## Setup / Configuration Screen

On launch, the user should see a setup screen.

The setup screen should allow the operator to:

- Select how many presets/stages are needed.
- Configure each preset.
- Enter operator-only notes for each preset.
- Start the simulation once configuration is complete.
- Clear presets and start over if needed.
- Export the configured scenario to a JSON file.
- Import a previously exported scenario from a JSON file.

Scenario files make it possible to configure one device and copy the same 1–10
presets to other computers or iPads. Imports replace the current setup only after
basic format and value validation succeeds. Browser `localStorage` remains the
normal per-device persistence mechanism after import.

Each preset should include:

- Preset number
- Operator notes
- Heart rate
- Rhythm
- SpO2
- Systolic blood pressure
- Diastolic blood pressure
- MAP
- ETCO2
- Respiratory rate
- Transition type
- Transition duration when applicable

### Transition Types

Each preset should allow one of:

- `Immediate`
- `Transition over X seconds`

The transition setting belongs to the destination preset.

Example:

Preset 1:
- HR 80
- SpO2 98
- BP 120/80
- Sinus rhythm
- Immediate

Preset 2:
- HR 150
- SpO2 94
- BP 100/60
- Atrial fibrillation
- Transition over 10 seconds

When Preset 2 is selected, numerical values should smoothly transition from the current values to the preset values over 10 seconds.

---

# Student-Facing Monitor

The monitor should use a dark background with high-contrast colors similar to a bedside patient monitor.

Recommended color conventions:

- ECG / Heart Rate: green
- SpO2 / pleth: yellow
- Blood pressure / pulse-related waveform: red
- ETCO2 / respiratory waveform: white

The monitor should display:

## Numerical Values

- Heart rate
- SpO2
- Blood pressure
- MAP
- ETCO2
- Respiratory rate

## Waveforms

- ECG waveform
- SpO2 pleth waveform
- Arterial/pulse-style waveform
- Capnography waveform

## Controls

At the bottom of the monitor:

- Preset buttons using numbers only
- Mute
- Pause / Resume
- Reset if needed
- The monitor requests a browser Screen Wake Lock while it is running so the display can remain awake during a simulation.

The wake lock is requested when the monitor starts, reacquired when the page becomes visible again, and released when Reset returns to setup. Browsers that do not support the Screen Wake Lock API, or that reject the request, should continue without the feature.

Avoid exposing scenario notes, condition names, or descriptive preset titles on the live monitor.

---

# Rhythm Support for Version 1

The initial rhythm list can remain small.

At minimum:

- Normal sinus rhythm
- Sinus tachycardia
- Sinus bradycardia
- Atrial fibrillation

The rhythm and rate should be treated separately.

Examples:

- Sinus rhythm at 72 bpm
- Sinus tachycardia at 140 bpm
- Atrial fibrillation at 90 bpm
- Atrial fibrillation at 150 bpm

The rhythm engine should not hard-code a single rate for a rhythm.

---

# Atrial Fibrillation Behavior

A-fib should look recognizably different from sinus rhythm.

Desired characteristics:

- Irregular R-R intervals
- No consistent P wave
- Slightly irregular baseline behavior
- Beep timing should follow the actual QRS timing
- Numeric heart rate should still reflect the configured target rate

It does not need to be diagnostically perfect, but it should look believable for simulation training.

---

# Audio

Use the browser Web Audio API for the heartbeat tone.

Requirements:

- A short beep on each QRS / heartbeat event
- The beep should follow the ECG timing
- A-fib should produce irregularly spaced beeps
- Include a mute control

Do not simply run the audio from a separate fixed interval if the visual ECG uses different timing.

The ECG and beep should be driven from the same heart-event timing source.

---

# Current Problem to Solve

The previous prototype had two major issues:

1. ECG animation did not display correctly.
2. Other measurements / waveforms did not reliably display.
3. Animation was not smooth enough.

The next iteration should focus on **correctness and smoothness before adding features**.

---

# Animation Architecture Recommendation

This is the most important technical area to improve.

Use a single central animation loop based on:

```js
requestAnimationFrame()
```

Do not use separate `setInterval()` loops for each waveform.

All waveform rendering should be coordinated from a shared animation clock.

## Use Time-Based Movement

Do not move traces by a fixed number of pixels per frame.

Instead use elapsed time.

Example concept:

```js
const now = performance.now();
const dt = (now - previousTime) / 1000;
previousTime = now;

scrollPosition += pixelsPerSecond * dt;
```

This ensures smooth movement even if the browser renders at:

- 60 Hz
- 120 Hz
- 144 Hz
- or temporarily drops frames

The waveform speed should depend on time, not frame count.

---

# Canvas Handling

If Canvas is used:

- Resize each canvas using its displayed CSS size.
- Account for `devicePixelRatio`.
- Resize after switching from the setup screen to monitor view.
- Resize on browser/window resize.
- Avoid resizing the canvas on every animation frame.

Recommended pattern:

```js
function resizeCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;

  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);

  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
```

Then draw using CSS-pixel dimensions.

---

# Preferred Waveform Engine Design

Use one simulation state object.

Example:

```js
const state = {
  hr: 80,
  rhythm: "sinus",
  spo2: 98,
  systolic: 120,
  diastolic: 80,
  map: 93,
  etco2: 5.0,
  rr: 16
};
```

Also keep a target state:

```js
const targetState = { ... };
```

For timed transitions:

```js
const transition = {
  active: true,
  startTime: performance.now(),
  durationMs: 10000,
  from: {...state},
  to: {...targetState}
};
```

Then update displayed values using interpolation.

Example:

```js
function lerp(a, b, t) {
  return a + (b - a) * t;
}
```

Clamp:

```js
t = Math.min(1, Math.max(0, t));
```

When `t === 1`, finish the transition and lock values to the preset.

---

# Waveform Timing

Each waveform should be derived from physiological time.

## ECG

The ECG should be event-driven by heartbeats.

For sinus rhythm:

```text
beatInterval = 60 / HR
```

For A-fib:

Vary each R-R interval around the target rate.

Example concept:

```js
baseInterval = 60 / hr;
rrInterval = baseInterval * randomFactor;
```

A useful random range might be approximately:

```text
0.65 to 1.35
```

but this can be tuned visually.

Do not randomize the trace every frame. Generate beat-level variation so the rhythm remains visually coherent.

---

# Waveform Morphology

## Sinus ECG

A single beat can include approximately:

- baseline
- P wave
- PR segment
- Q
- R
- S
- ST segment
- T wave
- baseline

It does not need to be medically exact, but the pattern should be recognizable.

## A-fib ECG

- Remove consistent P waves.
- Add subtle low-amplitude fibrillatory baseline activity.
- Schedule QRS complexes at irregular intervals.
- Keep QRS morphology relatively consistent.

---

# Pleth Waveform

The pleth waveform should approximately follow pulse rate.

Use a smoother rounded shape:

- fast systolic rise
- slower decay
- optional small dicrotic notch

It should be synchronized reasonably closely with the heart rate.

Amplitude does not need to be physiologically tied to SpO2 in Version 1.

---

# Blood Pressure / Pulse Waveform

Use an arterial-style waveform.

It can follow heart timing similar to the pleth.

The numeric BP values are more important than waveform amplitude accuracy in Version 1.

---

# Capnography

Capnography should be driven by respiratory rate.

Example respiratory period:

```text
period = 60 / respiratoryRate
```

The waveform should resemble:

1. baseline
2. expiratory upstroke
3. alveolar plateau
4. inspiratory downstroke
5. baseline

It should scroll continuously and smoothly.

---

# Rendering Strategy

Avoid recalculating or allocating large arrays every frame.

Possible good approaches:

### Option A – Procedural waveform

For each horizontal sample position:

```js
time = simulationTime - x / pixelsPerSecond;
value = waveformFunction(time);
```

Then draw the line.

This is simple and deterministic.

### Option B – Ring buffer

Maintain a fixed-size circular buffer of waveform samples.

Add new samples based on elapsed time.

Render the buffer each frame.

Either approach is acceptable.

For this project, favor clarity and reliability over extreme optimization.

---

# Smoothness Goals

Aim for:

- 60 FPS where available
- no visible stutter
- no jerky horizontal movement
- no trace jumping during transitions
- no canvas clearing/flicker artifacts
- all traces moving at a consistent horizontal speed

Use:

```js
performance.now()
```

for timing.

Do not rely on:

```js
Date.now()
```

for animation timing if `performance.now()` is available.

---

# Preset Behavior

When the operator clicks a preset:

## Immediate preset

All values should change immediately.

Waveform rhythm should switch promptly.

## Timed transition preset

Numerical values should interpolate smoothly.

Example:

Current HR: 80  
Preset HR: 140  
Transition: 10 seconds

The HR display should smoothly move from 80 to 140 over approximately 10 seconds.

The ECG frequency should gradually change as HR changes.

The same applies to:

- SpO2
- systolic BP
- diastolic BP
- MAP
- ETCO2
- respiratory rate

Rhythm type itself may switch immediately at the beginning of the stage in Version 1.

Later iterations may allow more sophisticated rhythm transitions.

---

# MAP

MAP can either be entered manually or automatically calculated.

Preferred approach for Version 1:

Allow auto-calculation using:

```text
MAP ≈ (SBP + 2 × DBP) / 3
```

Round to the nearest integer.

If the existing interface already allows manual MAP entry, either approach is acceptable, but avoid contradictory values.

---

# Setup Screen Guidance

The setup screen should prioritize clarity over visual complexity.

Possible structure:

```text
SIMULATION SETUP

Number of Presets: [ 5 ]

Preset 1
Notes: __________
HR: ___
Rhythm: __________
SpO2: ___
BP: ___ / ___
ETCO2: ___
RR: ___
Transition:
(o) Immediate
( ) Over ___ seconds

Preset 2
...
```

Then:

```text
[ Start Simulation ]
[ Clear All Presets ]
```

The operator notes are not visible in monitor mode.

---

# Live Monitor Layout

A recommended layout:

```text
---------------------------------------------------
| HR     |                                         |
|  142   |       ECG waveform                     |
|        |                                         |
---------------------------------------------------
| SpO2   |                                         |
|   95   |       Pleth waveform                   |
|        |                                         |
---------------------------------------------------
| BP     |                                         |
|110/70  |       Arterial waveform                |
|MAP 83  |                                         |
---------------------------------------------------
| ETCO2  |                                         |
|  4.8   |       Capnography waveform             |
| RR 22  |                                         |
---------------------------------------------------

       [1] [2] [3] [4] [5]

          [Mute] [Pause]
```

The monitor should scale reasonably well for a 1080p display.

---

# Preset Buttons

Important requirement:

Only show numbers.

Correct:

```text
[1] [2] [3] [4] [5]
```

Incorrect:

```text
[1 Baseline]
[2 A-Fib]
[3 Hypotension]
```

Students must not see descriptive preset names.

---

# Operator Notes

The operator should have access to notes during setup.

Example:

```text
1 = Baseline
2 = A-fib
3 = Hypotension
4 = Respiratory deterioration
5 = Recovery
```

For Version 1, the notes may remain on the setup/configuration screen.

A future version may provide a dedicated operator-only control view.

---

# Saving Configuration

Version 1 can use browser `localStorage`.

Save:

- number of presets
- preset settings
- operator notes

Do not add a database or backend yet.

Future versions may support JSON scenario import/export.

---

# Browser Target

Primary target:

- Google Chrome
- Microsoft Edge

Desktop browser only is acceptable for Version 1.

The Screen Wake Lock API is an enhancement rather than a requirement. The monitor must remain usable if wake-lock support is unavailable or the request fails.

The application should work by opening the HTML locally if possible.

Avoid dependencies that require a web server unless there is a strong technical reason.

---

# File Structure

Keep the project simple.

Recommended:

```text
sim-monitor/
│
├── index.html
├── styles.css
├── app.js
└── README.md
```

Additional JavaScript files are fine if separating the waveform engine improves maintainability.

For example:

```text
sim-monitor/
│
├── index.html
├── styles.css
├── app.js
├── waveforms.js
├── audio.js
└── README.md
```

Avoid introducing React, Vue, Angular, or a build system at this stage.

Plain HTML/CSS/JavaScript is preferred.

---

# Testing / Smoke Tests

This is one of the main reasons for moving the project into Codex.

Please create a simple repeatable smoke-test checklist.

At minimum test:

## Page Startup

- Page loads without console errors.
- Setup screen appears.
- Default preset configuration renders correctly.

## Starting Simulation

- Clicking Start Simulation switches to monitor view.
- All numeric values appear.
- All waveform canvases are visible.
- No canvas has width or height equal to zero.

## Screen Wake Lock

- Starting the simulation requests a screen wake lock when the browser supports it.
- Returning to the page after it becomes hidden requests the wake lock again.
- Reset releases the wake lock and returns to setup.
- The monitor remains functional when the API is unavailable or the request is rejected.

## ECG

- Sinus waveform appears.
- QRS complexes are recognizable.
- Rhythm scrolls smoothly.
- Heartbeat beep matches the QRS timing.

## Atrial Fibrillation

- Switching to A-fib changes the ECG appearance.
- R-R intervals become irregular.
- Beeps become irregular.
- The configured HR remains approximately correct over time.

## SpO2

- Numeric SpO2 displays.
- Pleth waveform displays.
- Pleth scrolls smoothly.

## Blood Pressure

- Systolic and diastolic values display.
- MAP displays.
- Pulse/arterial waveform displays.

## Capnography

- ETCO2 displays.
- RR displays.
- Capnography waveform displays.
- Waveform frequency responds to RR.

## Presets

- Clicking each preset updates the monitor.
- Numbered preset buttons work reliably.
- Preset labels contain only numbers.

## Immediate Transition

- Values change immediately.

## Timed Transition

- Values move smoothly to the target.
- Transition duration approximately matches the requested time.
- ECG and respiratory frequencies change continuously rather than jumping.

## Pause

- Pause stops animation.
- Resume continues cleanly.
- No major jump or glitch occurs.

## Mute

- Mute stops audio.
- Unmute restores audio.

## Resize

Test:

- window resize
- maximize
- full screen if used

Verify:

- traces remain visible
- numeric panels remain aligned
- canvas resolution stays sharp
- no stretched waveform artifacts

---

# Performance Diagnostics

During development, watch the browser console and performance tools.

Look for:

- repeated layout/reflow
- excessive DOM updates
- memory allocation every frame
- unnecessary canvas resizing
- multiple animation loops accidentally running
- repeated event listener registration

There should be only one primary animation loop.

Useful temporary diagnostic:

```js
let frames = 0;
let lastFpsTime = performance.now();

function animate(now) {
  frames++;

  if (now - lastFpsTime >= 1000) {
    console.log("FPS:", frames);
    frames = 0;
    lastFpsTime = now;
  }

  requestAnimationFrame(animate);
}
```

Remove or disable noisy logging once stable.

---

# Current Priority Order

Please work in this order.

## Priority 1 – Rendering correctness

Make sure:

- every numeric vital displays
- every waveform displays
- canvases size correctly

## Priority 2 – Smooth animation

Refactor animation around:

- one `requestAnimationFrame` loop
- `performance.now()`
- elapsed-time-based movement

## Priority 3 – Rhythm correctness

Make sinus recognizable.

Make A-fib visibly irregular.

## Priority 4 – Preset transitions

Immediate and timed transitions should work reliably.

## Priority 5 – Visual polish

Only after the above is stable:

- spacing
- typography
- panel sizing
- trace thickness
- minor appearance changes

---

# Do Not Add Yet

Avoid expanding scope until the basic monitor is polished.

Do not add yet:

- alarms
- alarm thresholds
- lead-off states
- PVCs
- ventricular tachycardia
- ventricular fibrillation
- asystole
- artifact simulation
- separate operator window
- remote control
- automatic stage scripting
- independent transition timing per vital
- JSON scenario import/export
- stage history logging
- manual overrides
- advanced patient identification
- network synchronization
- backend/database

These are all possible future enhancements, but they are intentionally deferred.

---

# Future Enhancements Already Discussed

Keep the architecture flexible enough to support these later.

## Separate Operator View and Student View

Eventually:

- Operator view could contain notes and controls.
- Student monitor could contain only the monitor.
- Both could share the same simulation state.

This is particularly useful because the monitor may be mirrored into a simulation room.

## Scenario Clock

Potential future feature:

- elapsed scenario timer
- pause/reset
- synchronization with stage changes

## Manual Overrides

Potential future feature:

- temporarily alter HR, SpO2, BP, etc.
- later return to the active preset

## Natural Transitions

Potential future feature:

Instead of perfectly linear interpolation, allow values to drift more naturally.

## Independent Vital Transition Times

Potential future example:

```text
HR      5 sec
BP     10 sec
SpO2   30 sec
RR      5 sec
```

## Signal Loss / Equipment States

Future possibilities:

- ECG lead disconnected
- SpO2 probe disconnected
- NIBP unavailable
- capnography disconnected
- motion artifact

## Alarm System

Future:

- thresholds
- audible alarms
- flashing parameter tiles

## More Rhythms

Future:

- PVCs
- VT
- VF
- asystole
- paced rhythms
- heart blocks

## Keyboard Shortcuts

Future examples:

```text
1-9  = presets
→    = next preset
←    = previous preset
M    = mute
Space = pause
```

## Scenario Import / Export

Future:

```text
Sepsis.json
Anaphylaxis.json
Pulmonary_Embolism.json
Post_Op_Deterioration.json
```

## Stage History

Future operator log:

```text
10:03:14 – Preset 1
10:08:42 – Preset 2
10:11:05 – Manual SpO2 change
10:13:27 – Preset 3
```

---

# Important Design Philosophy

This application is intended for **simulation and education**, not for processing actual patient data.

The waveforms should be believable and recognizable, but the project does not need to reproduce the proprietary signal-processing algorithms of a commercial bedside monitor.

Prioritize:

1. visual credibility
2. smooth animation
3. predictable operation
4. easy scenario setup
5. reliable stage switching

over diagnostic accuracy.

---

# Recommended Codex Task

A good initial Codex instruction would be:

> Review the existing HTML/CSS/JavaScript patient-monitor simulator. Do not add new features yet. Refactor and stabilize the waveform engine so that all four waveforms and all numeric vitals display correctly and animate smoothly. Use a single requestAnimationFrame loop, performance.now(), and elapsed-time-based movement. Ensure sinus rhythm and atrial fibrillation are visually distinct, and synchronize heartbeat audio with ECG QRS events. Verify immediate and timed preset transitions. Add simple local smoke tests or a repeatable browser test checklist. Preserve the existing simple UI and numbered-only preset buttons.

---

# Recommended First Codex Milestone

Do not attempt a major redesign.

First milestone:

**A single stable page where:**

- Setup works.
- Five presets can be configured.
- Monitor mode launches.
- HR, SpO2, BP, MAP, ETCO2, and RR all display.
- ECG, pleth, arterial/pulse, and capnography traces all display.
- Animation is smooth.
- Sinus rhythm looks like sinus rhythm.
- A-fib looks irregular.
- Heartbeat audio tracks QRS timing.
- Numbered preset buttons work.
- Immediate transitions work.
- Timed transitions work.
- Pause and mute work.
- Browser resizing does not break the layout.

Once that milestone is solid, expand the application incrementally.

---

# Existing Prototype Notes

A prototype has already been created as a plain HTML/CSS/JavaScript application.

The current prototype should be treated as a starting point rather than as an architecture that must be preserved.

Known issues from the prototype:

- ECG rendering has not looked correct.
- Some non-ECG measurements / traces have failed to display.
- Animation has appeared jerky rather than smooth.

It is acceptable to refactor the waveform system substantially while retaining the basic UI and feature scope.

The current focus is **polishing the simple version**, not adding functionality.

---

# Success Criteria

Version 1 is ready when an operator can configure a simple scenario, start the monitor, and run through several presets without glitches while a student sees a convincing, smoothly animated patient-monitor display.

The operator should not need to think about the underlying technical implementation during a live simulation.

The monitor should simply behave predictably and look convincing.

An operator should also be able to configure a scenario once, export it, and
import the same scenario on multiple simulation devices without re-entering the
vital signs manually.

---

# Change Log

## 2026-09-14 – Initial Interface and Refinements

The first working Version 1 interface was created in `SimProject` using plain HTML, CSS, and JavaScript:

- Added setup and live-monitor views.
- Added configuration for 1–10 numbered states.
- Added five default example states:
  - Baseline
  - Fast heart rate
  - Low blood pressure
  - Deterioration / A-fib
  - Recovery
- Added operator notes for each state.
- Added automatic MAP calculation from systolic and diastolic blood pressure.
- Added SpO₂ entry as a percentage, such as `97`.
- Added body temperature entry in °C and numerical display on the live monitor.
- Added immediate and timed transitions.
- Added browser `localStorage` persistence.
- Added Clear All behavior that blanks the state forms and removes saved configuration.
- Removed the redundant Update States button; changing the state-count selector updates rows automatically.
- Reworked the setup screen into a compact data-entry table.
- Expanded the setup panel to use approximately 94% of the browser width.
- Added automatic wrapping of setup rows on smaller screens.

## Monitor and Animation Changes

- Added full-window monitor layout with numbered preset buttons along the bottom.
- Kept operator notes and rhythm descriptions off the student-facing monitor.
- Added ECG, pleth, arterial/pulse, and capnography waveforms.
- Reworked waveform rendering around a single `requestAnimationFrame` loop.
- Added elapsed-time movement using `performance.now()`.
- Added a fixed-rate waveform sample buffer to reduce peak flicker and frame-dependent aliasing.
- Synchronized ECG events, heartbeat beeps, pleth, and arterial traces.
- Added a subtle monitor grid and smoother rounded waveform rendering.
- Added viewport sizing and canvas resizing so the live monitor does not require vertical scrolling.

## Rhythm Support Added

The setup rhythm list now includes:

- Normal sinus rhythm
- Sinus tachycardia
- Sinus bradycardia
- Atrial fibrillation
- Atrial flutter
- PVCs
- Monomorphic ventricular tachycardia
- Ventricular fibrillation
- Asystole

Current rhythm behavior includes:

- A-fib with irregular R-R intervals, fibrillatory baseline activity, irregular pulse traces, and irregular beeps.
- Atrial flutter with repeating atrial activity.
- PVCs with occasional wide abnormal complexes and altered beep tone.
- Monomorphic VT with fast wide complexes and faster, lower-pitched beeps.
- VF with chaotic electrical activity, no organized QRS beeps, and no pulse waveforms.
- Asystole with a near-flat trace, low baseline noise, and no beeps.

PEA has not yet been added. It will require a separate pulse-status setting because an organized ECG can be present without a mechanical pulse.

## Operator Controls and Audio

- Heartbeat audio starts muted by default.
- Added Unmute/Mute control with a speaker indicator.
- Added Pause/Resume control.
- Added Reset control that returns to setup.
- Added control dimming after inactivity.
- Added Screen Wake Lock support while the monitor is running, with visibility-based reacquisition and cleanup on Reset.
- Added keyboard shortcuts:
  - `1–9`: select states 1–9
  - `0`: select state 10
  - `M`: mute/unmute
  - `Space`: pause/resume
  - `R`: return to setup
- Added hover tooltips showing the keyboard shortcut for each control.

## Verification Completed

Browser smoke tests have verified:

- Setup and monitor startup.
- 1–10 state configuration.
- Preset editing, persistence, clearing, and reset.
- Immediate and timed transitions.
- Body-temperature entry and live display.
- Desktop and mobile layout behavior.
- Canvas dimensions and visible waveform rendering.
- No horizontal overflow on tested viewports.
- No browser console errors during rhythm rendering.
- Approximately 60 FPS animation during testing.

## 2026-09-15 – Screen Wake Lock

- Added browser Screen Wake Lock support to help keep the student-facing monitor visible during simulations.
- Requests the lock when the monitor starts and reacquires it after the page becomes visible again.
- Releases the lock when Reset returns to the setup screen.
- Gracefully ignores unsupported browsers and rejected wake-lock requests.

## 2026-09-14 – Faculty Feedback Revision

- Removed the blood-pressure/arterial waveform from the monitor.
- Removed the ETCO₂/capnography waveform from the monitor.
- Kept blood pressure as a numerical NIBP/MAP display.
- Made respiratory rate the large value in the respiratory panel.
- Kept ETCO₂ as a smaller numerical supporting value.
- Removed body temperature from both setup and monitor.
- Kept only ECG and SpO₂ waveforms visible.
- Revised the SpO₂ pleth shape to use a more typical rapid upstroke, rounded decay, and subtle dicrotic notch.
- Verified the revised layout at desktop and mobile sizes with no scrolling or console errors.
- Fixed A-fib event scheduling so its irregular heartbeat/beep sequence continually extends during long simulations instead of ending after the initial schedule window.
- Revised the SpO₂ pleth to use a separate peripheral-pulse model with a short delay after ECG events, smoother pulse morphology, and reduced amplitude for PVCs/VT.

## 2026-09-23 – Reference-guided SpO₂ and interface polish

- Added `patient-monitor-screen.webp` as a visual reference for the SpO₂ pleth.
- Reworked the pleth to use a rapid upstroke, rounded peak, visible dicrotic-notch/shoulder detail, and a longer tapered decay.
- Kept the pleth independent from the ECG line while preserving shared cardiac-event timing, pulse delay, and rhythm-dependent pulse behavior.
- Save setup edits immediately as values or controls change.
- Persist the blank state after Clear All so cleared presets remain cleared after reload.
- Added visible keyboard focus styling, subtle control hover feedback, and accessible region labels.

## 2026-10-17 – v1.0.3 Mobile and display refinements

- Added a small `v1.0.3` identifier to the student-facing monitor header.
- Retained Screen Wake Lock support with graceful fallback behavior for unsupported browsers.
- Restricted hover styling to devices with a true hover pointer so iPad taps do not leave preset buttons in a misleading hover state.
- Added touch-friendly button behavior with `touch-action: manipulation` and suppressed the iOS tap-highlight flash.
- Added a portrait-orientation gate for touch devices: the live monitor displays a blocking “Rotate device” prompt until the iPad or phone is placed in landscape.
- Kept the setup screen usable in portrait and kept preset buttons as numbers only so scenario details remain hidden from students.
- Smoke-tested desktop, iPad landscape, and iPad portrait startup, preset selection, orientation behavior, Reset, and page errors.

## 2026-11-24 – Temperature units and state-entry safeguards

- Added patient temperature to each state, defaulting to Celsius.
- Added a scenario-wide Celsius/Fahrenheit selector with internal Celsius storage and automatic conversion.
- Added temperature as a secondary live-monitor value beneath ETCO₂.
- Added validation to prevent starting with blank or out-of-range vital values.
- Preserved edited states when changing the visible state count and later expanding it again.
- Reduced PVC pleth amplitude to model weak peripheral pulses from premature beats.
- Expanded setup-grid wrapping for the added temperature field.

## 2026-11-24 – Version display

- Bumped the application version from v1.0.3 to v1.0.4 for the temperature and state-safeguard revision.
- Added the v1.0.4 identifier to both the setup screen and the student-facing monitor.

## 2026-11-24 – Zero diastolic blood pressure

- Bumped the application version to v1.0.5.
- Changed the Diastolic BP minimum from 15 to 0 so simulation states can represent a zero diastolic value.
- Preserved automatic MAP calculation for the entered systolic/diastolic pair.

## 2026-12-02 – Scenario export and import

- Added `Export scenario` to download the current setup as a portable JSON file.
- Added `Import scenario` to load a previously exported JSON scenario.
- Scenario files include preset values, operator notes, rhythms, transition
  settings, temperature unit, export timestamp, and file-format metadata.
- Added validation for the file format, preset count, supported rhythms, numeric
  fields, and transition types before replacing the current setup.
- Imported scenarios are saved to the receiving browser's `localStorage` so the
  setup remains available after reload.
- Bumped the displayed application version to `v1.0.6`.
