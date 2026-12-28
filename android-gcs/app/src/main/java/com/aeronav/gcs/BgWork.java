package com.aeronav.gcs;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.PowerManager;

/** Log downloads with the app in the background: keeps the processor awake, and says when they're done. */
final class BgWork {
    static PowerManager.WakeLock wl;

    /** on: stay awake for up to 3 more minutes (the page renews it every minute). off: let go now. */
    static synchronized void hold(Context c, boolean on) {
        try {
            if (wl == null) {
                if (!on) return;
                wl = ((PowerManager) c.getSystemService("power")).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "aeronav:logdownload");
                wl.setReferenceCounted(false);
            }
            if (on) wl.acquire(180000L);
            else if (wl.isHeld()) wl.release();
        } catch (Throwable ignored) { }
    }

    /** Posts the "downloaded" / "didn't finish" notification; an empty title removes it. */
    static void tell(Context c, String title, String text) {
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService("notification");
            if (title.length() == 0) { nm.cancel(45); return; }
            nm.createNotificationChannel(new NotificationChannel("aeronav_logs", "Log downloads", NotificationManager.IMPORTANCE_DEFAULT));
            Intent i = new Intent(c, MainActivity.class);
            i.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent pi = PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            Notification.Builder b = new Notification.Builder(c, "aeronav_logs");
            b.setContentTitle(title);
            b.setContentText(text);
            b.setStyle(new Notification.BigTextStyle().bigText(text));
            b.setSmallIcon(LinkService.planeIcon());
            b.setAutoCancel(true);
            b.setContentIntent(pi);
            nm.notify(45, b.build());
        } catch (Throwable ignored) { }
    }
}
