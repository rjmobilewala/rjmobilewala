const assert=require('assert');
const L=require('../resources/js/camlib.js');
const cp={brand:'cpplus',ip:'192.168.1.108',port:554,user:'admin',pass:'secret',channel:3,stream:'main'};
assert.strictEqual(L.buildRtspUrl(cp),'rtsp://admin:secret@192.168.1.108:554/cam/realmonitor?channel=3&subtype=0');
assert.strictEqual(L.buildRtspUrl(cp,'sub'),'rtsp://admin:secret@192.168.1.108:554/cam/realmonitor?channel=3&subtype=1');
assert.strictEqual(L.buildRtspUrl({...cp,stream:'sub'}),'rtsp://admin:secret@192.168.1.108:554/cam/realmonitor?channel=3&subtype=1');
const hik={brand:'hikvision',ip:'192.168.1.64',port:554,user:'admin',pass:'x',channel:1,stream:'main'};
assert.strictEqual(L.buildRtspUrl(hik),'rtsp://admin:x@192.168.1.64:554/Streaming/Channels/101');
assert.strictEqual(L.buildRtspUrl(hik,'sub'),'rtsp://admin:x@192.168.1.64:554/Streaming/Channels/102');
assert.strictEqual(L.buildRtspUrl({...hik,channel:10}),'rtsp://admin:x@192.168.1.64:554/Streaming/Channels/1001');
assert.strictEqual(L.buildRtspUrl({brand:'custom',customUrl:'  rtsp://a/b  '}),'rtsp://a/b');
// special chars in password must be encoded (incl @ : / # & space quote)
const sp=L.buildRtspUrl({...cp,pass:'p@ss:w/rd#& "x'});
assert.strictEqual(sp,'rtsp://admin:p%40ss%3Aw%2Frd%23%26%20%22x@192.168.1.108:554/cam/realmonitor?channel=3&subtype=0');
assert.ok(!sp.includes('"'));
// channel clamp + default port
assert.ok(L.buildRtspUrl({...cp,channel:99,port:0}).includes(':554/cam/realmonitor?channel=32'));
// error classification, password never echoed
assert.strictEqual(L.classifyFfmpegError('401 Unauthorized',1).ok,false);
assert.ok(L.classifyFfmpegError('401 Unauthorized',1).msg.includes('Password'));
assert.ok(L.classifyFfmpegError('Connection refused',1).msg.includes('554'));
assert.ok(L.classifyFfmpegError('Connection timed out',1).msg.includes('nahi mila'));
assert.strictEqual(L.classifyFfmpegError('frame= 1 fps=0',0).ok,true);
assert.ok(!L.classifyFfmpegError('rtsp://admin:secret@x 401',1).msg.includes('secret'));
// filename
assert.strictEqual(L.makeFilename('Dukaan/Counter','jpg',new Date(2026,11,29,14,5,9)),'Dukaan Counter_2026-12-29_14-05-09.jpg');
// scan script + encoding roundtrip
assert.ok(L.SCAN_PS.includes('ConnectAsync')&&L.SCAN_PS.includes('554'));
const dec=Buffer.from(L.psEncodedCommand('abc'),'base64').toString('utf16le');
assert.strictEqual(dec,'abc');
// ---- v2.0: device -> channels ----
const dev={id:'dev1',name:'Dukaan DVR',brand:'cpplus',ip:'192.168.1.34',port:554,user:'admin',pass:'secret',channels:4,stream:'main'};
const dcams=L.deviceToCameras(dev,ch=>'id'+ch);
assert.strictEqual(dcams.length,4);
assert.deepStrictEqual(dcams.map(c=>c.channel),[1,2,3,4]);
assert.deepStrictEqual(dcams.map(c=>c.name),['Dukaan DVR CH1','Dukaan DVR CH2','Dukaan DVR CH3','Dukaan DVR CH4']);
assert.ok(dcams.every(c=>c.deviceId==='dev1'&&c.group==='Dukaan DVR'&&c.ip==='192.168.1.34'&&c.pass==='secret'));
assert.strictEqual(L.buildRtspUrl(dcams[3]),'rtsp://admin:secret@192.168.1.34:554/cam/realmonitor?channel=4&subtype=0');
assert.strictEqual(L.deviceToCameras({...dev,channels:99}).length,32);
assert.strictEqual(L.deviceToCameras({...dev,channels:0}).length,4); // 0 -> default 4 via ||4? clamp(4)
// ---- v2.0: migration keeps v1 camera ----
const v1=[{id:'cam1',name:'Rj Mobile View',brand:'cpplus',ip:'192.168.1.34',port:554,user:'admin',pass:'secret',channel:4,stream:'main',customUrl:''}];
const mig=L.migrateCameras(v1);
assert.strictEqual(mig.length,1);
assert.strictEqual(mig[0].name,'Rj Mobile View');
assert.strictEqual(mig[0].channel,4);
assert.strictEqual(mig[0].pass,'secret');
assert.strictEqual(mig[0].deviceId,null);
assert.strictEqual(mig[0].group,'Pehle wale camera');
assert.strictEqual(L.migrateCameras(null).length,0);
assert.strictEqual(L.migrateCameras(dcams)[0].group,'Dukaan DVR');
// ---- v2.0: playback URL ----
const pbCam=dcams[3];
const start=new Date(2026,11,29,10,5,9), end=new Date(2026,11,29,11,5,9);
assert.strictEqual(L.fmtPlaybackTime(start),'2026_12_29_10_05_09');
assert.strictEqual(L.buildPlaybackUrl(pbCam,start,end),
  'rtsp://admin:secret@192.168.1.34:554/cam/playback?channel=4&subtype=0&starttime=2026_12_29_10_05_09&endtime=2026_12_29_11_05_09');
assert.ok(L.buildPlaybackUrl(pbCam,start,end,1).includes('subtype=1'));
assert.strictEqual(L.buildPlaybackUrl({brand:'custom',customUrl:'rtsp://a/b'},start,end),'');
assert.strictEqual(L.buildPlaybackUrl({...pbCam,brand:'hikvision'},start,end),'');
const pbEnc=L.buildPlaybackUrl({...pbCam,pass:'p@ss w'},start,end);
assert.ok(pbEnc.includes('admin:p%40ss%20w@')&&!pbEnc.includes('p@ss'));
assert.strictEqual(L.fmtPlaybackTime(L.addMinutes(start,10)),'2026_12_29_10_15_09');
assert.strictEqual(L.fmtPlaybackTime(L.addMinutes(start,-70)),'2026_12_29_08_55_09');
// ---- v2.0: PTZ url + command + masking ----
assert.strictEqual(L.ptzUrl(pbCam,'start','Up',3),
  'http://192.168.1.34/cgi-bin/ptz.cgi?action=start&channel=4&code=Up&arg1=0&arg2=3&arg3=0');
assert.strictEqual(L.ptzUrl(pbCam,'stop','ZoomTele',99),
  'http://192.168.1.34/cgi-bin/ptz.cgi?action=stop&channel=4&code=ZoomTele&arg1=0&arg2=8&arg3=0');
assert.strictEqual(L.ptzUrl(pbCam,'start','BadCode',3),'');
assert.strictEqual(L.ptzUrl({...pbCam,ip:''},'start','Up',3),'');
const ptzCmd=L.buildPtzCommand(pbCam,'start','Left',2,false);
assert.ok(ptzCmd.startsWith('curl.exe -s --digest -u "admin:secret"'));
assert.ok(ptzCmd.includes('code=Left'));
const ptzMasked=L.buildPtzCommand(pbCam,'start','Left',2,true);
assert.ok(!ptzMasked.includes('secret')&&ptzMasked.includes('admin:***'));
assert.strictEqual(L.buildPtzCommand({brand:'custom'},'start','Up',3,false),'');
// ---- v2.0: maskSecrets ----
const masked=L.maskSecrets('err rtsp://admin:secret@192.168.1.34/x pass=p@ss enc=p%40ss', {...pbCam,pass:'p@ss'});
assert.ok(!masked.includes('secret')&&!masked.includes('p@ss')&&!masked.includes('p%40ss'));
assert.ok(masked.includes('rtsp://***@'));
console.log('ALL URL/LOGIC TESTS PASSED');
