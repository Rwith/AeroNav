package com.aeronav.gcs;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Map;

/**
 * Runs the app page from the newest AeroNav.update, or the one built into the APK.
 *
 * An update is unpacked beside the page in use and only takes over from the page's own "Update" (never while armed).
 * It then has to say it is running (Android.pageReady). If it doesn't within 20 seconds, or the app is started twice
 * without that, the version before it comes back and the failed one isn't offered again.
 * A newer APK always wins over an older update file.
 */
final class PageUpdate implements Runnable {
    /** What the page can ask of this app. Goes up by one when Bridge gets something a page can't do without. */
    static final int SHELL = 1;
    static final int WAIT_MS = 20000;
    private static final String TAG = "AeroNavPage";
    private static volatile String run;

    private final MainActivity act;
    private final int job;          // 0 load · 1 switch over · 2 has it started? · 3 download
    private final String arg;

    PageUpdate(MainActivity act, int job, String arg) {
        this.act = act;
        this.job = job;
        this.arg = arg;
    }

    static String built() { return BuildConfig.VERSION_NAME; }
    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("page", 0); }
    static File dir(Context c) { return new File(c.getFilesDir(), "page"); }

    /** The version on the screen. */
    static String running(Context c) {
        String r = run;
        if (r != null) return r;
        String cur = prefs(c).getString("cur", "");
        return UpdateChecker.isNewer(cur, built()) ? cur : built();
    }

    /** Picks the page to load, and counts the start until the page confirms it. */
    static String pick(Context c) {
        SharedPreferences p = prefs(c);
        for (int i = 0; i < 3; i++) {
            String cur = p.getString("cur", "");
            if (cur.isEmpty()) break;
            if (!UpdateChecker.isNewer(cur, built())) {             // the APK has caught up: its own page is newer
                p.edit().remove("cur").remove("prev").remove("bad").putInt("tries", 0).commit();
                wipe(dir(c));
                break;
            }
            int tries = p.getInt("tries", 0);
            File f = new File(new File(dir(c), cur), "gcs.html");
            if (tries < (p.getBoolean("ok", false) ? 4 : 2) && f.isFile()) {
                p.edit().putInt("tries", tries + 1).commit();
                run = cur;
                return "file://" + f.getAbsolutePath();
            }
            back(c);
        }
        run = built();
        return "file:///android_asset/gcs.html";
    }

    /** Back to the version before this one. */
    static void back(Context c) {
        SharedPreferences p = prefs(c);
        String cur = p.getString("cur", ""), prev = p.getString("prev", "");
        boolean had = UpdateChecker.isNewer(prev, built()) && new File(new File(dir(c), prev), "gcs.html").isFile();
        Log.w(TAG, cur + " didn't start, back to " + (had ? prev : built()));
        p.edit().putString("bad", cur).putString("cur", had ? prev : "").putString("prev", "").putInt("tries", 0).putBoolean("ok", true).commit();
        if (!cur.isEmpty()) wipe(new File(dir(c), cur));
    }

    /** Checks an update file and unpacks it, ready to switch to. Returns "" or what is wrong with it. */
    static synchronized String install(Context c, byte[] b) {
        try {
            PageFile f = PageFile.open(b);
            if (f.android > SHELL) return "This update needs the new AeroNav app (APK) first";
            if (!UpdateChecker.isNewer(f.version, running(c))) return "You already have " + running(c) + ", and this file is " + f.version;
            File d = dir(c), tmp = new File(d, "new"), to = new File(d, f.version);
            wipe(tmp);
            if (!tmp.mkdirs()) throw new IOException("No room to save the update");
            for (Map.Entry<String, byte[]> e : f.files.entrySet()) {
                try (FileOutputStream o = new FileOutputStream(new File(tmp, e.getKey()))) {
                    o.write(e.getValue());
                    o.getFD().sync();
                }
            }
            wipe(to);
            if (!tmp.renameTo(to)) throw new IOException("Couldn't save the update");
            prefs(c).edit().putString("next", f.version).commit();
            return "";
        } catch (Exception e) {
            Log.w(TAG, "install: " + e);
            return e instanceof IOException && e.getMessage() != null ? e.getMessage() : "The update file is damaged";
        }
    }

    /** Makes the unpacked update the one to run. False while armed, or with nothing waiting. */
    static synchronized boolean take(Context c) {
        SharedPreferences p = prefs(c);
        String next = p.getString("next", "");
        if (LinkService.Tele.armed || next.isEmpty() || !new File(new File(dir(c), next), "gcs.html").isFile()) return false;
        p.edit().putString("prev", p.getString("cur", "")).putString("cur", next).remove("next").putInt("tries", 0).putBoolean("ok", false).commit();
        return true;
    }

    /** The page is up and running. Older versions can go, except the one before it. */
    static void ready(Context c, String v) {
        SharedPreferences p = prefs(c);
        String cur = p.getString("cur", "");
        if (!v.equals(running(c)) || !v.equals(cur)) return;
        p.edit().putInt("tries", 0).putBoolean("ok", true).commit();
        String prev = p.getString("prev", ""), next = p.getString("next", "");
        File[] l = dir(c).listFiles();
        if (l != null) for (File f : l) if (!f.getName().equals(cur) && !f.getName().equals(prev) && !f.getName().equals(next)) wipe(f);
    }

    static String info(Context c, String kind) {
        SharedPreferences p = prefs(c);
        String r = running(c);
        return "{\"shell\":" + SHELL + ",\"v\":\"" + r + "\",\"base\":\"" + built() + "\",\"bad\":\"" + p.getString("bad", "") + "\",\"kind\":\"" + kind
                + "\",\"ok\":" + (r.equals(built()) || p.getBoolean("ok", false)) + "}";
    }

    static void wipe(File f) {
        File[] l = f.listFiles();
        if (l != null) for (File x : l) wipe(x);
        f.delete();
    }

    // ── Called from MainActivity ──

    /** First load of the page. */
    static void load(MainActivity act) {
        act.webView.getSettings().setAllowFileAccess(true);      // updates live in the app's own folder
        String u = pick(act);
        act.webView.loadUrl(u);
        if (!prefs(act).getBoolean("ok", true) && !u.contains("android_asset")) act.webView.postDelayed(new PageUpdate(act, 2, run), WAIT_MS);
    }

    /** Update button: true when the last check found an update file (false: it's an APK). */
    static boolean start(MainActivity act) {
        String u = act.updater == null ? null : act.updater.latestPageUrl;
        if (u == null) return false;
        act.exec.submit(new PageUpdate(act, 3, u));
        return true;
    }

    static boolean go(MainActivity act) {
        if (!take(act)) return false;
        act.runOnUiThread(new PageUpdate(act, 0, null));
        return true;
    }

    @Override
    public void run() {
        if (job == 0) {
            load(act);
        } else if (job == 2) {
            SharedPreferences p = prefs(act);
            if (arg.equals(p.getString("cur", "")) && !p.getBoolean("ok", false) && !act.isDestroyed()) {
                back(act);
                load(act);
            }
        } else if (job == 3) {
            String err;
            try {
                err = install(act, fetch(arg, act));
            } catch (Exception e) {
                err = e.getMessage() != null ? e.getMessage() : e.toString();
            }
            say(act, err.isEmpty() ? "ready" : "error", err.isEmpty() ? prefs(act).getString("next", "") : err);
        }
    }

    private static void say(MainActivity act, String state, String what) {
        act.jsCall("window.onUpdateStatus&&window.onUpdateStatus('" + state + "','" + MainActivity.jsString(what) + "')");
    }

    /** Downloads the file; with act == null only its start, to see which version it is and what it needs. */
    static byte[] fetch(String url, MainActivity act) throws IOException {
        if (!url.startsWith("https://github.com/")) throw new IOException("Not a GitHub address");
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(8000);
            c.setReadTimeout(act == null ? 8000 : 60000);
            c.setRequestProperty("Accept", "application/octet-stream");
            c.setRequestProperty("User-Agent", "AeroNavGCS-Updater");
            if (c.getResponseCode() != 200) throw new IOException("Download failed: HTTP " + c.getResponseCode());
            return read(c.getInputStream(), c.getContentLength(), act);
        } finally {
            c.disconnect();
        }
    }

    static byte[] read(InputStream in, int total, MainActivity act) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        byte[] buf = new byte[32768];
        int n, last = -1;
        while ((n = in.read(buf, 0, act == null ? 4096 : buf.length)) > 0) {
            o.write(buf, 0, n);
            if (act == null) {
                if (o.size() >= 16384) break;
                continue;
            }
            if (UpdateChecker.cancel) throw new IOException("Cancelled");
            if (o.size() > PageFile.MAX) throw new IOException("The update file is too big");
            int pct = total > 0 ? (int) (o.size() * 100L / total) : 0;
            if (pct != last) say(act, "downloading", String.valueOf(last = pct));
        }
        if (act != null && total > 0 && o.size() != total) throw new IOException("The download stopped early");
        return o.toByteArray();
    }
}
