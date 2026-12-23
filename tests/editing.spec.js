// Editing on the canvas: clicks and drags, keys, mouse buttons, symmetry, dialogs, pinch
const { test, expect, frames, slide, screenOf, pointOf } = require('./helpers');

const eyeXY = page => page.evaluate(() => eyes[0]).then(q => screenOf(page, 'side', q));
const weightXY = page => page.evaluate(() => { const wp = weightPlacement(flattenSmooth(sidePts, SM, 12), weights[0]); return { x: wp.x, y: wp.z }; }).then(q => screenOf(page, 'side', q));
const state = page => page.evaluate(() => JSON.stringify({ s: sidePts, e: eyes, w: weights }));

for (const what of ['point', 'eye', 'weight']) {
  test(`a click on a ${what} only selects it; a drag edits with one undo step`, async ({ page }) => {
    await page.evaluate(() => { applyPreset('seabass', 'minnow'); undoStack = []; });
    await frames(page);
    const xy = what === 'point' ? await pointOf(page, 'side', 5) : what === 'eye' ? await eyeXY(page) : await weightXY(page);
    const before = await state(page);
    await page.mouse.move(xy.x, xy.y); await page.mouse.down(); await page.mouse.move(xy.x + 1, xy.y + 1); await page.mouse.up();
    expect(await page.evaluate(() => ({ n: undoStack.length, dirty: isModified() }))).toEqual({ n: 0, dirty: false });
    await page.mouse.move(xy.x, xy.y); await page.mouse.down(); await page.mouse.move(xy.x - 25, xy.y + 4, { steps: 5 }); await page.mouse.up();
    expect(await page.evaluate(() => ({ n: undoStack.length, dirty: isModified() }))).toEqual({ n: 1, dirty: true });
    expect(await state(page)).not.toBe(before);
    await page.evaluate(() => undoAction());
    expect(await state(page)).toBe(before);
  });
}

test('"−" with nothing to remove and a size sync with nothing to sync leave no undo step', async ({ page }) => {
  const r = await page.evaluate(() => {
    applyPreset('seabass', 'minnow'); undoStack = []; eyes = []; const before = isModified();
    removePart('eye'); syncToSide(); syncToTop();
    const quiet = { n: undoStack.length, same: isModified() === before };
    topPts.forEach(q => q.x *= 0.9); syncToSide();
    return { quiet, synced: { n: undoStack.length, same: Math.abs(xRange(topPts).mn - xRange(sidePts).mn) < 0.01 } };
  });
  expect(r.quiet).toEqual({ n: 0, same: true });
  expect(r.synced).toEqual({ n: 1, same: true });
});

test('Delete removes the selected part after a sidebar control was used', async ({ page }) => {
  await page.evaluate(() => document.querySelectorAll('.panel.collapsed').forEach(x => x.classList.remove('collapsed')));
  await page.click('#eyeSizeSlider');
  let xy = await eyeXY(page); await page.mouse.click(xy.x, xy.y); await page.keyboard.press('Delete');
  expect(await page.evaluate(() => eyes.length)).toBe(0);
  // Backspace with a typed calibration value: the part goes, the value stays
  await page.evaluate(() => applyPreset('seabass', 'minnow')); await frames(page);
  await page.fill('#calM', '16.5');
  xy = await eyeXY(page); await page.mouse.click(xy.x, xy.y); await page.keyboard.press('Backspace');
  expect(await page.evaluate(() => eyes.length)).toBe(0);
  expect(await page.inputValue('#calM')).toBe('16.5');
});

test('only the left mouse button edits', async ({ page }) => {
  let a = await pointOf(page, 'side', 6);
  await page.evaluate(() => setTool('add')); let n = await page.evaluate(() => sidePts.length);
  await page.mouse.click(a.x + 3, a.y - 20, { button: 'right' }); await page.mouse.click(a.x + 3, a.y - 20, { button: 'middle' });
  expect(await page.evaluate(() => sidePts.length)).toBe(n);
  await page.mouse.click(a.x + 3, a.y - 20);
  expect(await page.evaluate(() => sidePts.length)).toBe(n + 1);
  await page.evaluate(() => setTool('delete')); n = await page.evaluate(() => sidePts.length); a = await pointOf(page, 'side', 6);
  await page.mouse.click(a.x, a.y, { button: 'right' });
  expect(await page.evaluate(() => sidePts.length)).toBe(n);
  await page.mouse.click(a.x, a.y);
  expect(await page.evaluate(() => sidePts.length)).toBe(n - 1);
  await page.evaluate(() => { setTool('move'); applyPreset('seabass', 'minnow'); undoStack = []; }); await frames(page);
  a = await pointOf(page, 'side', 6); const y0 = await page.evaluate(() => sidePts[6].y);
  await page.mouse.move(a.x, a.y); await page.mouse.down({ button: 'right' }); await page.mouse.move(a.x, a.y - 40, { steps: 4 }); await page.mouse.up({ button: 'right' });
  expect(await page.evaluate(() => [sidePts[6].y, undoStack.length])).toEqual([y0, 0]);
});

test('a drag whose button release was missed ends instead of following the pointer', async ({ page }) => {
  let a = await pointOf(page, 'side', 6);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x, a.y - 20, { steps: 3 });
  const y = await page.evaluate(() => sidePts[6].y);
  for (const dy of [60, 80]) await page.evaluate(([x, y]) => document.getElementById('sideSVG').dispatchEvent(
    new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', buttons: 0, clientX: x, clientY: y, bubbles: true })), [a.x, a.y - dy]);
  expect(await page.evaluate(() => [sidePts[6].y, dragType])).toEqual([y, null]);
  await page.mouse.up();
  a = await pointOf(page, 'side', 8); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x, a.y - 10, { steps: 2 });
  await page.evaluate(() => document.getElementById('sideSVG').dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1, pointerType: 'mouse', bubbles: true })));
  expect(await page.evaluate(() => dragType)).toBe(null);
  await page.mouse.up();
});

test('with symmetry on, the nose and the odd tail point stay on the axis', async ({ page }) => {
  await page.evaluate(() => applyPreset('seabass', 'minnow'));
  await slide(page, 'topPtsSlider', 25, true); await frames(page);
  const half = await page.evaluate(() => Math.floor(topPts.length / 2));
  for (const i of [0, half]) {
    const a = await pointOf(page, 'top', i), x0 = await page.evaluate(i => topPts[i].x, i);
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x - 12, a.y + 15, { steps: 4 }); await page.mouse.up();
    const q = await page.evaluate(i => topPts[i], i);
    expect(q.y).toBe(0);
    expect(Math.abs(q.x - x0)).toBeGreaterThan(1);
  }
  const r = await page.evaluate(() => { applyPreset('biggame', 'type2'); const y0 = sidePts[0].y; document.getElementById('symSide').click(); const y1 = sidePts[0].y; undoAction(); return [y0, y1, sidePts[0].y]; });
  expect(r).toEqual([-2.5, 0, -2.5]);
});

test('with a dialog open, Delete / Backspace leave the lure alone and Esc closes it', async ({ page }) => {
  let xy = await eyeXY(page); await page.mouse.click(xy.x, xy.y);
  await page.evaluate(() => document.getElementById('physicsResult').classList.remove('collapsed'));
  await page.click('#animBtn'); await page.click('#animPlayBtn');
  await page.keyboard.press('Backspace'); await page.keyboard.press('Delete');
  expect(await page.evaluate(() => eyes.length)).toBe(1);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => [document.getElementById('animOverlay').style.display, animRunning])).toEqual(['none', false]);
  await page.click('.header-actions .btn-accent');
  await page.keyboard.press('Delete');
  expect(await page.evaluate(() => eyes.length)).toBe(1);
  await page.click('#exportContent'); await page.keyboard.press('Escape');
  expect(await page.evaluate(() => document.getElementById('exportOverlay').style.display)).toBe('none');
  await page.keyboard.press('Delete');
  expect(await page.evaluate(() => eyes.length)).toBe(0);
  // Esc also closes the size-sync menu
  await page.click('#syncWrap > .btn'); await page.keyboard.press('Escape');
  expect(await page.evaluate(() => document.getElementById('syncMenu').style.display)).toBe('none');
});

test('pinch zoom with a finger starting on a point moves nothing and records nothing', async ({ page }) => {
  const r = await page.evaluate(() => {
    const svg = document.getElementById('sideSVG'), rc = svg.getBoundingClientRect(), o = viewOrigin('side');
    svg.setPointerCapture = () => {}; svg.releasePointerCapture = () => {}; // synthetic touches have no real pointer to capture
    const P = q => ({ x: rc.left + o.cx + q.x * viewZoom, y: rc.top + o.cy + q.y * viewZoom });
    const ev = (type, id, x, y) => svg.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true, isPrimary: id === 1 }));
    undoStack = []; const before = JSON.stringify(sidePts), z0 = viewZoom, a = P(sidePts[5]);
    ev('pointerdown', 1, a.x, a.y); ev('pointermove', 1, a.x + 2, a.y + 1); ev('pointerdown', 2, a.x + 120, a.y);
    for (let k = 1; k <= 10; k++) { ev('pointermove', 2, a.x + 120 + k * 12, a.y); ev('pointermove', 1, a.x - k * 4, a.y); }
    ev('pointerup', 2, a.x + 240, a.y); for (let k = 1; k <= 5; k++) ev('pointermove', 1, a.x - 40 - k * 10, a.y + k * 3); ev('pointerup', 1, a.x - 90, a.y + 15);
    return { zoomed: viewZoom / z0 > 1.3, moved: JSON.stringify(sidePts) !== before, undo: undoStack.length, dirty: isModified() };
  });
  expect(r).toEqual({ zoomed: true, moved: false, undo: 0, dirty: false });
});

test('view settings: control points, G / B markers and retrieve speed; not part of undo', async ({ page }) => {
  const count = () => page.evaluate(() => ({ pts: document.querySelectorAll('#sideSVG .control-point').length === sidePts.length,
    gb: [...document.querySelectorAll('#sideSVG text')].filter(t => t.textContent === 'G' || t.textContent === 'B').length }));
  await page.evaluate(() => { document.querySelectorAll('.panel.collapsed').forEach(x => x.classList.remove('collapsed')); applyPreset('etc', 'crank'); undoStack = []; });
  await frames(page);
  expect(await count()).toEqual({ pts: true, gb: 0 });
  await page.click('#cgToggle + .toggle-slider'); await page.click('#showPtsToggle + .toggle-slider'); await frames(page);
  expect(await count()).toEqual({ pts: false, gb: 2 });
  // a lipped lure runs deeper at a faster retrieve
  const depth = () => page.evaluate(() => parseFloat(document.getElementById('phDepth').textContent));
  const slow = await (async () => { await page.evaluate(() => { const s = document.getElementById('speedSlider'); s.value = 1; s.dispatchEvent(new Event('input', { bubbles: true })); }); await frames(page); return depth(); })();
  const fast = await (async () => { await page.evaluate(() => { const s = document.getElementById('speedSlider'); s.value = 5; s.dispatchEvent(new Event('input', { bubbles: true })); }); await frames(page); return depth(); })();
  expect(fast).toBeGreaterThan(slow);
  expect(await page.evaluate(() => [viewSet.speed, document.getElementById('speedVal').textContent, undoStack.length, isModified()])).toEqual([5, '매우빠름', 0, false]);
  // an undo of a lure edit leaves the view settings alone
  await page.evaluate(() => { addPart('eye'); undoAction(); }); await frames(page);
  expect(await count()).toEqual({ pts: false, gb: 2 });
  expect(await page.evaluate(() => viewSet.speed)).toBe(5);
});

test('"(수정됨)" follows the lure, not the edits', async ({ page }) => {
  const state = () => page.evaluate(() => ({ undo: undoStack.length, modified: isModified(), status: document.getElementById('statusInfo').textContent.split(' | ')[0] }));
  await page.evaluate(() => { document.querySelectorAll('.panel.collapsed').forEach(x => x.classList.remove('collapsed')); applyPreset('seabass', 'minnow'); undoStack = []; });
  // a point-count slider moved and brought back without letting go
  await page.evaluate(() => { const s = document.getElementById('sidePtsSlider'), n = +s.value; for (const v of [n - 2, n - 4, n]) { s.value = v; s.dispatchEvent(new Event('input', { bubbles: true })); } s.dispatchEvent(new Event('change', { bubbles: true })); });
  await frames(page);
  expect(await state()).toEqual({ undo: 0, modified: false, status: 'MN001' });
  // a value changed and changed back by hand: two undo steps, but the lure is the preset again
  for (const v of [0.6, 0.45]) { await page.evaluate(v => { lastSaveT = 0; const s = document.getElementById('densitySlider'); s.value = v; s.dispatchEvent(new Event('input', { bubbles: true })); }, v); await frames(page); }
  expect(await state()).toEqual({ undo: 2, modified: false, status: 'MN001' });
  // the proportional-scaling mode is not a change of the lure
  await page.evaluate(() => document.getElementById('propToggle').click()); await frames(page);
  expect((await state()).modified).toBe(false);
  // a weight pushed past the furthest it can go: nothing moves, no undo step
  await page.evaluate(() => { applyPreset('biggame', 'aji'); setWeightProp('pos', 95); undoStack = []; lastSaveT = 0; });
  const pos = await page.evaluate(() => weights[0].pos);
  await page.evaluate(() => { const s = document.getElementById('weightPosSlider'); s.value = 95; s.dispatchEvent(new Event('input', { bubbles: true })); });
  expect(await page.evaluate(() => [weights[0].pos, undoStack.length, document.getElementById('weightNote').textContent.includes('멈춤')])).toEqual([pos, 0, true]);
});

for (const [what, button] of [['the loaded preset', '.preset-btn.active'], ['"초기화"', 'button[onclick="resetShape()"]']]) {
  test(`clicking ${what}: nothing when unchanged, a reset (with undo) after edits`, async ({ page }) => {
    await page.evaluate(() => { applyPreset('seabass', 'minnow'); undoStack = []; });
    await page.evaluate(b => document.querySelector(b).click(), button);
    expect(await page.evaluate(() => [undoStack.length, isModified()])).toEqual([0, false]);
    await page.evaluate(() => { addPart('eye'); });
    expect(await page.evaluate(() => isModified())).toBe(true);
    await page.evaluate(b => document.querySelector(b).click(), button);
    expect(await page.evaluate(() => [undoStack.length, isModified(), eyes.length])).toEqual([2, false, 1]);
  });
}

test('undo across preset switches keeps "(수정됨)" right', async ({ page }) => {
  const r = await page.evaluate(() => {
    applyPreset('seabass', 'minnow'); undoStack = [];
    const out = [];
    addPart('eye'); out.push(isModified());                       // MN001 edited
    loadPreset('biggame', 'aji'); out.push(isModified());         // BG001 as loaded
    undoAction(); out.push(currentPreset.key, isModified());      // back to the edited MN001
    undoAction(); out.push(currentPreset.key, isModified());      // MN001 as loaded
    return out;
  });
  expect(r).toEqual([true, false, 'minnow', true, 'minnow', false]);
});

test('wheel and trackpad zoom by how far they move, about the pointer', async ({ page }) => {
  const center = await page.evaluate(() => { const r = document.getElementById('sideSVG').getBoundingClientRect(); return { x: r.left + r.width * 0.3, y: r.top + r.height * 0.6 }; });
  await page.mouse.move(center.x, center.y);
  const under = () => page.evaluate(([x, y]) => localPos({ clientX: x, clientY: y }, 'side'), [center.x, center.y]);
  const z0 = await page.evaluate(() => viewZoom), q0 = await under();
  for (let i = 0; i < 30; i++) await page.mouse.wheel(0, 2);           // a gentle trackpad swipe: 60 px in all
  const z1 = await page.evaluate(() => viewZoom), q1 = await under();
  expect(z1 / z0).toBeGreaterThan(0.9);                                 // about 5 %, not 8 % per event (was 12× out)
  expect(z1 / z0).toBeLessThan(0.97);
  expect(Math.hypot(q1.x - q0.x, q1.y - q0.y)).toBeLessThan(0.05);      // the point under the pointer stays put (mm)
  await page.evaluate(() => resetView());
  const z2 = await page.evaluate(() => viewZoom); await page.mouse.wheel(0, 100);  // one mouse-wheel notch
  expect(await page.evaluate(() => viewZoom) / z2).toBeCloseTo(0.92, 2);
});

test('Ctrl / Cmd+Z undoes, also with a slider focused; a number field keeps its own', async ({ page }) => {
  await page.evaluate(() => { document.querySelectorAll('.panel.collapsed').forEach(x => x.classList.remove('collapsed')); applyPreset('seabass', 'minnow'); undoStack = []; addPart('eye'); addPart('eye'); });
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => eyes.length)).toBe(2);
  await page.focus('#densitySlider'); await page.keyboard.press('Meta+z');
  expect(await page.evaluate(() => eyes.length)).toBe(1);
  await page.evaluate(() => { addPart('eye'); });
  await page.click('#calM'); await page.keyboard.type('12'); await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => eyes.length)).toBe(2);               // the field's own undo, not the design's
});

test('Ctrl+Z during a drag finishes the drag, then undoes it', async ({ page }) => {
  // The step before has fewer points than the lure being dragged (crank: 26 side points)
  await page.evaluate(() => { applyPreset('seabass', 'minnow'); undoStack = []; changePts('side', 10); });
  const minnow10 = await state(page);
  await page.evaluate(() => loadPreset('etc', 'crank')); await frames(page);
  let a = await pointOf(page, 'side', 20);
  await page.mouse.move(a.x, a.y); await page.mouse.down();
  await page.keyboard.press('Control+z');                              // before the point has moved
  await page.mouse.move(a.x + 30, a.y + 20, { steps: 3 }); await page.mouse.up(); await frames(page);
  expect(await state(page)).toBe(minnow10);                            // back to the 10-point minnow, and the drag is over
  // after it has moved: the moved point is undone, and moving on edits nothing
  const before = await state(page), steps = await page.evaluate(() => undoStack.length);
  a = await pointOf(page, 'side', 5);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x + 20, a.y + 10, { steps: 3 });
  await page.keyboard.press('Control+z');
  await page.mouse.move(a.x + 40, a.y + 20, { steps: 3 }); await page.mouse.up(); await frames(page);
  expect([await state(page), await page.evaluate(() => [undoStack.length, isModified()])]).toEqual([before, [steps, true]]);
});

test('Delete during a part drag finishes the move, then removes the part (both undoable)', async ({ page }) => {
  await page.evaluate(() => { applyPreset('seabass', 'minnow'); undoStack = []; addPart('eye'); undoStack = []; });
  await frames(page);
  const start = await page.evaluate(() => JSON.stringify(eyes)), a = await eyeXY(page);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x + 15, a.y, { steps: 3 });
  const moved = await page.evaluate(() => JSON.stringify(eyes)), other = await page.evaluate(() => JSON.stringify(eyes[1]));
  await page.keyboard.press('Delete');
  await page.mouse.move(a.x + 30, a.y, { steps: 3 }); await page.mouse.up(); await frames(page);
  // the other eye stays where it was (the drag must not carry on with it)
  expect(await page.evaluate(() => [eyes.length, JSON.stringify(eyes[0]), undoStack.length])).toEqual([1, other, 2]);
  await page.evaluate(() => undoAction());
  expect(await page.evaluate(() => JSON.stringify(eyes))).toBe(moved);
  await page.evaluate(() => undoAction());
  expect(await page.evaluate(() => JSON.stringify(eyes))).toBe(start);
});

// On a tablet a second finger can reach a button while the first still drags
test('a button that replaces the lure or removes what is dragged finishes the drag first, as the keys do', async ({ page }) => {
  const drag = async (xy, act) => {
    await page.mouse.move(xy.x, xy.y); await page.mouse.down(); await page.mouse.move(xy.x - 20, xy.y + 10, { steps: 3 });
    await page.evaluate(act);
    await page.mouse.move(xy.x - 40, xy.y + 20, { steps: 3 }); await page.mouse.up(); await frames(page);
  };
  const fresh = async () => { await page.evaluate(() => { applyPreset('seabass', 'minnow'); undoStack = []; }); await frames(page); };
  // the undo button: the drag's own step is undone and moving on edits nothing (no change left without an undo step)
  await fresh();
  const before = await state(page);
  await drag(await pointOf(page, 'side', 5), () => undoAction());
  expect([await state(page), await page.evaluate(() => [undoStack.length, isModified()])]).toEqual([before, [0, false]]);
  // the dragged weight, eye or point removed (each threw on every move after it): the drag and the removal are two steps
  for (const [xy, act] of [[weightXY, () => removeWeight()], [eyeXY, () => removePart('eye')], [p => pointOf(p, 'side', 20), () => changePts('side', 8)]]) {
    await fresh();
    await drag(await xy(page), act);
    expect(await page.evaluate(() => [undoStack.length, dragType, isPan])).toEqual([2, null, false]);
  }
  // another preset picked mid-drag: the drag doesn't carry on into it
  await fresh();
  await drag(await pointOf(page, 'side', 5), () => loadPreset('etc', 'crank'));
  expect(await page.evaluate(() => [currentPreset.key, undoStack.length, isModified()])).toEqual(['crank', 2, false]);
});

test('the height and width sliders refit the view when the lure no longer fits', async ({ page }) => {
  const fits = view => page.evaluate(view => {
    const c = document.getElementById(view + 'Cont'), o = viewOrigin(view), y = yRange(viewPts(view));
    return o.cy + y.mn * viewZoom >= 10 && o.cy + y.mx * viewZoom <= c.clientHeight - 10;
  }, view);
  await page.evaluate(() => applyPreset('seabass', 'minnow'));
  await slide(page, 'sideHSlider', 80, true); await frames(page);
  expect(await fits('side')).toBe(true);
  await page.evaluate(() => applyPreset('seabass', 'minnow'));
  await page.evaluate(() => { topPan.y = 100; render(true); });  // only the top view near its edge
  await slide(page, 'topWSlider', 60, true); await frames(page);
  expect(await fits('top')).toBe(true);
});

test('the cross-section preview follows a point drag that changes the height : width ratio', async ({ page }) => {
  await page.evaluate(() => applyPreset('seabass', 'minnow'));
  const a = await pointOf(page, 'top', 6);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x, a.y - 60, { steps: 4 }); await page.mouse.up();
  await frames(page);
  const r = await page.evaluate(() => {
    const p = document.querySelector('#sectPreview polygon').getAttribute('points').split(' ').map(s => s.split(',').map(Number));
    const [, H, W] = lureSize();
    return { shown: Math.max(...p.map(q => q[0])) / Math.max(...p.map(q => q[1])), lure: W / H };
  });
  expect(r.lure).toBeGreaterThan(1.5);                                 // the drag made it wider than high
  expect(r.shown).toBeCloseTo(r.lure, 1);
});

test('leaving a modified design asks first; an unmodified one does not', async ({ page }) => {
  const leave = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
  expect(await leave()).toBe(false);
  await page.evaluate(() => addPart('eye'));
  expect(await leave()).toBe(true);
  await page.evaluate(() => undoAction());
  expect(await leave()).toBe(false);
});

test('the add-weight button is off at the 8-weight limit', async ({ page }) => {
  const r = await page.evaluate(() => {
    applyPreset('biggame', 'aji'); for (let i = 0; i < 7; i++) addWeight();
    const b = document.getElementById('weightAddBtn'), at8 = [b.disabled, b.title]; removeWeight();
    return { at8, at7: b.disabled };
  });
  expect(r.at8).toEqual([true, '웨이트는 최대 8개']);
  expect(r.at7).toBe(false);
});

test('symmetry switched on or off: "(수정됨)" only when it mirrors the outline', async ({ page }) => {
  const flip = id => page.evaluate(id => document.getElementById(id).click(), id);
  const st = () => page.evaluate(() => [isModified(), document.getElementById('statusInfo').textContent.split(' | ')[0], undoStack.length]);
  await page.evaluate(() => { applyPreset('seabass', 'minnow'); undoStack = []; });
  // top symmetry off: the outline stays as it is (still a step of the undo)
  await flip('symTop'); await frames(page);
  expect(await st()).toEqual([false, 'MN001', 1]);
  // side symmetry on: MN001's back and belly differ, so they are mirrored
  await flip('symSide'); await frames(page);
  expect(await st()).toEqual([true, 'MN001 (수정됨)', 2]);
  await page.evaluate(() => undoAction()); await frames(page);
  expect(await st()).toEqual([false, 'MN001', 1]);
  // ET002's back and belly are already the same: side symmetry on changes nothing
  await page.evaluate(() => { applyPreset('etc', 'walker'); undoStack = []; });
  const before = await page.evaluate(() => JSON.stringify(sidePts));
  await flip('symSide'); await frames(page);
  expect(await page.evaluate(b => [design.symSide, JSON.stringify(sidePts) === b], before)).toEqual([true, true]);
  expect(await st()).toEqual([false, 'ET002', 1]);
});

test('hidden control points are locked: a press pans, add / delete do nothing; parts still move', async ({ page }) => {
  await page.evaluate(() => { document.querySelectorAll('.panel.collapsed').forEach(x => x.classList.remove('collapsed')); applyPreset('seabass', 'minnow'); undoStack = []; });
  await page.click('#showPtsToggle + .toggle-slider'); await frames(page);
  const before = await page.evaluate(() => JSON.stringify([sidePts, topPts]));
  // a drag from where a point is: the view pans
  const a = await pointOf(page, 'side', 5), y0 = await page.evaluate(() => sidePan.y);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x, a.y + 30, { steps: 4 }); await page.mouse.up(); await frames(page);
  expect(await page.evaluate(y0 => sidePan.y - y0, y0)).toBeCloseTo(30, 0);
  // the add and delete tools on a point of the top view
  for (const t of ['add', 'delete']) { const b = await pointOf(page, 'top', 3); await page.evaluate(t => setTool(t), t); await page.mouse.click(b.x, b.y); }
  await page.evaluate(() => setTool('move')); await frames(page);
  expect(await page.evaluate(b => [JSON.stringify([sidePts, topPts]) === b, undoStack.length, isModified()], before)).toEqual([true, 0, false]);
  // the eye is shown, so it still drags
  const e = await eyeXY(page);
  await page.mouse.move(e.x, e.y); await page.mouse.down(); await page.mouse.move(e.x - 20, e.y, { steps: 4 }); await page.mouse.up(); await frames(page);
  expect(await page.evaluate(() => [undoStack.length, isModified()])).toEqual([1, true]);
  // points shown again: the same point drags
  await page.click('#showPtsToggle + .toggle-slider'); await frames(page);
  const c = await pointOf(page, 'side', 5);
  await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x, c.y + 20, { steps: 4 }); await page.mouse.up(); await frames(page);
  expect(await page.evaluate(() => undoStack.length)).toBe(2);
});

test('a lipless preset has its own lip; changed while switched off it is no "(수정됨)", and a reset still brings it back', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = [], lip = () => [design.lipLen, design.lipAng], s = document.getElementById('lipLenSlider');
    const move = v => { lastSaveT = 0; s.value = v; s.dispatchEvent(new Event('input', { bubbles: true })); };
    applyPreset('seabass', 'minnow'); out.push(lip());                                 // as the page opens
    applyPreset('etc', 'crank'); applyPreset('seabass', 'minnow'); out.push(lip());   // after a preset with a lip
    undoStack = [];
    move(70); out.push([isModified(), presetName()]);                                  // off: the lure is the same
    resetShape(); out.push([lip(), undoStack.length, isModified()]);                   // the reset brings it back
    move(60); loadPreset('seabass', 'minnow'); out.push([lip(), undoStack.length]);    // so does reloading the preset
    resetShape(); out.push(undoStack.length);                                          // nothing left to reset
    document.getElementById('lipToggle').click(); out.push([isModified(), presetName()]); // switched on, it is a change
    return out;
  });
  expect(r).toEqual([[30, 35], [30, 35], [false, 'MN001'], [[30, 35], 2, false], [[30, 35], 4], 4, [true, 'MN001 (수정됨)']]);
});

for (const [w, h] of [[1280, 800], [390, 844]]) {
  test(`fit view (⊞) keeps a long lip in view, ${w} px`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    const r = await page.evaluate(async () => {
      const out = [];
      for (const [len, ang] of [[16, 40], [40, 20], [80, 0], [80, 80]]) {
        applyPreset('etc', 'crank'); setCtl('lipLen', len); setCtl('lipAng', ang); render(); resetView();
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const svg = document.getElementById('sideSVG'), sr = svg.getBoundingClientRect();
        const lr = [...svg.querySelectorAll('path')].find(p => p.getAttribute('fill') === '#c8dcf0').getBoundingClientRect();
        out.push([len, ang, lr.right <= sr.right && lr.top >= sr.top && lr.bottom <= sr.bottom]);
      }
      return out;
    });
    for (const [len, ang, inside] of r) expect(inside, `${len} mm at ${ang}°`).toBe(true);
  });
}

test('a size slider released with the lip grown past the right edge refits the view', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const r = await page.evaluate(async () => {
    const f = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    applyPreset('etc', 'crank'); setCtl('lipLen', 40); setCtl('lipAng', 0); setCheck('prop', true); render(); resetView(); zoomAll(1 / 1.2); zoomAll(1 / 1.2); await f();
    const z = viewZoom, s = document.getElementById('lenSlider'); s.value = 120; // the body still fits, the lip (80 mm) not
    s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); await f();
    const svg = document.getElementById('sideSVG'), lr = [...svg.querySelectorAll('path')].find(p => p.getAttribute('fill') === '#c8dcf0').getBoundingClientRect();
    return { lip: design.lipLen, refit: viewZoom !== z, inside: lr.right <= svg.getBoundingClientRect().right };
  });
  expect(r).toEqual({ lip: 80, refit: true, inside: true });
});
