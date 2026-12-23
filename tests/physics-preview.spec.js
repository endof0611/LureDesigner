// Physics, recommendations and the action preview
const { test, expect, frames, slide } = require('./helpers');

test('every preset, buoyancy and technique: the preview simulation stays finite and keeps cycling', async ({ page }) => {
  const bad = await page.evaluate(() => {
    const out = [];
    for (const cat in PRESETS) for (const key in PRESETS[cat].items) for (const dens of [null, 0.2, 0.6, 1.0, 2.0]) {
      applyPreset(cat, key); if (dens) setCtl('density', dens); calcPhysics();
      const a = lastPhys.act, tag = PRESETS[cat].items[key].name + ' ' + (dens || '') + ' ' + lastPhys.buoyCode;
      for (const tech of LURE_TYPES[a.type].techs) for (const opt of [{ power: 1, pause: 1 }, { power: 0.5, pause: 2.5 }, { power: 1.6, pause: 0.5 }]) {
        const s = newSim(a, tech, false, opt); let changes = 0, last = s.phase, lastChange = 0;
        for (let i = 0; i < 24 * 120; i++) {
          animStep(s, a, tech, 1 / 120, opt);
          if (s.phase !== last) { changes++; last = s.phase; lastChange = s.t; }
          if (![s.x, s.d, s.v, s.pitch, s.lat].every(isFinite)) { out.push(tag + ' ' + tech + ': not finite'); break; }
        }
        if (s.maxD > a.maxDepth + 1e-9) out.push(tag + ' ' + tech + ': deeper than ' + a.maxDepth);
        if (['jerk', 'twitch', 'sweep', 'liftfall'].includes(tech) && (changes < 3 || 24 - lastChange > 14)) out.push(tag + ' ' + tech + ': stalled in ' + s.phase);
      }
    }
    return out;
  });
  expect(bad).toEqual([]);
});

test('lift & fall keeps lifting a floating vibration; "bottom" only for sinking ones', async ({ page }) => {
  const r = await page.evaluate(() => [[0.45, 1], [0.45, 3], [1.05, 13]].map(([dens, g]) => {
    applyPreset('seabass', 'vibe'); weights[0].g = weights[0].gp = g; setCtl('density', dens); calcPhysics();
    const a = lastPhys.act, s = newSim(a, 'liftfall', false, { power: 1, pause: 1 }); let lifts = 0, last = 'go';
    for (let i = 0; i < 24 * 120; i++) { animStep(s, a, 'liftfall', 1 / 120, { power: 1, pause: 1 }); if (s.phase !== last) { last = s.phase; if (last === 'go') lifts++; } }
    return { sinks: a.freeRate > 0, lifts, bottom: actionText(a, 'liftfall').includes('바닥 공략') };
  }));
  for (const x of r) { expect(x.lifts).toBeGreaterThanOrEqual(3); expect(x.bottom).toBe(x.sinks); }
});

test('the saved reference keeps running next to the preview (past 24 s, after a reload)', async ({ page }) => {
  const r = await page.evaluate(() => {
    localStorage.clear(); animRef = null;
    applyPreset('biggame', 'rapido'); toggleAnimation(); setAnimTech('sweep'); animPause(); animSaveRef();
    const out = [];
    for (const T of [10, 31, 60, 120]) {
      animReset(); for (let i = 0; i < T * 120; i++) { animStep(sim, lastPhys.act, animTech, 1 / 120, animOpt); animGhostStep(1 / 120); }
      out.push({ T, onScreen: animGhost.pts.filter(q => { const x = 340 + (q.x - sim.x) * 160; return x >= -20 && x <= 700; }).length,
        graph: animGhost.ser.filter(q => q.t >= sim.t - 6 && q.t <= sim.t).length, kept: animGhost.pts.length });
    }
    // saved mid-play: the ghost starts level with the live lure
    animReset(); for (let i = 0; i < 40 * 120; i++) animStep(sim, lastPhys.act, animTech, 1 / 120, animOpt);
    animSaveRef(); const mid = Math.abs(animGhost.x - sim.x);
    closeAnimation();
    return { out, mid, stored: JSON.parse(localStorage.getItem('lureDesigner.animRef')).a.dragK === animRef.a.dragK };
  });
  for (const x of r.out) { expect(x.onScreen, 'at ' + x.T + ' s').toBeGreaterThan(20); expect(x.graph).toBeGreaterThan(50); expect(x.kept).toBeLessThan(250); }
  expect(r.mid).toBeLessThan(0.05);
  expect(r.stored).toBe(true);
  await page.reload(); await page.waitForFunction(() => typeof lastPhys !== 'undefined' && lastPhys);
  const after = await page.evaluate(() => {
    applyPreset('biggame', 'rapido'); weights[0].g = weights[0].gp = 40; calcPhysics(); toggleAnimation(); setAnimTech('sweep'); animPause();
    const ghost = !!animGhost; for (let i = 0; i < 50 * 120; i++) { animStep(sim, lastPhys.act, animTech, 1 / 120, animOpt); animGhostStep(1 / 120); }
    const apart = Math.abs(animGhost.x - sim.x); closeAnimation();
    return { ghost, apart };
  });
  expect(after.ghost).toBe(true);
  expect(after.apart).toBeGreaterThan(0.5);   // the changed design moves differently from the saved one
});

test('a stored reference not as saved is dropped; parameters that are not all numbers run no ghost', async ({ page }) => {
  const load = async ref => {
    await page.evaluate(r => localStorage.setItem('lureDesigner.animRef', JSON.stringify(r)), ref);
    await page.reload(); await page.waitForFunction(() => typeof lastPhys !== 'undefined' && lastPhys);
    return page.evaluate(() => animRef && { a: 'a' in animRef, saved: 'saved' in animRef });
  };
  const type = await page.evaluate(() => lastPhys.act.type);
  const good = { type, tech: 'retrieve', pts: [{ x: 0, d: 0, lat: 0 }, { x: 0.5, d: 0.2, lat: 0 }], ser: [{ t: 0, d: 0, v: 0, p: 0 }], maxD: 0.3 };
  expect(await load({ ...good, type: 'constructor' })).toBe(null);   // inherited names passed as a lure type / technique
  expect(await load({ ...good, tech: 'toString' })).toBe(null);
  expect(await load({ ...good, pts: [null] })).toBe(null);            // stopped the preview on the first frame
  expect(await load({ ...good, ser: [{ t: 0 }] })).toBe(null);
  expect(await load({ ...good, a: { type, rodV: 'fast' }, opt: { power: 1, pause: 1 }, saved: 'x' })).toEqual({ a: false, saved: false });
  // that trajectory-only reference is drawn next to the preview
  await page.evaluate(() => { animTech = 'retrieve'; toggleAnimation(); });
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => { const ok = animRefOk() && !animGhost; closeAnimation(); return ok; })).toBe(true);
});

test('preview drawing: rings and splashes at the head, lip and eye at their real sizes', async ({ page }) => {
  const r = await page.evaluate(() => {
    const head = s => 340 + Math.cos(s.pitch * Math.PI / 180) * Math.max(0.3, Math.cos(s.yaw * Math.PI / 180)) * (xRange(sidePts).mx - lastPhys.cg.x) * animLureScale();
    applyPreset('etc', 'walker'); toggleAnimation(); setAnimTech('walk'); animPause(); animReset();
    let g = 0; do { animStep(sim, lastPhys.act, animTech, 1 / 120, animOpt); } while (!(sim.rings.length && sim.rings[sim.rings.length - 1].age <= 1 / 120 + 1e-9 && sim.t > 1) && ++g < 5000);
    const ring = Math.abs(340 + (sim.rings[sim.rings.length - 1].x - sim.x) * 160 - head(sim)); closeAnimation();
    applyPreset('biggame', 'popper'); toggleAnimation(); setAnimTech('pop'); animPause(); animReset();
    g = 0; do { animStep(sim, lastPhys.act, animTech, 1 / 120, animOpt); } while (!(sim.splash.length && sim.t > 1.3) && ++g < 5000);
    const splash = Math.abs(340 + (sim.splash[0].x - sim.x) * 160 - head(sim)); closeAnimation();
    applyPreset('etc', 'crank'); toggleAnimation(); animPause();
    const sc = animLureScale(), gm = lipGeom(sidePts[0].x * sc, sidePts[0].y * sc, lastPhys.lipLen * sc, lastPhys.lipAng * Math.PI / 180, 6 * sc);
    const lip = Math.hypot((gm.hull[2].x + gm.hull[3].x) / 2 - sidePts[0].x * sc, (gm.hull[2].y + gm.hull[3].y) / 2 - sidePts[0].y * sc) / (lastPhys.lipLen * sc);
    const eye = animEyeR(sc) / (document.getElementById('eyeSizeSlider').value * sc); closeAnimation();
    return { ring, splash, lip, eye };
  });
  expect(r.ring).toBeLessThan(4);
  expect(r.splash).toBeLessThan(4);
  expect(r.lip).toBeCloseTo(1, 2);
  expect(r.eye).toBeCloseTo(1, 5);
});

test('preview: the lure sits on its position and turns about its centre of gravity, also after a resize', async ({ page }) => {
  // The body's fill at the lure's position in the water, level and pitched, at the preset length and after
  // scaling it from the nose (the outline's origin then lies behind the tail of the short lure)
  const r = await page.evaluate(() => {
    const out = [];
    for (const len of [null, 45, 266]) {
      applyPreset('seabass', 'minnow'); if (len) scaleLengthAll(len);
      toggleAnimation(); animPause();
      for (const pitch of [0, 35]) {
        Object.assign(sim, { d: 0.5, pitch, yaw: 0, roll: 0, gh: [], hist: [], bubbles: [], rings: [], splash: [] });
        drawAnimation();
        const k = devicePixelRatio, y = WATER_Y + 0.5 * (animH - WATER_Y - 24) / sim.shown;
        const px = animCtx.getImageData(Math.round(ANIM_W / 2 * k), Math.round(y * k), 1, 1).data;
        out.push((len || 125) + 'mm ' + pitch + '°: ' + (px[0] > 240 && px[1] > 240 && px[2] > 240 ? 'body' : 'water'));
      }
      closeAnimation();
    }
    return out;
  });
  expect(r).toEqual(['125mm 0°: body', '125mm 35°: body', '45mm 0°: body', '45mm 35°: body', '266mm 0°: body', '266mm 35°: body']);
});

test('the recommendation does not change once applied', async ({ page }) => {
  const bad = await page.evaluate(() => {
    const out = [];
    for (const cat in PRESETS) for (const key in PRESETS[cat].items) for (const dens of [null, 0.3, 1.3]) for (const sp of [1, 3, 5]) {
      applyPreset(cat, key); if (dens) setCtl('density', dens); setSpeed(sp); calcPhysics();
      const k = r => JSON.stringify([r.tech, r.speed, r.power, r.pause]), a = k(recommendAction()); applyRecommended();
      if (k(recommendAction()) !== a) out.push(PRESETS[cat].items[key].name + ' ' + dens + ' ' + sp);
    }
    return out;
  });
  expect(bad).toEqual([]);
});

test('texts follow the design: sinking lip minnow, level diving pencil', async ({ page }) => {
  const r = await page.evaluate(() => {
    applyPreset('etc', 'jerk'); setCtl('density', 0.9); calcPhysics();
    const sinking = document.getElementById('phRecWhy').innerText;
    applyPreset('biggame', 'legato'); calcPhysics(); const level = actionText(lastPhys.act, 'sweep');
    applyPreset('biggame', 'aji'); calcPhysics(); const tail = actionText(lastPhys.act, 'sweep');
    return { sinking, level, tail };
  });
  expect(r.sinking).toContain('싱킹');
  expect(r.sinking).not.toContain('떠서');
  expect(r.level).toContain('수평 자세로');
  expect(r.tail).toContain('꼬리 숙인 자세로');
});

test('rest posture changes smoothly as the weight moves along every preset', async ({ page }) => {
  const bad = await page.evaluate(() => {
    const out = [];
    for (const cat in PRESETS) for (const key in PRESETS[cat].items) {
      applyPreset(cat, key); const w = weights[0]; let prev = null;
      for (let pos = 5; pos <= 95; pos++) {
        w.pos = pos; if (!weightFits(w)) { prev = null; continue; }
        calcPhysics(); const p = lastPhys.pitch;
        if (p === null || !isFinite(lastPhys.gm)) out.push(PRESETS[cat].items[key].name + ' ' + pos + '%: no posture');
        else { if (prev !== null && Math.abs(p - prev) > 15) out.push(PRESETS[cat].items[key].name + ' ' + pos + '%: jump'); prev = p; }
      }
    }
    return out;
  });
  expect(bad).toEqual([]);
});

test('rest posture: B straight above G at the solved pitch, in a bounded number of waterline evaluations', async ({ page }) => {
  const r = await page.evaluate(() => Object.entries(PRESETS).flatMap(([c, v]) => Object.keys(v.items).map(k => {
    applyPreset(c, k); calcPhysics();
    // count the cross-section evaluations of one physics run (all of them are in the rest-posture solver)
    const sect = sectionProfile(), seg = sect.seg; let n = 0; sect.seg = t => { n++; return seg(t); };
    try { calcPhysics(); } finally { sect.seg = seg; }
    const th = lastPhys.pitch * Math.PI / 180, cg = lastPhys.cg, cb = lastPhys.cb;
    return { name: v.items[k].name, evals: n, offset: Math.abs((cb.x - cg.x) * Math.cos(th) - (cb.z - cg.z) * Math.sin(th)) };
  })));
  for (const x of r) {
    expect(x.offset, x.name).toBeLessThan(1e-4);   // mm: no turning moment left
    expect(x.evals, x.name).toBeLessThan(42000);   // floating lures took 48 000-60 000 before the faster root finding
  }
});

test('a physics-only slider redoes the physics without redrawing the views; a drawn value or shown G / B redraws them', async ({ page }) => {
  await page.evaluate(() => { applyPreset('seabass', 'minnow'); window.views = 0; const rv = renderView; window.renderView = v => { views++; rv(v); }; });
  const drag = async (id, v) => {
    await page.evaluate(() => { views = 0; }); await slide(page, id, v); await frames(page);
    return page.evaluate(() => ({ views, weight: document.getElementById('phWeight').textContent, status: document.getElementById('statusInfo').textContent.split(' | ')[0] }));
  };
  const w0 = await page.textContent('#phWeight');
  const a = await drag('densitySlider', 0.8);
  expect(a.views).toBe(0);
  expect(a.weight).not.toBe(w0);                    // the physics did follow
  expect(a.status).toBe('MN001 (수정됨)');          // and the status line
  expect((await drag('speedSlider', 5)).views).toBe(0);
  expect((await drag('hookWeightSlider', 4)).views).toBe(0);
  expect((await drag('eyeSizeSlider', 6)).views).toBe(2);
  await page.evaluate(() => { document.getElementById('cgToggle').click(); }); await frames(page);
  expect((await drag('densitySlider', 0.6)).views).toBe(2);   // the G / B markers follow the physics
});

test('the comment and the recommendation read the rest posture as the posture readout does', async ({ page }) => {
  const r = await page.evaluate(() => {
    const t = id => document.getElementById(id).textContent, first = id => t(id).split('.')[0], out = {};
    applyPreset('etc', 'crank'); calcPhysics(); out.crank = [t('phPosture'), first('phComment')];
    applyPreset('seabass', 'minnow'); weights[0].pos = 20; calcPhysics(); out.head = [t('phPosture'), first('phComment')];
    applyPreset('seabass', 'minnow'); calcPhysics(); out.level = [t('phPosture'), first('phComment')];
    applyPreset('biggame', 'flyingfish'); weights[0].pos = 5; fitWeights(); calcPhysics(); out.noseDown = [t('phPosture'), t('phRecWhy')];
    applyPreset('biggame', 'legato'); calcPhysics(); out.flat = [t('phPosture'), t('phRecWhy')];
    // a diving pencil with a small tail-down posture (5-12°)
    for (let p = 24; p <= 70 && !out.mild; p++) { applyPreset('biggame', 'legato'); weights[0].pos = p; fitWeights(); calcPhysics();
      if (lastPhys.pitch <= -5.5 && lastPhys.pitch > -11.5) out.mild = [t('phPosture'), t('phRecWhy')]; }
    return out;
  });
  expect(r.crank).toEqual(['꼬리 숙임 9°', '💡 꼬리 숙인 정지 자세']);
  expect(r.head).toEqual(['머리 숙임 7°', '💡 머리 숙인 정지 자세 → 노즈다이브 경향']);
  expect(r.level).toEqual(['수평', '💡 수평 정지 자세 → 안정적']);
  expect(r.noseDown[0]).toBe('머리 숙임 85°');
  expect(r.noseDown[1]).toContain('머리 숙임 85°: 꼬리가 들려 있어 깊게 잠수하지 않음');
  expect(r.noseDown[1]).not.toContain('수평');
  expect(r.flat[0]).toBe('수평');
  expect(r.flat[1]).toContain('거의 수평이라 깊게 잠수하지 않음');
  expect(r.flat[1]).not.toMatch(/\(-?\d+°\)/);
  const deg = r.mild[0].match(/꼬리 숙임 (\d+)°/)[1];
  expect(r.mild[1]).toContain('꼬리 숙임이 ' + deg + '°로 작아 깊게 잠수하지 않음');
});

test('the pause setting lengthens or shortens the pauses of every technique that has them, floating lures too', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = [];
    for (const [cat, key, tech, light] of [['seabass', 'minnow', 'twitch'], ['biggame', 'aji', 'jerk'], ['biggame', 'aji', 'sweep'], ['biggame', 'popper', 'pop'],
      ['etc', 'jerk', 'jerk'], ['etc', 'crank', 'stopgo'], ['seabass', 'vibe', 'liftfall'], ['seabass', 'vibe', 'liftfall', true], ['seabass', 'spencil', 'twitch']]) {
      applyPreset(cat, key); if (light) { weights[0].g = weights[0].gp = 1; setCtl('density', 0.45); } calcPhysics();
      const a = lastPhys.act, v = [0.5, 1, 2.5].map(p => animSimulate(a, tech, { power: 1, pause: p }, 24).avgV);
      out.push([PRESETS[cat].items[key].name + ' ' + lastPhys.buoyCode + ' ' + tech, v[0] > v[1] * 1.02 && v[1] > v[2] * 1.02, v.map(x => x.toFixed(3)).join(' ')]);
    }
    return out;
  });
  for (const [what, ok, v] of r) expect(ok, what + ': ' + v).toBe(true);
});

test('the preview\'s pull and pause sliders are off where the technique has no pull / pause, and the recommendation sets neither there', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = [], off = () => ['animPowerSlider', 'animPauseSlider'].map(id => document.getElementById(id).disabled);
    for (const [cat, key, tech] of [['seabass', 'minnow', 'retrieve'], ['seabass', 'minnow', 'twitch'], ['etc', 'walker', 'walk'], ['etc', 'crank', 'stopgo'], ['biggame', 'popper', 'pop']]) {
      applyPreset(cat, key); toggleAnimation(); setAnimTech(tech); animPause(); out.push([tech, ...off()]); closeAnimation();
    }
    const bad = [];
    for (const cat in PRESETS) for (const key in PRESETS[cat].items) for (const dens of [null, 0.2, 0.3, 0.6, 1.2]) for (const w of [null, 0.3, 3]) {
      applyPreset(cat, key); if (dens) setCtl('density', dens); if (w) weights.forEach(x => { x.g = x.gp = x.g * w; }); fitWeights(); calcPhysics();
      const rec = recommendAction();
      if ((['retrieve', 'stopgo'].includes(rec.tech) && rec.power !== 1) || (['retrieve', 'walk'].includes(rec.tech) && rec.pause !== 1)) bad.push(PRESETS[cat].items[key].name + ' ' + dens + ' ' + w + ' ' + JSON.stringify(rec));
    }
    return { out, bad };
  });
  expect(r.out).toEqual([['retrieve', true, true], ['twitch', false, false], ['walk', false, true], ['stopgo', true, false], ['pop', false, false]]);
  expect(r.bad).toEqual([]);
});

// Lateral range (cm, past the first 4 s) and heading side changes of a 12 s retrieve at speed sp
const zigRun = `(sp) => { setSpeed(sp); calcPhysics(); const a = lastPhys.act, s = newSim(a, 'retrieve', false, { power: 1, pause: 1 });
  let mn = 0, mx = 0, flips = 0, side = 0;
  for (let i = 0; i < 12 * 120; i++) { animStep(s, a, 'retrieve', 1 / 120, { power: 1, pause: 1 });
    if (s.t > 4) { mn = Math.min(mn, s.lat); mx = Math.max(mx, s.lat); const g = Math.sign(Math.round(s.head)); if (g && g !== side) { flips++; side = g; } } }
  return { cm: +((mx - mn) * 100).toFixed(1), flips, z: actionText(a, 'retrieve').includes('Z자 슬라이드 ('), shown: document.getElementById('phWobbleW').textContent }; }`;

test('ET004 (rockfish): a slow retrieve slides it left and right in a Z, a faster one less, a quick one runs straight', async ({ page }) => {
  const r = await page.evaluate(run => {
    run = eval(run);
    applyPreset('etc', 'rockfish'); calcPhysics();
    const rec = recommendAction(), out = { rec: [rec.tech, rec.speed, rec.why[0].includes('Z자')], runs: [1, 2, 3, 4].map(run) };
    setSpeed(3); return out;
  }, zigRun);
  expect(r.rec).toEqual(['retrieve', 1, true]);
  const [s1, s2, s3, s4] = r.runs;
  expect(s1.cm).toBeGreaterThan(3); expect(s1.flips).toBeGreaterThanOrEqual(12); // slides on, both ways
  expect(s2.cm).toBeLessThan(s1.cm); expect(s2.cm).toBeGreaterThan(1.5);
  expect(s3.cm).toBeLessThan(1); expect(s4.cm).toBe(0);
  expect(r.runs.map(x => [x.z, x.shown])).toEqual([[true, 'Z자 슬라이드 + 롤링'], [true, 'Z자 슬라이드 + 롤링'],
    [false, 'S자 슬라이드 + 롤링 (저속에서 Z자)'], [false, 'S자 슬라이드 + 롤링 (저속에서 Z자)']]);
});

test('the Z slide needs flat sides and a level posture: a round, a tail-down or a rounder sinking pencil keeps to the S', async ({ page }) => {
  const r = await page.evaluate(run => {
    run = eval(run); const out = [];
    const cases = [['round', () => { topPts.forEach(p => { p.y *= 10 / 6; }); setCtl('density', 1.05); }],
      ['tail down', () => { weights[0].pos = 70; }], ['MN003', () => applyPreset('seabass', 'spencil')]];
    for (const [what, change] of cases) {
      applyPreset('etc', 'rockfish'); change(); calcPhysics();
      const a = lastPhys.act, rec = recommendAction(), s1 = run(1);
      out.push([what, a.type, a.zigYaw < 15, s1.z, s1.shown, rec.why.some(w => w.includes('Z자'))]);
    }
    setSpeed(3); return out;
  }, zigRun);
  expect(r).toEqual([['round', 'sinkingPencil', true, false, 'S자 슬라이드 + 롤링', false], ['tail down', 'sinkingPencil', true, false, 'S자 슬라이드 + 롤링', false],
    ['MN003', 'sinkingPencil', true, false, 'S자 슬라이드 + 롤링', false]]);
});
