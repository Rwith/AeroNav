"""Add an android: reference attribute (e.g. android:icon=@0x7f0c0000) to an element of a binary
AndroidManifest.xml (UTF-16 string pool, no styles).

Attribute names that are framework attributes must sit in the string pool at an index covered by
the resource map, so a new name string is inserted at index len(resmap) and every string index
at or after it, anywhere in the document, is shifted by one."""
import struct

ANDROID_NS = 'http://schemas.android.com/apk/res/android'


def _parse_pool(m, po):
    ct, chs, cs = struct.unpack('<HHI', m[po:po + 8]); assert ct == 1
    sc, stc, fl, ss, sts = struct.unpack('<IIIII', m[po + 8:po + 28]); assert stc == 0 and not fl & 0x100

    def sget(i):
        off = struct.unpack('<I', m[po + 28 + 4 * i:po + 32 + 4 * i])[0]; a = po + ss + off
        n = struct.unpack('<H', m[a:a + 2])[0]; return m[a + 2:a + 2 + 2 * n].decode('utf-16le')
    return [sget(i) for i in range(sc)], fl, cs


def _build_pool(strs, fl):
    data = b''; offs = []
    for s in strs:
        offs.append(len(data)); data += struct.pack('<H', len(s)) + s.encode('utf-16le') + b'\0\0'
    body = struct.pack('<%dI' % len(strs), *offs) + data
    while (28 + len(body)) % 4: body += b'\0'
    return struct.pack('<HHIIIIII', 1, 28, 28 + len(body), len(strs), 0, fl, 28 + 4 * len(strs), 0) + body


def add_ref_attr(m, element, attr_name, attr_res_id, ref_value):
    assert struct.unpack('<H', m[:2])[0] == 3
    po = 8
    strs, fl, cs = _parse_pool(m, po)
    o = po + cs
    t, h, s = struct.unpack('<HHI', m[o:o + 8]); assert t == 0x180, 'resource map expected'
    ids = list(struct.unpack('<%dI' % ((s - 8) // 4), m[o + 8:o + s]))
    rest = bytearray(m[o + s:])
    R = len(ids)
    if attr_res_id in ids:
        name_idx = ids.index(attr_res_id)
        assert strs[name_idx] == attr_name
        shift = None
    else:
        name_idx = R
        strs.insert(R, attr_name); ids.append(attr_res_id)
        shift = R

    def fix(v):          # shift a string index (signed -1 = none)
        return v + 1 if shift is not None and v != 0xFFFFFFFF and v >= shift else v

    ns_idx = strs.index(ANDROID_NS)
    out = bytearray(); q = 0; done = False
    while q < len(rest):
        t, h, sz = struct.unpack('<HHI', rest[q:q + 8])
        ch = bytearray(rest[q:q + sz])
        if t in (0x100, 0x101):          # namespace start/end: comment, prefix, uri
            for k in (12, 16, 20): struct.pack_into('<I', ch, k, fix(struct.unpack_from('<I', ch, k)[0]))
        elif t == 0x103:                 # end element: comment, ns, name
            for k in (12, 16, 20): struct.pack_into('<I', ch, k, fix(struct.unpack_from('<I', ch, k)[0]))
        elif t == 0x104:                 # cdata: comment, data string
            for k in (12, 16): struct.pack_into('<I', ch, k, fix(struct.unpack_from('<I', ch, k)[0]))
        elif t == 0x102:
            for k in (8 + 4, 16, 20):    # comment, ns, name
                struct.pack_into('<I', ch, k, fix(struct.unpack_from('<I', ch, k)[0]))
            a_start, a_size, a_count = struct.unpack_from('<HHH', ch, 24)
            base = 16 + a_start
            for i in range(a_count):
                p = base + i * a_size
                for k in (0, 4, 8): struct.pack_into('<I', ch, p + k, fix(struct.unpack_from('<I', ch, p + k)[0]))
                if ch[p + 15] == 0x03:   # typed string value
                    struct.pack_into('<I', ch, p + 16, fix(struct.unpack_from('<I', ch, p + 16)[0]))
            if not done and strs[struct.unpack_from('<I', ch, 20)[0]] == element:
                attrs = [bytes(ch[base + i * a_size: base + (i + 1) * a_size]) for i in range(a_count)]
                def rid(a):
                    ni = struct.unpack_from('<I', a, 4)[0]
                    return ids[ni] if ni < len(ids) else 0xFFFFFFFF
                assert all(rid(a) != attr_res_id for a in attrs), 'attribute already present'
                new = struct.pack('<IIIHBBI', ns_idx, name_idx, 0xFFFFFFFF, 8, 0, 0x01, ref_value)
                pos = next((i for i, a in enumerate(attrs) if rid(a) > attr_res_id), len(attrs))
                attrs.insert(pos, new)
                id_i, cls_i, sty_i = struct.unpack_from('<HHH', ch, 30)
                def adj(x): return x + 1 if x and x - 1 >= pos else x       # 1-based indices
                ch = ch[:base] + b''.join(attrs) + ch[base + a_count * a_size:]
                struct.pack_into('<H', ch, 28, a_count + 1)
                struct.pack_into('<HHH', ch, 30, adj(id_i), adj(cls_i), adj(sty_i))
                struct.pack_into('<I', ch, 4, len(ch))
                done = True
        out += ch; q += sz
    assert done, 'element not found'
    resmap = struct.pack('<HHI', 0x180, 8, 8 + 4 * len(ids)) + struct.pack('<%dI' % len(ids), *ids)
    res = bytearray(m[:8] + _build_pool(strs, fl) + resmap + bytes(out))
    struct.pack_into('<I', res, 4, len(res))
    return bytes(res)
