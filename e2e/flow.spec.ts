import { test, expect } from '@playwright/test';

test('title → start → HUD shows timer and core gauge', async ({ page }) => {
  await page.goto('/?seed=3&test=1');
  await page.getByRole('button', { name: '試合開始' }).click();
  await expect(page.getByText(/^残り \d{2}:\d{2}$/)).toBeVisible({ timeout: 60000 });
  await expect(page.getByText(/^コア \d+\/120$/)).toBeVisible();
});

test('short match ends on time and shows the result table', async ({ page }) => {
  await page.goto('/?seed=3&autoplay=1&timeLimit=8&test=1');
  await expect(page.getByText('試合終了（時間切れ）')).toBeVisible({ timeout: 90000 });
  for (const h of ['部隊', '撃破', '生存', '合計']) await expect(page.getByRole('columnheader', { name: h })).toBeVisible();
  await page.screenshot({ path: 'test-results/m1-result.png' });
});

test('losing focus pauses the match', async ({ page }) => {
  await page.goto('/?seed=3&autoplay=1&test=1');
  await page.waitForFunction(() => (window as any).__game?.sim.time > 1, null, { timeout: 60000 });
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(page.getByText('一時停止')).toBeVisible();
  const t = await page.evaluate(() => (window as any).__game.sim.time);
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => (window as any).__game.sim.time)).toBe(t);
});

test('player knocked out switches to spectating', async ({ page }) => {
  await page.goto('/?seed=3&autoplay=1&test=1');
  await page.waitForFunction(() => (window as any).__game?.sim.time > 1, null, { timeout: 60000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    const p = g.sim.player();
    const red = g.sim.combatants.find((c: any) => c.team === 'red');
    g.sim.combat.applyHitTo(p, red, { part: 'head', vitalCore: false, damage: 1, lethal: true, attackerId: red.id, attackerTeam: 'red' }, g.sim.time);
  });
  await expect(page.getByText('強制帰還しました ― 観戦中（Tabで切り替え）')).toBeVisible({ timeout: 10000 });
});

test('title: choose a difficulty, remembered, used by the match', async ({ page }) => {
  await page.goto('/?seed=3&test=1');
  const easy = page.getByRole('button', { name: 'やさしい' });
  const hard = page.getByRole('button', { name: 'つよい' });
  await expect(page.getByRole('group', { name: '難易度' })).toBeVisible();
  await expect(easy).toHaveAttribute('aria-pressed', 'true');
  await hard.click();
  await expect(hard).toHaveAttribute('aria-pressed', 'true');
  await expect(easy).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: '試合開始' }).click();
  await page.waitForFunction(() => (window as any).__game?.sim, null, { timeout: 60000 });
  expect(await page.evaluate(() => (window as any).__game.sim.setup.difficulty)).toBe('hard');
  await page.goto('/?seed=3&test=1');
  await expect(page.getByRole('button', { name: 'つよい' })).toHaveAttribute('aria-pressed', 'true');
});
