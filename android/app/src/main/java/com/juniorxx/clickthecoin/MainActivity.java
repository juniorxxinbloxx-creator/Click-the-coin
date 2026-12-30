package com.juniorxx.clickthecoin;

import android.app.Dialog;
import android.content.Context;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Bundle;
import android.os.Message;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

/**
 * Native Android shell for Click the Coin (Samsung Galaxy Store edition).
 *
 * Features:
 * - Fullscreen immersive mode with transient system bars on swipe
 * - Predictive-back compatible Android back-button navigation (WebView history + double-tap exit)
 * - HTTPS-only WebView hardening with DOM storage, Web Audio playback, and OAuth/payment popup support
 * - Initial offline check routing cleanly to bundled offline.html when no network is available
 */
public class MainActivity extends BridgeActivity {
    private static final long EXIT_DOUBLE_BACK_WINDOW_MS = 2000L;
    private static final String FALLBACK_OFFLINE_URL = "file:///android_asset/public/offline.html";
    private long lastBackPressedAtMs = 0L;
    private Dialog activePopupDialog = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        applyImmersiveFullscreen();
        configureWebView();
        registerBackNavigation();

        if (!isNetworkConnected()) {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                webView.loadUrl(FALLBACK_OFFLINE_URL);
            }
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveFullscreen();
        }
    }

    @Override
    public void onDestroy() {
        dismissPopupDialog();
        super.onDestroy();
    }

    private void applyImmersiveFullscreen() {
        Window window = getWindow();
        if (window == null) return;

        window.setStatusBarColor(Color.parseColor("#070B1E"));
        window.setNavigationBarColor(Color.parseColor("#070B1E"));
        WindowCompat.setDecorFitsSystemWindows(window, false);

        View decorView = window.getDecorView();
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(window, decorView);
        if (controller != null) {
            controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
            controller.hide(WindowInsetsCompat.Type.systemBars());
        }
    }

    private void configureWebView() {
        if (getBridge() == null || getBridge().getWebView() == null) return;

        WebView webView = getBridge().getWebView();
        webView.setBackgroundColor(Color.parseColor("#070B1E"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setSupportMultipleWindows(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);

        // Preserve Capacitor bridge chrome features while supporting popup windows
        // required by Firebase signInWithPopup and payment checkout widgets.
        final BridgeWebChromeClient baseClient = new BridgeWebChromeClient(getBridge());
        webView.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            @Override
            public boolean onCreateWindow(
                WebView view,
                boolean isDialog,
                boolean isUserGesture,
                Message resultMsg
            ) {
                if (resultMsg == null || !(resultMsg.obj instanceof WebView.WebViewTransport)) {
                    return baseClient.onCreateWindow(view, isDialog, isUserGesture, resultMsg);
                }

                final WebView popupWebView = new WebView(MainActivity.this);
                WebSettings popupSettings = popupWebView.getSettings();
                popupSettings.setJavaScriptEnabled(true);
                popupSettings.setDomStorageEnabled(true);
                popupSettings.setDatabaseEnabled(true);
                popupSettings.setJavaScriptCanOpenWindowsAutomatically(true);
                popupSettings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

                final Dialog dialog = new Dialog(
                    MainActivity.this,
                    android.R.style.Theme_DeviceDefault_NoActionBar_Fullscreen
                );
                FrameLayout container = new FrameLayout(MainActivity.this);
                container.setBackgroundColor(Color.parseColor("#070B1E"));
                container.addView(
                    popupWebView,
                    new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        Gravity.CENTER
                    )
                );
                dialog.setContentView(container);
                dialog.setCancelable(true);
                dialog.setOnDismissListener(d -> {
                    if (activePopupDialog == dialog) {
                        activePopupDialog = null;
                    }
                    popupWebView.destroy();
                });

                popupWebView.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(
                        WebView wv,
                        WebResourceRequest request
                    ) {
                        // Allow HTTPS auth/payment navigation inside the modal popup.
                        return request.getUrl() != null &&
                            !"https".equalsIgnoreCase(request.getUrl().getScheme());
                    }
                });

                popupWebView.setWebChromeClient(new WebChromeClient() {
                    @Override
                    public void onCloseWindow(WebView window) {
                        dismissPopupDialog();
                    }
                });

                dismissPopupDialog();
                activePopupDialog = dialog;
                dialog.show();

                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(popupWebView);
                resultMsg.sendToTarget();
                return true;
            }
        });
    }

    private void registerBackNavigation() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (activePopupDialog != null && activePopupDialog.isShowing()) {
                    dismissPopupDialog();
                    return;
                }

                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                    return;
                }

                long now = System.currentTimeMillis();
                if (now - lastBackPressedAtMs <= EXIT_DOUBLE_BACK_WINDOW_MS) {
                    finish();
                } else {
                    lastBackPressedAtMs = now;
                    Toast.makeText(
                        MainActivity.this,
                        "Press back again to exit Click the Coin",
                        Toast.LENGTH_SHORT
                    ).show();
                }
            }
        });
    }

    private void dismissPopupDialog() {
        if (activePopupDialog != null) {
            try {
                if (activePopupDialog.isShowing()) {
                    activePopupDialog.dismiss();
                }
            } catch (Exception ignored) {
                // Ignore lifecycle dismissal race
            }
            activePopupDialog = null;
        }
    }

    private boolean isNetworkConnected() {
        ConnectivityManager cm =
            (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return true;
        Network network = cm.getActiveNetwork();
        if (network == null) return false;
        NetworkCapabilities caps = cm.getNetworkCapabilities(network);
        return caps != null && (
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
        );
    }
}
