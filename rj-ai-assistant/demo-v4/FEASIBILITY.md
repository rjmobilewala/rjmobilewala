# RJ AI v4 — Android system-assistant feasibility (code check, 2026-12-29)

Checked against existing `~/workspace/rj-ai-everywhere/android/` (plain Java, no Gradle/AndroidX;
build.sh = aapt2 + javac + d8, minSdk 24 / targetSdk 34, SDK jar android-34).

## What already exists and is reusable
- `MainActivity.java` (519 lines): WebView core, native `SpeechRecognizer` (hi-IN) with
  auto-restart loop, Hindi TTS, JS bridge. Recognition/TTS logic can move into the session.
- `RjWidgetProvider.java`: home-screen widget (becomes secondary once assistant role works).
- Manifest today: INTERNET, ACCESS_NETWORK_STATE, RECORD_AUDIO only; one launcher activity.

## Verified available in current tooling (no new build system needed)
- `android.service.voice.VoiceInteractionService / VoiceInteractionSession /
  VoiceInteractionSessionService` — present in android-34.jar (checked by listing the jar).
- `android.app.role.RoleManager` — present (ROLE_ASSISTANT request flow, API 29+).
- So plain-javac build.sh can compile all of this; no AndroidX/Gradle blocker.

## What must be added (step 2, after RJ approves demo)
1. `RjVoiceInteractionService extends VoiceInteractionService`
   + `res/xml/voice_interaction_service.xml` (recognitionService, sessionService,
   settingsActivity, supportsAssist=true) + manifest service entry with
   `android.permission.BIND_VOICE_INTERACTION` and meta-data.
   A `RecognitionService` stub (or point recognitionService at a minimal service) is
   required by the xml contract.
2. `RjSessionService extends VoiceInteractionSessionService` +
   `RjSession extends VoiceInteractionSession`: `onShow()` draws the Siri-style overlay
   (orb + live heard text + answer card, native views or WebView reusing web core),
   starts SpeechRecognizer immediately, speaks answer via existing TTS.
   This is what the assist gesture / power-button long-press opens once RJ AI is default.
3. Default-assistant onboarding in MainActivity: RoleManager.createRequestRoleIntent(
   ROLE_ASSISTANT) with fallback to Settings.ACTION_VOICE_INPUT_SETTINGS on older OEMs;
   plus mic permission and battery-optimization exemption intent
   (ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).
4. Wake-word foreground service `RjWakeService`: persistent notification, manifest
   `foregroundServiceType="microphone"` + FOREGROUND_SERVICE /
   FOREGROUND_SERVICE_MICROPHONE permissions (mandatory at targetSdk 34),
   on "Hey RJ" detected → `VoiceInteractionService.showSession()` (or full-screen
   activity fallback). On/off switch in app + notification action to stop.
5. `BootReceiver` (RECEIVE_BOOT_COMPLETED) to restart wake service after reboot —
   with the Android 14 caveat below.

## Blockers / honest risks (decide in step 2, test on RJ's phone)
- **Wake engine choice is the real decision.** Options:
  (a) Loop the existing SpeechRecognizer in the FGS — zero new deps, but beeps/restarts,
      network-dependent, highest battery, recognizer-busy errors. Not Siri-smooth.
  (b) Offline keyword spotting (Vosk small model / openWakeWord-style) — smooth, offline,
      lower battery, but adds native .so + model (tens of MB), custom "Hey RJ" model
      training/tuning, and plain-javac build must package jniLibs manually (doable).
  (c) `AlwaysOnHotwordDetector` via VoiceInteractionService — hardware DSP path, but only
      works where the OEM exposes it to the default assistant and phrase support varies;
      cannot be verified without RJ's exact phone. Worth a runtime probe, not a promise.
- **Android 14 background mic-FGS limits:** a microphone FGS cannot be started from
  BOOT_COMPLETED / background on Android 14+ in the general case; after reboot RJ may need
  to open the app once (or the assistant-role binding may cover session start, not the
  always-listening service). Must test on his phone; do not promise reboot-proof wake.
- **OEM killers** (Xiaomi/Vivo/Oppo battery managers): battery exemption + autostart
  permission screens vary; his screenshot phone brand unknown — setup flow needs
  per-brand guidance fallback.
- **Default assistant replaces Google Assistant** for assist gesture — RJ must accept
  losing "Hey Google" gesture features; wake phrase becomes "Hey RJ" only via our service.
- **Play policy irrelevant** (sideloaded APK), but mic-FGS + assistant role will trigger
  prominent disclosure — fine for personal use.
- iPhone: no third-party wake word (Apple-reserved); closest = Siri Shortcut
  "Hey Siri, RJ" / Action Button opening RJ AI listening. Laptop: autostart tray
  listening feasible while awake.

## Verdict
Feasible with current tooling, no build-system change. Siri-closest Android path =
default-assistant role (overlay) + wake FGS. Quality hinges on wake-engine choice (b
recommended) and on-device test for battery/OEM/Android-14 limits. Nothing rebuilt in
this step, per demo-first instruction.
