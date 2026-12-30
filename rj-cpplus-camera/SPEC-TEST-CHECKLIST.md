# RJ CP Plus Camera v1.0 — Spec / Test Checklist (2026-12-29)

## Built
- Neutralino WebView2 window app (same proven pattern as RJ Microscope Camera),
  title "RJ CP Plus Camera", maximized, RJ icon, Hindi/Hinglish (Roman) UI, navy+gold.
- NSIS MUI2 Setup.exe: Welcome/Directory/Install/Finish wizard, installs to
  %LOCALAPPDATA%\RJ CP Plus Camera, Desktop + Start Menu shortcuts, uninstaller,
  kills running app + rj-ffmpeg.exe before install, launches on finish.
- Bundled Windows ffmpeg renamed `rj-ffmpeg.exe` (gyan.dev ffmpeg 9.1 essentials
  static build, https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.7z).
  Unique name so app/installer can kill only its own stream processes.
- Per camera: ffmpeg RTSP(TCP) -> MJPEG on 127.0.0.1:<unique port> -> <img>.
  Watchdog: spawn-exit event + img error + 12s no-frame check, restart with
  2s->20s backoff, "Dobara connect ho raha hai..." pill. All rj-ffmpeg killed on
  window close and on app start (leftover cleanup).
- Add/Edit/Delete form (Hindi): naam, IP, port 554, username admin, password
  masked (Neutralino storage, only on his laptop; UI says so), channel 1-32,
  Main/Sub quality, brand CP Plus/Dahua + Hikvision + custom RTSP URL.
  Username/password URL-encoded. "Test karke dekho" maps ffmpeg stderr to plain
  Hindi, never shows raw stderr/password.
- Views: 1/4/9 layout (grid forces Sub stream; custom URL unchanged), click
  select, double-click/Bada dekho single, full screen (hover controls, Esc exit),
  camera name + live date/time overlay, RJ watermark, LIVE/connecting pill.
- Photo JPG + Record MP4 (stream-copy, no re-encode, red REC timer, stop via
  ffmpeg 'q' stdin, 1h safety cap) to Pictures\RJ CP Plus Camera,
  "Folder kholo" button, camera-name+date-time filenames.
  UI note: v1 video only, no audio (also in recording).
- "Network me camera dhundho": PowerShell -EncodedCommand scan of local /24
  subnet(s) for open TCP 554 (async TcpClient, ~0.9s wait), tap IP pre-fills form;
  failure shows plain Hindi, manual add still works.
- First-run Hindi guide empty state (same WiFi/LAN, DVR Menu>Network IP,
  password only in app, never in chat). No cloud/account/ads.

## Tested here (Linux box, 2026-12-29) — all passed
- Unit tests `node tests/url-test.js`: CP Plus main/sub, Hikvision main/sub
  (ch1=101/102, ch10=1001), custom URL, password special chars
  (`p@ss:w/rd#& "x` fully %-encoded, no raw quote), channel clamp/port default,
  error classification (401->password, refused->port/RTSP, timeout->IP/network,
  success), password never echoed in message, filename sanitize/stamp,
  scan script contains async 554 probe, PowerShell UTF-16LE base64 roundtrip.
- JS syntax: camlib.js + inline index.html script `node --check` OK.
- Local RTSP test stream: MediaMTX v1.11.3 (linux) + ffmpeg testsrc2
  H.264 1280x720@25 published to rtsp://127.0.0.1:8554/cam (ffprobe confirmed).
  - SAME MJPEG command shape as app (fps=15, scale=min(1280,iw):-2, q:v 6,
    mpjpeg -listen 1): curl pulled 3,379,427 bytes in 4s = 80 JPEG frames,
    multipart boundary correct.
  - Record command shape (-c:v copy, +faststart, stop via stdin 'q' after 5s):
    playable MP4, H.264 1280x720, duration 4.84s, 1.6MB.
  - Snapshot command shape: real JPEG 1280x720, 68KB.
  - Test-button command vs good stream: exit 0 -> "Video aa gaya...".
    Vs dead port (127.0.0.1:59999): "Connection refused" -> Hindi port/RTSP
    message; password present in stderr but NOT in shown message.
- resources.neu packed (tools/pack-neu.py, ASAR like microscope app):
  5 files listed, every SHA256 integrity hash verified on re-read.
- Installer built with makensis v3.09-4 (apt nsis): Setup.exe exists,
  `file` = Nullsoft Installer self-extracting archive; `7z l` lists
  RJ-CP-Plus-Camera.exe, resources.neu, rj-ffmpeg.exe, README-HINDI.txt,
  app.ico, Uninstall.exe.
- Binaries: RJ-CP-Plus-Camera.exe PE32+ GUI x86-64; rj-ffmpeg.exe PE32+
  console x86-64 (110,590,976 bytes). Setup.exe 30,867,456 bytes (~29.4 MiB,
  LZMA-solid; big because of bundled ffmpeg).

## NOT tested — only RJ's real hardware can prove
- Real CP Plus camera/DVR/NVR connection (model/IP/password unknown; app
  collects them locally — never asked in chat).
- Installer run + WebView2 + shortcuts on his Windows laptop; firewall prompt.
- PowerShell network scan on his LAN; Neutralino spawnProcess/stdIn-'q'/
  windowClose behaviour on Windows; MJPEG <img> rendering in WebView2.
- H.265-only camera main stream decode load on his laptop CPU (Sub/grid and
  15fps/1280 cap mitigate; unproven).

## v1.1 fix (2026-12-29, RJ's real DVR test)
- RJ: test button said "Video aa gaya" on his real CP Plus DVR (channel 4,
  Main), camera saved, but tile looped "Dobara connect ho raha hai..." black.
- Root cause: ffmpeg opens RTSP input and probes the DVR stream BEFORE opening
  its MJPEG listen socket; on a real DVR that takes seconds. v1.0 pointed the
  <img> at the socket after 700ms, got connection-refused, and its onerror
  handler killed+restarted ffmpeg - an endless loop before video could start.
  Local MediaMTX test probed fast, so it never showed here.
- Fix: img connection retries every 900ms up to ~45s WITHOUT killing ffmpeg;
  LIVE via naturalWidth poll; ffmpeg restarted only on exit or 45s no-frame.
  Added -fflags nobuffer -flags low_delay -analyzeduration 3s -probesize 2MB.
- Verified: url tests pass, JS syntax OK, slow-listen simulation (socket opens
  4s late): client refused 5x then got 481KB frames on retry 6. Installer
  rebuilt v1.1.0, 30,862,038 bytes. RJ's laptop retest pending.
- v1.1 still looped on RJ's DVR ("Same issu hai abhi bhi", 14:55). v1.2:
  -nostdin on stream/test/photo (record keeps stdin for q-stop), simpler stream
  command (scale only + -r 15, dropped nobuffer/low_delay/fps filter), version
  shown in header, main->sub auto-fallback after 25s no-frame, stream stderr
  captured and shown in a red error box on the tile (password masked) so RJ's
  next screenshot carries the exact ffmpeg error instead of guesswork.
  Verified: url tests, JS syntax, new command shape with stdin closed gave
  1.7MB MJPEG in 3s locally. Installer v1.2.0, 30,865,809 bytes. Retest pending.

## v2.0 gCMOB-style (2026-12-29, RJ: "jaise CP Plus ka Play Store app GCMob, waisa PC ke liye")
Original app in RJ's name, gCMOB-like function/flow only — no CP Plus/gCMOB
branding, logos, screens or code copied. Local WiFi/LAN only; cloud P2P/serial
login, push alarm, two-way talk NOT implemented and UI/README say so plainly.
- Device-wise add: "Device jodo" (naam/IP/port/user/pass/kul channel 1-32)
  creates CH1..CHn cameras at once, grouped in left device/channel list
  (collapsible). Device edit (connection fields, add/remove channels, ids kept
  per channel) + delete (double-tap arm confirm). Single camera add/edit/delete
  retained. v1 saved cameras migrated (deviceId/group added, nothing wiped).
- Live: 1/4/9/16 grid (grid=Sub, slice to layout), list click = single big,
  double-click tile = single, full screen, Main/Sub toggle in single view,
  digital zoom (wheel + drag pan + reset), snapshot, MP4 record, LIVE pill,
  name+date/time, watermark, v1.2 error box + engine behaviour retained
  (live startStream untouched; playback uses a shared-shape startEngine copy).
- Playback tab: camera + date + start/end time, Dahua/CP Plus RTSP playback
  URL verified by web search 2026-12-29 (Dahua HTTP API doc + references):
  /cam/playback?channel=N&subtype=0&starttime=YYYY_MM_DD_HH_mm_ss&endtime=...
  Pause/resume + -10/-1/+1/+10 min jump = restart at new position (position is
  wall-clock approx), snapshot + clip MP4 from playback URL, Hindi note that
  recording must exist on DVR. Hikvision/custom playback not offered (plain toast).
- PTZ panel: pad + ZoomTele/ZoomWide + FocusFar/FocusNear, speed 1-8,
  press-hold=start, release=stop. Verified endpoint 2026-12-29:
  http://IP/cgi-bin/ptz.cgi?action=start|stop&channel=N&code=Up&arg1=0&arg2=speed&arg3=0
  via Windows curl.exe --digest; password only inside the spawned command,
  never in UI/logs (masked variant unit-tested). Hindi note: fixed camera par
  kuch nahi hoga.
- Header v2.0, README-HINDI rewritten, installer v2.0.0 over v1.x.

### v2.0 tested here — all passed
- Unit tests extended: device->4 channels (names/group/ids, clamp 32),
  v1 migration (fields kept, group 'Pehle wale camera'), playback URL exact
  string + subtype + encoded password + hikvision/custom empty, PTZ URL
  start/stop/speed clamp/bad code, PTZ command digest shape + masked has no
  password, maskSecrets raw+encoded+rtsp creds.
- JS syntax (inline + camlib), handler/id consistency (36 handlers defined,
  no dup ids, all $('...') refs exist).
- PTZ mock: local HTTP server with real Digest auth (MD5 verify) + Linux curl
  same flags as app command: start/stop Up and ZoomTele arrived with correct
  query, wrong password rejected, masked strings clean.
- MediaMTX local RTSP: live engine command shape = 56 JPEG frames/2.5MB in 3s;
  playback URL (exact camlib-built, path cam/playback + query) through same
  engine shape = 44 JPEG frames/1.97MB. NOTE: MediaMTX is not a DVR — this
  proves URL/command/engine plumbing only, NOT real DVR recording playback.
- resources.neu packed 166,272 bytes, 5 files, contains v2.0 UI; installer
  Setup.exe 30,876,857 bytes (~29.5 MiB), 7z lists exe/resources.neu/
  rj-ffmpeg/README/icon/Uninstall; app+ffmpeg PE32+ x86-64.

### v2.0 NOT tested — only RJ's DVR/laptop can prove
- Live video on his real DVR (still unconfirmed from v1.2; error box retained
  for his screenshot). Playback of real DVR recording (firmware/timezone/
  subtype acceptance varies). PTZ on a real PTZ camera (channel numbering,
  HTTP port, digest). 16-grid CPU load. curl.exe presence/behaviour on his
  Windows. Digital zoom feel in WebView2.
