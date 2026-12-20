import { test, expect } from '@playwright/test';

test('title → 装備編集 → change 青-2 → 決定 → still there after reload', async ({ page }) => {
  await page.goto('/?seed=3&test=1');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole('button', { name: '装備編集' }).click();
  await expect(page.getByText('AIの仲間はワイヤーを使いません', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: '青-2 右手 1: 直進弾' }).click();
  await page.getByRole('button', { name: 'ランス', exact: true }).click();
  await expect(page.getByRole('button', { name: '青-2 右手 1: ランス' })).toBeVisible();
  await page.getByRole('button', { name: '決定' }).click();
  await expect(page.getByRole('button', { name: '試合開始' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '装備編集' }).click();
  await expect(page.getByRole('button', { name: '青-2 右手 1: ランス' })).toBeVisible();
  // The match uses it.
  await page.getByRole('button', { name: '戻る' }).click();
  await page.getByRole('button', { name: '試合開始' }).click();
  await page.waitForFunction(() => (window as any).__game?.sim, null, { timeout: 60000 });
  const right = await page.evaluate(() => (window as any).__game.sim.combatants.find((c: any) => c.id === 'blue-2').member.loadout.right[0]);
  expect(right).toBe('lance');
});

test('an empty member disables 決定 and says why; 戻る drops the change', async ({ page }) => {
  await page.goto('/?seed=3&test=1');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole('button', { name: '装備編集' }).click();
  for (const name of ['青-2 右手 1: 直進弾', '青-2 右手 2: 追尾弾', '青-2 左手 1: シールド']) {
    await page.getByRole('button', { name }).click();
    await page.getByRole('button', { name: 'なし', exact: true }).click();
  }
  await expect(page.locator('.loadout-error')).toHaveText('青-2: ギアを1つ以上入れてください');
  await expect(page.getByRole('button', { name: '決定' })).toBeDisabled();
  await page.getByRole('button', { name: '戻る' }).click();
  await page.getByRole('button', { name: '装備編集' }).click();
  await expect(page.getByRole('button', { name: '青-2 右手 1: 直進弾' })).toBeVisible();
});

test('presets: save the draft to preset 1 and load it back', async ({ page }) => {
  await page.goto('/?seed=3&test=1');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole('button', { name: '装備編集' }).click();
  await page.getByRole('button', { name: '青-1 左手 3: なし' }).click();
  await page.getByRole('button', { name: '透明化', exact: true }).click();
  await page.getByRole('button', { name: 'プリセット1を保存' }).click();
  await page.getByRole('button', { name: '青-1 左手 3: 透明化' }).click();
  await page.getByRole('button', { name: 'なし', exact: true }).click();
  await page.getByRole('button', { name: 'プリセット1を読み込み' }).click();
  await expect(page.getByRole('button', { name: '青-1 左手 3: 透明化' })).toBeVisible();
});

test('title → 訓練場: no timer, the last-hit line after a hit, pause offers 装備編集', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?seed=3&test=1');
  await page.getByRole('button', { name: '訓練場' }).click();
  await page.waitForFunction(() => (window as any).__game?.sim, null, { timeout: 60000 });
  expect(await page.evaluate(() => (window as any).__game.sim.setup.mode)).toBe('training');
  await expect(page.getByText(/^コア \d+\/120$/)).toBeVisible();
  await expect(page.getByText(/^残り \d{2}:\d{2}$/)).toBeHidden();
  await page.evaluate(() => {
    const sim = (window as any).__game.sim;
    const p = sim.player();
    const dummy = sim.combatants[1];
    sim.combat.applyHitTo(dummy, p, { part: 'torso', vitalCore: false, damage: 10, lethal: false, attackerId: p.id, attackerTeam: 'blue' }, sim.time);
  });
  await expect(page.getByText('最後の命中: 標的1 胴 10')).toBeVisible();
  // Out and back: the dummy's figure is replaced, with no errors.
  await page.evaluate(() => {
    const sim = (window as any).__game.sim;
    const p = sim.player();
    sim.combat.applyHitTo(sim.combatants[1], p, { part: 'head', vitalCore: false, damage: 1, lethal: true, attackerId: p.id, attackerTeam: 'blue' }, sim.time);
    for (let i = 0; i < 200; i++) sim.tick(1 / 60);
  });
  expect(await page.evaluate(() => (window as any).__game.sim.combatants[1].isOut)).toBe(false);
  if (await page.evaluate(() => (window as any).__game.paused())) await page.click('canvas');
  await page.waitForFunction(() => !(window as any).__game.paused());
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(page.getByRole('button', { name: '続ける' })).toBeVisible();
  await page.getByRole('button', { name: '装備編集' }).click();
  await expect(page.getByRole('button', { name: '決定' })).toBeVisible();
  await page.getByRole('button', { name: '戻る' }).click();
  await page.waitForFunction(() => (window as any).__game?.sim?.setup.mode === 'training', null, { timeout: 60000 });
  expect(errors).toEqual([]);
});
