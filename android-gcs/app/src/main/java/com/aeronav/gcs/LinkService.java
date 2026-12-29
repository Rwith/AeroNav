package com.aeronav.gcs;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.drawable.Icon;
import android.os.Bundle;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.Log;
import java.util.Locale;

public class LinkService extends Service {
    static final int ALARM_ID = 43;
    static final String CH_ALARM = "aeronav_link_alarm";
    static final String CH_LINK = "aeronav_link";
    static final int NOTIF_ID = 42;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean alarmShown = false;
    private boolean hadLink = false;
    private long deadSinceMs = 0;
    // Notification RTL button: first tap arms it for 5 s ("Tap again to RTL"), second tap sends
    private long rtlConfirmUntil = 0;
    // Warning pop-up currently shown (key from the page, e.g. "batt20"), or null
    private String warnKey, warnTitle, warnText;
    private boolean warnConfirm;
    static Icon sPlane;
    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            long now = System.currentTimeMillis();
            boolean alive = Tele.lastRxMs > 0 && now - Tele.lastRxMs < 5000;
            if (alive) {
                LinkService.this.hadLink = true;
                LinkService.this.deadSinceMs = 0L;
                if (LinkService.this.alarmShown) {
                    LinkService.this.cancelAlarm();
                }
            } else if (LinkService.this.hadLink) {
                if (LinkService.this.deadSinceMs == 0) {
                    LinkService.this.deadSinceMs = now;
                }
                if (!LinkService.this.alarmShown) {
                    LinkService.this.showAlarm();
                }
                // Keep watching: the service used to stop itself 60 s after the link died,
                // so a link that came back later was no longer monitored. It now runs until
                // the app returns to the foreground (MainActivity.onStart stops it).
            }
            LinkService.this.nm().notify(42, LinkService.this.buildStatus(alive));
            // Android slows a hidden page's timers: keep a log download moving from here
            MainActivity a = MainActivity.instance;
            if (a != null) a.jsCall("window.bgTick&&bgTick()");
            LinkService.this.handler.postDelayed(this, 2000L);
        }
    };

    static class Tele {
        static volatile long lastRxMs = 0;
        static volatile boolean armed = false;
        static volatile int voltsMv = -1;
        static volatile int battPct = -1;
        static volatile int vehicles = 0;
        static volatile String linkType = "—";
        // Composed by the page (gcs.html _composeNotif) and sent via Android.setNotif once a second:
        // title, text, big text, chip, battery %, legs, progress, warn key, warn title, warn text (U+001F separated)
        static volatile String nRaw;
        static volatile long nMs;

        Tele() {
        }
    }

    @Override
    public IBinder onBind(Intent i) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && "com.aeronav.gcs.RTL".equals(intent.getAction())) {
            onRtl();
            return 2;
        }
        createChannels();
        Notification n = buildStatus(true);
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(42, n, 16);
        } else {
            startForeground(42, n);
        }
        this.alarmShown = false;
        this.hadLink = false;
        this.deadSinceMs = 0L;
        this.handler.removeCallbacks(this.tick);
        this.handler.post(this.tick);
        return 2;
    }

    @Override
    public void onDestroy() {
        this.handler.removeCallbacks(this.tick);
        cancelWarn();
        cancelAlarm();
        super.onDestroy();
    }

    private NotificationManager nm() {
        return (NotificationManager) getSystemService("notification");
    }

    private void createChannels() {
        NotificationChannel link = new NotificationChannel(CH_LINK, "Telemetry link", 2);
        link.setShowBadge(false);
        NotificationChannel alarm = new NotificationChannel(CH_ALARM, "Comms-lost alarm", 4);
        alarm.enableVibration(true);
        alarm.setVibrationPattern(new long[]{0, 300, 100, 300, 100, 600});
        nm().createNotificationChannel(link);
        nm().createNotificationChannel(alarm);
    }

    private PendingIntent contentIntent() {
        Intent i = new Intent(this, (Class<?>) MainActivity.class);
        i.setFlags(536870912);
        return PendingIntent.getActivity(this, 0, i, 201326592);
    }

    private Notification.Builder builder(String channel) {
        return new Notification.Builder(this, channel);
    }

    /** Live notification: the page's composed text when fresh, else the basic native summary. */
    private Notification buildStatus(boolean alive) {
        String[] f = alive ? jsFields() : null;
        if (f == null) {
            cancelWarn();
            return buildStatusOld(alive);
        }
        Notification.Builder b = builder(CH_LINK);
        b.setContentTitle(f[0]);
        b.setContentText(f[1]);
        b.setSmallIcon(planeIcon());
        b.setOngoing(true);
        b.setOnlyAlertOnce(true);
        b.setVisibility(Notification.VISIBILITY_PUBLIC);
        b.setShowWhen(false);
        b.setContentIntent(contentIntent());
        // A log downloading (0–1000): its own layout, which Android won't pin as a Live Update
        if (f.length >= 14 && toInt(f[13]) >= 0 && DlNotif.apply(this, b, f[0], f[1], f[2], toInt(f[13]))) {
            if (isArmed()) {
                b.addAction(rtlAction("RTL"));
            }
            b.addAction(openAction());
            updateWarn(f);
            return b.build();
        }
        if (f[2].length() > 0) {
            b.setStyle(new Notification.BigTextStyle().bigText(f[2]));
        }
        int batt;
        if (Build.VERSION.SDK_INT < 36 && (batt = toInt(f[4])) >= 0) {
            b.setProgress(100, batt, false);          // battery bar
        }
        if (isArmed()) {
            b.addAction(rtlAction("RTL"));
        }
        b.addAction(openAction());
        Bundle ex = new Bundle();
        ex.putBoolean("android.requestPromotedOngoing", true);   // Notification.EXTRA_REQUEST_PROMOTED_ONGOING
        b.addExtras(ex);
        if (Build.VERSION.SDK_INT >= 36) {
            Live.apply(b, f[3], toInt(f[5]), toInt(f[6]), planeIcon());
            // Android 17: height / speed / battery as metrics (AUTO missions keep the waypoint progress bar)
            if (Build.VERSION.SDK_INT >= 37 && toInt(f[5]) <= 0 && f.length >= 12) {
                Metrics.apply(b, f[10], toInt(f[11]));
            }
        }
        updateWarn(f);
        return b.build();
    }

    /** RTL is only offered while armed. The page's word first: it knows a gimbal's heartbeat from the aircraft's. */
    static boolean isArmed() {
        String[] f = jsFields();
        return f != null && f.length >= 13 ? "1".equals(f[12]) : Tele.armed;
    }

    static String[] jsFields() {
        String r = Tele.nRaw;
        if (r == null || System.currentTimeMillis() - Tele.nMs > 10000) {
            return null;
        }
        String[] f = r.split("\u001f", -1);
        return f.length >= 10 ? f : null;
    }

    static int toInt(String s) {
        try {
            return Integer.parseInt(s.trim());
        } catch (Exception e) {
            return -1;
        }
    }

    /** White plane silhouette for the status bar, drawn once at runtime (no drawable resource). */
    static Icon planeIcon() {
        if (sPlane != null) {
            return sPlane;
        }
        Bitmap bm = Bitmap.createBitmap(48, 48, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bm);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(0xFFFFFFFF);
        Path path = new Path();
        path.moveTo(24f, 3f);
        path.lineTo(41f, 45f);
        path.lineTo(24f, 35f);
        path.lineTo(7f, 45f);
        path.close();
        c.drawPath(path, p);
        sPlane = Icon.createWithBitmap(bm);
        return sPlane;
    }

    private Notification.Action rtlAction(String label) {
        Intent i = new Intent(this, LinkService.class);
        i.setAction("com.aeronav.gcs.RTL");
        PendingIntent pi = PendingIntent.getService(this, 7, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        if (System.currentTimeMillis() < this.rtlConfirmUntil) {
            label = "Tap again to RTL";
        }
        return new Notification.Action.Builder((Icon) null, label, pi).build();
    }

    private Notification.Action openAction() {
        return new Notification.Action.Builder((Icon) null, "Open", contentIntent()).build();
    }

    /** Heads-up warning (low battery, GPS lost, can't glide home) while the app is in the background. */
    private void updateWarn(String[] f) {
        String key = f[7];
        if (key.length() == 0) {
            cancelWarn();
            return;
        }
        boolean confirm = System.currentTimeMillis() < this.rtlConfirmUntil;
        if (!key.equals(this.warnKey)) {
            this.warnKey = key;
            this.warnTitle = f[8];
            this.warnText = f[9];
        } else if (this.warnConfirm == confirm) {
            return;
        }
        postWarn();
    }

    private void postWarn() {
        if (this.warnTitle == null) {
            return;
        }
        Notification.Builder b = builder(CH_ALARM);
        b.setContentTitle(this.warnTitle);
        b.setContentText(this.warnText);
        b.setStyle(new Notification.BigTextStyle().bigText(this.warnText));
        b.setSmallIcon(planeIcon());
        b.setOnlyAlertOnce(true);
        b.setAutoCancel(true);
        b.setVisibility(Notification.VISIBILITY_PUBLIC);
        b.setContentIntent(contentIntent());
        if (isArmed()) {
            b.addAction(rtlAction("RTL now"));
        }
        b.addAction(openAction());
        this.warnConfirm = System.currentTimeMillis() < this.rtlConfirmUntil;
        nm().notify(44, b.build());
    }

    private void cancelWarn() {
        if (this.warnKey == null) {
            return;
        }
        this.warnKey = null;
        this.warnTitle = null;
        nm().cancel(44);
    }

    /** RTL button: the second tap within 5 s asks the page to send RTL (so it is signed if signing is on). */
    private void onRtl() {
        long now = System.currentTimeMillis();
        if (!isArmed()) {
            this.rtlConfirmUntil = 0;                 // a button left over from before it disarmed
        } else if (now < this.rtlConfirmUntil) {
            this.rtlConfirmUntil = 0;
            MainActivity a = MainActivity.instance;
            if (a != null) {
                a.notifAction("rtl");
            }
        } else {
            this.rtlConfirmUntil = now + 5000;
        }
        long rx = Tele.lastRxMs;
        nm().notify(NOTIF_ID, buildStatus(rx > 0 && now - rx < 5000));
    }

    /** Android 16: status-bar chip text and mission progress bar (Live Update). Only called on API 36+. */
    static final class Live {
        static void apply(Notification.Builder b, String chip, int legs, int prog, Icon icon) {
            if (chip.length() > 0) {
                b.setShortCriticalText(chip);
            }
            if (legs <= 0) {
                return;
            }
            Notification.ProgressStyle ps = new Notification.ProgressStyle();
            for (int i = 0; i < legs; i++) {
                ps.addProgressSegment(new Notification.ProgressStyle.Segment(100).setColor(0xFF58A6FF));
            }
            ps.setProgress(prog);
            ps.setProgressTrackerIcon(icon);
            b.setStyle(ps);
        }
    }

    /** Android 17: up to three metrics (Notification.MetricStyle). Only called on API 37+.
     *  spec: entries joined by U+001E; each is label, kind (i|f), value, unit, semantic (0–4) joined by U+001D. */
    static final class Metrics {
        static boolean apply(Notification.Builder b, String spec, int critical) {
            try {
                Notification.MetricStyle ms = new Notification.MetricStyle();
                int n = 0;
                for (String e : spec.split("\u001e", -1)) {
                    if (n >= 3) break;
                    String[] p = e.split("\u001d", -1);
                    if (p.length < 5) continue;
                    CharSequence unit = p[3].length() > 0 ? p[3] : null;
                    Notification.Metric.MetricValue v = "f".equals(p[1])
                            ? new Notification.Metric.FixedFloat(Float.parseFloat(p[2]), unit, 1, 1)
                            : new Notification.Metric.FixedInt(Integer.parseInt(p[2]), unit);
                    int sem;
                    switch (Integer.parseInt(p[4])) {
                        case 1: sem = Notification.SEMANTIC_STYLE_INFO; break;
                        case 2: sem = Notification.SEMANTIC_STYLE_SAFE; break;
                        case 3: sem = Notification.SEMANTIC_STYLE_CAUTION; break;
                        case 4: sem = Notification.SEMANTIC_STYLE_DANGER; break;
                        default: sem = Notification.SEMANTIC_STYLE_UNSPECIFIED;
                    }
                    ms.addMetric(new Notification.Metric(v, p[0], sem));
                    n++;
                }
                if (n == 0) return false;
                if (critical >= 0 && critical < n) ms.setCriticalMetric(critical);
                b.setStyle(ms);
                return true;
            } catch (Throwable t) {
                Log.w("AeroNavLink", "MetricStyle failed", t);
                return false;
            }
        }
    }

    private Notification buildStatusOld(boolean alive) {
        StringBuilder sb = new StringBuilder(Tele.linkType);
        if (Tele.vehicles > 1) {
            sb.append(" · ").append(Tele.vehicles).append(" aircraft");
        }
        sb.append(Tele.armed ? " · ARMED" : " · Disarmed");
        if (Tele.voltsMv > 0) {
            sb.append(" · ").append(String.format(Locale.US, "%.1f V", Double.valueOf(Tele.voltsMv / 1000.0d)));
            if (Tele.battPct >= 0) {
                sb.append(" (").append(Tele.battPct).append("%)");
            }
        }
        return builder(CH_LINK).setContentTitle(alive ? "AeroNav link active" : "AeroNav — LINK DOWN").setContentText(sb.toString()).setSmallIcon(alive ? android.R.drawable.stat_sys_upload_done : android.R.drawable.stat_notify_error).setOngoing(true).setOnlyAlertOnce(true).setContentIntent(contentIntent()).build();
    }

    private void showAlarm() {
        this.alarmShown = true;
        Notification n = builder(CH_ALARM).setContentTitle("⚠ COMMUNICATIONS LOST").setContentText("Telemetry stopped while AeroNav was in the background — tap to open").setSmallIcon(android.R.drawable.stat_notify_error).setContentIntent(contentIntent()).setAutoCancel(true).build();
        nm().notify(43, n);
    }

    private void cancelAlarm() {
        this.alarmShown = false;
        nm().cancel(43);
    }
}
