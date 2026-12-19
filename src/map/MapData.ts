/**
 * Map schema + validation for src/data/map.json (architecture.md §5).
 * Pure TypeScript — no Phaser imports — so the planned 3D migration can
 * reuse this exact data layer. World units are pixels, y down.
 *
 * Authoring convenience: buildings are explicit rects. Roads are centreline
 * polylines; lanes/sidewalks derive from `width` (left-hand traffic).
 */

export interface RoadDef {
  id: string;
  points: [number, number][];
  width: number;
  lanes?: number;
}

export interface BuildingDef {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Renderer palette key: house | hostel | office | it-block | shop-row | cafe | hotel */
  kind: string;
}

export interface LandmarkDef {
  name: string;
  x: number;
  y: number;
}

export interface PropDef {
  kind: string; // 'tree' | 'chai-stall'
  x: number;
  y: number;
}

export interface SignalDef {
  x: number;
  y: number;
}

export interface TrafficSpawnDef {
  roadId: string;
  /** 0..1 along the road's total polyline length. */
  t: number;
}

export interface JobSpawnDef {
  kind: string; // 'taxi' | 'food' | 'courier'
  x: number;
  y: number;
}

export interface GameMap {
  tileSize: number;
  size: { w: number; h: number }; // in tiles
  roads: RoadDef[];
  signals: SignalDef[];
  buildings: BuildingDef[];
  landmarks: LandmarkDef[];
  props: PropDef[];
  spawnZones: {
    playerStart: { x: number; y: number };
    traffic: TrafficSpawnDef[];
    jobs: JobSpawnDef[];
  };
}

/** Extra clearance (px) required between a building and a road centreline,
 * beyond the road's half-width, so the sidewalk band stays clear. */
const SIDEWALK_CLEARANCE = 6;

type Pt = { x: number; y: number };

function pointSegDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = a.x + t * dx - p.x;
  const cy = a.y + t * dy - p.y;
  return Math.hypot(cx, cy);
}

function orient(a: Pt, b: Pt, c: Pt): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function segsIntersect(p1: Pt, p2: Pt, p3: Pt, p4: Pt): boolean {
  const d1 = orient(p3, p4, p1);
  const d2 = orient(p3, p4, p2);
  const d3 = orient(p1, p2, p3);
  const d4 = orient(p1, p2, p4);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

function segSegDist(p1: Pt, p2: Pt, p3: Pt, p4: Pt): number {
  if (segsIntersect(p1, p2, p3, p4)) return 0;
  return Math.min(
    pointSegDist(p1, p3, p4),
    pointSegDist(p2, p3, p4),
    pointSegDist(p3, p1, p2),
    pointSegDist(p4, p1, p2),
  );
}

/** Minimum distance between a segment and an axis-aligned rect (0 if inside/crossing). */
export function segRectDist(a: Pt, b: Pt, r: { x: number; y: number; w: number; h: number }): number {
  const inside = (p: Pt) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
  if (inside(a) || inside(b)) return 0;
  const tl = { x: r.x, y: r.y };
  const tr = { x: r.x + r.w, y: r.y };
  const br = { x: r.x + r.w, y: r.y + r.h };
  const bl = { x: r.x, y: r.y + r.h };
  return Math.min(
    segSegDist(a, b, tl, tr),
    segSegDist(a, b, tr, br),
    segSegDist(a, b, br, bl),
    segSegDist(a, b, bl, tl),
  );
}

function fail(msg: string): never {
  throw new Error(`Invalid map: ${msg}`);
}

function inBounds(p: Pt, maxX: number, maxY: number, what: string): void {
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x < 0 || p.y < 0 || p.x > maxX || p.y > maxY) {
    fail(`${what} point (${p.x},${p.y}) out of bounds ${maxX}x${maxY}`);
  }
}

/**
 * Validates raw JSON into a GameMap. Throws with a precise message on the
 * first problem — boot fails loudly in dev, and `npm test` guards the data.
 */
export function validateMap(input: unknown): GameMap {
  const map = input as GameMap;
  if (!map || typeof map !== 'object') fail('map is not an object');
  if (!(map.tileSize > 0)) fail('tileSize must be positive');
  if (!(map.size?.w > 0) || !(map.size?.h > 0)) fail('size.w/size.h must be positive');
  const maxX = map.size.w * map.tileSize;
  const maxY = map.size.h * map.tileSize;

  if (!Array.isArray(map.roads) || map.roads.length === 0) fail('roads must be a non-empty array');
  const roadIds = new Set<string>();
  for (const road of map.roads) {
    if (!road.id || roadIds.has(road.id)) fail(`duplicate/empty road id "${road.id}"`);
    roadIds.add(road.id);
    if (!Array.isArray(road.points) || road.points.length < 2) {
      fail(`road "${road.id}" needs at least 2 points`);
    }
    if (!(road.width >= 40 && road.width <= 240)) {
      fail(`road "${road.id}" width ${road.width} outside 40..240`);
    }
    for (const [x, y] of road.points) inBounds({ x, y }, maxX, maxY, `road "${road.id}"`);
  }

  if (!Array.isArray(map.buildings)) fail('buildings must be an array');
  map.buildings.forEach((b, i) => {
    if (!(b.w > 0) || !(b.h > 0)) fail(`building ${i} has non-positive size`);
    if (!b.kind) fail(`building ${i} missing kind`);
    if (b.x < 0 || b.y < 0 || b.x + b.w > maxX || b.y + b.h > maxY) {
      fail(`building ${i} (${b.kind} at ${b.x},${b.y}) out of bounds`);
    }
    for (const road of map.roads) {
      for (let s = 0; s < road.points.length - 1; s++) {
        const a = { x: road.points[s][0], y: road.points[s][1] };
        const c = { x: road.points[s + 1][0], y: road.points[s + 1][1] };
        const d = segRectDist(a, c, b);
        if (d < road.width / 2 + SIDEWALK_CLEARANCE) {
          fail(
            `building ${i} (${b.kind} at ${b.x},${b.y}) overlaps road "${road.id}" ` +
              `(clearance ${d.toFixed(1)}px < ${(road.width / 2 + SIDEWALK_CLEARANCE).toFixed(1)}px)`,
          );
        }
      }
    }
  });

  for (const lm of map.landmarks ?? []) inBounds(lm, maxX, maxY, `landmark "${lm.name}"`);
  for (const sg of map.signals ?? []) inBounds(sg, maxX, maxY, 'signal');
  inBounds(map.spawnZones.playerStart, maxX, maxY, 'playerStart');
  for (const t of map.spawnZones.traffic ?? []) {
    if (!roadIds.has(t.roadId)) fail(`traffic spawn references unknown road "${t.roadId}"`);
    if (t.t < 0 || t.t > 1) fail(`traffic spawn t=${t.t} outside 0..1`);
  }
  return map;
}
