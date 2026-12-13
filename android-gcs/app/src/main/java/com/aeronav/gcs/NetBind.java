package com.aeronav.gcs;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.util.Log;
import java.net.DatagramSocket;
import java.net.InetAddress;

/**
 * Sends the telemetry socket out of the network the aircraft is on (the one whose subnet holds the
 * aircraft's address), so a USB network device or mobile data becoming Android's default network
 * can't take the traffic. If nothing matches (e.g. the phone is the hotspot) the socket is left as it was.
 */
final class NetBind {
    private NetBind() {}

    static boolean bind(Context ctx, DatagramSocket s, String ip) {
        if (s == null || ip == null) return false;
        try {
            byte[] target = InetAddress.getByName(ip).getAddress();
            ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService("connectivity");
            if (cm == null) return false;
            for (Network n : cm.getAllNetworks()) {
                LinkProperties lp = cm.getLinkProperties(n);
                if (lp == null) continue;
                for (LinkAddress la : lp.getLinkAddresses()) {
                    if (same(la.getAddress().getAddress(), target, la.getPrefixLength())) {
                        n.bindSocket(s);
                        Log.d("AeroNavGCS", "UDP tied to the network that has " + ip);
                        return true;
                    }
                }
            }
            return false;
        } catch (Throwable t) {
            Log.w("AeroNavGCS", "UDP network tie failed", t);
            return false;
        }
    }

    /** Same subnet? Both IPv4 or both IPv6, prefix of at least 8 bits. */
    static boolean same(byte[] a, byte[] b, int prefix) {
        if (a.length != b.length || prefix < 8) return false;
        for (int i = 0; prefix > 0 && i < a.length; i++) {
            if (prefix < 8) return ((a[i] ^ b[i]) & ((0xFF << (8 - prefix)) & 0xFF)) == 0;
            if (a[i] != b[i]) return false;
            prefix -= 8;
        }
        return true;
    }
}
