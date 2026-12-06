# AeroNav GCS (Android) — recovered source

Recovered on 2026-12-06 from the debug APK `AeroNav_GCS.apk`, version 2026.7.19 (versionCode 26071900).

## What's here

| Path | Status |
|---|---|
| `app/src/main/assets/` (`gcs.html`, `minimap.html`, `qrcode.js`, `pdef_*.json`, Leaflet) | **Byte-for-byte original.** The whole GCS UI, including your comments. |
| `app/src/main/java/com/aeronav/gcs/*.java` | **Decompiled from the APK, then cleaned up.** The logic, class names, method names and field names are yours. Your comments are gone. |
| `app/src/main/res/xml/` (USB device filter, FileProvider paths) | Original. |
| `AndroidManifest.xml`, Gradle files | Rebuilt to match the APK (AGP 8.2.2, compileSdk 34, minSdk 26). |

## Hand-reconstructed parts (check these first)

The decompiler couldn't turn these back into clean Java, so I rewrote them from the raw bytecode:

- `VideoFeed.chooseMode()` scores each UVC mode by distance from 1920x1080, then prefers MJPEG, then picks the frame rate closest to 60.
- `UpdateChecker.checkAsync()` / `downloadAndInstall()` use the same requests, timeouts, messages and install flow as before, rewritten as try-with-resources/finally.
- `MainActivity.heartbeatCrcValid()` was written out as straight-line nested calls by the decompiler, and is now a loop that gives the same result.

Other cleanup: lambdas and anonymous classes were restored, constants the decompiler had replaced with unrelated library fields (hutool / kotlin) were put back as literals, and `private` modifiers were restored.

## Building

Open the folder in Android Studio and let it sync. If it asks, let it generate the Gradle wrapper. The source passed a Java syntax check, but there was no Android SDK available during recovery, so it hasn't been compiled yet. Expect at most a few small fixes on the first build.

Library versions: AppCompat 1.6.1 and Core 1.13.1 come from the APK's metadata. The versions of usb-serial-for-android (3.8.1) and UVCAndroid (1.0.7) are best matches, so adjust them if you pinned different ones.

The in-app updater reads releases from `github.com/Rwith/AeroNav`.
