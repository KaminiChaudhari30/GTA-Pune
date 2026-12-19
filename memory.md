# GTA Pune — Project Memory

Living context for humans and AI agents. Append dated entries; never rewrite
history — supersede it with a newer entry that says so.

## 2026-12-19 — Project inception

### Origin
- User proposed a browser-based game, **"GTA Pune"**, based on the life of Pune.
- Workspace `D:\GTA Pune` started empty (verified by directory read).
- Assistant's assessment: strong concept — Pune's daily traffic/hustle is itself
  the gameplay; instant local recognition; viral potential via shareable link.
- User asked, in order: (1) overall opinion, (2) how the map will be made,
  (3) tech stack, (4) whether it will be fast, then (5) requested these six
  docs before any development starts: `task.md`, `design.md`, `memory.md`,
  `agents.md`, `architecture.md`, `prd.md`.

### Decisions made / recommended
| # | Decision | Status | Rationale |
|---|---|---|---|
| D1 | Browser-first, no install, shareable static link | Agreed direction | Low-end devices + WhatsApp/college sharing in target audience |
| D2 | Core fantasy = Pune hustle/traffic comedy (taxi, food delivery, courier), not gun crime | Design pillar | Unique vs. GTA clones; matches Pune daily life; soft/mild content |
| D3 | Compressed hand-made map, not 1:1 real Pune | Agreed approach | Real Pune is ~500 km²; game map ≈800×800 m, crossable in minutes |
| D4 | Map as JSON data (roads/buildings/landmarks), later optionally Tiled-authored → same JSON | Recommended | No artist bottleneck; auto collision/minimap; version-controllable |
| D5 | **2D top-down MVP**: TypeScript + Vite + Phaser 3, custom arcade physics, localStorage saves, static CDN hosting | **CONFIRMED by user 2026-12-19** ("go with 2 for now, migrate to 3D later" — i.e. 2D first) | Fastest to playable/fun; 60 FPS achievable on budget phones; 3D is 5–10× work |
| D6 | 3D (Three.js) migration after MVP, reusing map/systems data | **Planned phase 2** (confirmed 2026-12-19) | Preserves wow-factor end-state without betting MVP on it; forces renderer-agnostic systems (§10 architecture) |
| D7 | Performance budgets are hard constraints (≤1.5 MB gz, <2 s load on 4G, ≤50 traffic/≤100 peds, baked map chunks, pooling) | Adopted | Target devices are budget Android/laptops; speed is a feature |
| D8 | No backend/accounts/multiplayer in MVP; Colyseus+Postgres only if demand proves out | Adopted | Keeps prototype free to host and fast to ship |
| D9 | "GTA Pune" used as working/prototype title only; must rename before any commercial/public release | Legal constraint flagged | Rockstar trademark risk; also no Rockstar/Google/real-brand assets anywhere |
| D10 | MVP district = FC Road ↔ Koregaon Park ↔ Viman Nagar; later districts in priority order Swargate–Sinhagad–Katraj → Hinjawadi–Baner–Aundh → Kothrud → Hadapsar/Kharadi → Expressway stub → Old Pune core | Proposed in design.md | One complete loop first; expand district-by-district like GTA expansions |

### Key design facts captured
- Signature systems: left-hand traffic AI (lane follow, signals, car-following),
  honk-to-clear-jam verb, PMPML bus as obstacle, auto rickshaw / scooter /
  motorcycle / hatchback vehicle classes, ₹ economy (fuel, repairs, fines),
  reputation ★, traffic "heat" meter replacing wanted stars.
- MVP missions: taxi drop, food delivery (misal pav/chai/bhakar),
  courier/In IT-office run. Later: Expressway sprint, Ganpati Visarjan event,
  monsoon flooded-road mode.
- Landmarks (specific & generic-named in-game): FC Road shops, Koregaon Park
  cafes, Dagdusheth Ganpati entrance, Shaniwar Wada, Hinjawadi towers,
  Sinhagad Fort, Khadakwasla, Mula–Mutha river + bridges, Pune Station.
- Controls: WASD/arrows, `E` enter/exit, `H` horn, `Space` handbrake,
  `Esc` pause, `M` map; touch joystick + buttons for mobile.

### Performance expectations stated to user
- 2D/Phaser: 60 FPS desktop, 30–60 FPS budget Android, 1–2 s load on 4G,
  <200 MB memory — *targets to enforce and measure*, not yet measured (no code).
- 3D alternative would risk ~30 FPS or worse on budget phones — main reason
  2D is recommended.

### Environment note
- Initial shell check (`node/npm/git --version`) failed before any project code
  existed: PowerShell crashed at startup due to a malformed `PATH`-type env
  value (`System.Management… InvalidCastException` from a Java path entry).
  Scaffold milestone (task.md M0) must fix/avoid this (e.g. fresh shell,
  cleaned PATH) and verify versions before claiming tooling works.

### Open questions (carry into PRD §12)
1. ~~2D vs 3D for MVP~~ **RESOLVED 2026-12-19: 2D first, 3D migration later (D5/D6).**
2. Final public/commercial name (rename required; candidate flavour:
   *Pune: Streets of Chai*).
3. Confirm mild/comedic chaos with no weapons/gore (assumed for MVP).
4. Monetization: none assumed for prototype.
5. Mobile-first vs desktop-first polish order (assumed equal; touch is Must-have).

### Next action
D5/D6 confirmed 2026-12-19 (2D first, 3D migration later). Executing
`task.md` Milestone 0 (scaffold) → Milestone 1 (map skeleton). Scaffold files
are being written directly because the agent shell (PowerShell) currently
crashes on startup (see Environment note) — `npm install` / `npm run dev`
verification is pending a working shell; do not mark M0 done until run.

### 2026-12-19 (update) — 2D confirmed, 3D migration planned
- User: *"lets go with 2 for now but we will migrate to 3d later"* → recorded
  as: **ship 2D top-down (Phaser) MVP first; migrate to 3D (Three.js) as
  phase 2** reusing JSON map + pure systems (architecture.md §10 rules a–c).
- All six docs updated in the same change (prd §11/§12, architecture §1/§10,
  task precondition/backlog, agents §1, this file D5/D6).

### 2026-12-19 (update) — M0 scaffold runtime-verified
- User ran `npm install` + `npm run dev` in **cmd.exe** successfully
  (`package-lock.json` on disk confirms install). Agent PowerShell remains
  broken (env startup crash), so agent-side npm/build/test still cannot run.
- Agent verified via built-in browser (`http://localhost:5173`): title/menu
  render correctly, PLAY click transitions Menu → Game (stub world, red car,
  camera) with HUD overlay visible, **console: no warnings/errors**.
- HUD showed `FPS: 53` in the embedded browser (below the 60 target; likely
  embedded-browser/display throttling — re-measure in real Chrome) and
  `draws: n/a` (wrong property name guessed `drawCalls`). Fixed to read
  Phaser's `drawCount` (CanvasRenderer, confirmed in installed
  `phaser.d.ts:94454`) with `drawCalls` fallback.
- Stub ground changed from one 6400×6400 texture to a 128px `TileSprite`
  (mobile GPU texture-size safety + culling, architecture.md §4 direction).
- Remaining M0 gaps at that point: `npm run build` (tsc typecheck) + `npm test`
  not yet run anywhere, ESLint/Prettier not set up, git not yet initialised.
- **Update same day:** user reported `npm run build` passes (so `tsc --noEmit`
  typecheck is green on the M0 code). `npm test` still not reported.

### 2026-12-19 (update) — Milestone 1 (map skeleton) implemented + verified
- `src/data/map.json`: MVP district — 9 roads (fc-road, kp-main, east-link,
  viman-road, university-road, cantonment-cut, kp-lane5, bund-garden-rd,
  south-link), 4 signals, **63 buildings**, 3 landmarks, 17 props (chai
  stalls/trees), spawn zones (playerStart on FC Road 900,3300; taxi/food/
  courier job points; traffic spawns per road).
- `src/map/MapData.ts`: pure-TS schema + `validateMap` incl. segment-vs-rect
  road-clearance checks (half-width + 6px sidewalk). First browser load it
  **rejected the shipped map**: hostel at (4750,2000) only 40.2px from the
  university-road diagonal (needs ≥56px) → moved to y=2090; re-verify clean.
- `src/map/MapRenderer.ts`: 512px RenderTexture chunks baked on demand around
  the camera (+1 chunk margin, eviction with hysteresis) instead of baking
  the whole 6400² world (~164MB GPU). Deterministic per-building rooftop
  clutter via `src/utils/rng.ts` (mulberry32) so chunks agree at seams.
  Landmark labels as depth-30 Texts. Collision rects = footprints inset 8px.
- `GameScene`: stub car spawns at playerStart, axis-separated AABB collision
  vs collision rects, camera deadzone (240×140) + 0.12 lerp follow.
- Browser verification (built-in, localhost:5173): console clean; car visually
  stopped at a building wall driving north from spawn; drove east across the
  junction; HUD FPS read 60 on first frame, 49–55 in later captures
  (embedded-browser variance — measure in real Chrome). Chai-stall prop that
  sat under a signal pole moved east. HUD draws counter: Phaser WebGL has no
  public draw count (only Canvas `drawCount` exists in installed source), so
  overlay now reports `draws: webgl` instead of a fabricated number.
- Tests written (`tests/map-data.test.ts`, 5 cases incl. shipped-map
  validation + 3 rejection cases) — **not yet run**; needs user `npm test`.
- User then reported build passing and (2026-12-19, M2 start) "it works" —
  taken as their `npm test`/manual playtest of M1 passing; agent cannot run
  npm itself (PowerShell env crash), so this is user-reported, not agent-verified.

### 2026-12-19 (update) — Milestone 2 (player + driving) implemented + verified
- Pure sim layer (no Phaser imports, migration-safe): `systems/VehiclePhysics.ts`
  (forward/lateral grip model, smoothed speed-sensitive steering, handbrake ≈
  0.3× grip + 3× drag, brake→reverse with 35% reverse cap, fuel drain) and
  `systems/SpatialHash.ts` (numeric keys, caller-owned query arrays, dedupe
  stamps). Data: `data/vehicles.json` — scooter/motorcycle/auto-rickshaw/
  hatchback with per-class stats (top speed 305–435 px/s etc.).
- Entities: `entities/Vehicle.ts` (sprite over sim state, damage tint <40%),
  `entities/Player.ts` (axis-separated tryMove), `entities/sprites.ts`
  (procedural per-class top-down textures + player). 5 parked vehicles placed
  (FC scooter/auto, KP motorcycle, Viman hatchback, university scooter).
- `GameScene` rewritten as foot/driving state machine: context prompt with
  fuel/condition, `E` enter/exit (250ms toggle guard, exit places player
  perpendicular to vehicle), substepped physics (≤8px/substep, max 6) with
  circle-vs-building and circle-vs-vehicle resolution + impact damage,
  rolling unoccupied vehicles, honk popup (`H`), HUD info line while driving.
  Services: fuel pumps (props at FC junction 1360,3440 and KP 4410,3440 —
  refuel 30%/s when stopped within 90px) and Viman garage building (repair
  25%/s within 140px of centre). Map gained `garage` building kind + pumps.
- Touch: `ui/TouchInput.ts` singleton + `ui/TouchControls.ts` (joystick +
  GAS/BRK/HB/HONK/ACT), created only on coarse-pointer/`ontouchstart`
  devices via HudScene. Implemented but **not yet device-verified**.
- Debug hook: `window.__gtaPune` = Phaser.Game (main.ts) for automated
  verification. Needed because the embedded browser tab is rAF-throttled to
  ~1 FPS when occluded, making synthetic key-holds expire before a frame
  (observed `FPS: 1` captures; not a game bug — 58–61 FPS when visible).
- Verification (deterministic, via debug hook driving the real update code):
  nearest=auto-rickshaw → entered → 90 fixed steps of W: x 980→1216, speed
  224 px/s, fuel 84→83.6% → exited, player visible beside vehicle. Player
  wall test: walking north into a house stops at y=3085 (expected 3083 ± one
  3.6px step). Screenshot: auto on junction road, player beside it, 58 FPS,
  console clean.
- Tests written, pending user run: `tests/vehicle-physics.test.ts` (6 cases:
  accel, top-speed cap, reverse cap, steering, handbrake slide, fuel) and
  `tests/spatial-hash.test.ts` (3 cases). Also pending: sum-check that
  `npm run build` still passes with M2 code (agent shell cannot run it).
- First M2 build (user-run) failed with 6 TS errors, all fixed same day:
  GameScene field `renderer` collided with `Phaser.Scene.renderer` (renamed
  to `mapRenderer` — that one root cause produced 4 of 6 errors), unused
  `rt` param in MapRenderer eviction (→ `_rt`), unused `scene` param-property
  in TouchControls (→ plain param). Rebuild pending user re-run; dev server
  was also down at re-check time (`ECONNREFUSED` on :5173 — user had closed
  the `npm run dev` terminal to run build), so browser re-verify of the
  rename is still pending a server restart.
- First user `npm test` run (2026-12-19): 13/15 pass. Two failures fixed:
  (1) top-speed equilibrium sat at 78% of advertised (engine taper floor
  0.25 too weak vs drag) → taper floor raised to 0.5 in VehiclePhysics, so
  classes reach ~97–100% of topSpeed; (2) handbrake test asserted the wrong
  semantics — handbrake intentionally drops lateral grip (drift slide
  retained 66 vs 4 px/s) while tripling longitudinal drag; test rewritten
  to assert drift + harder braking. Re-run pending user.
- User then reported build+tests all green (M2 physics fixes confirmed).

### 2026-12-19 (update) — Milestone 3 (traffic & pedestrians) implemented + verified
- `systems/RoadGraph.ts`: graph derivation from map polylines — vertices +
  endpoint-on-segment splits (T-junctions) + proper-crossing splits, 1px node
  merging, adjacency, Dijkstra routing, lanePoint (driver's-left lateral
  offset), nearest node/point, length-weighted random edge. `systems/Signals.ts`:
  EW/NS two-phase 18s cycle (44% green/6% amber per axis), `isRedFor(node,
  heading, t)` — amber counts as stop.
- `systems/TrafficAI.ts`: route-following pure-pursuit steering into the LEFT
  lane (centreline + width/4), cruise = 55–85% of class top speed, curve
  slowing, signal stop profile, scripted-stop state machine
  (approaching→dwelling 2.1s→done/missed), car-following (gap-based cap,
  honk-creep), honk yield (offset toward centre + slow), stuck-reroute after
  7s. AI output feeds the same VehiclePhysics + collision pipeline as the
  player. New `bus` class (PMPML-style, 92×30) in vehicles.json + sprite;
  mix weights bus 8/scooter 22/motorcycle 18/auto 25/hatch 27.
- `systems/PedestrianAI.ts`: pavement walking (width/2+16 offset), node
  decisions (reverse 38% / cross 30% / turn 32%), crossing with curb-wait for
  fast traffic, vehicle-proximity slowdown, panic-dodge (235px/s away vector,
  no hit events), honk startle-pause. `systems/Spawner.ts`: annulus spawning
  (traffic outside view+240 but inside +560; peds +200/+360) — an early
  version accepted points anywhere off-screen and the far-despawn killed
  them next frame (population stuck ~8); annulus + 80 attempts fixed it.
  Camera `centerOn` at follow-switches so `worldView` is valid frame 1
  (scripted auto was far-despawned on frame 1 with the default NW view;
  it also gets a despawn exemption until its route finishes).
- GameScene: per-class `ObjectPool<TrafficVehicle>` (targets: 42 traffic,
  90 peds; ≤2 spawns/frame each), dynamic signal heads over baked poles,
  honk events (4 recycled) feeding AI/peds, scripted chokepoint auto +
  waiting passenger (tween-boards on stop completion). All-vehicle
  SpatialHash now covers parked + traffic for collisions; boarding only
  allows parked vehicles.
- Verification: unit tests written (`road-graph` 4, `traffic-ai` 4 incl.
  red-light stop at t=12 and car-following gap, `pedestrian-ai` 2) — pending
  user `npm test`/`build`. Deterministic browser sim (debug hook, 600 fixed
  steps): traffic active 26, created plateau 30; peds 90 active = 90 created
  (stable, no leak growth); all positions finite; scripted auto
  approaching→done with passengerDone=true, then drove on to x≈2682.
  Live screenshot: continuous two-way traffic, bus/autos/scooters, red-light
  queue at the FC junction, signal head showing red, pedestrians on
  pavements; console clean. Screenshot also showed ped clustering/yo-yoing
  at junction corners → fixed with just-crossed re-cross suppression and a
  3.5s curb-wait timeout (proceed hurried after), plus widened traffic band
  (420→560). Re-verify those two visually on next playtest.
- Note: embedded-browser verification is flaky (rAF throttled ~1FPS when the
  desktop window is occluded; synthetic clicks/keys race). Deterministic
  `__gtaPune` hook stepping (direct scene start + manual `update()` calls)
  is the reliable path; `camera.worldView` only refreshes on rendered frames,
  which the harness must account for (centerOn fixes frame-1 in real play).

### 2026-12-19 (update) — Minimap implemented (early, from M5) + verified
- User asked for the minimap feature before M4/M5 order. Delivered the M5
  minimap checkbox ahead of sequence (small, self-contained, no new deps):
  `src/map/Minimap.ts` (pure model: projection, 10 Hz throttle, pin building,
  landmark discovery, distance helper — zero Phaser, unit-tested) +
  `src/map/MinimapView.ts` (Phaser Graphics/Text view), wired through
  HudScene (parallel scene per architecture §2) polling a reused snapshot
  filled by `GameScene.fillMinimapSnapshot()` (no per-frame allocation;
  `references` for roads/buildings/pins assigned once at create).
- Decisions: (1) **North-up full-world** at 192px (560px expanded via `M`
  key/tap, with pin labels + legend) over a zoomed local view — fits the
  compressed 6400px district, always orients the player, expanded map
  covers label legibility. (2) **Restroke static geometry at 10 Hz** on one
  Graphics object instead of a baked RenderTexture: 9 roads + 64 buildings
  is trivial at 10 Hz and avoids texture lifecycle/resize handling;
  architecture §4.5 allows "RenderTexture/Graphics ≤15 Hz". Revisit only if
  a profiler pass shows cost. (3) **Shape+letter pins** (design §12):
  taxi diamond T, food circle F, courier square C, petrol hexagon P,
  repair square R, landmark gold star once discovered (faint diamond
  before), destination ring-and-dot + dashed line + metre distance
  (district ≈800 m across, D3). (4) **Touch placement deviation**: design
  §9 says bottom-left, but the touch joystick owns bottom-left, so on
  coarse-pointer devices the minimap sits top-left below the FPS overlay
  (amended design.md §9 + architecture §2 same change). (5) Landmark
  discovery = within 480px, **session-only** Set until SaveSystem (M4)
  exists — no ad-hoc localStorage per agents.md §3.
- Destination pin is wired (`GameScene.setMinimapObjective`) but dormant:
  MissionSystem is M4, so no caller sets an objective yet. Verified by
  setting one temporarily in the browser harness (snapshot + expanded
  "Food job · 464 m" text + dashed target all correct), then clearing it.
- Verification (built-in browser, `__gtaPune` hook, deterministic — agent
  shell remains broken so `npm run build`/`npm test` could NOT be run by
  the agent; Vite dev transpilation does not typecheck): console clean;
  Game+Hud active, `minimapReady`, 9 pins (3 jobs/2 fuel/1 garage/3
  landmarks), snapshot at spawn (900,3435), panel at (12,516); draw-counter
  wrap proved throttle (20 updates/same-timestamp = 1 draw, still 1 at
  +50 ms, 2 at +100 ms) and expand-forces-redraw; expanded shows 9 pin
  labels; tap zone hitbox == panel rect (12,516,192x192), its pointerdown
  toggles expand both ways, letter labels T/F/C/P/P/R visible; teleport
  near Koregaon Park landmark discovered index 1 and it
  stayed discovered after leaving; real `enterVehicle` flipped snapshot to
  in-vehicle sim position/angle, `exitVehicle` restored on-foot. Unit tests
  written (`tests/minimap.test.ts`, 10 cases: projection/clamp, throttle
  boundary vs 15 Hz budget, shipped-map pins, discovery monotonicity,
  distance scale) — **pending user `npm test` + `npm run build`**, same as
  the M1–M3 pending runs. Screenshots still blocked (embedded tab not
  visible to the screenshot tool).

### 2026-12-19 (update) — Signal logic rework (user-reported junction clustering)
- Root causes found in the first signal implementation: (1) stop line was a
  fixed 50px from the node centre — *inside* the junction box for longer
  vehicles (a bus front reaches 46px); (2) a vehicle whose light turned red
  mid-crossing braked to a halt *inside* the box (remaining-distance profile
  targets 0 at the line even when already past it), blocking cross traffic
  for a full phase; (3) amber counted as red for both axes (2×1.08s all-red
  dead time + more in-box stops); (4) pure-pursuit lookahead jumped across
  the node, cutting corners over opposing lanes; (5) vehicles could spawn
  inside junction boxes.
- Fixes: stop line now at `crossHalf + vehicleRadius + 6` before the node
  (`crossHalf` = widest adjacent road half-width, computed per node in
  TrafficAI); constant-deceleration stop profile `v=sqrt(2·170·over)` so
  braking is trackable at any approach speed without overshoot; vehicles
  already past the stop line when the light changes are *committed* and
  clear the box instead of stopping in it; a `signalHoldNode` latch keeps
  red-held vehicles stopped until green (creep past the line can't release
  them); amber now belongs to the ending axis (proceed to clear, cross axis
  waits) in `Signals.isRedFor`; lookahead shrinks near nodes and excess
  across the node is capped at 26px; spawner excludes points within 90px of
  any node with the traffic band widened to 240–560 (80 attempts).
- Also fixed en route: spawners/despawn now derive the view rect from camera
  scroll (`currentViewRect`) instead of `worldView`, which is stale until
  the first rendered frame (this had silently zeroed spawns in headless
  deterministic runs; in real play it only risked frame-1 spawns).
- Verification (deterministic 900-step sim across a phase change): traffic
  1→20→24→27 active with 19–22 moving at samples, **0 overlapping vehicle
  pairs** at every sample, peds stable at 90, scripted auto held at x≈1111
  (new stop line) through the full EW-red phase with passenger boarded,
  console clean. Tests updated: red-light test now starts 200px out at
  160px/s expecting a stop at x≈3108 (before the box), plus amber-axis
  assertions — pending user `npm test`/`build` re-run; visual judge is the
  user's next playtest at the FC junction.

### 2026-12-19 (update) — Per-approach (per-corner) traffic signals
- User asked for real-life style signals: a head for each corner/approach.
  Implemented via `computeSignalHeads(graph, signals)` in `systems/Signals.ts`:
  one head per incoming edge at each signalized node (13 total across the 4
  junctions: 4-way FC junction gets 4, T-junctions get 3), placed at the
  approach's far-left corner (beyond the box by crossHalf+18, lateral
  width/2+16 to the driver's left), tagged with its approach axis.
- GameScene now draws a static pole+box graphic per head (13 corners) with
  three dynamic lamp discs per head; `updateSignalVisuals` lights each head
  by ITS axis (green/amber for its axis, red otherwise — so EW corners show
  green+amber aspects while NS corners show red, and vice versa, exactly
  like real two-phase signals). The old single baked NE-corner pole in
  MapRenderer (`drawSignals`) was removed; MapRenderer's baked junction
  paint (zebras/stop lines from `RoadMarkings`) is untouched — heads'
  computed stop lines match that system instead of duplicating paint.
- NOTE on workspace drift: between sessions the tree gained external work
  not authored here (`src/map/RoadMarkings.ts` junction markings integrated
  into MapRenderer — sidewalks/asphalt/markings passes, zebra/stop/box
  lines; `src/map/Minimap.ts`). Those files were preserved as-is; the
  signal work was adapted to them (graph-first renderer wiring already
  existed). Future agents: re-read files before editing, don't assume the
  M1-era MapRenderer.
- Verification: debug-hook run shows 13 heads; at junction (1200,3300) the
  four corners are EW@(1278,3224) NE + EW@(1124,3376) SW, NS@(1134,3222) NW
  + NS@(1266,3378) SE (red-lamp positions ±12px). 300-step sim sanity:
  20 traffic / 19 moving / 62 peds, console clean. Screenshot capture was
  again blocked by embedded-browser window visibility — visual judge is the
  user's playtest. New `tests/signals.test.ts` (6 cases: count=13, per-head
  axis, far-left corner geometry, opposite-corner pairing, stop-line span)
  pending user `npm test`/`build`.

### 2026-12-19 (update) — Road UI refinement: Pune-style carriageways
- User: "refine the road ui" + "make sure roads look similar as pune roads".
  Reworked `MapRenderer.drawRoads` into layered passes (all sidewalks →
  all asphalt → all markings → junction furniture) so crossings no longer
  paint one road's pavement over another's carriageway. New pure module
  `src/map/RoadMarkings.ts` derives junctions from the RoadGraph (degree ≥ 3
  nodes + signal nodes): zebras on every approach, yellow keep-clear boxes
  at signals, speed breakers (black/yellow bands) on main-road approaches
  to unsignalised junctions, and `visibleSpans` so dashes/kerbs/edge lines
  break before junction boxes instead of painting through them.
- Pune carriageway character, all baked into chunks (zero per-frame cost,
  seeded per segment so chunk bakes agree): raised concrete medians with
  black/yellow painted edges + shrubs on wide arterials only
  (`hasMedian`: lanes ≥ 4 && width ≥ 110 — FC Rd, KP Main, Viman Rd);
  dashed amber centre + lane dividers at the AI's ±width/4 lane centres on
  other 4-lane roads; double-solid centre on 2-lane lanes; kerb + faded
  edge lines; wider pavements (18px band — peds at width/2+16 now actually
  walk on pavement) with slab seams; polished wheel tracks; tar repair
  bands, tar-snake cracks, pothole clusters, manholes and kerb drain
  grates. Marking alphas worn down (0.72–0.92) for the faded-paint look.
- Stop lines are NOT painted from RoadMarkings anymore: they come from
  `computeSignalHeads` geometry in systems/Signals (single source of truth
  shared with the signal poles) and zebras sit a 17px gap beyond them
  (box → stop line → zebra order). Tests updated in
  `tests/road-markings.test.ts` (9 cases: signal zebras, breaker rule,
  clearance, median eligibility, span breaking, left-offset convention).
- Verification: agent shell still cannot run npm (pwsh PATH crash), so
  `npm run typecheck`/`npm test` remain **pending user run in cmd.exe** —
  Vite transpiles without typechecking. Runtime-verified in the built-in
  browser instead: Game scene creates clean (player at spawn), 29 chunks
  baked (every new draw path executed), 10 junctions / 13 signal heads,
  zero console errors. Screenshot still blocked (embedded window not
  visible) — visual judge is the user's playtest, ideally FC Road median
  stretch + the unsignalised Cantonment Cut breaker at (2400,3300).

### 2026-12-19 (update) — Lane discipline fix (user: "vehicles are getting out of lanes")
- Steering replaced: per-edge pure pursuit (target jumps at every node, short
  lookahead, gain 2.4) → whole-route **lane-path follower**. `TrafficAIState`
  now precomputes `lanePath` (left-lane corner points per edge, via
  `buildLanePath`) and steers by arc-length pure pursuit (`laneLookaheadPoint`,
  lookahead 52–130px by speed, gain 1.9, closest-segment window around
  `pathSeg`). Honk lateral shift removed (yield = slow/creep only).
- Root cause found by trajectory tracking (debug hook): vehicles spawned on a
  random edge+direction, but their Dijkstra route from that node could leave
  via a *different* first edge — so the lane path started on another road and
  the vehicle drove cross-country across blocks to reach it (sampled vehicle:
  spawned on the university vertical, path starting on FC Road, converged
  diagonally across the block over ~180 steps; worst offenders measured
  500–900px from their paths, stuck against buildings).
- Fixes: `TrafficSpawner.trySpawn` now only accepts destinations whose route
  **starts along the spawn edge** (`route.edges[0] === edge.id`; spawn returns
  `edgeId` for verification), and `laneLookaheadPoint` rescans the whole path
  when >120px off-path (collision-shove recovery).
- Verification (deterministic 900-step sim): distance-to-lane-path mean
  0.3–1.7px, p95 ≈ 7px, max ≈ 34px (one vehicle momentarily after a shove),
  zero vehicles >60px off-path (previously 23/39 were >25px with worst ~914px);
  traffic 19→31→39 active, peds stable 90, scripted passenger done, console
  clean. Screenshot capture was blocked by window visibility; numbers are
  from the sim itself. Tests: lane-recovery + KP-corridor cases added to
  `traffic-ai.test.ts`, spawn-alignment case in new `tests/spawner.test.ts`
  — pending user `npm test`/`build` re-run.

### 2026-12-19 (update) — Spawn-rate + road-crossing logic fixes (user request)
- Spawn rate: replaced flat 2/frame bursts with token buckets (traffic
  7/s refill, burst cap 14; peds 12/s, cap 20 — budgets reset in create()),
  band-filtered spawn candidates (`bandEdges` + length-weighted pick in
  Spawner, attempts 24/16 instead of 80/30 whole-map rejects), same-frame
  occupancy (traffic spawns register into `vehicleHash`/`allVehicles`
  immediately; ped spawns check existing ped positions within 36px), and
  finished vehicles no longer count toward the traffic target
  (`totalTraffic` counts unfinished only — finished ones stay as scenery
  until the far-despawn instead of blocking replacements).
- Pedestrian crossing rebuilt around zebras: crossing is now two-phase —
  walk back along the pavement to a zebra point *before* the junction box
  (crossHalf+30 from node centre), then cross one arm perpendicular to the
  opposite pavement at the same offset; previously the target was the
  opposite corner *at* the node, i.e. a diagonal through the box centre.
  Danger check is corridor/trajectory-based (vehicle beside the crossing
  stretch, closing on the crossing line within ~1.3s) instead of any fast
  vehicle within 110px; just-crossed re-cross suppression retained via the
  walk-to-node-point step after crossing.
- Vehicle junction crossing: right turns (heading change >0.9rad, the
  turn across oncoming in left-hand traffic) now yield to approaching
  oncoming traffic — brake to the pre-box yield line, latch (`yieldHoldNode`)
  until the stream clears; already-committed vehicles proceed to clear.
- Verification (deterministic 900-step sim): population ramps smoothly with
  no bursts (traffic unfinished 14→23→32 by t=15s, peds 25→58), 0 overlapping
  vehicle pairs at all samples, lane distance mean 5.5px/p95 52px at t15
  (one vehicle >60px momentarily after a junction shove; off-path rescan
  recovers it), scripted passenger done, console clean; screenshot again
  blocked by window visibility. Tests added: zebra-geometry + corridor-wait
  cases in `pedestrian-ai.test.ts`, right-turn yield vs clear-road control
  in `traffic-ai.test.ts` — pending user `npm test`/`build` + visual check
  of ped crossings at zebras and junction discharge.

### 2026-12-19 (update) — Traffic police at crossroads (user request)
- One traffic-police officer per signalized junction (4 total), standing on
  the NE corner pavement (node + (crossHalf+16)·(0.707,-0.707)), drawn from a
  new procedural `police-sprite` (khaki uniform, white helmet; BootScene
  generates it). Officers are the control authority: signal phases are now
  police-directed with a 21s cycle — EW green 8.5s → EW amber 1s → **ALL-STOP
  1s** (officer stops every approach while the junction clears) → NS green
  8.5s → NS amber 1s → ALL-STOP 1s. `SignalPhase.allStop` added;
  `isRedFor` returns true for all axes during all-stop (amber still proceeds
  for the ending axis). Signal heads show red on all corners during all-stop.
- Officer hand gestures mirror the phase (redrawn only on change, 100ms tick):
  arms E–W while EW flows, N–S while NS flows, crossed (X) on all-stop.
  Khaki sleeve lines with white glove dots, depth above vehicles.
- Player violations: entering a junction box (within crossHalf+radius+6 of
  the node centre) against the aspect triggers a one-per-entry **WHISTLE!**
  popup over the player's vehicle (per-node latch set, re-arms after leaving;
  amber crossing is legal). Fines/heat integration deferred to M4 economy.
  AI traffic already obeyed the phases via SignalController, so police
  control needed no AI behaviour change beyond the new all-stop windows
  (held-latch logic covers them: held vehicles release only on green).
- Verification (debug hook): 4 officers at expected NE corners — (1254,3246)
  @1200, (3254,3246) @3200, (4354,3246) @4300, (2447,1753) @(2400,1800);
  gestures EW@t=2, X@t=10 (all-stop), NS@t=12 across all officers;
  deterministic red-light run: player auto entering the 1200 junction on NS
  green triggered WHISTLE! popup (vehicle reached x=1138, stopped-line
  boundary 1108). Console clean; screenshot blocked by window visibility —
  visual judge is the user's playtest. Tests: all-stop assertions added to
  the signal-phases case in `traffic-ai.test.ts` — pending user re-run.
