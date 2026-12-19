package com.aeronav.gcs;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;

/**
 * One flight-controller log (.bin) being downloaded. Goes to the flight backup folder when the
 * user has chosen one, otherwise to Download/AeroNav. Writes are positional, so LOG_DATA packets
 * re-requested after a drop land at their own offset.
 * Page API: Android.logOpen(name) → where ("" = failed), logWrite(offset, base64), logClose(keep) → where.
 * All calls arrive on the WebView's JavaBridge thread, one at a time.
 */
final class LogFile {
    static ParcelFileDescriptor pfd;
    static FileChannel ch;
    static Uri uri;
    static boolean media;
    static String where;

    static String open(Context c, String name) {
        close(c, false);
        try {
            ContentResolver cr = c.getContentResolver();
            Uri t = Backup.tree(c), u;
            String w;
            boolean m;
            if (t != null) {
                u = Backup.find(c, t, name);
                if (u == null)
                    u = DocumentsContract.createDocument(cr,
                            DocumentsContract.buildDocumentUriUsingTree(t, DocumentsContract.getTreeDocumentId(t)),
                            "application/octet-stream", name);
                w = Backup.folderName(c);
                m = false;
            } else {
                if (Build.VERSION.SDK_INT < 29) return "";
                ContentValues v = new ContentValues();
                v.put("_display_name", name);
                v.put("mime_type", "application/octet-stream");
                v.put("relative_path", "Download/AeroNav");
                v.put("is_pending", Integer.valueOf(1));
                u = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                w = "Download/AeroNav";
                m = true;
            }
            if (u == null) return "";
            uri = u;
            media = m;
            where = w;
            pfd = cr.openFileDescriptor(u, "rw");
            ch = new FileOutputStream(pfd.getFileDescriptor()).getChannel();
            ch.truncate(0);
            return w;
        } catch (Throwable e) {
            Log.w("AeroNavLog", "open failed", e);
            close(c, false);
            return "";
        }
    }

    static boolean write(double ofs, String b64) {
        FileChannel c = ch;
        if (c == null) return false;
        try {
            ByteBuffer b = ByteBuffer.wrap(Base64.decode(b64, 0));
            long p = (long) ofs;
            while (b.hasRemaining()) p += c.write(b, p);
            return true;
        } catch (Throwable e) {
            return false;
        }
    }

    /** Finishes the file (keep) or deletes the partial one. Returns where it went, or "". */
    static String close(Context c, boolean keep) {
        String w = where;
        if (ch != null) try { ch.close(); } catch (Throwable ignored) { }
        if (pfd != null) try { pfd.close(); } catch (Throwable ignored) { }
        if (uri != null) {
            try {
                ContentResolver cr = c.getContentResolver();
                if (!keep) {
                    if (media) cr.delete(uri, null, null);
                    else DocumentsContract.deleteDocument(cr, uri);
                } else if (media) {
                    ContentValues v = new ContentValues();
                    v.put("is_pending", Integer.valueOf(0));
                    cr.update(uri, v, null, null);
                }
            } catch (Throwable ignored) { }
        }
        ch = null;
        pfd = null;
        uri = null;
        where = null;
        return keep && w != null ? w : "";
    }
}
