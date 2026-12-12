package com.aeronav.gcs;

import android.content.Context;
import android.content.Intent;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.util.Log;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Flight backups in a folder the user picks (Storage Access Framework tree). The app keeps a
 * persistable write grant, so later writes need no picker; the files survive uninstalling the app.
 * Page API: Android.pickBackupFolder() → window.onBackupFolder(name), backupFolder(),
 * backupWrite(name, text), backupList() ("name\tsize\tmodified\n"…), backupRead(name).
 */
final class Backup implements Runnable {
    static final int REQ = 7310;
    static final String PREF = "backup_tree";

    final MainActivity act;

    Backup(MainActivity act) { this.act = act; }

    /** Opens the system folder picker. */
    @Override
    public void run() {
        Intent i = new Intent("android.intent.action.OPEN_DOCUMENT_TREE");
        // read | write | persistable grant | not "user leaving" (no picture-in-picture)
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_ACTIVITY_NO_USER_ACTION);
        try {
            act.startActivityForResult(i, REQ);
        } catch (Exception e) {
            act.jsCall("window.onBackupFolder&&onBackupFolder('')");
        }
    }

    static void result(MainActivity act, int req, int res, Intent data) {
        if (req != REQ) return;
        String name = "";
        Uri u;
        if (res == -1 && data != null && (u = data.getData()) != null) {
            try {
                act.getContentResolver().takePersistableUriPermission(u, 3);
                act.getSharedPreferences("aeronav", 0).edit().putString(PREF, u.toString()).commit();
                name = folderName(act);
            } catch (Throwable t) {
                name = "";
            }
        }
        act.jsCall("window.onBackupFolder&&onBackupFolder('" + MainActivity.jsString(name) + "')");
    }

    /** The chosen folder, only while we still hold write permission for it. */
    static Uri tree(Context c) {
        String s = c.getSharedPreferences("aeronav", 0).getString(PREF, null);
        if (s == null) return null;
        Uri u = Uri.parse(s);
        for (UriPermission p : c.getContentResolver().getPersistedUriPermissions())
            if (p.getUri().equals(u) && p.isWritePermission()) return u;
        return null;
    }

    static String folderName(Context c) {
        try {
            Uri t = tree(c);
            if (t == null) return "";
            String id = DocumentsContract.getTreeDocumentId(t);
            int k = id.indexOf(':');
            if (k >= 0) id = id.substring(k + 1);
            return id.length() == 0 ? "Phone storage" : id;
        } catch (Throwable e) {
            return "";
        }
    }

    static Cursor kids(Context c, Uri t, String[] cols) {
        Uri kids = DocumentsContract.buildChildDocumentsUriUsingTree(t, DocumentsContract.getTreeDocumentId(t));
        return c.getContentResolver().query(kids, cols, null, null, null);
    }

    static Uri find(Context c, Uri t, String name) {
        Cursor q = kids(c, t, new String[]{"document_id", "_display_name"});
        if (q == null) return null;
        Uri out = null;
        while (q.moveToNext()) {
            if (name.equals(q.getString(1))) { out = DocumentsContract.buildDocumentUriUsingTree(t, q.getString(0)); break; }
        }
        q.close();
        return out;
    }

    static boolean write(Context c, String name, String text) {
        try {
            Uri t = tree(c);
            if (t == null) return false;
            Uri doc = find(c, t, name);
            if (doc == null) {
                doc = DocumentsContract.createDocument(c.getContentResolver(),
                        DocumentsContract.buildDocumentUriUsingTree(t, DocumentsContract.getTreeDocumentId(t)), "application/json", name);
                if (doc == null) return false;
            }
            OutputStream os = c.getContentResolver().openOutputStream(doc, "wt");
            os.write(text.getBytes("UTF-8"));
            os.close();
            return true;
        } catch (Throwable e) {
            Log.w("AeroNavBackup", "write failed", e);
            return false;
        }
    }

    static String list(Context c) {
        StringBuilder sb = new StringBuilder();
        try {
            Uri t = tree(c);
            Cursor q;
            if (t != null && (q = kids(c, t, new String[]{"_display_name", "_size", "last_modified"})) != null) {
                while (q.moveToNext())
                    sb.append(q.getString(0)).append('\t').append(q.getLong(1)).append('\t').append(q.getLong(2)).append('\n');
                q.close();
            }
        } catch (Throwable ignored) { }
        return sb.toString();
    }

    static String read(Context c, String name) {
        try {
            Uri t = tree(c), d;
            if (t == null || (d = find(c, t, name)) == null) return "";
            InputStream is = c.getContentResolver().openInputStream(d);
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) > 0) {
                bo.write(buf, 0, n);
                if (bo.size() > 8 * 1024 * 1024) break;
            }
            is.close();
            return bo.toString("UTF-8");
        } catch (Throwable e) {
            return "";
        }
    }
}
