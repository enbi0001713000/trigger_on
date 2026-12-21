# 試遊3回目: 十字に向けて撃つ・曲射弾のねらい方 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The player's attacks go where the crosshair points, and the arc shot lands on the crosshair point with an arc picked for it.

**Architecture:** The player's intent carries `viewOffset` (camera position minus eye). When it is set, the sim finds the crosshair point (first enemy body, shield or terrain along the view line) and aims each attack from its origin at that point; the arc shot solves its launch pitch to land there. AI intents have no `viewOffset` and keep today's behaviour exactly. The view computes the offset from the shoulder camera and draws the arc guide with the same solve.

**Tech Stack:** TypeScript, Babylon.js 9, Havok, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-20-playtest3-crosshair-aim-design.md`

## Global Constraints

- All user-facing text is Japanese. No names, terms or designs from the source manga.
- Camera placement (`SHOULDER = { right: 0.6, up: 1.9, back: 3.2 }`), the crosshair and attack origins (eye; shoulder for swings) do not change.
- Without `viewOffset` every attack flies exactly as before (AI, existing tests).
- Crosshair reach `AIM_REACH = 400` m. Arc "arrived" tolerance 0.75 m. Out-of-reach arc pitch π/4.
- Full check: `npm run typecheck && npm test && npm run test:slow && npm run build && npm run e2e` (port 4173 free).

## Review Focus

1. An enemy standing between the camera and the player is under the crosshair: it must not pull shots backward (the view line starts at the eye's depth). Test in Task 1.
2. Crosshair on the sky: straight shots fly along the view line; the arc shot goes out at 45° (Task 1 and Task 2 tests).
3. Crosshair on a teammate: passes through to what is behind (firstHit already skips the team) — Task 1 test.
4. Crosshair on an enemy hugging the player (under 1 m): the swing still turns toward it, no NaN (Task 1 test).
5. Scoped sniper: `viewOffset` is zero, so the round flies along the scope line as before (Task 3 test).

---

### Task 1: Attacks aim at the crosshair point

**Files:**
- Modify: `src/core/types.ts` (Intent: `viewOffset?: Vec3`)
- Modify: `src/sim/combat.ts`
- Modify: `tests/sim/helpers.ts` (Duel: `crosshairAt(point: Vec3)`)
- Test: `tests/sim/crosshair.test.ts` (new)

**Interfaces:**
- Produces: `Intent.viewOffset?: Vec3` — the view line's start relative to the eye, player only.
- Produces: `CombatSystem.aimPoint(c: Combatant, all: Combatant[]): Vec3` — the crosshair point (view line from the eye's depth, first enemy body/blocker/terrain within `AIM_REACH`, else the far end).
- Produces: `CombatSystem.launchAim(c: Combatant, gear: GearId, from: Vec3, all: Combatant[]): { yaw: number; pitch: number }` — without `viewOffset` returns `{ yaw: c.yaw, pitch: c.pitch }`; with it, toward `aimPoint`; for a projectile with gravity (the thrown dagger) the low `launchPitch` to the point (falls back to the straight pitch when null). Task 2 adds the arc shot branch.
- Produces (test helper): `Duel.crosshairAt(point)` — sets A's yaw, pitch and `viewOffset` as the open-ground shoulder camera would to put the crosshair on `point` (iterate camera position ↔ angles 6 times).

- [ ] **Step 1: Write the failing tests** in `tests/sim/crosshair.test.ts`:
  - `a straight shot hits the chest the crosshair is on` — duel dist 10, A `['straightShot']`; `crosshairAt(B chest)`; press right, run 1 → B gauge below max.
  - `a dagger thrown from the left hand hits the chest the crosshair is on, 25 m away` — duel dist 25, ALeft `['throwDagger']`; crosshairAt chest; hold left 0.4 s, release, run 1 → B damaged.
  - `a blade swing hits what the crosshair is on` and `a lance thrust hits what the crosshair is on` — dist 1.8 (blade) / 3.5 (lance); crosshairAt chest; press, run 0.5 → damaged.
  - `without a view offset a shot flies along yaw and pitch as before` — dist 10, `aimAt(B, 1.3)` and no offset; the projectile's velocity direction equals `forward(yaw, pitch)` (each component within 1e-6).
  - `an enemy between the camera and the player does not pull the shot backward` — B at z = −1.5 behind A while A faces +z with an offset; `aimPoint(A, all).z` > A.eye.z.
  - `the crosshair passes a teammate to the enemy behind` — duel dist 10 with `allyBetween`; aimPoint within 0.3 m of B's chest depth.
  - `on the sky the crosshair point is the far end of the view line` — pitch 0.5 rad up; distance from A.eye ≈ 400 (±4).
  - `an enemy hugging the player still gets a finite swing` — dist 0.6, crosshairAt chest, blade press → no NaN in the flash, B damaged.

- [ ] **Step 2: Run** `npx vitest run tests/sim/crosshair.test.ts` — Expected: the four hit tests and the aimPoint tests FAIL (shots pass ~0.45 m left; `aimPoint` is not a function); the "as before" test passes.

- [ ] **Step 3: Implement** in `src/sim/combat.ts`: `aimPoint`, `launchAim` (public, above), and use them: `spawnPellets` (centre for pellet offsets, and the lock cone's aim), `spawnRound`, the dagger throw (`handleDagger` gains `all`), and `resolveSwing` (with `viewOffset`: centre = `yawPitchOf(aimPoint − shoulder)`; without: the current `eye + forward·range` point). Guard: a crosshair point within 1e-3 m of the origin falls back to `{c.yaw, c.pitch}`.

- [ ] **Step 4: Run** `npx vitest run tests/sim/crosshair.test.ts` then `npm test` — Expected: all pass.

- [ ] **Step 5: Commit** — `git commit -m "Aim the player's attacks at what the crosshair is on"`

### Task 2: The arc shot picks its arc

**Files:**
- Create: `src/sim/aim.ts`
- Modify: `src/sim/combat.ts` (`launchAim` arc branch)
- Test: `tests/sim/crosshair.test.ts`

**Interfaces:**
- Consumes: `launchPitch`, `ballisticPoints` from `src/core/ballistics.ts`; `World.raycast`.
- Produces: `arcPitch(world: World, from: Vec3, to: Vec3, speed: number, gravity: number, range: number): number` — low pitch if its path is clear, else high if reachable and clear, else low; π/4 when the low solution is null. A path is clear when no terrain hit comes before it reaches the target's horizontal distance less 0.75 m, and it gets there within `range` of path.
- Produces: `launchAim(c, 'arcShot', …)` with `viewOffset` → `{ yaw toward aimPoint, pitch: arcPitch(...) }`.

- [ ] **Step 1: Write the failing tests:**
  - `arcPitch takes the low arc over open ground` — flat duel; from A.eye to a ground point 20 m ahead → equals `launchPitch(..., false)` (1e-9).
  - `arcPitch takes the high arc when a wall is in the way` — duel with `wallAtZ: 20`; to a point on the ground at z = 26 → equals `launchPitch(..., true)`.
  - `arcPitch goes out at 45° when the point is out of reach` — to a point 200 m away → π/4.
  - `an arc shot hits the chest the crosshair is on, 20 m away, with the view kept level` — duel dist 20, A `['arcShot']`; crosshairAt chest; |A.intent.pitch| < 0.1; press, run 2 → B damaged.
- [ ] **Step 2: Run** `npx vitest run tests/sim/crosshair.test.ts` — Expected: the new tests FAIL (`arcPitch` missing; the arc shot falls short).
- [ ] **Step 3: Implement** `src/sim/aim.ts` and the `launchAim` branch.
- [ ] **Step 4: Run** the file, then `npm test` — Expected: all pass (the AI lob tests and the existing arc test unchanged).
- [ ] **Step 5: Commit** — `git commit -m "The arc shot lands on the crosshair point, low when clear, high over cover"`

### Task 3: The view sends the camera offset and draws the arc it will fly

**Files:**
- Modify: `src/view/camera.ts` (`viewOffset(c, yaw, pitch, scoped): Vec3`; `shoulder()` reuses the same placement)
- Modify: `src/view/boot.ts` (set `intent.viewOffset` before `setPlayerIntent`)
- Modify: `src/view/effectsView.ts` (`updateAim` uses `sim.combat.launchAim(c, 'arcShot', c.eye, sim.combatants)`)
- Test: `tests/view/camera.test.ts`, `tests/view/effectsView.test.ts`

- [ ] **Step 1: Write the failing tests:**
  - camera: `the view offset is the camera position less the eye` (open ground: equals `follow` position − eye, 1e-6); `it is pulled in by a wall like the camera`; `it is zero when scoped`.
  - effects: `with a view offset the arc guide lands where the crosshair points` — training sim, arc shot drawn, player looking level at the ground 15 m ahead with an offset from the camera → `aimLanding()` within 1 m of the crosshair point (`sim.combat.aimPoint`).
- [ ] **Step 2: Run** `npx vitest run tests/view/camera.test.ts tests/view/effectsView.test.ts` — Expected: FAIL (`viewOffset` not a function; landing far from the point).
- [ ] **Step 3: Implement** the three changes. Boot: `const intent = input.toIntent(clock()); intent.viewOffset = camera.viewOffset(player, intent.yaw, intent.pitch, input.scoped);`
- [ ] **Step 4: Run** the files, then `npm test` — Expected: all pass.
- [ ] **Step 5: Commit** — `git commit -m "Send the shoulder camera's offset with the player's intent; draw the arc it will fly"`

### Task 4: Wrap-up

**Files:** `README.md` (controls/gear notes), `docs/superpowers/plans/2026-12-18-m1-playtest-checklist.md` (crosshair checks), design doc (as-built notes if any).

- [ ] **Step 1:** Update README and the checklist: attacks go to the crosshair; the arc shot lands on the crosshair point (low arc when clear, high over cover).
- [ ] **Step 2:** Run the full check — Expected: exit 0.
- [ ] **Step 3:** Staged screenshots in the training ground: crosshair on a dummy with a straight shot, a left-hand dagger and the arc guide ring at the crosshair. Look at each.
- [ ] **Step 4:** Build the playtest page under the strict policy, check it loads with no errors, update the artifact.
- [ ] **Step 5:** Commit, push `claude/lucid-knuth-c4riha`, open a new draft PR (PR #4 is merged).
