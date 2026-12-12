package com.aeronav.gcs;

import android.content.Intent;
import android.net.Uri;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebView;
import android.webkit.WebChromeClient;

/**
 * The page's WebChromeClient. Lets the AR finder use the phone's back camera through
 * getUserMedia: only video capture, and only once Android has granted CAMERA to the app.
 * As a Runnable (Android.requestCamera) it asks for CAMERA and reports to window.onCameraPerm(ok).
 */
final class Chrome extends WebChromeClient implements Runnable {
    static final int REQ_CAMERA = 79;
    static final int REQ_FILES = 80;
    /** The page's pending <input type="file"> request. */
    static ValueCallback<Uri[]> files;
    final MainActivity act;

    Chrome(MainActivity act) {
        this.act = act;
    }

    static void reportCamera(MainActivity act, boolean ok) {
        act.jsCall("window.onCameraPerm&&onCameraPerm(" + ok + ")");
    }

    @Override
    public void onPermissionRequest(PermissionRequest request) {
        boolean video = false;
        for (String r : request.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) video = true;
        }
        if (video && act.checkSelfPermission("android.permission.CAMERA") == 0) {
            request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        } else {
            request.deny();
        }
    }

    @Override
    public void run() {
        if (act.checkSelfPermission("android.permission.CAMERA") != 0) {
            act.requestPermissions(new String[]{"android.permission.CAMERA"}, REQ_CAMERA);
        } else {
            reportCamera(act, true);
        }
    }

    /** <input type="file">: the system document picker (any type; extension filters don't map to MIME types). */
    @Override
    public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
        if (files != null) files.onReceiveValue(null);
        files = cb;
        try {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("*/*");
            i.addFlags(Intent.FLAG_ACTIVITY_NO_USER_ACTION);
            act.startActivityForResult(i, REQ_FILES);
            return true;
        } catch (Throwable t) {
            files = null;
            return false;
        }
    }

    static void fileResult(MainActivity act, int req, int res, Intent data) {
        if (req != REQ_FILES || files == null) return;
        ValueCallback<Uri[]> cb = files;
        files = null;
        cb.onReceiveValue(FileChooserParams.parseResult(res, data));
    }
}
