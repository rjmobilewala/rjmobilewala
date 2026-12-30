package com.rjdiagnose.app;

import android.Manifest;
import android.app.Activity;
import android.app.ActivityManager;
import android.bluetooth.BluetoothAdapter;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.ImageFormat;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.hardware.biometrics.BiometricManager;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.location.LocationManager;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.ToneGenerator;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.wifi.WifiManager;
import android.nfc.NfcAdapter;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.StatFs;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.MediaStore;
import android.util.DisplayMetrics;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.lang.reflect.Method;
import java.util.List;

public class MainActivity extends Activity {
    private WebView web;
    private SensorManager sensorManager;
    private SensorEventListener sensorListener;
    private long lastSensorPush = 0;
    private volatile boolean micRunning = false;
    private Thread micThread;
    private boolean torchOn = false;
    private ToneGenerator toneGen;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.setWebViewClient(new WebViewClient());
        web.setWebChromeClient(new WebChromeClient());
        web.addJavascriptInterface(new Bridge(), "RJDiag");
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
    }

    private void js(final String code) {
        runOnUiThread(() -> { if (web != null) web.evaluateJavascript(code, null); });
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        String name = null;
        if (keyCode == KeyEvent.KEYCODE_VOLUME_UP) name = "Volume Up";
        else if (keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) name = "Volume Down";
        if (name != null) {
            js("window.onButton && window.onButton('" + name + "')");
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    public void onBackPressed() {
        js("window.onBack && window.onBack()");
    }

    @Override
    protected void onDestroy() {
        stopSensorsInternal();
        micRunning = false;
        if (toneGen != null) toneGen.release();
        super.onDestroy();
    }

    private void stopSensorsInternal() {
        if (sensorManager != null && sensorListener != null) {
            sensorManager.unregisterListener(sensorListener);
        }
        sensorListener = null;
    }

    public class Bridge {

        @JavascriptInterface
        public String deviceInfo() {
            JSONObject o = new JSONObject();
            try {
                o.put("brand", Build.BRAND);
                o.put("manufacturer", Build.MANUFACTURER);
                o.put("model", Build.MODEL);
                o.put("device", Build.DEVICE);
                o.put("product", Build.PRODUCT);
                o.put("board", Build.BOARD);
                o.put("hardware", Build.HARDWARE);
                o.put("android", Build.VERSION.RELEASE);
                o.put("sdk", Build.VERSION.SDK_INT);
                o.put("securityPatch", Build.VERSION.SECURITY_PATCH);
                o.put("buildTime", Build.TIME);
                o.put("buildId", Build.DISPLAY);
                o.put("fingerprint", Build.FINGERPRINT);
                o.put("cpuCores", Runtime.getRuntime().availableProcessors());
                JSONArray abis = new JSONArray();
                for (String a : Build.SUPPORTED_ABIS) abis.put(a);
                o.put("abis", abis);
                o.put("uptimeMs", SystemClock.elapsedRealtime());

                ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
                ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
                am.getMemoryInfo(mi);
                o.put("ramTotal", mi.totalMem);
                o.put("ramAvail", mi.availMem);
                o.put("lowMemory", mi.lowMemory);

                StatFs stat = new StatFs(Environment.getDataDirectory().getPath());
                o.put("storageTotal", stat.getTotalBytes());
                o.put("storageFree", stat.getAvailableBytes());

                DisplayMetrics dm = getResources().getDisplayMetrics();
                o.put("screenW", dm.widthPixels);
                o.put("screenH", dm.heightPixels);
                o.put("densityDpi", dm.densityDpi);
                try {
                    float rr = getWindowManager().getDefaultDisplay().getRefreshRate();
                    o.put("refreshRate", Math.round(rr));
                } catch (Exception e) { o.put("refreshRate", 60); }

                SensorManager sm = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
                JSONArray sensors = new JSONArray();
                List<Sensor> list = sm.getSensorList(Sensor.TYPE_ALL);
                for (Sensor sen : list) {
                    JSONObject so = new JSONObject();
                    so.put("name", sen.getName());
                    so.put("type", sen.getType());
                    sensors.put(so);
                }
                o.put("sensors", sensors);
                o.put("hasAccel", sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) != null);
                o.put("hasGyro", sm.getDefaultSensor(Sensor.TYPE_GYROSCOPE) != null);
                o.put("hasLight", sm.getDefaultSensor(Sensor.TYPE_LIGHT) != null);
                o.put("hasProximity", sm.getDefaultSensor(Sensor.TYPE_PROXIMITY) != null);
                o.put("hasCompass", sm.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD) != null);
                o.put("hasBarometer", sm.getDefaultSensor(Sensor.TYPE_PRESSURE) != null);

                JSONArray cams = new JSONArray();
                try {
                    CameraManager cm = (CameraManager) getSystemService(Context.CAMERA_SERVICE);
                    for (String id : cm.getCameraIdList()) {
                        CameraCharacteristics cc = cm.getCameraCharacteristics(id);
                        Integer facing = cc.get(CameraCharacteristics.LENS_FACING);
                        android.util.Size[] sizes = cc.get(CameraCharacteristics.SENSOR_INFO_PIXEL_ARRAY_SIZE) == null
                                ? null : new android.util.Size[]{cc.get(CameraCharacteristics.SENSOR_INFO_PIXEL_ARRAY_SIZE)};
                        JSONObject co = new JSONObject();
                        co.put("id", id);
                        co.put("facing", facing == null ? "?" :
                                facing == CameraCharacteristics.LENS_FACING_FRONT ? "Front" :
                                facing == CameraCharacteristics.LENS_FACING_BACK ? "Back" : "External");
                        if (sizes != null && sizes[0] != null) {
                            long px = (long) sizes[0].getWidth() * sizes[0].getHeight();
                            co.put("megapixels", Math.round(px / 100000.0) / 10.0);
                            co.put("res", sizes[0].getWidth() + "x" + sizes[0].getHeight());
                        }
                        Boolean flash = cc.get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                        co.put("flash", flash != null && flash);
                        cams.put(co);
                    }
                } catch (Exception e) { /* camera info optional */ }
                o.put("cameras", cams);

                PackageManager pm = getPackageManager();
                o.put("hasFingerprint", pm.hasSystemFeature(PackageManager.FEATURE_FINGERPRINT));
                o.put("hasFace", pm.hasSystemFeature("android.hardware.biometrics.face"));
                o.put("hasNfc", pm.hasSystemFeature(PackageManager.FEATURE_NFC));
                o.put("hasBluetooth", pm.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH));
                o.put("hasGps", pm.hasSystemFeature(PackageManager.FEATURE_LOCATION_GPS));
                o.put("hasFlash", pm.hasSystemFeature(PackageManager.FEATURE_CAMERA_FLASH));
                try {
                    BiometricManager bm = (BiometricManager) getSystemService(Context.BIOMETRIC_SERVICE);
                    if (bm != null && Build.VERSION.SDK_INT >= 30) {
                        o.put("biometric", bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK));
                    }
                } catch (Exception e) { /* optional */ }

                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                o.put("wifiOn", wm != null && wm.isWifiEnabled());
                try {
                    BluetoothAdapter ba = BluetoothAdapter.getDefaultAdapter();
                    o.put("bluetoothOn", ba != null && ba.isEnabled());
                } catch (Exception e) { o.put("bluetoothOn", false); }
                LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
                o.put("gpsOn", lm != null && lm.isProviderEnabled(LocationManager.GPS_PROVIDER));
                NfcAdapter nfc = NfcAdapter.getDefaultAdapter(MainActivity.this);
                o.put("nfcOn", nfc != null && nfc.isEnabled());

                ConnectivityManager cmgr = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
                String net = "No network";
                if (cmgr != null && cmgr.getActiveNetwork() != null) {
                    NetworkCapabilities nc = cmgr.getNetworkCapabilities(cmgr.getActiveNetwork());
                    if (nc != null) {
                        if (nc.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) net = "Wi-Fi";
                        else if (nc.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) net = "Mobile Data";
                        else if (nc.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) net = "Ethernet";
                    }
                }
                o.put("network", net);
            } catch (Exception e) {
                try { o.put("error", String.valueOf(e.getMessage())); } catch (Exception ignored) {}
            }
            return o.toString();
        }

        @JavascriptInterface
        public String batteryInfo() {
            JSONObject o = new JSONObject();
            try {
                Intent i = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
                if (i != null) {
                    int level = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
                    int scale = i.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
                    o.put("level", scale > 0 ? Math.round(level * 100f / scale) : -1);
                    int status = i.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
                    o.put("charging", status == BatteryManager.BATTERY_STATUS_CHARGING
                            || status == BatteryManager.BATTERY_STATUS_FULL);
                    o.put("status", status == BatteryManager.BATTERY_STATUS_CHARGING ? "Charging"
                            : status == BatteryManager.BATTERY_STATUS_FULL ? "Full"
                            : status == BatteryManager.BATTERY_STATUS_DISCHARGING ? "Discharging"
                            : status == BatteryManager.BATTERY_STATUS_NOT_CHARGING ? "Not charging" : "Unknown");
                    int plugged = i.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0);
                    o.put("plugged", plugged == BatteryManager.BATTERY_PLUGGED_AC ? "AC Charger"
                            : plugged == BatteryManager.BATTERY_PLUGGED_USB ? "USB"
                            : plugged == BatteryManager.BATTERY_PLUGGED_WIRELESS ? "Wireless" : "Not plugged");
                    int health = i.getIntExtra(BatteryManager.EXTRA_HEALTH, -1);
                    o.put("health", health == BatteryManager.BATTERY_HEALTH_GOOD ? "Good"
                            : health == BatteryManager.BATTERY_HEALTH_OVERHEAT ? "Overheat"
                            : health == BatteryManager.BATTERY_HEALTH_DEAD ? "Dead"
                            : health == BatteryManager.BATTERY_HEALTH_OVER_VOLTAGE ? "Over voltage"
                            : health == BatteryManager.BATTERY_HEALTH_COLD ? "Cold"
                            : health == BatteryManager.BATTERY_HEALTH_UNSPECIFIED_FAILURE ? "Failure" : "Unknown");
                    o.put("tempC", i.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) / 10.0);
                    o.put("voltageMv", i.getIntExtra(BatteryManager.EXTRA_VOLTAGE, 0));
                    o.put("technology", i.getStringExtra(BatteryManager.EXTRA_TECHNOLOGY));
                    if (Build.VERSION.SDK_INT >= 34) {
                        int cycles = i.getIntExtra(BatteryManager.EXTRA_CYCLE_COUNT, -1);
                        o.put("cycleCount", cycles);
                    } else {
                        o.put("cycleCount", -1);
                    }
                }
                // Designed capacity via PowerProfile reflection (best effort)
                try {
                    Class<?> pp = Class.forName("com.android.internal.os.PowerProfile");
                    Object inst = pp.getConstructor(Context.class).newInstance(MainActivity.this);
                    Method m = pp.getMethod("getBatteryCapacity");
                    double cap = (Double) m.invoke(inst);
                    o.put("capacityMah", Math.round(cap));
                } catch (Exception e) { o.put("capacityMah", 0); }
                BatteryManager bm = (BatteryManager) getSystemService(Context.BATTERY_SERVICE);
                if (bm != null) {
                    o.put("chargeCounterUah", bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CHARGE_COUNTER));
                    o.put("currentNowUa", bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CURRENT_NOW));
                }
            } catch (Exception e) {
                try { o.put("error", String.valueOf(e.getMessage())); } catch (Exception ignored) {}
            }
            return o.toString();
        }

        @JavascriptInterface
        public void vibrate(int ms) {
            try {
                Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                if (v != null) v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public String flashlight(boolean on) {
            try {
                CameraManager cm = (CameraManager) getSystemService(Context.CAMERA_SERVICE);
                for (String id : cm.getCameraIdList()) {
                    CameraCharacteristics cc = cm.getCameraCharacteristics(id);
                    Boolean flash = cc.get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                    Integer facing = cc.get(CameraCharacteristics.LENS_FACING);
                    if (flash != null && flash && facing != null
                            && facing == CameraCharacteristics.LENS_FACING_BACK) {
                        cm.setTorchMode(id, on);
                        torchOn = on;
                        return "ok";
                    }
                }
                return "noflash";
            } catch (Exception e) {
                return "error:" + e.getMessage();
            }
        }

        @JavascriptInterface
        public void playTone(String kind) {
            try {
                AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                int stream = AudioManager.STREAM_MUSIC;
                if ("earpiece".equals(kind)) {
                    am.setMode(AudioManager.MODE_IN_COMMUNICATION);
                    am.setSpeakerphoneOn(false);
                    stream = AudioManager.STREAM_VOICE_CALL;
                } else {
                    am.setMode(AudioManager.MODE_NORMAL);
                    am.setSpeakerphoneOn(true);
                }
                if (toneGen != null) toneGen.release();
                toneGen = new ToneGenerator(stream, 100);
                toneGen.startTone(ToneGenerator.TONE_DTMF_5, 1500);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public String startMic() {
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA}, 101);
                return "noperm";
            }
            if (micRunning) return "ok";
            micRunning = true;
            micThread = new Thread(() -> {
                int rate = 16000;
                int minBuf = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO,
                        AudioFormat.ENCODING_PCM_16BIT);
                AudioRecord rec = null;
                try {
                    rec = new AudioRecord(MediaRecorder.AudioSource.MIC, rate,
                            AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT,
                            Math.max(minBuf, 4096));
                    if (rec.getState() != AudioRecord.STATE_INITIALIZED) {
                        js("window.onMic && window.onMic(-1)");
                        micRunning = false;
                        return;
                    }
                    rec.startRecording();
                    short[] buf = new short[1024];
                    long lastPush = 0;
                    while (micRunning) {
                        int n = rec.read(buf, 0, buf.length);
                        if (n <= 0) continue;
                        double sum = 0; int peak = 0;
                        for (int k = 0; k < n; k++) {
                            sum += (double) buf[k] * buf[k];
                            peak = Math.max(peak, Math.abs(buf[k]));
                        }
                        double rms = Math.sqrt(sum / n);
                        int level = (int) Math.min(100, rms / 90.0);
                        long now = System.currentTimeMillis();
                        if (now - lastPush > 180) {
                            lastPush = now;
                            js("window.onMic && window.onMic(" + level + "," + peak + ")");
                        }
                    }
                } catch (Exception e) {
                    js("window.onMic && window.onMic(-1)");
                } finally {
                    micRunning = false;
                    if (rec != null) {
                        try { rec.stop(); } catch (Exception ignored) {}
                        rec.release();
                    }
                }
            });
            micThread.start();
            return "ok";
        }

        @JavascriptInterface
        public void stopMic() { micRunning = false; }

        @JavascriptInterface
        public void startSensors() {
            stopSensorsInternal();
            sensorManager = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
            sensorListener = new SensorEventListener() {
                @Override
                public void onSensorChanged(SensorEvent e) {
                    long now = System.currentTimeMillis();
                    if (now - lastSensorPush < 200) return;
                    lastSensorPush = now;
                    try {
                        JSONObject o = new JSONObject();
                        o.put("type", e.sensor.getType());
                        JSONArray v = new JSONArray();
                        for (float f : e.values) v.put(Math.round(f * 100.0) / 100.0);
                        o.put("values", v);
                        js("window.onSensor && window.onSensor(" + o.toString() + ")");
                    } catch (Exception ignored) {}
                }
                @Override public void onAccuracyChanged(Sensor s, int a) {}
            };
            int[] types = {Sensor.TYPE_ACCELEROMETER, Sensor.TYPE_GYROSCOPE, Sensor.TYPE_LIGHT,
                    Sensor.TYPE_PROXIMITY, Sensor.TYPE_MAGNETIC_FIELD, Sensor.TYPE_PRESSURE};
            for (int t : types) {
                Sensor sen = sensorManager.getDefaultSensor(t);
                if (sen != null) sensorManager.registerListener(sensorListener, sen, SensorManager.SENSOR_DELAY_UI);
            }
        }

        @JavascriptInterface
        public void stopSensors() { stopSensorsInternal(); }

        @JavascriptInterface
        public void openCamera(String facing) {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                    if ("front".equals(facing)) {
                        intent.putExtra("android.intent.extras.CAMERA_FACING", 1);
                        intent.putExtra("android.intent.extras.LENS_FACING_FRONT", 1);
                        intent.putExtra("android.intent.extra.USE_FRONT_CAMERA", true);
                    }
                    startActivity(intent);
                } catch (Exception e) {
                    js("window.onCameraError && window.onCameraError()");
                }
            });
        }

        @JavascriptInterface
        public void storageSpeedTest() {
            new Thread(() -> {
                try {
                    File f = new File(getCacheDir(), "rj_speed_test.bin");
                    byte[] chunk = new byte[1024 * 1024];
                    for (int i = 0; i < chunk.length; i++) chunk[i] = (byte) (i % 251);
                    long t0 = System.nanoTime();
                    FileOutputStream out = new FileOutputStream(f);
                    for (int i = 0; i < 24; i++) out.write(chunk);
                    out.flush();
                    out.getFD().sync();
                    out.close();
                    double writeSec = (System.nanoTime() - t0) / 1e9;
                    t0 = System.nanoTime();
                    FileInputStream in = new FileInputStream(f);
                    byte[] rb = new byte[1024 * 1024];
                    long total = 0; int n;
                    while ((n = in.read(rb)) > 0) total += n;
                    in.close();
                    double readSec = (System.nanoTime() - t0) / 1e9;
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                    double writeMbps = 24.0 / Math.max(writeSec, 0.001);
                    double readMbps = (total / 1048576.0) / Math.max(readSec, 0.001);
                    js("window.onStorageSpeed && window.onStorageSpeed("
                            + Math.round(writeMbps) + "," + Math.round(readMbps) + ")");
                } catch (Exception e) {
                    js("window.onStorageSpeed && window.onStorageSpeed(-1,-1)");
                }
            }).start();
        }

        @JavascriptInterface
        public void shareText(String text) {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType("text/plain");
                i.putExtra(Intent.EXTRA_TEXT, text);
                startActivity(Intent.createChooser(i, "Report share kijiye"));
            });
        }

        @JavascriptInterface
        public void openWebsite() {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Intent.ACTION_VIEW,
                            android.net.Uri.parse("https://rjmobilestore.pages.dev"));
                    startActivity(i);
                } catch (Exception ignored) {}
            });
        }
    }
}
