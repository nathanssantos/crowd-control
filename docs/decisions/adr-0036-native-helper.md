# ADR-0036 — The native helper is its own app, opened by LaunchServices, with a stable signature

- **Status:** accepted. The own certificate and the proof with the real microphone are left for the attended session
- **Date:** 28/11/2026

## Context

The voice assistant needs macOS permissions: microphone, accessibility, automation and, maybe, screen recording
(`docs/assistant-plan.md`, sections 4, 7 and 11). The plan put all of them in a single process, the "Crowd Control"
helper, in `native/helper/`. Two questions were left open:

1. **On whose behalf does macOS ask for and keep the permission?** The helper is started by the service, and the
   service is born from the VS Code extension.
2. **What makes the permission survive a new build?** Without it, each build asks for the microphone again.

### How macOS attributes the request

- TCC, the macOS privacy system, looks for the **responsible code**: "the nearest 'parent' of the process that
  the user knows about". The algorithm "is complex and evolves over time" ([thread 751802](https://developer.apple.com/forums/thread/751802), Apple's answer, DTS).
- A tool run from Terminal has Terminal as responsible. A child process of an app has that app as responsible
  ([thread 756510](https://developer.apple.com/forums/thread/756510), DTS). macOS follows the chain from parent to
  child, with exceptions it does not document ([thread 805245](https://developer.apple.com/forums/thread/805245), DTS).
- **There is no public API to give up responsibility:** "There is no general API for managing this"
  ([thread 731504](https://developer.apple.com/forums/thread/731504), DTS). The function `responsibility_spawnattrs_setdisclaim`,
  which LLDB, Chromium and Qt Creator use, is in no public header. Only outside sources describe it
  ([Qt blog](https://www.qt.io/blog/the-curious-case-of-the-responsible-process)).
- The same blog measured that an app opened by `open` (LaunchServices) has launchd as parent and becomes responsible
  for itself. It also measured an app opened from inside VS Code: the responsible was VS Code's Electron. The
  microphone usage description (`NSMicrophoneUsageDescription`) is also read from the responsible. This is a
  third-party measurement, not Apple text.

**Measured on this machine on 28/11/2026, with no dialog at all** (Apple M3 Pro, macOS 27.2.1):

| How the helper started | Parent | `permissions.status` |
|---|---|---|
| As a child, by the tests, inside a VS Code terminal | the test process | microphone `granted`, accessibility `granted`, screen recording `granted` |
| Through `launch.sh` (`open -n -g -j`) | launchd (pid 1) | microphone `notDetermined`, accessibility `notGranted`, screen recording `notGranted` |

As a child, the helper inherits VS Code's permissions and would speak on its behalf. Opened by LaunchServices, it has
its own permissions, not yet requested. The name in the dialog has not been seen yet: that belongs to the attended
session.

### What makes the permission survive a new build

- macOS stores the **designated requirement** (DR) of the app's signature and, on each access, checks whether the
  current version satisfies it ([TN3127](https://developer.apple.com/documentation/technotes/tn3127-inside-code-signing-requirements)).
- **Ad hoc signature:** "has a DR but it's tied to that specific version of the code". "If you tweak the code and run it
  again, macOS repeats that prompt" (TN3127). "Ad hoc signed code does not include a stable DR"
  ([thread 795739](https://developer.apple.com/forums/thread/795739), DTS). "99 times out of a 100 this is caused by the
  program not having a stable signing identity" ([thread 707177](https://developer.apple.com/forums/thread/707177), DTS).
- **Own certificate (self-signed):** "Stability is determined through the DR, and does not depend on the nature of
  the certificate authority used. … Self-signed identities and homemade certificate authorities (CA) work by default for
  this case" ([Code Signing Guide, About](https://developer.apple.com/library/archive/documentation/Security/Conceptual/CodeSigningGuide/AboutCS/AboutCS.html)).
  The Certificate Assistant's certificate only serves that purpose: validating the DR of the signed code
  ([Code Signing Guide, Procedures](https://developer.apple.com/library/archive/documentation/Security/Conceptual/CodeSigningGuide/Procedures/Procedures.html)).
  That TCC accepts this DR across builds is an inference: it joins the two sentences above. The attended session proves
  it.
- **Developer ID:** the DR carries `anchor apple generic`, the identifier and the Team ID (`certificate leaf[subject.OU]`).
  It is stable, and it is the only one another Mac accepts without a warning (TN3127). It needs the paid Apple
  developer account.
- Switching identity also switches the DR, and macOS asks again (TN3127).

**Measured on this machine on 28/11/2026:**

- The DR of the ad hoc signed helper is `cdhash H"2796251e…"`.
- A build with no change gives the same cdhash.
- Changing only the `CFBundleVersion` in `Info.plist` gives another one: `80a1c0a6…` with version 1, `b7534fa1…` with
  version 2. Any change in the code or the bundle becomes a new app for TCC.

### The rest of what the helper uses

- **Microphone without sandbox and without hardened runtime:** the `com.apple.security.device.audio-input` entitlement
  belongs to the hardened runtime ([documentation](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.security.device.audio-input)).
  Without hardened runtime, it is not needed (inference, backed by [thread 698926](https://developer.apple.com/forums/thread/698926)).
  The usage description is mandatory: without it, requesting the microphone "raises an exception"
  ([requestAccess](https://developer.apple.com/documentation/avfoundation/avcapturedevice/requestaccess(for:completionhandler:))).
- **Check without asking:** `AVCaptureDevice.authorizationStatus`
  ([documentation](https://developer.apple.com/documentation/avfoundation/avcapturedevice/authorizationstatus(for:))),
  `AXIsProcessTrusted` ([documentation](https://developer.apple.com/documentation/applicationservices/1460720-axisprocesstrusted)),
  `CGPreflightScreenCaptureAccess` ("reports the current state without prompting",
  [thread 839069](https://developer.apple.com/forums/thread/839069)) and `AEDeterminePermissionToAutomateTarget` with
  `askUserIfNeeded` false ("do not prompt the user", header `AppleEvents.h`).
- **Window titles:** `CGWindowListCopyWindowInfo` "never triggers an authorization prompt"; without screen recording,
  the window name does not come ([WWDC19, session 701](https://developer.apple.com/videos/play/wwdc2019/701/)). Since
  then, which fields come without permission is not documented (thread 839069). The absence of the title does not work
  as a permission test.
- **Global shortcut:** `NSEvent.addGlobalMonitorForEvents` needs accessibility
  ([documentation](https://developer.apple.com/documentation/appkit/nsevent/addglobalmonitorforevents(matching:handler:))),
  and `CGEventTap` needs Input Monitoring ([thread 724608](https://developer.apple.com/forums/thread/724608)).
  Carbon's `RegisterEventHotKey` is the one Apple "likes the most", although it does not recommend it because it is
  Carbon ([thread 735223](https://developer.apple.com/forums/thread/735223)). No Apple source says it needs no
  permission: that comes from people who use it. In the tests, it registered without asking for anything. Since
  macOS 15, the system has refused, in some versions, a shortcut with only `option` and `shift`
  ([thread 763878](https://developer.apple.com/forums/thread/763878)).
- **Other apps' sound:** voice mode lowers the rest of the audio. Since macOS 14, the property
  `voiceProcessingOtherAudioDuckingConfiguration` chooses how much (`default`, `min`, `mid`, `max`) and turns on
  advanced ducking, which lowers more when someone speaks and less in silence
  ([documentation](https://developer.apple.com/documentation/avfaudio/avaudioinputnode/voiceprocessingotheraudioduckingconfiguration),
  [WWDC23, session 10235](https://developer.apple.com/videos/play/wwdc2023/10235/)). No source shows how to turn it off
  completely ([thread 839831](https://developer.apple.com/forums/thread/839831), unanswered).
- **Who uses the microphone:** Core Audio's process properties (`kAudioHardwarePropertyProcessObjectList`,
  `kAudioProcessPropertyIsRunningInput`, PID and bundle id) do not ask for permission on this machine. The header does
  not say since which version they exist; the audio taps that depend on them are from macOS 14.2. A report with no
  answer from Apple says the `IsRunningInput` change notification did not fire on macOS 15.0.1
  ([thread 770348](https://developer.apple.com/forums/thread/770348)).

All sources were consulted on 28/11/2026.

## Decision

1. **The helper is its own app**, `Crowd Control.app`, with bundle id `local.crowd-control.helper`, `LSUIElement`
   (no Dock icon) and the microphone usage description in Portuguese. The assistant's name never goes into the bundle.
2. **It starts through LaunchServices, never as a child.** The service calls `native/helper/launch.sh <pasta> --owner-pid
   <pid do serviço>`, which uses `open -n -g -j`. The helper exits on its own when the service exits. This replaces the
   "child of the service" in the table in section 4 of the plan: the lifecycle stays tied to the service through
   `--owner-pid`, and the permission stays on behalf of the helper.
3. **No command opens a dialog, except `permissions.request`.** The others check the permission without asking and fail
   with `permission.missing`. Setup is what asks, one permission at a time, with the reason on screen.
4. **For now, ad hoc signature.** It serves the tests and development, which never use the real microphone.
5. **Recommended for daily use: an own certificate, created on the machine.** It is free and gives a stable DR. The
   person creates the certificate once; nobody creates it for them, and nothing here touches the keys:
   1. Open Keychain Access (Acesso às Chaves) and choose **Acesso às Chaves > Assistente de Certificado > Criar um
      Certificado** (Keychain Access > Certificate Assistant > Create a Certificate).
   2. Name: `Crowd Control Local`. Identity type: **Raiz autoassinada** (Self-Signed Root). Certificate type:
      **Assinatura de código** (Code Signing). Click **Criar** (Create).
   3. In the terminal, in the checkout: `CROWD_CONTROL_HELPER_SIGN_IDENTITY="Crowd Control Local" pnpm helper:build`.
   4. On the first signature, macOS asks whether `codesign` can use the key. Click **Sempre Permitir** (Always Allow).
   5. Check the DR: `codesign -d -r - "native/helper/build/Crowd Control.app"` must show `identifier
      "local.crowd-control.helper" and certificate leaf = H"…"`, and not `cdhash`.
   6. Run `native/helper/measure-attended.sh` with the same variable: step 8 proves that the permission survives a new
      build.
6. **To take it to another Mac: Developer ID.** Only it passes Gatekeeper without a warning. It waits until there is
   distribution.

## Consequences

- With ad hoc, each build is a new app for TCC: the microphone permission is lost, and macOS asks again. The Privacy
  list can get repeated "Crowd Control" rows. In the automated tests this does not show up, because they never use the
  real microphone.
- Switching from ad hoc to the own certificate, or from the certificate to Developer ID, asks for the permissions one
  more time.
- The service is not the helper's parent: it does not read the process's output or exit code. The channel is the
  control socket, and the log goes to `<pasta>/helper.log`.
- An app opened by LaunchServices stays registered in the LaunchServices database with the checkout's path. Moving the
  checkout only needs a new `pnpm helper:build`.

## Rejected alternatives

- **Starting the helper as a child of the service.** The responsible would be VS Code: the dialog and the Privacy list
  would show VS Code, the usage description read would be its own, and the helper would inherit everything VS Code
  already has (measured above). Changing window or terminal would change who answers.
- **Giving up responsibility with `responsibility_spawnattrs_setdisclaim`.** It works in LLDB and Chromium, but it is a
  private interface. It can change or disappear in any macOS version.
- **A `LaunchAgent` with `AssociatedBundleIdentifiers`.** It installs a file in `~/Library/LaunchAgents` and makes the
  helper start with the login session, even without VS Code. The assistant should only listen with the extension
  active (section 11 of the plan).
- **Ad hoc signature only.** The permission is lost on every build.
- **Developer ID right away.** It needs the paid account, and today only this machine uses the helper.

## The assistant window (built in round 3)

The VS Code floating window was measured and rejected: 1024 × 768, no size control, and it closes with the window it
came from. The face outside VS Code becomes a helper window (section 8 of the plan). The protocol is in
`native/helper/PROTOCOL.md`, section "The assistant window". Decided as follows:

- **Two modes, two windows, one page.** The widget is an `NSPanel` that does not activate the app: floating level, on
  every space and over full-screen apps, transparent background, 360 × 140 by default. The window is an ordinary
  `NSWindow`: normal level, it can be maximized and enter macOS full screen in a space of its own. The same `WKWebView`
  moves from one to the other. Changing the style of an already created panel (removing `nonactivatingPanel`) does not
  work well in AppKit; two windows avoid that. In window mode the app shows up in the Dock and in Cmd+Tab, like any
  app; in the widget, it does not.
- **The right-click menu is data.** The service sends the list (`window.setMenu`), and the click comes back as an event
  with the id. Five ids the helper also executes by itself: maximize, full screen, compact size, always on top and
  hide. A new entry needs no change in Swift. Until the service sends the menu, a fallback list with Portuguese labels
  applies.
- **The click that passes through and the right button.** macOS lets the window receive all clicks or none
  (`ignoresMouseEvents`). Deciding click by click would need an event tap, and the event tap needs the Input Monitoring
  permission. The helper decides by the pointer position, with a global monitor of mouse movement only, which needs no
  permission:
  - on the edge (12 pt), the widget receives the click: the right button opens the menu, and dragging moves it;
  - with Option held, the whole widget receives it;
  - in the middle, without Option, the click passes to the app below.
  The limit: the right button in the middle of the widget only works with Option, or when the service makes the widget
  interactive (`window.setInteractive`).
- **The token** goes through the control socket and goes into the address fragment. The helper does not keep it on
  disk, does not log it and does not return it in state or in an event.
- **Memory.** Mode, size and position of each mode, and "always on top", are kept in `window.json` in the data folder.
- **In the automated tests the window is invisible:** alpha 0, it never activates the app, never changes the activation
  policy, never enters full screen, and the click always passes through. So the tests do not prove: the window above
  another app, over full screen or on every space; the focus that stays where the person types; the drag; the menu
  really appearing; full screen. Step 6b of `measure-attended.sh` checks all of this with the person, and measures the
  memory of the WebKit processes.

### Before building: what had been noted

The plan puts the face in a VS Code floating window (section 8). The face lane measures that window first. If it does
not stay above the other apps, the fallback is a window of the helper itself, showing the service's `/assistant` page.
This records what it needs, read in the macOS SDK on this machine (`AppKit/NSWindow.h`) on 28/11/2026. Nothing was
built or measured.

- **The window type:** an `NSPanel` with the `nonactivatingPanel` style. The header says this panel "does not
  activate the owning application": clicking it does not take focus from the app the person works in. With
  `hidesOnDeactivate = false`, it does not disappear when another app is in front. The helper is already
  `LSUIElement`, so the window puts no icon in the Dock.
- **The level:** `NSFloatingWindowLevel` stays above the ordinary windows of all apps. `NSStatusWindowLevel` also stays
  above the other floating panels. The second covers other apps' menus, so the first is the starting point.
- **All spaces and full screen:** `collectionBehavior` with `canJoinAllSpaces` (shows up on every Mission Control
  space), `fullScreenAuxiliary` ("can be shown with the fullscreen window", the header says), `stationary` (Mission
  Control does not move it) and `ignoresCycle` (`` Cmd+` `` does not go through it). Whether it really shows up over a
  full-screen app on macOS 27, and with Stage Manager, only the measurement says.
- **Click that goes through:** `ignoresMouseEvents = true` lets every click pass to the app below, and it applies to the
  whole window. The face needs clicks when it waits for an approval (section 9). So the mode changes with the state: it
  lets the click pass while it only listens or speaks, and receives it when there is an item to approve. The service
  sends the switch through a helper command. Following the mouse to switch by itself would need a global event monitor,
  which does not need accessibility for the mouse, but is one more piece.
- **The page:** a `WKWebView` (WebKit, present in the command line tools SDK) opens
  `http://127.0.0.1:<porta>/assistant`. The window is top-level, with no frame from another site: the `frame-ancestors`
  rule does not apply. The page's origin is the service's own, which already passes the `Host` and `Origin` checks. The
  sound level arrives through the event channel, as in the VS Code tab. The page does not use the microphone: the audio
  belongs to the helper.
- **The token:** the same path as the screen embedded in VS Code (`docs/security.md`). The service sends the helper,
  through the control socket (mode 0600 in a 0700 folder), a command with the address and the token. The helper keeps
  the token only in memory and opens the page with the token in the fragment (`#token=…`). The page removes the
  fragment and uses the `Authorization` header. The token never goes on the command line (`ps` shows the arguments), in
  the environment, in a file or in a helper log.
- **Permissions:** none. Showing a window needs neither screen recording nor accessibility.
- **What it costs:** three new commands in the protocol (`panel.show` with address and token, `panel.hide` and
  `panel.setInteractive`), the window, and WebKit linked to the helper. Each `WKWebView` starts a separate content
  process. The memory this adds to the helper (today 9.8 MB) was not measured.
- **What to measure before building:** whether the window stays above a full-screen app and on every space; whether a
  click on a non-activating panel takes keyboard focus to the page; and how much memory WebKit adds.

## Round 5: capture always through the voice unit

The live session with the person showed capture failing (-10875) and the assistant deaf for 3 minutes. The
measurements of the cause are in `docs/assistant/helper-measurements.md`, section "Rodada 5". Decided:

- **Capture always uses the macOS voice unit.** The `voiceProcessing` setting turns processing on or bypasses it
  (`isVoiceProcessingBypassed`), right away, without rebuilding the engine. Rebuilding the engine cost 1.5 s and a pause
  in speech. This changes section 10 of the plan, which left voice mode off while listening for the wake word: the unit
  now always runs while the microphone is open, only bypassed. Whether the bypassed unit still lowers other apps' sound
  is a measurement for the attended session. If it does, the way out is the minimum ducking, already the default, or
  going back to switching engines only outside utterances.
- **Speech switches engines without a gap**, and the microphone only counts as on when it delivers audio. A failure
  comes back as state to the pipeline and aloud in the session, never in silence.

## Round 6: channel 0 and the simple engine back

The bypassed unit from round 5 seemed to work, but the microphone delivered only zeros. The measurements are in
`docs/assistant/helper-measurements.md`, section "Rodada 6". Decided:

- **Capture converts only channel 0** when the engine delivers more than 2 channels. The voice unit delivers 9 identical
  channels, and the converter cannot mix 9 channels without a map.
- **Without voice mode, capture goes back to the simple input engine.** Bypassed, the unit delivers the sound 35 dB
  lower. Switching voice mode switches engines again, with a pause of about 0.6 s in speech. That is why the pipeline
  keeps voice mode always on while the microphone is open.
- **On means sound.** The helper refuses a start whose first chunk is below -90 dBFS, and the pipeline only calls the
  microphone on with levels above that. The device test measures the level, never bytes.

## Round 7: the open conversation and the life of the processes

The measurements are in `docs/assistant/helper-measurements.md`, section "Rodada 7". Decided:

- **The conversation window is a listening tap that opens after the answer**, 400 ms after the end of the sound, and
  restarts with each window. It does not open while the assistant speaks or while the wake word's request has not
  arrived yet.
- **Silence is digital silence.** The helper refuses only a start with no non-zero sample at all, and the pipeline
  counts as sound any level above -110 dBFS. The -90 dBFS limit from round 6 refused a quiet microphone.
- **The missing microphone permission is a state**, with its own reason, checked every 5 s. No attempt repeats without
  waiting.
- **The process tree follows the owner.** The tool owns the service, and the service owns the helper and the voice
  process. Each one stops when its owner goes away, however it goes away.
- **Two new commands:** `play.tone`, a short sound generated on the spot, at the speech volume; and `url.open`, only for
  `http` and `https` addresses. `app.open` also finds an app by the name the person sees. The pipeline exports a
  `desktop` object in the shape the service expects (`AssistantDesktop`), and a refusal from the helper arrives as an
  error with its code.

## Round 8: the compact window is a glass circle that receives the mouse

The measurements are in `docs/assistant/helper-measurements.md`, section "Rodada 8". Decided:

- **The window receives the mouse.** The 12 pt edge and the Option rule are gone. The panel still does not become the
  main window: it receives the click without taking focus from what the person types.
- **The page marks where to drag.** An element inside `[data-window-drag]` moves the window, except the controls and
  whatever is inside `[data-window-no-drag]`. The helper puts the script on the page and moves the window.
- **The hint arrives through the helper's bridge.** With the window out of focus, the helper hands the mouse position to
  the page and fires the enter and leave events. The page uses `data-window-hover`, never `:hover`, for what needs to
  appear in the widget.
- **Compact, it is a circle:** square frame, 168 pt (120 to 360) (since round 12: 240 pt, 160 to 480), with the glass
  (`hudWindow`, a blur of what is behind, following the system appearance), the page and the shadow clipped to the
  circle. A rectangle stored by an old helper comes back square. Maximized and in full screen, it is opaque, with the
  page background: the glass was asked for the widget, and long text reads better on a solid background.

## Round 10: the sound spectrum for the face

The measurements are in `docs/assistant/helper-measurements.md`, section "Rodada 10". Decided:

- **The helper measures the spectrum where the sound is**: what the microphone hears, after the voice unit, and the
  assistant's speech, as it is played. They are 24 mel bands, from 80 Hz to 8 kHz, each from 0 to 1 on a decibel scale
  with a floor, measured with Accelerate at the pace of the levels.
- **In mel, not log.** With the 64 ms window, a tone below about 280 Hz lit the neighboring bands in log. In mel, a tone
  lights only its own band.
- **The spectrum goes along with the levels**, in the same message and on the same channel, and follows the same rule:
  it never goes to the event record or to disk, and only reaches the local face. They are 24 coarse energies, 30 times
  per second, from which speech cannot be reconstructed.
- **Each sound delivery spreads over its own time.** The audio units deliver about 100 ms at once, and the 33 ms clock
  found the spectrum empty two times in three.

## Round 11: the level on every frame and the speech scale

The measurements are in `docs/assistant/helper-measurements.md`, section "Rodada 11". Decided:

- **The level follows the same clock as the spectrum.** `input` and `output` are the RMS of the sound spread since the
  previous frame. Before, two frames in three came as zero while the assistant spoke, and the line flickered.
- **The speech scale goes from -72 to -22 dBFS.** The ceiling is the p99 of the strongest band of the real voice at the
  default volume (0.8). With -80 to -30, the low end stayed almost always near the ceiling.
- **A new capture starts a new speech segment.** The service sends `capture.reset` to the voice process before each
  `capture.start`. Before, an utterance cut by the end of a capture swallowed the start of the next utterance, and the
  person speaking over the assistant was lost.

## Round 12: dragging by the face, a larger circle and a glass to choose

Decided:

- **The drag does not wait for the page.** Before, the page told the helper asynchronously, and the helper called
  `performDrag` with a press the web view had already taken. On the real window the circle did not move. Now the page
  reports the rectangles of its drag areas and of its controls whenever it changes. At the press, the helper decides at
  once and follows the mouse itself. A press on a control, or one that does not move, reaches the page.
- **The position is kept.** The window stores its place after every drag. A place off every screen comes back in the
  default corner. The live tool keeps the window state in `.local/assistant-live/window.json`.
- **The compact circle is 240 pt** (160 to 480). A stored size equal to the old default (168) becomes the new default;
  any other size is kept, within the limits.
- **Larger and Smaller in the menu** (`window.larger` and `window.smaller`, 40 pt at a time). The edge cannot be
  grabbed: the circle touches its square at four points only, and the corners pass the clicks through.
- **The glass is chosen while the window is open** (`window.setGlass`, and `--glass` in the live tool). The list holds
  only the system materials that AppKit does not describe as opaque. The default stays `hudWindow` until the choice is
  made by eye.

## Round 12: the rest of a request while the assistant thinks

Decided:

- **A continuation tap opens at the end of every request's audio**, for 4 s (the service's `CONTINUE_WINDOW_MS`): at a
  tap's `ptt.closed` and at a `wake` that carries the request. Before, the tap opened only after the spoken answer, and
  speech that came back during the thinking was neither announced nor transcribed. The spoken answer closes the tap,
  unless the person is already speaking in it. A request the person ended (releasing the key, or tapping again) opens
  no continuation.
- **A speech that starts before the previous request's text arrives waits for that text.** Its `speech_started`
  reaches the port right after the request, in the order of the audio, so the service can join the two pieces. If the
  text does not come within 15 s, it goes out anyway.
- **Waiting for a yes or a no, the window ends on a short silence**: the service sends `endOfSpeechMs: 400` in
  `follow_up`, and the pipeline passes it to the tap's `ptt.open`.

## Round 13: listening through the whole turn

Decided:

- **In an open conversation the follow-up window stays open for the whole turn**, not only for the 4 s continuation.
  The service sends `follow_up` with the conversation window when a turn starts, again after each request it keeps
  for later, and again every half window while the turn runs. A tap opens whenever the window is set, no speech is
  pending and no other tap is open. Before, speech without the wake phrase after those 4 s was heard by the wake
  detector only, and dropped for lacking the phrase.
- **The spoken answer pauses an open follow-up tap**, as it already closed the continuation, unless the person is
  speaking in it. The window opens the tap again when the speech ends. So the tap never records the answer itself.
- **What is said during the turn does not interrupt it.** In TARS's own conversation the service keeps it for the end
  of the turn. In a project conversation it is typed at once into Claude Code's own queue, like typed text, and only an
  open question or permission holds it (`docs/assistant-plan.md`, section 11, with the known cost).

## Round 14: the face fills the large window

The owner asked on 01/12/2026: maximized, in full screen or dragged to any large size, the window must be filled by
the face, and the face must grow with it. Until then the large window (`widget-full`, from 640 × 480) kept the column of
the side panel: 768 px wide at most, the face 188 px tall at the top, and the rest of the window empty. Decided:

- **The face spans the window and grows in height.** It is as wide as the window, less the 12 px padding on each side.
  Its height is the room the window leaves after the controls, 96 px (128 px with the status row), never below the
  188 px of the other windows (144 px with the status row) and never past a square. The drawing is sized by the smaller
  side of the face, so a face taller than wide would only stretch the waves. The size comes from CSS
  (`fullWindowFace.ts`): it follows a resize, a maximize and full screen on the same frame, with nothing to measure. The
  threshold of the large window does not change: under 640 × 480 the window is still the compact circle.
- **The line grows with the drawing.** The line, its glow and how far the glow reaches are drawn in a line unit: the
  device pixel ratio times the smaller side of the face over 188 px (`lineScaleOf`), never below 1. A face stretched
  in one direction does not get a thicker line than its drawing. The canvas keeps the real device resolution, so a
  large face stays sharp. Every other surface passes no reference and keeps a scale of 1.
- **The controls do not grow.** The toolbar, the status row, the notices, the waiting items and the volume panel keep
  the 744 px column of the other windows, centered.
- **The face makes room for what is shown below the controls.** The status row sits above the face. The notices, the
  waiting items and the panels open below the toolbar. The page measures their height (`useMeasuredHeight`, settled
  for 120 ms) and the face gives up that room, so all of it shows without scrolling. When they go away, the face grows
  back. The change of height takes 200 ms, and none with reduced motion. The face never drops below 188 px (144 px with
  the status row): past that, the window scrolls. The status row, the face, the toolbar and what is shown below it stay
  centered as one group.
- **The open button goes to the top-right corner of the window**, 20 px in, the inset it has in the side panel.
- The side panel, the tab and the compact circle do not change, as decided by the owner.
