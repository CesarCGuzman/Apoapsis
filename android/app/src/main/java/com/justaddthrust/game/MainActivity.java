package com.justaddthrust.game;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.graphics.Color;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.AtomicFile;
import android.util.Base64;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;

/** Shows the game, which is a single web page packed inside the app, over the whole screen. Nothing is ever loaded from the network. */
public class MainActivity extends Activity {
    /** Never looked up: requests for it are answered from the app's own files. A real origin keeps saves in one place and lets the page copy text. */
    private static final String HOST = "game.justaddthrust.invalid";
    private static final String HOME = "https://" + HOST + "/index.html";
    /** The page's styles need at least this Chromium. */
    private static final int OLDEST = 105;
    /** Before this one the game's code cannot even be read, so there is nothing to try. */
    private static final int HOPELESS = 94;
    private static final int PICK = 1;
    private static final int SAVE = 2;

    private WebView web;
    private ValueCallback<Uri[]> picking;
    /** Shown in place of the game when the web view is missing or too old. */
    private AlertDialog sorry;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        WindowManager.LayoutParams at = getWindow().getAttributes();
        if (Build.VERSION.SDK_INT >= 30) at.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
        else if (Build.VERSION.SDK_INT >= 28) at.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        getWindow().setAttributes(at);
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        PackageInfo made = WebView.getCurrentWebViewPackage();
        if (made == null) {
            sorry = new AlertDialog.Builder(this).setTitle(R.string.old_title).setMessage(R.string.none_text).setCancelable(false)
                .setPositiveButton(R.string.close, (d, w) -> finish()).show();
        } else if (major(made.versionName) < OLDEST) {
            boolean hope = major(made.versionName) >= HOPELESS;
            sorry = new AlertDialog.Builder(this).setTitle(R.string.old_title).setMessage(R.string.old_text).setCancelable(false)
                .setPositiveButton(R.string.old_update, (d, w) -> { update(made.packageName); finish(); })
                .setNegativeButton(hope ? R.string.old_try : R.string.close, (d, w) -> { if (hope) show(); else finish(); }).show();
        } else show();
    }

    private static int major(String version) {
        try { return Integer.parseInt(version.split("\\.")[0]); } catch (RuntimeException e) { return Integer.MAX_VALUE; }
    }

    private void update(String name) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + name))); } catch (ActivityNotFoundException e) { /* no store on this device */ }
    }

    private void show() {
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true);
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(0x14, 0x0d, 0x0a));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        // The game has its own setting for the size of text.
        s.setTextZoom(100);
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Files());
        web.addJavascriptInterface(new Bridge(), "JustAddThrust");
        setContentView(web);
        web.requestFocus();
        web.loadUrl(HOME);
        fill();
    }

    /** Hide the bars. A swipe from the edge brings them back for a moment. */
    private void fill() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController c = getWindow().getInsetsController();
            if (c == null) return;
            c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            c.hide(WindowInsets.Type.systemBars());
        } else fillOld();
    }

    @SuppressWarnings("deprecation")
    private void fillOld() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    @Override
    public void onWindowFocusChanged(boolean has) {
        super.onWindowFocusChanged(has);
        if (has && web != null) fill();
    }

    @Override
    protected void onPause() {
        // The page hears that it is hidden, saves the flight and falls silent.
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onDestroy() {
        if (sorry != null) sorry.dismiss();
        if (web != null) web.destroy();
        super.onDestroy();
    }

    /** Back closes a card or opens the pause menu, just as Escape does. From the main menu it leaves the game. */
    private void back() {
        if (web == null) { finish(); return; }
        web.evaluateJavascript("!!(window.game && game.back())", used -> { if (!"true".equals(used)) moveTaskToBack(true); });
    }

    /** Older phones still send Back as a key. */
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        if (e.getKeyCode() == KeyEvent.KEYCODE_BACK && web != null && Build.VERSION.SDK_INT < 33) {
            if (e.getAction() == KeyEvent.ACTION_UP && !e.isCanceled()) back();
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        Uri to = result == RESULT_OK && data != null ? data.getData() : null;
        if (request == PICK && picking != null) {
            picking.onReceiveValue(to == null ? null : new Uri[] { to });
            picking = null;
        } else if (request == SAVE) {
            File what = saving();
            boolean ok = false;
            if (to != null) try (InputStream in = new FileInputStream(what); OutputStream out = getContentResolver().openOutputStream(to, "wt")) {
                if (out != null) {
                    byte[] some = new byte[65536];
                    for (int n; (n = in.read(some)) > 0; ) out.write(some, 0, n);
                    ok = true;
                }
            } catch (IOException | RuntimeException e) { /* reported below */ }
            what.delete();
            if (to == null) return;
            Toast.makeText(this, ok ? R.string.saved : R.string.not_saved, Toast.LENGTH_LONG).show();
        }
    }

    /** Answers every request from the app's own files, and refuses to go anywhere else. */
    private final class Pages extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            if (HOST.equals(u.getHost()) && "/index.html".equals(u.getPath())) {
                try { return new WebResourceResponse("text/html", "utf-8", 200, "OK", Collections.singletonMap("Cache-Control", "no-store"), getAssets().open("index.html")); } catch (IOException e) { /* falls through */ }
            }
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }

        /** True stops the page from going there. The game may load itself afresh, which it does after restoring a backup. */
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return !HOME.equals(request.getUrl().toString()); }

        /** Android may stop the page to free memory. Start again: the flight was saved when the game was last hidden. */
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            view.destroy();
            web = null;
            recreate();
            return true;
        }
    }

    /** Lets the player choose a backup file. */
    private final class Files extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> done, FileChooserParams params) {
            if (picking != null) picking.onReceiveValue(null);
            picking = done;
            // Backups may have been renamed or sent through a messenger, so any kind of file can be picked.
            return open(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), PICK, () -> picking = null);
        }
    }

    @SuppressWarnings("deprecation")
    private boolean open(Intent what, int code, Runnable otherwise) {
        try { startActivityForResult(what, code); return true; } catch (ActivityNotFoundException e) { otherwise.run(); return false; }
    }

    /** What is about to be saved waits on disk, as Android may stop the app while the player picks a place for it. */
    private File saving() { return new File(getCacheDir(), "saving"); }

    private AtomicFile saves() { return new AtomicFile(new File(getFilesDir(), "saves.json")); }

    /** What the page can ask the phone to do. Called on another thread. */
    private final class Bridge {
        @JavascriptInterface
        public void saveFile(String name, String text) {
            save(name, "application/json", text.getBytes(StandardCharsets.UTF_8));
        }

        @JavascriptInterface
        public void saveImage(String name, String data) { save(name, "image/jpeg", Base64.decode(data, Base64.DEFAULT)); }

        private void save(String name, String type, byte[] what) {
            Runnable sorry = () -> Toast.makeText(MainActivity.this, R.string.not_saved, Toast.LENGTH_LONG).show();
            try (OutputStream out = new FileOutputStream(saving())) { out.write(what); } catch (IOException e) { runOnUiThread(sorry); return; }
            runOnUiThread(() -> open(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(type).putExtra(Intent.EXTRA_TITLE, name), SAVE, sorry));
        }

        @JavascriptInterface
        public void shareImage(String name, String data) {
            try (OutputStream out = new FileOutputStream(Pictures.file(MainActivity.this))) {
                out.write(Base64.decode(data, Base64.DEFAULT));
            } catch (IOException e) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this, R.string.not_saved, Toast.LENGTH_LONG).show());
                return;
            }
            Uri at = Pictures.uri(name);
            Intent send = new Intent(Intent.ACTION_SEND).setType("image/jpeg").putExtra(Intent.EXTRA_STREAM, at).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            // The clip is what carries the permission through the chooser.
            send.setClipData(ClipData.newRawUri(null, at));
            runOnUiThread(() -> open(Intent.createChooser(send, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), 0, () -> { }));
        }

        /** A second copy of the saves, on disk before this returns. */
        @JavascriptInterface
        public void keep(String text) {
            AtomicFile f = saves();
            FileOutputStream out = null;
            try {
                out = f.startWrite();
                out.write(text.getBytes(StandardCharsets.UTF_8));
                f.finishWrite(out);
            } catch (IOException e) { f.failWrite(out); }
        }

        @JavascriptInterface
        public String kept() {
            try { return new String(saves().readFully(), StandardCharsets.UTF_8); } catch (IOException e) { return ""; }
        }

        @JavascriptInterface
        public void share(String text) {
            runOnUiThread(() -> open(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null), 0, () -> { }));
        }
    }
}
