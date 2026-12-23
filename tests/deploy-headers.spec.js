// The HTTP headers the deployed site sends (_headers, applied by Cloudflare): the app still works under them, and no
// other site can show it in a frame. index.html is served here as Cloudflare serves it, from a made-up https origin,
// with the headers read from _headers itself, so the test follows any change to that file.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

const ROOT = path.join(__dirname, '..');
const SITE = 'https://luredesigner.test/';
const OTHER = 'https://other-site.test/';

// The headers of _headers' rule for every path (/*), read as Cloudflare reads the file: # comments, indented name: value
function deployedHeaders() {
  const out = {};
  let inRule = false;
  for (const raw of fs.readFileSync(path.join(ROOT, '_headers'), 'utf8').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('/')) { inRule = line === '/*'; continue; }
    if (inRule) { const i = line.indexOf(':'); out[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
  }
  return out;
}

// Serve index.html at SITE with the deployed headers
const serveSite = page => page.route(SITE + '**', route => route.fulfill({
  status: 200,
  contentType: 'text/html; charset=utf-8',
  headers: deployedHeaders(),
  body: fs.readFileSync(path.join(ROOT, 'index.html')),
}));

test('under the deployed headers the app runs with nothing logged, and print and copy still work', async ({ page, context }) => {
  const headers = deployedHeaders();
  expect(headers['Content-Security-Policy']).toContain("frame-ancestors 'none'");
  expect(Object.keys(headers)).toEqual(expect.arrayContaining(['X-Frame-Options', 'X-Content-Type-Options', 'Referrer-Policy', 'Permissions-Policy', 'Cross-Origin-Opener-Policy']));

  // Any console error counts, so a header the browser cannot read (an unknown Permissions-Policy feature) fails too
  const logged = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logged.push(m.text()); });
  page.on('pageerror', e => logged.push('pageerror: ' + e.message));
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: SITE });
  await serveSite(page);
  const res = await page.goto(SITE);
  expect(res.headers()['x-frame-options']).toBe('DENY');
  await page.waitForFunction(() => typeof lastPhys !== 'undefined' && lastPhys);

  // Print: the print button fills the print area and opens the browser's print
  await page.evaluate(() => { window._printed = 0; window.print = () => { window._printed++; }; window.alert = () => {}; });
  await page.click('button[onclick="printLure()"]');
  expect(await page.evaluate(() => [window._printed, /<svg/.test(document.getElementById('printArea').innerHTML)])).toEqual([1, true]);

  // Copy: the SVG export's copy button puts the SVG on the clipboard
  await page.click('.header-actions .btn-accent');
  await page.click('button[onclick="copyExport(this)"]');
  await expect(page.locator('button[onclick="copyExport(this)"]')).toHaveText('✅ 복사됨');
  const [copied, shown] = await page.evaluate(async () => [await navigator.clipboard.readText(), document.getElementById('exportContent').value]);
  expect(copied).toBe(shown);
  expect(copied.startsWith('<svg')).toBe(true);

  expect(logged).toEqual([]);
});

test('no other site can show the page in a frame', async ({ page }) => {
  await serveSite(page);
  await page.route(OTHER, route => route.fulfill({ status: 200, contentType: 'text/html', body: '<iframe src="' + SITE + '" width="800" height="600"></iframe>' }));
  const logged = [];
  page.on('console', m => logged.push(m.text()));
  await page.goto(OTHER); // its load waits for the frame's
  // The frame holds the browser's own error page, not the app, and the browser says why
  const frame = page.frames().find(f => f !== page.mainFrame());
  expect(await frame.evaluate(() => typeof printLure).catch(() => 'not reachable')).not.toBe('function');
  expect(logged.some(t => /frame-ancestors 'none'/.test(t))).toBe(true);
});
