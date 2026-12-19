# 試遊1回目の調整（難易度とブレード） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enemy AI strength follows a difficulty chosen on the title screen (やさしい default), and a selected blade is always drawn in the hand.

**Architecture:** One `AiSkill` table per difficulty in `src/data/difficulty.ts`; `MatchSim` gives enemy squads the chosen table and the player's squad the ふつう table. `Brain` gains a spotting delay, a per-difficulty aim floor and a cap on enemies engaging the player (with a 3 s retaliation exception). The view layer adds the title choice (remembered in localStorage, overridable by `?difficulty=`) and blade meshes on the avatar's arm pivots.

**Tech Stack:** TypeScript, Babylon.js 9.40.0, Havok, recast-navigation 0.43.0, Vitest, Playwright 1.63 (`--trace off`).

**Spec:** `docs/superpowers/specs/2026-12-18-playtest1-tuning-design.md` (parent: `docs/superpowers/specs/2026-12-18-rank-battle-3d-design.md`)

## Global Constraints

- No names, characters, terms or designs from the source manga. The blade is a plain straight blade of light (white core, pale blue glow).
- All UI text in Japanese. Difficulty labels: やさしい / ふつう / つよい.
- Difficulty affects enemy squads only; the player's squad always uses ふつう.
- Table values (spec §4.1), per difficulty easy / normal / hard: aim error 9° / 6° / 4°; aim settle floor 0.8 / 0.6 / 0.35; reaction 0.9 / 0.6 / 0.35 s; spot time 0.8 / 0.4 / 0 s; field of view 90° / 110° / 120°; view distance 90 / 120 / 150 m; enemies engaging the player at once 1 / 2 / unlimited. hard = M1's AI exactly. hearRange 80, memorySec 10, thinkHz 10 on every level.
- An AI hit by the player within the last 3 s may engage the player regardless of the cap.
- Keeping the blade out costs no gauge; the blade hides while its hand is switching (0.3 s) or the arm is lost.
- Default difficulty やさしい; the last started difficulty is remembered; もう一度 keeps it.
- Never skip or disable tests; Playwright runs with `--trace off`.

## Review Focus

1. A capped AI whose only visible enemy is the player: it must not freeze or throw; it falls back to its non-combat modes (regroup, investigate, patrol).
2. Shield-absorbed hits from the player must count for the retaliation exception (both damage paths set the attacker).
3. localStorage that is missing or throws (sandboxed frames, privacy modes): the title still opens with やさしい.
4. Blades on AI avatars: hidden when the arm is lost or the member is out, disposed with the avatar.
5. The spotting timer resets when the enemy drops out of sight, and the reaction delay counts from the moment of spotting.

---

### Task 1: Difficulty tables, spotting delay and aim floor

**Files:**
- Create: `src/data/difficulty.ts`, `tests/core/difficulty.test.ts`
- Modify: `src/sim/ai/perception.ts`, `src/sim/ai/brain.ts`, `src/sim/match.ts` (import only), `tests/sim/helpers.ts`, `tests/sim/perception.test.ts`, `tests/sim/brain.test.ts`

**Interfaces:**
- Produces: `type Difficulty = 'easy' | 'normal' | 'hard'`; `DIFFICULTIES: readonly Difficulty[]` (in that order); `DIFFICULTY_LABEL: Record<Difficulty, string>`; `AI_SKILLS: Record<Difficulty, AiSkill>`; `parseDifficulty(s: string | null | undefined): Difficulty | null`.
- Produces: `interface AiSkill { aimErrorDeg; aimSettleFloor; reactionSec; spotSec; thinkHz; viewDistance; fovDeg; hearRange; memorySec; maxOnPlayer }` (all `number`; `maxOnPlayer` is `Infinity` for hard) in `perception.ts`. `AI_SKILL_NORMAL` is removed; callers use `AI_SKILLS.hard` where they meant M1's AI.
- Produces: `Brain.aimError: { yaw: number; pitch: number }` (read-only getter, radians), `Brain.spotted(id): boolean`.
- Produces (tests): `cityDuelAI(seed, dist, skill = AI_SKILLS.hard)`.

- [ ] **Step 1: Write the failing tests**

`tests/core/difficulty.test.ts`:
```ts
test('hard is M1's AI', () => {
  expect(AI_SKILLS.hard).toMatchObject({ aimErrorDeg: 4, aimSettleFloor: 0.35, reactionSec: 0.35, spotSec: 0, fovDeg: 120, viewDistance: 150, maxOnPlayer: Infinity, hearRange: 80, memorySec: 10, thinkHz: 10 });
});
test('easy and normal follow the spec table', () => {
  expect(AI_SKILLS.easy).toMatchObject({ aimErrorDeg: 9, aimSettleFloor: 0.8, reactionSec: 0.9, spotSec: 0.8, fovDeg: 90, viewDistance: 90, maxOnPlayer: 1 });
  expect(AI_SKILLS.normal).toMatchObject({ aimErrorDeg: 6, aimSettleFloor: 0.6, reactionSec: 0.6, spotSec: 0.4, fovDeg: 110, viewDistance: 120, maxOnPlayer: 2 });
});
test('labels and parsing', () => {
  expect(DIFFICULTIES).toEqual(['easy', 'normal', 'hard']);
  expect(DIFFICULTY_LABEL).toEqual({ easy: 'やさしい', normal: 'ふつう', hard: 'つよい' });
  expect(parseDifficulty('normal')).toBe('normal');
  expect(parseDifficulty('HARD')).toBeNull();
  expect(parseDifficulty(null)).toBeNull();
});
```
`tests/sim/brain.test.ts` (new tests; `cityDuelAI` gains the `skill` argument):
- `'does not engage before the spot time, then engages'`: `cityDuelAI(1, 15, AI_SKILLS.easy)`; `run(0.5)` → `brain.mode !== 'engage'`; `run(0.6)` (1.1 s total) → `brain.mode === 'engage'` and `brain.targetId === 'red-1'`.
- `'losing sight resets the spot timer'`: easy, `run(0.5)`; teleport the enemy 20 m behind the AI (outside its 90° view); `run(0.3)`; teleport it back; `run(0.5)` → not engaged; `run(0.5)` → engaged.
- `'easy aim stays wide after long tracking'`: easy, `run(1.5)`, then 40 × (`run(0.1)`, record `Math.abs(brain.aimError.yaw)`); every sample ≤ `9° × 1` in radians + 1e-9, and the largest > `0.35 × 9°` in radians (the M1 floor would never exceed it).

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/core/difficulty.test.ts tests/sim/brain.test.ts`
Expected: FAIL (module `src/data/difficulty` not found; `brain.aimError` undefined).

- [ ] **Step 3: Implement**

- `src/data/difficulty.ts` with the values above.
- `perception.ts`: the `AiSkill` interface; delete `AI_SKILL_NORMAL`; `canSee` unchanged.
- `brain.ts`:
  - Keep a `sightSince: Map<string, number>`. Each think, an enemy that `canSee` gets `sightSince` set on its first sighting. It joins `seen` only once `now - sightSince >= skill.spotSec`. One that cannot be seen is deleted from `sightSince`.
  - `firstSeen` (the reaction and aim-settle clock) is set when the enemy is spotted, not when it is first in view.
  - Replace the `AIM_SETTLED` constant with `skill.aimSettleFloor`.
  - Add the getters `aimError` and `spotted(id)` (whether the id is in `visible`).
- `match.ts`: `THINK_EVERY_TICKS` from `AI_SKILLS.normal.thinkHz`; brains keep `AI_SKILLS.hard` for now (Task 2 wires difficulty).
- `helpers.ts`, `perception.test.ts`: `AI_SKILL_NORMAL` → `AI_SKILLS.hard`.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run tests/core/difficulty.test.ts tests/sim/brain.test.ts tests/sim/perception.test.ts`
Expected: PASS.

- [ ] **Step 5: Full suite and commit**

Run: `npm run typecheck && npm test`
Expected: exit 0.
```bash
git add src/data/difficulty.ts src/sim/ai/perception.ts src/sim/ai/brain.ts src/sim/match.ts tests/core/difficulty.test.ts tests/sim/helpers.ts tests/sim/perception.test.ts tests/sim/brain.test.ts
git commit -m "Add per-difficulty AI tables with a spotting delay and aim floor"
```

### Task 2: Cap on enemies engaging the player, retaliation, and difficulty in the match

**Files:**
- Modify: `src/sim/combatant.ts`, `src/sim/combat.ts`, `src/sim/ai/brain.ts`, `src/sim/match.ts`, `src/view/boot.ts` (pass `difficulty`, temporarily `'easy'`), `tests/sim/helpers.ts`, `tests/sim/combat.test.ts`, `tests/sim/brain.test.ts`, `tests/sim/match.test.ts`

**Interfaces:**
- Consumes: `AI_SKILLS`, `Difficulty`, `AiSkill.maxOnPlayer` (Task 1).
- Produces: `Combatant.lastDamagedBy: string | null` (the attacker's id, set wherever `lastDamagedAt` is set).
- Produces: `BrainContext.playerId: string | null` and `BrainContext.attackersOn(targetId: string, except: Combatant): number` — the living AIs on teams other than the target's, in `engage` mode with that target, other than `except`.
- Produces: `MatchSetup.difficulty: Difficulty` (required); `MatchSim.skillOf(memberId: string): AiSkill | null`.
- Produces (tests): `makeMatch({ ..., difficulty?: Difficulty })` defaulting to `'hard'`; `crowdAroundPlayer(skill: AiSkill, count = 3)` returns `{ player, enemies, brains, run, time() }`: a motionless player `blue-1` at the origin of the flat world and `count` AIs from `red-1`, `green-1`, `yellow-1` 15 m away at 120° spacing, each facing the player, each brain given `playerId: 'blue-1'` and an `attackersOn` counted over these brains.

- [ ] **Step 1: Write the failing tests**

- `combat.test.ts` `'damage and shield blocks record the attacker'`: a direct hit sets `victim.lastDamagedBy` to the attacker's id; a hit absorbed by a shield sets the shield owner's `lastDamagedBy` to the attacker's id.
- `brain.test.ts`:
  - `'easy: at most one enemy engages the player'`: `crowdAroundPlayer(AI_SKILLS.easy)`, `run(3)`; count of brains with `mode === 'engage' && targetId === 'blue-1'` is ≤ 1, and is ≥ 1.
  - `'hard: no cap'`: same with `AI_SKILLS.hard`; count is 3.
  - `'a capped enemy hit by the player engages it'`: easy, `run(3)`. Take a brain not targeting the player and set its combatant's `lastDamagedBy = 'blue-1'` and `lastDamagedAt = time()`. `run(0.3)` → that brain targets `'blue-1'` in `engage`.
  - `'a capped enemy with only the player in sight keeps moving without errors'`: `crowdAroundPlayer(AI_SKILLS.easy, 2)` (each enemy's only enemy in sight is the player, besides the other one at 26 m). `run(3)` does not throw; exactly one brain engages the player; the other is not engaging the player.
- `match.test.ts` `'enemy squads use the chosen difficulty, the player's squad uses normal'`: `makeMatch({ seed: 1, player: 'blue-1', difficulty: 'easy' })`; `skillOf('red-1')` is `AI_SKILLS.easy`; `skillOf('blue-2')` is `AI_SKILLS.normal`; `skillOf('blue-1')` is `null`.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/sim/combat.test.ts tests/sim/brain.test.ts tests/sim/match.test.ts`
Expected: FAIL (`lastDamagedBy` undefined, `crowdAroundPlayer` / `skillOf` missing).

- [ ] **Step 3: Implement**

- `combatant.ts`: add the `lastDamagedBy` field.
- `combat.ts`: in both `hitShield` and `applyHitTo`, set `lastDamagedBy = attacker.id` next to `lastDamagedAt`.
- `brain.ts`: after building `seen`, drop `ctx.playerId` from it when all three hold:
  - `isFinite(skill.maxOnPlayer)`;
  - `ctx.attackersOn(playerId, me) >= skill.maxOnPlayer`;
  - not (`me.lastDamagedBy === playerId && now - me.lastDamagedAt <= RETALIATE_SEC`, where `RETALIATE_SEC` is 3).
- `match.ts`:
  - the brain skill is `AI_SKILLS.normal` for the player's team and `AI_SKILLS[setup.difficulty]` for every other team;
  - `playerId` is `setup.playerMemberId`;
  - `attackersOn` counts over `this.brains`;
  - add `skillOf`.
- `boot.ts`: pass `difficulty: 'easy'` until Task 3 adds the option.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run tests/sim/combat.test.ts tests/sim/brain.test.ts tests/sim/match.test.ts`
Expected: PASS.

- [ ] **Step 5: Full suite, slow match, commit**

Run: `npm run typecheck && npm test && npm run test:slow`
Expected: exit 0 (the slow full match keeps `'hard'` through `makeMatch`'s default).
```bash
git add src/sim/combatant.ts src/sim/combat.ts src/sim/ai/brain.ts src/sim/match.ts src/view/boot.ts tests/sim/helpers.ts tests/sim/combat.test.ts tests/sim/brain.test.ts tests/sim/match.test.ts
git commit -m "Cap enemies on the player by difficulty; enemy squads use the chosen difficulty"
```

### Task 3: Choosing the difficulty on the title screen

**Files:**
- Create: `src/view/settings.ts`, `tests/view/settings.test.ts`
- Modify: `src/view/params.ts`, `src/view/text.ts`, `src/view/screens.ts`, `src/view/hud.css`, `src/view/boot.ts`, `src/main.ts`, `tests/view/params.test.ts`, `e2e/flow.spec.ts`

**Interfaces:**
- Consumes: `Difficulty`, `DIFFICULTIES`, `DIFFICULTY_LABEL`, `parseDifficulty` (Task 1); `MatchSetup.difficulty` (Task 2).
- Produces: `LaunchParams.difficulty: Difficulty | null` (from `?difficulty=`).
- Produces: `DIFFICULTY_KEY = 'rankBattle.difficulty'`. Also `loadDifficulty(store: Pick<Storage, 'getItem'> | null): Difficulty | null` and `saveDifficulty(store: Pick<Storage, 'setItem'> | null, d: Difficulty): void`. Neither ever throws.
- Produces: `showTitle(root, difficulty: Difficulty, onStart: (d: Difficulty) => void)`. It renders a `role="group"` labelled `TEXT.difficulty` ('難易度'), with one button per difficulty that has `aria-pressed`, above 試合開始.
- Produces: `MatchOptions.difficulty: Difficulty`.

- [ ] **Step 1: Write the failing tests**

- `params.test.ts`: `?difficulty=hard` → `'hard'`; missing or `?difficulty=x` → `null`.
- `settings.test.ts`:
  - a `Map`-backed store round-trips `'normal'`;
  - an empty store gives `null`;
  - a store whose `getItem` and `setItem` throw gives `null`, and saving does not throw;
  - a `null` store gives `null`;
  - a stored junk value gives `null`.
- `e2e/flow.spec.ts` `'title: choose a difficulty, remembered, used by the match'`:
  - On `/?seed=3&test=1`, the button 'やさしい' has `aria-pressed="true"`.
  - Click 'つよい'. It becomes pressed, and 'やさしい' becomes unpressed.
  - Click 試合開始 and wait for `__game`. `__game.sim.setup.difficulty === 'hard'`.
  - Reload `/?seed=3&test=1`. 'つよい' is pressed.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/view/params.test.ts tests/view/settings.test.ts && npx playwright test e2e/flow.spec.ts --trace off`
Expected: FAIL (no `difficulty` in params, no settings module, no difficulty buttons).

- [ ] **Step 3: Implement**

- `main.ts`:
  - the starting choice is `params.difficulty ?? loadDifficulty(storage) ?? 'easy'`;
  - `storage` is `window.localStorage`, read inside try/catch, and `null` on failure;
  - on start, `saveDifficulty`, then `play(seed, d)`;
  - retry reuses `d`;
  - autoplay uses the starting choice.
- `boot.ts`: pass `opts.difficulty` to `MatchSim`.
- `hud.css`: a segmented row of three buttons in `.screen-difficulty`; the pressed one in the primary colour.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run tests/view/params.test.ts tests/view/settings.test.ts && npx playwright test e2e/flow.spec.ts --trace off`
Expected: PASS.

- [ ] **Step 5: Full suite and commit**

Run: `npm run typecheck && npm test`
Expected: exit 0.
```bash
git add src/view/settings.ts src/view/params.ts src/view/text.ts src/view/screens.ts src/view/hud.css src/view/boot.ts src/main.ts tests/view/settings.test.ts tests/view/params.test.ts e2e/flow.spec.ts
git commit -m "Choose the difficulty on the title screen and remember it"
```

### Task 4: The blade stays drawn in the hand

**Files:**
- Modify: `src/view/avatarView.ts`, `tests/view/avatarView.test.ts`

**Interfaces:**
- Consumes: `usableGear(hands, hand, body, now)` (`src/core/loadout.ts`), `GEARS.blade.cooldown`, `Combatant.hands`.
- Produces: `AvatarView.blades: Record<Hand, Mesh>` and `AvatarView.pivots: Record<LimbId, TransformNode>` (now public, read-only). Also `SWING_SEC = 0.25`.

- [ ] **Step 1: Write the failing tests** (in `avatarView.test.ts`; `TEST_MEMBER` holds a blade in the right hand's first slot and a shield in the left hand's)

- `'draws the blade in the hand that holds it'`: after `update()`, `blades.right.isEnabled()` is true and `blades.left.isEnabled()` is false.
- `'hides the blade while switching and with the arm lost'`:
  - Set `c.hands.right.switchingUntil = 0.3` and `setTime(0.1)`, then `update()`: the blade is hidden.
  - `setTime(0.4)`, then `update()`: it shows.
  - Set `armR` lost, then `update()`: it is hidden.
- `'a swing sweeps the arm across'`:
  - Set `c.hands.right.readyAt = 1 + GEARS.blade.cooldown`, as if swung at t = 1.
  - `setTime(1.02)`, then `update()`: `pivots.armR.rotation.y > 0`.
  - `setTime(1.22)`, then `update()`: `pivots.armR.rotation.y < 0`.
  - `setTime(2)`, then `update()`: `pivots.armR.rotation.y` is 0.
- `'blades fade with the figure'`: `setOpacity(0.4)` → `blades.right.visibility` ≈ 0.4.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/view/avatarView.test.ts`
Expected: FAIL (`blades` undefined).

- [ ] **Step 3: Implement**

- For each arm, a hand node at the end of the arm (`y = -0.64` under the pivot). The blade is a thin box about 0.9 m long under that node, continuing the arm line and tilted forward. Its material is an emissive `StandardMaterial` shared per scene (white core, pale blue glow, `disableLighting`). It gets no outline.
- `update()`: a hand shows its blade when `usableGear(...) === 'blade'`. A blade-holding arm keeps a fixed held-forward pose instead of the walking swing.
- Swing: the swing started at `readyAt - GEARS.blade.cooldown`. During the first `SWING_SEC` after that, the arm is raised forward and `rotation.y` sweeps from +1.2 to −1.2 (mirrored for the left hand). Outside the swing, `rotation.y` is 0.
- `setOpacity` includes the blades.
- The blades are children of the pivots, so `dispose()` already frees them.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run tests/view/avatarView.test.ts`
Expected: PASS.

- [ ] **Step 5: Look at it, full suite, commit**

Run `npm run build && npx playwright test e2e/smoke.spec.ts --trace off`. Open `test-results/m1-autoplay.png` and check that blades are visible in hands and read as blades.
Run: `npm run typecheck && npm test`
Expected: exit 0.
```bash
git add src/view/avatarView.ts tests/view/avatarView.test.ts
git commit -m "Keep a selected blade drawn in the hand and swing it"
```

### Task 5: Wrap-up

**Files:**
- Modify: `README.md` (difficulty choice and `?difficulty=`), `docs/superpowers/plans/2026-12-18-m1-playtest-checklist.md` (a difficulty and blade section)

- [ ] **Step 1: Whole verification**

Run: `npm run typecheck && npm test && npm run test:slow && npm run build && npm run e2e`
Expected: every command exit 0.

- [ ] **Step 2: Docs and commit**

```bash
git add README.md docs/superpowers/plans/2026-12-18-m1-playtest-checklist.md
git commit -m "Document difficulty and the drawn blade for the next playtest"
```

- [ ] **Step 3: Playtest build**

Build with `npx vite build --base=./` into the scratchpad. Add the page's `claude:search` meta to the built `index.html`. Republish the existing artifact (`a687ce73-088a-463b-9d8c-032ab9110189`) from those files, removing the old asset files.
