package com.aeronav.gcs;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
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

        Tele() {
        }
    }

    @Override
    public IBinder onBind(Intent i) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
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

    private Notification buildStatus(boolean alive) {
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
