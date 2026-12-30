package com.rjmobilestore.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import com.google.android.gms.ads.AdListener;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;

public class MainActivity extends Activity {
    private static final String HOME_URL = "https://rjmobilestore.pages.dev/";
    private static final String REPAIR_URL = "https://rjmobilestore.pages.dev/repair/";
    private static final String TRACK_URL = "https://rjmobilestore.pages.dev/repair/#track";
    private WebView webView;
    private ProgressBar progressBar;
    private TextView[] navButtons;
    private AdView adView;

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#07182E"));

        FrameLayout content = new FrameLayout(this);
        content.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        webView = new WebView(this);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        FrameLayout.LayoutParams pParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 8, Gravity.TOP);
        progressBar.setLayoutParams(pParams);
        progressBar.setMax(100);

        TextView splash = new TextView(this);
        splash.setText("RJ Mobile Store\nलोड हो रहा है…");
        splash.setTextColor(Color.WHITE);
        splash.setTextSize(22);
        splash.setGravity(Gravity.CENTER);
        FrameLayout.LayoutParams sParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        splash.setLayoutParams(sParams);

        webView.setWebChromeClient(new android.webkit.WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progressBar.setProgress(newProgress);
                progressBar.setVisibility(newProgress >= 100 ? ProgressBar.GONE : ProgressBar.VISIBLE);
                if (newProgress >= 60) splash.setVisibility(View.GONE);
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl().toString());
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(url);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                updateNavForUrl(url);
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                updateNavForUrl(url);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame() && !request.getUrl().toString().startsWith("file:")) {
                    splash.setVisibility(View.GONE);
                    view.loadUrl("file:///android_asset/offline/index.html");
                }
            }
        });

        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            } catch (ActivityNotFoundException e) {
                Toast.makeText(this, "Download खोलने के लिए कोई app नहीं मिला।", Toast.LENGTH_LONG).show();
            }
        });

        content.addView(webView);
        content.addView(splash);
        content.addView(progressBar);
        root.addView(content);
        root.addView(buildAdBanner());
        root.addView(buildBottomNav());
        setContentView(root);
        loadAd();

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
            updateNavForUrl(webView.getUrl());
        } else {
            webView.loadUrl(HOME_URL);
        }
    }

    private FrameLayout buildAdBanner() {
        FrameLayout holder = new FrameLayout(this);
        holder.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        holder.setBackgroundColor(Color.parseColor("#07182E"));
        try {
            adView = new AdView(this);
            adView.setAdUnitId("ca-app-pub-7178860258774221/3784637535");
            adView.setAdSize(AdSize.BANNER);
            adView.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
            adView.setVisibility(View.GONE);
            adView.setAdListener(new AdListener() {
                @Override
                public void onAdLoaded() {
                    adView.setVisibility(View.VISIBLE);
                }

                @Override
                public void onAdFailedToLoad(LoadAdError error) {
                    adView.setVisibility(View.GONE);
                }
            });
            holder.addView(adView);
        } catch (Throwable ignored) {
            adView = null;
        }
        return holder;
    }

    private void loadAd() {
        if (adView == null) return;
        try {
            MobileAds.initialize(this, status -> {
                try {
                    adView.loadAd(new AdRequest.Builder().build());
                } catch (Throwable ignored) {
                }
            });
        } catch (Throwable ignored) {
        }
    }

    private LinearLayout buildBottomNav() {
        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setBackgroundColor(Color.parseColor("#0A2242"));
        bar.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(58)));
        bar.setPadding(0, dp(4), 0, dp(4));

        String[] labels = {"🛍️\nStore", "🔧\nRepair", "📍\nTracking"};
        String[] urls = {HOME_URL, REPAIR_URL, TRACK_URL};
        navButtons = new TextView[labels.length];
        for (int i = 0; i < labels.length; i++) {
            final int index = i;
            TextView btn = new TextView(this);
            btn.setText(labels[i]);
            btn.setTextSize(13);
            btn.setGravity(Gravity.CENTER);
            btn.setLayoutParams(new LinearLayout.LayoutParams(0,
                    ViewGroup.LayoutParams.MATCH_PARENT, 1f));
            btn.setOnClickListener(v -> {
                setActiveNav(index);
                webView.loadUrl(urls[index]);
            });
            navButtons[i] = btn;
            bar.addView(btn);
        }
        setActiveNav(0);
        return bar;
    }

    private void setActiveNav(int index) {
        if (navButtons == null) return;
        for (int i = 0; i < navButtons.length; i++) {
            boolean on = i == index;
            navButtons[i].setTextColor(Color.parseColor(on ? "#F5A623" : "#E8EEF7"));
            navButtons[i].setTypeface(Typeface.DEFAULT, on ? Typeface.BOLD : Typeface.NORMAL);
            navButtons[i].setBackgroundColor(Color.parseColor(on ? "#132C4D" : "#0A2242"));
        }
    }

    private void updateNavForUrl(String url) {
        if (url == null) return;
        Uri uri = Uri.parse(url);
        if (!"rjmobilestore.pages.dev".equalsIgnoreCase(uri.getHost())) return;
        String path = uri.getPath() == null ? "/" : uri.getPath();
        if (path.startsWith("/repair")) {
            setActiveNav("track".equals(uri.getFragment()) ? 2 : 1);
        } else {
            setActiveNav(0);
        }
    }

    private boolean handleUrl(String url) {
        if (url == null) return false;
        Uri uri = Uri.parse(url);
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase();

        if (host.equals("rjmobilestore.pages.dev") || scheme.equals("file")) {
            return false;
        }

        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            if (scheme.equals("upi")) {
                intent.setPackage(null);
            }
            startActivity(intent);
        } catch (ActivityNotFoundException e) {
            String msg;
            if (scheme.equals("upi")) {
                msg = "UPI app नहीं मिला — GPay/PhonePe/Paytm install करो या QR scan करके pay करो।";
            } else if (host.contains("wa.me") || host.contains("whatsapp")) {
                msg = "WhatsApp नहीं मिला — WhatsApp install करो या 9097377388 पर call करो।";
            } else {
                msg = "ये link खोलने के लिए कोई app नहीं मिला।";
            }
            Toast.makeText(this, msg, Toast.LENGTH_LONG).show();
        }
        return true;
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && webView != null && webView.canGoBack()) {
            webView.goBack();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (adView != null) adView.resume();
    }

    @Override
    protected void onPause() {
        if (adView != null) adView.pause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (adView != null) {
            adView.destroy();
            adView = null;
        }
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
