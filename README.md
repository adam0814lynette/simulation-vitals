# Simulated Patient Monitor v2

Offline-first browser simulator for healthcare training.

## Version 2 workflow

- Create and store multiple named scenarios on each device.
- Add scenario metadata without exposing it on the student-facing monitor.
- Configure, duplicate, export, import, and lock scenarios.
- Give operators a simple live control surface with numbered stages, Previous/Next, pause, and mute.
- Install as an offline-capable web app where the browser supports service workers.

## Deployment

Use the static files in this folder. On each device, open the app in the target browser, import the scenario JSON, confirm the stages and thresholds, then set a technician PIN and choose **Lock for simulation**. During a mirrored iPad run, operator notes remain hidden because the live monitor contains no scenario notes.

JSON export/import is the supported scenario-transfer path for offline or restricted environments. QR transfer is intentionally deferred because large scenarios produced codes that were too dense for dependable scanning.
