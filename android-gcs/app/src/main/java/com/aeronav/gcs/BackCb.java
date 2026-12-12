package com.aeronav.gcs;

import android.window.OnBackInvokedCallback;

/** Android 13+ back callback (kept separate so older Android never loads the interface). */
final class BackCb implements OnBackInvokedCallback {
    final Back back;

    BackCb(MainActivity act) { back = new Back(act); }

    @Override
    public void onBackInvoked() { back.go(); }
}
