package com.aeronav.gcs;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkRequest;

/**
 * Asks Android to keep Wi-Fi up while AeroNav is open even though a radio's Wi-Fi has no internet, and
 * reopens the telemetry socket as soon as Wi-Fi comes back.
 */
final class WifiHold extends ConnectivityManager.NetworkCallback {
    static WifiHold on;
    Network last;

    static void start(Context c) {
        if (on != null) return;
        try {
            WifiHold h = new WifiHold();
            NetworkRequest.Builder b = new NetworkRequest.Builder();
            b.addTransportType(1);          // Wi-Fi
            b.removeCapability(12);         // doesn't need internet
            ((ConnectivityManager) c.getSystemService("connectivity")).requestNetwork(b.build(), h);
            on = h;
        } catch (Throwable t) { }
    }

    static void stop(Context c) {
        WifiHold h = on;
        if (h == null) return;
        on = null;
        try {
            ((ConnectivityManager) c.getSystemService("connectivity")).unregisterNetworkCallback(h);
        } catch (Throwable t) { }
    }

    @Override
    public void onAvailable(Network n) {
        if (n.equals(last)) return;
        last = n;
        UdpLink.reopen();
    }
}
