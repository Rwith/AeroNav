"""Makes AeroNav.update: the one file that updates both the phone app and the PC app.

  python3 tools/mkupdate.py key.p12 @passwordfile AeroNav.update

Attach it to a GitHub release under exactly that name. Both apps look for it, check the signature and switch over.
It holds the app page and what loads with it (android-gcs assets) and the PC layout (pc-gcs/app/pc.*). It can't hold
native code: when the page needs something new from the app itself, raise NEEDS_ANDROID / NEEDS_PC to the new SHELL
number (PageUpdate.java, pageup.js), and older apps are sent to the full installer instead.

Layout: "AERONAV1" · header length (4 bytes, big endian) · header (text lines) · gzip of the files, end to end ·
256-byte RSA/SHA-256 signature of everything before it, made with the same key that signs the phone app.
"""
import gzip, os, re, struct, subprocess, sys, tempfile
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.serialization import pkcs12

NEEDS_ANDROID, NEEDS_PC = 2, 1     # android 2: video recording (VideoRec.java)
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')


def collect():
    a, p = os.path.join(ROOT, 'android-gcs/app/src/main/assets'), os.path.join(ROOT, 'pc-gcs/app')
    f = {n: open(os.path.join(a, n), 'rb').read() for n in sorted(os.listdir(a)) if n != 'minimap.html'}
    f.update({n: open(os.path.join(p, n), 'rb').read() for n in sorted(os.listdir(p)) if n.startswith('pc.')})
    return f


def build(files, version, key, android=NEEDS_ANDROID, pc=NEEDS_PC):
    for n in files:
        assert re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.-]*', n), n
    head = ''.join(['v=%s\n' % version, 'android=%d\n' % android, 'pc=%d\n' % pc] + ['f=%s %d\n' % (n, len(b)) for n, b in files.items()]).encode()
    body = b'AERONAV1' + struct.pack('>I', len(head)) + head + gzip.compress(b''.join(files.values()), 9, mtime=0)
    return body + key.sign(body, padding.PKCS1v15(), hashes.SHA256())


def check(files):
    """A page or script that can't even be read by the browser never gets into an update."""
    js = {n: b for n, b in files.items() if n.endswith('.js')}
    for i, m in enumerate(re.findall(rb'<script>(.*?)</script>', files['gcs.html'], re.S)):
        js['gcs.html script %d' % (i + 1)] = m
    for n, b in js.items():
        with tempfile.NamedTemporaryFile(suffix='.js') as t:
            t.write(b); t.flush()
            r = subprocess.run(['node', '--check', t.name], capture_output=True, text=True)
            if r.returncode:
                sys.exit('NOT MADE. %s is broken:\n%s' % (n, r.stderr[:600]))


def load_key(path, pw):
    if pw.startswith('@'):
        pw = open(pw[1:]).read().strip()
    return pkcs12.load_key_and_certificates(open(path, 'rb').read(), pw.encode())[0]


if __name__ == '__main__':
    files = collect()
    check(files)
    version = re.search(rb'<meta name="aeronav" content="([\d.]+)">', files['gcs.html']).group(1).decode()
    out = build(files, version, load_key(sys.argv[1], sys.argv[2]))
    open(sys.argv[3], 'wb').write(out)
    print(version, len(files), 'files', '%.2f MB' % (len(out) / 1e6))
