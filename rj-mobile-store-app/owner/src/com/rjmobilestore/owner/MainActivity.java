package com.rjmobilestore.owner;

import android.app.Activity;
import android.app.Dialog;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.os.Message;
import android.print.PrintManager;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

public class MainActivity extends Activity {
    private static final String BASE = "https://rjmobilestore.pages.dev/admin/";
    private static final String JOBS_URL = BASE + "?tab=repairs";
    private static final String PRODUCTS_URL = BASE + "?tab=products";
    private static final String ORDERS_URL = BASE + "?tab=orders";
    private static final int FILE_CHOOSER_REQUEST = 1001;

    private WebView webView;
    private ProgressBar progressBar;
    private TextView[] navButtons;
    private ValueCallback<Uri[]> filePathCallback;
    private Dialog printDialog;
    private WebView printWebView;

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
        configureWebView(webView, true);

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        FrameLayout.LayoutParams pParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 8, Gravity.TOP);
        progressBar.setLayoutParams(pParams);
        progressBar.setMax(100);

        TextView splash = new TextView(this);
        splash.setText("RJ Repair Owner\nलोड हो रहा है…");
        splash.setTextColor(Color.WHITE);
        splash.setTextSize(22);
        splash.setGravity(Gravity.CENTER);
        splash.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progressBar.setProgress(newProgress);
                progressBar.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
                if (newProgress >= 60) splash.setVisibility(View.GONE);
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                String[] accept = params.getAcceptTypes();
                if (accept != null && accept.length == 1 && accept[0] != null
                        && !accept[0].isEmpty()) {
                    intent.setType(accept[0]);
                } else {
                    intent.setType("image/*");
                }
                if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
                try {
                    startActivityForResult(Intent.createChooser(intent, "Photo चुनिए"),
                            FILE_CHOOSER_REQUEST);
                } catch (ActivityNotFoundException e) {
                    filePathCallback = null;
                    Toast.makeText(MainActivity.this, "Photo चुनने के लिए कोई app नहीं मिला।",
                            Toast.LENGTH_LONG).show();
                    return false;
                }
                return true;
            }

            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog,
                                          boolean isUserGesture, Message resultMsg) {
                return openPrintWindow(resultMsg);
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
            public void onReceivedError(WebView view, WebResourceRequest request,
                                        WebResourceError error) {
                if (request.isForMainFrame()) {
                    splash.setVisibility(View.VISIBLE);
                    splash.setText("RJ Repair Owner\n\nInternet नहीं चल रहा है।\nConnection check करके app फिर खोलो।");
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
        root.addView(buildBottomNav());
        setContentView(root);

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
            updateNavForUrl(webView.getUrl());
        } else {
            webView.loadUrl(JOBS_URL);
        }
    }

    private void configureWebView(WebView view, boolean multiWindow) {
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (multiWindow) {
            settings.setSupportMultipleWindows(true);
            settings.setJavaScriptCanOpenWindowsAutomatically(true);
        }
    }

    /** Receipt ka window.open("", "_blank") yahan dialog WebView me khulta hai,
        upar Print/PDF aur Band button ke saath. */
    private boolean openPrintWindow(Message resultMsg) {
        closePrintDialog();
        printWebView = new WebView(this);
        configureWebView(printWebView, false);
        printWebView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onCloseWindow(WebView window) {
                closePrintDialog();
            }
        });
        printWebView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl().toString());
            }
        });

        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setBackgroundColor(Color.WHITE);

        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setBackgroundColor(Color.parseColor("#0A2242"));
        topBar.setPadding(dp(8), dp(8), dp(8), dp(8));

        Button printBtn = new Button(this);
        printBtn.setText("🧾 Print / PDF");
        printBtn.setLayoutParams(new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        printBtn.setOnClickListener(v -> {
            if (printWebView == null) return;
            PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
            if (pm != null) {
                pm.print("RJ Repair Receipt",
                        printWebView.createPrintDocumentAdapter("RJ Repair Receipt"), null);
            }
        });

        Button closeBtn = new Button(this);
        closeBtn.setText("✖ Band कीजिए");
        closeBtn.setLayoutParams(new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        closeBtn.setOnClickListener(v -> closePrintDialog());

        topBar.addView(printBtn);
        topBar.addView(closeBtn);
        layout.addView(topBar);
        printWebView.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        layout.addView(printWebView);

        printDialog = new Dialog(this);
        printDialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        printDialog.setContentView(layout);
        if (printDialog.getWindow() != null) {
            printDialog.getWindow().setLayout(ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT);
        }
        printDialog.setOnDismissListener(d -> {
            if (printWebView != null) {
                printWebView.destroy();
                printWebView = null;
            }
            printDialog = null;
        });
        printDialog.show();

        WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
        transport.setWebView(printWebView);
        resultMsg.sendToTarget();
        return true;
    }

    private void closePrintDialog() {
        if (printDialog != null && printDialog.isShowing()) {
            printDialog.dismiss();
        }
    }

    private LinearLayout buildBottomNav() {
        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setBackgroundColor(Color.parseColor("#0A2242"));
        bar.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(58)));
        bar.setPadding(0, dp(4), 0, dp(4));

        String[] labels = {"🔧\nJob Card", "🛍️\nProducts", "🧾\nOrders"};
        String[] urls = {JOBS_URL, PRODUCTS_URL, ORDERS_URL};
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
        String tab = uri.getQueryParameter("tab");
        if ("products".equals(tab)) {
            setActiveNav(1);
        } else if ("orders".equals(tab)) {
            setActiveNav(2);
        } else if ("repairs".equals(tab)) {
            setActiveNav(0);
        }
    }

    private boolean handleUrl(String url) {
        if (url == null) return false;
        Uri uri = Uri.parse(url);
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase();

        if (host.equals("rjmobilestore.pages.dev")) {
            return false;
        }
        if (scheme.equals("about") || scheme.equals("data") || scheme.equals("blob")) {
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
            if (host.contains("wa.me") || host.contains("whatsapp")) {
                msg = "WhatsApp नहीं मिला — WhatsApp install करो या 9097377388 पर call करो।";
            } else {
                msg = "ये link खोलने के लिए कोई app नहीं मिला।";
            }
            Toast.makeText(this, msg, Toast.LENGTH_LONG).show();
        }
        return true;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != FILE_CHOOSER_REQUEST || filePathCallback == null) return;
        Uri[] results = null;
        if (resultCode == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int count = data.getClipData().getItemCount();
                results = new Uri[count];
                for (int i = 0; i < count; i++) {
                    results[i] = data.getClipData().getItemAt(i).getUri();
                }
            } else if (data.getData() != null) {
                results = new Uri[]{data.getData()};
            }
        }
        filePathCallback.onReceiveValue(results);
        filePathCallback = null;
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            if (printDialog != null && printDialog.isShowing()) {
                closePrintDialog();
                return true;
            }
            if (webView != null && webView.canGoBack()) {
                webView.goBack();
                return true;
            }
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    protected void onDestroy() {
        closePrintDialog();
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
