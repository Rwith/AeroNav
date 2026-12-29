"""zipalign: stored files on 4 bytes, .so on 16384.  python3 align.py in.apk out.apk"""
import struct, sys, zipfile
src, dst = sys.argv[1:3]
z = zipfile.ZipFile(src); raw = open(src, 'rb').read(); out = bytearray(); cd = bytearray(); n = 0
for i in z.infolist():
    h = i.header_offset; nl, xl = struct.unpack_from('<HH', raw, h + 26); d = raw[h + 30 + nl + xl:h + 30 + nl + xl + i.compress_size]; name = raw[h + 30:h + 30 + nl]
    off = len(out); a = 1 if i.compress_type else 16384 if i.filename.endswith('.so') else 4; pad = -(off + 30 + nl) % a
    hd = bytearray(raw[h:h + 30]); struct.pack_into('<HH', hd, 26, nl, pad); assert not i.flag_bits & 8
    out += hd + name + b'\0' * pad + d
    cd += struct.pack('<4sHHHHHHIIIHHHHHII', b'PK\1\2', 20, 20, i.flag_bits, i.compress_type, *struct.unpack_from('<HH', raw, h + 10), i.CRC, i.compress_size, i.file_size, nl, 0, 0, 0, 0, i.external_attr, off) + name; n += 1
at = len(out); out += cd + struct.pack('<4sHHHHIIH', b'PK\5\6', 0, 0, n, n, len(cd), at, 0); open(dst, 'wb').write(out)
