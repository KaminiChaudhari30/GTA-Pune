# GTA Pune — Instructions for AI Coding Agents

Read this before touching code. All project docs live in the repo root.

## 0. Read first (in this order)

1. `prd.md` — what we're building and, just as importantly, what we're **not**
2. `design.md` — gameplay pillars, world, vehicles, missions
3. `architecture.md` — stack, layout, data formats, performance budgets
4. `task.md` — current milestone + "Done when" criteria
5. `memory.md` — decisions already made and why; never re-litigate silently

If a change contradicts any of these, update the doc in the same change and
log the decision in `memory.md`. Docs and code must never drift apart.

## 1. Project facts (do not re-decide unilaterally)

- Browser-first, single-player, top-down 2D MVP in **TypeScript + Vite + Phaser 3**.
- Confirmed 2026-12-19: **2D ships first; 3D (Three.js) migration is planned
  phase 2.** Keep `systems/`/`data/` free of Phaser types so the migration is
  a renderer swap (architecture.md §10).
- No backend, no database, no multiplayer, no accounts in MVP (see prd.md §5).
- Working title "GTA Pune" is a **prototype-only name** (Rockstar trademark).
  Never use GTA/Rockstar assets, logos, or branding anywhere in code/art/text.
- Map = compressed mini-Pune, hand-authored JSON. MVP district:
  FC Road ↔ Koregaon Park ↔ Viman Nagar.
- Comedy traffic chaos only — no weapons/gore systems (design.md §13).

## 2. Working rules

- Work on the current milestone in `task.md`; tick boxes as you finish.
  Don't start milestone N+1 systems early "while you're there."
- Small, verifiable steps: every change must leave the game bootable.
  Run `npm run typecheck`, `npm run lint`, `npm test` before declaring done.
- Prefer editing existing files; create new files only where architecture.md
  §2 already expects them. Reuse `systems/` pure logic — don't copy-paste it
  into scenes.
- New npm dependency? Justify it in `memory.md` first (what, why, size cost).
  Default answer is no — Phaser + Vite + TS cover MVP needs.
- UI text: English, with Marathi/Hinglish flavour for signage only.
- Currency formatting: `₹` (rupees). Left-hand traffic everywhere (India).

## 3. Code conventions

- TypeScript `strict`. No `any` in systems/data code; type map/vehicle/mission
  JSON at the loader (architecture.md §5) and validate on boot.
- `systems/` and `data/` are pure logic: **zero Phaser imports there.**
  Scenes/entities call systems; systems never touch the scene graph.
- Naming: PascalCase classes/files for entities/systems (`TrafficAI.ts`),
  camelCase functions, `UPPER_SNAKE` only for true constants.
- All money changes go through `Economy` (single mutation point, reason-tagged).
- All persistence goes through `SaveSystem`; bump version + write migration
  when the save shape changes. Never read/write `localStorage` ad hoc.
- Comments: explain *why* (traffic behaviour, perf trick), not *what*.

## 4. Performance rules (hard constraints — architecture.md §7)

An agent change that breaks these is a regression, even if gameplay works:

1. **Zero allocations in hot loops** (per-frame update): reuse temp vectors/
   objects; no array/object literals, closures, or string building per frame.
2. **Pool entities**: traffic vehicles and pedestrians are spawned/despawned
   only via `Spawner` pools. Never `new`/`destroy` per frame.
3. **Static map stays baked**: buildings/ground/roads render from chunks drawn
   once. Do not add per-building sprites, real-time shadows, or lighting
   filters without a perf measurement + `memory.md` entry.
4. **Broadphase everything**: collisions/queries via `SpatialHash`
   (128 px cells), neighbour checks only. No O(n²) entity loops.
5. **Respect caps**: ≤50 traffic, ≤100 peds, minimap ≤15 Hz, DPR ≤2 mobile.
6. **Assets**: single atlas for dynamic sprites; audio `.ogg`, lazy-loaded;
   keep gzipped bundle < 1.5 MB. It must load in <2 s on 4G.
7. Fixed/clamped timestep (architecture.md §3) — no delta spikes, no tunnelling.

If a feature can't fit the budget, shrink the feature — don't raise the budget
silently. Budget changes require a `memory.md` decision entry with numbers.

## 5. Map & data rules

- Edit the world in `src/data/map.json` / `vehicles.json` / `missions.json` —
  never hardcode positions/stats in scene code.
- Roads are centrelines (polylines); lanes derive from width, traffic on the
  **left**. Buildings: collision rect = sprite rect minus inset (forgiving).
- Landmarks/props are data too (`landmarks[]`, `props[]`), with generic
  signage — no real logos/brands on shops or vehicles.
- Layout may be *inspired* by OpenStreetMap topology. Never embed Google Maps
  tiles/data or traced proprietary geometry. Attribute OSM if traced geometry
  ever ships.
- After any map edit: re-run validation tests (RoadGraph derivation, spawn
  reachability) and drive the full district loop once.

## 6. Content & legal rules

- No Rockstar, Google, or real-brand assets (sprites, audio, logos, trade dress).
- Vehicles/shops use generic names (e.g. "hatchback", "chai stall") evoking
  Pune without copying brands.
- Art/audio: original, CC0/public-domain, or generated. Note the source of any
  external asset in a comment/`memory.md` entry.
- Tone: affectionate comedy about traffic and hustle; never mock people,
  communities, or religions. Ganpati content stays respectful.

## 7. Testing & verification

- Logic-first: RoadGraph, MissionSystem, Economy, SaveSystem, SpatialHash get
  Vitest unit tests. New system ⇒ new tests in the same change.
- Playwright smoke later: boot → no console errors → Play starts the scene.
- Perf: dev FPS overlay (`F1`) + Chrome 4× CPU throttle before calling any
  milestone done; record results in `memory.md`.
- "It compiles" ≠ done. Drive it: enter/exit vehicles, complete a job,
  reload the page, check the save, check the minimap.

## 8. Documentation duties

- `task.md`: tick boxes + note anything descoped.
- `memory.md`: append a dated entry for every decision (choice, alternatives,
  why) — especially stack, scope, budget, or naming changes.
- `prd.md` / `design.md` / `architecture.md`: amend in the same change when
  scope, gameplay, or tech actually changes. Flag open questions (§12 PRD)
  rather than guessing an answer into code.

## 9. Environment notes

- Workspace: `D:\GTA Pune`. Node/npm via Vite scripts in `package.json`.
- If the local shell/toolchain is broken (e.g. PowerShell startup failure),
  say so explicitly, continue with docs/verifiable-by-reading work, and don't
  claim commands ran when they didn't.
- Deploy target is static hosting (Cloudflare Pages preferred); `npm run build`
  output is `dist/`. No server env vars/secrets in the client bundle, ever.
