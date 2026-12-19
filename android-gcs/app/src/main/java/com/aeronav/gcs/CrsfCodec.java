package com.aeronav.gcs;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;

final class CrsfCodec {
    private static final int ADDR_FLIGHT_CONTROLLER = 200;
    private static final int CRSF_SYNC = 200;
    private static final int DETECT_LIMIT = 256;
    private static final int FRAMETYPE_ATTITUDE = 30;
    private static final int FRAMETYPE_BATTERY = 8;
    private static final int FRAMETYPE_FLIGHT_MODE = 33;
    private static final int FRAMETYPE_GPS = 2;
    private static final int FRAMETYPE_MAVLINK_ENVELOPE = 170;
    private static final int FRAMETYPE_VARIO = 7;
    private static final long HB_INTERVAL_MS = 1000;
    private static final int MAV_AUTOPILOT_ARDUPILOT = 3;
    private static final int MAV_STATE_ACTIVE = 4;
    private static final int MAV_TYPE_FIXED_WING = 1;
    private static final int MAX_FRAME_SIZE = 62;
    private static final int MAX_MAV_CHUNK = 58;
    private static final int MAX_MODE_LEN = 16;
    private static final int MAX_PACKET = 64;
    private static final int MODE_SENTINEL = 1;
    private static final int STATUSTEXT_SEVERITY_INFO = 6;
    private static final int SYN_COMPID = 1;
    private static final int SYN_SYSID = 1;
    private volatile Mode mode = Mode.UNKNOWN;
    private byte[] buf = new byte[1024];
    private int len = 0;
    private boolean sawEnvelope = false;
    private boolean synthesized = false;
    private final long startMs = System.currentTimeMillis();
    private long lastHbMs = 0;
    private int mavSeq = 0;
    private float climbMs = 0.0f;
    private String lastMode = null;

    private enum Mode {
        UNKNOWN,
        RAW,
        CRSF
    }

    interface Out {
        void emit(byte[] bArr, int i, int i2);
    }

    CrsfCodec() {
    }

    boolean isCrsf() {
        return this.mode == Mode.CRSF;
    }

    boolean isCrsfTelemetry() {
        return this.synthesized && !this.sawEnvelope;
    }

    void receive(byte[] data, int off, int n, Out out) {
        if (this.mode == Mode.RAW) {
            out.emit(data, off, n);
            return;
        }
        append(data, off, n);
        if (this.mode == Mode.UNKNOWN) {
            int frameAt = findValidFrame();
            if (frameAt >= 0) {
                this.mode = Mode.CRSF;
                if (frameAt > 0) {
                    drop(frameAt);
                }
            } else if (this.len >= 256) {
                this.mode = Mode.RAW;
            }
        }
        if (this.mode == Mode.CRSF) {
            parseCrsf(out);
        } else if (this.mode == Mode.RAW && this.len > 0) {
            out.emit(this.buf, 0, this.len);
            this.len = 0;
        }
    }

    private void parseCrsf(Out out) {
        int i = 0;
        while (i + 2 <= this.len) {
            if (isAddress(this.buf[i] & 0xFF)) {
                int frameSize = this.buf[i + 1] & 0xFF;
                if (frameSize < 2 || frameSize > MAX_FRAME_SIZE) {
                    i++;
                } else {
                    int total = frameSize + 2;
                    if (i + total > this.len) {
                        break;
                    }
                    int type = this.buf[i + 2] & 0xFF;
                    int crc = this.buf[(i + total) - 1] & 0xFF;
                    if (crc8(this.buf, i + 2, frameSize - 1) != crc) {
                        i++;
                    } else {
                        if (type == FRAMETYPE_MAVLINK_ENVELOPE && frameSize >= 4) {
                            this.sawEnvelope = true;
                            int count = this.buf[i + 4] & 0xFF;
                            int dataStart = i + 5;
                            int dataMax = ((i + total) - 1) - dataStart;
                            int emit = Math.min(count, Math.max(dataMax, 0));
                            if (emit > 0) {
                                out.emit(this.buf, dataStart, emit);
                            }
                        } else if (!this.sawEnvelope) {
                            decodeTelemetry(type, i + 3, frameSize - 2, out);
                        }
                        i += total;
                    }
                }
            } else {
                i++;
            }
        }
        if (i > 0) {
            drop(i);
        }
    }

    byte[] transmit(byte[] mav) {
        if (this.mode != Mode.CRSF || mav == null || mav.length == 0) {
            return mav;
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream(mav.length + 16);
        int pos = 0;
        while (pos < mav.length) {
            int count = Math.min(MAX_MAV_CHUNK, mav.length - pos);
            int frameSize = count + 4;
            byte[] f = new byte[frameSize + 2];
            f[0] = -56;
            f[1] = (byte) frameSize;
            f[2] = -86;
            f[3] = -56;
            f[4] = (byte) count;
            System.arraycopy(mav, pos, f, 5, count);
            f[frameSize + 1] = (byte) crc8(f, 2, frameSize - 1);
            out.write(f, 0, f.length);
            pos += count;
        }
        return out.toByteArray();
    }

    private void decodeTelemetry(int type, int off, int payLen, Out out) {
        switch (type) {
            case 2:
                if (payLen >= 15) {
                    gps(off, out);
                    break;
                }
                break;
            case 7:
                if (payLen >= 2) {
                    this.climbMs = beI16(off) / 100.0f;
                    break;
                }
                break;
            case 8:
                if (payLen >= 8) {
                    battery(off, out);
                    break;
                }
                break;
            case 30:
                if (payLen >= 6) {
                    attitude(off, out);
                    break;
                }
                break;
            case 33:
                if (payLen >= 1) {
                    flightMode(off, payLen, out);
                    break;
                }
                break;
        }
    }

    private void gps(int o, Out out) {
        int latE7 = beI32(o);
        int lonE7 = beI32(o + 4);
        int gsRaw = beU16(o + 8);
        int hdgCd = beU16(o + 10);
        int altM = beU16(o + 12) + -1000;
        int sats = this.buf[o + 14] & 0xFF;
        heartbeat(out);
        int fixType = 1;
        boolean hasFix = (latE7 == 0 && lonE7 == 0) ? false : true;
        if (hasFix) {
            fixType = sats >= 6 ? 3 : 2;
        } else if (sats <= 0) {
            fixType = 0;
        }
        int velCms = Math.round((gsRaw * 100.0f) / 36.0f);
        int altMm = altM * 1000;
        ByteBuffer g = mav(30);
        boolean hasFix2 = hasFix;
        g.putLong(0L);
        g.putInt(latE7);
        g.putInt(lonE7);
        g.putInt(altMm);
        g.putShort((short) -1);
        g.putShort((short) -1);
        g.putShort((short) clampU16(velCms));
        g.putShort((short) hdgCd);
        g.put((byte) fixType);
        g.put((byte) sats);
        emit(out, 24, g);
        float gsMs = gsRaw / 36.0f;
        ByteBuffer h = mav(20);
        h.putFloat(gsMs);
        h.putFloat(gsMs);
        h.putFloat(altM);
        h.putFloat(this.climbMs);
        h.putShort((short) (hdgCd / 100));
        h.putShort((short) 0);
        emit(out, 74, h);
        if (hasFix2) {
            ByteBuffer p = mav(28);
            p.putInt(bootMs());
            p.putInt(latE7);
            p.putInt(lonE7);
            p.putInt(altMm);
            p.putInt(altMm);
            p.putShort((short) 0);
            p.putShort((short) 0);
            p.putShort((short) 0);
            p.putShort((short) clampU16(hdgCd));
            emit(out, 33, p);
        }
    }

    private void battery(int o, Out out) {
        int voltDv = beU16(o);
        int currDa = beU16(o + 2);
        int rem = this.buf[o + 7] & 0xFF;
        heartbeat(out);
        ByteBuffer s = mav(31);
        s.putInt(0);
        s.putInt(0);
        s.putInt(0);
        s.putShort((short) 0);
        s.putShort((short) clampU16(voltDv * 100));
        s.putShort((short) (currDa * 10));
        s.putShort((short) 0);
        s.putShort((short) 0);
        s.putShort((short) 0);
        s.putShort((short) 0);
        s.putShort((short) 0);
        s.putShort((short) 0);
        s.put((byte) Math.min(rem, 100));
        emit(out, 1, s);
    }

    private void attitude(int o, Out out) {
        float pitch = beI16(o) / 10000.0f;
        float roll = beI16(o + 2) / 10000.0f;
        float yaw = beI16(o + 4) / 10000.0f;
        heartbeat(out);
        ByteBuffer a = mav(28);
        a.putInt(bootMs());
        a.putFloat(roll);
        a.putFloat(pitch);
        a.putFloat(yaw);
        a.putFloat(0.0f);
        a.putFloat(0.0f);
        a.putFloat(0.0f);
        emit(out, 30, a);
    }

    private void flightMode(int o, int payLen, Out out) {
        int end = o;
        int limit = o + payLen;
        while (end < limit && this.buf[end] != 0) {
            end++;
        }
        String mode = new String(this.buf, o, end - o, StandardCharsets.US_ASCII).trim();
        heartbeat(out);
        if (mode.isEmpty() || mode.equals(this.lastMode)) {
            return;
        }
        this.lastMode = mode;
        byte[] m = mode.getBytes(StandardCharsets.US_ASCII);
        int n = Math.min(m.length, 16);
        ByteBuffer t = mav(n + 2);
        t.put((byte) 6);
        t.put((byte) 1);
        t.put(m, 0, n);
        emit(out, 253, t);
    }

    private void heartbeat(Out out) {
        long now = System.currentTimeMillis();
        if (!this.synthesized || now - this.lastHbMs >= HB_INTERVAL_MS) {
            this.lastHbMs = now;
            this.synthesized = true;
            ByteBuffer hb = mav(9);
            hb.putInt(0);
            hb.put((byte) 1);
            hb.put((byte) 3);
            hb.put((byte) 0);
            hb.put((byte) 4);
            hb.put((byte) 3);
            emit(out, 0, hb);
        }
    }

    private static ByteBuffer mav(int size) {
        return ByteBuffer.allocate(size).order(ByteOrder.LITTLE_ENDIAN);
    }

    private void emit(Out out, int msgId, ByteBuffer payload) {
        byte[] p = payload.array();
        int n = p.length;
        byte[] f = new byte[n + 8];
        f[0] = -2;
        f[1] = (byte) n;
        int i = this.mavSeq;
        this.mavSeq = i + 1;
        f[2] = (byte) (i & 255);
        f[3] = 1;
        f[4] = 1;
        f[5] = (byte) msgId;
        System.arraycopy(p, 0, f, 6, n);
        int c = mavCrc(f, 1, n + 5, crcExtra(msgId));
        f[n + 6] = (byte) (c & 255);
        f[n + 7] = (byte) ((c >> 8) & 255);
        out.emit(f, 0, f.length);
    }

    private int bootMs() {
        return (int) (System.currentTimeMillis() - this.startMs);
    }

    private static int crcExtra(int msgId) {
        switch (msgId) {
            case 0:
                return 50;
            case 1:
                return 124;
            case 24:
                return 24;
            case 30:
                return 39;
            case 33:
                return 104;
            case 74:
                return 20;
            case 253:
                return 83;
            default:
                return 0;
        }
    }

    private static int mavCrc(byte[] d, int off, int n, int crcExtra) {
        int c = 65535;
        for (int k = 0; k < n; k++) {
            c = crcAccum(d[off + k] & 0xFF, c);
        }
        int k2 = crcExtra & 255;
        return 65535 & crcAccum(k2, c);
    }

    private static int crcAccum(int b, int c) {
        int t = ((c & 255) ^ b) & 255;
        int t2 = t ^ ((t << 4) & 255);
        return ((((t2 << 8) ^ (c >>> 8)) ^ (t2 << 3)) ^ (t2 >>> 4)) & 65535;
    }

    private static int clampU16(int v) {
        if (v < 0) {
            return 0;
        }
        return Math.min(v, 65535);
    }

    private int beU16(int o) {
        return ((this.buf[o] & 0xFF) << 8) | (this.buf[o + 1] & 0xFF);
    }

    private int beI16(int o) {
        return (short) beU16(o);
    }

    private int beI32(int o) {
        return ((this.buf[o] & 0xFF) << 24) | ((this.buf[o + 1] & 0xFF) << 16) | ((this.buf[o + 2] & 0xFF) << 8) | (this.buf[o + 3] & 0xFF);
    }

    private int findValidFrame() {
        int frameSize;
        for (int i = 0; i + 4 <= this.len; i++) {
            if (isAddress(this.buf[i] & 0xFF) && (frameSize = this.buf[i + 1] & 0xFF) >= 2 && frameSize <= MAX_FRAME_SIZE) {
                int total = frameSize + 2;
                if (i + total > this.len) {
                    continue;
                } else {
                    int crc = this.buf[(i + total) - 1] & 0xFF;
                    if (crc8(this.buf, i + 2, frameSize - 1) == crc) {
                        return i;
                    }
                }
            }
        }
        return -1;
    }

    private static boolean isAddress(int a) {
        return a == 200 || a == 238 || a == 234 || a == 236 || a == 16 || a == 0;
    }

    private static int crc8(byte[] d, int off, int n) {
        int crc = 0;
        for (int k = 0; k < n; k++) {
            int crc2 = crc ^ (d[off + k] & 0xFF);
            for (int b = 0; b < 8; b++) {
                crc2 = (crc2 & 128) != 0 ? (crc2 << 1) ^ 213 : crc2 << 1;
            }
            crc = crc2 & 255;
        }
        return crc;
    }

    private void append(byte[] data, int off, int n) {
        if (this.len + n > this.buf.length) {
            int cap = this.buf.length;
            while (cap < this.len + n) {
                cap <<= 1;
            }
            byte[] bigger = new byte[cap];
            System.arraycopy(this.buf, 0, bigger, 0, this.len);
            this.buf = bigger;
        }
        System.arraycopy(data, off, this.buf, this.len, n);
        this.len += n;
    }

    private void drop(int k) {
        if (k <= 0) {
            return;
        }
        if (k >= this.len) {
            this.len = 0;
        } else {
            System.arraycopy(this.buf, k, this.buf, 0, this.len - k);
            this.len -= k;
        }
    }
}
