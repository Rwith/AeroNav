package com.aeronav.gcs;

import android.view.View;
import android.view.ViewTreeObserver;

/**
 * Holds Android's splash screen (navy, the AeroNav mark, the name: see Theme.AeroNav) until the
 * page has drawn its own matching loading screen (Android.splashDone), or 4 s at most. The page
 * then checks for an update and either shows it beside the logo or fades into the map.
 */
final class Splash implements ViewTreeObserver.OnPreDrawListener, Runnable {
    static Splash inst;
    boolean ready;
    final View view;

    Splash(View view) { this.view = view; }

    static void install(MainActivity a) {
        View content = a.findViewById(android.R.id.content);
        if (content == null) return;
        Splash s = new Splash(content);
        inst = s;
        content.getViewTreeObserver().addOnPreDrawListener(s);
        content.postDelayed(s, 4000);
    }

    static void done(MainActivity a) {
        Splash s = inst;
        if (s != null) a.runOnUiThread(s);
    }

    @Override
    public boolean onPreDraw() {
        if (!ready) return false;
        view.getViewTreeObserver().removeOnPreDrawListener(this);
        return true;
    }

    @Override
    public void run() {
        ready = true;
        view.invalidate();
    }
}
