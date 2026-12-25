'use strict';

// Short messages (web/messages.js): one look, in the middle of what no open panel covers.
const { test, expect } = require('./fixtures.cjs');
const { openPlanner } = require('./planner-ui.cjs');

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
