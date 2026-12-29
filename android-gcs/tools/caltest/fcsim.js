// Simulated ArduPilot FC, injected into the page before gcs.html runs.
// Replaces window.Android; GCS frames arrive via Android.sendBroadcast and
// replies go back through window.onUdpData — the same path the real app uses.
(() => {
  const EXTRA = { 118: 56, 120: 134, 148: 178, 74: 20, 147: 154, 168: 1, 0: 50, 1: 124, 22: 220, 24: 24, 33: 104, 39: 254, 40: 230, 42: 28, 44: 221, 47: 153, 51: 196, 73: 38, 76: 152, 77: 143, 191: 92, 192: 36, 253: 83, 30: 39 };
  // CRC_EXTRA for what the GCS sends us (from pymavlink) — like ArduPilot, frames that
  // fail CRC are dropped silently.
  const RX_EXTRA = { 117: 128, 119: 116, 121: 237, 122: 203, 256: 71, 0: 50, 11: 89, 20: 214, 21: 159, 23: 168, 39: 254, 40: 230, 43: 132, 44: 221, 47: 153, 51: 196, 73: 38, 66: 148, 76: 152, 86: 5 };
  function crc16(bytes) {
    let crc = 0xFFFF;
    for (const b of bytes) {
      let tmp = (b ^ crc) & 0xFF;
      tmp = (tmp ^ (tmp << 4)) & 0xFF;
      crc = ((crc >> 8) ^ (tmp << 8) ^ (tmp << 3) ^ (tmp >> 4)) & 0xFFFF;
    }
    return crc;
  }
  let seq = 0;
  function v2(msgId, payload) {
    // MAVLink2 trims trailing zero bytes from the payload (keep at least 1)
    let n = payload.length;
    while (n > 1 && payload[n - 1] === 0) n--;
    payload = payload.slice(0, n);
    const inc = sim.signKey ? 1 : 0;
    const hdr = [n, inc, 0, (seq++) & 0xFF, sim.sysid || 1, 1, msgId & 0xFF, (msgId >> 8) & 0xFF, (msgId >> 16) & 0xFF];
    const crc = crc16([...hdr, ...payload, EXTRA[msgId]]);
    const f = [0xFD, ...hdr, ...payload, crc & 0xFF, crc >> 8];
    if (!inc) return new Uint8Array(f);
    let t = sim.sigTs = Math.max((sim.sigTs || 0) + 1, Math.floor((Date.now() / 1000 - 1420070400) * 1e5));
    f.push(0); for (let i = 0; i < 6; i++) { f.push(t % 256); t = Math.floor(t / 256); }
    const mm = new Uint8Array(32 + f.length); mm.set(sim.signKey); mm.set(f, 32);
    return new Uint8Array([...f, ...sha256(mm).slice(0, 6)]);
  }
  const f32 = v => [...new Uint8Array(new Float32Array([v]).buffer)];
  const u16 = v => [v & 0xFF, (v >> 8) & 0xFF];
  const u32 = v => [v & 0xFF, (v >> 8) & 0xFF, (v >> 16) & 0xFF, (v >>> 24) & 0xFF];

  const sim = window.__sim = {
    rx: [],               // every GCS frame: {msg, ok, via}
    mission: [],          // FC's mission (index 0 = home)
    missionCurrentTotal: false,
    log: [],              // every command the GCS sent: {msg, cmd, p:[...]}
    intervals: {},        // msgId -> interval_us requested via SET_MESSAGE_INTERVAL
    scenario: {},         // test knobs
    armed: false,
    // ArduPlane + QuadPlane parameter set (mix of old/new names on purpose)
    params: [
      ['RLL_RATE_P',0.08],['RLL_RATE_I',0.15],['RLL_RATE_D',0],['RLL_RATE_FF',0.345],['RLL_RATE_IMAX',0.666],['RLL2SRV_TCONST',0.5],['RLL2SRV_RMAX',75],
      ['PTCH_RATE_P',0.04],['PTCH_RATE_I',0.15],['PTCH_RATE_D',0],['PTCH_RATE_FF',0.345],['PTCH_RATE_IMAX',0.666],['PTCH2SRV_TCONST',0.5],
      ['PTCH2SRV_RMAX_UP',75],['PTCH2SRV_RMAX_DN',75],['PTCH2SRV_RLL',1],['YAW2SRV_DAMP',0],['YAW2SRV_RLL',1],['YAW2SRV_INT',0],
      ['TECS_CLMB_MAX',5],['TECS_SINK_MIN',2],['TECS_SINK_MAX',5],['TECS_TIME_CONST',5],['TECS_THR_DAMP',0.5],['TECS_PTCH_DAMP',0.3],['TECS_SPDWEIGHT',1],
      ['NAVL1_PERIOD',17],['NAVL1_DAMPING',0.75],['TRIM_ARSPD_CM',1500],['ARSPD_FBW_MIN',9],['ARSPD_FBW_MAX',22],['TRIM_THROTTLE',45],['THR_MAX',100],['THR_MIN',0],
      ['AUTOTUNE_LEVEL',6],['Q_ENABLE',1],
      ['Q_A_RAT_RLL_P',0.25],['Q_A_RAT_RLL_I',0.25],['Q_A_RAT_RLL_D',0.004],['Q_A_RAT_RLL_FF',0],['Q_A_RAT_RLL_IMAX',0.5],['Q_A_RAT_RLL_FLTD',20],['Q_A_RAT_RLL_FLTT',20],
      ['Q_A_RAT_PIT_P',0.25],['Q_A_RAT_PIT_I',0.25],['Q_A_RAT_PIT_D',0.004],['Q_A_RAT_PIT_FF',0],['Q_A_RAT_PIT_IMAX',0.5],['Q_A_RAT_PIT_FLTD',20],['Q_A_RAT_PIT_FLTT',20],
      ['Q_A_RAT_YAW_P',0.18],['Q_A_RAT_YAW_I',0.018],['Q_A_RAT_YAW_D',0],['Q_A_RAT_YAW_FF',0],['Q_A_RAT_YAW_IMAX',0.5],['Q_A_RAT_YAW_FLTE',2.5],
      ['Q_A_ANG_RLL_P',4.5],['Q_A_ANG_PIT_P',4.5],['Q_A_ANG_YAW_P',4.5],['Q_A_INPUT_TC',0.15],['Q_A_ACC_R_MAX',1100],['Q_A_ACC_P_MAX',1100],['Q_A_ACC_Y_MAX',180],['Q_ANGLE_MAX',30],
      ['Q_P_NE_POS_P',0.5],['Q_P_NE_VEL_P',0.7],['Q_P_NE_VEL_I',0.35],['Q_P_NE_VEL_D',0.17],['Q_P_D_POS_P',1],['Q_P_D_VEL_P',5],['Q_P_D_ACC_P',0.03],['Q_P_D_ACC_I',0.1],['Q_P_D_ACC_D',0],
      ['Q_M_THST_HOVER',0.35],['Q_M_THST_EXPO',0.65],['Q_M_SPIN_MIN',0.15],['Q_M_SPIN_ARM',0.1],['INS_GYRO_FILTER',20],['Q_AUTOTUNE_AGGR',0.1],['BATT_CAPACITY',5000],['RC1_MIN',1100],['RC1_TRIM',1500],['RC1_MAX',1900],['RC1_REVERSED',0],['RC2_MIN',1100],['RC2_TRIM',1500],['RC2_MAX',1900],['RC2_REVERSED',0],['RC3_MIN',1100],['RC3_TRIM',1100],['RC3_MAX',1900],['RC3_REVERSED',0],['RC4_MIN',1100],['RC4_TRIM',1500],['RC4_MAX',1900],['RC4_REVERSED',0],['RC5_MIN',1100],['RC5_TRIM',1500],['RC5_MAX',1900],['RC5_REVERSED',0],['RC6_MIN',1100],['RC6_TRIM',1500],['RC6_MAX',1900],['RC6_REVERSED',0],['RC7_MIN',1100],['RC7_TRIM',1500],['RC7_MAX',1900],['RC7_REVERSED',0],['RC8_MIN',1100],['RC8_TRIM',1500],['RC8_MAX',1900],['RC8_REVERSED',0],['RCMAP_ROLL',1],['RCMAP_PITCH',2],['RCMAP_THROTTLE',3],['RCMAP_YAW',4],['FLTMODE_CH',8],['FLTMODE1',10],['FLTMODE2',11],['FLTMODE3',12],['FLTMODE4',5],['FLTMODE5',2],['FLTMODE6',0],['THR_FAILSAFE',1],['THR_FS_VALUE',950],['FS_SHORT_ACTN',0],['FS_SHORT_TIMEOUT',1.5],['FS_LONG_ACTN',1],['FS_LONG_TIMEOUT',5],['FS_GCS_ENABL',0],['BATT_FS_LOW_ACT',1],['BATT_FS_CRT_ACT',2],['BATT_CRT_MAH',0],['BATT_LOW_MAH',0],['BATT_VOLT_PIN',2],['BATT_CURR_PIN',3],['BATT_VOLT_MULT',10.1],['BATT_AMP_PERVLT',17],['SERIAL1_BAUD',57],['SERIAL1_PROTOCOL',2],['SERIAL1_OPTIONS',0],['SERIAL2_BAUD',115],['SERIAL2_PROTOCOL',23],['SERIAL2_OPTIONS',0],['SERIAL3_BAUD',230],['SERIAL3_PROTOCOL',5],['SERIAL3_OPTIONS',0],['SERIAL4_BAUD',115],['SERIAL4_PROTOCOL',-1],['SERIAL4_OPTIONS',0],['BATT_MONITOR',4],['Q_FRAME_CLASS',1],['Q_FRAME_TYPE',1],['SERVO_BLH_RVMASK',0],['SERVO_BLH_MASK',0],['SERVO_BLH_OTYPE',0],['SERVO_DSHOT_ESC',1],['Q_M_PWM_TYPE',6],['RC1_OPTION',0],['RC2_OPTION',0],['RC3_OPTION',0],['RC4_OPTION',0],['RC5_OPTION',0],['RC6_OPTION',0],['RC7_OPTION',4],['RC8_OPTION',0],['SERVO1_FUNCTION',77],['SERVO1_MIN',1100],['SERVO1_TRIM',1500],['SERVO1_MAX',1900],['SERVO1_REVERSED',0],['SERVO2_FUNCTION',78],['SERVO2_MIN',1100],['SERVO2_TRIM',1480],['SERVO2_MAX',1900],['SERVO2_REVERSED',1],['SERVO3_FUNCTION',70],['SERVO3_MIN',1000],['SERVO3_TRIM',1000],['SERVO3_MAX',2000],['SERVO3_REVERSED',0],['SERVO4_FUNCTION',0],['SERVO4_MIN',1100],['SERVO4_TRIM',1500],['SERVO4_MAX',1900],['SERVO4_REVERSED',0],['SERVO5_FUNCTION',33],['SERVO5_MIN',1000],['SERVO5_TRIM',1500],['SERVO5_MAX',2000],['SERVO5_REVERSED',0],['SERVO6_FUNCTION',56],['SERVO6_MIN',1100],['SERVO6_TRIM',1500],['SERVO6_MAX',1900],['SERVO6_REVERSED',0],
    ],
    mag: null, acal: null,
  };
  function send(msgId, payload) {
    const f = v2(msgId, payload);
    // async, like a real network hop
    setTimeout(() => { if (window.onUdpData) window.onUdpData(btoa(String.fromCharCode(...f)), 'sim'); }, 5);
  }
  sim.send = send;
  sim.v2 = v2; sim.f32 = f32; sim.u16 = u16; sim.u32 = u32;
  sim.sendRaw = bytes => setTimeout(() => window.onUdpData(btoa(String.fromCharCode(...bytes)), 'sim'), 5);
  const i32 = v => u32(v >>> 0);
  function missionItem(seq, asInt) {
    const w = sim.mission[seq];
    const x = asInt ? i32(Math.round(w.lat * 1e7)) : f32(w.lat);
    const y = asInt ? i32(Math.round(w.lon * 1e7)) : f32(w.lon);
    // param1..4, x, y, z, seq, command(16 NAV_WAYPOINT), target sys/comp, frame 3, current, autocontinue, mission_type
    const pp = w.p || [0, 0, 0, 0];
    send(asInt ? 73 : 39, [...f32(pp[0]), ...f32(pp[1]), ...f32(pp[2]), ...f32(pp[3]), ...x, ...y, ...f32(w.alt), ...u16(seq), ...u16(w.cmd ?? 16), 255, 190, w.frame ?? 3, 0, 1, 0]);
  }
  sim.missionItem = missionItem;
  // ── mission upload (FC side): request items one by one, re-request on loss ──
  sim.uploads = [];
  function upRequest() {
    const u = sim.up; if (!u) return;
    clearTimeout(u.timer);
    if (u.tries++ > 8) { sim.up = null; return; }                 // FC gives up silently
    if (sim.oldRequests) send(40, [...u16(u.next), 255, 190]);
    else send(51, [...u16(u.next), 255, 190, 0]);
    u.timer = setTimeout(upRequest, 300);
  }
  // sim.ap = { up, down (ms), loss (0..1), bps } — ArduPilot 4.6's MissionItemProtocol behind a slow, lossy radio:
  // every MISSION_COUNT starts again from item 0, an item it isn't waiting for gets INVALID_SEQUENCE, it asks again
  // each second and gives up 8 s after the last item it liked. The mission is replaced item by item, as it arrives.
  const A = { u: null, busy: [0, 0] };
  const air = (dir, bytes, fn) => { const L = sim.ap; if (Math.random() < (L.loss || 0)) return; const now = Date.now(), t0 = Math.max(now, A.busy[dir]), dt = bytes / (L.bps || 1e9) * 1000; A.busy[dir] = t0 + dt; setTimeout(fn, t0 + dt - now + (dir ? L.down : L.up)); };
  const apSend = (id, pl) => { sim.apTx = (sim.apTx || 0) + 1; air(1, pl.length + 12, () => send(id, pl)); };
  const apAsk = () => { A.u.asked = Date.now(); apSend(sim.oldRequests ? 40 : 51, [...u16(A.u.next), 255, 190, 0]); };
  setInterval(() => { const u = A.u; if (!sim.ap || !u) return;
    if (Date.now() - u.got > 8000) { A.u = null; sim.apTimeouts = (sim.apTimeouts || 0) + 1; apSend(47, [255, 190, 15, 0]); return; }
    if (Date.now() - u.asked > 1000) apAsk(); }, 50);
  function apUpload(msgId, p) {
    const q = new Uint8Array(38); q.set(p.slice(0, 38)); const dv = new DataView(q.buffer);
    if (msgId === 44) { sim.apCounts = (sim.apCounts || 0) + 1; const count = q[0] | (q[1] << 8); if (sim.mission.length > count) sim.mission.length = count;
      if (!count) { apSend(47, [255, 190, 0, 0]); return; } A.u = { count, next: 0, got: Date.now(), asked: 0 }; apAsk(); return; }
    const u = A.u; if (!u) return;
    const seq = dv.getUint16(28, true);
    if (seq !== u.next) { sim.apBadSeq = (sim.apBadSeq || 0) + 1; apSend(47, [255, 190, 13, 0]); return; }
    sim.mission[seq] = { lat: dv.getInt32(16, true) / 1e7, lon: dv.getInt32(20, true) / 1e7, alt: dv.getFloat32(24, true), cmd: dv.getUint16(30, true), frame: q[34], p: [0, 4, 8, 12].map(o => dv.getFloat32(o, true)), msg: msgId };
    u.next++; u.got = Date.now();
    if (u.next < u.count) { apAsk(); return; }
    A.u = null; sim.apDone = (sim.apDone || 0) + 1; if (sim.noFinalAck) return; apSend(47, [255, 190, 0, 0]);
  }
  function onUpload(msgId, p) {
    if (sim.ap) { air(0, p.length + 12, () => apUpload(msgId, p)); return; }
    const q = new Uint8Array(38); q.set(p.slice(0, 38));
    const dv = new DataView(q.buffer);
    if (msgId === 44) {
      const count = q[0] | (q[1] << 8);
      if (sim.up && sim.up.count === count && sim.up.next === 0) { upRequest(); return; }
      if (sim.maxItems != null && count > sim.maxItems) { send(47, [255, 190, 4, 0]); return; }   // NO_SPACE
      if (sim.up) clearTimeout(sim.up.timer);
      sim.up = { count, items: [], next: 0, tries: 0, timer: null };
      if (count === 0) { sim.mission = []; sim.up = null; send(47, [255, 190, 0, 0]); return; }
      upRequest(); return;
    }
    const u = sim.up; if (!u) return;
    const seq = dv.getUint16(28, true);
    if (seq !== u.next) return;
    if (sim.dropItems > 0) { sim.dropItems--; return; }            // lost on the radio: FC re-requests
    const asInt = msgId === 73; if (asInt && sim.floatOnly) return;                 // firmware from before MISSION_ITEM_INT
    const lat = asInt ? dv.getInt32(16, true) / 1e7 : dv.getFloat32(16, true), lon = asInt ? dv.getInt32(20, true) / 1e7 : dv.getFloat32(20, true);
    u.items[seq] = { lat, lon, alt: dv.getFloat32(24, true), cmd: dv.getUint16(30, true), frame: q[34],
      p: [0, 4, 8, 12].map(o => dv.getFloat32(o, true)), msg: msgId };
    if (sim.rejectSeq === seq) { clearTimeout(u.timer); sim.up = null; send(47, [255, 190, 1, 0]); return; }
    u.next++; u.tries = 0;
    if (u.next < u.count) { upRequest(); return; }
    clearTimeout(u.timer); sim.up = null;
    sim.mission = u.items; sim.uploads.push(u.items);
    if (!sim.noFinalAck) send(47, [255, 190, 0, 0]);
  }
  // ArduPilot fills the extension fields (progress, result_param2, target_system/component)
  const ack = (cmd, res) => send(77, [...u16(cmd), res, 0, 0, 0, 0, 0, 255, 190]);
  const text = sim.statusTextSend = (sev, s) => { const b = new Array(51).fill(0); b[0] = sev; for (let i = 0; i < s.length && i < 50; i++) b[1 + i] = s.charCodeAt(i); send(253, b); };

  // MISSION_CURRENT with total (newer ArduPilot) when the scenario asks for it
  setInterval(() => { if (sim.missionCurrentTotal) send(42, [...u16(0), ...u16(sim.mission.length), 0, 0]); }, 1000);

  // SYS_STATUS with the RC receiver bit. sim.rcViaMavlink models an ELRS/mLRS receiver in
  // MAVLink mode on a serial port: once a key is set, its unsigned RC is dropped → radio failsafe.
  setInterval(() => {
    if (sim.silent || !sim.sysStatus) return;
    const RC = 0x10000, rcOk = !(sim.rcViaMavlink && sim.signKey);
    if (sim._rcOk !== undefined && sim._rcOk && !rcOk && sim.fsText !== false) text(2, 'Radio Failsafe');
    if (sim._rcOk === false && rcOk && sim.fsText !== false) text(6, 'Radio Failsafe Cleared');
    sim._rcOk = rcOk;
    const b = [...u32(RC | 0x20), ...u32(RC | 0x20), ...u32((rcOk ? RC : 0) | 0x20), ...u16(200), ...u16(11800), ...u16(0xFFFF), ...new Array(12).fill(0), 90];
    send(1, b);
  }, 500);
  // Heartbeat: fixed wing, ArduPilot, custom mode enabled (+0x80 if armed)
  setInterval(() => sim.silent || send(0, [...u32(sim.mode || 0), 1, 3, 0x01 | (sim.armed ? 0x80 : 0), 3, 3]), 500);

  // ── compass cal model ──
  // Stream gating mirrors ArduPilot: a message flows only if the GCS asked for it
  // with interval > 0, or left it at the default (EXTRA3 stream rate). The
  // scenario can set extra3 = 0 to model a link where that stream is off.
  const streamOn = id => {
    const iv = sim.intervals[id];
    if (iv === undefined || iv === 0) return (sim.scenario.extra3 ?? 0) > 0;
    return iv > 0;
  };
  function magTick() {
    const m = sim.mag; if (!m) return;
    for (const c of m.comps) {
      if (c.final) continue;
      c.t += 1;
      if (c.status === 1 && c.t > 1) c.status = 2;
      if (c.status === 2) { c.pct = Math.min(33, c.pct + 6); if (c.pct >= 33) c.status = 3; }
      else if (c.status === 3) { c.pct = Math.min(99, c.pct + c.speed); if (c.pct >= 99) { c.final = true; c.status = c.result; c.pct = c.result === 4 ? 100 : c.pct; if (c.result === 4) c.saved = 1; } }
    }
    const mask = m.comps.reduce((a, c) => a | (1 << c.id), 0);
    for (const c of m.comps) {
      if (!c.final && streamOn(191)) {
        const cm = new Array(10).fill(0); for (let i = 0; i < Math.floor(c.pct * 0.8); i++) cm[i >> 3] |= 1 << (i & 7);
        send(191, [...f32(0), ...f32(0), ...f32(0), c.id, mask, c.status, 1, Math.floor(c.pct), ...cm]);
      }
    }
    sendReports();
  }
  function sendReports() {
    const m = sim.mag; if (!m || !streamOn(192)) return;
    const mask = m.comps.reduce((a, c) => a | (1 << c.id), 0);
    for (const c of m.comps) {
      if (!c.final) continue;
      send(192, [...f32(c.fitness), ...new Array(36).fill(0), c.id, mask, c.status, c.saved || 0]);
    }
  }
  setInterval(magTick, 250);

  // ── accel cal model ──
  function acalTick() {
    const a = sim.acal; if (!a) return;
    if (a.state === 'waiting') send(76, [...f32(a.step), ...new Array(24).fill(0), ...u16(42429), 0, 0, 0]);
    else if (a.state === 'done') send(76, [...f32(a.ok ? 16777215 : 16777216), ...new Array(24).fill(0), ...u16(42429), 0, 0, 0]);
  }
  setInterval(acalTick, 1000);

  function onCommandLong(p) {
    const dv = new DataView(p.buffer, p.byteOffset);
    const P = [0, 1, 2, 3, 4, 5, 6].map(i => dv.getFloat32(i * 4, true));
    const cmd = dv.getUint16(28, true);
    sim.log.push({ msg: 76, cmd, p: P });
    switch (cmd) {
      case 511: sim.intervals[P[0]] = P[1]; ack(cmd, 0); break;
      case 400:                                         // arm / disarm; sim.armRefuse = ['PreArm: ...'] to refuse
        if (Math.round(P[0]) === 1 && sim.armRefuse && sim.armRefuse.length && Math.round(P[1]) !== 21196) {
          sim.armRefuse.forEach(t => text(2, t)); setTimeout(() => ack(cmd, 4), 80); break;
        }
        sim.armed = Math.round(P[0]) === 1; ack(cmd, 0); break;
      case 42651: sim.battReset = { mask: P[0], pct: P[1] }; ack(cmd, sim.battResetResult || 0); break;
      case 512: case 520:
        ack(cmd, 0);
        if (!sim.noVersion && (cmd === 520 || Math.round(P[0]) === 148)) {
          sim.versionRequests = (sim.versionRequests || 0) + 1;
          const uid = sim.uid || [0x3f, 0x2a, 0x91, 0x07, 0x5c, 0x11, 0xe0, 0x42];
          const sw = [255, 7, 5, 4];                     // 4.5.7 official, little-endian u32
          send(148, [...new Array(8).fill(0), ...uid, ...sw, ...new Array(78 - 20).fill(0)]);
        }
        break;
      case 176: ack(cmd, 0); break;
      case 246:
        ack(cmd, sim.armed ? 4 : 0);
        if (!sim.armed) {                                  // reboot: quiet for a moment, then come back with SYSID_THISMAV
          sim.reboots = (sim.reboots || 0) + 1;
          const sp = sim.params.find(x => x[0] === 'SYSID_THISMAV');
          if (sp) {                                        // only scenarios that model SYSID_THISMAV go quiet
            sim.silent = true;
            setTimeout(() => { sim.sysid = Math.round(sp[1]); sim.silent = false; }, 1500);
          }
        }
        break;
      case 42424: {
        if (sim.armed) { ack(cmd, 4); text(4, 'Disarm to allow compass calibration'); break; }
        ack(cmd, 0);
        const sc = sim.scenario;
        const keepStale = sc.staleFailedReport && sim.mag;   // old calibrators linger briefly
        const fresh = () => {
          sim.mag = { comps: (sc.compasses || [{ id: 0, result: 4 }, { id: 1, result: 4 }]).map(c => ({
            id: c.id, result: c.result, fitness: c.fitness ?? (c.result === 4 ? 6.2 : 41.0), speed: c.speed ?? 12,
            status: 1, pct: 0, t: 0, final: false, saved: 0 })) };
        };
        if (keepStale) setTimeout(fresh, 1500); else fresh();
        break;
      }
      case 42425: {
        // ArduPilot: accept only succeeds on calibrators already at SUCCESS; it stops them all.
        const m = sim.mag;
        const ok = m && m.comps.every(c => c.final && c.status === 4);
        if (m) m.comps.forEach(c => { if (!c.final) { c.final = true; c.status = 0; c.stopped = true; } });
        if (m && !ok) sim.mag = null;     // stopped: no more progress or reports
        if (ok) m.comps.forEach(c => c.saved = 1);
        ack(cmd, ok ? 0 : 4);
        break;
      }
      case 42426: sim.mag = null; ack(cmd, 0); break;
      case 241: {
        const p5 = Math.round(P[4]);
        if (sim.armed) { ack(cmd, 4); break; }
        if (p5 === 1) {
          if (sim.scenario.noFullCal) { ack(cmd, 3); break; }
          setTimeout(() => {
            ack(cmd, 0);
            if (sim.scenario.dupFailAck) setTimeout(() => ack(cmd, 4), 300);   // duplicate broadcast copy rejected
            if (!sim.acal || sim.acal.state === 'done') sim.acal = { state: 'waiting', step: 1, ok: true };
            text(2, 'Place vehicle level and press any key.');
          }, 1200);
        } else if (p5 === 2 || p5 === 4) {
          setTimeout(() => ack(cmd, 0), 1500);
        } else ack(cmd, 3);
        break;
      }
      case 42429: {
        const a = sim.acal;
        if (!a || a.state !== 'waiting' || Math.round(P[0]) !== a.step) { ack(cmd, 4); break; }
        if (sim.scenario.dropConfirmAtStep === a.step && !a.dropped) { a.dropped = true; break; }  // lost on link
        ack(cmd, 0);
        a.state = 'sampling';
        setTimeout(() => {
          if (a.step === 6) { a.state = 'done'; a.ok = !sim.scenario.acalFail; text(2, a.ok ? 'Calibration successful' : 'Calibration FAILED'); }
          else { a.step++; a.state = 'waiting'; }
        }, 600);
        break;
      }
      default: ack(cmd, 0);
    }
  }

  function onFrame(b, via) {
    let msgId, p, crcPos;
    if (b[0] === 0xFE) { msgId = b[5]; p = b.slice(6, 6 + b[1]); crcPos = 6 + b[1]; }
    else if (b[0] === 0xFD) { msgId = b[7] | (b[8] << 8) | (b[9] << 16); p = b.slice(10, 10 + b[1]); crcPos = 10 + b[1]; }
    else return;
    const ex = RX_EXTRA[msgId];
    const crc = ex === undefined ? -1 : crc16([...b.slice(1, crcPos), ex]);
    const ok = crc === (b[crcPos] | (b[crcPos + 1] << 8));
    let sigOk = null;
    if (b[0] === 0xFD && (b[2] & 1)) {
      const len = b.length, mm = new Uint8Array(32 + len - 6); mm.set(sim.signKey || new Uint8Array(32)); mm.set(b.slice(0, len - 6), 32);
      const sg = sha256(mm).slice(0, 6); sigOk = sg.every((x, i) => x === b[len - 6 + i]);
    }
    // ArduPilot with a key: non-USB links accept only correctly signed frames (+ RADIO_STATUS/RADIO)
    const rejected = !!(ok && sim.signKey && !sim.scenario.usbChannel && sigOk !== true && msgId !== 109 && msgId !== 166);
    sim.rx.push({ msg: msgId, ok, via, raw: Array.from(b), signed: sigOk, rejected });
    if (!ok || rejected) return;                       // ArduPilot drops bad-CRC / unsigned frames
    if (msgId === 256) {                               // SETUP_SIGNING
      if (sim.armed) return;
      const key = p.slice(10, 42), ts = p.slice(0, 8);
      sim.signKey = (key.every(x => x === 0) && ts.every(x => x === 0)) ? null : new Uint8Array(key);
      sim.log.push({ msg: 256, enabled: !!sim.signKey });
      return;
    }
    if (msgId === 76) onCommandLong(p);
    else if (msgId === 23) { sim.log.push({ msg: 23, name: new TextDecoder().decode(p.slice(6, 22)).replace(/\0+$/, ''), value: new DataView(p.buffer, p.byteOffset).getFloat32(0, true) }); onParamMsg(23, p); }
    else if (msgId === 11) sim.log.push({ msg: 11 });
    else if (msgId === 20 || msgId === 21 || msgId === 23) onParamMsg(msgId, p);
    else if (msgId >= 117 && msgId <= 122) onLogMsg(msgId, p);
    else if (msgId === 44 || msgId === 73 || msgId === 39) onUpload(msgId, p);
    else if (sim.ap && (msgId === 43 || msgId === 51 || msgId === 40)) air(0, p.length + 12, () => { if (A.u) { apSend(47, [255, 190, 14, 0]); return; } if (msgId === 43) { apSend(44, [...u16(sim.mission.length), 255, 190, 0]); return; } const q = new Uint8Array(5); q.set(p); const seq = q[0] | (q[1] << 8); if (seq < sim.mission.length) air(1, 50, () => missionItem(seq, true)); });
    else if (msgId === 43) send(44, [...u16(sim.mission.length), 255, 190, 0]);
    else if (msgId === 51) { const q = new Uint8Array(5); q.set(p); const seq = q[0] | (q[1] << 8); if (seq < sim.mission.length) missionItem(seq, true); }
    else if (msgId === 40) { const seq = p[0] | (p[1] << 8); if (seq < sim.mission.length) missionItem(seq, false); }
  }

  // ── Dataflash logs (AP_Logger_MAVLinkLogTransfer): 1-based ids, 90-byte LOG_DATA, disarmed only ──
  // sim.logs = [{ time, data: Uint8Array }]; scenario.logDrop = fraction of LOG_DATA lost,
  // scenario.logMute = stop answering, scenario.logRate = packets per 10 ms tick.
  sim.logs = [];
  sim.logReq = [];
  let logTx = null;
  function logEntry(id) {
    const n = sim.logs.length, L = sim.logs[id - 1];
    send(118, [...u32(L ? L.time : 0), ...u32(L ? L.data.length : 0), ...u16(L ? id : 0), ...u16(n), ...u16(n)]);
  }
  function onLogMsg(msgId, p) {
    const q = new Uint8Array(12); q.set(p.slice(0, 12));
    const dv = new DataView(q.buffer);
    sim.logReq.push({ msg: msgId, a: dv.getUint32(0, true), b: dv.getUint32(4, true), id: dv.getUint16(8, true) });
    if (sim.scenario.logMute) return;
    if (sim.armed) { if (msgId !== 122) sim.statusText && sim.statusText(4, 'Disarm for log download'); return; }
    if (msgId === 117) {
      if (!sim.logs.length) return logEntry(0);
      let a = Math.max(1, dv.getUint16(0, true)), b = Math.min(sim.logs.length, dv.getUint16(2, true));
      for (let i = a; i <= b; i++) logEntry(i);
    } else if (msgId === 119) {
      const ofs = dv.getUint32(0, true), count = dv.getUint32(4, true), id = dv.getUint16(8, true);
      const L = sim.logs[id - 1]; if (!L) return;
      let pos = ofs, left = ofs >= L.data.length ? 0 : Math.min(L.data.length - ofs, count);
      clearInterval(logTx);
      logTx = setInterval(() => {
        for (let k = 0; k < (sim.scenario.logRate || 8); k++) {
          if (sim.armed || sim.scenario.logMute) { clearInterval(logTx); return; }
          const n = Math.min(90, left);
          const d = new Array(90).fill(0); for (let i = 0; i < n; i++) d[i] = L.data[pos + i];
          if (!(sim.scenario.logDrop && Math.random() < sim.scenario.logDrop)) send(120, [...u32(pos), ...u16(id), n, ...d]);
          pos += n; left -= n;
          if (n < 90 || left <= 0) { clearInterval(logTx); return; }
        }
      }, 10);
    } else if (msgId === 121) { sim.logs = []; }
    else if (msgId === 122) { clearInterval(logTx); }
  }

  function paramValue(i) {
    const [n, v] = sim.params[i]; const id = new Array(16).fill(0); for (let k = 0; k < n.length; k++) id[k] = n.charCodeAt(k);
    send(22, [...f32(v), ...u16(sim.params.length), ...u16(i), ...id, 9]);
  }
  const pid = (p, o) => { let s = ''; for (let k = 0; k < 16 && p[o + k]; k++) s += String.fromCharCode(p[o + k]); return s; };
  function onParamMsg(msgId, p) {
    const q = new Uint8Array(30); q.set(p.slice(0, 30));
    if (msgId === 21) { sim.params.forEach((_, i) => paramValue(i)); return; }
    if (msgId === 20) {
      const idx = new DataView(q.buffer).getInt16(0, true);
      const i = idx >= 0 ? idx : sim.params.findIndex(x => x[0] === pid(q, 4));
      if (i >= 0 && i < sim.params.length) paramValue(i);
      return;
    }
    const v = new DataView(q.buffer).getFloat32(0, true), n = pid(q, 6);   // PARAM_SET
    const i = sim.params.findIndex(x => x[0] === n);
    if (i >= 0) { sim.params[i][1] = v; paramValue(i); }
  }

  const dec = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  window.Android = {
    sendBroadcast(b64) { onFrame(dec(b64), 'broadcast'); },
    sendBytes(b64) { onFrame(dec(b64), 'bytes'); },
    setLinkState() {}, getConfig() { return '192.168.4.1,14550,14555'; }, setConfig() {},
    openMaps() {}, startUpdate() {}, checkForUpdates() {}, getAppVersion() { return 'test'; },
  };
  if (window.__newJava) window.Android.sendToVehicles = function (b64) { onFrame(dec(b64), 'vehicles'); };
})();
