import { test, expect } from '@playwright/test';

test('autoplay match renders and advances without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?seed=7&autoplay=1&test=1');
  await page.waitForFunction(() => (window as any).__game?.sim.time > 3, null, { timeout: 90000 });
  expect(await page.evaluate(() => (window as any).__game.sim.combatants.length)).toBe(12);
  await page.screenshot({ path: 'test-results/m1-autoplay.png' });
  expect(errors).toEqual([]);
});
