# 試遊2回目の調整（スローダガーとランスの見た目） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make a dagger throw and a lance thrust read at a glance, without changing any gear numbers or controls.

**Architecture:**
- The sim records what the view needs: when each hand last threw a dagger (`Combatant.thrownAt`), and whether a held press would throw on release (`CombatSystem.throwArmed`).
- The view changes how things are drawn:
  - `EffectsView` draws a flying dagger as a short blade.
  - `AvatarView` gives the dagger a wind-up, an overhand throw, and a short hide after the throw.
  - `AvatarView` gives the lance its own spear meshes, held forward, and a straight thrust.
  - The HUD adds 「投げ」 to the hand label.

**Tech Stack:** TypeScript, Babylon.js 9.40, Havok, Vitest (node), Playwright 1.63 (`--trace off`).

**Spec:** `docs/superpowers/specs/2026-12-20-playtest2-dagger-lance-design.md` (parent: `docs/superpowers/specs/2026-12-19-m2a-gears-training-design.md`)

## Global Constraints

- No gear number, range, cooldown, cost or control changes. The sniper rifle stays two-handed with right-click scope (user decision).
- All UI text in Japanese. No names, terms or designs from the source manga.
- Playtest-grade looks: simple primitives, glowing like the blade (`#d6f0ff`).

## Review Focus

1. **A dagger press while switching gear, or with no dagger left.** 「投げ」 and the wind-up must not show when release would not throw. → Task 1 test 'throwArmed is false with no dagger left, before 0.3 s, and after a switch away'.
2. **An AI throwing.** Its figure winds up and throws the same way, because the view reads the intent and sim state, not player input. → Task 4 tests use a bare Combatant (no input).
3. **A lance on a lost arm, while switching, and on out.** The spear hides, as the blade does. → Task 5 test 'the spear hides while switching, with the arm lost, and on out'.
4. **Fading and the cloak.** The spear and a thrown-dagger hide follow the figure's opacity like the blade. → Task 5 test 'the spear fades with the figure'.
5. **A slash right after a throw.** It plays the sideways slash, not the throw. → Task 4 test 'a slash after a throw sweeps sideways'.

---

### Task 1: Sim facts for the view

**Files:**
- Modify: `src/sim/combatant.ts`, `src/sim/combat.ts`
- Test: `tests/sim/melee.test.ts`

**Interfaces:**
- Produces:
  - `Combatant.thrownAt: Record<Hand, number>`. It starts as `{ right: -Infinity, left: -Infinity }`, and a throw sets it to the throw time.
  - `CombatSystem.throwArmed(c: Combatant, hand: Hand, now: number): boolean`. True when all of these hold:
    - the hand's usable gear is the throwing dagger;
    - the hand's use is held in `c.intent`;
    - the press began at least `holdSec` ago;
    - a dagger is ready;
    - the hand is off cooldown.

- [ ] Test 'a throw records thrownAt for that hand only': hold 0.4 s, release, then `t.A.thrownAt.right` is close to the release time, and `left` is `-Infinity`. A slash leaves it unchanged.
- [ ] Test 'throwArmed is false with no dagger left, before 0.3 s, and after a switch away':
  - After 0.2 s held: false.
  - After 0.35 s held: true.
  - After two throws (stock empty), held 0.4 s: false.
  - Holding with the dagger switched away: false.
- [ ] Run them and see them fail. Implement. Run them and see them pass. Run `npm test`. Commit.

### Task 2: 「投げ」 on the hand label

**Files:** `src/view/text.ts`, `src/view/hud.ts`. Test: `tests/view/text.test.ts`.

- [ ] Test: `handText('right', 'throwDagger', undefined, 2, undefined, true)` → `'右手: スローダガー 残り2 投げ'`. With `false` or the argument left out, there is no 「投げ」. Another gear never shows it.
- [ ] RED, then implement `handText(..., throwing?: boolean)`. The HUD passes `sim.combat.throwArmed(c, hand, now)`. GREEN, then commit.

### Task 3: A flying dagger is a blade, not a ball

**Files:** `src/view/effectsView.ts`. Test: `tests/view/effectsView.test.ts`.

**Interfaces:** Produces `EffectsView.shotLook(id): { kind: 'ball' | 'blade'; along: number }`. Here `along` is the dot product of the mesh's long axis with the flight direction: 1 means it points where it flies.

- [ ] Test 'a thrown dagger flies as a short blade pointing along its flight; a shot stays a ball':
  - A dagger projectile with velocity (0, 0, 60) gives `kind: 'blade'` and `along` close to 1.
  - A `straightShot` gives `kind: 'ball'`.
- [ ] RED. Implement: a box 0.08 × 0.45 × 0.02 in the blade glow, rotated each frame so that local y lies along the velocity. Dagger shots keep a short streak. GREEN, then commit.

### Task 4: The figure winds up and throws

**Files:** `src/view/avatarView.ts`, `src/view/boot.ts`. Test: `tests/view/avatarView.test.ts`.

**Interfaces:**
- Consumes `Combatant.thrownAt` from Task 1.
- `AvatarView` gets an optional 4th constructor argument `armed?: (hand: Hand) => boolean`. Boot passes `(h) => sim.combat.throwArmed(c, h, sim.time)` at both places that create avatars.
- Constants: `THROW_SEC = 0.25`, `DAGGER_HIDE_SEC = 0.3`, `WINDUP_PITCH ≈ -2.7` (arm up and back), `THROW_END_PITCH ≈ -1.0`.

- [ ] Test 'an armed dagger winds the arm up and back':
  - With `armed` returning true, `pivots.armR.rotation.x` is below -2.2.
  - When it returns false, the arm is in the hold pose (`> -1`).
- [ ] Test 'a throw swings the arm down forward and hides the dagger for 0.3 s':
  - Set `thrownAt.right = 1` and `readyAt = 1 + cooldown`.
  - At t = 1.05, `rotation.x` is below -2; at t = 1.2 it is between -1.6 and -0.8. In both cases `rotation.y` is 0, so there is no sideways sweep.
  - The blade is hidden at t = 1.1 and shown at t = 1.4.
- [ ] Test 'a slash after a throw sweeps sideways': `thrownAt.right = 0` and a slash at t = 2 (`readyAt = 2 + cooldown`). At t = 2.02, `rotation.y > 0`.
- [ ] RED. Implement in `poseBlades`, in this order:
  1. A throw within `THROW_SEC` plays the throw.
  2. Otherwise, an armed dagger shows the wind-up.
  3. Otherwise, a slash shows the sideways sweep.
  4. Otherwise, the hold pose.

  The blade is hidden while `now − thrownAt < DAGGER_HIDE_SEC`. GREEN, run `npm test`, then commit.

### Task 5: The lance is a spear and thrusts

**Files:** `src/view/avatarView.ts`. Test: `tests/view/avatarView.test.ts`.

**Interfaces:**
- Produces:
  - `AvatarView.spears: Record<Hand, TransformNode>`, a node holding a shaft (cylinder, diameter 0.05, 1.5 m) and a head (a 4-sided cone, 0.3 m), in the blade glow.
  - `spearTip(hand): Vec3`, the head's world tip, for tests.
- The blade box is no longer used for the lance (`MELEE_LEN` drops `lance`).
- Constants: `LANCE_HOLD_PITCH ≈ -0.5`, `LANCE_THRUST_PITCH ≈ -1.3`, `LANCE_PUSH = 0.5`.
  - The wrist keeps the spear level: `wrist.rotation.x = -π/2 − pivot.rotation.x`.
  - The spear sits 0.4 m behind the hand.

- [ ] Test 'a drawn lance is a level spear pointing forward, not the blade box'. The figure stands at yaw 0 and the feet are at the origin:
  - `blades.right` is disabled and `spears.right` is enabled.
  - The tip is more than 1 m ahead of the shoulder (z), and `|tip.y − 1.0| < 0.35`.
- [ ] Test 'a thrust pushes the spear straight forward and back, never sideways':
  - Thrust at t = 1 (`readyAt = 1 + lance cooldown`).
  - At t = 1.125 the tip's z is at least 0.3 m more than at rest, and `pivots.armR.rotation.y` is 0.
  - At t = 2 the tip is back to rest.
- [ ] Test 'the spear hides while switching, with the arm lost, and on out'. Test 'the spear fades with the figure' (opacity 0.4 gives visibility 0.4).
- [ ] Update the old test 'a drawn lance is longer than a blade, and a dagger shorter': the lance part now checks the spear's length (shaft plus head ≈ 1.8 m). Ledger this as a ruling.
- [ ] RED. Implement. GREEN, run `npm test`, then commit.

### Task 6: Wrap-up

- [ ] Screenshots at scale 1 in the training ground: an armed dagger (wind-up), a dagger in flight, a lance held, and a lance mid-thrust. Read each and fix what looks wrong.
- [ ] Checklist: in the 「ギアごと」 part of `docs/superpowers/plans/2026-12-18-m1-playtest-checklist.md`, add the wind-up, 「投げ」, the flying blade, and the spear look and thrust. Commit.
- [ ] Run `npm run typecheck && npm test && npm run test:slow && npm run build && npm run e2e`. Expected: every command exits 0, with port 4173 free.
- [ ] Playtest build:
  - Build with `--base=./` into the scratchpad.
  - Add the `claude:search` meta.
  - Check it under the strict-policy server.
  - Republish artifact `a687ce73-088a-463b-9d8c-032ab9110189` (mode `replace`).
- [ ] Final self-review of this plan's commits. Push to `claude/lucid-knuth-c4riha` (PR #4 is still open), and add a section about this round to the PR body.
