"""Minimal APK Signature Scheme v2 signer (RSA / SHA-256, algorithm 0x0103).

usage: python3 v2sign.py key.p12 @passwordfile in.apk out.apk
Input must already be zip-aligned and carry no APK Signing Block.
Spec: https://source.android.com/docs/security/features/apksigning/v2
"""
import hashlib
import struct
import sys

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.serialization import pkcs12

ALGO = 0x0103
V2_ID = 0x7109871A
CHUNK = 1 << 20


def lp(b):
    return struct.pack("<I", len(b)) + b


def find_eocd(data):
    i = data.rfind(b"PK\x05\x06", max(0, len(data) - 65557))
    if i < 0:
        raise SystemExit("no EOCD")
    return i


def chunk_digests(section):
    out = []
    for i in range(0, len(section), CHUNK):
        c = section[i:i + CHUNK]
        out.append(hashlib.sha256(b"\xa5" + struct.pack("<I", len(c)) + c).digest())
    return out


def main(p12, pw, src, dst):
    if pw.startswith("@"):
        pw = open(pw[1:]).read().strip()
    data = open(src, "rb").read()
    eocd = find_eocd(data)
    cd_off = struct.unpack_from("<I", data, eocd + 16)[0]
    if data[cd_off - 16:cd_off] == b"APK Sig Block 42":
        raise SystemExit("input already has a signing block")
    entries, cd, eocd_b = data[:cd_off], data[cd_off:eocd], bytearray(data[eocd:])
    # For digesting, EOCD's CD offset points at the (future) signing block start = cd_off.
    digests = chunk_digests(entries) + chunk_digests(cd) + chunk_digests(bytes(eocd_b))
    top = hashlib.sha256(b"\x5a" + struct.pack("<I", len(digests)) + b"".join(digests)).digest()

    key, cert, _ = pkcs12.load_key_and_certificates(open(p12, "rb").read(), pw.encode())
    cert_der = cert.public_bytes(serialization.Encoding.DER)
    pub_der = key.public_key().public_bytes(serialization.Encoding.DER,
                                            serialization.PublicFormat.SubjectPublicKeyInfo)

    digest_seq = lp(lp(struct.pack("<I", ALGO) + lp(top)))
    signed_data = digest_seq + lp(lp(cert_der)) + lp(b"")
    sig = key.sign(signed_data, padding.PKCS1v15(), hashes.SHA256())
    signer = lp(signed_data) + lp(lp(struct.pack("<I", ALGO) + lp(sig))) + lp(pub_der)
    v2_value = lp(lp(signer))

    pair = struct.pack("<Q", 4 + len(v2_value)) + struct.pack("<I", V2_ID) + v2_value
    size = len(pair) + 8 + 16
    block = struct.pack("<Q", size) + pair + struct.pack("<Q", size) + b"APK Sig Block 42"

    struct.pack_into("<I", eocd_b, 16, cd_off + len(block))
    open(dst, "wb").write(entries + block + cd + bytes(eocd_b))


if __name__ == "__main__":
    main(*sys.argv[1:5])
