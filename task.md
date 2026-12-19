# GTA Pune — Task Breakdown

Status key: `[ ]` todo · `[~]` in progress · `[x]` done.
Order = dependency order. A milestone is done only when its **Done when**
checks pass (playable + perf budget respected). Update this file as work lands,
and log decisions in `memory.md`.

Decision (2026-12-19): **2D top-down (Phaser) first; planned migration to 3D
(Three.js) after MVP** — build Milestones 0–7 in 2D, keep `systems/` +
`data/` renderer-agnostic per architecture.md §10 so the migration is a
renderer swap, not a rewrite. See `prd.md` §12 / `memory.md` D5.

---

## Milestone 0 — Project scaffold (no gameplay)
> Status 2026-12-19: scaffold files written and **runtime-verified**:
> user ran `npm install` + `npm run dev` successfully in cmd (agent shell is
> PowerShell, which crashes on this machine — see `memory.md`). Agent then
> verified in the built-in browser at `localhost:5173`: Menu renders, PLAY
> click → Game world + HUD FPS overlay, zero console warnings/errors.
> Still pending: `npm run build` (includes `tsc` typecheck), `npm test`,
> ESLint/Prettier setup, first git commit.
- [x] Init Vite + TypeScript (strict) + Phaser 3 in `D:\GTA Pune`
      *(user: `npm install` in cmd, 2026-12-19)*
- [x] Folder layout per architecture.md §2 (`scenes/ entities/ systems/
      map/ data/ ui/ utils/ tests/`, empty dirs via `.gitkeep`)
- [ ] ESLint + Prettier; npm scripts: `dev build preview test lint typecheck`
      *(dev/build/preview/typecheck/test exist; lint pending)*
- [x] BootScene → MenuScene → GameScene (empty ground) → HudScene chain boots
      *(verified in built-in browser; console clean)*
- [x] Dev FPS overlay (FPS + renderer draw calls) toggleable with `F1`
- [x] `.gitignore` (node_modules, dist)
- [ ] First git commit
**Done when:** `npm run dev` serves the game; menu → empty world renders at
60 FPS; `npm run build` produces a static `dist/`.

## Milestone 1 — Map skeleton & rendering
> Status 2026-12-19: implemented and browser-verified (see `memory.md`).
> Validator caught one real placement bug on first load (hostel at
> 4750,2000 → moved to y=2090). Remaining: user to run `npm test` for the
> validation cases; re-check FPS in real Chrome (embedded browser fluctuated
> 49–60 FPS).
- [x] `MapData` types + loader/validation for `map.json` (architecture.md §5)
- [x] Author MVP district in `map.json`: FC Road ↔ Koregaon Park ↔ Viman Nagar
      loop (9 roads, 4 signals), sidewalks defined by road width offsets
- [x] `MapRenderer`: bake ground/roads/markings/building sprites into 512px
      chunks (on-demand cache around camera); building collision rects
      (inset 8px for forgiveness)
- [x] Camera: follow target w/ deadzone look-ahead + lerp, bounds clamps,
      `roundPixels` (config)
- [x] Placeholder buildings (63: shop-row, cafe, hostel, IT block, house,
      office, hotel) + 3 landmark labels (FC Road, Koregaon Park,
      Viman Nagar) + chai-stall/tree props
**Done when:** scrolling the whole district stays ≥60 FPS desktop *(60 FPS
observed in embedded browser first frame; variance noted above)*; driving a
test rectangle car *(M0 stub)* collides with buildings *(screenshot-verified:
car stops at shop/house wall)*; invalid map data fails `npm test` validation
cases *(tests written in `tests/map-data.test.ts`; run pending user `npm test`)*.

## Milestone 2 — Player: on foot + driving
> Status 2026-12-19: implemented; keyboard paths deterministic-verified in
> browser (see `memory.md`). Touch controls implemented but **not yet
> verified on a real touch device**. New unit tests written — run pending
> user `npm test` / `npm run build`.
- [x] On-foot movement (WASD/arrows), pavement/collision behaviour
      *(walk observed; deterministic wall test: stops at building, y=3085)*
- [x] Vehicle classes from `vehicles.json`: scooter, motorcycle, auto rickshaw,
      hatchback (stats per design.md §4) — procedural top-down sprites per class
- [x] Custom arcade physics (grip model, handbrake, reverse cap) + `SpatialHash`
      *(pure sim in `systems/`; substepped collision prevents tunnelling)*
- [x] Enter/exit vehicle (`E`), context prompt, parked-vehicle placement
      *(5 parked vehicles; deterministic enter→drive→exit verified)*
- [ ] Touch controls: joystick + gas/brake + context/horn/handbrake buttons
      *(implemented in `ui/TouchControls.ts`, shown only on touch devices;
      needs a phone/tablet pass)*
- [x] Fuel + condition per vehicle; refill/repair points stubbed (pump/garage)
      *(fuel drain verified 84→83.6% over 1.5s drive; pumps at FC/KP junctions,
      garage building in Viman Nagar; damage on hard impacts)*
**Done when:** a player can walk, steal/board any class, drive the loop, park,
exit — on keyboard *(verified: walk, board auto-rickshaw, drive, exit)* and
touch *(pending device test)* — with no tunnelling through buildings at max speed
*(substep cap 8px + unit tests pending run)*.

## Milestone 3 — Traffic & pedestrians
> Status 2026-12-19: implemented; deterministic sim + live screenshot
> verified in browser (see `memory.md`). Pending user: `npm run build` +
> `npm test` on the new code/tests, CPU-throttled FPS check in real Chrome,
> and a feel pass (honk reactions, junction behaviour).
- [x] `RoadGraph` derivation from polylines (nodes, split edges, Dijkstra)
- [x] `TrafficAI`: left-lane follow, car-following, turns at nodes, route choice
      *(incl. stuck-reroute after 7s; scripted-stop support)*
- [x] Signal logic (stop on red) at MVP junction(s)
      *(EW/NS two-phase, 18s cycle; dynamic signal heads; red-light queues
      visible in screenshot)*
- [x] Spawner + object pools: ≤50 traffic, ≤100 peds lifetime-managed
      *(targets 42/90; annulus spawning 240–560px outside view; pooled per
      class — verified plateau: peds created=90 stable, traffic created=30)*
- [x] Pedestrians: pavement wander, zebra crossing, panic-dodge (no hit events)
      *(post-screenshot fixes: no immediate re-crossing, 3.5s curb-wait timeout)*
- [x] Honk reactions (AI/peds yield/stop briefly) — `H` feels powerful in jams
      *(wired via honk events; subjective feel pending user playtest)*
- [x] Scripted chokepoint: auto stopping for passenger at a marked stop
      *(FC Road x≈1050: verified approaching→dwelling→done, passenger boards)*
**Done when:** 3-minute unattended run beside the player shows continuous,
jam-forming, red-light-stopping traffic with zero entity leaks (pool counts
stable) and ≥30 FPS CPU-throttled. *(600-step deterministic sim + screenshot:
continuous traffic and queues ✓, pool counts plateau ✓, all positions finite
✓; CPU-throttled FPS pending user check.)*

## Milestone 4 — Missions & economy
- [ ] `MissionSystem` state machine: offered → pickup → delivering → paid
      (taxi / food / courier templates in `missions.json`)
- [ ] Job pins on minimap + direction arrow + distance/timer HUD banner
- [ ] Payouts with time/condition/rating bonuses; soft fail (reduced pay)
- [ ] `Economy`: ₹ balance, reputation ★, fines, heat meter + decay,
      police-stop event (fine + brief freeze)
- [ ] `SaveSystem`: versioned localStorage save/load/migrate (§8 architecture),
      autosave triggers, settings key (mute)
- [ ] Unit tests: payouts, heat/fines, save round-trip + migration, RoadGraph
**Done when:** complete 5 jobs of each type in one session; reload page →
money/reputation/vehicle restored; tests green in `npm test`.

## Milestone 5 — HUD, menus, minimap, audio
- [ ] Title menu (Play / Continue / How to play / Mute), pause overlay (`Esc`)
- [ ] HUD: ₹, reputation, heat, speed, fuel/condition, mission banner,
      context prompt chip
- [x] Minimap: roads, player arrow, job/destination pins, discovered landmarks;
      refresh ≤15 Hz
      *(implemented ahead of M5 order at user request; north-up full-world,
      10 Hz (`map/Minimap.ts` pure model + `map/MinimapView.ts` Phaser view,
      polled by HudScene from a GameScene-filled snapshot). Shape+letter pins:
      taxi/food/courier jobs, petrol, repair, landmark stars (discovered
      within 480px, session-only until SaveSystem), camera viewport rect.
      `M` key / tap toggles expanded labelled map with legend. Destination
      pin + dashed line + distance wired via `GameScene.setMinimapObjective`
      but dormant until MissionSystem (M4) sets an objective. On touch
      devices the minimap sits top-left (joystick owns bottom-left).
      Browser-verified via `__gtaPune` hook; `npm run build`/`npm test`
      re-run still pending user (agent shell broken — see `memory.md`).)*
- [ ] Juice: cash popups, rating stars, landmark-discovery toasts
- [ ] Audio: engine loop by speed, horns (scooter/rickshaw), cash chime,
      signal beep; lazy-loaded `.ogg`, master mute persisted
- [ ] Pause on tab-hide; How-to-play lists all keys/touch controls
**Done when:** a first-time player finishes a delivery using only on-screen
guidance; mute survives reload; no per-frame minimap redraw in profiler.

## Milestone 6 — PMPML bus & polish pass
- [ ] PMPML-style bus as AI obstacle (stop behaviour); tempo as parked flavour
- [ ] Heat/police-stop tuning; chokepoint difficulty tuning
- [ ] Landmark pass: Dagdusheth entrance, KP cafe street, Viman Nagar hostels
      (sprites + signs, generic branding)
- [ ] Daytime grade + fake vehicle shadows; sprite atlas final pass
- [ ] Parked-car density + pavement props (stalls, boards, trees) per district
**Done when:** district reads unmistakably as Pune in screenshots; perf budgets
still green after density pass.

## Milestone 7 — Performance hardening & ship the prototype
- [ ] Profiler pass: draw calls, zero hot-loop allocations, pool audit
- [ ] 4× CPU-throttle test recorded (FPS + device proxy) in `memory.md`
- [ ] Bundle audit: <1.5 MB gzipped, assets lazy where possible
- [ ] Playwright smoke (load → no console errors → Play starts scene)
- [ ] Deploy `dist/` to Cloudflare Pages (or Netlify/Vercel); verify on a real
      budget Android over 4G
- [ ] README: controls, stack, how to run/build, prototype-name disclaimer
**Done when:** shareable URL loads <2 s on 4G, plays 30+ FPS on budget phone,
and a delivery can be completed start-to-finish on mobile.

---

## Post-MVP backlog (not scheduled)
- [ ] District 2: Swargate–Sinhagad–Katraj (+ monsoon mode: wet grip, floods)
- [ ] District 3: Hinjawadi–Baner–Aundh (IT courier runs, peak jams)
- [ ] Drivable bus/tempo; compact-SUV unlock purchase flow
- [ ] Expressway stub + timed sprint; night grade
- [ ] Ganpati Visarjan event mission; landmark collectibles
- [ ] PWA install (manifest + offline shell)
- [ ] **3D migration (planned phase 2, confirmed 2026-12-19):** Three.js
      renderer reusing `map.json` + all `systems/` unchanged (architecture.md
      §10) — own PRD revision + perf budget before starting
- [ ] Multiplayer spike (Colyseus) — separate PRD revision

## Definition of Done (every task)
Code/typecheck/lint/tests pass · no perf-budget regression · playable/verifiable
by a human (not just "compiles") · docs updated (`task.md` ticks, `memory.md`
logs any decision) · no new trademarked/copyrighted assets.
