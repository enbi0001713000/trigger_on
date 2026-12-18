# M1「1試合が遊べる」実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ブラウザで、プレイヤーが3人部隊の隊長を操作し、4部隊（計12人）が市街地で10分間の乱戦をして、得点と結果が出るところまでを遊べるようにする。

**Architecture:** ルール（ゲージ・部位・得点・装備枠・当たり判定の幾何）は Babylon に依存しない純粋な TypeScript（`src/core`）にする。試合のシミュレーション（物理・経路探索・戦闘・AI）は `src/sim` に置き、画面なしの NullEngine でも動くようにする。これで、試合1本を丸ごと自動テストで回せる。描画・入力・画面表示は `src/view` に分ける。物理は自前の固定ステップ（1/60秒）で進め、プレイヤーもAIも同じ `Intent`（行動の意図）で隊員を動かす。

**Tech Stack:** Babylon.js 9.40.0（`@babylonjs/core` / `@babylonjs/addons` / `@babylonjs/materials`）、Havok（`@babylonjs/havok` 1.3.14）、recast-navigation 0.43.0、TypeScript、Vite、Vitest、Playwright 1.63.0

**Spec:** `docs/superpowers/specs/2026-12-18-rank-battle-3d-design.md`（M1 は §15 の最初の段階）

## Global Constraints

- **M1 の範囲**（設計書 §15）: 市街地1つ・昼・晴れ。各系統1〜2種のギア。3人部隊×4部隊の乱戦（10分）。ゲージ・部位破壊・脱落・得点・時間切れ。仲間への基本指示。簡易モデル。
- 範囲外（M2 以降）: 装備編集、2つ目のマップ、時間帯・天候、オペレーターのレーダーと報告、作戦方針、任意の緊急脱出（X長押し）、自分の脱落後の指示、訓練場、自由対戦、本番モデル、音。
- パッケージは固定版を使う: `@babylonjs/core`・`@babylonjs/addons`・`@babylonjs/materials` = 9.40.0、`@babylonjs/havok` = 1.3.14、`@recast-navigation/core`・`@recast-navigation/generators` = 0.43.0（Babylon のナビ用アドオンが既定で想定している版）、`@playwright/test` = 1.63.0（この環境に入っているブラウザと同じ版）。
- 動作環境: PC の Chrome / Edge 最新版。普通のノートPC（内蔵GPU）で目標 60fps、下限 30fps。描画解像度は 1280×720 が基準。
- 操作はキーボード＋マウス。画面の文字はすべて日本語。サーバーなし（静的ファイル）。
- 原作の名前・用語・デザインは使わない。用語は設計書 §13 に従う: 仮想体 / コア（コアゲージ）/ ギア / 強制帰還。M1 の部隊名・隊員名は仮名（青部隊・赤部隊・緑部隊・黄部隊、「青-1」など）。
- 試合のルール値（設計書 §6・§7）: 制限時間 600秒（設定で変更可）、1部隊＝戦闘員3人、相手を1人脱落させるごとに1点（最後にダメージを与えた部隊）、生存ボーナス2点（終了時に戦闘員が残る部隊が1つだけのとき）、自分から脱出したときの得点判定の時間枠 15秒、ギアの切り替え 0.3秒、狙撃ギアは両手持ち、ジャンプ約6m、片脚を失うと速度−40%、近接・狙撃が急所に当たると即脱落・射撃弾は急所で2倍、失った部位1つにつき毎秒ゲージが漏れる。
- 味方への攻撃は当たらない（味方の体はすり抜ける）。設計書に記載がないため、この計画で決めた（Claude案）。
- 乱数はすべてシード付き。同じシードなら、街の形・出現位置・AIの判断が同じになる。
- Babylon 9 の ES モジュールは、機能を登録する読み込み（side-effect import）が必要なことがある。メソッドが undefined になったら、その機能のモジュールを読み込む（例: 物理は `@babylonjs/core/Physics/joinedPhysicsEngineComponent.js`、輪郭線は `@babylonjs/core/Rendering/outlineRenderer.js`）。
- Playwright は `--trace off` で実行する。

## Review Focus

1. **ウィンドウのフォーカスが外れたとき**（Alt+Tab、ポインタロック解除）→ 一時停止し、押しっぱなしだったキーの状態を消す（勝手に走り続けない）。→ Task 14・Task 15 のテスト
2. **裏タブから戻った直後の長いフレーム** → 溜まった時間を一気に計算して固まらない（1フレームで進める時間は最大0.25秒）。→ Task 1 のテスト
3. **最後の2部隊が同じ瞬間に相打ち** → 生存ボーナスは誰にも入らず、「全部隊脱落」で終わる。→ Task 4 のテスト
4. **マップの外への落下・歩けない場所（屋上など）に取り残されたAI** → 落下したら最寄りの歩ける地点へ戻す。AIは最寄りの経路上の点へ向かう。→ Task 7・Task 11 のテスト
5. **シールドやスコープを使っている最中・ギアの切り替え中にプレイヤーが脱落** → 入力は無視され、観戦に切り替わり、エラーなく試合が続く。→ Task 12・Task 15 のテスト

---

## ファイル構成

```
package.json / tsconfig.json / vite.config.ts / vitest.config.ts / playwright.config.ts / index.html
src/
  main.ts                 ブラウザの入口（タイトル → 試合 → 結果）
  core/                   Babylon 非依存のルール（純粋関数・小さなクラス）
    rng.ts  types.ts  body.ts  loadout.ts  scoring.ts  matchFlow.ts  hitGeometry.ts
  data/                   表データ
    gears.ts  teams.ts  rules.ts
  sim/                    試合のシミュレーション（NullEngine でも動く）
    world.ts  stepper.ts  deps.node.ts  cityMap.ts  spawn.ts  combatant.ts
    combat.ts  support.ts  match.ts
    ai/perception.ts  ai/decide.ts  ai/brain.ts
  view/                   ブラウザ専用（描画・入力・画面）
    deps.browser.ts  boot.ts  toon.ts  avatarView.ts  effectsView.ts  camera.ts
    input.ts  hud.ts  hud.css  screens.ts
tests/core/*.test.ts  tests/sim/*.test.ts  tests/view/*.test.ts
e2e/*.spec.ts
```

---

### Task 1: プロジェクトの土台と、画面なしで動く物理・経路探索

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`, `src/main.ts`（「準備中」を表示するだけ）, `.gitignore`
- Create: `src/core/rng.ts`, `src/sim/world.ts`, `src/sim/stepper.ts`, `src/sim/deps.node.ts`
- Test: `tests/core/rng.test.ts`, `tests/sim/world.test.ts`, `tests/sim/helpers.ts`（テスト用の補助関数。以降のタスクが足していく）

**Interfaces:**
- Produces:
  - `createRng(seed: number): Rng`、`interface Rng { next(): number /*[0,1)*/; range(min: number, max: number): number; int(min: number, maxInclusive: number): number; pick<T>(items: readonly T[]): T }`（mulberry32）
  - `interface WorldDeps { havok: unknown; recast: unknown }`
  - `loadNodeDeps(): Promise<WorldDeps>`（`sim/deps.node.ts`。テスト専用）
  - `interface World { scene: Scene; nav: RecastNavigationJSPluginV2; halfSize: number; raycast(from: Vec3, to: Vec3): { hit: boolean; fraction: number; point: Vec3 }; closestWalkable(p: Vec3): Vec3; dispose(): void }`
  - `createWorld(scene: Scene, deps: WorldDeps, buildStatics: (scene: Scene) => { meshes: Mesh[]; halfSize: number }): Promise<World>`
  - `FIXED_DT = 1/60`、`MAX_FRAME_ADVANCE = 0.25`、`class FixedStepper { constructor(world: World, tick: (dt: number) => void); advance(realSeconds: number): number /* 実行したtick数。1回で進めるのは最大 MAX_FRAME_ADVANCE */; advanceSim(seconds: number): number /* 上限なしで round(seconds / FIXED_DT) 回まわす。テストと試合の早回し用 */ }`
  - テスト補助（`tests/sim/helpers.ts`）: `makeTestWorld(): Promise<World>`（NullEngine と loadNodeDeps を使い、100m四方の床と (10,4,0) の 10×8×10 の箱を置く）、`v(x, y, z): Vector3`
  - `Vec3` は Task 2 の `core/types.ts` で定義する。Task 1 では `src/core/types.ts` に `export interface Vec3 { x: number; y: number; z: number }` だけを先に作る。

- [ ] **Step 1: 依存を入れる**

Run: `npm init -y && npm i @babylonjs/core@9.40.0 @babylonjs/addons@9.40.0 @babylonjs/materials@9.40.0 @babylonjs/havok@1.3.14 @recast-navigation/core@0.43.0 @recast-navigation/generators@0.43.0 && npm i -D typescript vite vitest @playwright/test@1.63.0`
Expected: エラーなく完了。`package.json` の scripts に `dev`（vite）、`build`（vite build）、`preview`（vite preview）、`test`（`vitest run --exclude tests/sim/fullMatch.test.ts`）、`test:slow`（`vitest run tests/sim/fullMatch.test.ts`）、`e2e`（`playwright test --trace off`）を書く。`vite.config.ts` は `optimizeDeps: { exclude: ['@babylonjs/havok'] }`。`vitest.config.ts` は `environment: 'node'`、`testTimeout: 60000`。

- [ ] **Step 2: 失敗するテストを書く**

```ts
// tests/core/rng.test.ts
test('same seed gives same sequence', () => {
  const a = createRng(42), b = createRng(42);
  expect([a.next(), a.next(), a.next()]).toEqual([b.next(), b.next(), b.next()]);
});
test('int stays within bounds', () => {
  const r = createRng(1);
  for (let i = 0; i < 1000; i++) { const v = r.int(3, 7); expect(v).toBeGreaterThanOrEqual(3); expect(v).toBeLessThanOrEqual(7); }
});

// tests/sim/world.test.ts — 100m四方の床と、(10,4,0) に 10×8×10 の箱
test('navmesh path goes around the box', async () => {
  const world = await makeTestWorld();            // NullEngine + loadNodeDeps + 上記の静的物
  const path = world.nav.computePath(v(0, 0, 0), v(20, 0, 0));
  expect(path.length).toBeGreaterThan(2);          // 直線ではなく回り込む
  expect(path.at(-1)!.x).toBeCloseTo(20, 0);
});
test('raycast hits the box and misses open air', async () => {
  const world = await makeTestWorld();
  expect(world.raycast(v(0, 2, 0), v(20, 2, 0)).hit).toBe(true);
  expect(world.raycast(v(0, 2, 0), v(0, 2, 20)).hit).toBe(false);
});
test('stepper caps a long frame at MAX_FRAME_ADVANCE', async () => {
  const world = await makeTestWorld(); let ticks = 0;
  const s = new FixedStepper(world, () => ticks++);
  expect(s.advance(10)).toBe(15);                  // 0.25 / (1/60)
  expect(s.advance(3 / 60)).toBe(3);
  expect(ticks).toBe(18);
  expect(s.advanceSim(2)).toBe(120);
});
```

- [ ] **Step 3: テストが失敗することを確かめる**

Run: `npx vitest run tests/core/rng.test.ts tests/sim/world.test.ts`
Expected: FAIL（モジュールが存在しない）

- [ ] **Step 4: 実装する**

- `loadNodeDeps`: Havok は `HavokPhysics({ wasmBinary: fs.readFileSync(require.resolve('@babylonjs/havok/lib/esm/HavokPhysics.wasm')) })`。recast は `await core.init()` のあと `{ ...core, ...generators }` を返す。
- `createWorld`:
  - `scene.enablePhysics(new Vector3(0, -20, 0), new HavokPlugin(false, deps.havok))`
  - `scene.physicsEnabled = false`（物理を自動で進めない。進めるのは FixedStepper だけ）
  - 静的物には、それぞれ `PhysicsAggregate(BOX, mass 0)` を付ける
  - ナビメッシュは `CreateNavigationPluginAsync({ instance: deps.recast })` で作る。パラメータは `cs 0.4, ch 0.2, walkableHeight 10, walkableClimb 3, walkableRadius 2, maxEdgeLen 12, maxSimplificationError 1.3, minRegionArea 8, mergeRegionArea 20, maxVertsPerPoly 6, detailSampleDist 6, detailSampleMaxError 1`
  - `raycast` は `physicsEngine.raycastToRef`
- `FixedStepper.advance`: 累積時間を `min(realSeconds, MAX_FRAME_ADVANCE)` だけ増やし、`FIXED_DT` ごとに `tick(dt)` → `physicsEngine._step(dt)` を呼ぶ。内部の `_step` を呼ぶのはこのファイルだけにする。

この組み合わせ（Havok・ナビ・キャラクターコントローラーが NullEngine で動くこと）は、計画を書く前に試作で確認済み。

- [ ] **Step 5: テストが通ることを確かめる**

Run: `npx vitest run tests/core/rng.test.ts tests/sim/world.test.ts`
Expected: PASS（4件）

- [ ] **Step 6: コミット**

```bash
git add package.json package-lock.json tsconfig.json vite.config.ts vitest.config.ts index.html .gitignore src tests
git commit -m "Scaffold project with headless physics and navigation world"
```

---

### Task 2: 仮想体のゲージと部位（`core/body.ts`）

**Files:**
- Modify: `src/core/types.ts`
- Create: `src/core/body.ts`, `src/data/rules.ts`
- Test: `tests/core/body.test.ts`

**Interfaces:**
- Produces（`core/types.ts`）:
  - `type TeamId = 'blue' | 'red' | 'green' | 'yellow'`
  - `type PartId = 'head' | 'torso' | 'armL' | 'armR' | 'legL' | 'legR'`
  - `type LimbId = 'armL' | 'armR' | 'legL' | 'legR'`
  - `type Hand = 'right' | 'left'`
  - `interface Intent { moveX: number; moveZ: number /* ローカル。右が+x、前が+z、長さ≤1 */; yaw: number; pitch: number; jump: boolean; dash: boolean; useRight: boolean; useLeft: boolean; switchRight: number | null; switchLeft: number | null /* 0〜3＝その枠、-1＝次の枠、null＝なし */ }`、`emptyIntent(): Intent`
  - `type Order = { kind: 'free' } | { kind: 'regroup' } | { kind: 'move'; point: Vec3 } | { kind: 'focus'; targetId: string }`
  - 向きの約束: `forward(yaw) = (sin yaw, 0, cos yaw)`、`right(yaw) = (cos yaw, 0, -sin yaw)`。pitch は上が正。
- Produces（`data/rules.ts`）: `interface MatchRules { timeLimit: number; survivalBonus: number; selfBailoutCreditWindow: number; switchDelay: number; leakPerLimbPerSec: number; vitalProjectileMultiplier: number; armDurability: number; legDurability: number; oneLegSpeed: number; oneLegJump: number; noLegsSpeed: number }`、`DEFAULT_RULES: MatchRules = { timeLimit: 600, survivalBonus: 2, selfBailoutCreditWindow: 15, switchDelay: 0.3, leakPerLimbPerSec: 1, vitalProjectileMultiplier: 2, armDurability: 30, legDurability: 40, oneLegSpeed: 0.6, oneLegJump: 0.6, noLegsSpeed: 1.5 / 7, }`
- Produces（`core/body.ts`）:
  - `interface BodyState { maxGauge: number; gauge: number; limbs: Record<LimbId, { durability: number; lost: boolean }>; out: boolean; outCause: 'gauge' | 'vital' | 'self' | null }`
  - `interface Hit { part: PartId; vitalCore: boolean; damage: number; lethal: boolean; attackerId: string; attackerTeam: TeamId }`
  - `interface HitOutcome { gaugeDamage: number; lostLimb: LimbId | null; becameOut: boolean }`
  - `createBody(maxGauge: number, rules: MatchRules): BodyState`
  - `applyHit(body: BodyState, hit: Hit, rules: MatchRules): HitOutcome`
  - `spendGauge(body: BodyState, cost: number): boolean`
  - `absorbWithShield(body: BodyState, damage: number, ratio: number): number /* 盾を抜けたダメージ */`
  - `tickLeak(body: BodyState, dt: number, rules: MatchRules): boolean /* この tick で脱落したら true */`
  - `moveMultipliers(body: BodyState, rules: MatchRules): { speed: number; jump: number }`
  - `armUsable(body: BodyState, hand: Hand): boolean`

- [ ] **Step 1: 失敗するテストを書く**（`tests/core/body.test.ts`）

```ts
const R = DEFAULT_RULES; const hit = (p: Partial<Hit>): Hit => ({ part: 'torso', vitalCore: false, damage: 10, lethal: false, attackerId: 'r1', attackerTeam: 'red', ...p });
test('torso hit reduces gauge only', () => { const b = createBody(100, R); applyHit(b, hit({ damage: 25 }), R); expect(b.gauge).toBe(75); expect(b.out).toBe(false); });
test('limb is lost when durability is exceeded', () => { const b = createBody(100, R); const o = applyHit(b, hit({ part: 'armR', damage: 30 }), R); expect(o.lostLimb).toBe('armR'); expect(armUsable(b, 'right')).toBe(false); expect(b.gauge).toBe(70); });
test('lethal hit on head is instant out', () => { const b = createBody(140, R); applyHit(b, hit({ part: 'head', damage: 5, lethal: true }), R); expect(b.out).toBe(true); expect(b.outCause).toBe('vital'); });
test('lethal hit on chest core is instant out', () => { const b = createBody(140, R); applyHit(b, hit({ vitalCore: true, damage: 5, lethal: true }), R); expect(b.outCause).toBe('vital'); });
test('non-lethal hit on head deals double', () => { const b = createBody(100, R); applyHit(b, hit({ part: 'head', damage: 10 }), R); expect(b.gauge).toBe(80); expect(b.out).toBe(false); });
test('gauge reaching zero is out by gauge', () => { const b = createBody(20, R); applyHit(b, hit({ damage: 25 }), R); expect(b.out).toBe(true); expect(b.outCause).toBe('gauge'); expect(b.gauge).toBe(0); });
test('hits on an out body change nothing', () => { const b = createBody(20, R); applyHit(b, hit({ damage: 25 }), R); const o = applyHit(b, hit({ damage: 5 }), R); expect(o.gaugeDamage).toBe(0); expect(o.becameOut).toBe(false); });
test('leak drains 1 per lost limb per second', () => { const b = createBody(100, R); applyHit(b, hit({ part: 'legL', damage: 40 }), R); applyHit(b, hit({ part: 'armL', damage: 30 }), R); tickLeak(b, 1, R); expect(b.gauge).toBeCloseTo(100 - 70 - 2); });
test('leak can cause out by gauge', () => { const b = createBody(41, R); applyHit(b, hit({ part: 'legL', damage: 40 }), R); expect(tickLeak(b, 1.5, R)).toBe(true); expect(b.outCause).toBe('gauge'); });
test('spending never kills: refused when gauge <= cost', () => { const b = createBody(100, R); b.gauge = 6; expect(spendGauge(b, 6)).toBe(false); expect(b.gauge).toBe(6); expect(spendGauge(b, 5)).toBe(true); expect(b.gauge).toBe(1); });
test('shield absorbs until gauge would hit zero, the rest passes', () => { const b = createBody(100, R); b.gauge = 21; expect(absorbWithShield(b, 30, 1.0)).toBe(10); expect(b.gauge).toBe(1); });
test('move multipliers by legs', () => { const b = createBody(100, R); expect(moveMultipliers(b, R)).toEqual({ speed: 1, jump: 1 }); applyHit(b, hit({ part: 'legL', damage: 40 }), R); expect(moveMultipliers(b, R)).toEqual({ speed: 0.6, jump: 0.6 }); applyHit(b, hit({ part: 'legR', damage: 40 }), R); expect(moveMultipliers(b, R).jump).toBe(0); expect(moveMultipliers(b, R).speed).toBeCloseTo(1.5 / 7); });
```

- [ ] **Step 2: テストが失敗することを確かめる** — Run: `npx vitest run tests/core/body.test.ts` / Expected: FAIL
- [ ] **Step 3: `core/types.ts` の型、`data/rules.ts`、`core/body.ts` の各関数を、上のシグネチャどおりに実装する**（急所は「`head`、または `vitalCore` が true の torso」。lethal なら即脱落、そうでなければ `vitalProjectileMultiplier` 倍。部位の耐久はゲージとは別に同じダメージ量で減らす）
- [ ] **Step 4: テストが通ることを確かめる** — Run: `npx vitest run tests/core/body.test.ts` / Expected: PASS（12件）
- [ ] **Step 5: コミット** — `git add src/core src/data tests/core && git commit -m "Add combat body: gauge, limbs, vital hits and leak"`

---

### Task 3: ギアの表と左右の手（`data/gears.ts`, `core/loadout.ts`）

**Files:**
- Create: `src/data/gears.ts`, `src/core/loadout.ts`
- Test: `tests/core/loadout.test.ts`

**Interfaces:**
- Consumes: `BodyState`, `armUsable`, `Hand`（Task 2）
- Produces（`data/gears.ts`）: `type GearId = 'blade' | 'straightShot' | 'homingShot' | 'sniperRifle' | 'shield' | 'jumpPad'`、`type GearKind = 'melee' | 'shooter' | 'sniper' | 'support'`、`interface GearDef { id: GearId; kind: GearKind; name: string; lethal: boolean; twoHanded: boolean; cost: number; cooldown: number; damage: number; range: number; projectileSpeed: number; pellets: number; spreadDeg: number; homingTurnDegPerSec: number; lockConeDeg: number; arcDeg: number; scopeFovRad: number; absorbRatio: number; launchSpeed: number; lifetime: number }`、`GEARS: Record<GearId, GearDef>`

  M1 の値（使わない項目は 0）:

  | id | name | kind | lethal | 両手 | cost | cooldown | damage | range | 弾速 | その他 |
  |---|---|---|---|---|---|---|---|---|---|---|
  | blade | ブレード | melee | ○ | × | 0 | 0.45 | 45 | 2.2 | – | arcDeg 100 |
  | straightShot | 直進弾 | shooter | × | × | 6 | 0.6 | 8 | 90 | 120 | pellets 4, spreadDeg 1.0 |
  | homingShot | 追尾弾 | shooter | × | × | 6 | 0.9 | 6 | 80 | 45 | pellets 4, homingTurnDegPerSec 90, lockConeDeg 15 |
  | sniperRifle | 標準狙撃銃 | sniper | ○ | ○ | 8 | 1.5 | 60 | 400 | 即着弾 | scopeFovRad 0.35 |
  | shield | シールド | support | × | × | 0 | 0 | 0 | 0.9 | – | absorbRatio 1.0 |
  | jumpPad | ジャンプ台 | support | × | × | 5 | 2.0 | 0 | 0 | – | launchSpeed 22, lifetime 10 |

- Produces（`core/loadout.ts`）: `interface Loadout { right: (GearId | null)[]; left: (GearId | null)[] }`（各4枠）、`interface HandSlot { slots: (GearId | null)[]; active: number; switchingUntil: number; readyAt: number }`、`interface HandsState { right: HandSlot; left: HandSlot }`、`createHands(loadout: Loadout): HandsState`（各手の最初の null でない枠を有効にする）、`requestSwitch(hands: HandsState, hand: Hand, index: number, now: number, rules: MatchRules): void`、`cycleSwitch(hands: HandsState, hand: Hand, now: number, rules: MatchRules): void`、`usableGear(hands: HandsState, hand: Hand, body: BodyState, now: number): GearId | null`、`twoHandedActive(hands: HandsState, body: BodyState, now: number): Hand | null`

- [ ] **Step 1: 失敗するテストを書く**（`tests/core/loadout.test.ts`）

```ts
const L: Loadout = { right: ['blade', 'straightShot', null, null], left: ['shield', 'jumpPad', null, null] };
test('starts with first non-empty slot active', () => { const h = createHands(L); expect(usableGear(h, 'right', createBody(100, R), 0)).toBe('blade'); });
test('switching takes 0.3s', () => { const h = createHands(L); const b = createBody(100, R); requestSwitch(h, 'right', 1, 10, R); expect(usableGear(h, 'right', b, 10.2)).toBe(null); expect(usableGear(h, 'right', b, 10.31)).toBe('straightShot'); });
test('switching to an empty slot is ignored', () => { const h = createHands(L); requestSwitch(h, 'right', 3, 0, R); expect(usableGear(h, 'right', createBody(100, R), 1)).toBe('blade'); });
test('cycle skips empty slots and wraps', () => { const h = createHands(L); cycleSwitch(h, 'right', 0, R); cycleSwitch(h, 'right', 1, R); expect(usableGear(h, 'right', createBody(100, R), 2)).toBe('blade'); });
test('lost arm disables that hand', () => { const h = createHands(L); const b = createBody(100, R); b.limbs.armL.lost = true; expect(usableGear(h, 'left', b, 0)).toBe(null); expect(usableGear(h, 'right', b, 0)).toBe('blade'); });
test('two-handed sniper blocks the other hand', () => { const h = createHands({ right: ['sniperRifle', null, null, null], left: ['shield', null, null, null] }); const b = createBody(100, R); expect(twoHandedActive(h, b, 0)).toBe('right'); expect(usableGear(h, 'left', b, 0)).toBe(null); });
test('two-handed gear is unusable with either arm lost', () => { const h = createHands({ right: ['sniperRifle', null, null, null], left: [null, null, null, null] }); const b = createBody(100, R); b.limbs.armL.lost = true; expect(usableGear(h, 'right', b, 0)).toBe(null); });
test('every gear in the table has sane values', () => { for (const g of Object.values(GEARS)) { expect(g.cost).toBeGreaterThanOrEqual(0); expect(g.cooldown).toBeGreaterThanOrEqual(0); expect(g.name.length).toBeGreaterThan(0); } expect(GEARS.sniperRifle.twoHanded).toBe(true); });
```

- [ ] **Step 2: テストが失敗することを確かめる** — Run: `npx vitest run tests/core/loadout.test.ts` / Expected: FAIL
- [ ] **Step 3: `data/gears.ts` を上の表どおりに書き、`core/loadout.ts` をシグネチャどおりに実装する**（`readyAt` はクールダウン用で、Task 9 が使う）
- [ ] **Step 4: テストが通ることを確かめる** — Run: `npx vitest run tests/core/loadout.test.ts` / Expected: PASS（8件）
- [ ] **Step 5: コミット** — `git commit -m "Add gear table and two-hand loadout rules"`（`git add src/core src/data tests/core` を先に）

---

### Task 4: 得点と試合の終了条件（`core/scoring.ts`, `core/matchFlow.ts`）

**Files:**
- Create: `src/core/scoring.ts`, `src/core/matchFlow.ts`
- Test: `tests/core/scoring.test.ts`, `tests/core/matchFlow.test.ts`

**Interfaces:**
- Consumes: `TeamId`, `MatchRules`
- Produces:
  - `interface ScoreRow { team: TeamId; kills: number; survival: number; total: number }`
  - `class ScoreBook { constructor(teams: TeamId[], rules: MatchRules); recordDamage(victimId: string, victimTeam: TeamId, attackerTeam: TeamId, time: number): void; recordOut(victimId: string, victimTeam: TeamId, cause: 'gauge' | 'vital' | 'self', time: number): TeamId | null; awardSurvival(teamsWithCombatants: TeamId[]): TeamId | null; table(): ScoreRow[] /* total の降順、同点は constructor に渡した順 */ }`
  - `type EndReason = 'timeUp' | 'lastTeam' | 'noTeams'`
  - `checkEnd(time: number, rules: MatchRules, aliveByTeam: Record<TeamId, number>): EndReason | null`

- [ ] **Step 1: 失敗するテストを書く**

```ts
// scoring.test.ts
const teams: TeamId[] = ['blue', 'red', 'green', 'yellow'];
test('out credits the last damaging team', () => { const s = new ScoreBook(teams, R); s.recordDamage('b1', 'blue', 'red', 1); s.recordDamage('b1', 'blue', 'green', 2); expect(s.recordOut('b1', 'blue', 'gauge', 3)).toBe('green'); expect(s.table().find(r => r.team === 'green')!.kills).toBe(1); });
test('credit has no time limit for gauge or vital outs', () => { const s = new ScoreBook(teams, R); s.recordDamage('b1', 'blue', 'red', 1); expect(s.recordOut('b1', 'blue', 'gauge', 300)).toBe('red'); });
test('self bailout credits only within 15s', () => { const s = new ScoreBook(teams, R); s.recordDamage('b1', 'blue', 'red', 10); expect(s.recordOut('b1', 'blue', 'self', 24.9)).toBe('red'); const t = new ScoreBook(teams, R); t.recordDamage('b1', 'blue', 'red', 10); expect(t.recordOut('b1', 'blue', 'self', 25.1)).toBe(null); });
test('same-team damage is ignored', () => { const s = new ScoreBook(teams, R); s.recordDamage('b1', 'blue', 'blue', 1); expect(s.recordOut('b1', 'blue', 'gauge', 2)).toBe(null); });
test('out with no damager gives no point', () => { const s = new ScoreBook(teams, R); expect(s.recordOut('b1', 'blue', 'gauge', 2)).toBe(null); });
test('survival bonus only when exactly one team remains', () => { const s = new ScoreBook(teams, R); expect(s.awardSurvival(['red', 'blue'])).toBe(null); expect(s.awardSurvival([])).toBe(null); expect(s.awardSurvival(['red'])).toBe('red'); expect(s.table()[0]).toEqual({ team: 'red', kills: 0, survival: 2, total: 2 }); });
// matchFlow.test.ts
const alive = (b: number, r: number, g: number, y: number) => ({ blue: b, red: r, green: g, yellow: y });
test('ends on time up', () => { expect(checkEnd(600, R, alive(1, 1, 0, 0))).toBe('timeUp'); expect(checkEnd(599.9, R, alive(1, 1, 0, 0))).toBe(null); });
test('ends when one team remains', () => { expect(checkEnd(10, R, alive(0, 2, 0, 0))).toBe('lastTeam'); });
test('simultaneous last outs end with noTeams', () => { expect(checkEnd(10, R, alive(0, 0, 0, 0))).toBe('noTeams'); });
test('teams that never existed are ignored', () => { expect(checkEnd(10, R, { blue: 1, red: 1 } as any)).toBe(null); });
```

- [ ] **Step 2: テストが失敗することを確かめる** — Run: `npx vitest run tests/core/scoring.test.ts tests/core/matchFlow.test.ts` / Expected: FAIL
- [ ] **Step 3: シグネチャどおりに実装する**
- [ ] **Step 4: テストが通ることを確かめる** — 同じコマンド / Expected: PASS（10件）
- [ ] **Step 5: コミット** — `git commit -m "Add score book and match end conditions"`

---

### Task 5: 当たり判定の幾何（`core/hitGeometry.ts`）

**Files:**
- Create: `src/core/hitGeometry.ts`
- Test: `tests/core/hitGeometry.test.ts`

**Interfaces:**
- Consumes: `Vec3`, `PartId`
- Produces:
  - `BODY_HEIGHT = 1.75`
  - `interface Capsule { a: Vec3; b: Vec3; r: number }`
  - `partCapsules(feet: Vec3, yaw: number): { part: PartId; capsule: Capsule }[]` — 立ち姿の固定ポーズ。ローカル座標（+x＝右、+z＝前）で、次の6つ:
    - head: (0,1.62,0)–(0,1.62,0) r0.13
    - torso: (0,1.05,0)–(0,1.42,0) r0.22
    - armR: (0.3,1.45,0)–(0.3,0.85,0) r0.07 / armL: x=−0.3
    - legR: (0.12,0.9,0)–(0.12,0.05,0) r0.09 / legL: x=−0.12
  - `VITAL_CORE = { y: 1.3, r: 0.12 }`（胸の中心）
  - `segmentCapsule(p0: Vec3, p1: Vec3, c: Capsule): number | null /* 最初に触れる位置の t∈[0,1] */`
  - `segmentSphere(p0: Vec3, p1: Vec3, center: Vec3, r: number): number | null`
  - `raycastBody(p0: Vec3, p1: Vec3, feet: Vec3, yaw: number): { part: PartId; t: number; vitalCore: boolean } | null` — 一番手前で当たった部位。torso に当たったときは、同じ線分が VITAL_CORE の球にも触れていれば `vitalCore: true`
  - `segmentDisc(p0: Vec3, p1: Vec3, center: Vec3, normal: Vec3, r: number): number | null`

- [ ] **Step 1: 失敗するテストを書く**

```ts
const feet = { x: 0, y: 0, z: 10 };
test('ray at chest height hits torso and core', () => { const h = raycastBody({ x: 0, y: 1.3, z: 0 }, { x: 0, y: 1.3, z: 20 }, feet, Math.PI); expect(h?.part).toBe('torso'); expect(h?.vitalCore).toBe(true); });
test('ray at upper chest hits torso but not core', () => { expect(raycastBody({ x: 0, y: 1.45, z: 0 }, { x: 0, y: 1.45, z: 20 }, feet, Math.PI)).toMatchObject({ part: 'torso', vitalCore: false }); });
test('ray at head height hits head', () => { expect(raycastBody({ x: 0, y: 1.62, z: 0 }, { x: 0, y: 1.62, z: 20 }, feet, Math.PI)?.part).toBe('head'); });
test('side ray at shoulder hits the arm on that side', () => { // 相手は +z 向き。その右腕は x=+0.3 側
  expect(raycastBody({ x: 5, y: 1.2, z: 10 }, { x: -5, y: 1.2, z: 10 }, feet, 0)?.part).toBe('armR'); });
test('ray at knee height hits a leg', () => { expect(raycastBody({ x: 0.12, y: 0.5, z: 0 }, { x: 0.12, y: 0.5, z: 20 }, feet, Math.PI)?.part).toMatch(/^leg/); });
test('ray above the head misses', () => { expect(raycastBody({ x: 0, y: 2.2, z: 0 }, { x: 0, y: 2.2, z: 20 }, feet, 0)).toBe(null); });
test('segment that stops short misses', () => { expect(raycastBody({ x: 0, y: 1.3, z: 0 }, { x: 0, y: 1.3, z: 9 }, feet, 0)).toBe(null); });
test('disc blocks a segment through its face', () => { const t = segmentDisc({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 10 }, { x: 0, y: 1, z: 5 }, { x: 0, y: 0, z: -1 }, 1); expect(t).toBeCloseTo(0.5); });
test('disc does not block a segment passing outside its radius', () => { expect(segmentDisc({ x: 2, y: 1, z: 0 }, { x: 2, y: 1, z: 10 }, { x: 0, y: 1, z: 5 }, { x: 0, y: 0, z: -1 }, 1)).toBe(null); });
```

- [ ] **Step 2: テストが失敗することを確かめる** — Run: `npx vitest run tests/core/hitGeometry.test.ts` / Expected: FAIL
- [ ] **Step 3: シグネチャどおりに実装する**（ローカル→ワールドの回転は Task 2 の向きの約束に従う）
- [ ] **Step 4: テストが通ることを確かめる** — Expected: PASS（9件）
- [ ] **Step 5: コミット** — `git commit -m "Add body hit geometry"`

---

### Task 6: 市街地マップと出現位置（`sim/cityMap.ts`, `sim/spawn.ts`）

**Files:**
- Create: `src/sim/cityMap.ts`, `src/sim/spawn.ts`
- Modify: `tests/sim/helpers.ts`（`makeCityWorld(seed: number): Promise<World>` を足す）
- Test: `tests/sim/cityMap.test.ts`

**Interfaces:**
- Consumes: `createWorld`, `World`, `Rng`
- Produces:
  - `interface Building { x: number; z: number; w: number; d: number; h: number; colorIndex: number }`
  - `planCity(rng: Rng): { buildings: Building[]; covers: Building[]; halfSize: 100 }`（純粋。メッシュは作らない）
  - `buildCityStatics(scene: Scene, plan: ReturnType<typeof planCity>): { meshes: Mesh[]; halfSize: number }`（床・建物・遮蔽物・外周の壁。`createWorld` に渡す）
  - `pickSpawnPoints(world: World, rng: Rng, count: number, minDist: number): Vec3[]`

街の作り方（planCity）:
- 床は 200m 四方。道路は x と z がそれぞれ −60 / −20 / 20 / 60 の位置に、幅12m。
- 道路で区切られた 5×5 の区画のうち、ランダムに3つを広場（建物なし）にする。
- 残りの区画は 2×2 の敷地に分け（敷地の間に幅2mの路地）、各敷地に建物を1つ置く（敷地の 50〜90% の大きさ）。
- 建物の高さ: 25% は 4〜6m（ジャンプで乗れる）、残りは 9〜24m。
- 遮蔽物（2×1.2×1m の箱）を、道路上と広場に計30個置く。
- 外周には ±100m の位置に高さ40mの壁を置く。

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('city plan is deterministic by seed', () => { expect(planCity(createRng(1))).toEqual(planCity(createRng(1))); expect(planCity(createRng(1))).not.toEqual(planCity(createRng(2))); });
test('buildings stay inside the map and off the streets', () => {
  const { buildings } = planCity(createRng(1));
  expect(buildings.length).toBeGreaterThanOrEqual(40); expect(buildings.length).toBeLessThanOrEqual(100);
  for (const b of buildings) { expect(Math.abs(b.x) + b.w / 2).toBeLessThanOrEqual(100); expect(Math.abs(b.z) + b.d / 2).toBeLessThanOrEqual(100);
    for (const s of [-60, -20, 20, 60]) { expect(Math.abs(b.x - s)).toBeGreaterThanOrEqual(6 + b.w / 2 - 1e-6); expect(Math.abs(b.z - s)).toBeGreaterThanOrEqual(6 + b.d / 2 - 1e-6); } }
});
test('about a quarter of buildings are low enough to jump on', () => { const { buildings } = planCity(createRng(1)); const low = buildings.filter(b => b.h <= 6).length / buildings.length; expect(low).toBeGreaterThan(0.1); expect(low).toBeLessThan(0.4); });
test('12 spawn points are walkable, deterministic and at least 25m apart', async () => {
  const world = await makeCityWorld(1); const pts = pickSpawnPoints(world, createRng(1), 12, 25);
  expect(pts).toHaveLength(12);
  for (let i = 0; i < 12; i++) { const c = world.closestWalkable(pts[i]); expect(Math.hypot(c.x - pts[i].x, c.z - pts[i].z)).toBeLessThan(0.5);
    for (let j = i + 1; j < 12; j++) expect(Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z)).toBeGreaterThanOrEqual(25); }
  expect(pickSpawnPoints(world, createRng(1), 12, 25)).toEqual(pts);
}, 120000);
```

- [ ] **Step 2: テストが失敗することを確かめる** — Run: `npx vitest run tests/sim/cityMap.test.ts` / Expected: FAIL
- [ ] **Step 3: 実装する**
  - `buildCityStatics` は、建物の箱を色ごとに `Mesh.MergeMeshes` でまとめる（描画の回数を減らすため）。ただし当たり判定は、建物1つにつき1つの箱にする。
  - `pickSpawnPoints` は `world.nav.getRandomPointAround((0,0,0), 95)` で候補を取り、距離の条件を満たすまで最大500回試す。満たせないときは minDist を 0.9 倍して続ける。
- [ ] **Step 4: テストが通ることを確かめる** — Expected: PASS（4件）
- [ ] **Step 5: コミット** — `git commit -m "Add seeded city map and spawn points"`

---

### Task 7: 隊員の移動（`sim/combatant.ts`）

**Files:**
- Create: `src/sim/combatant.ts`
- Modify: `tests/sim/helpers.ts`（`moveFor(seconds: number, intent: Partial<Intent>, setup?: (c: Combatant) => void): Promise<{ c: Combatant; maxY: number }>` を足す。平らな床の World に隊員を1人置き、advanceSim で tick ごとに `c.step` を呼び、足元の最高点を記録する）
- Test: `tests/sim/combatant.test.ts`

**Interfaces:**
- Consumes: `World`, `BodyState`/`createBody`/`moveMultipliers`、`HandsState`/`createHands`、`Intent`/`emptyIntent`、`Order`、`Loadout`、`MatchRules`
- Produces:
  - `interface MemberDef { id: string; name: string; team: TeamId; maxGauge: number; loadout: Loadout }`
  - `MOVE = { run: 7, dash: 11, jumpSpeed: 15.5, airControl: 0.6, capsuleHeight: 1.75, capsuleRadius: 0.35, fallResetY: -20 }`
  - `class Combatant { readonly id: string; readonly team: TeamId; readonly member: MemberDef; body: BodyState; hands: HandsState; intent: Intent; order: Order; yaw: number; pitch: number; lastDamagedAt: number; constructor(world: World, member: MemberDef, spawnFeet: Vec3, rules: MatchRules); get feet(): Vec3; get eye(): Vec3 /* feet + 1.6 */; get chest(): Vec3 /* feet + 1.3 */; get isOut(): boolean; step(dt: number): void; teleport(feet: Vec3): void; launch(vy: number): void; retire(): void /* 脱落時。コントローラーを片付ける */ }`
  - `step` の中身: intent の yaw/pitch を反映 → `moveMultipliers` を掛けた速さで水平速度を決める → 接地中に jump なら上向き速度 `jumpSpeed × jump倍率` → PhysicsCharacterController で積分する → 足元の y < `fallResetY` なら `world.closestWalkable` へ teleport する。

- [ ] **Step 1: 失敗するテストを書く**（平らな床だけの World を使う）

```ts
test('runs at 7 m/s forward along yaw', async () => { const { c } = await moveFor(2, { moveZ: 1, yaw: 0 }); expect(c.feet.z).toBeGreaterThan(13); expect(c.feet.z).toBeLessThan(15); expect(Math.abs(c.feet.x)).toBeLessThan(0.2); });
test('dash is 11 m/s', async () => { const { c } = await moveFor(2, { moveZ: 1, dash: true }); expect(c.feet.z).toBeGreaterThan(20.5); expect(c.feet.z).toBeLessThan(23.5); });
test('jump apex is about 6m', async () => { const { maxY } = await moveFor(2, { jump: true }); expect(maxY).toBeGreaterThan(5.5); expect(maxY).toBeLessThan(6.5); });
test('one lost leg slows to 60%', async () => { const { c } = await moveFor(2, { moveZ: 1 }, c => { c.body.limbs.legL.lost = true; }); expect(c.feet.z).toBeGreaterThan(7.4); expect(c.feet.z).toBeLessThan(9.4); });
test('no legs: crawl and no jump', async () => { const { c, maxY } = await moveFor(2, { moveZ: 1, jump: true }, c => { c.body.limbs.legL.lost = true; c.body.limbs.legR.lost = true; }); expect(c.feet.z).toBeLessThan(3.2); expect(maxY).toBeLessThan(0.2); });
test('out combatant does not move', async () => { const { c } = await moveFor(1, { moveZ: 1 }, c => { c.body.out = true; }); expect(Math.abs(c.feet.z)).toBeLessThan(0.05); });
test('falling below the map resets to walkable ground', async () => { const { c } = await moveFor(0.1, {}, c => c.teleport({ x: 0, y: -30, z: 0 })); expect(c.feet.y).toBeGreaterThan(-1); });
```

- [ ] **Step 2: テストが失敗することを確かめる** — Run: `npx vitest run tests/sim/combatant.test.ts` / Expected: FAIL
- [ ] **Step 3: `Combatant` を実装する**（足元の座標＝コントローラーの位置 − capsuleHeight/2）
- [ ] **Step 4: テストが通ることを確かめる** — Expected: PASS（7件）
- [ ] **Step 5: コミット** — `git commit -m "Add combatant movement with leg-loss penalties"`

---

### Task 8: 攻撃ギア（ブレード・直進弾・追尾弾・狙撃銃）（`sim/combat.ts`）

**Files:**
- Create: `src/sim/combat.ts`
- Test: `tests/sim/combat.test.ts`

**Interfaces:**
- Consumes: `Combatant`、`World`、`GEARS`、`usableGear`、`spendGauge`、`applyHit`、`raycastBody`、`MatchRules`、`Rng`
- Produces:
  - `interface DamageEvent { victim: Combatant; attacker: Combatant; hit: Hit; outcome: HitOutcome; time: number }`
  - `interface ShotEvent { shooter: Combatant; gear: GearId; from: Vec3; time: number }`（AI が音を聞くために使う）
  - `interface Projectile { id: number; owner: Combatant; gear: GearId; pos: Vec3; vel: Vec3; travelled: number; targetId: string | null; alive: boolean }`
  - `interface CombatHooks { onDamage(e: DamageEvent): void; onShot(e: ShotEvent): void; blockers(): Blocker[] }` — `interface Blocker { owner: Combatant; center: Vec3; normal: Vec3; r: number; absorbRatio: number }`。シールドの情報は Task 9 が `blockers()` で渡す。
  - テスト補助（`tests/sim/helpers.ts`）: `duel(opts: { dist: number; A?: (GearId | null)[]; ALeft?: (GearId | null)[]; B?: (GearId | null)[]; BLeft?: (GearId | null)[]; wallAtZ?: number; allyBetween?: boolean }): Promise<Duel>`。平らな床に、A（青、原点、+z 向き）と B（赤、(0,0,dist)、−z 向き）を置く。両者とも maxGauge 100。枠の配列が4つに足りなければ null で埋め、指定のない手は空にする。`Duel` は `{ world, A, B, ally?, combat, support, shots: ShotEvent[], aimAt(target, height), faceEachOther(), press(hand), run(seconds), addAlly({ at }), runTrackMaxY(c, seconds) }`。`aimAt` と `faceEachOther` は intent の yaw/pitch を書く（`step` が intent から向きを反映するため）。`press` は押した瞬間として1 tick だけ use を立てる。
  - `class CombatSystem { constructor(world: World, rules: MatchRules, rng: Rng, hooks: CombatHooks); projectiles: readonly Projectile[]; flashes: { from: Vec3; to: Vec3; time: number; gear: GearId }[] /* 描画用 */; handleUse(c: Combatant, hand: Hand, pressed: boolean, held: boolean, now: number, all: Combatant[]): void; tick(dt: number, now: number, all: Combatant[]): void; applyHitTo(victim: Combatant, attacker: Combatant, hit: Hit, now: number): void }`

動作の決まり:
- 使えるのは `usableGear` が返すギアだけ。`now ≥ readyAt` で、かつ `spendGauge(cost)` が成功したときに発動し、`readyAt = now + cooldown` にする。ボタンは押した瞬間（pressed）で発動する。
- **ブレード**: 発動の0.15秒後に判定する。肩の高さ（feet+1.45）から、狙っている向き（yaw/pitch）を中心に ±50° の範囲へ7本の線（長さ2.2m）を出す。敵ごとに、中心に一番近い線で当たったものを採用する。致命攻撃。
- **直進弾・追尾弾**: 4発を、狙った方向から ±spreadDeg のひし形（上下左右）に撃ち出す。毎 tick 動かし、線分で判定する。判定の順番は「ブロッカー → 敵の体 → 地形」で、一番手前のものに当たる。射程を超えたら消える。
- **追尾弾の狙い**: 撃つ瞬間に、視線から lockConeDeg 以内で、地形に遮られていない一番近い敵を狙う。いなければ直進する。曲がる速さは毎秒 homingTurnDegPerSec 度まで。
- **狙撃銃**: 即着弾。目の位置から range まで線を引き、判定の順番は弾と同じ。致命攻撃。
- 味方の体とは当たり判定をしない（すり抜ける）。
- 敵の体に当たったら `applyHitTo` → `applyHit` → `hooks.onDamage` の順に処理する。`applyHitTo` は `victim.lastDamagedAt = now` も記録する。

- [ ] **Step 1: 失敗するテストを書く**（平らな床。必要なテストだけ z=5 に壁を置く。敵は z=+d の位置で −z 向き）

```ts
test('blade aimed at the chest core is an instant vital out', async () => { const t = await duel({ dist: 1.5, A: ['blade'] }); t.aimAt(t.B, 1.3); t.press('right'); t.run(0.3); expect(t.B.body.outCause).toBe('vital'); });
test('blade out of range does nothing', async () => { const t = await duel({ dist: 3.0, A: ['blade'] }); t.aimAt(t.B, 1.3); t.press('right'); t.run(0.3); expect(t.B.body.gauge).toBe(t.B.body.maxGauge); });
test('straight shot at 5m: 4 pellets x 8 on the torso, costs 6', async () => { const t = await duel({ dist: 5, A: ['straightShot'] }); t.aimAt(t.B, 1.05); /* 腹を狙うと、4発とも急所を外れて胴に当たる */ t.press('right'); t.run(0.5); expect(t.B.body.maxGauge - t.B.body.gauge).toBe(32); expect(t.A.body.maxGauge - t.A.body.gauge).toBe(6); });
test('cooldown blocks a second shot within 0.6s', async () => { const t = await duel({ dist: 5, A: ['straightShot'] }); t.aimAt(t.B, 1.05); t.press('right'); t.run(0.2); t.press('right'); t.run(0.3); expect(t.A.body.maxGauge - t.A.body.gauge).toBe(6); });
test('wall stops bullets', async () => { const t = await duel({ dist: 5, A: ['straightShot'], wallAtZ: 2.5 }); t.aimAt(t.B, 1.05); t.press('right'); t.run(0.5); expect(t.B.body.gauge).toBe(t.B.body.maxGauge); });
test('homing bullets reach a target that steps sideways', async () => { const t = await duel({ dist: 25, A: ['homingShot'] }); t.aimAt(t.B, 1.3); t.press('right'); t.B.intent.moveX = 1; t.run(1.5); expect(t.B.body.gauge).toBeLessThan(t.B.body.maxGauge); });
test('sniper headshot at 100m is a vital out', async () => { const t = await duel({ dist: 100, A: ['sniperRifle'] }); t.aimAt(t.B, 1.62); t.press('right'); t.run(0.05); expect(t.B.body.outCause).toBe('vital'); });
test('sniper cannot fire with a lost arm', async () => { const t = await duel({ dist: 50, A: ['sniperRifle'] }); t.A.body.limbs.armL.lost = true; t.aimAt(t.B, 1.62); t.press('right'); t.run(0.05); expect(t.B.body.out).toBe(false); });
test('no shot when gauge would not stay above cost', async () => { const t = await duel({ dist: 5, A: ['straightShot'] }); t.A.body.gauge = 6; t.aimAt(t.B, 1.05); t.press('right'); t.run(0.5); expect(t.B.body.gauge).toBe(t.B.body.maxGauge); });
test('bullets pass through teammates', async () => { const t = await duel({ dist: 5, A: ['straightShot'], allyBetween: true }); t.aimAt(t.B, 1.05); t.press('right'); t.run(0.5); expect(t.ally!.body.gauge).toBe(t.ally!.body.maxGauge); expect(t.B.body.gauge).toBeLessThan(t.B.body.maxGauge); });
test('every shot emits a ShotEvent', async () => { const t = await duel({ dist: 5, A: ['straightShot'] }); t.press('right'); t.run(0.1); expect(t.shots).toHaveLength(1); });
```

- [ ] **Step 2: テストが失敗することを確かめる** — Run: `npx vitest run tests/sim/combat.test.ts` / Expected: FAIL
- [ ] **Step 3: `CombatSystem` と、テスト補助の `duel` を実装する**（`duel` の tick では、use の入力を `combat.handleUse` に渡し、`c.step` と `combat.tick` を呼ぶ）
- [ ] **Step 4: テストが通ることを確かめる** — Expected: PASS（11件）
- [ ] **Step 5: コミット** — `git commit -m "Add blade, shooter and sniper gear"`

---

### Task 9: 補助ギア（シールド・ジャンプ台）（`sim/support.ts`）

**Files:**
- Create: `src/sim/support.ts`
- Modify: `src/sim/combat.ts`（ブロッカーに当たったときの処理を `absorbWithShield` につなぐ）
- Modify: `tests/sim/helpers.ts`（`duel` の use の入力を、ギアの kind が support なら `SupportSystem.handleUse` に、それ以外なら `CombatSystem.handleUse` に渡す。`support.tick` も呼ぶ）
- Test: `tests/sim/support.test.ts`

**Interfaces:**
- Consumes: `CombatSystem`/`Blocker`、`Combatant.launch`、`absorbWithShield`、`GEARS`
- Produces:
  - `interface JumpPad { id: number; team: TeamId; pos: Vec3; expiresAt: number }`
  - `class SupportSystem { constructor(rules: MatchRules); pads: readonly JumpPad[]; handleUse(c: Combatant, hand: Hand, pressed: boolean, held: boolean, now: number): void; tick(now: number, all: Combatant[]): void; blockers(all: Combatant[], now: number): Blocker[]; shieldActive(c: Combatant, now: number): boolean }`

動作の決まり:
- **シールド**: ボタンを押している間だけ有効。円盤の中心は `chest + forward(yaw, pitch) × 0.9`、法線は狙っている向き、半径は 1.0。ブロッカーに当たった弾・狙撃は、`absorbWithShield(本人のbody, damage, absorbRatio)` で処理し、抜けたダメージだけを体に当てる（部位は胴として扱う）。ブレードもブロッカーの判定を受ける。
- **ジャンプ台**: 押した瞬間、足元に置く（cost 5、cooldown 2）。半径1.2m以内に入った同じ部隊の隊員を `launch(launchSpeed)` で打ち上げる（1人につき1回、着地するまで再発動しない）。lifetime 10秒で消える。

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('shield stops a sniper headshot and costs gauge instead', async () => { const t = await duel({ dist: 60, A: ['sniperRifle'], B: [null], BLeft: ['shield'] }); t.B.intent.useLeft = true; t.faceEachOther(); t.aimAt(t.B, 1.62); t.press('right'); t.run(0.05); expect(t.B.body.out).toBe(false); expect(t.B.body.maxGauge - t.B.body.gauge).toBe(60); });
test('shield breaking lets the rest through', async () => { const t = await duel({ dist: 60, A: ['sniperRifle'], B: [null], BLeft: ['shield'] }); t.B.body.gauge = 21; t.B.intent.useLeft = true; t.faceEachOther(); t.aimAt(t.B, 1.3); t.press('right'); t.run(0.05); expect(t.B.body.out).toBe(true); });
test('shield facing away does not block', async () => { const t = await duel({ dist: 5, A: ['straightShot'], B: [null], BLeft: ['shield'] }); t.B.intent.yaw = 0; /* 背を向ける */ t.B.intent.useLeft = true; t.aimAt(t.B, 1.05); t.press('right'); t.run(0.5); expect(t.B.body.maxGauge - t.B.body.gauge).toBe(32); });
test('jump pad launches a teammate about 12m', async () => { const t = await duel({ dist: 30, A: [null], ALeft: ['jumpPad'] }); t.press('left'); const ally = t.addAlly({ at: t.A.feet }); const maxY = t.runTrackMaxY(ally, 2.5); expect(maxY).toBeGreaterThan(11); expect(maxY).toBeLessThan(13.5); });
test('jump pad ignores enemies', async () => { const t = await duel({ dist: 30, A: [null], ALeft: ['jumpPad'] }); t.press('left'); t.B.teleport(t.A.feet); const maxY = t.runTrackMaxY(t.B, 1.5); expect(maxY).toBeLessThan(0.5); });
test('jump pad expires after 10s', async () => { const t = await duel({ dist: 30, A: [null], ALeft: ['jumpPad'] }); t.press('left'); t.run(10.1); expect(t.support.pads).toHaveLength(0); });
```

- [ ] **Step 2: テストが失敗することを確かめる** — Run: `npx vitest run tests/sim/support.test.ts` / Expected: FAIL
- [ ] **Step 3: `SupportSystem` を実装し、`CombatSystem` のブロッカー処理をつなぐ**
- [ ] **Step 4: テストが通ることを確かめる** — Run: `npx vitest run tests/sim` / Expected: PASS（support の6件。Task 8 のテストも引き続き通る）
- [ ] **Step 5: コミット** — `git commit -m "Add shield and jump pad"`

---

### Task 10: AI の見る・聞く・決める（`sim/ai/perception.ts`, `sim/ai/decide.ts`）

**Files:**
- Create: `src/sim/ai/perception.ts`, `src/sim/ai/decide.ts`
- Test: `tests/sim/perception.test.ts`, `tests/core/decide.test.ts`

**Interfaces:**
- Consumes: `World`、`Combatant`、`Order`、`GearId`/`GEARS`
- Produces:
  - `AI_SKILL_NORMAL = { aimErrorDeg: 4, reactionSec: 0.35, thinkHz: 10, viewDistance: 150, fovDeg: 120, hearRange: 80, memorySec: 10 }`、`type AiSkill = typeof AI_SKILL_NORMAL`
  - `canSee(world: World, a: Combatant, b: Combatant, skill: AiSkill): boolean`（距離・視野角・目から相手の胸への遮蔽で判定）
  - `type Mode = 'engage' | 'retreat' | 'regroup' | 'holdPoint' | 'seekTarget' | 'investigate' | 'patrol'`
  - `interface DecisionInput { gaugeRatio: number; visibleEnemies: { id: string; dist: number }[]; order: Order; focusLastKnown: Vec3 | null; regrouped: boolean; teammatesAlive: number; noise: { pos: Vec3; age: number } | null }`
  - `decide(i: DecisionInput): { mode: Mode; targetId: string | null }`
  - `chooseGear(slots: Loadout, armOk: { right: boolean; left: boolean }, dist: number): { hand: Hand; slot: number } | null`（腕を失った手の枠は選ばない。両手持ちのギアは両腕があるときだけ選ぶ。同じギアが両手にあれば右手を優先する）

decide の優先順位（上から順に、最初に当てはまったもの）:
1. order が move: 30m 以内に見えている敵がいれば engage（一番近い敵）、いなければ holdPoint
2. order が focus: 相手が見えていれば engage（その相手）、見えていなければ seekTarget
3. gaugeRatio < 0.25 で、見えている敵がいる → retreat
4. 見えている敵がいる → engage（一番近い敵）
5. order が regroup、または「まだ合流していない（!regrouped）で、生きている仲間がいる」→ regroup
6. 10秒以内に聞いた音がある → investigate
7. どれでもない → patrol

chooseGear（距離に合うギアがある枠を選ぶ。切り替えが必要なら、その手と枠を返す）:
- 3.5m 以内で blade がある → blade
- 40m 以上で sniperRifle がある → sniperRifle
- 90m 以内で straightShot がある → straightShot
- 80m 以内で homingShot がある → homingShot
- どれもない → null

- [ ] **Step 1: 失敗するテストを書く**

```ts
// decide.test.ts
const base: DecisionInput = { gaugeRatio: 1, visibleEnemies: [], order: { kind: 'free' }, focusLastKnown: null, regrouped: true, teammatesAlive: 2, noise: null };
test('engages nearest visible enemy', () => { expect(decide({ ...base, visibleEnemies: [{ id: 'a', dist: 40 }, { id: 'b', dist: 12 }] })).toEqual({ mode: 'engage', targetId: 'b' }); });
test('retreats when low on gauge under threat', () => { expect(decide({ ...base, gaugeRatio: 0.2, visibleEnemies: [{ id: 'a', dist: 20 }] }).mode).toBe('retreat'); });
test('move order holds unless an enemy is within 30m', () => { const o: Order = { kind: 'move', point: { x: 1, y: 0, z: 1 } }; expect(decide({ ...base, order: o, visibleEnemies: [{ id: 'a', dist: 50 }] }).mode).toBe('holdPoint'); expect(decide({ ...base, order: o, visibleEnemies: [{ id: 'a', dist: 20 }] })).toEqual({ mode: 'engage', targetId: 'a' }); });
test('focus order chases the target even if others are closer', () => { expect(decide({ ...base, order: { kind: 'focus', targetId: 'x' }, visibleEnemies: [{ id: 'a', dist: 5 }, { id: 'x', dist: 50 }] })).toEqual({ mode: 'engage', targetId: 'x' }); expect(decide({ ...base, order: { kind: 'focus', targetId: 'x' } }).mode).toBe('seekTarget'); });
test('regroups first when not yet regrouped', () => { expect(decide({ ...base, regrouped: false }).mode).toBe('regroup'); expect(decide({ ...base, regrouped: false, teammatesAlive: 0 }).mode).toBe('patrol'); });
test('investigates recent noise, else patrols', () => { expect(decide({ ...base, noise: { pos: { x: 0, y: 0, z: 0 }, age: 3 } }).mode).toBe('investigate'); expect(decide({ ...base, noise: { pos: { x: 0, y: 0, z: 0 }, age: 11 } }).mode).toBe('patrol'); });
test('chooseGear picks by distance', () => { const L: Loadout = { right: ['blade', 'straightShot', null, null], left: ['shield', null, null, null] }; const ok = { right: true, left: true }; expect(chooseGear(L, ok, 2)).toEqual({ hand: 'right', slot: 0 }); expect(chooseGear(L, ok, 30)).toEqual({ hand: 'right', slot: 1 }); expect(chooseGear(L, ok, 120)).toBe(null); });
test('chooseGear skips lost arms and two-handed gear without both arms', () => { const L: Loadout = { right: ['sniperRifle', null, null, null], left: ['straightShot', null, null, null] }; expect(chooseGear(L, { right: true, left: false }, 60)).toBe(null); expect(chooseGear(L, { right: false, left: true }, 60)).toEqual({ hand: 'left', slot: 0 }); });
// perception.test.ts（平らな床。壁あり／なし）
test('sees an enemy in front within range', async () => { const t = await duel({ dist: 50 }); t.faceEachOther(); expect(canSee(t.world, t.A, t.B, AI_SKILL_NORMAL)).toBe(true); });
test('does not see behind a wall', async () => { const t = await duel({ dist: 10, wallAtZ: 5 }); t.faceEachOther(); expect(canSee(t.world, t.A, t.B, AI_SKILL_NORMAL)).toBe(false); });
test('does not see outside the field of view or beyond range', async () => { const t = await duel({ dist: 50 }); t.A.yaw = Math.PI; expect(canSee(t.world, t.A, t.B, AI_SKILL_NORMAL)).toBe(false); const f = await duel({ dist: 160 }); f.faceEachOther(); expect(canSee(f.world, f.A, f.B, AI_SKILL_NORMAL)).toBe(false); });
```

- [ ] **Step 2: テストが失敗することを確かめる** — Run: `npx vitest run tests/core/decide.test.ts tests/sim/perception.test.ts` / Expected: FAIL
- [ ] **Step 3: シグネチャどおりに実装する**
- [ ] **Step 4: テストが通ることを確かめる** — Expected: PASS（11件）
- [ ] **Step 5: コミット** — `git commit -m "Add AI perception and decision rules"`

---

### Task 11: AI が隊員を動かす（`sim/ai/brain.ts`）

**Files:**
- Create: `src/sim/ai/brain.ts`
- Modify: `tests/sim/helpers.ts`（`cityTeam(seed, opts?: { scatter?: number })` と `cityDuelAI(seed, dist)` を足す。市街地 World に、Brain で動く隊員を置いて `run(seconds)` で進める。`cityTeam` は `{ member, members, leader, run, walkablePointAtLeast(dist), roofTopOfLowBuilding() }`、`cityDuelAI` は `{ me, enemy, run }` を返す。`cityDuelAI` の敵は動かない）
- Test: `tests/sim/brain.test.ts`

**Interfaces:**
- Consumes: `decide`、`chooseGear`、`canSee`、`AiSkill`、`World`（nav）、`Combatant`、`ShotEvent`、`Rng`
- Produces:
  - `interface BrainContext { world: World; all: () => Combatant[]; leaderOf: (c: Combatant) => Combatant | null /* AI部隊は隊員0、プレイヤー部隊はプレイヤー */; rng: Rng; skill: AiSkill }`
  - `class Brain { constructor(self: Combatant, ctx: BrainContext); hear(e: ShotEvent): void; think(now: number): void /* thinkHz で呼ぶ */; drive(now: number): void /* 毎 tick 呼ぶ。self.intent を書く */; readonly mode: Mode; readonly targetId: string | null }`

動作の決まり:
- **経路**: 経路は `world.nav.computePath` で求める。目標が3m以上変わったとき、または1秒経ったときに求め直す。自分が経路の外（屋上など）にいるときは、`world.closestWalkable(自分)` を経由点にする。
- **regroup**: リーダーから6m以内に入ったら `regrouped = true`。
- **engage**:
  - ギアは `chooseGear` で選び、必要なら切り替える。
  - 狙いは「相手の胸」に、反応時間ぶん遅らせた位置を使い、aimErrorDeg の範囲でランダムにずらす。
  - 間合い: ブレードなら詰める。射撃なら 25〜50m を保つ。狙撃なら 60m 以上を保つ。1.5秒ごとに左右へ横移動する。
  - 1.5秒以内にダメージを受けていて、ゲージが60%未満で、空いている手にシールドがあれば、シールドを構える。
- **retreat**: 相手と反対の向きの、歩ける点へ走る（ダッシュ）。
- **holdPoint / seekTarget / investigate / patrol**:
  - holdPoint: 指定された点へ向かい、着いたら留まる
  - seekTarget: 最後に見えた位置へ向かう
  - investigate: 音の位置へ向かう
  - patrol: マップ中心から半径60m以内のランダムな歩ける点を、順に回る

- [ ] **Step 1: 失敗するテストを書く**（市街地 World）

```ts
test('move order: reaches within 3m of the point in 20s', async () => { const t = await cityTeam(1); const p = t.walkablePointAtLeast(40); t.member.order = { kind: 'move', point: p }; t.run(20); expect(dist2D(t.member.feet, p)).toBeLessThan(3); }, 120000);
test('engages a visible enemy at 15m and deals damage within 5s', async () => { const t = await cityDuelAI(1, 15); t.run(5); expect(t.enemy.body.gauge).toBeLessThan(t.enemy.body.maxGauge); }, 120000);
test('starting on a rooftop does not throw and heads to walkable ground', async () => { const t = await cityTeam(1); t.member.teleport(t.roofTopOfLowBuilding()); expect(() => t.run(5)).not.toThrow(); expect(t.member.feet.y).toBeLessThan(1); }, 120000);
test('regroup brings the team within 6m of the leader in 40s', async () => { const t = await cityTeam(1, { scatter: 30 }); t.members.forEach(m => m.order = { kind: 'regroup' }); t.run(40); for (const m of t.members) expect(dist2D(m.feet, t.leader.feet)).toBeLessThan(6); }, 120000);
```

- [ ] **Step 2: テストが失敗することを確かめる** — Run: `npx vitest run tests/sim/brain.test.ts` / Expected: FAIL
- [ ] **Step 3: `Brain` を実装する**（テスト用の `cityTeam` / `cityDuelAI` は `tests/sim/helpers.ts` に足す）
- [ ] **Step 4: テストが通ることを確かめる** — Expected: PASS（4件）
- [ ] **Step 5: コミット** — `git commit -m "Add AI brain driving combatants on the navmesh"`

---

### Task 12: 試合のシミュレーション（`sim/match.ts`, `data/teams.ts`）

**Files:**
- Create: `src/sim/match.ts`, `src/data/teams.ts`
- Test: `tests/sim/match.test.ts`, `tests/sim/fullMatch.test.ts`

**Interfaces:**
- Consumes: Task 1〜11 のすべて
- Produces:
  - `interface TeamDef { id: TeamId; name: string; members: MemberDef[] }`、`M1_TEAMS: TeamDef[]`（下の表）
  - `interface MatchSetup { seed: number; teams: TeamDef[]; playerMemberId: string | null /* null なら全員AI */; playerAi: boolean /* true なら、プレイヤーの隊員もAIが動かす（autoplay） */; rules: MatchRules }`
  - 隊員の id は `${team}-${番号}`（例: `blue-1`）。表示名は「青-1」の形。
  - `interface MatchResult { reason: EndReason; table: ScoreRow[]; survivalTeam: TeamId | null }`
  - `type MatchEvent = { type: 'damage'; e: DamageEvent } | { type: 'out'; victim: Combatant; cause: 'gauge' | 'vital' | 'self'; credited: TeamId | null; time: number } | { type: 'end'; result: MatchResult }`
  - `class MatchSim { static create(scene: Scene, deps: WorldDeps, setup: MatchSetup): Promise<MatchSim>; readonly world: World; readonly combatants: Combatant[]; readonly combat: CombatSystem; readonly support: SupportSystem; readonly score: ScoreBook; readonly stepper: FixedStepper; time: number; result: MatchResult | null; player(): Combatant | null; setPlayerIntent(i: Intent): void; setOrder(memberId: string, order: Order): void; on(fn: (ev: MatchEvent) => void): () => void; tick(dt: number): void }`
  - tick の順番:
    1. Brain の think（10Hz）と drive（`onShot` は、hearRange 以内にいる隊員の Brain の `hear` に渡す）
    2. プレイヤーの intent を反映（脱落していれば無視）
    3. ギアの使用（押した瞬間・押し続け）。ギアの kind が support なら `support.handleUse`、それ以外なら `combat.handleUse` に渡す
    4. 各隊員の `step`
    5. `combat.tick` と `support.tick`
    6. 漏れの処理（`tickLeak`。脱落したら cause 'gauge'）
    7. 脱落の処理（`score.recordOut` → `retire` → 'out' イベント）
    8. `checkEnd`。終わったら `awardSurvival` → 'end' イベント。終わった後の tick は何もしない。

M1 の部隊（隊員名は「部隊色-番号」。体力兼エネルギー＝maxGauge）:

| 部隊 | 隊員 | maxGauge | 右手 | 左手 |
|---|---|---|---|---|
| 青部隊（プレイヤー） | 青-1（あなた） | 120 | ブレード, 直進弾 | シールド, ジャンプ台 |
| | 青-2 | 110 | 直進弾, 追尾弾 | シールド |
| | 青-3 | 100 | 標準狙撃銃, 直進弾 | シールド, ジャンプ台 |
| 赤部隊（近接寄り） | 赤-1 / 赤-2 / 赤-3 | 130 / 120 / 100 | ブレード, 直進弾 ×2人、直進弾, 追尾弾 ×1人 | シールド |
| 緑部隊（狙撃寄り） | 緑-1 / 緑-2 / 緑-3 | 100 / 100 / 110 | 標準狙撃銃, 直進弾 ×2人、ブレード, 直進弾 ×1人 | シールド, ジャンプ台 |
| 黄部隊（均衡） | 黄-1 / 黄-2 / 黄-3 | 110 / 120 / 110 | ブレード, 直進弾 / 直進弾, 追尾弾 / 標準狙撃銃, 直進弾 | シールド |

- [ ] **Step 1: 失敗するテストを書く**

```ts
// match.test.ts
test('creates 12 combatants at distinct spawn points', async () => { const m = await makeMatch({ seed: 1 }); expect(m.combatants).toHaveLength(12); }, 120000);
test('out credits a point and emits an event', async () => { const m = await makeMatch({ seed: 1 }); const ev: MatchEvent[] = []; m.on(e => ev.push(e)); const [b1] = m.combatants.filter(c => c.team === 'blue'); const r1 = m.combatants.find(c => c.team === 'red')!; m.combat.applyHitTo(b1, r1, { part: 'head', vitalCore: false, damage: 1, lethal: true, attackerId: r1.id, attackerTeam: 'red' }, m.time); m.tick(1 / 60); expect(ev.find(e => e.type === 'out')).toMatchObject({ credited: 'red', cause: 'vital' }); expect(m.score.table().find(r => r.team === 'red')!.kills).toBe(1); }, 120000);
test('last team standing ends the match with survival bonus', async () => { const m = await makeMatch({ seed: 1 }); knockOutTeams(m, ['red', 'green', 'yellow'], 'blue'); m.tick(1 / 60); expect(m.result).toMatchObject({ reason: 'lastTeam', survivalTeam: 'blue' }); expect(m.score.table()[0]).toMatchObject({ team: 'blue', kills: 9, survival: 2, total: 11 }); }, 120000);
test('time up with several teams gives no survival bonus', async () => { const m = await makeMatch({ seed: 1, rules: { ...DEFAULT_RULES, timeLimit: 2 } }); m.stepper.advanceSim(2.1); expect(m.result).toMatchObject({ reason: 'timeUp', survivalTeam: null }); }, 120000);
test('player out: intents ignored, match continues without errors', async () => { const m = await makeMatch({ seed: 1, player: 'blue-1' }); const p = m.player()!; p.intent.useLeft = true; knockOut(m, p, 'red'); m.setPlayerIntent({ ...emptyIntent(), moveZ: 1 }); const before = p.feet; m.stepper.advanceSim(1); expect(p.isOut).toBe(true); expect(p.feet).toEqual(before); expect(m.time).toBeGreaterThan(0.9); }, 120000);
// fullMatch.test.ts（遅いテスト。npm run test:slow）
test('an all-AI match on seed 1 finishes consistently', async () => {
  const m = await makeMatch({ seed: 1 }); let outs = 0, credited = 0; m.on(e => { if (e.type === 'out') { outs++; if (e.credited) credited++; } });
  while (!m.result && m.time < 601) m.stepper.advanceSim(1);
  expect(m.result).not.toBeNull(); expect(outs).toBeGreaterThanOrEqual(3);
  const total = m.score.table().reduce((s, r) => s + r.total, 0); expect(total).toBe(credited + (m.result!.survivalTeam ? 2 : 0));
  for (const c of m.combatants.filter(c => !c.isOut)) { expect(Math.abs(c.feet.x)).toBeLessThanOrEqual(100); expect(Math.abs(c.feet.z)).toBeLessThanOrEqual(100); expect(c.feet.y).toBeGreaterThan(-5); expect(Number.isFinite(c.feet.x)).toBe(true); }
}, 600000);
```

（テスト補助として `tests/sim/helpers.ts` に `makeMatch(opts: { seed: number; player?: string; rules?: MatchRules }): Promise<MatchSim>`、`knockOut(m, victim, byTeam)`（致命の頭撃ちを `applyHitTo` で当てる）、`knockOutTeams(m, teams, byTeam)` を足す）

- [ ] **Step 2: テストが失敗することを確かめる** — Run: `npx vitest run tests/sim/match.test.ts` / Expected: FAIL
- [ ] **Step 3: `data/teams.ts` と `MatchSim` を実装する**
- [ ] **Step 4: テストが通ることを確かめる**
  - Run: `npm test` / Expected: すべて PASS
  - Run: `npm run test:slow` / Expected: PASS（数分かかってよい）。AI の試合で脱落が3人未満なら、AI の交戦距離か索敵範囲を見直す。テストの期待値は変えない。
- [ ] **Step 5: コミット** — `git commit -m "Assemble the match simulation with M1 teams"`

---

### Task 13: ブラウザで試合を描画する（アニメ調）

**Files:**
- Create: `src/view/deps.browser.ts`, `src/view/boot.ts`, `src/view/toon.ts`, `src/view/avatarView.ts`, `src/view/effectsView.ts`, `src/view/camera.ts`, `playwright.config.ts`, `e2e/smoke.spec.ts`
- Modify: `src/main.ts`

**Interfaces:**
- Consumes: `MatchSim`、`MatchEvent`、`Combatant`、`CombatSystem.projectiles`/`flashes`、`SupportSystem`（シールドの状態・ジャンプ台）、`planCity` で作る建物の色番号
- Produces:
  - `loadBrowserDeps(): Promise<WorldDeps>`（Havok の wasm は `import wasmUrl from '@babylonjs/havok/lib/esm/HavokPhysics.wasm?url'` を `locateFile` で渡す）
  - `startMatch(canvas: HTMLCanvasElement, opts: { seed: number; autoplay: boolean; timeLimit?: number }): Promise<MatchHandle>`、`interface MatchHandle { sim: MatchSim; pause(): void; resume(): void; dispose(): void }`
  - プレイヤーの隊員は常に `blue-1`。`autoplay` なら `playerAi: true` にする。
  - URL パラメータ: `seed`（なければランダム）、`autoplay=1`（プレイヤーもAIが操作する）、`timeLimit`（秒）、`test=1`（`window.__game = { sim, fps(): number, paused(): boolean }` を公開する）
  - `applyToonStyle(scene: Scene, staticMeshes: Mesh[]): void`
    - 静的物には `CellMaterial`（`computeHighLevel = true`）と輪郭線（`renderOutline = true; outlineWidth = 0.04; outlineColor = (0.1, 0.1, 0.13)`）
    - 光る効果は `GlowLayer`（intensity 0.6）
    - 空は `clearColor` = #8fd3ff。霧は線形で 60〜180m、色は #cdeeff
    - 光は HemisphericLight（0.9）と DirectionalLight（1.6）。影はなし
    - 基準: `docs/superpowers/specs/assets/2026-12-18-style-comparison.png` の「1 アニメ調」
  - `class AvatarView { constructor(scene: Scene, c: Combatant); update(): void; dispose(): void }`
    - 頭・胴・腕・脚を基本図形で作り、部隊色を付ける（青 #2f5fd0、赤 #d04040、緑 #3aa060、黄 #d0b030）
    - 失った部位は非表示にする
    - 脱落したら、縦の光の柱を0.6秒出して消える（強制帰還の演出）
  - `class EffectsView { constructor(scene: Scene, sim: MatchSim); update(): void }`
    - 弾: 光る小さな球と軌跡
    - 狙撃・ブレード: 0.1〜0.15秒の光の線・弧
    - シールド: 部隊色の半透明の円盤
    - ジャンプ台: 光る円柱
  - `class ShoulderCamera { constructor(scene: Scene, world: World); follow(c: Combatant, scoped: boolean): void }`
    - 肩越しの位置: 右 0.6、上 1.9、後ろ 3.2。壁があれば `world.raycast` で手前に寄せる
    - スコープ中は目の位置から見る一人称で、fov は `scopeFovRad`
    - pitch は −60°〜+70° に制限する

- [ ] **Step 1: 失敗する E2E テストを書く**（`playwright.config.ts`）
  - webServer: `npm run build && npm run preview -- --port 4173`
  - chromium の起動オプション: `['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']`
  - タイムアウト: 120秒

```ts
// e2e/smoke.spec.ts
test('autoplay match renders and advances without errors', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/?seed=7&autoplay=1&test=1');
  await page.waitForFunction(() => (window as any).__game?.sim.time > 3, null, { timeout: 90000 });
  expect(await page.evaluate(() => (window as any).__game.sim.combatants.length)).toBe(12);
  await page.screenshot({ path: 'test-results/m1-autoplay.png' });
  expect(errors).toEqual([]);
});
```

- [ ] **Step 2: テストが失敗することを確かめる** — Run: `npm run e2e` / Expected: FAIL（`__game` がない）
- [ ] **Step 3: 実装する**（描画ループは `engine.runRenderLoop(() => { stepper.advance(engine.getDeltaTime() / 1000); views.update(); scene.render(); })`）
- [ ] **Step 4: テストが通ることを確かめる** — Run: `npm run e2e` / Expected: PASS。`test-results/m1-autoplay.png` を開き、輪郭線つきの街と色分けされた隊員が見えることを目で確認する。
- [ ] **Step 5: コミット** — `git commit -m "Render the match in anime style with shoulder camera"`

---

### Task 14: プレイヤーの操作と仲間への指示（`view/input.ts`）

**Files:**
- Create: `src/view/input.ts`
- Modify: `src/view/boot.ts`（入力を `sim.setPlayerIntent` と `sim.setOrder` につなぐ）
- Test: `tests/view/input.test.ts`

**Interfaces:**
- Consumes: `Intent`、`Order`、`World.raycast`、`ShoulderCamera`
- Produces:
  - `class InputState { keyDown(code: string, now: number): void; keyUp(code: string, now: number): void; mouseDown(button: 0 | 2): void; mouseUp(button: 0 | 2): void; mouseMove(dx: number, dy: number): void; clear(): void; toIntent(now: number): Intent; readonly yaw: number; readonly pitch: number; consumeCommand(): CommandChoice | null; readonly wheelOpen: boolean }`
  - `type CommandChoice = 'regroup' | 'move' | 'focus' | 'free'`
  - `MOUSE_SENS = 0.0025`（ラジアン/ピクセル）

キーの割り当て（設計書 §7.5 のうち M1 で使うもの）:
- WASD: 移動、Space: ジャンプ、Shift: ダッシュ
- 左クリック: 右手のギア、右クリック: 左手のギア
- E / Q: 右手 / 左手のギア切り替え。短く押すと次の枠へ。0.25秒以上押している間に 1〜4 を押すと、その枠を選ぶ。
- C: 押している間、指示ホイールを開く。マウスを動かした向きで選び、離すと決定する。上＝集合、右＝ここへ移動、下＝あの敵を狙え、左＝自由行動。
- スナイパーのような両手持ちギアを構えているときは、右クリックでスコープを切り替える。

指示の中身:
- 「ここへ移動」の地点: カメラの中心から伸ばした線が地形に当たった位置を、最寄りの歩ける点に直したもの
- 「あの敵を狙え」の相手: 照準から5°以内に見えている敵のうち、一番近い相手。いなければ指示しない

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('WASD maps to local move axes', () => { const s = new InputState(); s.keyDown('KeyW', 0); s.keyDown('KeyD', 0); const i = s.toIntent(0); expect(i.moveZ).toBeCloseTo(Math.SQRT1_2); expect(i.moveX).toBeCloseTo(Math.SQRT1_2); });
test('mouse moves yaw and clamps pitch', () => { const s = new InputState(); s.mouseMove(400, -10000); expect(s.yaw).toBeCloseTo(1.0); expect(s.pitch).toBeCloseTo((70 * Math.PI) / 180); });
test('tap E cycles, hold E + 3 selects slot index 2', () => { const s = new InputState(); s.keyDown('KeyE', 0); s.keyUp('KeyE', 0.1); expect(s.toIntent(0.1).switchRight).toBe(-1); expect(s.toIntent(0.2).switchRight).toBe(null); s.keyDown('KeyE', 1.0); s.keyDown('Digit3', 1.3); expect(s.toIntent(1.3).switchRight).toBe(2); s.keyUp('KeyE', 1.4); expect(s.toIntent(1.4).switchRight).toBe(null); });
test('C wheel: mouse right then release gives move', () => { const s = new InputState(); s.keyDown('KeyC', 0); expect(s.wheelOpen).toBe(true); s.mouseMove(60, 0); s.keyUp('KeyC', 0.5); expect(s.consumeCommand()).toBe('move'); expect(s.consumeCommand()).toBe(null); });
test('mouse moves while the wheel is open do not turn the camera', () => { const s = new InputState(); s.keyDown('KeyC', 0); s.mouseMove(300, 0); expect(s.yaw).toBe(0); });
test('clear releases held keys and buttons (focus loss)', () => { const s = new InputState(); s.keyDown('KeyW', 0); s.mouseDown(0); s.clear(); const i = s.toIntent(0); expect(i.moveZ).toBe(0); expect(i.useRight).toBe(false); });
```

（`switchRight` / `switchLeft` の −1 は Task 3 の `cycleSwitch` につなぐ）

- [ ] **Step 2: テストが失敗することを確かめる** — Run: `npx vitest run tests/view/input.test.ts` / Expected: FAIL
- [ ] **Step 3: `InputState` を実装し、`boot.ts` につなぐ**
  - キャンバスをクリックするとポインタロックを掛ける
  - `blur` とポインタロックの解除で `clear()` と一時停止を呼ぶ
- [ ] **Step 4: テストが通ることを確かめる** — Run: `npx vitest run tests/view/input.test.ts` / Expected: PASS（6件）
- [ ] **Step 5: コミット** — `git commit -m "Add keyboard and mouse controls with command wheel"`

---

### Task 15: 画面表示（HUD）・タイトル・一時停止・結果・観戦（`view/hud.ts`, `view/screens.ts`）

**Files:**
- Create: `src/view/hud.ts`, `src/view/hud.css`, `src/view/screens.ts`, `e2e/flow.spec.ts`
- Modify: `src/main.ts`, `src/view/boot.ts`, `src/view/camera.ts`（観戦の追従）

**Interfaces:**
- Consumes: `MatchHandle`、`MatchEvent`、`InputState.wheelOpen`、`ScoreBook.table()`、`GEARS[].name`
- Produces: `class Hud { constructor(root: HTMLElement, sim: MatchSim); update(): void; showWheel(open: boolean): void; dispose(): void }`、`showTitle(root: HTMLElement, onStart: () => void): void`、`showPause(root: HTMLElement, onResume: () => void, onQuit: () => void): void`、`showResult(root: HTMLElement, result: MatchResult, onRetry: () => void, onTitle: () => void): void`

画面の文字（このとおりに表示する）:
- タイトル: 見出し「部隊ランク戦（仮）」、ボタン「試合開始」、操作説明（「WASD 移動 / Space ジャンプ / Shift ダッシュ / 左クリック 右手 / 右クリック 左手 / E・Q 切り替え / C 指示 / Esc 一時停止」）
- HUD:
  - コアゲージ:「コア 87/120」
  - 部位の状態: 人型の図で、失った部位を灰色にする
  - 手:「右手: ブレード」「左手: シールド」、各手の4枠（切り替え中は点滅）
  - 残り時間:「残り 09:41」
  - 得点表: 部隊名と合計点
  - 撃破の通知:「{隊員名} 強制帰還（{部隊名}に1点）」。得点が入らなかったときは「{隊員名} 強制帰還」
  - 仲間の状態: 名前・ゲージ・「脱落」の表示
  - 照準
- 指示ホイール:「集合」「ここへ移動」「あの敵を狙え」「自由行動」
- 自分の脱落後:「強制帰還しました ― 観戦中（Tabで切り替え）」。生きている仲間を、仲間が全滅したら生きている全員を、Tab で順に追う。
- 一時停止: 見出し「一時停止」、ボタン「再開」「タイトルへ」
- 結果: 見出し「試合終了（時間切れ）」「試合終了（残り1部隊）」「試合終了（全部隊脱落）」、表の列は「部隊 / 撃破 / 生存 / 合計」、ボタン「もう一度」「タイトルへ」
- 動作の速さの表示: F3 で FPS の表示を切り替える

- [ ] **Step 1: 失敗する E2E テストを書く**

```ts
// e2e/flow.spec.ts
test('title → start → HUD shows timer and core gauge', async ({ page }) => { await page.goto('/?seed=3&test=1'); await page.getByRole('button', { name: '試合開始' }).click(); await expect(page.getByText(/^残り \d{2}:\d{2}$/)).toBeVisible({ timeout: 60000 }); await expect(page.getByText(/^コア \d+\/120$/)).toBeVisible(); });
test('short match ends on time and shows the result table', async ({ page }) => { await page.goto('/?seed=3&autoplay=1&timeLimit=8&test=1'); await expect(page.getByText('試合終了（時間切れ）')).toBeVisible({ timeout: 90000 }); for (const h of ['部隊', '撃破', '生存', '合計']) await expect(page.getByRole('columnheader', { name: h })).toBeVisible(); await page.screenshot({ path: 'test-results/m1-result.png' }); });
test('losing focus pauses the match', async ({ page }) => { await page.goto('/?seed=3&autoplay=1&test=1'); await page.waitForFunction(() => (window as any).__game?.sim.time > 1, null, { timeout: 60000 }); await page.evaluate(() => window.dispatchEvent(new Event('blur'))); await expect(page.getByText('一時停止')).toBeVisible(); const t = await page.evaluate(() => (window as any).__game.sim.time); await page.waitForTimeout(1000); expect(await page.evaluate(() => (window as any).__game.sim.time)).toBe(t); });
test('player knocked out switches to spectating', async ({ page }) => { await page.goto('/?seed=3&autoplay=1&test=1'); await page.waitForFunction(() => (window as any).__game?.sim.time > 1, null, { timeout: 60000 }); await page.evaluate(() => { const g = (window as any).__game; const p = g.sim.player(); const red = g.sim.combatants.find((c: any) => c.team === 'red'); g.sim.combat.applyHitTo(p, red, { part: 'head', vitalCore: false, damage: 1, lethal: true, attackerId: red.id, attackerTeam: 'red' }, g.sim.time); }); await expect(page.getByText('強制帰還しました ― 観戦中（Tabで切り替え）')).toBeVisible({ timeout: 10000 }); });
```

- [ ] **Step 2: テストが失敗することを確かめる** — Run: `npm run e2e` / Expected: FAIL（flow.spec.ts）
- [ ] **Step 3: HUD・画面・観戦を実装する**（HTML/CSS をキャンバスの上に重ねる。日本語フォントは Noto Sans JP を Google Fonts から読み込み、読み込めなければ system-ui を使う）
- [ ] **Step 4: テストが通ることを確かめる** — Run: `npm run e2e` / Expected: PASS（smoke + flow の5件）。`test-results/m1-result.png` を目で確認する。
- [ ] **Step 5: コミット** — `git commit -m "Add HUD, title, pause, result and spectate screens"`

---

### Task 16: M1 の仕上げと、ユーザーに遊んでもらう準備

**Files:**
- Modify: `README.md`（起動方法と、M1 で遊べること・遊べないことを書く）
- Create: `docs/superpowers/plans/2026-12-18-m1-playtest-checklist.md`

- [ ] **Step 1: すべてのテストを流す**
  - Run: `npm test && npm run test:slow && npm run build && npm run e2e`
  - Expected: すべて PASS、build がエラーなく完了する
- [ ] **Step 2: 遊んで確かめる項目を書く**（`m1-playtest-checklist.md`）。ユーザーが自分のノートPCで確かめる項目:
  - F3 の FPS が試合中に 30 以上、できれば 60 か
  - 操作の手触り（移動・ジャンプ・ダッシュ・左右の手・切り替え）
  - 仲間が指示に従うか
  - 10分間の試合が退屈しないか
  - AI が強すぎ・弱すぎないか
  - 気になったところを書く欄
- [ ] **Step 3: README に起動方法を書く**
  - `npm install` → `npm run dev` → 表示された URL を Chrome で開く
- [ ] **Step 4: コミットしてプッシュする**
  - `git add README.md docs/superpowers/plans/2026-12-18-m1-playtest-checklist.md`
  - `git commit -m "Document how to run and playtest M1"`
  - `git push -u origin claude/lucid-knuth-c4riha`
