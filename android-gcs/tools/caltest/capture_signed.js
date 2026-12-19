const { chromium } = require('playwright');
const html = process.argv[2];
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const page = await b.newPage();
  await page.route(/^https?:/, r => r.abort());
  await page.addInitScript(() => {
    window.__cap = []; window.__tag = '';
    window.Android = { sendBroadcast(x) { window.__cap.push([window.__tag, x]); }, sendBytes(x) { window.__cap.push([window.__tag, x]); },
      setLinkState(){}, getConfig(){ return '1.2.3.4,14550,14555'; }, setConfig(){}, openMaps(){}, startUpdate(){}, checkForUpdates(){}, getAppVersion(){ return 't'; } };
  });
  await page.goto('file://' + html);
  const out = await page.evaluate(() => {
    const T = (tag, fn) => { window.__tag = tag; try { fn(); } catch (e) { window.__cap.push([tag, 'ERR ' + e]); } };
    tele.fcSysId = 1; setSigningPassphrase('field-test-passphrase');
    const v = { sysid: 1, fcSysId: 1, missionDl: { active: true, count: 0, items: [], timer: null } };
    T('heartbeat', () => sendHeartbeat());
    T('mission_request_list', () => _sendMissionRequestList(v));
    v.missionDl.count = 3;
    T('mission_request_item', () => _requestMissionItem(v, 1));
    clearTimeout(v.missionDl.timer);
    T('mission_ack', () => { try { _finishMissionDownload(v); } catch (e) {} });
    T('request_streams', () => requestStreams({ sysid: 1, fcSysId: 1 }));
    T('command_long', () => fcSend(cmdLong(42424, 0, 0, 1, 0, 0, 0, 0)));
    T('set_mode', () => fcSend(setModeFrame(10)));
    T('guided_target', () => fcSend(buildGuidedTarget(-26.65, 153.09, 50)));
    T('param_read', () => paramRequestRead('COMPASS_CAL_FIT'));
    T('param_index', () => paramRequestByIndex(5));
    T('param_set', () => paramSet('COMPASS_CAL_FIT', 16));
    return window.__cap;
  });
  console.log(JSON.stringify(out));
  await b.close(); process.exit(0);
})();
