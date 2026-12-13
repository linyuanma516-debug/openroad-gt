package com.openroad.gt;

import android.app.Activity;
import android.content.Context;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.TextView;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;

/**
 * OpenRoad GT · Hulunbuir — offline WebView container.
 *
 * A tiny loopback HTTP server serves the packaged mobile.html/js/assets.
 * This mirrors the desktop browser test environment exactly: fetch/XHR,
 * HDR loading, WebGL and WebAssembly all use the same http origin and no
 * external network is involved. The previous https-asset-interceptor build
 * was replaced because it could crash WebView on some devices.
 */
public class MainActivity extends Activity {

    private static final String TAG = "OpenRoadGT";
    private static final String LOOPBACK = "127.0.0.1";
    private WebView webView;
    private AssetServer assetServer;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            setup();
        } catch (Throwable t) {
            Log.e(TAG, "startup failure", t);
            showFatal("启动失败：\n" + Log.getStackTraceString(t));
        }
    }

    private void setup() throws Exception {
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN,
                WindowManager.LayoutParams.FLAG_FULLSCREEN);
        getWindow().setBackgroundDrawable(
                new android.graphics.drawable.ColorDrawable(Color.BLACK));
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }

        // Serve APK assets over a random loopback port.
        assetServer = new AssetServer(getApplicationContext());
        assetServer.start();
        String startUrl = "http://" + LOOPBACK + ":" + assetServer.getPort() + "/mobile.html";

        webView = new WebView(this);
        webView.setBackgroundColor(Color.BLACK);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setLongClickable(false);
        webView.setHapticFeedbackEnabled(false);
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setTextZoom(100);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setDefaultTextEncodingName("utf-8");

        webView.setWebViewClient(new GameClient());
        webView.setWebChromeClient(new WebChromeClient());
        setContentView(webView);
        hideSystemUi();
        webView.loadUrl(startUrl);
    }

    private void hideSystemUi() {
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                getWindow().setDecorFitsSystemWindows(false);
                WindowInsetsController c = getWindow().getInsetsController();
                if (c != null) {
                    c.hide(WindowInsets.Type.systemBars());
                    c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                }
            } else {
                getWindow().getDecorView().setSystemUiVisibility(
                        View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                                | View.SYSTEM_UI_FLAG_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
            }
        } catch (Throwable ignored) {}
    }

    private void showFatal(final String message) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    if (assetServer != null) { assetServer.stop(); assetServer = null; }
                    if (webView != null) {
                        webView.stopLoading();
                        webView.destroy();
                        webView = null;
                    }
                    TextView tv = new TextView(MainActivity.this);
                    tv.setText(message);
                    tv.setTextColor(Color.WHITE);
                    tv.setBackgroundColor(Color.BLACK);
                    tv.setTextSize(13);
                    tv.setTypeface(Typeface.MONOSPACE);
                    tv.setGravity(Gravity.START | Gravity.TOP);
                    tv.setPadding(32, 48, 32, 32);
                    setContentView(tv);
                    hideSystemUi();
                } catch (Throwable ignored) {}
            }
        });
    }

    private boolean isLoopback(Uri uri) {
        return uri != null && LOOPBACK.equals(uri.getHost());
    }

    private class GameClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !isLoopback(request.getUrl());
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return !isLoopback(Uri.parse(url));
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            super.onPageFinished(view, url);
            hideSystemUi();
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            super.onReceivedError(view, request, error);
            if (request != null && request.isForMainFrame()) {
                showFatal("网页加载失败（" + error.getErrorCode() + "）\n"
                        + error.getDescription() + "\n\n请重新打开应用；若仍失败请反馈截图。");
            }
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            Log.e(TAG, "WebView renderer gone, didCrash=" + (detail != null && detail.didCrash()));
            showFatal("WebView 渲染进程已退出。\n"
                    + "通常是显存/内存不足或系统回收造成。\n"
                    + "请关闭后台应用后重新打开；若反复出现请反馈这行文字。");
            return true;
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemUi();
    }

    @Override
    public void onBackPressed() {
        finish();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (webView != null) webView.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
        hideSystemUi();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        if (assetServer != null) {
            assetServer.stop();
            assetServer = null;
        }
        super.onDestroy();
    }

    private static String mimeOf(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".hdr")) return "application/octet-stream";
        if (p.endsWith(".glb")) return "model/gltf-binary";
        return "application/octet-stream";
    }

    private static boolean textMime(String mime) {
        return mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json");
    }

    /**
     * Tiny single-purpose HTTP/1.1 server bound to 127.0.0.1.
     * Only GET/HEAD, assets from the APK, no external access.
     */
    private static class AssetServer implements Runnable {
        private final AssetManager assets;
        private final ServerSocket serverSocket;
        private volatile boolean running = true;
        private Thread thread;

        AssetServer(Context context) throws IOException {
            assets = context.getAssets();
            serverSocket = new ServerSocket(0, 50, InetAddress.getByName(LOOPBACK));
            serverSocket.setReuseAddress(true);
        }

        int getPort() { return serverSocket.getLocalPort(); }

        void start() {
            thread = new Thread(this, "asset-http");
            thread.setDaemon(true);
            thread.start();
        }

        void stop() {
            running = false;
            try { serverSocket.close(); } catch (IOException ignored) {}
        }

        @Override
        public void run() {
            while (running) {
                try {
                    final Socket socket = serverSocket.accept();
                    Thread t = new Thread(new Runnable() {
                        @Override public void run() { handle(socket); }
                    }, "asset-http-conn");
                    t.setDaemon(true);
                    t.start();
                } catch (IOException e) {
                    if (running) Log.e(TAG, "accept", e);
                    break;
                } catch (Throwable t) {
                    Log.e(TAG, "accept-loop", t);
                }
            }
        }

        private void handle(Socket socket) {
            try {
                socket.setSoTimeout(15000);
                InputStream in = new BufferedInputStream(socket.getInputStream());
                String request = readLine(in);
                if (request == null || request.length() == 0) return;
                String[] parts = request.split("\\s+");
                if (parts.length < 2) return;
                String method = parts[0];
                String path = parts[1];
                String h;
                int guard = 0;
                while ((h = readLine(in)) != null && h.length() > 0 && guard++ < 200) { }

                int q = path.indexOf('?');
                if (q >= 0) path = path.substring(0, q);
                if ("/".equals(path) || path.length() == 0) path = "/mobile.html";
                if (path.startsWith("/")) path = path.substring(1);
                try { path = URLDecoder.decode(path, "UTF-8"); } catch (Exception ignored) {}
                if (path.length() == 0 || path.contains("..") || path.contains("\\")) {
                    send(socket, method, 404, "text/plain", "Not found".getBytes(StandardCharsets.UTF_8));
                    return;
                }
                byte[] data = readAsset(path);
                if (data == null) {
                    send(socket, method, 404, "text/plain", ("Not found: " + path).getBytes(StandardCharsets.UTF_8));
                    return;
                }
                send(socket, method, 200, mimeOf(path), data);
            } catch (Throwable t) {
                Log.e(TAG, "asset request", t);
            } finally {
                try { socket.close(); } catch (IOException ignored) {}
            }
        }

        private byte[] readAsset(String path) {
            try {
                InputStream a = assets.open(path);
                try {
                    ByteArrayOutputStream out = new ByteArrayOutputStream(8192);
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = a.read(buf)) > 0) out.write(buf, 0, n);
                    return out.toByteArray();
                } finally {
                    a.close();
                }
            } catch (IOException e) {
                return null;
            }
        }

        private void send(Socket socket, String method, int status, String mime, byte[] data) throws IOException {
            String reason = status == 200 ? "OK" : "Not Found";
            String header = "HTTP/1.1 " + status + " " + reason + "\r\n"
                    + "Content-Type: " + mime + "\r\n"
                    + "Content-Length: " + data.length + "\r\n"
                    + "Cache-Control: no-store\r\n"
                    + "Access-Control-Allow-Origin: *\r\n"
                    + "X-Content-Type-Options: nosniff\r\n"
                    + "Connection: close\r\n\r\n";
            OutputStream out = socket.getOutputStream();
            out.write(header.getBytes(StandardCharsets.ISO_8859_1));
            if (!"HEAD".equalsIgnoreCase(method)) out.write(data);
            out.flush();
        }

        private static String readLine(InputStream in) throws IOException {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            int c;
            while ((c = in.read()) != -1) {
                if (c == '\n') break;
                if (c != '\r') b.write(c);
                if (b.size() > 8192) break;
            }
            if (c == -1 && b.size() == 0) return null;
            return new String(b.toByteArray(), StandardCharsets.ISO_8859_1);
        }
    }
}
