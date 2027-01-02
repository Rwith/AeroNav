package com.aeronav.gcs;

import android.app.Activity;
import android.app.PictureInPictureParams;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Outline;
import android.graphics.drawable.GradientDrawable;
import android.hardware.usb.UsbDevice;
import android.net.DhcpInfo;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.util.Log;
import android.util.Rational;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewOutlineProvider;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import com.serenegiant.usb.USBMonitor;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.SocketAddress;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private static final int HEARTBEAT_CRC_EXTRA = 50;
    static final String TAG = "AeroNavGCS";
    View cornerFrame;
    WebView miniMap;
    WifiManager.MulticastLock multicastLock;
    volatile InetAddress subnetBcast;
    volatile DatagramSocket udpSocket;
    UpdateChecker updater;
    UsbLink usbLink;
    BroadcastReceiver usbReceiver;
    VideoFeed videoFeed;
    FrameLayout videoRoot;
    WebView webView;
    WifiManager.WifiLock wifiLock;
    boolean videoLive = false;
    boolean videoFull = false;
    /** Running activity, so the link notification's RTL button can reach the page. */
    static volatile MainActivity instance;
    /** Camera cut-out insets for the page, set by Insets. */
    static volatile String safeArea;
    // Fullscreen video: mini-map swiped away (tap the video to bring it back)
    boolean miniMapHidden = false;
    float mapDownX, mapDownY;
    boolean inPip = false;
    float videoAspect = 1.7777778f;
    volatile String fcIp = "192.168.4.1";
    volatile int recvPort = 14550;
    volatile int sendPort = 14555;
    volatile boolean udpActive = false;
    volatile boolean pageReady = false;
    volatile boolean usbActive = false;
    volatile String usbDesc;
    volatile boolean jsConnected = false;
    boolean notifPermAsked = false;
    final ConcurrentHashMap<Integer, Long> vehiclesSeen = new ConcurrentHashMap<>();
    final Set<InetSocketAddress> peers = ConcurrentHashMap.newKeySet();
    final ExecutorService exec = Executors.newCachedThreadPool();
    /** Everything for the aircraft goes out from this one thread, in the order the page sent it. From several at
     *  once, two messages could swap places, and with signing on the aircraft refuses the older one. */
    final ExecutorService tx = Executors.newSingleThreadExecutor();
    private final Runnable miniMapFollow = new Runnable() {
        @Override
        public void run() {
            MainActivity.this.webView.evaluateJavascript("(typeof tele!=='undefined'&&tele&&tele.lat!=null)?[tele.lat,tele.lon,tele.hdg||0]:null", pos -> {
                if (pos != null && pos.startsWith("[") && MainActivity.this.miniMap != null) {
                    MainActivity.this.miniMap.evaluateJavascript("window.setPlane&&setPlane(" + pos + ")", null);
                }
            });
            MainActivity.this.videoRoot.postDelayed(this, 250L);
        }
    };

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        FileIO.result(this, requestCode, resultCode, data);
        Backup.result(this, requestCode, resultCode, data);
        Chrome.fileResult(this, requestCode, resultCode, data);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        instance = this;
        getWindow().addFlags(128);
        getWindow().setFlags(1024, 1024);
        getWindow().getDecorView().setSystemUiVisibility(5894);
        this.webView = new WebView(this);
        this.webView.setOnApplyWindowInsetsListener(new Insets(this));
        // Back gesture (Android 13+): the page decides what "back" means
        if (Build.VERSION.SDK_INT >= 33)
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, new BackCb(this));
        this.videoRoot = new FrameLayout(this);
        this.videoRoot.setBackgroundColor(0xFF000000);
        this.videoRoot.addView(this.webView, new FrameLayout.LayoutParams(-1, -1));
        this.videoFeed = new VideoFeed(this, (live, aspect) -> {
            this.videoLive = live;
            this.videoAspect = aspect;
            if (!live) {
                this.videoFull = false;
            }
            applyVideoLayout();
        });
        View vv = this.videoFeed.getView();
        vv.setVisibility(8);
        vv.setOnClickListener(v -> {
            if (!this.videoFull) {
                this.videoFull = true;
                this.miniMapHidden = false;   // map shows again on each fullscreen entry
                applyVideoLayout();
            } else if (this.miniMapHidden) {
                this.miniMapHidden = false;   // tap video brings a swiped-away map back
                applyVideoLayout();
            }
        });
        this.videoRoot.addView(vv);
        this.miniMap = new WebView(this);
        WebSettings ms = this.miniMap.getSettings();
        ms.setJavaScriptEnabled(true);
        ms.setDomStorageEnabled(true);
        ms.setAllowFileAccessFromFileURLs(true);
        ms.setMixedContentMode(0);
        this.miniMap.setBackgroundColor(Color.rgb(10, 14, 21));
        this.miniMap.setVerticalScrollBarEnabled(false);
        this.miniMap.setHorizontalScrollBarEnabled(false);
        this.miniMap.setVisibility(8);
        // Mini-map: swipe left or down (toward its corner) hides it; a tap exits fullscreen.
        this.miniMap.setOnTouchListener((v, e) -> {
            int action = e.getActionMasked();
            if (action == MotionEvent.ACTION_DOWN) {
                this.mapDownX = e.getRawX();
                this.mapDownY = e.getRawY();
                return true;
            }
            if (action != MotionEvent.ACTION_UP) {
                return true;
            }
            float dx = e.getRawX() - this.mapDownX;
            float dy = e.getRawY() - this.mapDownY;
            float thr = getResources().getDisplayMetrics().density * 40.0f;
            if (-dx > thr || dy > thr) {
                this.miniMapHidden = true;
                applyVideoLayout();
                Toast.makeText(this, "Map hidden \u2014 tap the video to show it", Toast.LENGTH_SHORT).show();
                return true;
            }
            if (Math.abs(dx) >= thr || Math.abs(dy) >= thr) {
                return true;   // some other drag: ignore
            }
            this.videoFull = false;
            applyVideoLayout();
            return true;
        });
        this.miniMap.loadUrl("file:///android_asset/minimap.html");
        this.videoRoot.addView(this.miniMap);
        this.cornerFrame = new View(this);
        this.cornerFrame.setVisibility(8);
        this.cornerFrame.setOutlineProvider(null);
        this.videoRoot.addView(this.cornerFrame);
        this.videoRoot.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            if (r - l != or - ol || b - t != ob - ot) {
                applyVideoLayout();
            }
        });
        setContentView(this.videoRoot);
        Splash.install(this);
        WebSettings ws = this.webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccessFromFileURLs(true);
        ws.setAllowUniversalAccessFromFileURLs(true);
        ws.setMixedContentMode(0);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setBuiltInZoomControls(false);
        ws.setSupportZoom(false);
        this.webView.setWebChromeClient(new Chrome(this));   // camera for the AR finder
        this.webView.addJavascriptInterface(new Bridge(), "Android");
        this.webView.setWebViewClient(new WebViewClient() {
            /** Only AeroNav's own page is ever shown here. A link to a website must not take its place. */
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, android.webkit.WebResourceRequest request) {
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                boolean z = true;
                MainActivity.this.pageReady = true;
                Log.d(MainActivity.TAG, "Page ready, notifying JS");
                MainActivity mainActivity = MainActivity.this;
                StringBuilder append = new StringBuilder().append("window.onGCSReady&&window.onGCSReady('").append(MainActivity.this.fcIp).append("',").append(MainActivity.this.recvPort).append(",").append(MainActivity.this.sendPort).append(",");
                if (!MainActivity.this.udpActive && !MainActivity.this.usbActive) {
                    z = false;
                }
                mainActivity.jsCall(append.append(z).append(")").toString());
                MainActivity.this.webView.postDelayed(() -> MainActivity.this.startUpdateCheck(true), 4000L);
            }
        });
        PageUpdate.load(this);   // the newest update file, or the page in the APK
        WifiManager wm = (WifiManager) getApplicationContext().getSystemService("wifi");
        this.multicastLock = wm.createMulticastLock("aeronav_gcs");
        this.multicastLock.setReferenceCounted(true);
        this.multicastLock.acquire();
        try {
            this.wifiLock = wm.createWifiLock(3, "aeronav_gcs_wifi");
            this.wifiLock.setReferenceCounted(true);
            this.wifiLock.acquire();
        } catch (Exception e) {
            Log.w(TAG, "WifiLock acquire failed: " + e.getMessage());
        }
        this.updater = new UpdateChecker(this);
        this.usbLink = new UsbLink(this, new UsbLink.Listener() {
            @Override
            public void onUsbData(byte[] data, int offset, int length) {
                UsbWatch.data(MainActivity.this, data, offset, length);
            }

            @Override
            public void onUsbStatus(boolean connected, String description) {
                if (connected) {
                    // Opened: keep Wi-Fi telemetry running until this device sends an aircraft
                    // heartbeat (an HD video receiver or goggles can show up as a serial port too)
                    MainActivity.this.usbDesc = description;
                    Log.d(MainActivity.TAG, "USB serial open, waiting for an aircraft: " + description);
                } else if (MainActivity.this.usbActive) {
                    MainActivity.this.usbActive = false;
                    Log.d(MainActivity.TAG, "USB link down - falling back to UDP");
                    MainActivity.this.jsCall("window.onUdpStatus&&window.onUdpStatus(false,'',0,0)");
                    MainActivity.this.startUdp();
                }   // else: it never carried telemetry, Wi-Fi is still running
            }
        });
        registerUsbReceiver();
        this.videoFeed.start();
        UsbDevice fromIntent = getIntent() != null ? (UsbDevice) getIntent().getParcelableExtra("device") : null;
        if (fromIntent != null) {
            this.usbLink.onDeviceAttached(fromIntent);
        } else {
            this.usbLink.tryConnect();
        }
        startUdp();
        UsbWatch.start(this);
    }

    @Override
    public boolean dispatchGenericMotionEvent(android.view.MotionEvent e) {
        return UsbWatch.stick(e.getSource()) || super.dispatchGenericMotionEvent(e);
    }

    @Override
    public boolean dispatchKeyEvent(android.view.KeyEvent e) {
        return android.view.KeyEvent.isGamepadButton(e.getKeyCode()) || super.dispatchKeyEvent(e);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        UsbDevice d;
        super.onNewIntent(intent);
        if (intent == null || (d = (UsbDevice) intent.getParcelableExtra("device")) == null || this.usbLink == null) {
            return;
        }
        this.usbLink.onDeviceAttached(d);
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (this.jsConnected) {
            try {
                PictureInPictureParams params = new PictureInPictureParams.Builder().setAspectRatio(new Rational(16, 9)).build();
                enterPictureInPictureMode(params);
            } catch (Exception e) {
                Log.w(TAG, "PiP enter failed: " + e.getMessage());
            }
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPipMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPipMode, newConfig);
        this.inPip = isInPipMode;
        applyVideoLayout();
        jsCall("window.onPipMode&&window.onPipMode(" + isInPipMode + ")");
    }

    @Override
    protected void onStop() {
        super.onStop();
        boolean pip = isInPictureInPictureMode();
        if (!pip && this.videoFeed != null) {
            this.videoFeed.pause();
        }
        if (this.jsConnected && !pip && !isFinishing()) {
            try {
                Intent svc = new Intent(this, (Class<?>) LinkService.class);
                startForegroundService(svc);
            } catch (Exception e) {
                Log.w(TAG, "LinkService start failed: " + e.getMessage());
            }
        }
    }

    @Override
    protected void onStart() {
        super.onStart();
        try {
            stopService(new Intent(this, (Class<?>) LinkService.class));
        } catch (Exception e) {
        }
        if (this.videoFeed != null) {
            this.videoFeed.resume();
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code == Chrome.REQ_CAMERA) {
            Chrome.reportCamera(this, results.length > 0 && results[0] == 0);
            return;
        }
        if (code == 78 && this.videoFeed != null) {
            VideoFeed videoFeed = this.videoFeed;
            boolean z = false;
            if (results.length > 0 && results[0] == 0) {
                z = true;
            }
            videoFeed.onCameraPermissionResult(z);
        }
    }

    /**
     * Lays out the video, then: in full-screen video the (transparent) page stays on top of
     * the picture so it can show RTL, the round mini-map and tap-to-show controls; the old
     * native mini-map is no longer used. Always tells the page the current video state.
     */
    void applyVideoLayout() {
        applyVideoLayoutBase();
        WebView wv = this.webView;
        if (wv == null) {
            return;
        }
        wv.setBackgroundColor(0);
        float d = getResources().getDisplayMetrics().density;
        if (this.videoLive && this.videoFull && !this.inPip) {
            wv.setVisibility(View.VISIBLE);
            wv.setTranslationZ(40.0f * d);
            this.miniMap.setVisibility(View.GONE);
            this.cornerFrame.setVisibility(View.GONE);
            stopMiniMapFollow();
        } else {
            wv.setTranslationZ(0.0f);
        }
        jsCall("window.onVideoMode&&window.onVideoMode(" + this.videoLive + "," + this.videoFull + "," + this.inPip + ")");
    }

    void applyVideoLayoutBase() {
        if (this.videoRoot == null) {
            return;
        }
        int W = this.videoRoot.getWidth();
        int H = this.videoRoot.getHeight();
        View vv = this.videoFeed.getView();
        this.webView.setVisibility(0);
        this.miniMap.setVisibility(8);
        this.cornerFrame.setVisibility(8);
        setCard(vv, false);
        setCard(this.miniMap, false);
        stopMiniMapFollow();
        if (!this.videoLive) {
            vv.setVisibility(8);
            return;
        }
        if (W == 0 || H == 0) {
            return;
        }
        if (this.inPip) {
            if (this.videoFull) {
                this.webView.setVisibility(4);
                vv.setLayoutParams(fitVideo(W, H));
                vv.setVisibility(0);
                return;
            }
            vv.setVisibility(8);
            return;
        }
        float d = getResources().getDisplayMetrics().density;
        int margin = (int) (d * 16.0f);
        int boxW = Math.max((int) (180.0f * d), Math.min((int) (W * 0.28f), (int) (340.0f * d)));
        int boxH = Math.round((boxW * 9.0f) / 16.0f);
        // Bottom-right: the bottom-left corner now holds the RTL / quick-mode buttons
        FrameLayout.LayoutParams card = new FrameLayout.LayoutParams(boxW, boxH, 8388693);
        card.setMargins(0, 0, margin, margin);
        if (this.videoFull) {
            this.webView.setVisibility(4);
            vv.setLayoutParams(fitVideo(W, H));
            vv.setVisibility(0);
            this.miniMap.setLayoutParams(card);
            setCard(this.miniMap, true);
            this.miniMap.setVisibility(0);
            this.miniMap.evaluateJavascript("window.onShown&&onShown()", null);
            startMiniMapFollow();
        } else {
            vv.setLayoutParams(card);
            setCard(vv, true);
            vv.setVisibility(0);
        }
        FrameLayout.LayoutParams edge = new FrameLayout.LayoutParams(boxW, boxH, 8388693);
        edge.setMargins(0, 0, margin, margin);
        GradientDrawable border = new GradientDrawable();
        border.setCornerRadius(14.0f * d);
        border.setStroke(Math.max(1, (int) d), Color.argb(90, 255, 255, 255));
        border.setColor(0);
        this.cornerFrame.setBackground(border);
        this.cornerFrame.setLayoutParams(edge);
        this.cornerFrame.setElevation(13.0f * d);
        this.cornerFrame.setVisibility(0);
    }

    private void setCard(View v, boolean card) {
        float d = getResources().getDisplayMetrics().density;
        if (card) {
            final float r = 14.0f * d;
            v.setOutlineProvider(new ViewOutlineProvider() {
                @Override
                public void getOutline(View view, Outline o) {
                    o.setRoundRect(0, 0, view.getWidth(), view.getHeight(), r);
                }
            });
            v.setClipToOutline(true);
            v.setElevation(12.0f * d);
            return;
        }
        v.setOutlineProvider(ViewOutlineProvider.BACKGROUND);
        v.setClipToOutline(false);
        v.setElevation(0.0f);
    }

    private void startMiniMapFollow() {
        this.videoRoot.removeCallbacks(this.miniMapFollow);
        this.videoRoot.post(this.miniMapFollow);
    }

    private void stopMiniMapFollow() {
        this.videoRoot.removeCallbacks(this.miniMapFollow);
    }

    private FrameLayout.LayoutParams fitVideo(int W, int H) {
        int w = W;
        int h = Math.round(W / this.videoAspect);
        if (h > H) {
            h = H;
            w = Math.round(H * this.videoAspect);
        }
        return new FrameLayout.LayoutParams(w, h, 17);
    }

    void maybeRequestNotifPermission() {
        if (Build.VERSION.SDK_INT < 33 || this.notifPermAsked) {
            return;
        }
        this.notifPermAsked = true;
        try {
            if (checkSelfPermission("android.permission.POST_NOTIFICATIONS") != 0) {
                requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 77);
            }
        } catch (Exception e) {
            Log.w(TAG, "notif permission request failed: " + e.getMessage());
        }
    }

    private static int crc16Step(int crc, int b) {
        int tmp = (b ^ crc) & 255;
        int tmp2 = ((tmp << 4) ^ tmp) & 255;
        return ((((crc >> 8) ^ (tmp2 << 8)) ^ (tmp2 << 3)) ^ (tmp2 >> 4)) & 65535;
    }

    /** Validate a MAVLink HEARTBEAT (msg id 0, CRC_EXTRA 50) frame starting at d[i]. */
    private static boolean heartbeatCrcValid(byte[] d, int i, boolean v2, int po, int payLen) {
        int crc = crc16Step(0xFFFF, payLen);
        if (v2) {
            // incompat, compat, seq, sysid, compid, msgid (3 bytes)
            for (int k = 2; k <= 9; k++) {
                crc = crc16Step(crc, d[i + k] & 0xFF);
            }
        } else {
            // seq, sysid, compid, msgid (always 0 for HEARTBEAT)
            for (int k = 2; k <= 4; k++) {
                crc = crc16Step(crc, d[i + k] & 0xFF);
            }
            crc = crc16Step(crc, 0);
        }
        for (int k = 0; k < payLen; k++) {
            crc = crc16Step(crc, d[po + k] & 0xFF);
        }
        crc = crc16Step(crc, 50);
        int lo = d[po + payLen] & 0xFF;
        int hi = d[po + payLen + 1] & 0xFF;
        return (crc & 0xFF) == lo && ((crc >> 8) & 0xFF) == hi;
    }

    boolean feedLinkParser(byte[] d, int off, int len) {
        int end;
        int i;
        int payLen;
        int sysid;
        int msgId;
        int po;
        long now = System.currentTimeMillis();
        LinkService.Tele.linkType = this.usbActive ? "USB" : "WiFi UDP";
        boolean sawValidVehicleHb = false;
        int end2 = off + len;
        int i2 = off;
        while (i2 < end2 - 7) {
            int b = d[i2] & 255;
            boolean v2 = false;
            if (b == 254) {
                payLen = d[i2 + 1] & 255;
                sysid = d[i2 + 3] & 0xFF;
                msgId = d[i2 + 5] & 0xFF;
                po = i2 + 6;
            } else if (b != 253) {
                i2++;
                continue;
            } else {
                if (i2 + 10 >= end2) {
                    break;
                }
                v2 = true;
                payLen = d[i2 + 1] & 255;
                sysid = d[i2 + 5] & 0xFF;
                msgId = ((d[i2 + 9] & 0xFF) << 16) | ((d[i2 + 8] & 0xFF) << 8) | (d[i2 + 7] & 0xFF);
                po = i2 + 10;
            }
            if (po + payLen > end2) {
                end = end2;
                i = i2;
            } else {
                if (msgId != 0 || sysid == 255 || payLen < 7) {
                    end = end2;
                    if (msgId == 1 && payLen >= 16) {
                        LinkService.Tele.voltsMv = (d[po + 14] & 0xFF) | ((d[po + 15] & 0xFF) << 8);
                        if (payLen >= 31) {
                            LinkService.Tele.battPct = d[po + 30];
                        }
                    }
                } else {
                    int type = d[po + 4] & 255;
                    int ap = 255 & d[po + 5];
                    if (type == 6 || ap == 8 || po + payLen + 1 >= end2) {
                        end = end2;
                    } else if (!heartbeatCrcValid(d, i2, v2, po, payLen)) {
                        end = end2;
                    } else {
                        LinkService.Tele.armed = (d[po + 6] & 0x80) != 0;
                        end = end2;
                        this.vehiclesSeen.put(Integer.valueOf(sysid), Long.valueOf(now));
                        sawValidVehicleHb = true;
                        // Link counts as alive only on a CRC-valid vehicle heartbeat, not on
                        // any packet (other devices' chatter used to mask a real link loss).
                        LinkService.Tele.lastRxMs = now;
                    }
                }
                i = (po + payLen) - 1;
            }
            i2 = i + 1;
            end2 = end;
        }
        int n = 0;
        for (Long t : this.vehiclesSeen.values()) {
            if (now - t.longValue() < 5000) {
                n++;
            }
        }
        LinkService.Tele.vehicles = n;
        return sawValidVehicleHb;
    }

    /** Runs a notification action in the page (e.g. "rtl" → sendMode(RTL), signed if signing is on). */
    void notifAction(String a) {
        jsCall("window.notifAction&&window.notifAction('" + a + "')");
    }

    @Override
    protected void onDestroy() {
        new Voice(this, null, false).run();   // release the text-to-speech engine
        if (instance == this) {
            instance = null;
        }
        super.onDestroy();
        try {
            stopService(new Intent(this, (Class<?>) LinkService.class));
        } catch (Exception e) {
        }
        stopUdp();
        WifiHold.stop(this);
        if (this.usbReceiver != null) {
            try {
                unregisterReceiver(this.usbReceiver);
            } catch (Exception e2) {
            }
            this.usbReceiver = null;
        }
        if (this.usbLink != null) {
            this.usbLink.release();
        }
        if (this.videoFeed != null) {
            this.videoFeed.release();
        }
        if (this.videoRoot != null) {
            this.videoRoot.removeCallbacks(this.miniMapFollow);
        }
        if (this.miniMap != null) {
            this.miniMap.destroy();
        }
        this.exec.shutdownNow();
        this.tx.shutdownNow();
        if (this.updater != null) {
            this.updater.shutdown();
        }
        if (this.multicastLock != null && this.multicastLock.isHeld()) {
            this.multicastLock.release();
        }
        if (this.wifiLock == null || !this.wifiLock.isHeld()) {
            return;
        }
        this.wifiLock.release();
    }

    private void registerUsbReceiver() {
        this.usbReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent intent) {
                String action = intent.getAction();
                UsbDevice d = (UsbDevice) intent.getParcelableExtra("device");
                if (USBMonitor.ACTION_USB_DEVICE_ATTACHED.equals(action) && d != null) {
                    MainActivity.this.usbLink.onDeviceAttached(d);
                } else if ("android.hardware.usb.action.USB_DEVICE_DETACHED".equals(action) && d != null) {
                    MainActivity.this.usbLink.onDeviceDetached(d);
                }
            }
        };
        IntentFilter f = new IntentFilter();
        f.addAction(USBMonitor.ACTION_USB_DEVICE_ATTACHED);
        f.addAction("android.hardware.usb.action.USB_DEVICE_DETACHED");
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(this.usbReceiver, f, 4);
        } else {
            registerReceiver(this.usbReceiver, f);
        }
    }

    void startUpdateCheck(final boolean silent) {
        if (this.updater == null) {
            return;
        }
        final String current = PageUpdate.running(this);
        this.updater.checkAsync(current, new UpdateChecker.Callback() {
            @Override
            public void onResult(boolean updateAvailable, String latestVersion, String notes) {
                if (updateAvailable) {
                    String safeNotes = notes == null ? "" : notes;
                    String esc = "'" + MainActivity.jsString(latestVersion) + "','" + MainActivity.jsString(safeNotes) + "'";
                    MainActivity.this.jsCall("window.onUpdateAvailable&&window.onUpdateAvailable(" + esc + ")");
                } else if (!silent) {
                    MainActivity.this.jsCall("window.onUpdateStatus&&window.onUpdateStatus('up-to-date','" + MainActivity.jsString(current) + "')");
                }
            }

            @Override
            public void onError(String message) {
                Log.w(MainActivity.TAG, "update check failed: " + message);
                if (!silent) {
                    MainActivity.this.jsCall("window.onUpdateStatus&&window.onUpdateStatus('error','" + MainActivity.jsString(message == null ? "" : message) + "')");
                }
            }
        });
    }

    void startUpdateDownload() {
        if (PageUpdate.start(this)) return;   // an update file: no install screen
        if (this.updater == null || this.updater.latestApkUrl == null) {
            jsCall("window.onUpdateStatus&&window.onUpdateStatus('error','No APK URL')");
        } else {
            this.updater.downloadAndInstall(this.updater.latestApkUrl, new UpdateChecker.ProgressCallback() {
                @Override
                public void onProgress(int written, int total) {
                    int pct = total > 0 ? (int) ((written * 100L) / total) : 0;
                    MainActivity.this.jsCall("window.onUpdateStatus&&window.onUpdateStatus('downloading'," + pct + ")");
                }

                @Override
                public void onComplete() {
                    MainActivity.this.jsCall("window.onUpdateStatus&&window.onUpdateStatus('installing','')");
                }

                @Override
                public void onError(String message) {
                    MainActivity.this.jsCall("window.onUpdateStatus&&window.onUpdateStatus('error','" + MainActivity.jsString(message == null ? "" : message) + "')");
                }
            });
        }
    }

    static String jsString(String s) {
        return s == null ? "" : s.replace("\\", "\\\\").replace("'", "\\'").replace("\n", "\\n").replace("\r", "");
    }

    /** A USB serial device has sent a real aircraft heartbeat: switch telemetry over to it. */
    void promoteUsb() {
        if (this.usbActive) return;
        this.usbActive = true;
        stopUdp();
        Log.d(TAG, "USB link up (aircraft heard): " + this.usbDesc);
        jsCall("window.onUdpStatus&&window.onUdpStatus(true,'usb',0,0)");
    }

    void startUdp() {
        stopUdp();
        if (this.usbActive) {
            return;
        }
        this.udpActive = true;
        UdpLink.start(this);
    }

    void stopUdp() {
        this.udpActive = false;
        UdpLink.cur = null;
        DatagramSocket s = this.udpSocket;
        this.udpSocket = null;
        if (s == null || s.isClosed()) {
            return;
        }
        s.close();
    }

    /** Back button on older Android (and 13–15 without predictive back). */
    @Override
    public void onBackPressed() { new Back(this).go(); }

    void jsCall(final String js) {
        runOnUiThread(() -> this.webView.evaluateJavascript(js, null));
    }

    void udpSend(byte[] data, String host, int port) {
        try {
            DatagramSocket s = this.udpSocket;
            if (s != null && !s.isClosed()) {
                DatagramPacket pkt = new DatagramPacket(data, data.length, InetAddress.getByName(host), port);
                s.send(pkt);
                Log.d(TAG, "UDP tx " + data.length + "b → " + host + ":" + port);
            }
        } catch (Exception e) {
            Log.e(TAG, "UDP send error: " + e.getMessage());
        }
    }

    InetAddress subnetBroadcast() {
        InetAddress cached = this.subnetBcast;
        if (cached != null) {
            return cached;
        }
        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService("wifi");
            DhcpInfo d = wm != null ? wm.getDhcpInfo() : null;
            if (d != null && d.ipAddress != 0) {
                int bc = (d.ipAddress & d.netmask) | (~d.netmask);
                byte[] q = {(byte) (bc & 255), (byte) ((bc >>> 8) & 255), (byte) ((bc >>> 16) & 255), (byte) ((bc >>> 24) & 255)};
                InetAddress addr = InetAddress.getByAddress(q);
                this.subnetBcast = addr;
                Log.d(TAG, "Subnet broadcast = " + addr.getHostAddress());
                return addr;
            }
            return null;
        } catch (Exception e) {
            Log.w(TAG, "subnetBroadcast calc failed: " + e.getMessage());
            return null;
        }
    }

    class Bridge {
        Bridge() {
        }

        @JavascriptInterface
        public void sendBytes(final String b64) {
            MainActivity.this.tx.submit(() -> {
                byte[] data = Base64.decode(b64, 2);
                UsbWatch.both(MainActivity.this, data);
                if (!MainActivity.this.usbActive) {
                    MainActivity.this.udpSend(data, MainActivity.this.fcIp, MainActivity.this.sendPort);
                } else {
                    MainActivity.this.usbLink.send(data);
                }
            });
        }

        /** Page sends the composed background-notification text (see LinkService.Tele.nRaw). */
        @JavascriptInterface
        public void setNotif(String s) {
            LinkService.Tele.nRaw = s;
            LinkService.Tele.nMs = System.currentTimeMillis();
        }

        /** Voice callouts: speak text with Android text-to-speech (urgent = interrupt). */
        @JavascriptInterface
        public void speak(String text, boolean urgent) {
            if (text != null) runOnUiThread(new Voice(MainActivity.this, text, urgent));
        }

        /** Voice callouts with a chosen voice ("" = phone default), speed and pitch. */
        @JavascriptInterface
        public void speakWith(String text, boolean urgent, String voice, float rate, float pitch) {
            if (text == null) return;
            Voice v = new Voice(MainActivity.this, text, urgent);
            v.vname = voice;
            v.rate = rate;
            v.pitch = pitch;
            runOnUiThread(v);
        }

        /** Installed text-to-speech voices, returned to window.onVoices(list, defaultName). */
        @JavascriptInterface
        public void listVoices() {
            Voice v = new Voice(MainActivity.this, null, false);
            v.list = true;
            runOnUiThread(v);
        }

        /** Mission planner: export a .waypoints file through the system "save as" picker. */
        @JavascriptInterface
        public void saveFile(String name, String text) {
            FileIO.pending = text;
            runOnUiThread(new FileIO(MainActivity.this, 1, name));
        }

        // ── Flight backup folder (see Backup) ──
        @JavascriptInterface
        public void pickBackupFolder() { runOnUiThread(new Backup(MainActivity.this)); }

        @JavascriptInterface
        public String backupFolder() { return Backup.folderName(MainActivity.this); }

        @JavascriptInterface
        public boolean backupWrite(String name, String text) { return Backup.write(MainActivity.this, name, text); }

        @JavascriptInterface
        public String backupList() { return Backup.list(MainActivity.this); }

        @JavascriptInterface
        public String backupRead(String name) { return Backup.read(MainActivity.this, name); }

        // Antenna tracker: one packet to host ("bcast" = everyone on this Wi-Fi) : port
        @JavascriptInterface
        public void trackerSend(String host, int port, String b64) {
            MainActivity.this.exec.submit(new TrackerOut(MainActivity.this, host, port, b64));
        }

        // The page has drawn its loading screen: Android's splash can go
        @JavascriptInterface
        public void splashDone() { Splash.done(MainActivity.this); }

        /** The page has heard from the aircraft (any message, not only heartbeats). */
        @JavascriptInterface
        public void linkBeat() { LinkService.Tele.lastRxMs = System.currentTimeMillis(); }

        // Log downloads in the background (see BgWork)
        @JavascriptInterface
        public void keepAwake(boolean on) { BgWork.hold(MainActivity.this, on); }

        @JavascriptInterface
        public void notifyDone(String title, String text) { BgWork.tell(MainActivity.this, title, text); }

        // Flight-controller log download (.bin): the backup folder if set, else Download/AeroNav
        @JavascriptInterface
        public String logOpen(String name) { return LogFile.open(MainActivity.this, name); }

        @JavascriptInterface
        public boolean logWrite(double offset, String b64) { return LogFile.write(offset, b64); }

        @JavascriptInterface
        public String logClose(boolean keep) { return LogFile.close(MainActivity.this, keep); }

        /** Camera cut-out safe insets in CSS px: "left,top,right,bottom" (see Insets). */
        @JavascriptInterface
        public String safeArea() { String s = safeArea; return s != null ? s : "0,0,0,0"; }

        /** Mission planner: import a .waypoints file through the system file picker. */
        @JavascriptInterface
        public void openFile() {
            runOnUiThread(new FileIO(MainActivity.this, 2, ""));
        }

        /** Video recording (VideoRec): "" = starting, otherwise why it can't. onRec() says how it goes. */
        @JavascriptInterface
        public String recStart(String name) { return VideoRec.start(MainActivity.this, name); }

        @JavascriptInterface
        public void recStop() { VideoRec.stop(""); }

        /** Page asks to enter (true) or leave (false) full-screen video. Ignored if no video is live. */
        @JavascriptInterface
        public void setVideoFull(final boolean full) {
            runOnUiThread(() -> {
                MainActivity.this.videoFull = full && MainActivity.this.videoLive;
                applyVideoLayout();
            });
        }

        /**
         * Commands: one copy to each vehicle we have heard from (its source address), or
         * to the configured FC address before any vehicle is known. sendBroadcast is kept
         * for the discovery heartbeat only — using it for commands delivered each one
         * 2–3 times (subnet broadcast + 255.255.255.255 + unicast).
         */
        @JavascriptInterface
        public void sendToVehicles(final String b64) {
            MainActivity.this.tx.submit(() -> {
                byte[] data = Base64.decode(b64, Base64.NO_WRAP);
                UsbWatch.both(MainActivity.this, data);
                if (MainActivity.this.usbActive) {
                    MainActivity.this.usbLink.send(data);
                    return;
                }
                if (MainActivity.this.peers.isEmpty()) {
                    MainActivity.this.udpSend(data, MainActivity.this.fcIp, MainActivity.this.sendPort);
                    return;
                }
                for (InetSocketAddress p : MainActivity.this.peers) {
                    String host = p.getAddress().getHostAddress();
                    MainActivity.this.udpSend(data, host, p.getPort());
                    // Some bridges send from an ephemeral port but listen on the configured
                    // one; cover that case without broadcasting.
                    if (p.getPort() != MainActivity.this.sendPort) {
                        MainActivity.this.udpSend(data, host, MainActivity.this.sendPort);
                    }
                }
            });
        }

        @JavascriptInterface
        public void sendBroadcast(final String b64) {
            MainActivity.this.tx.submit(() -> {
                byte[] data = Base64.decode(b64, 2);
                UsbWatch.both(MainActivity.this, data);
                if (MainActivity.this.usbActive) {
                    MainActivity.this.usbLink.send(data);
                    return;
                }
                // Everyone, until an aircraft is known; then only every 5th. A radio passes each copy it
                // hears up to the aircraft, so three copies a second used up ELRS uplink for nothing.
                if (MainActivity.this.peers.isEmpty() || ++UdpLink.beats % 5 == 0) {
                    InetAddress sub = MainActivity.this.subnetBroadcast();
                    if (sub != null) {
                        MainActivity.this.udpSend(data, sub.getHostAddress(), MainActivity.this.sendPort);
                    }
                    MainActivity.this.udpSend(data, "255.255.255.255", MainActivity.this.sendPort);
                }
                if (MainActivity.this.peers.isEmpty()) {
                    MainActivity.this.udpSend(data, MainActivity.this.fcIp, MainActivity.this.sendPort);
                    return;
                }
                for (InetSocketAddress p : MainActivity.this.peers) {
                    String host = p.getAddress().getHostAddress();
                    MainActivity.this.udpSend(data, host, p.getPort());
                    if (MainActivity.this.sendPort != p.getPort()) MainActivity.this.udpSend(data, host, MainActivity.this.sendPort);
                }
            });
        }

        @JavascriptInterface
        public void setConfig(String ip, int recv, int send) {
            MainActivity.this.fcIp = ip;
            MainActivity.this.recvPort = recv;
            MainActivity.this.sendPort = send;
            MainActivity.this.peers.clear();
            MainActivity.this.subnetBcast = null;
            if (!MainActivity.this.usbActive) {
                MainActivity.this.startUdp();
            }
        }

        @JavascriptInterface
        public String getConfig() {
            return MainActivity.this.fcIp + "," + MainActivity.this.recvPort + "," + MainActivity.this.sendPort;
        }

        @JavascriptInterface
        public void openMaps(final double lat, final double lon) {
            MainActivity.this.runOnUiThread(() -> {
                Uri geoUri = Uri.parse("geo:" + lat + "," + lon + "?q=" + lat + "," + lon);
                Intent intent = new Intent("android.intent.action.VIEW", geoUri);
                intent.setFlags(268435456);
                try {
                    MainActivity.this.startActivity(intent);
                } catch (Exception e) {
                    Log.e(MainActivity.TAG, "openMaps failed: " + e.getMessage());
                }
            });
        }

        @JavascriptInterface
        public void checkForUpdates() {
            MainActivity.this.runOnUiThread(() -> MainActivity.this.startUpdateCheck(false));
        }

        @JavascriptInterface
        public void startUpdate() {
            UpdateChecker.cancel = false;
            MainActivity.this.runOnUiThread(MainActivity.this::startUpdateDownload);
        }

        /** AR finder: asks for the camera if needed; answers window.onCameraPerm(ok). */
        @JavascriptInterface
        public void requestCamera() {
            MainActivity.this.runOnUiThread(new Chrome(MainActivity.this));
        }

        /** Stops a running update download (it reports onUpdateStatus('error','Cancelled')). */
        @JavascriptInterface
        public void cancelUpdate() {
            UpdateChecker.cancel = true;
        }

        /** The release found by the last check, as GitHub's JSON (name, published_at, html_url, assets). */
        @JavascriptInterface
        public String getUpdateInfo() {
            UpdateChecker u = MainActivity.this.updater;
            return u == null || u.latestJson == null ? "" : u.latestJson;
        }

        /** Opens a GitHub page (release notes) in the browser; anything else is ignored. */
        @JavascriptInterface
        public void openUrl(String url) {
            if (url == null || !url.startsWith("https://github.com/")) return;
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                MainActivity.this.startActivity(i);
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public String getAppVersion() {
            return PageUpdate.running(MainActivity.this);
        }

        /** Update files (PageUpdate): what's running, and whether the update found is a file ("page") or an APK ("app"). */
        @JavascriptInterface
        public String pageInfo() {
            UpdateChecker u = MainActivity.this.updater;
            return PageUpdate.info(MainActivity.this, u != null && u.latestPageUrl != null ? "page" : "app");
        }

        /** An AeroNav.update the person picked (base64). Returns "" when it's checked and ready, or what's wrong. */
        @JavascriptInterface
        public String pageInstall(String b64) {
            try {
                return PageUpdate.install(MainActivity.this, PageFile.decode(b64));
            } catch (Exception e) {
                return "The update file is damaged";
            }
        }

        /** Switches to the update that is ready. False while armed. */
        @JavascriptInterface
        public boolean pageGo() { return PageUpdate.go(MainActivity.this); }

        /** The page has started properly. */
        @JavascriptInterface
        public void pageReady(String v) { PageUpdate.ready(MainActivity.this, v == null ? "" : v); }

        @JavascriptInterface
        public void setLinkState(boolean connected) {
            MainActivity.this.jsConnected = connected;
            if (connected) {
                MainActivity.this.runOnUiThread(MainActivity.this::maybeRequestNotifPermission);
            }
        }
    }
}
