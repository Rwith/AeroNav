package com.aeronav.gcs;

import android.app.Notification;
import android.content.Context;
import android.content.res.Resources;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.widget.RemoteViews;

/**
 * The "Downloading log" notification: a gradient trail behind an arrow that points the way it's going.
 * ProgressStyle can only do solid colours, so this is a custom layout (and so isn't pinned as a Live Update).
 * An app can't ask how wide its notification is, so the layout positions the arrow by share of the width
 * and only the trail stretches. The arrow is always 17dp.
 */
final class DlNotif {
    static final int[] TRAIL = {0x1A3D7BFF, 0x993D7BFF, 0xFF6EA8FF, 0xFFB9F6FF};
    static final float[] STOPS = {0f, 0.45f, 0.82f, 1f};
    static Bitmap arrow;

    /** done: 0 to 1000. False if the custom view couldn't be made; the caller then uses the plain one. */
    static boolean apply(Context c, Notification.Builder b, String title, String text, String big, int done) {
        try {
            int nl = big.indexOf('\n');
            String more = nl < 0 ? "" : big.substring(nl + 1);
            RemoteViews s = views(c, "notif_dl_small", title, done);
            RemoteViews l = views(c, "notif_dl_big", title, done);
            l.setTextViewText(id(c, "id", "dl_text"), text);
            if (more.length() > 0) {
                l.setTextViewText(id(c, "id", "dl_more"), more);
                l.setViewVisibility(id(c, "id", "dl_more"), 0);
            }
            b.setCustomContentView(s);
            b.setCustomBigContentView(l);
            b.setStyle(new Notification.DecoratedCustomViewStyle());
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    /** About how wide the bar is, in dp: sets the trail's resolution, and when the arrow leaves the start. */
    static int width(Context c) {
        return c.getResources().getConfiguration().smallestScreenWidthDp >= 600 ? 480 : 310;
    }

    static int id(Context c, String type, String name) {
        int i = c.getResources().getIdentifier(name, type, c.getPackageName());
        if (i == 0) throw new Resources.NotFoundException(name);
        return i;
    }

    static RemoteViews views(Context c, String layout, String title, int done) {
        if (done < 0) done = 0;
        if (done > 1000) done = 1000;
        float dp = c.getResources().getDisplayMetrics().density;
        RemoteViews v = new RemoteViews(c.getPackageName(), id(c, "layout", layout));
        v.setTextViewText(id(c, "id", "dl_title"), title);
        if (done <= 17000 / width(c)) {      // under 17dp along: the arrow waits at the start, so all of it shows
            v.setViewVisibility(id(c, "id", "dl_track"), 0);
            v.setViewVisibility(id(c, "id", "dl_start"), 0);
            v.setViewVisibility(id(c, "id", "dl_rest_row"), 8);
            v.setViewVisibility(id(c, "id", "dl_done_row"), 8);
            v.setImageViewBitmap(id(c, "id", "dl_start_arrow"), arrow(dp));
            return v;
        }
        // One child of weight 1: its share of the row is 1 / weightSum
        v.setFloat(id(c, "id", "dl_done_row"), "setWeightSum", 1000f / done);
        if (done == 1000) {
            v.setViewVisibility(id(c, "id", "dl_rest_row"), 8);
        } else {
            v.setFloat(id(c, "id", "dl_rest_row"), "setWeightSum", 1000f / (1000 - done));
        }
        v.setImageViewBitmap(id(c, "id", "dl_trail"), trail(dp, done, width(c)));
        v.setImageViewBitmap(id(c, "id", "dl_arrow"), arrow(dp));
        return v;
    }

    /** From the start of the bar to just inside the arrow's tail: faint to bright, round at the start. */
    static Bitmap trail(float dp, int done, int width) {
        int w = Math.max(1, Math.round((width * done / 1000f - 12.5f) * dp));
        int h = Math.max(1, Math.round(6 * dp));
        Bitmap bm = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setShader(new LinearGradient(0f, 0f, w, 0f, TRAIL, STOPS, Shader.TileMode.CLAMP));
        float r = h / 2f;
        new Canvas(bm).drawRoundRect(new RectF(0f, 0f, w + h, h), r, r, p);
        return bm;
    }

    /** The app's nav arrow turned to point right, 17dp long. White: the layout tints it for the theme. */
    static Bitmap arrow(float dp) {
        if (arrow != null) return arrow;
        float k = 17f * dp / 42f;            // the arrow is 42 long and 34 wide
        Bitmap bm = Bitmap.createBitmap(Math.round(42 * k), Math.max(1, Math.round(14 * dp)), Bitmap.Config.ARGB_8888);
        float m = bm.getHeight() / 2f;
        Path a = new Path();
        a.moveTo(42 * k, m);
        a.lineTo(0f, m + 17 * k);
        a.lineTo(10 * k, m);
        a.lineTo(0f, m - 17 * k);
        a.close();
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(0xFFFFFFFF);
        new Canvas(bm).drawPath(a, p);
        arrow = bm;
        return bm;
    }
}
