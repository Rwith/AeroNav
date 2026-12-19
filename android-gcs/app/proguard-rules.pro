# Keep the JavaScript bridge methods called from gcs.html
-keepclassmembers class com.aeronav.gcs.MainActivity$Bridge {
    @android.webkit.JavascriptInterface <methods>;
}
