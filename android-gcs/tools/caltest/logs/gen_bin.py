#!/usr/bin/env python3
"""Writes a 10-minute ArduPlane-4.5-style dataflash log (synthetic.bin) for the log import tests.

Boot at 0 s, GPS fix 20 s, home 25 s, arm 60 s, FBWA 62 s, AUTO 120 s, a hard 58° bank at 300 s,
radio failsafe 400–403 s, RTL 480 s, disarm 560 s, log ends 600 s. Circles 300 m from home,
climbs to 100 m, wind 5 m/s from 053°. IMU at 50 Hz is there only to be skipped.
"""
import math, struct, sys, calendar, time

out = sys.argv[1] if len(sys.argv) > 1 else 'synthetic.bin'
FMTS = {}
buf = bytearray()
SZ = {'a': 64, 'b': 1, 'B': 1, 'h': 2, 'H': 2, 'i': 4, 'I': 4, 'f': 4, 'd': 8, 'n': 4, 'N': 16, 'Z': 64, 'c': 2, 'C': 2, 'e': 4, 'E': 4, 'L': 4, 'M': 1, 'q': 8, 'Q': 8}
PK = {'b': 'b', 'B': 'B', 'h': 'h', 'H': 'H', 'i': 'i', 'I': 'I', 'f': 'f', 'd': 'd', 'n': '4s', 'N': '16s', 'Z': '64s', 'c': 'h', 'C': 'H', 'e': 'i', 'E': 'I', 'L': 'i', 'M': 'B', 'q': 'q', 'Q': 'Q'}
SCALE = {'c': 100, 'C': 100, 'e': 100, 'E': 100, 'L': 1e7}


def fmt(t, name, f, cols):
    ln = 3 + sum(SZ[c] for c in f)
    FMTS[name] = (t, f, ln)
    buf.extend(b'\xa3\x95\x80' + struct.pack('<BB4s16s64s', t, ln, name.encode(), f.encode(), cols.encode()))


def w(name, *vals):
    t, f, ln = FMTS[name]
    out_ = []
    for c, v in zip(f, vals):
        if c in SCALE: v = int(round(v * SCALE[c]))
        elif c in 'nNZ': v = v.encode()
        elif c in 'bBhHiIMqQ': v = int(v)
        out_.append(v)
    buf.extend(b'\xa3\x95' + bytes([t]) + struct.pack('<' + ''.join(PK[c] for c in f), *out_))


fmt(129, 'PARM', 'QNf', 'TimeUS,Name,Value')
fmt(130, 'GPS', 'QBBIHBcLLeffffB', 'TimeUS,I,Status,GMS,GWk,NSats,HDop,Lat,Lng,Alt,Spd,GCrs,VZ,Yaw,U')
fmt(131, 'IMU', 'QBffffffIIfBBHH', 'TimeUS,I,GyrX,GyrY,GyrZ,AccX,AccY,AccZ,EG,EA,T,GH,AH,GHz,AHz')
fmt(132, 'MSG', 'QZ', 'TimeUS,Message')
fmt(133, 'ATT', 'QccccCCCCB', 'TimeUS,DesRoll,Roll,DesPitch,Pitch,DesYaw,Yaw,ErrRP,ErrYaw,AEKF')
fmt(134, 'POS', 'QLLfff', 'TimeUS,Lat,Lng,Alt,RelHomeAlt,RelOriginAlt')
fmt(135, 'BAT', 'QBfffffcfBBB', 'TimeUS,Inst,Volt,VoltR,Curr,CurrTot,EnrgTot,Temp,Res,RemPct,H,SH')
fmt(136, 'MODE', 'QMBB', 'TimeUS,Mode,ModeNum,Rsn')
fmt(137, 'CTUN', 'QccccffffBfi', 'TimeUS,NavRoll,Roll,NavPitch,Pitch,ThO,RdO,ThD,As,AsT,E2T,GU')
fmt(147, 'NTUN', 'QfcccfffLLeee', 'TimeUS,Dist,TBrg,NavBrg,AltE,XT,XTi,AsE,TLat,TLng,TAW,TAT,TAsp')
fmt(148, 'RCOU', 'QHHHHHHHHHHHHHH', 'TimeUS,C1,C2,C3,C4,C5,C6,C7,C8,C9,C10,C11,C12,C13,C14')
fmt(149, 'BCL', 'QBfHHHHHHHHHHHH', 'TimeUS,Instance,Volt,V1,V2,V3,V4,V5,V6,V7,V8,V9,V10,V11,V12')
fmt(150, 'ESC', 'QBeeffcfcf', 'TimeUS,Instance,RPM,RawRPM,Volt,Curr,Temp,CTot,MotTemp,Err')
fmt(138, 'ARSP', 'QBff', 'TimeUS,I,Airspeed,DiffPress')
fmt(139, 'BARO', 'QBffcfIffB', 'TimeUS,I,Alt,Press,Temp,CRt,SMS,Offset,GndTemp,Health')
fmt(140, 'XKF2', 'QBfffffff', 'TimeUS,C,AX,AY,AZ,VWN,VWE,MN,ME')
fmt(141, 'RCIN', 'QHHHHHHHHHHHHHH', 'TimeUS,C1,C2,C3,C4,C5,C6,C7,C8,C9,C10,C11,C12,C13,C14')
fmt(142, 'RSSI', 'Qff', 'TimeUS,RXRSSI,RXLQ')
fmt(143, 'RAD', 'QBBBBBHH', 'TimeUS,RSSI,RemRSSI,TxBuf,Noise,RemNoise,RxErrors,Fixed')
fmt(144, 'EV', 'QB', 'TimeUS,Id')
fmt(145, 'ERR', 'QBB', 'TimeUS,Subsys,ECode')
fmt(146, 'ORGN', 'QBLLe', 'TimeUS,Type,Lat,Lng,Alt')

HLAT, HLON, HALT = -26.6500, 153.0667, 20.0          # Sunshine Coast
utc0 = calendar.timegm((2026, 12, 12, 0, 0, 0)) - 600  # log boot time (UTC)
gps_epoch = calendar.timegm((1980, 1, 6, 0, 0, 0))
for i in range(60): w('PARM', 1000 + i, 'PARAM_%02d' % i, i * 0.5)
w('MSG', 1_000, 'ArduPlane V4.5.7 (2a8b1f2c)')
w('MSG', 1_100, 'Matek H743 001E0029 3332510D 35353930')

mah = 0.0; wh = 0.0
state = dict(mode=0)
def flight(t):
    """position/attitude at time t (s)"""
    if t < 62: return HLAT, HLON, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0
    if t >= 556: return HLAT, HLON + 0.0005, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0
    tf = t - 62
    alt = min(100.0, tf * 3.0) if t < 480 else max(0.0, 100.0 - (t - 480) * 1.35)
    ang = tf * 2 * math.pi / 60                     # one lap a minute
    r = 300.0
    lat = HLAT + (r * math.sin(ang)) / 111320
    lon = HLON + (r * (1 - math.cos(ang))) / (111320 * math.cos(math.radians(HLAT)))
    gs = 2 * math.pi * r / 60                       # 31.4 m/s
    bank = 30 + 15 * math.sin(tf / 7)
    if 299.5 <= t <= 300.5: bank = 58.0
    pitch = 8.0 if t < 96 else -4.0 if t > 480 else 1.5
    climb = 3.0 if t < 95 else -1.35 if t > 480 else 0.0
    hdg = (math.degrees(ang) + 90) % 360
    return lat, lon, alt, gs, bank, pitch, hdg, climb, 28.0


T = 600.0
dt = 0.02
n = int(T / dt)
for k in range(n + 1):
    t = k * dt; us = int(t * 1e6) + 3000
    lat, lon, alt, gs, bank, pitch, hdg, climb, airs = flight(t)
    armed = 60 <= t < 560
    w('IMU', us, 0, 0.01, -0.02, 0.0, 0.1, 0.2, -9.8, 0, 0, 35.0, 1, 1, 1000, 1000)
    if k % 5: continue                              # 10 Hz below
    # events
    def at(x): return abs(t - x) < 0.05
    if at(25): w('ORGN', us, 1, HLAT, HLON, HALT)
    if at(60): w('EV', us, 10)
    if at(62): w('MODE', us, 5, 5, 1)
    if at(120): w('MODE', us, 10, 10, 1)
    if at(400): w('ERR', us, 5, 1); w('MSG', us + 10, 'Radio failsafe on')
    if at(403): w('ERR', us, 5, 0)
    if at(480): w('MODE', us, 11, 11, 1); w('MSG', us + 10, 'Low battery, returning')
    if at(560): w('EV', us, 11)
    amps = (35.0 if 62 <= t < 70 else 14.0) if armed else 0.4
    volts = 16.6 - 1.6 * max(0, min(1, (t - 60) / 500)) - amps * 0.01
    mah += amps * 0.1 / 3.6; wh += amps * volts * 0.1 / 3600
    w('ATT', us, bank, bank, pitch, pitch, hdg, hdg, 0.1, 0.1, 0)
    w('POS', us + 100, lat, lon, HALT + alt + (3 * math.sin(t / 9) if 96 <= t < 480 else 0), alt + (3 * math.sin(t / 9) if 96 <= t < 480 else 0), alt)
    w('BAT', us + 200, 0, volts, volts + 0.2, amps, mah, wh, 30, 0.02, int(max(0, 100 - mah / 50)), 1, 0)
    thr = (70 if t < 95 else 45 if t < 480 else 20) if 62 <= t < 556 else 0
    # targets: the roll target leads the actual roll by 0.3 s; height wobbles ±3 m round its 100 m target
    flying = 62 <= t < 556
    tbank = flight(t + 0.3)[4] if flying else 0.0
    aspd = (airs + 1.5 * math.sin(t / 5)) if flying else 0.5
    w('CTUN', us + 300, tbank, bank, pitch, pitch, thr, 0, thr, aspd, 28.0 if flying else 0, 0, 0)
    w('ARSP', us + 350, 0, aspd, 10.0)
    cruise = 96 <= t < 480
    altw = 3 * math.sin(t / 9) if cruise else 0.0
    hw = (hdg + 180) % 360 - 180
    w('NTUN', us + 360, 300, hw, hw, -altw if cruise else 0.0, 2.0 if t >= 120 else 0.0, 0, 28.0 - aspd if flying else 0, lat, lon, 0, 0, 0)
    ail = 1500 + max(-400, min(400, (tbank - bank) * 40 + bank * 6)) if flying else 1500
    if 299 <= t <= 301: ail = 1900                           # hits the end stop in the hard bank
    w('RCOU', us + 370, ail, 1500 + pitch * 10, 1000 + thr * 10, 1500, 1500, 1500, 0, 0, 0, 0, 0, 0, 0, 0)
    cv = volts / 4 * 1000
    w('BCL', us + 380, 0, volts, cv, cv - 30, cv, cv, 0, 0, 0, 0, 0, 0, 0, 0)
    w('ESC', us + 390, 0, 9000 + thr * 50 if flying else 0, 0, volts, amps, 45 + t / 20, 0, 0, 0)
    w('BARO', us + 400, 0, alt + (altw if cruise else 0), 101000.0, 30.0, climb, us // 1000, 0, 25, 1)
    if k % 10 == 0:                                  # 5 Hz
        if t >= 20:
            g = utc0 + t - gps_epoch + 18
            gwk = int(g // 604800); gms = int((g - gwk * 604800) * 1000)
            w('GPS', us + 500, 0, 3, gms, gwk, 14, 0.7, lat, lon, HALT + alt, gs, hdg, -climb, 0, 1)
        else:
            w('GPS', us + 500, 0, 1, 0, 0, 3, 9.9, 0, 0, 0, 0, 0, 0, 0, 1)
        w('XKF2', us + 600, 0, 0, 0, 0, -3.0, -4.0, 200, 50)
        fs = 400 <= t < 403
        w('RCIN', us + 700, 1500, 1500, 900 if fs else 1300, 1500, 1800, 1000, 1000, 1500, 1500, 1500, 1500, 1500, 1500, 1500)
        w('RSSI', us + 800, 0.0 if fs else 0.9 - 0.3 * max(0, min(1, (t - 60) / 500)), 100)
    if k % 50 == 0:
        w('RAD', us + 900, 180, 175, 100, 40, 42, 0, 0)
open(out, 'wb').write(buf)
print(out, len(buf), 'bytes')
