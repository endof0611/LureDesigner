// The Content-Security-Policy lets the page's own script run, named by its hash, and nothing else: no handler in the
// markup, no other script. Controls name an action (data-click="…") that the script connects; those the script draws
// itself (presets, weight tabs, techniques, saved measurements) are connected as they are drawn.
const fs = require('fs');
const base = require('@playwright/test');
const { test, expect, APP } = require('./helpers');
const { check, write } = require('../tools/csp-hash');

// Plain page, not the shared fixture: here refusals are what is expected
base.test('injected scripts and handlers do not run', async ({ page }) => {
  const refused = [];
  page.on('console', m => { if (/Content Security Policy/.test(m.text())) refused.push(m.text()); });
  await page.goto(APP);
  await page.evaluate(async () => {
    window.ran = [];
    const box = document.createElement('div');
    box.innerHTML = '<button id="inj" onclick="ran.push(\'onclick\')">x</button><img src="data:," onerror="ran.push(\'onerror\')">';
    document.body.append(box);
    document.getElementById('inj').click();
    const s = document.createElement('script');
    s.textContent = 'ran.push("script")';
    document.body.append(s);
    await new Promise(r => setTimeout(r, 200));
  });
  expect(await page.evaluate(() => window.ran)).toEqual([]);
  // One each for the two handlers and the script
  expect(refused.filter(t => /script-src/.test(t)).length).toBeGreaterThanOrEqual(3);
});

// The browser refuses such a handler only when it fires, so a button that has one looks fine and does nothing
base.test('no control has a handler in the markup, drawn ones included', () => {
  const lines = fs.readFileSync(new URL(APP), 'utf8').replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\n]/g, '')).split('\n');
  const inline = lines.map((l, i) => [i + 1, l.trim()]).filter(([, l]) => !l.startsWith('//') && /\son[a-z]+\s*=\s*\\?["']/i.test(l));
  expect(inline.map(([n, l]) => 'index.html:' + n + ' ' + l.slice(0, 120)), 'use data-click / data-input / data-change and ACTIONS').toEqual([]);
});

test('the controls the script draws work by a click', async ({ page }) => {
  const get = f => page.evaluate(f);
  await page.click('#presetCats [data-click="showPresetCat:etc"]');
  await page.click('#presetList [data-click="loadPreset:etc:crank"]');
  expect(await get(() => [currentPreset.cat, currentPreset.key])).toEqual(['etc', 'crank']);

  // Panel titles are plain <div>s: opening the weight panel, then a weight's tab, drawn again at every change
  await page.click('.panel-title:text-is("웨이트")');
  await page.click('#weightAddBtn');
  const n = await get(() => weights.length);
  expect(n).toBeGreaterThan(1);
  await page.click('#weightTabs button:first-child');
  expect(await get(() => selWeight)).toBe(0);
  await page.click('#weightTabs button:last-child');
  expect(await get(() => selWeight)).toBe(n - 1);

  // Saved measurements: each ✕ deletes its own
  await page.click('#calibPanel .panel-title');
  for (const m of ['20', '21']) { await page.fill('#calM', m); await page.click('[data-click="calibAdd"]'); }
  await page.click('#calibList .calib-row:first-child button');
  expect(await get(() => calib.samples.map(s => s.m.M))).toEqual([21]);

  // Techniques in the preview, then its backdrop: a click in the dialog keeps it open, one beside it closes it
  await get(() => toggleAnimation());
  await page.click('#animTechs button:last-child');
  expect(await get(() => animTech === LURE_TYPES[lastPhys.act.type].techs.at(-1))).toBe(true);
  const shown = () => get(() => document.getElementById('animOverlay').style.display);
  await page.click('.anim-dlg h3');
  expect(await shown()).toBe('flex');
  await page.mouse.click(5, 450);
  expect(await shown()).toBe('none');
});

base.test('the hash tool: a changed script is stale until written again, CRLF line ends are not a change', async ({}, info) => {
  const file = info.outputPath('index.html'), html = fs.readFileSync(new URL(APP), 'utf8');
  fs.writeFileSync(file, html.replace(/\r?\n/g, '\r\n'));
  check(file);
  fs.writeFileSync(file, html.replace('</script>', '// changed\n</script>'));
  expect(() => check(file)).toThrow('npm run csp');
  expect(write(file)).toBe(true);
  check(file);
});
