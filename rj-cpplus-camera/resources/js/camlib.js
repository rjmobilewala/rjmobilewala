// RJ CP Plus Camera - pure helper functions (unit-tested in tests/)
(function (root) {
  'use strict';

  function enc(s) { return encodeURIComponent(String(s == null ? '' : s)); }

  // cam: {brand:'cpplus'|'hikvision'|'custom', ip, port, user, pass, channel, stream:'main'|'sub', customUrl}
  // streamOverride: 'main' | 'sub' | undefined (grid forces 'sub')
  function buildRtspUrl(cam, streamOverride) {
    if (!cam) return '';
    if (cam.brand === 'custom') return String(cam.customUrl || '').trim();
    var stream = streamOverride || cam.stream || 'main';
    var ip = String(cam.ip || '').trim();
    var port = parseInt(cam.port, 10) || 554;
    var channel = Math.min(32, Math.max(1, parseInt(cam.channel, 10) || 1));
    var auth = '';
    if (cam.user) {
      auth = enc(cam.user);
      if (cam.pass) auth += ':' + enc(cam.pass);
      auth += '@';
    }
    var base = 'rtsp://' + auth + ip + ':' + port;
    if (cam.brand === 'hikvision') {
      var code = channel * 100 + (stream === 'sub' ? 2 : 1);
      return base + '/Streaming/Channels/' + code;
    }
    // CP Plus / Dahua (default)
    return base + '/cam/realmonitor?channel=' + channel + '&subtype=' + (stream === 'sub' ? 1 : 0);
  }

  // Map ffmpeg stderr to plain Hindi. Never returns raw stderr (may contain password).
  function classifyFfmpegError(stderr, exitCode) {
    var s = String(stderr || '').toLowerCase();
    if (exitCode === 0 || /frame=\s*\d+/.test(s) || s.indexOf('video:') >= 0 && s.indexOf('error') < 0) {
      return { ok: true, msg: 'Video aa gaya! Camera sahi connect ho raha hai. Ab Save dabaiye.' };
    }
    if (s.indexOf('401') >= 0 || s.indexOf('unauthorized') >= 0 || s.indexOf('authentication') >= 0) {
      return { ok: false, msg: 'Password ya username galat lag raha hai. DVR wala sahi username/password daliye.' };
    }
    if (s.indexOf('connection refused') >= 0) {
      return { ok: false, msg: 'IP mil gaya lekin camera/DVR ne connection mana kar diya. Port 554 check kijiye, aur DVR me RTSP on hai ya nahi dekho.' };
    }
    if (s.indexOf('timed out') >= 0 || s.indexOf('timeout') >= 0 || s.indexOf('no route') >= 0 ||
        s.indexOf('network is unreachable') >= 0 || s.indexOf('name or service not known') >= 0 ||
        s.indexOf('could not resolve') >= 0 || s.indexOf('connection reset') >= 0) {
      return { ok: false, msg: 'Camera/DVR nahi mila. IP address check kijiye aur dekho laptop aur DVR ek hi WiFi/LAN par hain ya nahi.' };
    }
    if (s.indexOf('404') >= 0 || s.indexOf('not found') >= 0) {
      return { ok: false, msg: 'Camera mila lekin ye channel/stream nahi mila. Channel number check kijiye.' };
    }
    if (s.indexOf('invalid data') >= 0 || s.indexOf('method') >= 0) {
      return { ok: false, msg: 'Camera se video samajh nahi aaya. Brand sahi chuna hai ya nahi check kijiye (CP Plus / Hikvision / apna URL).' };
    }
    return { ok: false, msg: 'Connect nahi ho paya. IP, username, password aur channel dobara check karke phir try kijiye.' };
  }

  function sanitizeName(name) {
    var n = String(name || 'Camera').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
    return n || 'Camera';
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function stamp(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      '_' + pad(d.getHours()) + '-' + pad(d.getMinutes()) + '-' + pad(d.getSeconds());
  }
  function makeFilename(camName, ext, date) {
    return sanitizeName(camName) + '_' + stamp(date || new Date()) + '.' + ext;
  }

  // PowerShell: scan local /24 for open RTSP port 554. Prints one IP per line.
  var SCAN_PS = [
    "$ErrorActionPreference='SilentlyContinue'",
    "$ips = Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | Select-Object -ExpandProperty IPAddress",
    "$found = @()",
    "foreach ($ip in $ips) {",
    "  $base = ($ip -split '\\.')[0..2] -join '.'",
    "  $tasks = @{}",
    "  1..254 | ForEach-Object {",
    "    $target = \"$base.$_\"",
    "    $c = New-Object System.Net.Sockets.TcpClient",
    "    $tasks[$target] = @{ c = $c; t = $c.ConnectAsync($target, 554) }",
    "  }",
    "  Start-Sleep -Milliseconds 900",
    "  foreach ($k in $tasks.Keys) {",
    "    if ($tasks[$k].t.IsCompleted -and -not $tasks[$k].t.IsFaulted -and $tasks[$k].c.Connected) { $found += $k }",
    "    $tasks[$k].c.Close()",
    "  }",
    "}",
    "$found | Sort-Object -Unique | ForEach-Object { Write-Output $_ }"
  ].join('\n');

  function psEncodedCommand(script) {
    // PowerShell -EncodedCommand needs Base64 of UTF-16LE
    var bytes = [];
    for (var i = 0; i < script.length; i++) {
      var code = script.charCodeAt(i);
      bytes.push(code & 0xff, (code >> 8) & 0xff);
    }
    var bin = '';
    for (var j = 0; j < bytes.length; j += 8192) {
      bin += String.fromCharCode.apply(null, bytes.slice(j, j + 8192));
    }
    return btoa(bin);
  }

  /* ---------- v2.0: device, playback, PTZ, migration ---------- */

  function clampChannel(n) { return Math.min(32, Math.max(1, parseInt(n, 10) || 1)); }

  // device: {id,name,brand,ip,port,user,pass,channels,stream}
  // -> one camera object per channel, grouped under the device (gCMOB-style add).
  function deviceToCameras(device, idGen) {
    var total = clampChannel(device.channels || 4);
    var out = [];
    for (var ch = 1; ch <= total; ch++) {
      out.push({
        id: idGen ? idGen(ch) : ('cam' + Date.now() + '_' + ch),
        name: (device.name || 'Device') + ' CH' + ch,
        brand: device.brand || 'cpplus',
        ip: String(device.ip || '').trim(),
        port: parseInt(device.port, 10) || 554,
        user: device.user || '',
        pass: device.pass || '',
        channel: ch,
        stream: device.stream || 'main',
        customUrl: '',
        deviceId: device.id,
        group: device.name || 'Device'
      });
    }
    return out;
  }

  // v1 saved cameras have no deviceId/group. Keep every field, add grouping.
  function migrateCameras(cameras) {
    if (!Array.isArray(cameras)) return [];
    return cameras.map(function (c) {
      var cam = {};
      for (var k in c) cam[k] = c[k];
      if (!('deviceId' in cam)) cam.deviceId = null;
      if (!cam.group) cam.group = cam.deviceId ? (cam.name || 'Device') : 'Pehle wale camera';
      return cam;
    });
  }

  // Dahua/CP Plus playback time: YYYY_MM_DD_HH_mm_ss (DVR local time)
  function fmtPlaybackTime(d) {
    return d.getFullYear() + '_' + pad(d.getMonth() + 1) + '_' + pad(d.getDate()) +
      '_' + pad(d.getHours()) + '_' + pad(d.getMinutes()) + '_' + pad(d.getSeconds());
  }
  function addMinutes(d, mins) { return new Date(d.getTime() + mins * 60000); }

  // Verified format (Dahua HTTP API doc + multiple RTSP references, 2026-12-29):
  // rtsp://user:pass@IP:554/cam/playback?channel=N&subtype=0&starttime=YYYY_MM_DD_HH_mm_ss&endtime=...
  function buildPlaybackUrl(cam, startDate, endDate, subtype) {
    if (!cam || cam.brand === 'custom' || cam.brand === 'hikvision') return '';
    var ip = String(cam.ip || '').trim();
    if (!ip || !startDate || !endDate) return '';
    var port = parseInt(cam.port, 10) || 554;
    var auth = '';
    if (cam.user) {
      auth = enc(cam.user);
      if (cam.pass) auth += ':' + enc(cam.pass);
      auth += '@';
    }
    return 'rtsp://' + auth + ip + ':' + port + '/cam/playback?channel=' + clampChannel(cam.channel) +
      '&subtype=' + (subtype === 1 ? 1 : 0) +
      '&starttime=' + fmtPlaybackTime(startDate) + '&endtime=' + fmtPlaybackTime(endDate);
  }

  // Dahua/CP Plus PTZ CGI (verified 2026-12-29):
  // http://IP/cgi-bin/ptz.cgi?action=start|stop&channel=N&code=Up&arg1=0&arg2=<speed 1-8>&arg3=0
  // codes: Up Down Left Right LeftUp RightUp LeftDown RightDown ZoomTele ZoomWide FocusFar FocusNear
  var PTZ_CODES = ['Up', 'Down', 'Left', 'Right', 'LeftUp', 'RightUp', 'LeftDown', 'RightDown',
    'ZoomTele', 'ZoomWide', 'FocusFar', 'FocusNear'];
  function ptzUrl(cam, action, code, speed, httpPort) {
    if (!cam || PTZ_CODES.indexOf(code) < 0) return '';
    var ip = String(cam.ip || '').trim();
    if (!ip) return '';
    var act = action === 'stop' ? 'stop' : 'start';
    var spd = Math.min(8, Math.max(1, parseInt(speed, 10) || 3));
    var portPart = httpPort && parseInt(httpPort, 10) !== 80 ? ':' + parseInt(httpPort, 10) : '';
    return 'http://' + ip + portPart + '/cgi-bin/ptz.cgi?action=' + act +
      '&channel=' + clampChannel(cam.channel) + '&code=' + code +
      '&arg1=0&arg2=' + spd + '&arg3=0';
  }

  // Windows built-in curl.exe with Digest auth. mask=true -> display-safe string
  // (password replaced) for logs/tests; never show the unmasked command in UI.
  function buildPtzCommand(cam, action, code, speed, mask) {
    var url = ptzUrl(cam, action, code, speed);
    if (!url) return '';
    var user = String((cam && cam.user) || '').replace(/"/g, '');
    var pass = mask ? '***' : String((cam && cam.pass) || '').replace(/"/g, '');
    return 'curl.exe -s --digest -u "' + user + ':' + pass + '" --max-time 5 "' + url + '"';
  }

  // Remove password (raw + URL-encoded) and rtsp credentials from any text
  // before it is shown on screen.
  function maskSecrets(text, cam) {
    var txt = String(text || '').replace(/rtsp:\/\/[^@\s]+@/g, 'rtsp://***@');
    if (cam && cam.pass) {
      txt = txt.split(cam.pass).join('***');
      var encoded = enc(cam.pass);
      if (encoded !== cam.pass) txt = txt.split(encoded).join('***');
    }
    return txt;
  }

  var api = {
    buildRtspUrl: buildRtspUrl,
    classifyFfmpegError: classifyFfmpegError,
    sanitizeName: sanitizeName,
    makeFilename: makeFilename,
    SCAN_PS: SCAN_PS,
    psEncodedCommand: psEncodedCommand,
    clampChannel: clampChannel,
    deviceToCameras: deviceToCameras,
    migrateCameras: migrateCameras,
    fmtPlaybackTime: fmtPlaybackTime,
    addMinutes: addMinutes,
    buildPlaybackUrl: buildPlaybackUrl,
    ptzUrl: ptzUrl,
    buildPtzCommand: buildPtzCommand,
    maskSecrets: maskSecrets,
    PTZ_CODES: PTZ_CODES
  };
  root.CamLib = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
