# GTA Pune — Product Requirements Document (PRD)

- **Working title:** GTA Pune (prototype name only — see Legal risk in §10)
- **Status:** Pre-development. No code scaffolded yet.
- **Date:** 2026-12-19
- **Platform:** Browser (desktop + mobile), no install/download

---

## 1. Vision

A fast, browser-based open-world driving game set in a compressed, recognizable
Pune. The fantasy is not American-style crime — it is surviving Pune traffic and
making money through everyday hustle: rickshaw/taxi drops, food delivery,
courier runs, and expressway races, surrounded by chai stalls, PMPML buses,
monsoon streets, and Marathi street flavour.

**One-line pitch:** *Drive, deliver, and hustle through a mini-Pune — FC Road to
Koregaon Park to Hinjawadi — in under 3 minutes per trip.*

## 2. Problem / Opportunity

- GTA-style open worlds exist for US cities; none capture Indian daily traffic life.
- Pune has a dense, instantly recognizable identity (landmarks, autos, PMPML
  buses, IT parks, Ganpati culture, misal/chai food runs, the Expressway).
- Browser games spread via a shareable link (WhatsApp/college groups) with zero
  install friction — ideal for the Indian student/young-worker audience.
- A full 3D GTA clone is too heavy/slow for budget devices. A polished 2D
  top-down version can be fun, fast, and shippable in weeks.

## 3. Target Users

| Segment | Notes |
|---|---|
| Pune residents / Maharashtra youth (16–35) | Instant recognition of streets, food, vehicles |
| College students | Short sessions, link-sharing, low-end phones/laptops |
| Indian diaspora / others curious about Pune | Cultural novelty, recognizable "desi traffic" chaos |

Primary device assumption: budget Android phone or modest laptop, shared/low
bandwidth connections. Performance is a feature, not a nice-to-have.

## 4. Goals (MVP)

1. One playable Pune district: **FC Road → Koregaon Park → Viman Nagar** loop.
2. Walk/drive freely, enter/exit vehicles, believable traffic (cars, rickshaws,
   PMPML bus, bikes) following roads and turning at intersections.
3. Three repeatable mission types: **Taxi drop, Food delivery, Courier run**.
4. Economy loop: earn ₹, spend on fuel/repair/unlocks; local save.
5. Run at 60 FPS desktop / 30–60 FPS budget Android; load < 2 s on 4G.
6. Shareable static web build (single link, no account).

## 5. Non-Goals (explicitly out of MVP)

- Full Pune map, multiple cities, or 1:1 real-scale map.
- 3D graphics (future option, §11).
- Multiplayer, accounts, leaderboards, backend/database.
- Firearms/gore as core gameplay; monetization/ads/IAP.
- Published/commercial use of the name "GTA" (Rockstar trademark risk).
- Exact replication of real brands/logos on vehicles/shops.

## 6. Core Loop

```
Explore district → Receive/accept job (taxi / delivery / courier)
→ Drive through live traffic → Complete drop-off → Earn ₹ + reputation
→ Spend on fuel, repairs, vehicle unlocks → Take harder jobs / new roads
```

Secondary loops: free-roam chaos (horn, near-misses, traffic-jam dodging),
landmark discovery, Expressway sprint (post-MVP).

## 7. Functional Requirements (MoSCoW)

### Must have (MVP)
- Browser entry page + menu (Play, How to play, Settings: mute).
- Top-down world: one district, road network, sidewalks, buildings w/ collision,
  river/bridge optional in MVP district if it falls inside bounds.
- Player on foot (WASD/arrows) + at least 3 drivable vehicle classes
  (auto rickshaw, scooter/bike, hatchback). Enter/exit with `E`.
- Traffic AI: 30–50 vehicles on road graph, intersection turns, basic
  car-following/stop-at-signal behaviour.
- Pedestrians on sidewalks (~100 max), simple wander/cross behaviour.
- Signals at major intersections.
- Missions: taxi, food delivery, courier — accept, navigate (minimap + arrow),
  timer/fragility bonuses, payout.
- Economy: ₹ balance, fuel consumption, repair cost, fines for reckless
  driving; persisted in `localStorage`.
- HUD: minimap, ₹, speed, mission objective/distance, vehicle health/fuel.
- Touch controls (virtual joystick + buttons) for mobile.
- Pause, mute, restart-from-save.
- Dev FPS counter + performance budget enforcement (see architecture.md).
- Landmarks/signage flavour: Dagdusheth, FC Road shops, KP cafes, chai stalls.

### Should have (v1.x, right after MVP)
- PMPML bus + tempo as drivable/AI vehicles.
- Wanted/attention meter ("traffic/police heat") for collisions & wrong-side
  driving; fines or forced stop.
- Expressway exit road + timed sprint race to Lonavala direction.
- Day ambience variation + monsoon mode (wet roads, slower grip, puddle zones).
- Vehicle unlocks (better/faster classes) purchasable with ₹.
- Sound: engine, horn (essential Pune flavour), indicator/cash-register chime.

### Could have (later)
- Ganpati Visarjan event mission (blocked roads, procession, timed delivery).
- Sinhagad Road ghat stretch, Katraj–Kondhwa roads, Hinjawadi IT district
  expansion; airport/Nagar Road district.
- Story-ish mission chain with recurring characters (chaiwala, rickshaw union
  boss, IT engineer late for standup).
- Photo/landmark collectibles, hidden chai-stall easter eggs.

### Won't have (unless scope is formally revised)
- Multiplayer, accounts/login, chat.
- Real-money purchases in the prototype phase.
- Photoreal or 1:1-scale replication of Pune.

## 8. Content Scope

- **MVP map:** ~100×100 tiles @ 64 px (≈ 800×800 m in 3D terms). One district.
- **Vehicles:** rickshaw, scooter, bike, hatchback (MVP); bus, tempo, compact
  SUV, truck (v1.x).
- **Missions (MVP):** taxi drop, misal/chai food delivery, Hinjawadi-style
  courier run — all parameterized by pickup/dropoff/time bonus.
- **Languages:** English UI; Marathi/Hinglish flavour text on signage/radio.

## 9. Success Metrics (prototype)

- Playable end-to-end build loads in < 2 s on 4G (Lighthouse-style check).
- Sustained ≥ 30 FPS on a 4× CPU-throttled browser (budget-phone proxy).
- A new player completes a delivery mission within 5 minutes of first load,
  without instructions beyond the How-to-play screen.
- Zero backend cost to host (static CDN).

## 10. Risks & Constraints

| Risk | Impact | Mitigation |
|---|---|---|
| "GTA" trademark (Rockstar) | Cannot publish commercially under this name | Prototype/private use only; rename before any public release (e.g. working alt: *Pune: Streets of Chai*) |
| Scope creep (whole Pune, 3D) | Months of delay, slow game | MVP = 1 district, 2D; expansions are district-by-district |
| Performance on budget devices | Unplayable for target audience | Performance budgets + baked map + pooling (architecture.md §7) |
| Copyrighted assets/maps | Legal takedown | No Rockstar assets; no Google Maps tiles; OpenStreetMap-derived layout is open data (attribution if traced); original/procedural art |
| Brand logos on vehicles/shops | Trademark issues | Generic vehicle/shop names inspired by, not copying, real brands |

## 11. Future Directions (post-MVP, not committed)

- **3D migration (planned phase 2, confirmed 2026-12-19):** Three.js low-poly
  version reusing the same JSON map data and pure-logic systems,
  TypeScript/Vite codebase; separate scope/performance budget and its own
  PRD revision before work starts. 2D MVP is not throwaway — see
  architecture.md §10 migration rules.
- **Multiplayer:** Node.js + Colyseus authoritative server, PostgreSQL accounts
  — only if single-player proves demand.
- **Native wrappers:** PWA install today; no app-store build in prototype phase.

## 12. Open Questions

1. ~~Confirm 2D top-down (Phaser) vs. 3D (Three.js) for MVP.~~ **RESOLVED 2026-12-19: 2D top-down (Phaser) ships first; planned migration to 3D (Three.js) afterwards, reusing the same JSON map + pure-logic systems.**
2. Final public name if released beyond prototype (rename required, §10).
3. Keep chaos comedic/mild (no weapons) — assumed yes for MVP; confirm.
4. Monetization: assumed none for prototype; confirm before any release.
5. Mobile-first or desktop-first polish order? *[Assumption: equal; touch controls are Must-have]*
