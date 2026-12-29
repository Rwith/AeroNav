package com.aeronav.gcs;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.graphics.SurfaceTexture;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import android.net.Uri;
import android.opengl.EGL14;
import android.opengl.EGLConfig;
import android.opengl.EGLContext;
import android.opengl.EGLDisplay;
import android.opengl.EGLExt;
import android.opengl.EGLSurface;
import android.opengl.GLES11Ext;
import android.opengl.GLES20;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.util.Log;
import android.view.Surface;
import com.herohan.uvcapp.ICameraHelper;
import com.serenegiant.usb.Size;
import java.io.File;
import java.io.FileOutputStream;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.nio.channels.FileChannel;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Records the USB video. The video library draws each picture into a second surface as well as the screen; here it goes
 * on to the phone's H.264 encoder and into Mp4Out, exactly as the receiver sends it.
 *
 * Two threads, so that nothing slow is ever in front of the live picture: "rec-gl" takes the pictures and hands them to
 * the encoder, "rec-out" takes what the encoder makes and writes the file.
 * Page API: Android.recStart(name), recStop() → window.onRec('on' | 'saved' | 'fail', text).
 * Any failure ends the recording and nothing else: the live video doesn't depend on this class.
 */
final class VideoRec implements Handler.Callback, SurfaceTexture.OnFrameAvailableListener {
    private static final String TAG = "AeroNavRec";
    private static final int FRAME = 1, STOP = 2, GONE = 3, RECORDABLE = 0x3142;
    static VideoRec cur;

    private final MainActivity act;
    private final ICameraHelper cam;
    private final int w, h, fps;
    private final HandlerThread glT = new HandlerThread("rec-gl", -4), outT = new HandlerThread("rec-out", -2);
    private Handler gl, out;
    private final AtomicInteger waiting = new AtomicInteger();
    private volatile boolean stopping, ended;
    private volatile String why = "";
    // file
    private ParcelFileDescriptor pfd;
    private RandomAccessFile raf;
    private FileChannel ch;
    private Uri uri;
    private File file;
    private String where;
    private Mp4Out mp4;
    private byte[] sps, pps;
    private long spaceAt;
    // picture
    private MediaCodec enc;
    private Surface encIn, camOut;
    private SurfaceTexture camTex;
    private EGLDisplay dpy = EGL14.EGL_NO_DISPLAY;
    private EGLContext ctx = EGL14.EGL_NO_CONTEXT;
    private EGLSurface win = EGL14.EGL_NO_SURFACE;
    private int camProg, camId;
    private final float[] mat = new float[16];
    private FloatBuffer quad, uv;
    private int skip = 1, slow, nth;
    private long lastNs;
    /** "" = starting, otherwise why it can't. */
    static synchronized String start(MainActivity a, String name) {
        if (cur != null) return "Still finishing the last recording";
        ICameraHelper c = a.videoFeed == null ? null : a.videoFeed.camera();
        if (c == null) return "No video to record";
        VideoRec r = null;
        try {
            r = new VideoRec(a, c);
            r.openFile(name);
            r.go();
            cur = r;
            return "";
        } catch (Throwable e) {
            Log.w(TAG, "start failed", e);
            if (r != null) r.closeFile(false);
            return "Couldn’t create the video file";
        }
    }

    static void stop(String why) {
        VideoRec r = cur;
        if (r != null) r.end(why);
    }

    private VideoRec(MainActivity a, ICameraHelper c) {
        act = a;
        cam = c;
        Size s = c.getPreviewSize();
        w = s == null || s.width < 16 ? 1280 : s.width & ~1;
        h = s == null || s.height < 16 ? 720 : s.height & ~1;
        fps = s == null || s.fps < 1 || s.fps > 120 ? 30 : s.fps;
    }

    // ── File: Movies/AeroNav, so it's in the phone's gallery ──
    private void openFile(String name) throws Exception {
        if (Build.VERSION.SDK_INT >= 29) {
            ContentResolver cr = act.getContentResolver();
            ContentValues v = new ContentValues();
            v.put("_display_name", name + ".mp4");
            v.put("mime_type", "video/mp4");
            v.put("relative_path", "Movies/AeroNav");      // not 'pending': a pending file vanishes if the phone dies
            uri = cr.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, v);
            pfd = cr.openFileDescriptor(uri, "rw");
            ch = new FileOutputStream(pfd.getFileDescriptor()).getChannel();
            where = "Movies/AeroNav";
        } else {
            File d = act.getExternalFilesDir("Movies");
            d.mkdirs();
            file = new File(d, name + ".mp4");
            raf = new RandomAccessFile(file, "rw");
            ch = raf.getChannel();
            where = "Android/data/com.aeronav.gcs/files/Movies";
        }
        ch.truncate(0);
    }

    private void closeFile(boolean keep) {
        try { if (ch != null) ch.close(); } catch (Throwable ignored) { }
        try { if (raf != null) raf.close(); } catch (Throwable ignored) { }
        try { if (pfd != null) pfd.close(); } catch (Throwable ignored) { }
        if (!keep) try {
            if (uri != null) act.getContentResolver().delete(uri, null, null);
            if (file != null) file.delete();
        } catch (Throwable ignored) { }
        ch = null; raf = null; pfd = null;
    }

    private static long free() {
        try { return Environment.getExternalStorageDirectory().getUsableSpace(); } catch (Throwable e) { return Long.MAX_VALUE; }
    }

    private void go() {
        glT.start(); outT.start();
        gl = new Handler(glT.getLooper(), this);
        out = new Handler(outT.getLooper());
        gl.post(new Runnable() { @Override public void run() {
            try {
                if (free() < 300L << 20) { fail("The phone is nearly full"); return; }
                encoder(); egl(); textures();
                cam.addSurface(camOut, false);
                Log.d(TAG, "recording " + w + "x" + h + "@" + fps / skip);
                tell("on", w + "x" + h);
            } catch (Throwable e) {
                Log.w(TAG, "can't record", e);
                fail("This phone couldn’t start its video encoder");
            }
        } });
    }

    // ── Encoder ──
    private void encoder() throws Exception {
        enc = MediaCodec.createEncoderByType("video/avc");
        try {
            MediaCodecInfo.VideoCapabilities c = enc.getCodecInfo().getCapabilitiesForType("video/avc").getVideoCapabilities();
            if (fps > 30 && c.isSizeSupported(w, h) && !c.areSizeAndRateSupported(w, h, fps)) skip = 2;
        } catch (Throwable ignored) { }
        int rate = fps / skip;
        MediaFormat f = MediaFormat.createVideoFormat("video/avc", w, h);
        f.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
        f.setInteger(MediaFormat.KEY_BIT_RATE, (int) Math.max(3000000L, Math.min(16000000L, (long) w * h * rate / 8)));
        f.setInteger(MediaFormat.KEY_FRAME_RATE, rate);
        f.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1);
        enc.setCallback(new MediaCodec.Callback() {
            @Override public void onInputBufferAvailable(MediaCodec c, int i) { }
            @Override public void onOutputFormatChanged(MediaCodec c, MediaFormat m) {
                try { sps = bare(m.getByteBuffer("csd-0")); pps = bare(m.getByteBuffer("csd-1")); } catch (Throwable e) { broke(e); }
            }
            @Override public void onError(MediaCodec c, MediaCodec.CodecException e) { broke(e); finish(); }
            @Override public void onOutputBufferAvailable(MediaCodec c, int i, MediaCodec.BufferInfo b) {
                if (ended) return;
                try {
                    boolean eos = (b.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
                    if (b.size > 0 && (b.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0 && ch != null && why.isEmpty()) {
                        ByteBuffer d = c.getOutputBuffer(i);
                        d.position(b.offset);
                        d.limit(b.offset + b.size);
                        if (mp4 == null && sps != null) mp4 = new Mp4Out(ch, w, h, sps, pps);
                        if (mp4 != null) mp4.add(d, b.presentationTimeUs, (b.flags & MediaCodec.BUFFER_FLAG_KEY_FRAME) != 0);
                        long now = System.nanoTime();
                        if (now - spaceAt > 5000000000L) { spaceAt = now; if (free() < 100L << 20) { why = "The phone is full"; end(why); } }
                    }
                    c.releaseOutputBuffer(i, false);
                    if (eos) finish();
                } catch (Throwable e) { broke(e); }
            }
        }, out);
        enc.configure(f, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
        encIn = enc.createInputSurface();
        enc.start();
    }

    private static byte[] bare(ByteBuffer b) {             // without its start code
        ByteBuffer d = b.duplicate();
        d.rewind();
        while (d.remaining() > 1 && d.get() != 1) { }
        byte[] r = new byte[d.remaining()];
        d.get(r);
        int n = r.length;
        while (n > 4 && r[n - 1] == 0) n--;
        return n == r.length ? r : java.util.Arrays.copyOf(r, n);
    }

    // ── Pictures ──
    private void egl() {
        dpy = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY);
        int[] v = new int[2];
        if (!EGL14.eglInitialize(dpy, v, 0, v, 1)) throw new IllegalStateException("egl");
        EGLConfig[] c = new EGLConfig[1];
        int[] n = new int[1];
        EGL14.eglChooseConfig(dpy, new int[]{EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_ALPHA_SIZE, 8,
                EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT, RECORDABLE, 1, EGL14.EGL_NONE}, 0, c, 0, 1, n, 0);
        if (n[0] < 1) throw new IllegalStateException("no egl config");
        ctx = EGL14.eglCreateContext(dpy, c[0], EGL14.EGL_NO_CONTEXT, new int[]{EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE}, 0);
        win = EGL14.eglCreateWindowSurface(dpy, c[0], encIn, new int[]{EGL14.EGL_NONE}, 0);
        if (!EGL14.eglMakeCurrent(dpy, win, win, ctx)) throw new IllegalStateException("egl current");
    }

    private void textures() {
        String vs = "attribute vec4 p;attribute vec4 t;uniform mat4 m;varying vec2 c;void main(){gl_Position=p;c=(m*t).xy;}";
        String fs = "precision mediump float;varying vec2 c;uniform %s s;void main(){gl_FragColor=texture2D(s,c);}";
        camProg = program(vs, "#extension GL_OES_EGL_image_external : require\n" + String.format(fs, "samplerExternalOES"));
        quad = floats(-1, -1, 1, -1, -1, 1, 1, 1);
        uv = floats(0, 0, 1, 0, 0, 1, 1, 1);
        int[] t = new int[1];
        GLES20.glGenTextures(1, t, 0);
        camId = t[0];
        params(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, camId);
        camTex = new SurfaceTexture(camId);
        camTex.setDefaultBufferSize(w, h);
        camTex.setOnFrameAvailableListener(this, new Handler(glT.getLooper()));
        camOut = new Surface(camTex);
    }

    private static void params(int kind, int id) {
        GLES20.glBindTexture(kind, id);
        GLES20.glTexParameteri(kind, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
        GLES20.glTexParameteri(kind, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
        GLES20.glTexParameteri(kind, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
        GLES20.glTexParameteri(kind, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
    }

    private static FloatBuffer floats(float... v) {
        FloatBuffer b = ByteBuffer.allocateDirect(v.length * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
        b.put(v).position(0);
        return b;
    }

    private static int program(String vs, String fs) {
        int p = GLES20.glCreateProgram();
        String[] src = {vs, fs};
        int[] kind = {GLES20.GL_VERTEX_SHADER, GLES20.GL_FRAGMENT_SHADER}, ok = new int[1];
        for (int i = 0; i < 2; i++) {
            int s = GLES20.glCreateShader(kind[i]);
            GLES20.glShaderSource(s, src[i]);
            GLES20.glCompileShader(s);
            GLES20.glAttachShader(p, s);
        }
        GLES20.glBindAttribLocation(p, 0, "p");
        GLES20.glBindAttribLocation(p, 1, "t");
        GLES20.glLinkProgram(p);
        GLES20.glGetProgramiv(p, GLES20.GL_LINK_STATUS, ok, 0);
        if (ok[0] == 0) throw new IllegalStateException("shader: " + GLES20.glGetProgramInfoLog(p));
        return p;
    }

    @Override public void onFrameAvailable(SurfaceTexture t) {
        waiting.incrementAndGet();
        Handler g = gl;
        if (g != null && !g.hasMessages(FRAME)) g.sendEmptyMessage(FRAME);
    }

    @Override public boolean handleMessage(android.os.Message m) {
        try {
            if (m.what == FRAME) frame();
            else if (m.what == STOP) stopGl();
            else if (m.what == GONE) gone();
        } catch (Throwable e) { if (m.what == FRAME) { broke(e); } else Log.w(TAG, "message " + m.what, e); }
        return true;
    }

    private void frame() {
        if (camTex == null) return;
        int n = waiting.getAndSet(0);
        if (n == 0) return;
        while (n-- > 0) camTex.updateTexImage();                  // take them all: a full queue would hold up the live picture
        if (stopping || nth++ % skip != 0) return;               // still taken while it's ending, until the library lets go
        camTex.getTransformMatrix(mat);
        GLES20.glViewport(0, 0, w, h);
        draw(camProg, GLES11Ext.GL_TEXTURE_EXTERNAL_OES, camId, mat);
        long now = Math.max(System.nanoTime(), lastNs + 1000000);
        lastNs = now;
        EGLExt.eglPresentationTimeANDROID(dpy, win, now);
        if (!EGL14.eglSwapBuffers(dpy, win)) throw new IllegalStateException("swap");
        // an encoder that can't keep up makes the swap wait: record fewer pictures instead
        long took = System.nanoTime() - now, each = 1000000000L / fps * skip;
        slow = took > each * 8 / 10 ? slow + 1 : Math.max(0, slow - 1);
        if (slow > 20 && skip < 4) { skip *= 2; slow = 0; Log.d(TAG, "encoder is slow: every " + skip + "th picture"); }
    }

    private void draw(int prog, int kind, int id, float[] m) {
        GLES20.glUseProgram(prog);
        GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
        GLES20.glBindTexture(kind, id);
        GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "s"), 0);
        GLES20.glUniformMatrix4fv(GLES20.glGetUniformLocation(prog, "m"), 1, false, m, 0);
        GLES20.glEnableVertexAttribArray(0);
        GLES20.glEnableVertexAttribArray(1);
        GLES20.glVertexAttribPointer(0, 2, GLES20.GL_FLOAT, false, 8, quad);
        GLES20.glVertexAttribPointer(1, 2, GLES20.GL_FLOAT, false, 8, uv);
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
    }

    // ── The end ──
    private void broke(Throwable e) {
        Log.w(TAG, "recording broke", e);
        if (why.isEmpty()) why = "The recording stopped: " + (e instanceof java.io.IOException ? "couldn’t write the file" : "the video encoder failed");
        end(why);
    }

    private void fail(String s) { why = s; end(s); }

    private void end(String s) {
        synchronized (this) {
            if (stopping) return;
            stopping = true;
        }
        if (why.isEmpty() && s != null) why = s;
        gl.sendEmptyMessage(STOP);
    }

    private void stopGl() {
        try { if (camOut != null) cam.removeSurface(camOut); } catch (Throwable ignored) { }
        boolean asked = false;
        try { if (enc != null && encIn != null && lastNs > 0) { enc.signalEndOfInputStream(); asked = true; } } catch (Throwable e) { Log.w(TAG, "eos", e); }
        out.postDelayed(new Runnable() { @Override public void run() { finish(); } }, asked ? 2500 : 0);      // if the encoder never says it's done
    }

    /** On rec-out, once: the encoder is done. */
    private void finish() {
        if (ended) return;
        ended = true;
        boolean kept = false;
        synchronized (this) { if (!stopping) { stopping = true; try { if (camOut != null) cam.removeSurface(camOut); } catch (Throwable ignored) { } } }
        try { if (mp4 != null) { kept = mp4.samples() > 0; mp4.close(); } } catch (Throwable e) { Log.w(TAG, "close", e); if (why.isEmpty()) why = "The last bit couldn’t be written"; }
        closeFile(kept);
        try { if (enc != null) enc.stop(); } catch (Throwable ignored) { }
        try { if (enc != null) enc.release(); } catch (Throwable ignored) { }
        gl.sendEmptyMessageDelayed(GONE, 400);                    // the video library lets go of the surface on its own thread
        tell(kept ? "saved" : "fail", kept ? where + (why.isEmpty() ? "" : "\n" + why) : why.isEmpty() ? "Nothing was recorded" : why);
    }

    private void gone() {
        try { if (camOut != null) camOut.release(); if (camTex != null) camTex.release(); camTex = null; } catch (Throwable ignored) { }
        try {
            if (dpy != EGL14.EGL_NO_DISPLAY) {
                EGL14.eglMakeCurrent(dpy, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT);
                if (win != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(dpy, win);
                if (ctx != EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(dpy, ctx);
                EGL14.eglReleaseThread();
            }
        } catch (Throwable ignored) { }
        try { if (encIn != null) encIn.release(); } catch (Throwable ignored) { }
        synchronized (VideoRec.class) { if (cur == this) cur = null; }
        outT.quitSafely();
        glT.quitSafely();
    }

    private void tell(final String what, final String text) {
        act.runOnUiThread(new Runnable() { @Override public void run() {
            try { act.webView.evaluateJavascript("window.onRec&&onRec('" + what + "'," + org.json.JSONObject.quote(text) + ")", null); } catch (Throwable ignored) { }
        } });
    }
}
