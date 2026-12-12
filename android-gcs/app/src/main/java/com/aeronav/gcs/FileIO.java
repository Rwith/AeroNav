package com.aeronav.gcs;

import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Mission file import/export through the system file picker (Storage Access Framework).
 * The page calls Android.saveFile(name, text) / Android.openFile(); the result comes back
 * as window.onFileResult(mode, ok, name, text) — mode 1 = saved, 2 = opened.
 */
final class FileIO implements Runnable {
    static final int REQ_BASE = 7300;
    static final int MAX_BYTES = 2 * 1024 * 1024;

    /** Text waiting to be written once the user picks where to save it. */
    static String pending;

    final MainActivity act;
    final int mode;
    final String name;

    FileIO(MainActivity act, int mode, String name) {
        this.act = act;
        this.mode = mode;
        this.name = name;
    }

    @Override
    public void run() {
        Intent i;
        if (mode == 1) {
            i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            i.setType("application/octet-stream");
            i.putExtra(Intent.EXTRA_TITLE, name);
        } else {
            i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.setType("*/*");
        }
        i.addCategory(Intent.CATEGORY_OPENABLE);
        // Opening the picker is not the user leaving the app: don't drop into picture-in-picture.
        i.addFlags(Intent.FLAG_ACTIVITY_NO_USER_ACTION);
        try {
            act.startActivityForResult(i, REQ_BASE + mode);
        } catch (Exception e) {
            done(act, mode, false, "", "");
        }
    }

    /** Called from MainActivity.onActivityResult. */
    static void result(MainActivity act, int req, int res, Intent data) {
        if (req < REQ_BASE + 1 || req > REQ_BASE + 2) return;
        int mode = req - REQ_BASE;
        String name = "", text = "";
        boolean ok = false;
        Uri uri;
        if (res == -1 && data != null && (uri = data.getData()) != null) {
            try {
                ContentResolver cr = act.getContentResolver();
                if (mode == 1) {
                    OutputStream os = cr.openOutputStream(uri, "w");
                    String s = pending != null ? pending : "";
                    os.write(s.getBytes("UTF-8"));
                    os.close();
                    ok = true;
                } else {
                    InputStream is = cr.openInputStream(uri);
                    ByteArrayOutputStream bo = new ByteArrayOutputStream();
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = is.read(buf)) > 0) {
                        bo.write(buf, 0, n);
                        if (bo.size() > MAX_BYTES) break;
                    }
                    is.close();
                    text = bo.toString("UTF-8");
                    name = uri.getLastPathSegment();
                    if (name == null) name = "";
                    ok = true;
                }
            } catch (Exception e) {
                ok = false;
                name = "";
                text = "";
            }
        }
        pending = null;
        done(act, mode, ok, name, text);
    }

    static void done(MainActivity act, int mode, boolean ok, String name, String text) {
        act.jsCall("window.onFileResult&&onFileResult(" + mode + "," + ok + ",'"
                + MainActivity.jsString(name) + "','" + MainActivity.jsString(text) + "')");
    }
}
