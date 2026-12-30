package com.rjmobilestore.imeicheck;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.provider.MediaStore;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.util.ArrayList;
import java.util.List;

/**
 * RJ IMEI Check v2.2 (owner-only, public nahi).
 *
 * RJ ki correction ke hisaab se:
 *  - Main website (rjmobilestore) app me kahin nahi khulti.
 *  - Sanchar Saathi official KYM page seedha app ke andar (alag WebView),
 *    OTP/captcha/result sab app me hi.
 *  - Entry + History alag standalone site rj-imei-check.pages.dev par,
 *    ek hi shared WebView me hash navigation (#entry / #history) se —
 *    isse owner login session (cookie + DOM/session storage) dono tab
 *    par ek hi rehta hai, dobara login nahi mangta.
 *  - Sanchar Saathi wala WebView alag hai, isliye tab badalne par
 *    OTP page / aadha bhara form reload nahi hota — state bacha rehta hai.
 *  - SMS (KYM 14422), call, email, WhatsApp external sahi app me khulte hain.
 */
public class MainActivity extends Activity {
    private static final String SANCHAR_URL =
            "https://ceir.sancharsaathi.gov.in/Device/SancharSaathiKym.jsp";
    private static final String SITE_BASE = "https://rj-imei-check.pages.dev/";
    private static final String ENTRY_URL = SITE_BASE + "#entry";
    private static final String HISTORY_URL = SITE_BASE + "#history";
    private static final String SITE_HOST = "rj-imei-check.pages.dev";
    private static final String VERSION_LABEL = "RJ IMEI Check v2.2";
    private static final int FILE_CHOOSER_REQUEST = 1001;
    private static final int CAMERA_PERMISSION_REQUEST = 1002;

    private static final int TAB_SANCHAR = 0;
    private static final int TAB_ENTRY = 1;
    private static final int TAB_HISTORY = 2;

    /** Ek tab ka container: WebView + progress + splash/error overlay. */
    private static class Pane {
        FrameLayout container;
        WebView webView;
        ProgressBar progress;
        LinearLayout overlay;      // splash + error dono ke liye
        TextView overlayText;
        TextView retryButton;
        boolean started;           // pehli baar load shuru hua ya nahi
        boolean errorShown;
    }

    /** Web Check screen se bridge: IMEI lekar app ke andar Sanchar tab. */
    public class SiteBridge {
        @JavascriptInterface
        public void openSanchar(final String imei) {
            runOnUiThread(() -> {
                String clean = imei == null ? "" : imei.replaceAll("[^0-9]", "");
                if (clean.length() == 15) {
                    ClipboardManager cm = (ClipboardManager)
                            getSystemService(Context.CLIPBOARD_SERVICE);
                    if (cm != null) {
                        cm.setPrimaryClip(ClipData.newPlainText("IMEI", clean));
                    }
                    Toast.makeText(MainActivity.this,
                            "IMEI copy ho gaya — Sanchar Saathi page par paste kijiye.",
                            Toast.LENGTH_LONG).show();
                }
                selectTab(TAB_SANCHAR, true);
            });
        }
    }

    private Pane sancharPane;
    private Pane sitePane;         // Entry + History shared
    private TextView[] tabViews = new TextView[3];
    private int currentTab = TAB_ENTRY;

    private ValueCallback<Uri[]> filePathCallback;
    private PermissionRequest pendingWebPermission;
    private Uri cameraPhotoUri;
    private File cameraPhotoFile;

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#07182E"));

        root.addView(buildHeader());

        FrameLayout content = new FrameLayout(this);
        content.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        sancharPane = buildPane(true);
        sitePane = buildPane(false);
        // Bridge sirf apni site wale WebView me; Sanchar (sarkari) page ko nahi.
        sitePane.webView.addJavascriptInterface(new SiteBridge(), "RJApp");
        content.addView(sancharPane.container);
        content.addView(sitePane.container);
        root.addView(content);

        root.addView(buildTabBar());
        setContentView(root);

        // Restore (rotation/process death) — dono WebView ka state wapas.
        boolean restoredSite = false;
        boolean restoredSanchar = false;
        if (savedInstanceState != null) {
            currentTab = savedInstanceState.getInt("tab", TAB_ENTRY);
            Bundle siteState = savedInstanceState.getBundle("siteState");
            if (siteState != null
                    && sitePane.webView.restoreState(siteState) != null
                    && sitePane.webView.getUrl() != null) {
                restoredSite = true;
                sitePane.started = true;
                hideOverlay(sitePane);
            }
            Bundle sancharState = savedInstanceState.getBundle("sancharState");
            if (sancharState != null
                    && sancharPane.webView.restoreState(sancharState) != null
                    && sancharPane.webView.getUrl() != null) {
                restoredSanchar = true;
                sancharPane.started = true;
                hideOverlay(sancharPane);
            }
        }
        if (!restoredSite) {
            sitePane.started = true;
            showSplash(sitePane);
            sitePane.webView.loadUrl(currentTab == TAB_HISTORY ? HISTORY_URL : ENTRY_URL);
        }
        // Sanchar Saathi lazy load: pehli baar tab dabane par khulega,
        // uske baad state (OTP page) tab switch par bacha rahega.
        if (currentTab == TAB_SANCHAR && !restoredSanchar) {
            startSanchar();
        }
        selectTab(currentTab, false);
    }

    // ---------- UI hisse ----------

    private LinearLayout buildHeader() {
        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(Color.parseColor("#0A2242"));
        bar.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(44)));
        bar.setPadding(dp(14), 0, dp(14), 0);

        TextView title = new TextView(this);
        title.setText("🔍  " + VERSION_LABEL);
        title.setTextColor(Color.WHITE);
        title.setTextSize(16);
        title.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        title.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        bar.addView(title);

        TextView sub = new TextView(this);
        sub.setText("RJ Mobile Repairing");
        sub.setTextColor(Color.parseColor("#9FB3CC"));
        sub.setTextSize(11);
        bar.addView(sub);
        return bar;
    }

    private LinearLayout buildTabBar() {
        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setBackgroundColor(Color.parseColor("#0A2242"));
        bar.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(62)));

        String[] labels = {"🔍\nSanchar Saathi", "➕\nEntry", "🕘\nHistory"};
        for (int i = 0; i < 3; i++) {
            final int tab = i;
            TextView t = new TextView(this);
            t.setText(labels[i]);
            t.setTextSize(12);
            t.setGravity(Gravity.CENTER);
            t.setLayoutParams(new LinearLayout.LayoutParams(
                    0, ViewGroup.LayoutParams.MATCH_PARENT, 1f));
            t.setOnClickListener(v -> selectTab(tab, true));
            tabViews[i] = t;
            bar.addView(t);
        }
        return bar;
    }

    private Pane buildPane(final boolean isSanchar) {
        Pane pane = new Pane();
        pane.container = new FrameLayout(this);
        pane.container.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        pane.container.setBackgroundColor(Color.parseColor("#07182E"));

        pane.webView = new WebView(this);
        pane.webView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        configureWebView(pane.webView, isSanchar);

        pane.progress = new ProgressBar(this, null,
                android.R.attr.progressBarStyleHorizontal);
        pane.progress.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(3), Gravity.TOP));
        pane.progress.setMax(100);
        pane.progress.setVisibility(View.GONE);

        // Splash / error overlay (blank safed screen kabhi nahi)
        pane.overlay = new LinearLayout(this);
        pane.overlay.setOrientation(LinearLayout.VERTICAL);
        pane.overlay.setGravity(Gravity.CENTER);
        pane.overlay.setBackgroundColor(Color.parseColor("#07182E"));
        pane.overlay.setPadding(dp(28), dp(28), dp(28), dp(28));
        pane.overlay.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        pane.overlayText = new TextView(this);
        pane.overlayText.setTextColor(Color.WHITE);
        pane.overlayText.setTextSize(17);
        pane.overlayText.setGravity(Gravity.CENTER);
        pane.overlay.addView(pane.overlayText);

        pane.retryButton = new TextView(this);
        pane.retryButton.setText("🔄  Dobara try kijiye");
        pane.retryButton.setTextColor(Color.parseColor("#07182E"));
        pane.retryButton.setTextSize(15);
        pane.retryButton.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        pane.retryButton.setGravity(Gravity.CENTER);
        pane.retryButton.setBackgroundColor(Color.parseColor("#F5A623"));
        pane.retryButton.setPadding(dp(22), dp(12), dp(22), dp(12));
        LinearLayout.LayoutParams retryParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        retryParams.topMargin = dp(22);
        pane.retryButton.setLayoutParams(retryParams);
        pane.retryButton.setVisibility(View.GONE);
        pane.retryButton.setOnClickListener(v -> {
            hideOverlay(pane);
            String url = pane.webView.getUrl();
            if (url != null && !url.isEmpty() && !url.equals("about:blank")) {
                pane.webView.reload();
            } else {
                pane.started = true;
                showSplash(pane);
                pane.webView.loadUrl(isSanchar ? SANCHAR_URL
                        : (currentTab == TAB_HISTORY ? HISTORY_URL : ENTRY_URL));
            }
        });
        pane.overlay.addView(pane.retryButton);
        pane.overlay.setVisibility(View.GONE);

        pane.webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                pane.progress.setProgress(newProgress);
                pane.progress.setVisibility(
                        newProgress >= 100 ? View.GONE : View.VISIBLE);
                if (newProgress >= 60 && !pane.errorShown) hideOverlay(pane);
            }

            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                // IMEI scan: sirf apni site ko camera, aur sirf video.
                // Sanchar Saathi / kisi aur origin ko camera kabhi nahi.
                String origin = request.getOrigin() != null
                        ? request.getOrigin().toString() : "";
                boolean ownSite = origin.startsWith("https://" + SITE_HOST);
                boolean wantsVideo = false;
                for (String r : request.getResources()) {
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) wantsVideo = true;
                }
                if (!ownSite || !wantsVideo) {
                    request.deny();
                    return;
                }
                if (checkSelfPermission(Manifest.permission.CAMERA)
                        == PackageManager.PERMISSION_GRANTED) {
                    request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                } else {
                    pendingWebPermission = request;
                    requestPermissions(new String[]{Manifest.permission.CAMERA},
                            CAMERA_PERMISSION_REQUEST);
                }
            }

            @Override
            public boolean onShowFileChooser(WebView view,
                                             ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                return openFileChooser(callback, params);
            }
        });

        pane.webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view,
                                                    WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                return handleUrl(request.getUrl().toString(), isSanchar);
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(url, isSanchar);
            }

            @Override
            public void onPageStarted(WebView view, String url,
                                      android.graphics.Bitmap favicon) {
                if (!pane.errorShown) {
                    // Naya page shuru — purana error hatao
                    pane.errorShown = false;
                }
                pane.progress.setVisibility(View.VISIBLE);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pane.progress.setVisibility(View.GONE);
                if (!pane.errorShown) hideOverlay(pane);
                syncTabWithHash(url);
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url,
                                               boolean isReload) {
                syncTabWithHash(url);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request,
                                        WebResourceError error) {
                if (!request.isForMainFrame()) return;
                int code = error.getErrorCode();
                // Redirect/abort par error screen mat dikhao
                if (code == ERROR_UNKNOWN || code == -1) return;
                showError(pane,
                        "📡\n" + VERSION_LABEL + "\n\nInternet nahi chal raha hai.\n"
                                + "Connection check karke dobara try kijiye.");
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler,
                                           SslError error) {
                // SSL error chup-chaap ignore nahi — page rok kar batao.
                handler.cancel();
                showError(pane,
                        "🔒\n" + VERSION_LABEL + "\n\nSuraksha (SSL) error aaya hai,\n"
                                + "isliye page nahi khola gaya.\n"
                                + "Thodi der baad dobara try kijiye.");
            }
        });

        pane.webView.setDownloadListener(
                (url, userAgent, contentDisposition, mimeType, contentLength) -> {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                    } catch (ActivityNotFoundException e) {
                        Toast.makeText(this,
                                "Download kholne ke liye koi app nahi mila.",
                                Toast.LENGTH_LONG).show();
                    }
                });

        pane.container.addView(pane.webView);
        pane.container.addView(pane.overlay);
        pane.container.addView(pane.progress);
        return pane;
    }

    private void configureWebView(WebView view, boolean isSanchar) {
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setSupportZoom(true);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setSafeBrowsingEnabled(true);
        if (isSanchar) {
            // Sarkari site par captcha/photo kabhi http se aa sakta hai —
            // browser jaisa compatibility mode, taaki page toote nahi.
            settings.setMixedContentMode(
                    WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
            // Kuch sarkari site WebView pehchan ("; wv") par page rok deti
            // hain — Chrome jaisi pehchan bhejo taaki KYM page khule.
            String ua = settings.getUserAgentString();
            if (ua != null) settings.setUserAgentString(ua.replace("; wv", ""));
        } else {
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        }

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(view, true);
    }

    // ---------- Tab switching ----------

    private void selectTab(int tab, boolean userTap) {
        currentTab = tab;
        sancharPane.container.setVisibility(
                tab == TAB_SANCHAR ? View.VISIBLE : View.GONE);
        sitePane.container.setVisibility(
                tab == TAB_SANCHAR ? View.GONE : View.VISIBLE);

        for (int i = 0; i < 3; i++) {
            boolean selected = (i == tab);
            tabViews[i].setTextColor(selected
                    ? Color.parseColor("#F5A623") : Color.parseColor("#9FB3CC"));
            tabViews[i].setTypeface(Typeface.DEFAULT,
                    selected ? Typeface.BOLD : Typeface.NORMAL);
            tabViews[i].setBackgroundColor(selected
                    ? Color.parseColor("#132C4D") : Color.TRANSPARENT);
        }

        if (!userTap) return;
        if (tab == TAB_SANCHAR) {
            if (!sancharPane.started) startSanchar();
            // Pehle se khula hai to kuch mat karo — OTP page jaisa hai waisa.
        } else {
            goToSiteHash(tab == TAB_HISTORY ? "history" : "entry");
        }
    }

    private void startSanchar() {
        sancharPane.started = true;
        showSplash(sancharPane);
        sancharPane.webView.loadUrl(SANCHAR_URL);
    }

    /** Entry/History: page reload kiye bina sirf hash badlo (login/form bacha rahe). */
    private void goToSiteHash(String hash) {
        String url = sitePane.webView.getUrl();
        if (url != null && url.startsWith(SITE_BASE) && sitePane.started
                && !sitePane.errorShown) {
            sitePane.webView.evaluateJavascript(
                    "location.hash='#" + hash + "';", null);
        } else {
            sitePane.started = true;
            showSplash(sitePane);
            sitePane.webView.loadUrl(SITE_BASE + "#" + hash);
        }
    }

    /** Back/hash navigation par tab highlight URL ke hisaab se sahi rakho. */
    private void syncTabWithHash(String url) {
        if (url == null || currentTab == TAB_SANCHAR) return;
        if (!url.startsWith(SITE_BASE)) return;
        int tab = url.contains("#history") ? TAB_HISTORY : TAB_ENTRY;
        if (tab != currentTab) selectTab(tab, false);
    }

    private void showSplash(Pane pane) {
        pane.errorShown = false;
        pane.overlayText.setText("🔍\n" + VERSION_LABEL + "\n\nLoad ho raha hai…");
        pane.retryButton.setVisibility(View.GONE);
        pane.overlay.setVisibility(View.VISIBLE);
    }

    private void showError(Pane pane, String message) {
        pane.errorShown = true;
        pane.overlayText.setText(message);
        pane.retryButton.setVisibility(View.VISIBLE);
        pane.overlay.setVisibility(View.VISIBLE);
        pane.progress.setVisibility(View.GONE);
    }

    private void hideOverlay(Pane pane) {
        pane.errorShown = false;
        pane.overlay.setVisibility(View.GONE);
    }

    // ---------- URL handling ----------

    /**
     * @return true agar URL WebView ke bahar handle ho gaya.
     * Sanchar Saathi (sancharsaathi.gov.in) aur apni standalone site
     * (rj-imei-check.pages.dev) app ke andar rehte hain; baaki sab
     * (sms:, tel:, mailto:, WhatsApp, doosri https) sahi external app me.
     */
    private boolean handleUrl(String url, boolean fromSanchar) {
        if (url == null || url.isEmpty()) return false;
        Uri uri = Uri.parse(url);
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase();

        boolean isHttp = scheme.equals("https") || scheme.equals("http");
        if (isHttp && (host.equals("sancharsaathi.gov.in")
                || host.endsWith(".sancharsaathi.gov.in"))) {
            if (fromSanchar) return false; // Sanchar tab ke andar hi rahe
            // Entry/History se Sanchar link daba — browser me nahi,
            // seedha app ke Sanchar Saathi tab me kholo.
            selectTab(TAB_SANCHAR, false);
            sancharPane.started = true;
            if (!url.equals(sancharPane.webView.getUrl())) {
                showSplash(sancharPane);
                sancharPane.webView.loadUrl(url);
            }
            return true;
        }
        if (isHttp && host.equals(SITE_HOST)) {
            if (!fromSanchar) return false; // apni site apne tab me
            // Sanchar page se apni site ka link (nahi hona chahiye) — Entry tab.
            selectTab(TAB_ENTRY, false);
            sitePane.started = true;
            sitePane.webView.loadUrl(url);
            return true;
        }
        if (scheme.equals("about") || scheme.equals("data") || scheme.equals("blob")
                || scheme.equals("javascript")) {
            return false;
        }

        try {
            Intent intent;
            switch (scheme) {
                case "sms":
                case "smsto":
                case "mms":
                case "mmsto":
                    // KYM 14422 jaise SMS messaging app me khulein (body prefilled).
                    intent = new Intent(Intent.ACTION_SENDTO, uri);
                    break;
                case "tel":
                    intent = new Intent(Intent.ACTION_DIAL, uri);
                    break;
                case "mailto":
                    intent = new Intent(Intent.ACTION_SENDTO, uri);
                    break;
                case "intent": {
                    intent = Intent.parseUri(url, Intent.URI_INTENT_SCHEME);
                    intent.addCategory(Intent.CATEGORY_BROWSABLE);
                    intent.setComponent(null);
                    try {
                        startActivity(intent);
                        return true;
                    } catch (ActivityNotFoundException notFound) {
                        String fallback = intent.getStringExtra("browser_fallback_url");
                        if (fallback != null && !fallback.isEmpty()) {
                            return handleUrl(fallback, fromSanchar);
                        }
                        throw notFound;
                    }
                }
                default:
                    // WhatsApp (wa.me / whatsapp:), UPI, doosri https sites.
                    intent = new Intent(Intent.ACTION_VIEW, uri);
                    break;
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Exception e) {
            String msg;
            if (scheme.equals("sms") || scheme.equals("smsto")) {
                msg = "SMS app nahi mila — KYM likhkar 14422 par SMS bhejiye.";
            } else if (host.contains("wa.me") || host.contains("whatsapp")
                    || scheme.equals("whatsapp")) {
                msg = "WhatsApp nahi mila — WhatsApp install kijiye.";
            } else {
                msg = "Ye link kholne ke liye koi app nahi mila.";
            }
            Toast.makeText(this, msg, Toast.LENGTH_LONG).show();
        }
        return true;
    }

    // ---------- File chooser (Aadhaar photo: camera + gallery) ----------

    private boolean openFileChooser(ValueCallback<Uri[]> callback,
                                    WebChromeClient.FileChooserParams params) {
        if (filePathCallback != null) {
            filePathCallback.onReceiveValue(null);
        }
        filePathCallback = callback;
        cameraPhotoUri = null;
        cameraPhotoFile = null;

        String[] accept = params.getAcceptTypes();
        String acceptType = null;
        if (accept != null) {
            for (String a : accept) {
                if (a != null && !a.trim().isEmpty()) {
                    acceptType = a.trim();
                    break;
                }
            }
        }
        boolean wantsImage = acceptType == null
                || acceptType.startsWith("image/")
                || acceptType.equals("*/*");

        Intent cameraIntent = null;
        if (wantsImage) {
            try {
                File dir = new File(getCacheDir(), "camera");
                if (!dir.exists()) dir.mkdirs();
                cameraPhotoFile = new File(dir,
                        "imei-photo-" + System.currentTimeMillis() + ".jpg");
                cameraPhotoUri = Uri.parse("content://"
                        + CameraFileProvider.AUTHORITY + "/"
                        + cameraPhotoFile.getName());
                cameraIntent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                cameraIntent.putExtra(MediaStore.EXTRA_OUTPUT, cameraPhotoUri);
                cameraIntent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                        | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                ClipData clip = ClipData.newRawUri("photo", cameraPhotoUri);
                cameraIntent.setClipData(clip);
            } catch (Exception e) {
                cameraIntent = null;
                cameraPhotoUri = null;
                cameraPhotoFile = null;
            }
        }

        if (params.isCaptureEnabled() && cameraIntent != null) {
            try {
                startActivityForResult(cameraIntent, FILE_CHOOSER_REQUEST);
                return true;
            } catch (ActivityNotFoundException e) {
                cameraPhotoUri = null;
                cameraPhotoFile = null;
            }
        }

        Intent galleryIntent = new Intent(Intent.ACTION_GET_CONTENT);
        galleryIntent.addCategory(Intent.CATEGORY_OPENABLE);
        galleryIntent.setType(acceptType != null ? acceptType : "image/*");
        if (params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) {
            galleryIntent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        }

        Intent chooser = Intent.createChooser(galleryIntent, "Photo chuniye");
        if (cameraIntent != null) {
            chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{cameraIntent});
        }
        try {
            startActivityForResult(chooser, FILE_CHOOSER_REQUEST);
        } catch (ActivityNotFoundException e) {
            filePathCallback = null;
            cameraPhotoUri = null;
            cameraPhotoFile = null;
            Toast.makeText(this, "Photo chunne ke liye koi app nahi mila.",
                    Toast.LENGTH_LONG).show();
            return false;
        }
        return true;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != FILE_CHOOSER_REQUEST || filePathCallback == null) return;

        Uri[] results = null;
        if (resultCode == RESULT_OK) {
            List<Uri> picked = new ArrayList<>();
            if (data != null && data.getClipData() != null) {
                ClipData clip = data.getClipData();
                for (int i = 0; i < clip.getItemCount(); i++) {
                    Uri u = clip.getItemAt(i).getUri();
                    if (u != null) picked.add(u);
                }
            } else if (data != null && data.getData() != null) {
                picked.add(data.getData());
            }
            if (picked.isEmpty() && cameraPhotoUri != null
                    && cameraPhotoFile != null && cameraPhotoFile.length() > 0) {
                picked.add(cameraPhotoUri);
            }
            if (!picked.isEmpty()) {
                results = picked.toArray(new Uri[0]);
            }
        }
        filePathCallback.onReceiveValue(results);
        filePathCallback = null;
        cameraPhotoUri = null;
        cameraPhotoFile = null;
    }

    // ---------- Back button ----------

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            WebView active = (currentTab == TAB_SANCHAR)
                    ? sancharPane.webView : sitePane.webView;
            if (active != null && active.canGoBack()) {
                active.goBack();
                return true;
            }
            if (currentTab != TAB_ENTRY) {
                // Root par hain aur Entry par nahi — Entry tab par jao.
                selectTab(TAB_ENTRY, true);
                return true;
            }
            // Entry root — app band (standard).
        }
        return super.onKeyDown(keyCode, event);
    }

    // ---------- Lifecycle ----------

    @Override
    protected void onPause() {
        super.onPause();
        // Login cookies disk par save — app band karke kholne par bhi login rahe.
        CookieManager.getInstance().flush();
        if (sancharPane != null) sancharPane.webView.onPause();
        if (sitePane != null) sitePane.webView.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (sancharPane != null) sancharPane.webView.onResume();
        if (sitePane != null) sitePane.webView.onResume();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        outState.putInt("tab", currentTab);
        if (sitePane != null) {
            Bundle b = new Bundle();
            sitePane.webView.saveState(b);
            outState.putBundle("siteState", b);
        }
        if (sancharPane != null && sancharPane.started) {
            Bundle b = new Bundle();
            sancharPane.webView.saveState(b);
            outState.putBundle("sancharState", b);
        }
    }

    @Override
    protected void onDestroy() {
        if (filePathCallback != null) {
            filePathCallback.onReceiveValue(null);
            filePathCallback = null;
        }
        if (sancharPane != null) sancharPane.webView.destroy();
        if (sitePane != null) sitePane.webView.destroy();
        super.onDestroy();
    }
    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions,
                                           int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != CAMERA_PERMISSION_REQUEST || pendingWebPermission == null) return;
        PermissionRequest request = pendingWebPermission;
        pendingWebPermission = null;
        if (grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        } else {
            request.deny();
            Toast.makeText(this,
                    "Camera permission nahi mili. IMEI haath se daliye ya photo se scan kijiye.",
                    Toast.LENGTH_LONG).show();
        }
    }

}
