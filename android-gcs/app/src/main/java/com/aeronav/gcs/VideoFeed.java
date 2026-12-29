package com.aeronav.gcs;

import android.app.Activity;
import android.graphics.SurfaceTexture;
import android.hardware.usb.UsbDevice;
import android.util.Log;
import android.view.Surface;
import android.view.TextureView;
import android.widget.Toast;
import com.herohan.uvcapp.CameraException;
import com.herohan.uvcapp.CameraHelper;
import com.herohan.uvcapp.ICameraHelper;
import com.serenegiant.usb.Size;
import com.serenegiant.utils.UVCUtils;
import java.util.Iterator;
import java.util.List;

public class VideoFeed {
    static final int REQ_CAMERA = 78;
    private static final String TAG = "AeroNavVideo";
    private static final int WANT_FPS = 60;
    private static final int WANT_H = 1080;
    private static final int WANT_W = 1920;
    private final Activity act;
    private boolean cameraOpen;
    private UsbDevice device;
    private ICameraHelper helper;
    private final Listener listener;
    private boolean paused;
    private boolean previewing;
    private boolean selecting;
    private Surface surface;
    private final TextureView view;
    private boolean waitingCameraPerm;

    public interface Listener {
        void onVideoState(boolean z, float f);
    }

    public VideoFeed(Activity act, Listener listener) {
        this.act = act;
        this.listener = listener;
        this.view = new TextureView(act);
        this.view.setSurfaceTextureListener(new TextureView.SurfaceTextureListener() {
            @Override
            public void onSurfaceTextureAvailable(SurfaceTexture st, int w, int h) {
                VideoFeed.this.surface = new Surface(st);
                VideoFeed.this.startPreviewIfReady();
            }

            @Override
            public void onSurfaceTextureSizeChanged(SurfaceTexture st, int w, int h) {
            }

            @Override
            public boolean onSurfaceTextureDestroyed(SurfaceTexture st) {
                VideoFeed.this.stopPreview();
                if (VideoFeed.this.surface != null) {
                    VideoFeed.this.surface.release();
                    VideoFeed.this.surface = null;
                    return true;
                }
                return true;
            }

            @Override
            public void onSurfaceTextureUpdated(SurfaceTexture st) {
            }
        });
    }

    public TextureView getView() {
        return this.view;
    }

    public void start() {
        if (this.helper != null) {
            return;
        }
        UVCUtils.init(this.act);
        this.helper = new CameraHelper();
        this.helper.setStateCallback(new ICameraHelper.StateCallback() {
            @Override
            public void onAttach(UsbDevice d) {
                Log.d(VideoFeed.TAG, "attach " + VideoFeed.describe(d));
                if (VideoFeed.isVideoDevice(d)) {
                    VideoFeed.this.select(d);
                }
            }

            @Override
            public void onDeviceOpen(UsbDevice d, boolean isFirstOpen) {
                Log.d(VideoFeed.TAG, "device open " + VideoFeed.describe(d));
                if (VideoFeed.this.helper != null) {
                    VideoFeed.this.helper.openCamera();
                }
            }

            @Override
            public void onCameraOpen(UsbDevice d) {
                Log.d(VideoFeed.TAG, "camera open " + VideoFeed.describe(d));
                VideoFeed.this.selecting = false;
                VideoFeed.this.cameraOpen = true;
                VideoFeed.this.chooseMode();
                Size cur = VideoFeed.this.helper.getPreviewSize();
                float aspect = (cur == null || cur.height <= 0) ? 1.7777778f : (float) cur.width / cur.height;
                VideoFeed.this.listener.onVideoState(true, aspect);
                VideoFeed.this.startPreviewIfReady();
            }

            @Override
            public void onCameraClose(UsbDevice d) {
                VideoFeed.this.cameraOpen = false;
                VideoFeed.this.stopPreview();
                VideoFeed.this.listener.onVideoState(false, 1.7777778f);
            }

            @Override
            public void onDeviceClose(UsbDevice d) {
            }

            @Override
            public void onDetach(UsbDevice d) {
                Log.d(VideoFeed.TAG, "detach " + VideoFeed.describe(d));
                if (VideoFeed.this.device != null && d != null && VideoFeed.this.device.getDeviceId() == d.getDeviceId()) {
                    VideoFeed.this.device = null;
                    VideoFeed.this.selecting = false;
                    VideoFeed.this.cameraOpen = false;
                    VideoFeed.this.stopPreview();
                    VideoFeed.this.listener.onVideoState(false, 1.7777778f);
                    VideoFeed.this.toast("Video receiver unplugged");
                }
            }

            @Override
            public void onCancel(UsbDevice d) {
                Log.w(VideoFeed.TAG, "USB permission denied for " + VideoFeed.describe(d));
                VideoFeed.this.selecting = false;
                VideoFeed.this.device = null;
                VideoFeed.this.toast("Video: USB permission denied - replug the receiver and tap Allow");
            }

            @Override
            public void onError(UsbDevice d, CameraException e) {
                Log.e(VideoFeed.TAG, "camera error: " + e);
                VideoFeed.this.selecting = false;
                VideoFeed.this.cameraOpen = false;
                VideoFeed.this.stopPreview();
                VideoFeed.this.listener.onVideoState(false, 1.7777778f);
                VideoFeed.this.toast("Video: could not open the receiver as a UVC camera (" + e.getMessage() + ")");
            }
        });
        try {
            List<UsbDevice> present = this.helper.getDeviceList();
            if (present != null) {
                for (UsbDevice d : present) {
                    if (isVideoDevice(d)) {
                        select(d);
                        return;
                    }
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "initial device scan failed: " + e.getMessage());
        }
    }

    public void pause() {
        this.paused = true;
        stopPreview();
        if (this.helper != null && this.cameraOpen) {
            try {
                this.helper.closeCamera();
            } catch (Exception e) {
            }
        }
        this.cameraOpen = false;
        this.selecting = false;
        this.listener.onVideoState(false, 1.7777778f);
    }

    public void resume() {
        if (this.paused) {
            this.paused = false;
            if (this.helper == null) {
                start();
            } else {
                if (this.device == null || this.cameraOpen) {
                    return;
                }
                select(this.device);
            }
        }
    }

    public void release() {
        stopPreview();
        if (this.helper != null) {
            try {
                this.helper.release();
            } catch (Exception e) {
            }
            this.helper = null;
        }
        if (this.surface != null) {
            this.surface.release();
            this.surface = null;
        }
        this.device = null;
        this.cameraOpen = false;
        this.selecting = false;
    }

    public void onCameraPermissionResult(boolean granted) {
        if (this.waitingCameraPerm) {
            this.waitingCameraPerm = false;
            if (granted) {
                if (this.device != null) {
                    select(this.device);
                }
            } else {
                this.device = null;
                toast("Video: Camera permission denied - Android requires it to open a USB video receiver. Allow it in Settings > Apps > AeroNav GCS > Permissions");
            }
        }
    }

    private void select(UsbDevice d) {
        if (this.helper == null || this.paused || this.selecting || this.cameraOpen) {
            return;
        }
        if (this.act.checkSelfPermission("android.permission.CAMERA") != 0) {
            this.device = d;
            if (!this.waitingCameraPerm) {
                this.waitingCameraPerm = true;
                this.act.requestPermissions(new String[]{"android.permission.CAMERA"}, REQ_CAMERA);
                return;
            }
            return;
        }
        this.device = d;
        this.selecting = true;
        try {
            this.helper.selectDevice(d);
        } catch (Exception e) {
            this.selecting = false;
            Log.e(TAG, "selectDevice failed: " + e.getMessage());
            toast("Video: could not open the receiver (" + e.getMessage() + ")");
        }
    }

    /**
     * Pick the UVC mode closest to 1920x1080 @ 60 fps.
     * Score = resolution distance first, then MJPEG preferred over other formats,
     * then frame-rate distance (slightly favouring >= 60 fps over < 60 fps).
     */
    private void chooseMode() {
        try {
            List<Size> sizes = this.helper.getSupportedSizeList();
            if (sizes == null || sizes.isEmpty()) {
                toast("Video: this USB device exposes no UVC video modes - is it the receiver?");
                return;
            }
            Size best = null;
            int bestFps = 0;
            long bestKey = Long.MAX_VALUE;
            for (Size s : sizes) {
                List<Integer> fpsList = s.fpsList;
                boolean noList = fpsList == null || fpsList.isEmpty();
                int n = noList ? 1 : fpsList.size();
                for (int i = 0; i < n; i++) {
                    int fps = noList ? s.fps : fpsList.get(i);
                    Log.d(TAG, "mode " + s.width + "x" + s.height + "@" + fps + " type=" + s.type);
                    long resDist = Math.abs((long) s.width - WANT_W) + Math.abs((long) s.height - WANT_H);
                    long fpsDist = Math.abs(fps - WANT_FPS) * 2 + (fps < WANT_FPS ? 1 : 0);
                    long fmt = s.type == 6 ? 0 : 1; // 6 = MJPEG
                    long key = resDist * 1000000L + fmt * 100000L + fpsDist;
                    if (key < bestKey) {
                        bestKey = key;
                        best = s;
                        bestFps = fps;
                    }
                }
            }
            if (best == null) {
                return;
            }
            Size pick = best.clone();
            pick.fps = bestFps;
            Size cur = this.helper.getPreviewSize();
            if (cur == null || cur.width != pick.width || cur.height != pick.height
                    || cur.fps != pick.fps || cur.type != pick.type) {
                this.helper.setPreviewSize(pick);
            }
            Log.d(TAG, "using " + pick.width + "x" + pick.height + "@" + pick.fps + " type=" + pick.type);
            if (pick.width != WANT_W || pick.height != WANT_H || pick.fps != WANT_FPS) {
                toast("Video: 1080p60 not offered, using " + pick.width + "x" + pick.height + "@" + pick.fps + " " + fmtName(pick.type));
            }
        } catch (Exception e) {
            Log.e(TAG, "mode selection failed: " + e.getMessage());
        }
    }

    private void startPreviewIfReady() {
        if (this.helper == null || !this.cameraOpen || this.surface == null || this.previewing) {
            return;
        }
        try {
            this.helper.addSurface(this.surface, false);
            this.helper.startPreview();
            this.previewing = true;
            Log.d(TAG, "preview started");
        } catch (Exception e) {
            Log.e(TAG, "startPreview failed: " + e.getMessage());
            toast("Video: preview failed (" + e.getMessage() + ")");
        }
    }

    /** The video library while a picture is showing, for VideoRec. */
    ICameraHelper camera() { return this.previewing ? this.helper : null; }

    private void stopPreview() {
        if (this.previewing) {
            VideoRec.stop("The video stopped");
            this.previewing = false;
            try {
                if (this.helper != null) {
                    if (this.surface != null) {
                        this.helper.removeSurface(this.surface);
                    }
                    this.helper.stopPreview();
                }
            } catch (Exception e) {
            }
        }
    }

    private static String fmtName(int type) {
        return type == 6 ? "MJPEG" : type == 4 ? "YUYV" : type == 16 ? "H264" : "type" + type;
    }

    static boolean isVideoDevice(UsbDevice d) {
        if (d == null) {
            return false;
        }
        if (d.getDeviceClass() == 14) {
            return true;
        }
        for (int i = 0; i < d.getInterfaceCount(); i++) {
            if (d.getInterface(i).getInterfaceClass() == 14) {
                return true;
            }
        }
        return false;
    }

    private static String describe(UsbDevice d) {
        return d == null ? "null" : String.format("vid=0x%04X pid=0x%04X", Integer.valueOf(d.getVendorId()), Integer.valueOf(d.getProductId()));
    }

    private void toast(final String msg) {
        this.act.runOnUiThread(() -> Toast.makeText(this.act, msg, 1).show());
    }
}
