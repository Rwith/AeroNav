package com.aeronav.gcs;

import android.util.Base64;
import android.util.Log;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetSocketAddress;
import java.net.SocketAddress;
import java.net.SocketTimeoutException;

/**
 * Receives telemetry over Wi-Fi. If nothing arrives for 4 s it opens a fresh socket: after Wi-Fi drops and
 * comes back the old one stays tied to a network that no longer exists, and would wait for ever.
 * There is one per startUdp(); an older one never touches the newer one's socket.
 */
final class UdpLink implements Runnable {
    static volatile UdpLink cur;
    static int beats;                       // heartbeats sent (see Bridge.sendBroadcast)
    final MainActivity a;
    DatagramSocket sock;
    volatile boolean again;                 // closed on purpose, to reopen at once
    boolean peer;

    UdpLink(MainActivity a) { this.a = a; }

    static void start(MainActivity a) {
        UdpLink l = new UdpLink(a);
        cur = l;
        a.exec.submit(l);
        WifiHold.start(a);
    }

    /** Wi-Fi has come back: don't wait for the silence, use the new network now. */
    static void reopen() {
        UdpLink l = cur;
        if (l == null) return;
        l.again = true;
        DatagramSocket s = l.sock;
        if (s != null) s.close();
    }

    static synchronized boolean claim(UdpLink l, DatagramSocket s) {
        if (cur != l) return false;
        l.a.udpSocket = s;
        return true;
    }

    @Override
    public void run() {
        byte[] buf = new byte[2048];
        while (cur == this) {
            try {
                if (open()) listen(buf);
            } catch (Throwable t) {
                if (cur == this && !again) {
                    Log.w("AeroNavGCS", "UDP error, reopening", t);
                    pause();
                }
            }
            again = false;
            if (sock != null) sock.close();
        }
    }

    static void pause() {
        try { Thread.sleep(1000L); } catch (InterruptedException e) { }
    }

    boolean open() throws Exception {
        a.subnetBcast = null;               // may be on a different network now
        a.peers.clear();
        peer = false;
        DatagramSocket s = new DatagramSocket((SocketAddress) null);
        sock = s;
        s.setReuseAddress(true);
        s.setBroadcast(true);
        s.bind(new InetSocketAddress(a.recvPort));
        s.setSoTimeout(2000);
        if (!claim(this, s)) return false;
        NetBind.bind(a, s, a.fcIp);         // keep it on the aircraft's network
        return true;
    }

    void listen(byte[] buf) throws Exception {
        int quiet = 0;
        while (cur == this) {
            DatagramPacket p = new DatagramPacket(buf, buf.length);
            try {
                sock.receive(p);
            } catch (SocketTimeoutException e) {
                quiet++;
                if (quiet >= 2) return;
                continue;
            }
            quiet = 0;
            got(p);
        }
    }

    void got(DatagramPacket p) {
        String ip = p.getAddress().getHostAddress();
        int port = p.getPort();
        // Only real vehicles become send targets
        if (a.feedLinkParser(p.getData(), 0, p.getLength())) {
            a.peers.add(new InetSocketAddress(p.getAddress(), port));
            if (!peer) {
                peer = true;
                NetBind.bind(a, sock, ip);
                a.fcIp = ip;
                a.sendPort = port;
                a.jsCall("window.onUdpStatus&&window.onUdpStatus(true,'" + ip + "'," + a.recvPort + "," + port + ")");
            }
        }
        a.jsCall("window.onUdpData&&window.onUdpData('" + Base64.encodeToString(p.getData(), 0, p.getLength(), 2) + "','" + ip + ":" + port + "')");
    }
}
