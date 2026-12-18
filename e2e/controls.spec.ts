import { test, expect, type Page } from '@playwright/test';

const feet = (page: Page) => page.evaluate(() => (window as any).__game.sim.player().feet as { x: number; z: number });
const moved = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

test('keyboard drives the player; focus loss pauses and drops held keys', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?seed=7&test=1');
  await page.getByRole('button', { name: '試合開始' }).click();
  await page.waitForFunction(() => (window as any).__game !== undefined, null, { timeout: 90000 });
  // Without a pointer lock the match waits for a click on the game.
  if (await page.evaluate(() => (window as any).__game.paused())) await page.click('canvas');
  await page.waitForFunction(() => !(window as any).__game.paused());
  const t0 = await page.evaluate(() => (window as any).__game.sim.time);
  const a = await feet(page);
  await page.keyboard.down('KeyW');
  await page.waitForFunction((t) => (window as any).__game.sim.time > t + 1, t0, { timeout: 30000 });
  const b = await feet(page);
  expect(moved(a, b)).toBeGreaterThan(2);

  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  expect(await page.evaluate(() => (window as any).__game.paused())).toBe(true);
  const tPaused = await page.evaluate(() => (window as any).__game.sim.time);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as any).__game.sim.time)).toBe(tPaused);

  // W is still physically down, but no new keydown arrives: after resuming the member must stand still.
  await page.getByRole('button', { name: '再開' }).click();
  await page.waitForFunction(() => !(window as any).__game.paused());
  const c = await feet(page);
  await page.waitForFunction((t) => (window as any).__game.sim.time > t + 1, tPaused, { timeout: 30000 });
  expect(moved(c, await feet(page))).toBeLessThan(0.3);
  await page.keyboard.up('KeyW');
  expect(errors).toEqual([]);
});
