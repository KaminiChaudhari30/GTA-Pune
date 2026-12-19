# GTA Pune — Game Design Document

Companion docs: `prd.md` (product scope), `architecture.md` (tech),
`task.md` (build order). This file defines *how the game feels and plays*.

- **Working title:** GTA Pune (prototype name only)
- **Genre:** Top-down open-world driving / hustle sandbox (2D MVP)
- **Mood:** Warm, funny, chaotic-but-friendly. Pune traffic as gameplay, not punishment.

---

## 1. Design Pillars

1. **Recognizably Pune** — a player from Pune should say "that's literally
   Swargate traffic" within a minute: autos, PMPML buses, chai stalls,
   Marathi signage, signal chaos, near-miss honking.
2. **Hustle over crime** — you make money delivering people/food/packages,
   not by shooting. Chaos is traffic comedy, not violence.
3. **Fast and light** — instant load, short trips, good on weak devices.
   Every design choice must survive the performance budget.
4. **Compressed but true** — the map is a mini-Pune (~3–5 min to cross),
   but roads, landmarks, and neighbourhood character are faithful in spirit.

## 2. The World

### 2.1 MVP district (first playable map)
A loop connecting three neighbourhoods:

```
Viman Nagar (NE)
     |
FC Road (W/C) —— Koregaon Park (E)
     |                |
  signal junction  Bund Garden edge
  (start area)     (cafes, lane 5–7 flavour)
```

- Start point: FC Road (shops, students, chai stalls).
- KP: cafe-lined streets, parked premium cars, narrow lanes.
- Viman Nagar: wider roads, airport-side traffic, student hostels, dhabas.

### 2.2 Expansion districts (in priority order)
1. **Swargate–Sinhagad Road–Katraj** — bus depot chaos, ghat road start, flooded
   monsoon stretches near Katraj.
2. **Hinjawadi–Baner–Aundh** — IT towers, peak-hour expressway-style jams,
   office courier runs.
3. **Kothrud–Karve Road** — residential calm, college routes.
4. **Hadapsar–Magarpatta–Kharadi** — industrial + IT mix, Nagar Road flyovers.
5. **Pune–Mumbai Expressway stub** — high-speed sprint west toward Lonavala.
6. **Old Pune core** — Shaniwar Wada, Dagdusheth Ganpati, Sarasbaug, Parvati.

### 2.3 Geography rules
- **Mula–Mutha river = hard border**, crossed only at bridges (drawbridge
  chokepoints create natural traffic drama).
- Flyovers/bridges reserved for later districts; MVP uses surface signals.
- Hills/ghats (west) appear only with Sinhagad/Expressway expansion.
- Layout traced *approximately* from OpenStreetMap topology, then compressed
  and simplified. Never copy Google Maps tiles or exact proprietary data.

### 2.4 Landmarks (hand-placed, distinctive silhouettes)
Shaniwar Wada walls, Dagdusheth Ganpati mandal entrance, FC Road shop row,
Koregaon Park cafe street, Hinjawadi IT towers, Sinhagad Fort hill (later),
Khadakwasla Dam (later), Pune Station (later), Sarasbaug pond (later).
Each landmark gets: unique building sprite/colour, Marathi+English sign,
discovery toast on first visit.

## 3. Player Fantasy & Movement

You are a young *jugadu* (resourceful) Pune local who owns nothing but hustle:
you drive whatever vehicle is at hand — your neighbour's Activa, a shared auto,
a friend's hatchback — and earn ₹ job by job.

- **On foot:** walk pavements, cross at zebra crossings, enter any parked/
  stopped vehicle with `E`.
- **Driving feel:** arcade, forgiving. Scooter = nimble, slips through gaps;
  rickshaw = medium, honks everything out of the way; hatchback = stable,
  slower to turn; bus (later) = slow, huge turning circle, unstoppable mass.
- **Signature verbs:** turn, brake, **honk** (`H` — makes AI vehicles/peds
  react, clears a path in a jam), handbrake (`Space`) for tight turns.
- Collisions are soft/comedic: bump, scrape, spin — no gore, no vehicle
  explosions in MVP. Damage = smoke + repair cost.

## 4. Vehicles

| Class | Role | Handling notes | MVP? |
|---|---|---|---|
| Scooter (Activa-like) | Nimble errands | Fast accel, tight turn, no cargo | Yes |
| Motorcycle | Courier | Fastest in traffic, fragile | Yes |
| Auto rickshaw | Taxi jobs | Balanced; iconic look/sound | Yes |
| Hatchback (Swift-like) | Passenger/comfort | Stable, roomy, slower lanes | Yes |
| PMPML bus | Obstacle / later drivable | Very slow, very wide | AI only in MVP |
| Tempo / small truck | Obstacle / later cargo jobs | Slow, boxy | v1.x |
| Compact SUV | Unlock reward | Grip + speed upgrade | v1.x |

Vehicle data lives in `data/vehicles.json` (top speed, accel, grip, turn rate,
fuel use, repair cost, honk radius). Generic names/shapes only — no real logos.

## 5. Traffic & Pedestrians (the real antagonist)

- Road graph: intersections are nodes; vehicles follow lanes (India = drive on
  the **left**), slow for the vehicle ahead, stop at red signals.
- Mix composition per district: ~40% hatchbacks, ~25% autos, ~15% two-wheelers,
  ~10% buses/tempos, ~10% parked flavour.
- **Junction drama:** un-signalled turns, autos stopping mid-road for passengers,
  bus pulling out of a stop — scripted "annoyances" placed at known chokepoints
  (Swargate-style jam in the expansion district).
- Pedestrians walk pavements, wait at crossings, occasionally cross mid-block
  (they dodge — comedic, they dive away rather than being hit).
- Honking from AI in jams, with distance attenuation. No loudness spikes.

## 6. Missions & Jobs

All jobs share one framework (accept → pickup → deliver → payout with bonuses)
parameterized in `data/missions.json`. A job-giver board/pin on the minimap
offers the nearest job type.

| Job | Loop | Skill tested | Flavour |
|---|---|---|---|
| Taxi drop | Pick passenger (station/hostel), drop at destination | Smooth driving, route choice | Rating drops if you crash/scare passenger |
| Food delivery | Collect misal pav / bhakar / chai, deliver hot | Speed vs. spills (tilt meter) | "Misal soggy = angry customer" |
| Courier run | Sick-note/file/parcel to an IT office or college | Long route, deadline | Hinjawadi end-destination runs |
| Expressway sprint (v1.x) | Timed run to expressway exit | Top-speed driving | Night/dusk ambience |
| Ganpati visarjan (event, later) | Slip through procession-blocked roads | Patience + detours | Loud dhol visuals, respectful comedy |

**Fail states are soft:** late = reduced payout; crashed package = partial
payout; only abandoning a job outright fails it. Money is always earnable again.

## 7. Economy & Progression

- Currency: **₹ (rupees)**. Shown in HUD and pause menu.
- Costs: fuel (drains with driving; refill at pumps), repairs (after damage),
  fines (signal jumps, accidents — scaled to offence).
- Progression: reputation ★ (0–5) from ratings; unlocks better-paying jobs and
  drivable vehicles (compact SUV first). No XP bars needed.
- **Heat meter** (Pune-flavoured "wanted"): reckless driving raises attention;
  high heat draws a traffic-police stop → fine. Heat decays when driving clean.
  Replaces GTA-star violence with traffic-law comedy.
- Save: money, reputation, unlocked vehicles, owned-vehicle location; key +
  version in architecture.md §8.

## 8. Controls

| Action | Keyboard | Touch |
|---|---|---|
| Move / drive | WASD or Arrow keys | Left virtual joystick |
| Accelerate / brake-reverse | ↑ / ↓ (or W/S) | Right pedals (▲ gas, ▼ brake) |
| Steer | ← / → (or A/D) | Joystick X |
| Enter/exit vehicle | `E` |context button |
| Honk | `H` | Horn button |
| Handbrake | `Space` | Handbrake button |
| Pause / map | `Esc` / `M` | Pause button |
| Accept job | `F` near job pin | Context button |

Rebinding is out of MVP scope; document keys on the How-to-play screen.

## 9. UI / UX

- **HUD:** top-left ₹ + reputation; top-right heat meter; bottom-left minimap
  (rotating or north-up? — north-up, classic and readable); bottom-right speed
  + fuel/condition bars; centre-top mission banner (objective + distance +
  timer). Context prompt chip ("Press E") appears in-world.
- **Minimap:** roads + player arrow + job/objective pin + destination marker;
  landmark icons after discovery. North-up full-world; `M`/tap expands to a
  labelled map with legend. On touch devices it sits top-left (the joystick
  owns bottom-left). Pins are shape+letter coded, never colour alone.
- **Menus:** title screen (Play / Continue / How to play / Mute), pause overlay.
- **Feedback:** cash popups (`+₹250`), rating stars, toast on landmark discovery,
  damage vignette flash. Juice is cheap (tweens/popups), never particle-heavy.
- All UI text English; signage flavour Marathi/Hinglish ("चहा — Chai", "Misal Pav ₹80").

## 10. Art Direction (2D MVP)

- Flat, warm, slightly-toon top-down sprites; muted concrete palette with
  saturated accents (rickshaw yellow-black, PMPML red/yellow, chai-stall orange).
- One shared sprite atlas; buildings low-detail with rooftop variety (water
  tanks, AC units, billboards) so the city reads "Pune" from above.
- Buildings have collision footprints slightly smaller than sprites (forgiving).
- Daytime only in MVP, with late-afternoon warm grade. Night/monsoon = v1.x.

## 11. Audio

Procedural/simple WebAudio: engine loop pitch by speed, two horn types
(scooter *peep*, rickshaw honk), indicator click for turns in traffic, cash
chime, signal beep, crowd murmur near stations (loop, low volume).
All generated/short licensed-free samples; `.ogg` preferred, lazy-loaded.

## 12. Accessibility & Comfort

- Colour-independent minimap (shapes + labels, not colour alone).
- Mute control always visible; respect OS silent switch on mobile.
- No flashing screens; camera look-ahead capped to avoid motion sickness.
- Pause on tab-hide.

## 13. Design Rules (hard constraints)

1. If it needs >1 new system, it isn't MVP.
2. Every added entity must respect the entity caps in architecture.md §7.
3. No weapon/gore systems in MVP (comedy traffic chaos only).
4. No real-world brand logos (vehicles, shops, PMPML branding is generic-red-bus).
5. Landmark jokes must stay affectionate — mock traffic, never people/culture.
