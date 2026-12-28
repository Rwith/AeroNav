package com.aeronav.gcs;

import android.util.Base64;
import android.util.Log;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;

/**
 * Sends one packet to the antenna tracker: its own socket (so it works with USB telemetry too),
 * broadcast allowed, tied to the network the tracker is on (NetBind). host "bcast" = everyone on
 * this Wi-Fi.
 */
final class TrackerOut implements Runnable {
    static DatagramSocket sock;
    static String boundFor;
    final MainActivity a;
    final String host;
    final int port;
    final String b64;

    TrackerOut(MainActivity a, String host, int port, String b64) {
        this.a = a; this.host = host; this.port = port; this.b64 = b64;
    }

    @Override
    public void run() {
        try {
            byte[] data = Base64.decode(b64, Base64.NO_WRAP);
            DatagramSocket s = sock;
            if (s == null || s.isClosed()) {
                s = new DatagramSocket();
                s.setBroadcast(true);
                sock = s;
                boundFor = null;
            }
            InetAddress addr;
            if ("bcast".equals(host)) {
                addr = a.subnetBroadcast();
                if (addr == null) addr = InetAddress.getByName("255.255.255.255");
            } else {
                addr = InetAddress.getByName(host);
            }
            String key = addr.getHostAddress();
            if (!key.equals(boundFor)) {
                NetBind.bind(a, s, key);
                boundFor = key;
            }
            s.send(new DatagramPacket(data, data.length, addr, port));
        } catch (Throwable t) {
            Log.w("AeroNavGCS", "tracker send failed", t);
        }
    }
}
