// Updates → What's new: markdown tables, numbered lists, and release notes pasted into GitHub as HTML.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const md = fs.readFileSync('/home/claude/out/release-notes-2026.12.12.6.md', 'utf8');
const md4 = fs.readFileSync('/home/claude/out/release-notes-2026.12.12.4.md', 'utf8');
// What GitHub got when the notes were pasted as formatted text (as in the screenshot), plus things that must not get through
const pasted = '<html><head></head><body><!--StartFragment--><html><head></head><body><h1>AeroNav GCS 2026.12.12.6 — Telemetry rate setting</h1><h2>Settings → Telemetry link → Telemetry rate</h2><p>Choose how much telemetry the app asks your aircraft to send:</p>' +
  '<table><thead><tr><th>Option</th><th>What it does</th></tr></thead><tbody><tr><td><strong>Auto</strong> (default)</td><td>5 a second on a normal telemetry radio.</td></tr><tr><td><strong>Aircraft</strong></td><td>The app doesn\'t change anything.</td></tr><tr><td><strong>1/s</strong>, <strong>2/s</strong>, <strong>5/s</strong></td><td>Fixed rates.</td></tr></tbody></table>' +
  '<ul><li><strong>Explanations:</strong> the setting says what it picked and why.</li></ul><h2>Tests</h2><ul><li>New <code>trate_test.js</code>: 17 checks.</li></ul>' +
  '<script>window.__pwned = 1</script><img src=x onerror="window.__pwned=2"><a href="javascript:window.__pwned=3" onclick="window.__pwned=4">link text</a><p style="color:red" onmouseover="x()">styled</p><!--EndFragment--></body></html></body></html>';
let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const page = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(/^https?:/, r => r.abort());
  await page.addInitScript(sim);
  await page.goto('file://' + html);

  console.log('▶ markdown');
  const m = await page.evaluate(s => { const d = document.createElement('div'); d.innerHTML = _updMd(s); return { tables: d.querySelectorAll('table').length, th: [...d.querySelectorAll('th')].map(x => x.textContent), rows: d.querySelectorAll('table tr').length, firstCell: d.querySelector('td') && d.querySelector('td').innerHTML, pipes: /\|/.test(d.textContent), text: d.textContent }; }, md);
  check('markdown table → a real table (header + 3 rows)', m.tables === 1 && m.th.join() === 'Option,What it does' && m.rows === 4, JSON.stringify(m.th));
  check('bold inside cells, no stray | characters', /<b>Auto<\/b> \(default\)/.test(m.firstCell) && !m.pipes, m.firstCell);
  const n = await page.evaluate(s => { const d = document.createElement('div'); d.innerHTML = _updMd(s); return { ol: d.querySelectorAll('ol > li').length, ulInOl: !!d.querySelector('ol'), digits: /(^|\s)[1-4]\. /.test(d.textContent) }; }, md4);
  check('numbered list → <ol> without literal "1." text', n.ol === 4 && !n.digits, JSON.stringify(n));

  console.log('▶ HTML pasted into GitHub');
  const h = await page.evaluate(s => { const d = document.createElement('div'); d.innerHTML = _updMd(s); return { html: d.innerHTML, text: d.textContent, tables: d.querySelectorAll('table').length, th: d.querySelectorAll('th').length, h1: /AeroNav GCS 2026\.12\.12\.6 —/.test(d.textContent), lis: d.querySelectorAll('li').length, code: d.querySelectorAll('code').length }; }, pasted);
  check('no raw tags shown as text', !/[<>]/.test(h.text) && !/StartFragment/.test(h.text), h.text.slice(0, 120));
  check('table, headings, bullets and code kept', h.tables === 1 && h.th === 2 && h.lis === 2 && h.code === 1 && /<h4>/.test(h.html), JSON.stringify({ t: h.tables, th: h.th, li: h.lis }));
  check('top title dropped (it’s shown above already)', !h.h1);
  check('nothing unsafe survives: no script, img, href, on* or style', !/<script|<img|href=|on\w+=|style=/i.test(h.html) && /link text/.test(h.text), h.html.slice(-160));
  await page.waitForTimeout(200);
  check('…and nothing ran', await page.evaluate(() => !window.__pwned));

  console.log('▶ on the Updates page');
  await page.evaluate(s => { window.onUpdateAvailable('2026.12.12.6', s); openPage('update'); }, pasted);
  await page.waitForTimeout(300);
  const ui = await page.evaluate(() => { const n = document.querySelector('.ud-notes'); const t = n.querySelector('table'); const r = t && t.getBoundingClientRect(), nr = n.getBoundingClientRect(); return { has: !!t, fits: r && r.left >= nr.left - 1, raw: /<\/?\w+>/.test(n.textContent) }; });
  check('What’s new shows the table, no raw HTML', ui.has && !ui.raw, JSON.stringify(ui));
  await page.evaluate(() => document.querySelector('.ud-notes table').scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: path.join(__dirname, 'notes_phone.png') });
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass}/${total} passed`);
  await b.close();
  process.exit(pass === total ? 0 : 1);
})();
