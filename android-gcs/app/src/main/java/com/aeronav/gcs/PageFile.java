package com.aeronav.gcs;

import java.io.ByteArrayInputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.zip.GZIPInputStream;

/**
 * AeroNav.update: the one update file for the phone app and the PC app (made by tools/mkupdate.py).
 * open() only hands back files whose signature was made with the AeroNav release key.
 */
final class PageFile {
    static final int MAX = 24 * 1024 * 1024;
    /** Public half of the key that signs the app: it can check a signature, not make one. */
    static final String KEY = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAphC6YK7IZyQk3zI7H0ntbTZLtF6h3ZkcLcOZ0YnKrFOxOAyJc9JTycgG1NkHiOBoIFJFbW0pNF5bsy9U3uLKl3D7oBluchu5K5tqQNU41+YXMLUyiwwJB/FUcUl8n4wy/9Z9gHuQEqJngtr/fY5QUDtC+3ARbKRKDyX9jDyUgFlquFZ6A5Mysl6v9sMGE78Yo2oJUudvTfBs4RF1jdxgMvxC2uNNF1Jiuc+YqKJF4v0XGH99JdQrrrZ3Zokhk+nMDYOCyZkoE4i7EBQ8Z+/ekcMaESUeX29/61la713FVG/evNRuJnyvSoYKxMQW8/i1/dj3uAULRR2YZXAUJfNiyQIDAQAB";

    String version = "";
    int android, pc;
    final Map<String, byte[]> files = new LinkedHashMap<>();
    private final Map<String, Integer> sizes = new LinkedHashMap<>();
    private int body;

    /** Reads the header only: what is it, and can this app use it? Not proof of anything until open(). */
    static PageFile head(byte[] b) throws IOException {
        if (b.length < 12 || !new String(b, 0, 8, "ISO-8859-1").equals("AERONAV1")) throw new IOException("Not an AeroNav update file");
        int n = (b[8] & 255) << 24 | (b[9] & 255) << 16 | (b[10] & 255) << 8 | (b[11] & 255);
        if (n < 1 || n > 65536 || b.length < 12 + n) throw new IOException("The update file is damaged");
        PageFile f = new PageFile();
        f.body = 12 + n;
        try {
            for (String l : new String(b, 12, n, "UTF-8").split("\n")) {
                if (l.startsWith("v=")) f.version = l.substring(2);
                else if (l.startsWith("android=")) f.android = Integer.parseInt(l.substring(8));
                else if (l.startsWith("pc=")) f.pc = Integer.parseInt(l.substring(3));
                else if (l.startsWith("f=")) {
                    int s = l.lastIndexOf(' ');
                    f.sizes.put(l.substring(2, s), Integer.parseInt(l.substring(s + 1)));
                }
            }
        } catch (RuntimeException e) {
            throw new IOException("The update file is damaged");
        }
        if (!f.version.matches("\\d{1,6}(\\.\\d{1,6}){1,4}")) throw new IOException("The update file is damaged");
        return f;
    }

    static PageFile open(byte[] b) throws Exception {
        PageFile f = head(b);
        int end = b.length - 256;
        if (end <= f.body) throw new IOException("The update file is damaged");
        PublicKey k = KeyFactory.getInstance("RSA").generatePublic(new X509EncodedKeySpec(decode(KEY)));
        Signature s = Signature.getInstance("SHA256withRSA");
        s.initVerify(k);
        s.update(b, 0, end);
        if (!s.verify(b, end, 256)) throw new IOException("This update is damaged or isn't from AeroNav. Nothing was changed");
        DataInputStream in = new DataInputStream(new GZIPInputStream(new ByteArrayInputStream(b, f.body, end - f.body)));
        int total = 0;
        for (Map.Entry<String, Integer> e : f.sizes.entrySet()) {
            int n = e.getValue();
            if (!e.getKey().matches("[A-Za-z0-9_][A-Za-z0-9_.-]*") || n < 0 || (total += n) > MAX) throw new IOException("The update file is damaged");
            byte[] d = new byte[n];
            in.readFully(d);
            f.files.put(e.getKey(), d);
        }
        if (!f.files.containsKey("gcs.html")) throw new IOException("The update file is damaged");
        return f;
    }

    /** Base64 without android.util, so this class also runs in the desktop test (java.util.Base64 is API 26+). */
    static byte[] decode(String s) {
        return java.util.Base64.getMimeDecoder().decode(s);
    }
}
