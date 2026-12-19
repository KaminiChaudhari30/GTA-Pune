# GTA Pune — Technical Architecture

Companion docs: `prd.md`, `design.md`, `task.md`. This file is the contract
every implementation must follow. Numbers in §7 are budgets, not aspirations.

## 1. Stack (MVP)

| Layer | Choice | Rationale |
|---|---|---|
| Language | TypeScript (strict) | One language end-to-end; catches data/logic bugs early |
| Build / dev server | Vite | Instant HMR, tiny production bundles, static output |
| Engine | Phaser 3 (`AUTO`: WebGL → Canvas fallback) | Camera, sprites, input, sound, tilemap built in; ideal for top-down |
| Rendering | WebGL via Phaser, single sprite atlas | Batching → few draw calls (see §4) |
| Physics | Custom arcade vehicle physics + spatial hash | Driving feel is bespoke; no heavy physics engine (Matter/Rapier rejected for MVP) |
| Map data | JSON (`data/map.json`) + baked chunks | Edit without artists; auto collision/minimap (§5) |
| Persistence | `localStorage`, versioned key | Zero backend; save schema in §8 |
| Audio | WebAudio via Phaser Sound | Generated/short free samples, lazy-loaded |
| Tests | Vitest (logic), Playwright (later: smoke) | Traffic graph, missions, economy are pure logic |
| Hosting | Static CDN (Cloudflare Pages / Netlify / Vercel) | Free, edge-cached, shareable link |
| Lint/format | ESLint + Prettier | Consistency across contributors/agents |

**Decision status:** CONFIRMED 2026-12-19 — 2D/Phaser ships first (MVP).
Migration to 3D (Three.js) is the planned phase 2, documented in §10; it
reuses this codebase's JSON data layer and pure-logic `systems/`, swapping
only the renderer (§10 migration rules are therefore binding from day one).

## 2. Repository Layout

```text
GTA Pune/
  index.html                  # Vite entry; mounts #game, HUD DOM shell
  package.json / tsconfig.json / vite.config.ts
  public/assets/              # atlas, sounds (copied as-is, cache-friendly names)
  src/
    main.ts                   # Phaser game config + boot
    scenes/
      BootScene.ts            # load atlas/audio, generate fallback textures
      MenuScene.ts            # title, how-to-play, settings (mute)
      GameScene.ts            # world, camera, main update loop
      HudScene.ts             # parallel scene: HUD, minimap, prompts
    entities/
      Player.ts               # on-foot movement + vehicle enter/exit
      Vehicle.ts              # base: physics, damage, fuel
      TrafficVehicle.ts       # AI driver (road-graph steering)
      Pedestrian.ts           # sidewalk wander/crossing
    systems/
      RoadGraph.ts            # nodes/edges from map data, route queries
      TrafficAI.ts            # lane follow, signals, car-following, honk reactions
      SpatialHash.ts          # broadphase collision queries
      MissionSystem.ts        # job lifecycle, bonuses, payouts
      Economy.ts              # ₹, reputation, fines, heat
      Spawner.ts              # pooled traffic/pedestrian population control
      SaveSystem.ts           # localStorage load/write/migrate
      AudioSystem.ts          # engine loop, horns, chimes
    map/
      MapData.ts              # types + loader/validation for map.json
      MapRenderer.ts          # bakes static chunks + collision bodies (§4)
      Minimap.ts              # pure minimap model: projection, throttle, pins, discovery
      MinimapView.ts          # Phaser render of the model at ≤10 Hz (§4.5/§6)
    data/
      map.json                # roads, buildings, landmarks, spawn zones
      vehicles.json           # vehicle class stats
      missions.json           # job templates
    ui/                       # DOM HUD helpers if needed (touch controls)
    utils/                    # rng (seeded), math, object pool
  tests/                      # Vitest unit tests (systems/)
  docs are at repo root: prd.md design.md architecture.md task.md memory.md agents.md
```

Rule: `systems/` and `data/` must not import Phaser scene classes (pure logic →
unit-testable). Scenes/entities orchestrate; systems compute.

## 3. Runtime Data Flow

```
map.json ──► MapData (validate) ──► MapRenderer (bake chunks, collision bodies)
                              └──► RoadGraph (nodes/edges for AI)
vehicles.json ─► Vehicle stats ─► Player/TrafficVehicle
missions.json ─► MissionSystem ─► Economy (₹/reputation/heat) ─► SaveSystem
GameScene.update ─► systems tick (traffic, peds, missions) ─► Phaser render
```

Fixed logical step: physics/AI update at a fixed 60 Hz accumulator, render
interpolates via Phaser's delta. Simpler acceptable MVP variant: Phaser update
with clamped delta (max 1/30 s) — pick one in the first milestone and stay
consistent; document the choice in `memory.md`.

## 4. Rendering (the speed core)

1. **Bake the static city once at load:** ground, roads, sidewalks, markings,
   and building sprites are drawn into chunked `RenderTexture`s (e.g. 512×512 px
   tiles, so a 6400×6400 world ≈ 169 textures, only visible ones drawn).
   Buildings do **not** render as hundreds of individual sprites per frame.
   *Bridges/flyovers later:* bake per-deck layers with depth ordering.
2. **One texture atlas** for every dynamic sprite (vehicles, peds, props) →
   Phaser batches them into minimal draw calls.
3. **Camera culling:** rely on Phaser visibility + chunk culling; never update
   off-screen AI beyond a cheap "advance along graph" step.
4. **No real-time shadows/lighting filters** in MVP. Fake depth via sprite
   drop-shadow offsets baked or a single cheap shadow texture per vehicle class.
5. **Minimap** renders to a small `RenderTexture`/`Graphics`, refreshed at most
   10–15 Hz, never per frame.
6. Pixel-art crispness: `roundPixels`, nearest-neighbour filtering where
   applicable; DPR capped at 2 on mobile.

## 5. Map Format (`src/data/map.json`)

World units = pixels. `tileSize: 64`. MVP world: 100×100 tiles (6400×6400 px).

```jsonc
{
  "tileSize": 64,
  "size": { "w": 100, "h": 100 },
  "roads": [
    { "id": "fc-main", "points": [[0, 44], [70, 44]], "width": 56, "lanes": 2 }
    // polyline centreline; lane offset derived (±width/4), left-hand traffic
  ],
  "signals": [{ "at": [34, 44], "cycleSec": 18 }],
  "buildings": [
    { "x": 200, "y": 150, "w": 128, "h": 96, "sprite": "shop-row-a",
      "label": "FC Road Shops", "landmark": false }
    // collision footprint = rect shrunk by `inset` (default 8px) — forgiving
  ],
  "landmarks": [{ "x": 900, "y": 300, "radius": 120, "name": "Koregaon Park" }],
  "spawnZones": {
    "traffic": [{ "roadId": "fc-main", "t": 0.2 }],
    "playerStart": { "x": 320, "y": 2800 },
    "jobs": [{ "kind": "taxi", "x": 400, "y": 2900 }]
  },
  "props": [{ "kind": "chai-stall", "x": 340, "y": 2760 }]
}
```

Validation at load (BootScene): unique road ids, points in-bounds, buildings
not overlapping road polylines (warn, don't crash). Invalid data = console
error + fallback empty map in dev; failing test in CI.

**RoadGraph derivation:** every polyline vertex = node; intersections computed
where polylines cross/touch (within epsilon) → split edges there. AI routes =
shortest path (Dijkstra/A*) over this graph, recomputed only on spawn/despawn.

Later migration path: author maps in **Tiled** and export to this same JSON
shape; do not adopt Tiled's runtime format directly.

## 6. Gameplay Systems (implementation notes)

- **Vehicle physics (custom arcade):** bicycle-lite model — heading, velocity
  decomposed into forward/lateral, lateral grip kills sideways slide (grip per
  class), throttle/brake curves, handbrake lowers grip, reverse cap. Collisions
  resolved against building rects + circle-vs-circle vs vehicles/peds via
  `SpatialHash` (cell = 128 px; query neighbours only).
- **TrafficAI:** follow current edge toward target node at lane offset
  (left side); simple IDM-ish car-following (decelerate if gap < safe);
  stop at red signal nodes; random turn choice at nodes weighted by route;
  despawn/recycle beyond camera+margin via `Spawner` + object pools.
- **Pedestrians:** pavement polylines (road offset ±(width/2+12)); wander
  along, cross at zebras when path clear, else wait. Panic-dodge on vehicle
  proximity (they always "win" — comedic, no hit logic).
- **Missions:** state machine `offered → pickup → delivering → dropped →
  paid`; distance/timer/bonus computed in `MissionSystem` (pure, tested);
  navigation pin = straight-line arrow + minimap marker (no full GPS path in MVP).
- **Economy/Heat:** all money mutations through `Economy.add(m, reason)` for
  auditability in tests; heat 0–100, decays clean driving, gates police-stop
  event (fine + short input freeze, no pursuit AI in MVP).
- **Save:** see §8. Autosave on job completion, purchase, pause, and every 15 s.

## 7. Performance Budgets (hard limits)

| Metric | Budget |
|---|---|
| Frame rate | 60 FPS desktop; ≥30 FPS on 4× CPU-throttled Chrome (budget-phone proxy) |
| Initial load | < 2 s on 4G; JS+assets < 1.5 MB gzipped total for MVP |
| Draw calls (typical frame) | < 80 visible dynamic + baked chunks |
| Traffic vehicles active | ≤ 50 (pooled; more only if FPS counter proves headroom) |
| Pedestrians active | ≤ 100 (pooled) |
| Per-frame allocation | Zero in hot loops: reuse vectors/temp objects, pool entities |
| Memory | < 200 MB tab memory; audio lazy-loaded, `.ogg` |
| Minimap refresh | ≤ 15 Hz |
| Physics step | Fixed/clamped delta; tunnelling check: max displacement < min radius |

Enforcement: dev FPS overlay (draw calls from Phaser renderer info), Chrome
Performance panel pass per milestone, `task.md` perf checklist items gate merges.

## 8. Persistence (`localStorage`)

- Key: `gta-pune-save-v1` → JSON: `{ version, money, reputation, heat,
  unlockedVehicles[], ownedVehicle {class,x,y}, position, stats {jobsDone,
  finesPaid}, settings {muted} }`.
- `SaveSystem` owns load/save/migrate; strict version bump + migration fn.
- Corrupt/missing save → fresh defaults, never crash. Settings (mute) may live
  in a separate key `gta-pune-settings-v1`.

## 9. Testing & Tooling

- **Unit (Vitest):** RoadGraph derivation, MissionSystem payouts, Economy
  rules, SaveSystem round-trip/migration, SpatialHash queries. Run in CI.
- **Smoke (Playwright, phase 2):** page loads, canvas non-blank, no console
  errors, Play button starts GameScene.
- **Manual perf pass:** 4× CPU throttle + Moto-G-class device emulation per
  release; record FPS in `memory.md` under the milestone.
- Scripts: `npm run dev | build | preview | test | lint | typecheck`.

## 10. Future Paths (documented, not built)

- **3D migration (CONFIRMED plan, phase 2 after 2D MVP):** new Three.js
  renderer consuming the identical `map.json` semantics (roads as polylines →
  extruded ribbons; buildings → boxes with per-building height/colour added to
  the schema) and all `systems/` logic unchanged. Rules binding from day one
  so migration stays a renderer swap: (a) zero Phaser/Three.js types inside
  `systems/` + `data/`; (b) seeded RNG + fixed-step sim; (c) entity state
  (pos/heading/speed) kept renderer-neutral, scenes only *draw* state.
  3D gets its own perf budget (instancing/merged geometry, ≤~200 draw calls
  target) and PRD revision; never merge 3D rendering into the 2D scene.
- **Multiplayer:** Node + Colyseus authoritative server mirroring the fixed-step
  sim; PostgreSQL for accounts/leaderboards. Architected-for via: pure
  `systems/`, seeded RNG, JSON schemas — not built now.
- **PWA:** manifest + service worker precache (Vite PWA) after MVP stability.

## 11. Deployment

`npm run build` → `dist/` static files → deploy to Cloudflare Pages (preferred)
or Netlify/Vercel. Cache-bust via Vite hashes; long-cache `assets/`, no-cache
`index.html`. No environment secrets in client bundle. No analytics in MVP
(optional privacy-respecting beacon later, with disclosure).

## 12. Security / Privacy (MVP scope)

- Static-only: no accounts, no user data leaves the device, saves are local.
- No third-party trackers/ads in prototype. If analytics added → disclose in UI.
- All maps/art/audio original, CC0/public-domain, or OpenStreetMap-derived
  (attribute OSM if traced geometry ships). Never Rockstar/Google assets.
