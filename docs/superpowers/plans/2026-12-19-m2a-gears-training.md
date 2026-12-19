# M2-1 ギアと訓練場 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the eight remaining gears (lance, throwing dagger, arc shot, blast shot, fast and heavy sniper rifles, wire, cloak), bullet splitting, squad loadout editing with presets, and a training ground. Players and AI use all of them, except the wire: only the player uses it.

**Architecture:**
- Gear numbers stay in `src/data/gears.ts`.
- Behaviour goes into the existing systems: `CombatSystem` for attacks, `SupportSystem` for shield, pad and cloak, and a new `WireSystem`.
- AI use goes into `decide.ts` (bands) and `brain.ts` (per-gear rules).
- The training ground is a `MatchSim` in `mode: 'training'`:
  - it uses its own small map and scripted dummies;
  - it has no AI and no end;
  - dummies respawn as fresh combatants and the view re-creates their avatars.
- The view adds a loadout screen and title buttons. Loadouts and presets go to localStorage, the same way difficulty is stored.

**Tech Stack:** TypeScript, Babylon.js 9.40.0, Havok (character controller, static colliders), recast-navigation 0.43.0, Vitest, Playwright 1.63 (`--trace off`).

**Spec:** `docs/superpowers/specs/2026-12-19-m2a-gears-training-design.md` (parent: `docs/superpowers/specs/2026-12-18-rank-battle-3d-design.md`)

## Global Constraints

**Content and text**
- No names, characters, terms or designs from the source manga. Gear names come from the parent spec §7.3: ランス, スローダガー, 曲射弾, 炸裂弾, 高速狙撃銃, 重狙撃銃, ワイヤー, 透明化.
- All UI text is in Japanese.

**Gear numbers (design §4)**

| Gear | Values |
|---|---|
| Lance | range 4 m, ±10°, damage 50, cooldown 0.9 s, lethal, slow to 40% for 0.6 s |
| Dagger slash | 1.8 m, damage 30, cooldown 0.35 s, not lethal |
| Dagger throw | after a hold of ≥ 0.3 s; stock 2, 3 s return each, 60 m/s, falls, 40 m, damage 25, cost 3 |
| Arc shot | 35 m/s, falls, 70 m of path, total 28, cost 6, cooldown 0.9 s |
| Blast shot | 50 m/s, 70 m, blast radius 4 m (half damage at the edge), total 30, cost 8, cooldown 1.1 s; shields do not stop blasts |

| Sniper rifle | Speed | Damage | Lethal | Cooldown | Cost | Notes |
|---|---|---|---|---|---|---|
| Standard | 400 m/s | 60 | yes | 1.5 s | 8 | |
| Fast | 1000 m/s | 35 | no | 0.8 s | 6 | |
| Heavy | 300 m/s | 90 | yes | 1.8 s | 14 | charge up to 1.0 s; under half a charge does half damage; pierces shields |

All three rifles are two-handed and scoped.

**Wire**
- Anchors within 40 m; second press within 5 s; length ≤ 40 m; the line between anchors must be clear.
- Cost 4. Three per owner; the oldest goes first. Removed when its owner goes out.
- Standing on it: sideways input is damped.
- Sliding: F within 1.5 m, 18 m/s toward the end faced; let go at the end, with F, or with jump.
- Anyone may stand on or slide along any wire. Wires do not block shots and are not on the navmesh. AI never uses wires.

**Cloak**
- A press toggles it. It drains 4 gauge/s and ends when the gauge falls below 10.
- An attack or a raised shield ends it. Switching that hand away or losing that arm ends it.
- Others see the cloaked member nearly invisible; the watched member sees themself half-visible.
- AI can only spot a cloaked enemy within 12 m, and spotting takes twice as long.

**Splitting**
- Shooters fire 1, 2, 4 or 8 pellets. The mouse wheel changes the count for both hands; the default is 4.
- The total damage stays the same. A single pellet gets ×1.2.
- A blast pellet's radius is 4 m × √(1/n).
- AI picks the count: below 15 m → 8, beyond 50 m → 1, against a shield → 1, otherwise 4.

**Training ground**
- Player blue-1 alone. Gauge refills every 5 s; the player never goes out.
- Dummies are still, moving, or shielding; one stands on a tower. None attacks. Each respawns 3 s after going out.
- No time limit. The pause menu offers 続ける / 装備編集 / タイトルへ.

**Loadouts**
- Each blue member has 4 + 4 slots and at least one gear, with no duplicate gear in one hand.
- 3 presets. Keys `rankBattle.squad` and `rankBattle.presets`. Storage code never throws.

**Process**
- Every M1 test stays green. Tests whose behaviour the design changes on purpose are updated in the task that changes them, never skipped. This covers sniper timing, which changes from instant to a fast round.
- Playwright always runs with `--trace off`.

## Review Focus

1. **A stored squad that is corrupt or from an older version** (unknown gear id, wrong shape, invalid by the rules) loads as `null`, and the default squad is used; the title still opens. → Task 2 test 'a stored squad with an unknown gear or bad shape loads as null'.
2. **A slide whose wire disappears, or whose slider goes out mid-slide.** The slider is released cleanly: no stuck controller and no error. → Task 11 tests 'the owner going out removes the wire and drops its slider' and 'a slider going out mid-slide leaves no slide behind'.
3. **A blast against a wall face.** The centre is pulled back from the struck surface, so a target in front of the wall is hit. A target behind the wall takes nothing. → Task 8 tests 'a blast on a wall face hurts a target in front of it' and 'a blast never reaches through a wall'.
4. **A cloak whose hand switches away or whose arm is lost ends.** The drain never takes the gauge to 0. → Task 10 tests 'switching the cloak hand away or losing the arm ends the cloak' and 'the cloak ends below 10 gauge and never drains to 0'.
5. **A training dummy that respawns while a round is flying at it.** Nothing throws, and the fresh dummy can be hit. Disposing the training ground frees the world, wires included. → Task 3 test 'a round in flight at a respawning dummy does not throw and can hit the fresh one'; Task 11 test 'dispose removes the wire colliders'.

---

### Task 1: Gear table for fourteen gears and loadout rules

**Files:**
- Modify: `src/data/gears.ts`, `src/core/loadout.ts`, `src/view/text.ts`, `src/sim/ai/brain.ts` (SPACING, FIRE_MAX entries)
- Test: `tests/core/gears.test.ts` (new), `tests/core/loadout.test.ts`

**Interfaces:**
- Produces:
  - `GearId` gains `'lance' | 'throwDagger' | 'arcShot' | 'blastShot' | 'fastSniper' | 'heavySniper' | 'wire' | 'cloak'`.
  - `GearDef.damage` is the **per-volley total** for shooters (straight 32, homing 24, arc 28, blast 30). The old `pellets` field is removed; the pellet count comes from the split in Task 5.
  - New `GearDef` fields default to 0/false in `BASE`: `gravity`, `blastRadius`, `pierceShield`, `chargeSec`, `slowSec`, `slowFactor`, `throwDamage`, `throwSpeed`, `throwRange`, `throwCost`, `stock`, `returnSec`, `holdSec`, `drainPerSec`, `minGauge`, `revealRange`, `maxLen`, `maxCount`, `pendingSec`, `slideSpeed`, `grabRange`.
  - `export const EDITABLE_GEARS: readonly GearId[]`: the 14 ids in display order (blade, lance, throwDagger, straightShot, homingShot, arcShot, blastShot, sniperRifle, fastSniper, heavySniper, shield, jumpPad, wire, cloak).
  - `export function validateLoadout(l: Loadout): string | null` in `src/core/loadout.ts`. It returns null when valid, otherwise a Japanese reason:
    - 'ギアを1つ以上入れてください'
    - '同じ手に同じギアは1つまでです'
    - '不明なギアがあります'
    - 4 slots per hand, otherwise '不明なギアがあります'.
  - `GEAR_BLURB: Record<GearId, string>` in `src/view/text.ts`, with the §7.3 one-liners. Wire adds 「（AIの仲間は使いません）」.

- [ ] **Step 1: Write the failing tests**

`tests/core/gears.test.ts`:
```ts
test('fourteen gears with the design values', () => {
  expect(EDITABLE_GEARS).toHaveLength(14);
  expect(GEARS.lance).toMatchObject({ kind: 'melee', range: 4, arcDeg: 20, damage: 50, cooldown: 0.9, lethal: true, slowSec: 0.6, slowFactor: 0.4 });
  expect(GEARS.throwDagger).toMatchObject({ kind: 'melee', range: 1.8, damage: 30, lethal: false, throwDamage: 25, throwSpeed: 60, throwRange: 40, throwCost: 3, stock: 2, returnSec: 3, holdSec: 0.3 });
  expect(GEARS.arcShot).toMatchObject({ kind: 'shooter', damage: 28, projectileSpeed: 35, range: 70, cost: 6, cooldown: 0.9 });
  expect(GEARS.arcShot.gravity).toBeGreaterThan(0);
  expect(GEARS.blastShot).toMatchObject({ kind: 'shooter', damage: 30, projectileSpeed: 50, range: 70, blastRadius: 4, cost: 8, cooldown: 1.1 });
  expect(GEARS.sniperRifle).toMatchObject({ projectileSpeed: 400, damage: 60, lethal: true });
  expect(GEARS.fastSniper).toMatchObject({ kind: 'sniper', twoHanded: true, projectileSpeed: 1000, damage: 35, lethal: false, cooldown: 0.8, cost: 6 });
  expect(GEARS.heavySniper).toMatchObject({ kind: 'sniper', twoHanded: true, projectileSpeed: 300, damage: 90, lethal: true, cooldown: 1.8, cost: 14, chargeSec: 1, pierceShield: true });
  expect(GEARS.wire).toMatchObject({ kind: 'support', cost: 4, range: 40, maxLen: 40, maxCount: 3, pendingSec: 5, slideSpeed: 18, grabRange: 1.5 });
  expect(GEARS.cloak).toMatchObject({ kind: 'support', drainPerSec: 4, minGauge: 10, revealRange: 12 });
  expect(GEARS.straightShot.damage).toBe(32);
  expect(GEARS.homingShot.damage).toBe(24);
});
```

Add to `tests/core/loadout.test.ts`:
- 'validateLoadout accepts a normal loadout and the same gear in both hands' → `null`
- 'validateLoadout refuses an empty loadout' → `'ギアを1つ以上入れてください'`
- 'validateLoadout refuses the same gear twice in one hand' → `'同じ手に同じギアは1つまでです'`
- 'validateLoadout refuses an unknown id or a hand without 4 slots' → `'不明なギアがあります'`

Update 'every gear in the table has sane values' so it covers every kind. Shooters must have damage > 0 and projectileSpeed > 0, and snipers projectileSpeed > 0.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/core/gears.test.ts tests/core/loadout.test.ts`
Expected: FAIL. Imports are missing, and the lance and other new gears are undefined.

- [ ] **Step 3: Implement**

1. Extend the table with the values above.
2. Make `spawnPellets` read the per-volley total: each of the 4 pellets gets `damage / 4`, so M1 numbers are unchanged until Task 5.
3. Add `SPACING` and `FIRE_MAX` entries for the new ids so `Record<GearId, …>` compiles. Final values:

| Gear | SPACING | FIRE_MAX |
|---|---|---|
| lance | [0,0] | 4.5 |
| throwDagger | [8,20] | 25 |
| arcShot | [20,50] | 70 |
| blastShot | [15,40] | 50 |
| fastSniper | [60,∞] | ∞ |
| heavySniper | [60,∞] | ∞ |
| wire | [25,50] | 0 |
| cloak | [25,50] | 0 |

4. Add `GEAR_BLURB` and `validateLoadout`.

- [ ] **Step 4: Run tests and typecheck**

Run: `npm run typecheck && npm test`
Expected: PASS; every M1 test is still green.

- [ ] **Step 5: Commit** — `git commit -m "Add the eight remaining gears to the table and loadout rules"`

---

### Task 2: Squad loadouts: defaults, enemy mixes, storage, into the match

**Files:**
- Modify: `src/data/teams.ts`, `src/view/settings.ts`, `src/view/boot.ts`, `src/main.ts`
- Test: `tests/core/teams.test.ts` (new), `tests/view/settings.test.ts`

**Interfaces:**
- Consumes: `validateLoadout`, `Loadout` (Task 1).
- Produces:
  - `export const DEFAULT_BLUE: Loadout[]`: the three current blue loadouts.
  - `export function squadTeams(blue: Loadout[]): TeamDef[]`: the four squads, with blue's loadouts replaced. `M1_TEAMS = squadTeams(DEFAULT_BLUE)`.
  - Enemy loadouts. Gauges are unchanged from M1; `|` separates the right hand from the left.

    | Member | Right | Left |
    |---|---|---|
    | red-1 | lance, straightShot | shield |
    | red-2 | blade, blastShot | shield, cloak |
    | red-3 | straightShot, homingShot | shield |
    | green-1 | heavySniper, straightShot | shield, jumpPad |
    | green-2 | fastSniper, arcShot | shield, jumpPad |
    | green-3 | blade, straightShot | shield, jumpPad |
    | yellow-1 | throwDagger, straightShot | shield, cloak |
    | yellow-2 | arcShot, homingShot | shield |
    | yellow-3 | sniperRifle, blastShot | shield |

  - In `settings.ts`:
    - `SQUAD_KEY = 'rankBattle.squad'` and `PRESETS_KEY = 'rankBattle.presets'`.
    - `loadSquad(store): Loadout[] | null`: exactly 3 loadouts, each with `validateLoadout === null`; anything else gives null.
    - `saveSquad(store, squad)`.
    - `loadPresets(store): (Loadout[] | null)[]`: always length 3.
    - `savePreset(store, index: 0|1|2, squad)`.
    - None of them throws.
  - `MatchOptions.blue: Loadout[]`. `startMatch` passes `squadTeams(opts.blue)`. `main.ts` holds `let squad = loadSquad(store) ?? DEFAULT_BLUE`.

- [ ] **Step 1: Write the failing tests**

`tests/core/teams.test.ts`:
- 'squadTeams puts the given loadouts on blue and keeps the enemies'
  - `squadTeams(x)[0].members.map(m => m.loadout)` equals `x`
  - the red/green/yellow loadouts equal the table above
- 'every enemy loadout is valid and every squad has a close-range gear'
  - `validateLoadout(m.loadout) === null` for all members
  - each squad holds at least one of blade, lance or throwDagger

`tests/view/settings.test.ts`:
- 'a saved squad loads back equal'
- 'a stored squad with an unknown gear or bad shape loads as null'
  - stored values: `'{"x":1}'`; a 2-member array; a member with `'laser'`; a member with no gear
- 'presets: three slots, empty ones null, a saved one loads back'
- 'blocked storage: load gives null, save does nothing, nothing throws'
  - the store's `getItem` and `setItem` throw

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/core/teams.test.ts tests/view/settings.test.ts`
Expected: FAIL; `squadTeams` and `loadSquad` are missing.

- [ ] **Step 3: Implement** the functions, the enemy loadouts, `MatchOptions.blue`, and the `main.ts` wiring. Retry and title keep the current `squad`.

- [ ] **Step 4: Run** `npm run typecheck && npm test && npm run test:slow`
Expected: PASS. The full AI match still ends; its scores differ from M1, and that is fine.

- [ ] **Step 5: Commit** — `git commit -m "Squad loadouts: defaults, enemy gear mixes, storage and presets"`

---

### Task 3: Training ground in the simulation

**Files:**
- Create: `src/sim/trainingMap.ts`, `src/data/training.ts`
- Modify: `src/sim/match.ts`
- Test: `tests/sim/training.test.ts` (new); `tests/sim/helpers.ts` (`makeTraining(loadout?)`)

**Interfaces:**
- Consumes: `squadTeams`/`DEFAULT_BLUE` (Task 2).
- Produces:
  - `MatchSetup.mode?: 'match' | 'training'` (default `'match'`). `MatchSim.plan` becomes `CityPlan | null` (null in training).
  - `src/data/training.ts`:
    - `export interface DummyDef { id: string; kind: 'still' | 'shield' | 'mover'; feet: Vec3; yaw: number; span?: number; speed?: number }`
    - `export const TRAINING_PLAYER: { feet: Vec3; yaw: number }`: feet (-30, 0, 0), facing +x.
    - `export const TRAINING_DUMMIES: DummyDef[]`, all facing the player:
      - range dummies (still): x = −20, 0, 30, 90 with z = −3, 3, −3, 3, i.e. 10, 30, 60 and 120 m away
      - shield dummy at (−15, 0, −15)
      - tower dummy (still) at (10, 8, −25), on an 8 m tower
      - movers at x = −5, z from 12 to 24, span 12: one at speed 0.43 (about 3 m/s), one at speed 1 (7 m/s, at x = 5)
    - `export function trainingTeams(player: Loadout): TeamDef[]`:
      - blue: `blue-1` only
      - red: the dummies, maxGauge 100, empty loadouts except the shield dummy (left `['shield']`)
  - `buildTrainingStatics(scene): CityStatics` with `halfSize: 130`:
    - an 80 × 80 m main floor centred at the origin
    - a range lane x 40…130, z −6…6, opening from the east wall
    - walls around both
    - the 8 m tower
    - boxes of height 3, 6, 10 and 14 m along z = 20…35, for wire, pad and arc-shot practice
  - In training:
    - no brains; `checkEnd` is skipped
    - shield dummies get `useLeft = true` every tick
    - movers get `moveX = ±speed`, flipping every `span / (speed·7)` s
    - the player's gauge is set to max every 5 s
    - a dummy that goes out is replaced 3 s later by `new Combatant(world, member, def.feet, rules)` at the same index; its id is cleared from `processedOuts`
  - `MatchEvent` gains `{ type: 'respawn'; old: Combatant; fresh: Combatant; time: number }`.

- [ ] **Step 1: Write the failing tests** (`tests/sim/training.test.ts`):
- 'training: the player and dummies stand at the layout, with no AI'
  - `sim.combatants.length === 1 + TRAINING_DUMMIES.length`
  - each dummy is within 0.5 m of its `feet`
  - `sim.skillOf('red-1') === null`
- 'training never ends, even past the time limit' → after `stepFor(sim, 700)`, `sim.result === null`
- 'a knocked-out dummy is back at its spot 3 s later as a fresh combatant, with a respawn event'
  - after `knockOut`, at 2.9 s the old dummy is still out
  - at 3.1 s, `combatants[i] !== old`, `!fresh.isOut`, and the event `type === 'respawn'`
- 'the shield dummy keeps its shield up' → `sim.support.shieldActive(shieldDummy, sim.time)` is true after 1 s
- 'movers walk back and forth across their span'
  - the x positions sampled over 8 s span at least 10 m
  - they stay within span + 1 m of the start
- 'the player's gauge is refilled every 5 s' → set gauge to 20; after 5.1 s it is `maxGauge`
- 'a round in flight at a respawning dummy does not throw and can hit the fresh one'
  - fire straightShot at the 10 m dummy, knock it out the same tick, run 3.5 s, fire again
  - no exception; the fresh dummy's gauge < 100

- [ ] **Step 2: Run** `npx vitest run tests/sim/training.test.ts` → FAIL (mode unknown).

- [ ] **Step 3: Implement** the files and the `MatchSim` training branch: statics choice in `create`, layout spawns instead of `pickSpawnPoints`, the per-tick scripts, refill, respawn and the event.

- [ ] **Step 4: Run** `npm run typecheck && npm test` → PASS.

- [ ] **Step 5: Commit** — `git commit -m "Training ground in the simulation: map, dummies, respawn, refill"`

---

### Task 4: Title buttons, loadout screen, training ground on screen

**Files:**
- Create: `src/view/loadoutScreen.ts`
- Modify: `src/view/screens.ts`, `src/view/hud.ts`, `src/view/boot.ts`, `src/main.ts`, `src/view/text.ts`, `src/view/hud.css`, `e2e/flow.spec.ts`
- Test: `tests/view/loadoutScreen.test.ts` (new, happy-dom like the other view tests), `e2e/flow.spec.ts`

**Interfaces:**
- Consumes: `validateLoadout`, `EDITABLE_GEARS`, `GEAR_BLURB`, the settings functions (Tasks 1–2), training mode and the respawn event (Task 3).
- Produces:
  - `showTitle(root, difficulty, onStart: (d) => void, more: { onTraining: (d) => void; onLoadout: (d) => void })`. The buttons are 試合開始, 訓練場 and 装備編集, in that order under the difficulty row.
  - `showLoadout(root, squad: Loadout[], presets: (Loadout[] | null)[], on: { save(squad): void; savePreset(i: number, squad): void; back(): void })`:
    - three columns 青-1 / 青-2 / 青-3, each with 右手 and 左手 rows of 4 slot buttons (`.loadout-slot`)
    - a slot click opens a list (`.loadout-pick`) of the 14 gears plus なし, each with its blurb
    - while the draft is invalid, the reason shows in `.loadout-error` and 決定 is disabled
    - プリセット1〜3, each with 保存 / 読み込み
    - 決定 calls `save` and then `back`; 戻る calls `back` and drops the draft
    - the note 「AIの仲間はワイヤーを使いません」
  - `showPause(root, onResume, onQuit, onLoadout?)`: the 装備編集 button appears when `onLoadout` is given.
  - `new Hud(ui, sim, { training?: boolean })`:
    - training hides the timer, scoreboard and teammate bars
    - it adds `.hud-lasthit`, showing the player's latest hit as `hitText(name, part, damage)`, e.g. 「赤-1 胴 30」
    - part names: 頭 / 胴 / 左腕 / 右腕 / 左脚 / 右脚
  - `MatchOptions.mode?: 'match' | 'training'`, `MatchOptions.onLoadout?: () => void`. On `respawn`, boot disposes the old `AvatarView` and creates one for `fresh`.
  - `main.ts` flows:
    - title → 訓練場 starts training
    - title → 装備編集 opens the loadout screen, and back returns to the title
    - training pause → 装備編集 opens the loadout screen; back restarts training with the new squad

- [ ] **Step 1: Write the failing tests**

`tests/view/loadoutScreen.test.ts`:
- 'three members with eight slots each, filled from the squad'
  - 24 `.loadout-slot`
  - 青-1's first right slot reads 'ブレード'
- 'picking a gear updates the draft and 決定 saves it'
  - click slot → pick 'ランス'
  - click 決定 → `save` was called with the lance in that slot, then `back`
- 'an empty member disables 決定 and shows the reason'
  - set all of 青-2's slots to なし
  - `.loadout-error` reads 'ギアを1つ以上入れてください'; 決定 is `disabled`
- 'preset 1: 保存 stores the draft, 読み込み brings it back' → `savePreset(0, draft)`; loading a given preset fills the slots
- '戻る discards changes' → `save` is not called

`e2e/flow.spec.ts`:
- 'title → 装備編集 → change 青-2 → 決定 → still there after reload'
- 'title → 訓練場: no timer, the last-hit line appears after shooting a dummy; Esc offers 装備編集'
  - use `?test=1`
  - fire via `window.__game.sim` intents or a mouse click after pointer lock

Update the existing title test for the new signature.

- [ ] **Step 2: Run** `npx vitest run tests/view/loadoutScreen.test.ts` → FAIL; then `npm run e2e` → the new tests FAIL.

- [ ] **Step 3: Implement** the screen, the title and pause buttons, the HUD training option, boot training mode and the respawn re-binding, the flows, and the CSS. The screen layout is the builder's call (spec §11).

- [ ] **Step 4: Run** `npm run typecheck && npm test && npm run build && npm run e2e` → PASS.

- [ ] **Step 5: Commit** — `git commit -m "Title buttons, loadout screen with presets, and the training ground on screen"`

---

### Task 5: Bullet splitting

**Files:**
- Create: `src/core/split.ts`
- Modify: `src/core/types.ts`, `src/sim/combatant.ts`, `src/sim/gearInput.ts`, `src/sim/combat.ts`, `src/sim/ai/decide.ts`, `src/sim/ai/brain.ts`, `src/view/input.ts`, `src/view/boot.ts`, `src/view/text.ts`, `src/view/hud.ts`
- Test: `tests/core/split.test.ts` (new), `tests/sim/combat.test.ts`, `tests/view/input.test.ts`, `tests/view/text.test.ts`, `tests/core/decide.test.ts`

**Interfaces:**
- Produces:
  - `export type SplitCount = 1 | 2 | 4 | 8; export const SPLITS: readonly SplitCount[]`
  - `Intent.split: SplitCount`, with `emptyIntent().split === 4`
  - `Combatant.split: SplitCount = 4`, set from the intent in `GearInput.process`
  - `split.ts`:
    - `pelletDamage(total, n) = n === 1 ? total * 1.2 : total / n`
    - `splitPattern(n, spreadDeg): [dYaw: number, dPitch: number][]` in radians:
      - 1 → centre
      - 2 → ±s/2 yaw
      - 4 → the M1 diamond (s right, left, up, down)
      - 8 → 8 points at 45° steps, radius 2s
    - `blastRadiusFor(r, n) = r * Math.sqrt(1 / n)`
  - `Projectile.damage: number` (per pellet, fixed at spawn); `resolveHit` uses the projectile's damage for projectiles.
  - `chooseSplit(dist: number, targetShielding: boolean): SplitCount` in `decide.ts`; the brain sets `it.split` in `engage`.
  - `InputState.wheel(deltaY: number)`: up (deltaY < 0) moves to the next larger count, down to the next smaller; clamped 1…8. `toIntent` returns the current split.
  - `handText(hand, gear, split?)` appends ` ×n` for shooters.

- [ ] **Step 1: Write the failing tests**
- split: 'pellet damage splits the total; a single pellet gets ×1.2' → `pelletDamage(32,1) ≈ 38.4`, `pelletDamage(32,8) === 4`
- split: 'patterns: 1 is the centre, 4 is the M1 diamond, 8 is wider than 4' → the largest angle for 8 is greater than for 4
- combat: 'straight shot split 1 at 5 m: one pellet of 38.4 on the torso' → gauge 100 → ≈ 61.6
- combat: 'split 8 at 5 m: up to eight pellets of 4' → damage ≤ 32, and > 0
- combat: 'homing split 2: both pellets chase the same target' → both projectiles have the same `targetId`
- input: 'the wheel moves the split 4 → 8 and stops; down goes to 1 and stops'
- text: '直進弾 with split 8 reads 直進弾 ×8; a blade shows no count'
- decide: 'chooseSplit: 8 below 15 m, 4 in between, 1 beyond 50 m, 1 against a shield'

- [ ] **Step 2: Run** the four files → FAIL.

- [ ] **Step 3: Implement.** In `boot.ts`, add a `wheel` listener on the canvas that calls `input.wheel(e.deltaY)` with `preventDefault`.

- [ ] **Step 4: Run** `npm run typecheck && npm test` → PASS. The M1 test 'straight shot at 5m: 4 pellets x 8' must still pass unchanged.

- [ ] **Step 5: Commit** — `git commit -m "Split shooter volleys into 1, 2, 4 or 8 pellets"`

---

### Task 6: Lance and throwing dagger

**Files:**
- Modify: `src/sim/combat.ts`, `src/sim/combatant.ts`, `src/sim/gearInput.ts`, `src/sim/ai/decide.ts`, `src/sim/ai/brain.ts`, `src/view/avatarView.ts`, `src/view/effectsView.ts`, `src/view/hud.ts`, `src/view/text.ts`
- Test: `tests/sim/melee.test.ts` (new), `tests/sim/brain.test.ts`, `tests/view/avatarView.test.ts`, `tests/core/decide.test.ts`

**Interfaces:**
- Consumes: `Projectile.damage` (Task 5).
- Produces:
  - `CombatSystem.handleUse(c, hand, pressed, held, now, all, released = false)`. `GearInput` passes `released` (true on the falling edge) for non-support gear.
  - Melee swings are generic: `PendingSwing { owner; gear; at }` and `resolveSwing(c, gear, now, all)` read `range` and `arcDeg` from the gear. Rays: 7 for arcs ≥ 60°, 3 for the lance.
  - Lance: a press thrusts and calls `c.slow(def.slowSec, def.slowFactor)`. `Combatant.slow(sec, factor)` scales run and dash speed until the time has passed. `step` counts it down, since step has no clock.
  - Dagger:
    - the press time is kept per hand
    - release before `holdSec` → slash, as a swing
    - release at or after `holdSec` → throw, if `daggersReady > 0` and the gauge pays `throwCost`
    - a throw spawns a projectile with gear `'throwDagger'`, `damage = throwDamage`, speed `throwSpeed`, `gravity` from the def, range `throwRange`
    - `CombatSystem.daggersReady(c, hand, now): number`: each thrown dagger is back `returnSec` after its throw
  - `Projectile.gravity: number` (m/s² down); `moveProjectile` applies `vel.y -= gravity·dt`.
  - `BANDS` in order: throwDagger d ≤ 1.8; blade d ≤ 3.5; lance 2 ≤ d ≤ 4.5; snipers d ≥ 40; throwDagger 4 ≤ d ≤ 25; straightShot d ≤ 90; homingShot d ≤ 80. Wire, cloak and arcShot are never picked by distance.
  - Brain firing patterns:
    - 'tap': press on alternate ticks
    - 'hold': hold `use` for `holdSec + 0.1` s, then release
    - a dagger beyond 1.8 m uses 'hold'
    - the lance uses melee spacing with a 3 m stand-off
  - Avatar:
    - a drawn lance uses the blade mesh scaled to 1.8 m
    - a drawn dagger uses it at 0.45 m
    - `avatar.bladeLength(hand)` is exposed for tests
  - HUD: the dagger shows `スローダガー 残り2`.

- [ ] **Step 1: Write the failing tests** (`tests/sim/melee.test.ts`, using `duel`):
- 'lance at 4 m: a chest-core thrust is a vital out; at 4.6 m nothing'
- 'the lance thrust is narrow: a target 25° off the aim at 3 m is not hit'
- 'after a thrust the lancer runs at 40% for 0.6 s' → distance over 0.5 s < 0.45 × normal; after 0.7 s, normal speed
- 'dagger: a short press slashes for 30, and a head slash is not an out' → torso 30; head: `!isOut`, gauge −60
- 'dagger: hold 0.4 s and release throws; hits at 20 m for 25 and costs 3'
- 'two throws empty the stock; one dagger is back after 3 s' → `daggersReady` 2 → 0 → 1 at 3.05 s
- 'a thrown dagger falls: aimed level at a 38 m target's head it hits lower' → the hit part is not head
- brain: 'AI with a lance closes in and thrusts at about 3 m'
- brain: 'AI with a dagger throws at 15 m, holding ≥ 0.3 s, and slashes at 1.5 m'
- decide: 'chooseGear: lance at 3 m, dagger at 1.5 m and 15 m, never the wire or cloak'
- avatar: 'a drawn lance is longer than a blade and a dagger shorter' → `bladeLength` 1.8 / 0.9 / 0.45

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement.** Effects: draw a thrown dagger as a small glowing box aligned with its velocity, and the lance thrust as the existing flash with gear `'lance'`.

- [ ] **Step 4: Run** `npm run typecheck && npm test` → PASS.

- [ ] **Step 5: Commit** — `git commit -m "Add the lance and the throwing dagger, for players and AI"`

---

### Task 7: Arc shot

**Files:**
- Create: `src/core/ballistics.ts`
- Modify: `src/sim/combat.ts`, `src/sim/ai/decide.ts`, `src/sim/ai/brain.ts`, `src/view/effectsView.ts`
- Test: `tests/core/ballistics.test.ts` (new), `tests/sim/combat.test.ts`, `tests/sim/brain.test.ts`

**Interfaces:**
- Consumes: `Projectile.gravity` (Task 6).
- Produces:
  - `ballisticPoints(from: Vec3, dir: Vec3, speed: number, gravity: number, maxTravel: number, step = 0.05): Vec3[]`: the path until `maxTravel` metres of path.
  - `launchPitch(from: Vec3, to: Vec3, speed: number, gravity: number, high = true): number | null`: the pitch of the high (lobbing) or low solution, or null when out of reach.
  - Arc pellets spawn with `gravity = GEARS.arcShot.gravity` (20). The 70 m limit counts path travelled (as now).
  - `Mode` gains `'lob'`. `Brain` keeps `lastSeenAt: Map<string, number>`. When `decide` returns `'investigate' | 'patrol' | 'seekTarget'`, the brain lobs if all of these hold:
    - its loadout has an affordable arcShot
    - an enemy was last seen ≤ 10 s ago, 10–60 m away
  - The `'lob'` mode:
    - targets that point for up to 3 s per sighting
    - switches to arcShot and aims with `launchPitch(high)`
    - fires on alternate ticks and uses split 4
  - The view draws `ballisticPoints` from the player's eye as a thin line, plus a ring where the path meets the ground. It shows only while the player's usable gear is arcShot.

- [ ] **Step 1: Write the failing tests**
- ballistics: 'launchPitch hits a level point 40 m away' → the simulated path passes within 1 m of the target
- ballistics: 'out of reach gives null' → 200 m at 35 m/s, g 20
- ballistics: 'ballisticPoints stops at maxTravel' → the summed segment length is ≤ maxTravel + step·speed
- combat: 'an arc shot lobbed over a 6 m wall hits a target behind it'
  - `duel({ dist: 30, A: ['arcShot'], wallAtZ: 20 })`
  - aim with `launchPitch`; B's gauge drops
- combat: 'a straight shot at the same target is stopped by the wall' (control)
- brain: 'AI lobs at an enemy it saw step behind a wall, and stops after 3 s'
  - the AI's mode is 'lob' and it fires
  - after 3.2 s it is no longer 'lob'

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run** `npm run typecheck && npm test` → PASS.

- [ ] **Step 5: Commit** — `git commit -m "Add the arc shot, its aim line, and AI lobbing at hidden enemies"`

---

### Task 8: Blast shot

**Files:**
- Modify: `src/sim/combat.ts`, `src/sim/ai/decide.ts`, `src/sim/ai/brain.ts`, `src/view/effectsView.ts`
- Test: `tests/sim/blast.test.ts` (new), `tests/sim/brain.test.ts`

**Interfaces:**
- Consumes: `Projectile.damage`, `blastRadiusFor` (Task 5).
- Produces:
  - A blast pellet explodes when it hits terrain, a body or a shield, or at its range end.
  - The centre is the impact point minus 0.15 m along the pellet's direction.
  - For every enemy of the shooter: `d = |centre − chest|`. If `d ≤ r` and `world.raycast(centre, chest)` is clear, it takes `damage·(1 − 0.5·d/r)` to the torso: not vital, not lethal, and not stopped by shields.
  - `r = blastRadiusFor(4, split)`.
  - `CombatSystem.blasts: { pos: Vec3; r: number; time: number }[]`, pruned after 0.4 s.
  - `chooseGear(slots, armOk, dist, prefer: GearId | null = null)`: `prefer` is tried first when the gear is held and 10 ≤ d ≤ 50.
  - The brain sets `prefer = 'blastShot'` when the target's shield is up (`support.shieldActive`). It does the same when a 2 m horizontal raycast from the target's chest in any of 4 directions hits a wall. The brain gets `shieldActive` through `BrainContext.shieldUp(c): boolean`.

- [ ] **Step 1: Write the failing tests**
- 'a split-1 blast on the target takes 30–36 off it' → split 1 at 10 m, aimed at the chest
- 'a raised shield does not stop the blast' → B shields facing A; B's gauge drops by at least 25 (the shield's own absorb cost excluded)
- 'a blast on a wall face hurts a target in front of it' → B stands 1 m in front of the wall, between A and the wall; A aims at the wall beside B
- 'a blast never reaches through a wall' → B stands 1 m behind the wall; A hits the wall's face; B is unharmed
- 'split 4 makes four blasts of radius 2 m' → `blasts.length === 4`, each `r ≈ 2`
- 'a blast never hurts the shooter or a teammate' → aim at the ground at your own feet with an ally beside you
- brain: 'AI picks the blast shot against a shielding target at 20 m'

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement.** Effects: an expanding, fading orange sphere per blast.

- [ ] **Step 4: Run** `npm run typecheck && npm test` → PASS.

- [ ] **Step 5: Commit** — `git commit -m "Add the blast shot: area damage that shields do not stop"`

---

### Task 9: Sniper rounds; fast and heavy rifles

**Files:**
- Modify: `src/sim/combat.ts`, `src/sim/ai/decide.ts`, `src/sim/ai/brain.ts`, `src/view/effectsView.ts`, `src/view/hud.ts`, `tests/sim/combat.test.ts`, `tests/sim/support.test.ts`
- Test: `tests/sim/sniper.test.ts` (new), `tests/sim/brain.test.ts`

**Interfaces:**
- Consumes: the `released` edge (Task 6).
- Produces:
  - All snipers fire one projectile at `projectileSpeed` with no gravity. The instant `fireSniper` ray and the sniper `Flash` are removed, and the view draws a 3 m tracer behind each sniper round.
  - Heavy rifle:
    - a press starts a charge if the gear is usable and off cooldown
    - release fires if the gauge pays `cost`, with charge `k = min(1, held / chargeSec)`
    - damage is `k < 0.5 ? 45 : 90`
    - `CombatSystem.chargeOf(c, hand, now): number` (0…1, 0 when not charging)
  - `firstHit(attacker, from, to, all, ignoreBlockers = false)`; heavy rounds pass `true`.
  - `BANDS`: fastSniper and heavySniper share the sniper band (d ≥ 40).
  - Brain: with a heavy rifle it holds `use` for 1.1 s before releasing. It does so only when the target moved under 1 m in the last 0.5 s, or faces more than 60° away from it; otherwise it releases at 0.6 s (half damage).
  - HUD: 重狙撃銃 shows the charge as `溜め 70%` while charging.

- [ ] **Step 1: Write the failing tests** (`tests/sim/sniper.test.ts`):
- 'a standard round takes about 0.25 s to cross 100 m' → after a head shot, not out at 0.15 s; `'vital'` at 0.35 s
- 'a fast round crosses 100 m in about 0.1 s; a head hit is not an out and costs 70' → after 0.15 s, gauge 100 → 30
- 'heavy rifle: hold 1 s, release: a head hit through a raised shield is a vital out' → B shields; the shield does not absorb
- 'heavy rifle released at 0.3 s does half damage (45) on the torso'
- 'chargeOf rises while held and is 0 after release'
- brain: 'AI with a heavy rifle charges about 1 s before firing at a still target'

Update the M1 tests that assumed instant sniper hits: 'sniper headshot at 100m is a vital out' and 'shield stops a sniper headshot and costs gauge instead'. Their run time becomes 0.4 s. The assertions are unchanged.

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run** `npm run typecheck && npm test && npm run test:slow` → PASS.

- [ ] **Step 5: Commit** — `git commit -m "Snipers fire fast rounds; add the fast and heavy rifles"`

---

### Task 10: Cloak

**Files:**
- Modify: `src/sim/combatant.ts`, `src/sim/support.ts`, `src/sim/combat.ts`, `src/sim/ai/perception.ts`, `src/sim/ai/brain.ts`, `src/view/avatarView.ts`, `src/view/boot.ts`, `src/view/hud.ts`
- Test: `tests/sim/cloak.test.ts` (new), `tests/sim/perception.test.ts`, `tests/sim/brain.test.ts`, `tests/view/avatarView.test.ts`

**Interfaces:**
- Produces:
  - `Combatant.cloaked: boolean`, plus the hand that holds the cloak.
  - `SupportSystem`:
    - a press with cloak usable toggles it
    - `tick` drains `drainPerSec·dt` via the gauge directly, but never below `minGauge`
    - the cloak ends when any of these happens:
      - the gauge falls below `minGauge`
      - that hand's usable gear is no longer cloak (switch, lost arm)
      - a shield is held
      - the member is out
  - `CombatSystem.handleUse` ends the cloak whenever an attack fires.
  - `lockTarget` skips cloaked targets farther than `revealRange`.
  - `canSee(world, a, b, skill)`: for a cloaked `b`, the view distance is `min(skill.viewDistance, GEARS.cloak.revealRange)`.
  - Brain:
    - the spot time for a cloaked enemy is `2·skill.spotSec`, at least 0.3 s
    - in `seekTarget` or `investigate`, with gauge ratio ≥ 0.5 and an uncloaked cloak in the loadout, it switches to the cloak and presses once
    - `engage` switches away, which ends the cloak
  - `AvatarView.setCloakView(watched: boolean)`:
    - a cloaked figure is drawn at visibility 0.12 without outlines, or 0.5 for the watched member
    - this overrides the camera fade only downward
  - HUD: 「透明化中」 while cloaked.

- [ ] **Step 1: Write the failing tests**
- 'presses toggle the cloak, and it drains 4 per second' → gauge 100; after 2 s cloaked, 92 ± 0.2
- 'the cloak ends below 10 gauge and never drains to 0' → start at 12; after 2 s it is uncloaked and the gauge ≥ 9.9
- 'firing an attack gear ends the cloak'
- 'raising a shield ends the cloak'
- 'switching the cloak hand away or losing the arm ends the cloak'
- 'homing shots do not lock a cloaked target beyond 12 m'
- perception: 'a cloaked enemy is unseen at 20 m and seen at 10 m'
- brain: 'spotting a cloaked enemy at 10 m takes twice the spot time' → easy skill: 0.8 s → not spotted at 1.2 s, spotted by 1.8 s
- brain: 'AI cloaks while seeking a target above half gauge; attacking ends it'
- avatar: 'a cloaked member is nearly invisible to others and half-visible when watched' → visibility 0.12 / 0.5

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement.** Boot calls `setCloakView(av === watchedAvatar)` each frame.

- [ ] **Step 4: Run** `npm run typecheck && npm test` → PASS.

- [ ] **Step 5: Commit** — `git commit -m "Add the cloak: toggled, draining, broken by attacks, hard for AI to spot"`

---

### Task 11: Wire

**Files:**
- Create: `src/sim/wires.ts`
- Modify: `src/sim/world.ts`, `src/sim/combatant.ts`, `src/core/types.ts`, `src/sim/gearInput.ts`, `src/sim/match.ts`, `src/view/input.ts`, `src/view/effectsView.ts`, `src/view/hud.ts`, `src/view/text.ts`
- Test: `tests/sim/wires.test.ts` (new), `tests/view/input.test.ts`; `tests/sim/helpers.ts` (`wireWorld()`: a flat floor with two 10 m towers 30 m apart, plus a wall between two other points)

**Interfaces:**
- Produces:
  - `LAYER_WIRE = 4` in `world.ts`.
    - Characters collide with `LAYER_STATIC | LAYER_WIRE`.
    - World raycasts stay `STATIC_ONLY`, so wires block neither shots nor sight.
  - `Intent.grab: boolean`. `InputState` sets it for one frame when F is pressed.
  - `export interface Wire { id: number; ownerId: string; team: TeamId; a: Vec3; b: Vec3 }`
  - `export class WireSystem`:
    - Members: `wires: Wire[]`, `pending(c): Vec3 | null`, `handleUse(c, hand, pressed, now)`, `grab(c)`, `tick(dt, now, all)`, `removeOwnedBy(id)`, `sliding(c): boolean`, `dispose()`.
    - First press: raycast from the eye along the aim for 40 m; the hit point becomes the pending anchor. With no hit, nothing happens.
    - Second press within 5 s:
      - it needs `|a−b| ≤ 40` and a clear raycast between the anchors pulled 0.3 m toward each other
      - it pays 4 and creates the wire, a box collider 0.5 m wide and 0.2 m tall on `LAYER_WIRE`
      - a 4th wire of the same owner removes the oldest
      - a refused wire emits `{ type: 'wireRefused', c }` through a listener the HUD uses
  - Combatant:
    - `wireAssist: Vec3 | null`. While set, `step` keeps the along-wire part of the wanted velocity and multiplies the sideways part by 0.3.
    - `attach(feet: Vec3)`: places the controller each tick with velocity zero.
    - `detach(vel: Vec3)`: resumes physics and sets the velocity as if airborne.
  - Standing: in `tick`, a grounded combatant within 0.6 m horizontally of a wire, with feet within 0.3 m of its top, gets `wireAssist = horizontal unit direction`. Everyone else gets null.
  - Sliding:
    - `grab(c)` takes the nearest wire whose segment is within 1.5 m of `feet + (0, 1.8, 0)`
    - it slides toward the end that `forward(yaw)` points to, at 18 m/s, with feet at `point − (0, 1.9, 0)`
    - at an end it detaches with `0.5·18` m/s along the wire
    - `grab` again or jump also detaches
    - when the wire is removed, or the slider goes out, the slide record is dropped and the slider detached (if still in)
  - `MatchSim` creates `wires`, routes the wire gear to it in `GearInput` (support), calls `grab` on `intent.grab`, ticks it, calls `removeOwnedBy` on outs and disposes it in `dispose`.
  - The view draws each wire as a thin bright line (cylinder) and a small marker at a pending anchor. The HUD shows 「ワイヤー: 1点目」 while pending.

- [ ] **Step 1: Write the failing tests** (`tests/sim/wires.test.ts`):
- 'two presses on two towers string a wire; it costs 4 on the second press'
- 'a wire through a wall is refused, and so is one longer than 40 m' → `wires.length === 0`; no gauge spent
- 'the first anchor lapses after 5 s' → `pending(c) === null` at 5.1 s
- 'a fourth wire removes the owner's oldest' → ids are kept in order; length is 3
- 'a combatant dropped onto a wire stands on it' → after 1 s, feet.y ≥ wire top − 0.3 (the ground is 10 m below)
- 'sideways input on a wire is damped' → lateral drift over 0.5 s < 30% of the along-wire distance with the same input
- 'F near a wire slides toward the end faced at 18 m/s and lets go at the end' → about 9 m after 0.5 s; detached past the end
- 'jump lets go mid-slide'
- 'the owner going out removes the wire and drops its slider'
- 'a slider going out mid-slide leaves no slide behind' → `sliding(c) === false`; tick does not throw
- 'shots and sight pass through wires' → `world.raycast` across the wire `hit === false`
- 'dispose removes the wire colliders' → no throw; the physics bodies count is back to before
- input: 'F sets grab for one frame'

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement.**
  - If the Havok character controller does not honour `filterCollideMask` for `LAYER_WIRE`, fall back. Keep the wire collider on `LAYER_STATIC` and exclude wires from `world.raycast` by checking the hit body against the wire set; ledger it as a ruling.
  - If a 0.5 m box is too thin for the capsule to stand on reliably, widen it to 0.8 m and keep the 0.3 sideways damping; ledger it as a ruling.

- [ ] **Step 4: Run** `npm run typecheck && npm test` → PASS.

- [ ] **Step 5: Commit** — `git commit -m "Add the wire: string it between two points, stand on it, slide along it"`

---

### Task 12: Wrap-up

**Files:**
- Modify: `README.md` (new gears, splitting, F and wheel controls, training ground, loadout screen), `docs/superpowers/plans/2026-12-18-m1-playtest-checklist.md` (a section per new gear, splitting, training ground, loadout screen)

- [ ] **Step 1: Whole verification**

Run: `npm run typecheck && npm test && npm run test:slow && npm run build && npm run e2e`
Expected: every command exits 0.

- [ ] **Step 2: Look at it.** Take screenshots (scale 1, for checking) of these, read each one, and fix what is visibly wrong:
  - the title
  - the loadout screen
  - the training ground with a dummy hit
  - a wire strung between boxes
  - an arc-shot aim line
  - a blast

- [ ] **Step 3: Docs and commit**

```bash
git add README.md docs/superpowers/plans/2026-12-18-m1-playtest-checklist.md
git commit -m "Document the new gears, splitting, the training ground and loadouts"
```

- [ ] **Step 4: Playtest build.**
  - Build with `npx vite build --base=./` into the scratchpad.
  - Add the `claude:search` meta to the built `index.html`, rewritten to mention the training ground and new gears.
  - Check it under the strict-policy local server: no page or console errors.
  - Republish artifact `a687ce73-088a-463b-9d8c-032ab9110189` from those files with mode `replace`.
