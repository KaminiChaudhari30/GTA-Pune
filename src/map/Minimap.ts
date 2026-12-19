/**
 * Minimap model (pure TS — zero Phaser imports, per architecture.md §2/§10):
 * projection, refresh throttle, pin building and landmark discovery.
 * The Phaser drawing lives in MinimapView.ts; HudScene polls a reused
 * MinimapSnapshot filled by GameScene (no per-frame allocations).
 *
 * North-up, full-world view (design.md §9): the whole 6400x6400 district
 * fits the panel, so roads, pins and the camera viewport rect read at a
 * glance on the small HUD minimap and again on the expanded M-map.
 */
import type { GameMap } from './MapData';

/** Small HUD panel size (px, square). */
export const MINIMAP_SIZE = 192;
/** Expanded (M) panel size (px, square). */
export const MINIMAP_EXPANDED_SIZE = 560;
/** Refresh throttle: 10 Hz, inside the ≤15 Hz budget (architecture.md §7). */
export const MINIMAP_REFRESH_MS = 100;
/** Player within this range of a landmark point discovers it (world px). */
export const LANDMARK_DISCOVERY_RADIUS = 480;

export type MinimapPinKind = 'taxi' | 'food' | 'courier' | 'fuel' | 'garage' | 'landmark';

export interface MinimapPin {
  kind: MinimapPinKind;
  x: number;
  y: number;
  label: string;
  /** Index into GameMap.landmarks for landmark pins, otherwise -1. */
  landmarkIndex: number;
}

/** Mission destination set by MissionSystem (M4); null when no active job. */
export interface MinimapObjective {
  x: number;
  y: number;
  label: string;
}

export interface MinimapSnapshot {
  worldW: number;
  worldH: number;
  roads: GameMap['roads'];
  buildings: GameMap['buildings'];
  playerX: number;
  playerY: number;
  /** Heading, radians, 0 = east, positive clockwise (y-down world). */
  angleRad: number;
  inVehicle: boolean;
  camera: { x: number; y: number; w: number; h: number };
  hasCamera: boolean;
  pins: MinimapPin[];
  objective: MinimapObjective | null;
  discoveredLandmarks: ReadonlySet<number>;
}

/** Reused, HudScene-owned snapshot; GameScene.fillMinimapSnapshot writes it. */
export function createMinimapSnapshot(): MinimapSnapshot {
  return {
    worldW: 0,
    worldH: 0,
    roads: [],
    buildings: [],
    playerX: 0,
    playerY: 0,
    angleRad: 0,
    inVehicle: false,
    camera: { x: 0, y: 0, w: 0, h: 0 },
    hasCamera: false,
    pins: [],
    objective: null,
    discoveredLandmarks: new Set<number>(),
  };
}

export interface MinimapProjection {
  x: number;
  y: number;
  w: number;
  h: number;
  worldW: number;
  worldH: number;
  scale: number;
}

/** Fit the whole world into a panel rect, preserving aspect, centred. */
export function createMinimapProjection(
  x: number,
  y: number,
  w: number,
  h: number,
  worldW: number,
  worldH: number,
): MinimapProjection {
  const scale = worldW > 0 && worldH > 0 ? Math.min(w / worldW, h / worldH) : 0;
  return { x, y, w, h, worldW, worldH, scale };
}

/**
 * World point -> panel point via a reused `out` object (zero allocation).
 * Points outside the world clamp to the panel edges, so pins drawn at the
 * border never spill onto the HUD.
 */
export function worldToMinimap(
  proj: MinimapProjection,
  wx: number,
  wy: number,
  out: { x: number; y: number },
): { x: number; y: number } {
  const drawnW = proj.worldW * proj.scale;
  const drawnH = proj.worldH * proj.scale;
  const ox = proj.x + (proj.w - drawnW) / 2;
  const oy = proj.y + (proj.h - drawnH) / 2;
  out.x = Math.max(proj.x, Math.min(proj.x + proj.w, ox + wx * proj.scale));
  out.y = Math.max(proj.y, Math.min(proj.y + proj.h, oy + wy * proj.scale));
  return out;
}

/** Scale a world length (road width, camera rect) into panel px. */
export function minimapLength(proj: MinimapProjection, worldLen: number): number {
  return worldLen * proj.scale;
}

/** True when at least MINIMAP_REFRESH_MS elapsed since the last redraw. */
export function isMinimapRefreshDue(lastMs: number, nowMs: number): boolean {
  return lastMs < 0 || nowMs < lastMs || nowMs - lastMs >= MINIMAP_REFRESH_MS;
}

const JOB_LABELS: Record<string, string> = {
  taxi: 'Taxi job',
  food: 'Food job',
  courier: 'Courier job',
};

/**
 * Static pins from map data, built once at scene create: job offers
 * (spawnZones.jobs), petrol pumps (fuel-pump props), the garage building
 * centre, and landmarks. Mission destination pins arrive separately via
 * MinimapSnapshot.objective when MissionSystem lands (M4).
 */
export function buildMinimapPins(map: GameMap): MinimapPin[] {
  const pins: MinimapPin[] = [];
  for (const job of map.spawnZones.jobs ?? []) {
    const label = JOB_LABELS[job.kind];
    if (!label) continue;
    pins.push({ kind: job.kind as MinimapPinKind, x: job.x, y: job.y, label, landmarkIndex: -1 });
  }
  for (const prop of map.props ?? []) {
    if (prop.kind === 'fuel-pump') {
      pins.push({ kind: 'fuel', x: prop.x, y: prop.y, label: 'Petrol', landmarkIndex: -1 });
    }
  }
  for (const b of map.buildings ?? []) {
    if (b.kind === 'garage') {
      pins.push({
        kind: 'garage',
        x: b.x + b.w / 2,
        y: b.y + b.h / 2,
        label: 'Repair',
        landmarkIndex: -1,
      });
    }
  }
  (map.landmarks ?? []).forEach((lm, i) => {
    pins.push({ kind: 'landmark', x: lm.x, y: lm.y, label: lm.name, landmarkIndex: i });
  });
  return pins;
}

/**
 * Adds every landmark within `radius` of (x, y) to `discovered` (monotonic:
 * once discovered, stays discovered this session). Returns true if any
 * landmark was newly discovered. Persistence arrives with SaveSystem (M4).
 */
export function updateLandmarkDiscovery(
  landmarks: ReadonlyArray<{ x: number; y: number }>,
  x: number,
  y: number,
  radius: number,
  discovered: Set<number>,
): boolean {
  let added = false;
  for (let i = 0; i < landmarks.length; i++) {
    if (discovered.has(i)) continue;
    const dx = landmarks[i].x - x;
    const dy = landmarks[i].y - y;
    if (dx * dx + dy * dy <= radius * radius) {
      discovered.add(i);
      added = true;
    }
  }
  return added;
}

/**
 * Approximate real-world distance for HUD labels. The compressed district
 * is ≈800 m across (memory.md D3), so metres = worldPx * 800 / worldW.
 */
export function distanceMetres(ax: number, ay: number, bx: number, by: number, worldW: number): number {
  if (!(worldW > 0)) return 0;
  return Math.hypot(bx - ax, by - ay) * (800 / worldW);
}
