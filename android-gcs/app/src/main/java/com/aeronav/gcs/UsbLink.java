package com.aeronav.gcs;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import com.hoho.android.usbserial.driver.CdcAcmSerialDriver;
import com.hoho.android.usbserial.driver.Ch34xSerialDriver;
import com.hoho.android.usbserial.driver.Cp21xxSerialDriver;
import com.hoho.android.usbserial.driver.FtdiSerialDriver;
import com.hoho.android.usbserial.driver.ProlificSerialDriver;
import com.hoho.android.usbserial.driver.SerialTimeoutException;
import com.hoho.android.usbserial.driver.UsbSerialDriver;
import com.hoho.android.usbserial.driver.UsbSerialPort;
import com.hoho.android.usbserial.driver.UsbSerialProber;
import com.hoho.android.usbserial.util.SerialInputOutputManager;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class UsbLink {
    private static final String ACTION_USB_PERMISSION = "com.aeronav.gcs.USB_PERMISSION";
    private static final int DEFAULT_BAUD = 57600;
    private static final String TAG = "AeroNavUsb";
    private volatile String connDesc;
    private volatile CrsfCodec crsf;
    private volatile boolean crsfAnnounced;
    private final Context ctx;
    private SerialInputOutputManager ioManager;
    private final Listener listener;
    private BroadcastReceiver permissionReceiver;
    private volatile UsbSerialPort port;
    private int slow;
    private final UsbManager usbManager;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService ioExec = Executors.newSingleThreadExecutor();
    private int baud = DEFAULT_BAUD;

    public interface Listener {
        void onUsbData(byte[] bArr, int i, int i2);

        void onUsbStatus(boolean z, String str);
    }

    public UsbLink(Context ctx, Listener listener) {
        this.ctx = ctx.getApplicationContext();
        this.usbManager = (UsbManager) this.ctx.getSystemService("usb");
        this.listener = listener;
    }

    public boolean isConnected() {
        return this.port != null;
    }

    public void setBaud(int baud) {
        this.baud = baud;
        UsbSerialPort p = this.port;
        if (p != null) {
            try {
                p.setParameters(baud, 8, 1, 0);
            } catch (IOException e) {
                Log.w(TAG, "setParameters failed: " + e.getMessage());
            }
        }
    }

    public synchronized void tryConnect() {
        if (this.port != null) {
            return;
        }
        List<UsbSerialDriver> drivers = UsbSerialProber.getDefaultProber().findAllDrivers(this.usbManager);
        dropAv(drivers);
        if (drivers.isEmpty()) {
            Log.d(TAG, "no USB serial devices present");
            return;
        }
        UsbSerialDriver best = pickBest(drivers);
        UsbDevice dev = best.getDevice();
        Log.d(TAG, "candidate device: " + describe(best));
        if (!this.usbManager.hasPermission(dev)) {
            requestPermission(dev);
        } else {
            openAndStart(best);
        }
    }

    /**
     * Video receivers, capture cards and goggles can have a serial interface too: never treat a
     * device with a video (class 14) or audio (class 1) interface as a telemetry radio.
     */
    static void dropAv(List<UsbSerialDriver> drivers) {
        java.util.Iterator<UsbSerialDriver> it = drivers.iterator();
        while (it.hasNext()) {
            UsbDevice d = it.next().getDevice();
            for (int i = 0; i < d.getInterfaceCount(); i++) {
                int c = d.getInterface(i).getInterfaceClass();
                if (c == 14 || c == 1) {
                    it.remove();
                    Log.d(TAG, "skipping a video/audio USB device (not a telemetry radio)");
                    break;
                }
            }
        }
    }

    public void onDeviceAttached(UsbDevice dev) {
        Log.d(TAG, "USB attached: vid=" + dev.getVendorId() + " pid=" + dev.getProductId());
        tryConnect();
    }

    public synchronized void onDeviceDetached(UsbDevice dev) {
        if (this.port == null) {
            return;
        }
        UsbDevice ours = this.port.getDriver().getDevice();
        if (ours.getDeviceId() == dev.getDeviceId()) {
            Log.d(TAG, "our USB device detached - closing");
            shutdown(true);
        }
    }

    public void send(byte[] data) {
        final UsbSerialPort p = this.port;
        if (p == null) {
            return;
        }
        CrsfCodec c = this.crsf;
        final byte[] out = c != null ? c.transmit(data) : data;
        this.ioExec.submit(() -> {
            if (this.port != p) return;           // it was meant for a connection that has gone
            try {
                p.write(out, 1000);
                this.slow = 0;
            } catch (SerialTimeoutException e) {
                Log.w(TAG, "USB write too slow: " + e.getMessage());
                if (++this.slow >= 3) failed(p);  // one busy moment isn't a lost link
            } catch (IOException e) {
                Log.w(TAG, "USB write failed: " + e.getMessage());
                failed(p);
            }
        });
    }

    /** Closes the link only if it's still the one that failed: an old one's error can arrive late. */
    synchronized void failed(UsbSerialPort p) {
        if (p != null && this.port == p) shutdown(true);
    }

    public synchronized void shutdown(boolean notify) {
        boolean wasOpen = this.port != null;
        if (this.ioManager != null) {
            this.ioManager.stop();
            this.ioManager = null;
        }
        if (this.port != null) {
            try {
                this.port.close();
            } catch (Exception e) {
            }
            this.port = null;
        }
        this.crsf = null;
        this.crsfAnnounced = false;
        if (this.permissionReceiver != null) {
            try {
                this.ctx.unregisterReceiver(this.permissionReceiver);
            } catch (Exception e2) {
            }
            this.permissionReceiver = null;
        }
        if (notify && wasOpen) {
            this.main.post(() -> this.listener.onUsbStatus(false, null));
        }
    }

    public void release() {
        shutdown(false);
        this.ioExec.shutdownNow();
    }

    private void openAndStart(UsbSerialDriver driver) {
        UsbDeviceConnection conn = this.usbManager.openDevice(driver.getDevice());
        if (conn == null) {
            Log.w(TAG, "openDevice returned null - permission may have been revoked");
            return;
        }
        UsbSerialPort p = driver.getPorts().get(0);
        try {
            p.open(conn);
            p.setParameters(this.baud, 8, 1, 0);
            try {
                p.setDTR(true);
                p.setRTS(true);
            } catch (Exception e) {
            }
            this.port = p;
            this.slow = 0;
            this.crsf = new CrsfCodec();
            this.crsfAnnounced = false;
            this.connDesc = describe(driver);
            this.ioManager = new SerialInputOutputManager(p, new SerialInputOutputManager.Listener() {
                @Override
                public void onNewData(byte[] data) {
                    CrsfCodec c = UsbLink.this.crsf;
                    if (c == null) {
                        UsbLink.this.listener.onUsbData(data, 0, data.length);
                        return;
                    }
                    c.receive(data, 0, data.length, UsbLink.this.listener::onUsbData);
                    if (c.isCrsf() && !UsbLink.this.crsfAnnounced) {
                        UsbLink.this.crsfAnnounced = true;
                        final String d = UsbLink.this.connDesc + " · TBS Crossfire (CRSF/MAVLink)";
                        Log.d(UsbLink.TAG, "CRSF MAVLink stream detected on " + UsbLink.this.connDesc);
                        UsbLink.this.main.post(() -> UsbLink.this.listener.onUsbStatus(true, d));
                    }
                }

                @Override
                public void onRunError(Exception e) {
                    Log.w(UsbLink.TAG, "USB read pump error: " + e.getMessage());
                    UsbLink.this.failed(p);
                }
            });
            this.ioManager.start();
            final String desc = this.connDesc;
            Log.d(TAG, "USB serial connected: " + desc);
            this.main.post(() -> this.listener.onUsbStatus(true, desc));
        } catch (IOException e2) {
            Log.e(TAG, "USB port open failed: " + e2.getMessage());
            try {
                p.close();
            } catch (Exception e3) {
            }
        }
    }

    private void requestPermission(UsbDevice dev) {
        if (!UsbWatch.mayAsk(dev)) return;
        if (this.permissionReceiver == null) {
            this.permissionReceiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context c, Intent intent) {
                    if (UsbLink.ACTION_USB_PERMISSION.equals(intent.getAction())) {
                        UsbDevice d = (UsbDevice) intent.getParcelableExtra("device");
                        boolean granted = intent.getBooleanExtra("permission", false);
                        Log.d(UsbLink.TAG, "permission result: granted=" + granted + " dev=" + d);
                        if (!granted || d == null) {
                            return;
                        }
                        UsbLink.this.tryConnect();
                    }
                }
            };
            IntentFilter f = new IntentFilter(ACTION_USB_PERMISSION);
            if (Build.VERSION.SDK_INT >= 33) {
                this.ctx.registerReceiver(this.permissionReceiver, f, 4);
            } else {
                this.ctx.registerReceiver(this.permissionReceiver, f);
            }
        }
        int flags = Build.VERSION.SDK_INT >= 31 ? 134217728 | 33554432 : 134217728;
        Intent intent = new Intent(ACTION_USB_PERMISSION);
        intent.setPackage(this.ctx.getPackageName());
        PendingIntent pi = PendingIntent.getBroadcast(this.ctx, 0, intent, flags);
        this.usbManager.requestPermission(dev, pi);
    }

    static UsbSerialDriver pickBest(List<UsbSerialDriver> drivers) {
        List<UsbSerialDriver> sorted = new ArrayList<>(drivers);
        Collections.sort(sorted, new Comparator<UsbSerialDriver>() {
            @Override
            public int compare(UsbSerialDriver a, UsbSerialDriver b) {
                int ra = UsbLink.rank(a);
                int rb = UsbLink.rank(b);
                if (ra != rb) {
                    return Integer.compare(ra, rb);
                }
                int va = UsbLink.vendorBias(a);
                int vb = UsbLink.vendorBias(b);
                return va != vb ? Integer.compare(va, vb) : Integer.compare(a.getDevice().getDeviceId(), b.getDevice().getDeviceId());
            }
        });
        return sorted.get(0);
    }

    private static int rank(UsbSerialDriver d) {
        Class<?> c = d.getClass();
        if (c == CdcAcmSerialDriver.class) {
            return 0;
        }
        if (c == Cp21xxSerialDriver.class) {
            return 1;
        }
        if (c == Ch34xSerialDriver.class) {
            return 2;
        }
        if (c == FtdiSerialDriver.class) {
            return 3;
        }
        return c == ProlificSerialDriver.class ? 4 : 9;
    }

    private static int vendorBias(UsbSerialDriver d) {
        int vid = d.getDevice().getVendorId();
        switch (vid) {
            case 1155:
                break;
            case 4617:
                break;
            case 9900:
                break;
            case 11694:
                break;
        }
        return 0;
    }

    private static String describe(UsbSerialDriver d) {
        UsbDevice dev = d.getDevice();
        return String.format("%s vid=0x%04X pid=0x%04X", d.getClass().getSimpleName(), Integer.valueOf(dev.getVendorId()), Integer.valueOf(dev.getProductId()));
    }
}
