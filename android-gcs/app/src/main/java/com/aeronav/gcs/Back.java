package com.aeronav.gcs;

import android.webkit.ValueCallback;
import android.webkit.WebView;

/**
 * Back gesture / button: the page steps back first (closes a dialog, the flight replay, a page or
 * the menu, via window.onBack()). Only when it has nothing to close does the app go to the background.
 */
final class Back implements ValueCallback<String> {
    final MainActivity act;

    Back(MainActivity act) { this.act = act; }

    void go() {
        WebView w = act.webView;
        if (w == null) { act.moveTaskToBack(true); return; }
        w.evaluateJavascript("(window.onBack&&window.onBack())?'1':'0'", this);
    }

    @Override
    public void onReceiveValue(String s) {
        if (s == null || !s.contains("1")) act.moveTaskToBack(true);
    }
}
