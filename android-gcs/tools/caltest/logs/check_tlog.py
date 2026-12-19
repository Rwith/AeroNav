#!/usr/bin/env python3
"""Reads a .tlog with pymavlink (CRC-checked) and prints a JSON summary for the tests."""
import json, sys
from pymavlink import mavutil

m = mavutil.mavlink_connection(sys.argv[1], dialect='ardupilotmega', robust_parsing=False)
cnt, bad, ts, gpi, hb, texts, armed, home = {}, 0, [], None, set(), [], [], None
prev_t, backwards = None, 0
while True:
    x = m.recv_match()
    if x is None:
        break
    t = x.get_type()
    if t == 'BAD_DATA':
        bad += 1
        continue
    cnt[t] = cnt.get(t, 0) + 1
    st = x._timestamp
    ts.append(st)
    if prev_t is not None and st < prev_t - 0.001:
        backwards += 1
    prev_t = st
    if t == 'GLOBAL_POSITION_INT' and gpi is None and x.lat:
        gpi = [x.lat / 1e7, x.lon / 1e7, x.relative_alt / 1000, st]
    if t == 'HEARTBEAT':
        hb.add((x.type, x.custom_mode))
        a = bool(x.base_mode & 128)
        if not armed or armed[-1][1] != a:
            armed.append([round(st, 1), a])
    if t == 'STATUSTEXT':
        texts.append(x.text)
    if t == 'HOME_POSITION':
        home = [x.latitude / 1e7, x.longitude / 1e7]
print(json.dumps({'count': cnt, 'bad': bad, 'first': ts[0] if ts else None, 'last': ts[-1] if ts else None, 'backwards': backwards,
                  'gpi': gpi, 'hb': sorted(hb), 'texts': texts[:20], 'armed': armed[:8], 'home': home}))
