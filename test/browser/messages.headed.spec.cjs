'use strict';

// Short messages (web/messages.js): one look, in the middle of what no open panel covers.
const { test, expect } = require('./fixtures.cjs');
const { openPlanner, startRoute, plannerState } = require('./planner-ui.cjs');

const middle = async (locator) => {
  const { x, y, width, height } = await locator.boundingBox();
  return { x: x + width / 2, y: y + height / 2 };
};
const near = (seen, x, y) => {
  expect(Math.abs(seen.x - x), `${seen.x} is not ${x} across`).toBeLessThan(4);
  expect(Math.abs(seen.y - y), `${seen.y} is not ${y} down`).toBeLessThan(4);
};
// Shown and held still.
const say = (page, text) => page.evaluate((words) => {
  messages.clear();
  messages.show(words);
  document.querySelector('.toast').style.animation = 'none';
}, text);
const settled = page => page.evaluate(() => Promise.allSettled(document.getAnimations().filter(({ effect }) => effect.getTiming().iterations !== Infinity).map(({ finished }) => finished)));

test('a message stands in the middle of the map beside the open menu and follows it when it closes', async ({ page }) => {
  await openPlanner(page);
  await page.evaluate(() => setSidebarOpen(true));
  await settled(page);
  await say(page, 'Kliknite na kartu za početak trase.');
  const toast = page.locator('.toast');
  const { width, height } = page.viewportSize();
  const menu = await page.locator('#controls').boundingBox();
  near(await middle(toast), menu.x / 2, height / 2);
  await page.evaluate(() => setSidebarOpen(false));
  await expect.poll(async () => Math.abs((await middle(toast)).x - width / 2)).toBeLessThan(4);
});

test('news, errors and the cab hint look alike', async ({ page }) => {
  await openPlanner(page);
  const look = options => page.evaluate((given) => {
    messages.clear();
    messages.show('Poruka', given);
    const style = getComputedStyle(document.querySelector('.toast'));
    return ['borderRadius', 'padding', 'fontSize', 'boxShadow', 'borderTopWidth', 'textAlign', 'backgroundColor'].map(name => style[name]);
  }, options);
  const news = await look({});
  expect(await look({ kind: 'cab' })).toEqual(news);
  expect((await look({ isError: true })).slice(0, 6)).toEqual(news.slice(0, 6));
});

test('while a route is drawn a click on a message goes to the map, one on its button to the button, and otherwise it copies', async ({ page }) => {
  await openPlanner(page);
  const show = () => page.evaluate(() => {
    messages.clear();
    messages.show('Doseg prikazan', { actions: [{ label: 'Gumb', onClick: () => { window.pressed = true; } }] });
    document.querySelector('.toast').style.animation = 'none';
  });
  // The words of the message, away from its button.
  const clickWords = async () => {
    const box = await page.locator('.toast').boundingBox();
    await page.mouse.click(box.x + 8, box.y + 8);
  };
  await show();
  await clickWords();
  await expect(page.locator('.toast[data-copied], .toast[data-copy-failed]')).toHaveCount(1);
  expect((await plannerState(page)).mode).toBe('explore');

  await startRoute(page, 'g1435', [0.2, 0.7]);
  await show();
  await clickWords();
  await expect.poll(async () => (await plannerState(page)).draftPoints).toBe(2);
  await expect(page.locator('.toast[data-copied], .toast[data-copy-failed]')).toHaveCount(0);
  await show();
  await page.locator('.toast-action-btn').click();
  expect(await page.evaluate(() => window.pressed)).toBe(true);
  expect((await plannerState(page)).draftPoints).toBe(2);
});

test('on a phone a message stands on the open menu, and inside the screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await openPlanner(page);
  await page.evaluate(() => setSidebarOpen(true));
  await settled(page);
  await say(page, 'Nedovoljno sredstava za ovu dionicu, prodajte zemljište ili smanjite opseg gradnje.');
  const toast = page.locator('.toast');
  near(await middle(toast), 160, 350);
  const box = await toast.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(8);
  expect(box.x + box.width).toBeLessThanOrEqual(312);
});

test('the side panel keeps one margin all round, and the cards stand in the middle of the map beside it', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openPlanner(page);
  await page.evaluate(() => setSidebarOpen(true));
  await settled(page);
  const menu = await page.locator('#controls').boundingBox();
  expect([menu.y, 1200 - menu.x - menu.width, 800 - menu.y - menu.height]).toEqual([10, 10, 10]);
  for (const id of ['gameReplay', 'sectionCard']) {
    await page.evaluate(card => { document.getElementById(card).hidden = false; }, id);
    const card = await page.locator(`#${id}`).boundingBox();
    expect(Math.abs(card.x + card.width / 2 - (menu.x - 10) / 2), id).toBeLessThan(2);
    expect(card.x + card.width, id).toBeLessThan(menu.x);
    await page.evaluate(name => { document.getElementById(name).hidden = true; }, id);
  }
});

test('the clock is one icon with the day on its rim, and opens the time and the speed', async ({ page }) => {
  await openPlanner(page);
  const toggle = page.locator('#simPanelToggle');
  const sheet = page.locator('#simPanelSheet');
  const { width, height } = await page.locator('#simPanel').boundingBox();
  expect([width, height]).toEqual([40, 40]);
  await expect(sheet).toBeHidden();
  // Noon stands above and midnight below; the sun gives way to the moon, and both to a pause.
  const dial = hour => page.evaluate(async at => {
    simClock.setPaused(false);
    simClock.setSimHour(at);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const dot = document.querySelector('.sim-dial-hour').getBoundingClientRect();
    const rim = document.getElementById('simPanel').getBoundingClientRect();
    return { above: dot.top + dot.height / 2 < rim.top + rim.height / 2, icons: [...document.querySelectorAll('.sim-dial-icon')].filter(icon => icon.checkVisibility()).map(icon => icon.classList[1]) };
  }, hour);
  expect(await dial(12)).toEqual({ above: true, icons: ['sim-dial-sun'] });
  expect(await dial(0)).toEqual({ above: false, icons: ['sim-dial-moon'] });
  await page.keyboard.press('p');
  await expect(page.locator('.sim-dial-paused')).toBeVisible();
  await expect(page.locator('.sim-dial-moon')).toBeHidden();

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.locator('#simTimeRange').fill(String(9 * 60 + 30));
  await expect(page.locator('#timeClockDisplay')).toHaveText('09:30');
  await page.locator('#simSpeedUp').click();
  await expect(page.locator('#simSpeedLabel')).toHaveText('16×');
  await page.locator('#toggleSimPlayPause').click();
  expect(await page.evaluate(() => simClock.isPaused())).toBe(false);
  // While years pass there is a date and no hour to choose.
  await page.evaluate(() => simClock.playYears());
  await expect(page.locator('#simTimeRange')).toBeHidden();
  await toggle.press('Escape');
  await expect(sheet).toBeHidden();
  // Play stands in the middle with the speed over it and the day below, and the way out is at the upper right.
  await page.evaluate(() => simClock.setSpeed(1));
  await toggle.click();
  const middle = async selector => { const box = await page.locator(selector).boundingBox(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
  const [panel, play, close, slower, speed, day] = await Promise.all(['#simPanelSheet', '#toggleSimPlayPause', '#closeSimPanel', '#simSpeedDown', '#simSpeedLabel', '#simTimeRange'].map(middle));
  expect(Math.abs(play.x - panel.x)).toBeLessThan(1);
  expect(play.y).toBe(slower.y);
  expect(Math.abs(speed.x - play.x)).toBeLessThan(1);
  expect(speed.y).toBeLessThan(play.y);
  expect(day.y).toBeGreaterThan(play.y);
  expect(close.x).toBeGreaterThan(panel.x);
  expect(close.y).toBeLessThan(panel.y);
  await page.locator('#closeSimPanel').click();
  await expect(sheet).toBeHidden();
  await expect(toggle).toBeFocused();
});
