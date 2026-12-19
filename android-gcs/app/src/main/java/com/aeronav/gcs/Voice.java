package com.aeronav.gcs;

import android.speech.tts.TextToSpeech;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Voice callouts through Android's text-to-speech.
 *  - Android.speakWith(text, urgent, voiceName, rate, pitch): speak with a chosen voice ("" = phone default);
 *    urgent callouts interrupt whatever is being said.
 *  - Android.listVoices(): replies with window.onVoices([{n, l, q, net, ni}], defaultVoiceName).
 * The engine starts on first use and reports back with window.onVoiceState(ok). Needs the
 * TTS_SERVICE <queries> entry in the manifest (Android 11+ package visibility).
 */
final class Voice implements Runnable, TextToSpeech.OnInitListener {
    static TextToSpeech tts;
    static boolean ready;
    static Voice pending;        // request waiting for the engine to start
    static String curName;       // voice currently set on the engine

    final MainActivity act;
    String text;                 // null (and !list) = shut the engine down
    boolean flush;
    boolean list;
    String vname;
    float rate = 1.0f;
    float pitch = 1.0f;

    Voice(MainActivity act, String text, boolean flush) {
        this.act = act;
        this.text = text;
        this.flush = flush;
    }

    @Override
    public void run() {
        if (!list && text == null) {
            if (tts != null) { tts.shutdown(); tts = null; curName = null; ready = false; }
            return;
        }
        if (tts == null) {
            pending = this;
            tts = new TextToSpeech(act.getApplicationContext(), this);
            curName = null;
        } else if (ready) {
            doIt();
        } else {
            pending = this;
        }
    }

    void doIt() {
        if (list) { sendList(); return; }
        if (tts == null) return;
        try {
            applyVoice(tts, vname);
            tts.setSpeechRate(rate);
            tts.setPitch(pitch);
            tts.speak(text, flush ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, null, "gcs");
        } catch (Exception ignored) {
        }
    }

    static void applyVoice(TextToSpeech t, String name) {
        if (name == null) name = "";
        if (name.equals(curName)) return;
        if (name.length() == 0) {
            android.speech.tts.Voice d = t.getDefaultVoice();
            if (d != null) t.setVoice(d);
            curName = name;
            return;
        }
        Set<android.speech.tts.Voice> voices = t.getVoices();
        if (voices == null) return;
        for (android.speech.tts.Voice v : voices) {
            if (name.equals(v.getName())) { t.setVoice(v); curName = name; return; }
        }
    }

    void sendList() {
        if (tts == null) return;
        try {
            JSONArray arr = new JSONArray();
            Set<android.speech.tts.Voice> voices = tts.getVoices();
            if (voices != null) {
                for (android.speech.tts.Voice v : voices) {
                    JSONObject o = new JSONObject();
                    o.put("n", v.getName());
                    o.put("l", v.getLocale().toLanguageTag());
                    o.put("q", v.getQuality());
                    o.put("net", v.isNetworkConnectionRequired());
                    Set<String> f = v.getFeatures();
                    o.put("ni", f != null && f.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED));
                    arr.put(o);
                }
            }
            android.speech.tts.Voice d = tts.getDefaultVoice();
            act.jsCall("window.onVoices&&onVoices(" + arr + "," + JSONObject.quote(d != null ? d.getName() : "") + ")");
        } catch (Exception e) {
            act.jsCall("window.onVoices&&onVoices([],'')");
        }
    }

    @Override
    public void onInit(int status) {
        boolean ok = status == TextToSpeech.SUCCESS;
        ready = ok;
        Voice p = pending;
        pending = null;
        if (ok) {
            if (p != null) p.doIt();
        } else if (tts != null) {
            tts.shutdown();
            tts = null;
        }
        act.jsCall("window.onVoiceState&&onVoiceState(" + ok + ")");
    }
}
