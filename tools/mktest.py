"""Update files for the tests: a good one and every kind that must be refused.  python3 tools/mktest.py key.p12 @pw outdir"""
import os, re, struct, sys, gzip
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mkupdate as m
key, out = m.load_key(sys.argv[1], sys.argv[2]), sys.argv[3]
os.makedirs(out, exist_ok=True)
base = m.collect()


def page(v, extra=b''):
    f = dict(base)
    f['gcs.html'] = re.sub(rb'(<meta name="aeronav" content=")[\d.]+', rb'\g<1>' + v.encode(), f['gcs.html']).replace(b'</head>', extra + b'</head>', 1)
    return f


def save(n, b): open(os.path.join(out, n + '.update'), 'wb').write(b)


good = m.build(page('2027.1.30.1', b'<script>window.NEWPAGE=1</script>'), '2027.1.30.1', key)
save('good', good)
save('better', m.build(page('2027.1.30.2', b'<script>window.NEWPAGE=2</script>'), '2027.1.30.2', key))
b = page('2027.1.30.3'); b['gcs.html'] = b['gcs.html'].replace(b'let _pgEnd = true;', b'let _pgEnd = = true;'); save('broken', m.build(b, '2027.1.30.3', key))
t = bytearray(good); t[len(t) // 2] ^= 1; save('tampered', bytes(t))
save('cut', good[:-5000])
save('stranger', m.build(page('2027.1.30.1'), '2027.1.30.1', rsa.generate_private_key(65537, 2048)))
save('old', m.build(page('2026.12.1.1'), '2026.12.1.1', key))
save('needs', m.build(page('2027.2.1.1'), '2027.2.1.1', key, 9, 9))
h = b'v=2027.1.30.9\nandroid=1\npc=1\nf=gcs.html 1\nf=pc.js 1\nf=../evil.txt 1\n'
x = b'AERONAV1' + struct.pack('>I', len(h)) + h + gzip.compress(b'abc'); save('climb', x + key.sign(x, padding.PKCS1v15(), hashes.SHA256()))
