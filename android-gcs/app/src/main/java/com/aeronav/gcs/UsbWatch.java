package com.aeronav.gcs;

import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbManager;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.util.Log;

/**
 * Keeps telemetry going whatever the USB lead does. If USB has carried an aircraft and goes quiet, Wi-Fi is
 * opened again (and commands go to both); if the port fails with the device still plugged in, it's reopened.
 */
final class UsbWatch implements Runnable {
    static final long QUIET_MS = 5000;
    static final Handler h = new Handler(Looper.getMainLooper());
    static byte[] tail = new byte[0];       // the unfinished message at the end of the last read
    static byte[] out = new byte[16384];    // for the page: a few big calls, not one per 64-byte packet
    static int n;
    static boolean queued;
    static volatile long heardAt;           // last aircraft heartbeat over USB
    static volatile boolean quiet;          // it had an aircraft, and has gone silent
    static boolean noAsk;
    static int askedId = -1;
    static long askedAt;
    static int skip, wait = 1;

    final MainActivity a;
    final boolean flush;

    UsbWatch(MainActivity a, boolean flush) {
        this.a = a;
        this.flush = flush;
    }

    static void start(MainActivity a) {
        quiet = false;
        h.postDelayed(new UsbWatch(a, false), 2000L);
    }

    /** From the USB read thread. */
    static synchronized void data(MainActivity a, byte[] d, int off, int len) {
        byte[] j = new byte[tail.length + len];
        System.arraycopy(tail, 0, j, 0, tail.length);
        System.arraycopy(d, off, j, tail.length, len);
        int t = unfinished(j);
        tail = new byte[j.length - t];
        System.arraycopy(j, t, tail, 0, tail.length);
        if (a.feedLinkParser(j, 0, j.length)) {
            heardAt = System.currentTimeMillis();
            quiet = false;
            wait = 1;
            a.promoteUsb();
        }
        if (!a.usbActive) return;           // not an aircraft (yet): the page needn't see it
        if (n + len > out.length) send(a);
        if (len > out.length) return;
        System.arraycopy(d, off, out, n, len);
        n += len;
        if (!queued) {
            queued = true;
            h.postDelayed(new UsbWatch(a, true), 40L);
        }
    }

    static synchronized void send(MainActivity a) {
        queued = false;
        if (n == 0) return;
        String b64 = Base64.encodeToString(out, 0, n, 2);
        n = 0;
        a.jsCall("window.onUdpData&&window.onUdpData('" + b64 + "','usb')");
    }

    /** Where the last, incomplete MAVLink message starts, or the length if there isn't one. */
    static int unfinished(byte[] b) {
        int i = 0;
        while (i < b.length) {
            int m = b[i] & 255;
            if (m != 0xFD && m != 0xFE) {
                i++;
                continue;
            }
            if (i + 3 > b.length) return i;
            int len = (b[i + 1] & 255) + 8;
            if (m == 0xFD) {
                len += 4;
                if ((b[i + 2] & 1) != 0) len += 13;     // signed
            }
            if (i + len > b.length) return i;
            i += len;
        }
        return b.length;
    }

    /** USB has gone quiet: a command goes out over it as well as Wi-Fi, in case it still gets through. */
    static void both(MainActivity a, byte[] d) {
        if (quiet && !a.usbActive && a.usbLink != null) a.usbLink.send(d);
    }

    /** One permission question per device: Android reports the same plug-in twice. */
    static boolean mayAsk(UsbDevice d) {
        long now = System.currentTimeMillis();
        if (noAsk || (d.getDeviceId() == askedId && now - askedAt < 10000L)) return false;
        askedId = d.getDeviceId();
        askedAt = now;
        return true;
    }

    /** A radio plugged in as a joystick: its sticks and switches must not press buttons on the screen. */
    static boolean stick(int source) {
        return (source & 0x01000010) == 0x01000010;
    }

    @Override
    public void run() {
        if (flush) {
            send(a);
            return;
        }
        if (MainActivity.instance != a) return;
        try {
            tick();
        } catch (Throwable t) {
            Log.w("AeroNavUsb", "USB watch: " + t);
        }
        h.postDelayed(this, 2000L);
    }

    private void tick() {
        if (a.usbActive) {
            if (System.currentTimeMillis() - heardAt < QUIET_MS) return;
            quiet = true;
            a.usbActive = false;
            a.jsCall("window.addLog&&window.addLog('Nothing from the aircraft over USB: listening on Wi-Fi too',4)");
            a.startUdp();
            return;
        }
        if (a.usbLink == null || a.usbLink.isConnected()) return;
        if (++skip < wait) return;
        skip = 0;
        UsbManager um = (UsbManager) a.getSystemService("usb");
        for (UsbDevice d : um.getDeviceList().values()) {
            if (!um.hasPermission(d)) continue;
            if (wait < 16) wait *= 2;       // 2, 4, 8, 16, then every 32 seconds
            noAsk = true;
            try {
                a.usbLink.tryConnect();
            } finally {
                noAsk = false;
            }
            return;
        }
        wait = 1;
    }
}
