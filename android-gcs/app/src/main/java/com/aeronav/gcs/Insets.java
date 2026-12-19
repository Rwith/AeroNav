package com.aeronav.gcs;

import android.view.DisplayCutout;
import android.view.View;
import android.view.WindowInsets;

/**
 * targetSdk 35+ draws edge to edge, under the camera cut-out. Passes the cut-out's safe insets
 * to the page in CSS px ("left,top,right,bottom") so overlays stay clear of it.
 */
final class Insets implements View.OnApplyWindowInsetsListener {
    final MainActivity act;

    Insets(MainActivity act) { this.act = act; }

    static int px(int v, float density) { return Math.round(v / density); }

    @Override
    public WindowInsets onApplyWindowInsets(View v, WindowInsets in) {
        int l = 0, t = 0, r = 0, b = 0;
        try {
            DisplayCutout c = in.getDisplayCutout();
            if (c != null) { l = c.getSafeInsetLeft(); t = c.getSafeInsetTop(); r = c.getSafeInsetRight(); b = c.getSafeInsetBottom(); }
            float d = v.getResources().getDisplayMetrics().density;
            String s = px(l, d) + "," + px(t, d) + "," + px(r, d) + "," + px(b, d);
            MainActivity.safeArea = s;
            act.jsCall("window.onSafeArea&&onSafeArea('" + s + "')");
        } catch (Throwable ignored) { }
        return v.onApplyWindowInsets(in);
    }
}
