package com.rjdisplay.finder;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.view.WindowManager;
import java.util.ArrayList;
import java.util.Locale;

import org.json.JSONObject;
import org.json.JSONArray;
import java.util.regex.*;
import java.util.zip.GZIPInputStream;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {
    private WebView webView;
    private SpeechRecognizer recognizer;
    private TextToSpeech tts;
    private boolean listeningWanted = false;
    private boolean autoListenFlag = false;
    private final Handler handler = new Handler(Looper.getMainLooper());

    public class Bridge {
        @JavascriptInterface
        public void copyText(String text) {
            runOnUiThread(() -> {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("RJ Display Finder", text));
            });
        }

        @JavascriptInterface
        public void openUrl(String url) {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception ignored) {}
            });
        }



        @JavascriptInterface
        public void startListening() { runOnUiThread(() -> startListeningImpl()); }
        @JavascriptInterface
        public void stopListening() { runOnUiThread(() -> { listeningWanted = false;
            if (recognizer != null) { try { recognizer.stopListening(); } catch (Exception ignored) {} } }); }
        @JavascriptInterface
        public void speak(String text) { runOnUiThread(() -> {
            if (tts != null) tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "rj-utt"); }); }
        @JavascriptInterface
        public void stopSpeak() { runOnUiThread(() -> { if (tts != null) tts.stop(); }); }
        @JavascriptInterface
        public boolean autoListen() { return autoListenFlag; }

        // Real free AI (no API key): Pollinations primary, LLM7 fallback.
        // Both have per-network free limits; on RJ's phone network they work.
        @JavascriptInterface
        public void aiChat(String prompt, String callbackId) {
            new Thread(() -> {
                JSONObject out = new JSONObject();
                String text = null, source = "";
                try {
                    String enc = URLEncoder.encode(prompt, "UTF-8");
                    String[] urls = {
                        "https://text.pollinations.ai/" + enc + "?model=openai-fast&referrer=rj-ai-assistant",
                        "https://text.pollinations.ai/" + enc + "?model=openai&referrer=rj-ai-assistant"
                    };
                    for (String u : urls) {
                        String r = fetchText(u);
                        if (r != null && r.trim().length() > 40 && !r.contains("Payment Required")
                                && !r.contains("Free limit reached") && !r.contains("SERVICE_UNAVAILABLE")) {
                            text = r.trim(); source = "Pollinations AI"; break;
                        }
                    }
                    if (text == null) {
                        String[] models = {"gpt-oss:20b", "mistral-Nemo-Instruct-2407", "gemma4:31b"};
                        for (String model : models) {
                            String r = postJson("https://api.llm7.io/v1/chat/completions",
                                new JSONObject().put("model", model)
                                  .put("messages", new JSONArray()
                                    .put(new JSONObject().put("role","system").put("content","Mobile technician assistant. Hindi/Hinglish me jawab do."))
                                    .put(new JSONObject().put("role","user").put("content", prompt)))
                                  .toString());
                            if (r != null) {
                                try {
                                    String c = new JSONObject(r).getJSONArray("choices")
                                        .getJSONObject(0).getJSONObject("message").getString("content");
                                    if (c != null && c.trim().length() > 40) { text = c.trim(); source = "LLM7 AI"; break; }
                                } catch (Exception ignored) {}
                            }
                        }
                    }
                } catch (Exception ignored) {}
                try {
                    out.put("ok", text != null);
                    out.put("text", text == null ? "" : text);
                    out.put("source", source);
                } catch (Exception ignored) {}
                final String result = out.toString();
                runOnUiThread(() -> {
                    if (webView == null) return;
                    String js = "window.__rjAiCallback && window.__rjAiCallback("
                            + JSONObject.quote(callbackId) + "," + JSONObject.quote(result) + ")";
                    webView.evaluateJavascript(js, null);
                });
            }).start();
        }

        private String fetchText(String urlStr) {
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(urlStr).openConnection();
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(45000);
                conn.setInstanceFollowRedirects(true);
                conn.setRequestProperty("User-Agent",
                        "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36");
                conn.setRequestProperty("Accept", "text/plain,*/*");
                conn.setRequestProperty("Accept-Encoding", "gzip");
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) return null;
                InputStream in = conn.getInputStream();
                if ("gzip".equalsIgnoreCase(conn.getContentEncoding())) in = new GZIPInputStream(in);
                StringBuilder sb = new StringBuilder();
                try (BufferedReader br = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
                    char[] buf = new char[8192]; int n;
                    while ((n = br.read(buf)) != -1 && sb.length() < 30000) sb.append(buf, 0, n);
                }
                return sb.toString();
            } catch (Exception e) { return null; }
            finally { if (conn != null) conn.disconnect(); }
        }

        private String postJson(String urlStr, String json) {
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(urlStr).openConnection();
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(45000);
                conn.setRequestMethod("POST");
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) Chrome/124 Mobile");
                conn.setRequestProperty("Accept-Encoding", "gzip");
                try (java.io.OutputStream os = conn.getOutputStream()) {
                    os.write(json.getBytes(StandardCharsets.UTF_8));
                }
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) return null;
                InputStream in = conn.getInputStream();
                if ("gzip".equalsIgnoreCase(conn.getContentEncoding())) in = new GZIPInputStream(in);
                StringBuilder sb = new StringBuilder();
                try (BufferedReader br = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
                    char[] buf = new char[8192]; int n;
                    while ((n = br.read(buf)) != -1 && sb.length() < 60000) sb.append(buf, 0, n);
                }
                return sb.toString();
            } catch (Exception e) { return null; }
            finally { if (conn != null) conn.disconnect(); }
        }

        // Free web search (no API key). Parse in Java, return compact JSON
        // (returning 900KB raw HTML via evaluateJavascript failed silently).
        @JavascriptInterface
        public void webSearch(String query, String callbackId) {
            new Thread(() -> {
                JSONArray out = new JSONArray();
                try {
                    String q = URLEncoder.encode(query, "UTF-8");
                    // Bing + DuckDuckGo + Yahoo TEENO EK SAATH (parallel) — jo pehle mile
                    JSONArray bing = new JSONArray(), ddg = new JSONArray(), yahoo = new JSONArray();
                    Thread t1 = new Thread(() -> parseBing(
                        fetch("https://www.bing.com/search?q=" + q + "&count=10&setlang=en-IN&cc=IN"), bing));
                    Thread t2 = new Thread(() -> parseDdg(
                        fetch("https://lite.duckduckgo.com/lite/?q=" + q), ddg));
                    Thread t3 = new Thread(() -> parseYahoo(
                        fetch("https://search.yahoo.com/search?p=" + q), yahoo));
                    t1.start(); t2.start(); t3.start();
                    long deadline = System.currentTimeMillis() + 12000;
                    for (Thread th : new Thread[]{t1, t2, t3}) {
                        long wait = deadline - System.currentTimeMillis();
                        if (wait > 0) th.join(wait);
                    }
                    java.util.Set<String> seen = new java.util.HashSet<>();
                    for (JSONArray arr : new JSONArray[]{bing, ddg, yahoo}) {
                        for (int i = 0; i < arr.length() && out.length() < 10; i++) {
                            JSONObject o = arr.optJSONObject(i);
                            if (o == null) continue;
                            String key = o.optString("url").replaceFirst("^https?://(www\\.)?", "")
                                    .split("[?#]")[0];
                            if (seen.add(key)) out.put(o);
                        }
                    }
                } catch (Exception ignored) {}
                final String result = out.toString();
                runOnUiThread(() -> {
                    if (webView == null) return;
                    String js = "window.__rjSearchCallback && window.__rjSearchCallback("
                            + JSONObject.quote(callbackId) + "," + JSONObject.quote(result) + ")";
                    webView.evaluateJavascript(js, null);
                });
            }).start();
        }

        // Web image search (Bing Images + Yahoo Images parallel) — thumbnails for answer
        @JavascriptInterface
        public void imageSearch(String query, String callbackId) {
            new Thread(() -> {
                JSONArray out = new JSONArray();
                try {
                    String q = URLEncoder.encode(query, "UTF-8");
                    JSONArray bing = new JSONArray(), yahoo = new JSONArray();
                    Thread t1 = new Thread(() -> parseBingImages(
                        fetch("https://www.bing.com/images/search?q=" + q + "&form=HDRSC2&first=1"), bing));
                    Thread t2 = new Thread(() -> parseYahooImages(
                        fetch("https://images.search.yahoo.com/search/images?p=" + q), yahoo));
                    t1.start(); t2.start();
                    long deadline = System.currentTimeMillis() + 9000;
                    for (Thread th : new Thread[]{t1, t2}) {
                        long wait = deadline - System.currentTimeMillis();
                        if (wait > 0) th.join(wait);
                    }
                    java.util.Set<String> seen = new java.util.HashSet<>();
                    for (JSONArray arr : new JSONArray[]{bing, yahoo}) {
                        for (int i = 0; i < arr.length() && out.length() < 6; i++) {
                            JSONObject o = arr.optJSONObject(i);
                            if (o == null) continue;
                            if (seen.add(o.optString("thumb"))) out.put(o);
                        }
                    }
                } catch (Exception ignored) {}
                final String result = out.toString();
                runOnUiThread(() -> {
                    if (webView == null) return;
                    String js = "window.__rjImageCallback && window.__rjImageCallback("
                            + JSONObject.quote(callbackId) + "," + JSONObject.quote(result) + ")";
                    webView.evaluateJavascript(js, null);
                });
            }).start();
        }
        private void parseBingImages(String html, JSONArray out) {
            if (html == null) return;
            // Bing embeds {"murl":"...","turl":"https://tse...","t":"title"}
            Matcher m = Pattern.compile("\"murl\":\"(https?:[^\"]+)\"[^}]*?\"turl\":\"(https?:[^\"]+)\"(?:[^}]*?\"t\":\"([^\"]*)\")?").matcher(html.replace("\\/", "/"));
            while (m.find() && out.length() < 6) {
                try { JSONObject o = new JSONObject();
                    o.put("full", m.group(1)); o.put("thumb", m.group(2));
                    o.put("title", m.group(3) == null ? "" : clean(m.group(3)));
                    out.put(o); } catch (Exception ignored) {}
            }
            if (out.length() == 0) {
                Matcher t = Pattern.compile("<img[^>]+src=\"(https://tse[^\"]+)\"").matcher(html);
                while (t.find() && out.length() < 6) {
                    try { JSONObject o = new JSONObject();
                        o.put("full", t.group(1)); o.put("thumb", t.group(1)); o.put("title", "");
                        out.put(o); } catch (Exception ignored) {}
                }
            }
        }
        private void parseYahooImages(String html, JSONArray out) {
            if (html == null) return;
            Matcher m = Pattern.compile("<img[^>]+src=" + (char)34 + "(https?://[^" + (char)34 + "]+)" + (char)34).matcher(html);
            while (m.find() && out.length() < 6) {
                try { String u = m.group(1);
                    if (u.contains("yahoo") && u.contains("logo")) continue;
                    JSONObject o = new JSONObject();
                    o.put("full", u); o.put("thumb", u); o.put("title", "");
                    out.put(o); } catch (Exception ignored) {}
            }
        }
        private void parseYahoo(String html, JSONArray out) {
            if (html == null) return;
            Matcher m = Pattern.compile("<h3[^>]*><a[^>]+href=\"(https?://[^\"]+)\"[^>]*>(.*?)</a>", Pattern.DOTALL).matcher(html);
            while (m.find() && out.length() < 8) {
                try {
                    String url = realUrl(m.group(1).replace("&amp;", "&"));
                    // Yahoo redirect ke andar asli URL
                    Matcher ru = Pattern.compile("/RU=([^/]+)/").matcher(url);
                    if (ru.find()) url = java.net.URLDecoder.decode(ru.group(1), "UTF-8");
                    if (url.contains("yahoo.com")) continue;
                    JSONObject o = new JSONObject();
                    o.put("title", clean(m.group(2))); o.put("url", url); o.put("snip", "");
                    out.put(o);
                } catch (Exception ignored) {}
            }
        }

        private String clean(String h) {
            if (h == null) return "";
            return h.replaceAll("<[^>]+>", " ")
                    .replace("&amp;", "&").replace("&quot;", "\"").replace("&#39;", "'")
                    .replace("&nbsp;", " ").replaceAll("\\s+", " ").trim();
        }
        private String realUrl(String url) {
            // Bing redirect link ke andar asli URL base64 me hota hai (u=a1...)
            try {
                Matcher u = Pattern.compile("[?&]u=a1([^&]+)").matcher(url);
                if (u.find()) {
                    String b64 = java.net.URLDecoder.decode(u.group(1), "UTF-8")
                            .replace('-', '+').replace('_', '/');
                    while (b64.length() % 4 != 0) b64 += "=";
                    return new String(android.util.Base64.decode(b64, android.util.Base64.DEFAULT),
                            StandardCharsets.UTF_8);
                }
            } catch (Exception ignored) {}
            return url;
        }
        private void parseBing(String html, JSONArray out) {
            if (html == null) return;
            Matcher m = Pattern.compile("<li class=\"b_algo\".*?<h2[^>]*><a[^>]+href=\"(https?://[^\"]+)\"[^>]*>(.*?)</a>(.*?)</li>", Pattern.DOTALL).matcher(html);
            while (m.find() && out.length() < 8) {
                try { JSONObject o = new JSONObject();
                    String rest = m.group(3);
                    String snip = "";
                    Matcher pm = Pattern.compile("<p[^>]*>(.*?)</p>", Pattern.DOTALL).matcher(rest);
                    if (pm.find()) snip = clean(pm.group(1));
                    o.put("title", clean(m.group(2)));
                    o.put("url", realUrl(m.group(1).replace("&amp;","&")));
                    o.put("snip", snip); out.put(o); } catch (Exception ignored) {}
            }
        }
        private void parseDdg(String html, JSONArray out) {
            if (html == null) return;
            Matcher m = Pattern.compile("<a[^>]+class='result-link'[^>]+href=\"([^\"]+)\"[^>]*>(.*?)</a>(.*?)(?=<a[^>]+class='result-link'|$)", Pattern.DOTALL).matcher(html);
            while (m.find() && out.length() < 8) {
                try { String url = m.group(1);
                    Matcher u = Pattern.compile("[?&]uddg=([^&]+)").matcher(url);
                    if (u.find()) url = java.net.URLDecoder.decode(u.group(1), "UTF-8");
                    String snip = "";
                    Matcher sm = Pattern.compile("class='result-snippet'[^>]*>(.*?)</td>", Pattern.DOTALL).matcher(m.group(3));
                    if (sm.find()) snip = clean(sm.group(1));
                    JSONObject o = new JSONObject(); o.put("title", clean(m.group(2)));
                    o.put("url", url); o.put("snip", snip); out.put(o); } catch (Exception ignored) {}
            }
        }

        private String fetch(String urlStr) {
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(urlStr).openConnection();
                conn.setConnectTimeout(5000);
                conn.setReadTimeout(8000);
                conn.setInstanceFollowRedirects(true);
                conn.setRequestProperty("User-Agent",
                        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36");
                conn.setRequestProperty("Accept", "text/html,application/xhtml+xml");
                conn.setRequestProperty("Accept-Language", "en-IN,en;q=0.9,hi;q=0.8");
                conn.setRequestProperty("Accept-Encoding", "gzip");
                int code = conn.getResponseCode();
                InputStream in = code >= 200 && code < 400 ? conn.getInputStream() : conn.getErrorStream();
                if (in == null) return "";
                if ("gzip".equalsIgnoreCase(conn.getContentEncoding())) in = new GZIPInputStream(in);
                StringBuilder sb = new StringBuilder();
                try (BufferedReader br = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
                    char[] buf = new char[8192];
                    int n;
                    while ((n = br.read(buf)) != -1 && sb.length() < 1200000) sb.append(buf, 0, n);
                }
                return sb.toString();
            } catch (Exception e) {
                return "";
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        webView = new WebView(this);
        setContentView(webView);
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setBuiltInZoomControls(false);
        s.setLoadsImagesAutomatically(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        webView.setWebViewClient(new WebViewClient());
        webView.addJavascriptInterface(new Bridge(), "AndroidBridge");
        autoListenFlag = getIntent() != null && getIntent().getBooleanExtra("listen", false);
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 7);
        }
        tts = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS && tts != null) {
                int r = tts.setLanguage(new Locale("hi", "IN"));
                if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
                    tts.setLanguage(new Locale("en", "IN"));
                }
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(String id) {}
                    @Override public void onDone(String id) { jsCall("window.__rjTtsDone && window.__rjTtsDone()"); }
                    @Override public void onError(String id) { jsCall("window.__rjTtsDone && window.__rjTtsDone()"); }
                });
            }
        });
        webView.loadUrl("file:///android_asset/index.html");
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null && intent.getBooleanExtra("listen", false)) {
            autoListenFlag = true;
            jsCall("window.__rjVoice && document.getElementById('wakeBtn') && document.getElementById('wakeBtn').click()");
        }
    }

    private void jsCall(String js) {
        runOnUiThread(() -> { if (webView != null) webView.evaluateJavascript(js, null); });
    }

    private void sendVoice(String text, boolean isFinal) {
        jsCall("window.__rjVoice && window.__rjVoice(" + JSONObject.quote(text) + "," + isFinal + ")");
    }

    // "Hey RJ" continuous listening: app khula ho tabhi. Har result/error ke baad
    // recognizer khud restart hota hai, isliye haath-free bol sakte hain.
    // Phone lock / app band par Android background me sunne nahi deta (suraksha).
    private void startListeningImpl() {
        listeningWanted = true;
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 7);
            jsCall("window.__rjVoiceError && window.__rjVoiceError('Mic permission dijiye, phir dobara chalu kijiye.')");
            return;
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            jsCall("window.__rjVoiceError && window.__rjVoiceError('Is phone me voice recognition nahi hai. Likh kar poochiye.')");
            return;
        }
        if (recognizer == null) {
            recognizer = SpeechRecognizer.createSpeechRecognizer(this);
            recognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle p) {}
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float v) {}
                @Override public void onBufferReceived(byte[] b) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onEvent(int t, Bundle p) {}
                @Override public void onPartialResults(Bundle p) {
                    ArrayList<String> r = p.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (r != null && !r.isEmpty()) sendVoice(r.get(0), false);
                }
                @Override public void onResults(Bundle p) {
                    ArrayList<String> r = p.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (r != null && !r.isEmpty()) sendVoice(r.get(0), true);
                    restartSoon(350);
                }
                @Override public void onError(int error) {
                    if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                        listeningWanted = false;
                        jsCall("window.__rjVoiceError && window.__rjVoiceError('Mic permission band hai. Settings se Allow kijiye.')");
                        return;
                    }
                    restartSoon(error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY ? 900 : 500);
                }
            });
        }
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "hi-IN");
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
        try { recognizer.startListening(intent); }
        catch (Exception e) { restartSoon(800); }
    }

    private void restartSoon(long delayMs) {
        if (!listeningWanted) return;
        handler.postDelayed(() -> { if (listeningWanted) startListeningImpl(); }, delayMs);
    }

    @Override
    protected void onDestroy() {
        listeningWanted = false;
        if (recognizer != null) { try { recognizer.destroy(); } catch (Exception ignored) {} }
        if (tts != null) { try { tts.shutdown(); } catch (Exception ignored) {} }
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }
}
