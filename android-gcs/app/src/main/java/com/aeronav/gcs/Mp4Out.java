package com.aeronav.gcs;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.util.Arrays;

/**
 * Writes H.264 to an MP4 that survives being cut off. While recording it is a fragmented MP4: about a second at a time,
 * each piece complete, so a crash or a flat battery loses the last second and not the flight. close() adds the full
 * index at the end and hides the pieces inside one 'mdat', which leaves an ordinary MP4 that every player can seek in.
 * Plain Java, no Android classes. Not thread safe.
 */
final class Mp4Out {
    static final int TS = 90000;                       // ticks a second
    private final FileChannel ch;
    private final int w, h;
    private final byte[] sps, pps;
    private long pos, freeAt, lastPts = -1, firstPts = -1;
    private int seq;
    // the piece being filled
    private byte[] buf = new byte[1 << 20];
    private int len, n0;                               // bytes in it, first sample of it
    // every sample and piece so far
    private int n, pieces;
    private int[] size = new int[4096], dur = new int[4096], key = new int[256], first = new int[256];
    private int keys;
    private long[] at = new long[256];
    private long total;                                // length of the finished pieces, in ticks

    Mp4Out(FileChannel ch, int w, int h, byte[] sps, byte[] pps) throws IOException {
        this.ch = ch; this.w = w; this.h = h; this.sps = sps; this.pps = pps;
        B b = new B();
        b.box("ftyp").str("isom").u32(0x200).str("isom").str("iso6").str("avc1").str("mp41").end();
        freeAt = b.n;
        b.box("free").u32(0).u32(0).end();             // 16 bytes: becomes the header of the big mdat
        moov(b, false);
        put(b);
    }

    /** One picture as the encoder gives it (start codes). ptsUs must go up. */
    void add(ByteBuffer d, long ptsUs, boolean isKey) throws IOException {
        if (firstPts < 0) { if (!isKey) return; firstPts = ptsUs; }
        long t = (ptsUs - firstPts) * TS / 1000000;
        if (n > 0) {
            if (t <= lastPts) t = lastPts + 1;
            dur[n - 1] = (int) Math.min(t - lastPts, Integer.MAX_VALUE);
            int inPiece = n - n0;
            if (inPiece > 0 && (isKey && t - total >= TS * 8 / 10 || t - total >= TS * 2)) flush(t);
        }
        lastPts = t;
        if (n == size.length) { size = Arrays.copyOf(size, n * 2); dur = Arrays.copyOf(dur, n * 2); }
        int l0 = len;
        avcc(d);
        size[n] = len - l0;
        if (isKey) { if (keys == key.length) key = Arrays.copyOf(key, keys * 2); key[keys++] = n; }
        n++;
    }

    int samples() { return n; }
    long bytes() { return pos + len; }

    /** Ends the file. Whatever happens in here, the pieces already written stay playable. */
    void close() throws IOException {
        if (n == 0) return;
        dur[n - 1] = n > 1 ? Math.min(dur[n - 2], TS / 5) : TS / 30;
        if (n > n0) flush(lastPts + dur[n - 1]);
        long moovAt = pos;
        B b = new B();
        moov(b, true);
        put(b);
        ch.force(true);
        ByteBuffer m = ByteBuffer.allocate(16);
        m.putInt(1).put((byte) 'm').put((byte) 'd').put((byte) 'a').put((byte) 't').putLong(moovAt - freeAt).flip();
        long p = freeAt;
        while (m.hasRemaining()) p += ch.write(m, p);
        ch.force(true);
    }

    // start codes → 4-byte lengths
    private void avcc(ByteBuffer d) {
        int o = d.position(), e = d.limit(), s = -1;
        for (int i = o; i <= e; i++) {
            boolean end = i == e, code = !end && i + 2 < e && d.get(i) == 0 && d.get(i + 1) == 0 && d.get(i + 2) == 1;
            if (!end && !code) continue;
            if (s >= 0) {
                int q = i;
                while (q > s && d.get(q - 1) == 0) q--;          // zeros before the next start code belong to it
                int k = q - s, type = k > 0 ? d.get(s) & 31 : 0;
                if (k > 0 && type != 7 && type != 8 && type != 9) nal(d, s, k);
            }
            if (code) { s = i + 3; i += 2; }
        }
    }

    private void nal(ByteBuffer d, int s, int k) {
        if (len + k + 4 > buf.length) buf = Arrays.copyOf(buf, Math.max(buf.length * 2, len + k + 4));
        buf[len++] = (byte) (k >>> 24); buf[len++] = (byte) (k >>> 16); buf[len++] = (byte) (k >>> 8); buf[len++] = (byte) k;
        ByteBuffer c = d.duplicate();
        c.limit(s + k); c.position(s);
        c.get(buf, len, k);
        len += k;
    }

    private boolean isKey(int s) { return Arrays.binarySearch(key, 0, keys, s) >= 0; }

    private void flush(long end) throws IOException {
        B b = new B();
        b.box("moof").box("mfhd").u32(0).u32(++seq).end();
        b.box("traf").box("tfhd").u32(0x020000).u32(1).end().box("tfdt").u32(0x01000000).u64(total).end();
        b.box("trun").u32(0x000701).u32(n - n0);
        int off = b.n;
        b.u32(0);
        for (int i = n0; i < n; i++) b.u32(dur[i]).u32(size[i]).u32(isKey(i) ? 0x02000000 : 0x01010000);
        b.end().end().end();
        b.set(off, b.n + 8);
        b.u32(len + 8).str("mdat");
        if (pieces == at.length) { at = Arrays.copyOf(at, pieces * 2); first = Arrays.copyOf(first, pieces * 2); }
        at[pieces] = pos + b.n;
        first[pieces++] = n0;
        put(b);
        write(ByteBuffer.wrap(buf, 0, len));
        len = 0; n0 = n; total = end;
    }

    private void moov(B b, boolean full) {
        long d = full ? total : 0;
        b.box("moov");
        b.box("mvhd").u32(0x01000000).u64(0).u64(0).u32(TS).u64(d).u32(0x10000).u16(0x100).u16(0).u32(0).u32(0);
        matrix(b).zero(24).u32(2).end();
        b.box("trak").box("tkhd").u32(0x01000003).u64(0).u64(0).u32(1).u32(0).u64(d).u32(0).u32(0).u16(0).u16(0).u16(0).u16(0);
        matrix(b).u32(w << 16).u32(h << 16).end();
        b.box("mdia").box("mdhd").u32(0x01000000).u64(0).u64(0).u32(TS).u64(d).u16(0x55c4).u16(0).end();
        b.box("hdlr").u32(0).u32(0).str("vide").zero(12).str("AeroNav").u8(0).end();
        b.box("minf").box("vmhd").u32(1).zero(8).end().box("dinf").box("dref").u32(0).u32(1).box("url ").u32(1).end().end().end();
        b.box("stbl").box("stsd").u32(0).u32(1).box("avc1").zero(6).u16(1).zero(16).u16(w).u16(h).u32(0x480000).u32(0x480000).u32(0).u16(1).zero(32).u16(24).u16(0xffff);
        b.box("avcC").u8(1).u8(sps[1]).u8(sps[2]).u8(sps[3]).u8(0xff).u8(0xe1).u16(sps.length).bytes(sps).u8(1).u16(pps.length).bytes(pps).end().end().end();
        if (!full) {
            for (String t : new String[]{"stts", "stsc", "stco"}) b.box(t).u32(0).u32(0).end();
            b.box("stsz").u32(0).u32(0).u32(0).end();
        } else {
            b.box("stts").u32(0);
            int c = b.n, k = 0;
            b.u32(0);
            for (int i = 0; i < n; ) { int j = i; while (j < n && dur[j] == dur[i]) j++; b.u32(j - i).u32(dur[i]); k++; i = j; }
            b.set(c, k); b.end();
            b.box("stss").u32(0).u32(keys);
            for (int i = 0; i < keys; i++) b.u32(key[i] + 1);
            b.end().box("stsc").u32(0);
            c = b.n; k = 0;
            b.u32(0);
            for (int i = 0, last = -1; i < pieces; i++) {
                int m = (i + 1 < pieces ? first[i + 1] : n) - first[i];
                if (m != last) { b.u32(i + 1).u32(m).u32(1); last = m; k++; }
            }
            b.set(c, k); b.end();
            b.box("stsz").u32(0).u32(0).u32(n);
            for (int i = 0; i < n; i++) b.u32(size[i]);
            b.end().box("co64").u32(0).u32(pieces);
            for (int i = 0; i < pieces; i++) b.u64(at[i]);
            b.end();
        }
        b.end().end().end().end();
        if (!full) b.box("mvex").box("trex").u32(0).u32(1).u32(1).u32(0).u32(0).u32(0).end().end();
        b.end();
    }

    private static B matrix(B b) { return b.u32(0x10000).zero(12).u32(0x10000).zero(12).u32(0x40000000); }

    private void put(B b) throws IOException { write(ByteBuffer.wrap(b.a, 0, b.n)); }

    private void write(ByteBuffer d) throws IOException { while (d.hasRemaining()) pos += ch.write(d, pos); }

    /** Bytes with nested boxes. */
    private static final class B {
        byte[] a = new byte[4096];
        int n, depth;
        final int[] open = new int[16];
        void room(int k) { if (n + k > a.length) a = Arrays.copyOf(a, Math.max(a.length * 2, n + k)); }
        B u8(int v) { room(1); a[n++] = (byte) v; return this; }
        B u16(int v) { return u8(v >> 8).u8(v); }
        B u32(int v) { return u16(v >> 16).u16(v); }
        B u64(long v) { return u32((int) (v >> 32)).u32((int) v); }
        B zero(int k) { room(k); n += k; return this; }
        B bytes(byte[] d) { room(d.length); System.arraycopy(d, 0, a, n, d.length); n += d.length; return this; }
        B str(String s) { for (int i = 0; i < s.length(); i++) u8(s.charAt(i)); return this; }
        B box(String t) { open[depth++] = n; return u32(0).str(t); }
        B end() { int o = open[--depth]; set(o, n - o); return this; }
        void set(int o, int v) { a[o] = (byte) (v >> 24); a[o + 1] = (byte) (v >> 16); a[o + 2] = (byte) (v >> 8); a[o + 3] = (byte) v; }
    }
}
