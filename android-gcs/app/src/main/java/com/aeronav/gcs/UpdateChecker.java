package com.aeronav.gcs;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import android.util.Log;
import androidx.core.content.FileProvider;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

public class UpdateChecker {
    private static final int CONNECT_TIMEOUT_MS = 8000;
    private static final Pattern DIGIT_RUN = Pattern.compile("(\\d+)");
    private static final String FILEPROVIDER_AUTHORITY = "com.aeronav.gcs.fileprovider";
    private static final int READ_TIMEOUT_MS = 8000;
    private static final String RELEASES_URL = "https://api.github.com/repos/Rwith/AeroNav/releases?per_page=30";
    private static final String TAG = "AeroNavUpdater";
    private final Activity activity;
    private final ExecutorService exec = Executors.newSingleThreadExecutor();
    public volatile String latestApkUrl;
    /** Set when the update found is an AeroNav.update file (no install needed), null when it's an APK. */
    public volatile String latestPageUrl;
    public volatile String latestJson;
    /** Set by Android.cancelUpdate(); the download loop stops with "Cancelled". */
    static volatile boolean cancel;
    public volatile String latestNotes;
    public volatile String latestVersion;

    public interface Callback {
        void onError(String str);

        void onResult(boolean z, String str, String str2);
    }

    public interface ProgressCallback {
        void onComplete();

        void onError(String str);

        void onProgress(int i, int i2);
    }

    public UpdateChecker(Activity activity) {
        this.activity = activity;
    }

    public void shutdown() {
        this.exec.shutdownNow();
    }

    public void checkAsync(final String currentVersion, final Callback cb) {
        this.exec.submit(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(RELEASES_URL);
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
                conn.setReadTimeout(READ_TIMEOUT_MS);
                conn.setRequestProperty("Accept", "application/vnd.github+json");
                conn.setRequestProperty("User-Agent", "AeroNavGCS-Updater");
                int code = conn.getResponseCode();
                if (code == 404) {
                    // No releases published yet
                    cb.onResult(false, null, null);
                    return;
                }
                if (code != 200) {
                    cb.onError("GitHub returned HTTP " + code);
                    return;
                }
                String body = readAll(conn.getInputStream());
                // The repo also holds desktop releases (and "latest" belongs to the desktop updater),
                // so pick the newest non-draft release that has an .apk attached.
                JSONObject root = pickRelease(body);
                this.latestPageUrl = null;
                if (page(body, currentVersion, cb)) {
                    return;
                }
                if (root == null) {
                    cb.onResult(false, null, null);
                    return;
                }
                String tag = root.optString("tag_name", "");
                String notes = root.optString("body", "");
                String apkUrl = pickApkAsset(root.optJSONArray("assets"));
                String latest = stripV(tag);
                this.latestVersion = latest;
                this.latestNotes = notes;
                this.latestApkUrl = apkUrl;
                this.latestJson = root.toString();   // release name, date, size and link for the Updates page
                boolean newer = isNewer(latest, currentVersion) && isNewer(latest, PageUpdate.built());
                Log.i(TAG, "Latest=" + latest + " current=" + currentVersion + " newer=" + newer + " apk=" + apkUrl);
                cb.onResult(newer && apkUrl != null, latest, notes);
            } catch (Exception e) {
                Log.w(TAG, "checkAsync error: " + e.getMessage());
                cb.onError(e.getMessage() != null ? e.getMessage() : e.toString());
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        });
    }

    /** The newest AeroNav.update: true (and reported) when it's newer than the running page and this app can use it. */
    private boolean page(String body, String running, Callback cb) {
        try {
            JSONObject r = pick(body, ".update");
            if (r == null || !isNewer(stripV(r.optString("tag_name", "")), running)) {
                return false;
            }
            String url = pickAsset(r.optJSONArray("assets"), ".update");
            PageFile f = PageFile.head(PageUpdate.fetch(url, null));
            if (f.android > PageUpdate.SHELL || !isNewer(f.version, running)
                    || f.version.equals(PageUpdate.prefs(this.activity).getString("bad", ""))) {
                return false;
            }
            this.latestVersion = f.version;
            this.latestNotes = r.optString("body", "");
            this.latestJson = r.toString();
            this.latestPageUrl = url;
            cb.onResult(true, f.version, this.latestNotes);
            return true;
        } catch (Exception e) {
            Log.w(TAG, "update file: " + e.getMessage());
            return false;
        }
    }

    public void downloadAndInstall(final String apkUrl, final ProgressCallback progress) {
        this.exec.submit(() -> {
            HttpURLConnection conn = null;
            try {
                File dir = new File(this.activity.getExternalCacheDir(), "updates");
                if (!dir.exists() && !dir.mkdirs()) {
                    progress.onError("Cannot create download directory");
                    return;
                }
                // Clear out any previous download
                File[] stale = dir.listFiles();
                if (stale != null) {
                    for (File f : stale) {
                        f.delete();
                    }
                }
                File apk = new File(dir, "aeronav-update.apk");

                URL url = new URL(apkUrl);
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
                conn.setReadTimeout(60000);
                conn.setInstanceFollowRedirects(true);
                conn.setRequestProperty("Accept", "application/octet-stream");
                conn.setRequestProperty("User-Agent", "AeroNavGCS-Updater");
                int code = conn.getResponseCode();
                if (code != 200) {
                    progress.onError("Download failed: HTTP " + code);
                    return;
                }
                int total = conn.getContentLength();
                try (InputStream in = conn.getInputStream();
                     FileOutputStream out = new FileOutputStream(apk)) {
                    byte[] buf = new byte[65536];
                    int written = 0;
                    int lastReport = 0;
                    int n;
                    while (true) {
                        if (cancel) throw new java.io.IOException("Cancelled");
                        if ((n = in.read(buf)) <= 0) break;
                        out.write(buf, 0, n);
                        written += n;
                        // Report roughly every 2%
                        if (total > 0 && written - lastReport > total / 50) {
                            lastReport = written;
                            progress.onProgress(written, total);
                        }
                    }
                    out.flush();
                }
                progress.onProgress(total > 0 ? total : 1, total > 0 ? total : 1);

                Uri uri = FileProvider.getUriForFile(this.activity, FILEPROVIDER_AUTHORITY, apk);
                final Intent install = new Intent(Intent.ACTION_VIEW);
                install.setDataAndType(uri, "application/vnd.android.package-archive");
                install.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                this.activity.runOnUiThread(() -> {
                    try {
                        if (!this.activity.getPackageManager().canRequestPackageInstalls()) {
                            Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    Uri.parse("package:" + this.activity.getPackageName()));
                            settings.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            this.activity.startActivity(settings);
                            progress.onError("Permission required: enable install for AeroNav GCS, then try again");
                            return;
                        }
                        this.activity.startActivity(install);
                        progress.onComplete();
                    } catch (Exception e) {
                        progress.onError("Installer launch failed: " + e.getMessage());
                    }
                });
            } catch (Exception e) {
                Log.e(TAG, "downloadAndInstall error", e);
                progress.onError(e.getMessage() != null ? e.getMessage() : e.toString());
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        });
    }

    private static String readAll(InputStream in) throws Exception {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(in, "UTF-8"))) {
            String line;
            while ((line = r.readLine()) != null) {
                sb.append(line).append('\n');
            }
        }
        return sb.toString();
    }

    private static String pickApkAsset(JSONArray assets) {
        return pickAsset(assets, ".apk");
    }

    static String pickAsset(JSONArray assets, String ext) {
        if (assets == null) {
            return null;
        }
        for (int i = 0; i < assets.length(); i++) {
            JSONObject a = assets.optJSONObject(i);
            if (a != null) {
                String name = a.optString("name", "");
                if (name.toLowerCase().endsWith(ext)) {
                    String u = a.optString("browser_download_url", "");
                    if (!u.isEmpty()) {
                        return u;
                    }
                } else {
                    continue;
                }
            }
        }
        return null;
    }

    /** Newest non-draft, non-prerelease release with an .apk asset, by version number in its tag. */
    static JSONObject pickRelease(String body) throws Exception {
        return pick(body, ".apk");
    }

    static JSONObject pick(String body, String ext) throws Exception {
        JSONArray arr = new JSONArray(body);
        JSONObject best = null;
        String bestV = "";
        for (int i = 0; i < arr.length(); i++) {
            JSONObject r = arr.optJSONObject(i);
            if (r == null || r.optBoolean("draft") || r.optBoolean("prerelease")
                    || pickAsset(r.optJSONArray("assets"), ext) == null) {
                continue;
            }
            String v = stripV(r.optString("tag_name", ""));
            if (best == null || isNewer(v, bestV)) {
                best = r;
                bestV = v;
            }
        }
        return best;
    }

    /** Version part of a tag: drops any prefix before the first digit ("v2026.12.7", "android-v2026.12.7"). */
    private static String stripV(String tag) {
        if (tag == null) {
            return "";
        }
        int i = 0;
        while (i < tag.length() && !Character.isDigit(tag.charAt(i))) {
            i++;
        }
        return tag.substring(i);
    }

    static boolean isNewer(String a, String b) {
        if (a == null || a.isEmpty()) {
            return false;
        }
        if (b == null || b.isEmpty()) {
            return true;
        }
        int[] av = parts(a);
        int[] bv = parts(b);
        int n = Math.max(av.length, bv.length);
        int i = 0;
        while (i < n) {
            int x = i < av.length ? av[i] : 0;
            int y = i < bv.length ? bv[i] : 0;
            if (x != y) {
                if (x <= y) {
                    return false;
                }
                return true;
            }
            i++;
        }
        return false;
    }

    private static int[] parts(String v) {
        List<Integer> out = new ArrayList<>();
        Matcher m = DIGIT_RUN.matcher(v);
        while (m.find()) {
            try {
                out.add(Integer.valueOf(Integer.parseInt(m.group(1))));
            } catch (NumberFormatException e) {
            }
        }
        int[] arr = new int[out.size()];
        for (int i = 0; i < arr.length; i++) {
            arr[i] = out.get(i).intValue();
        }
        return arr;
    }
}
