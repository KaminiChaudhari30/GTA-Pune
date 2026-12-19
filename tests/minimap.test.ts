import { describe, expect, it } from 'vitest';
import mapJson from '../src/data/map.json';
import { validateMap } from '../src/map/MapData';
import {
  MINIMAP_REFRESH_MS,
  buildMinimapPins,
  createMinimapProjection,
  distanceMetres,
  isMinimapRefreshDue,
  minimapLength,
  updateLandmarkDiscovery,
  worldToMinimap,
} from '../src/map/Minimap';

describe('minimap projection', () => {
  it('maps world corners and centre into a square panel', () => {
    const proj = createMinimapProjection(10, 20, 200, 200, 6400, 6400);
    const out = { x: 0, y: 0 };
    worldToMinimap(proj, 0, 0, out);
    expect(out).toEqual({ x: 10, y: 20 });
    worldToMinimap(proj, 6400, 6400, out);
    expect(out).toEqual({ x: 210, y: 220 });
    worldToMinimap(proj, 3200, 3200, out);
    expect(out).toEqual({ x: 110, y: 120 });
  });

  it('centres a non-square world and clamps out-of-world points', () => {
    // 200x100 world in a 200x200 panel: scale 1, vertical centre at y+50.
    const proj = createMinimapProjection(0, 0, 200, 200, 200, 100);
    const out = { x: 0, y: 0 };
    worldToMinimap(proj, 0, 0, out);
    expect(out).toEqual({ x: 0, y: 50 });
    worldToMinimap(proj, -500, 9999, out);
    expect(out.x).toBe(0);
    expect(out.y).toBe(200);
  });

  it('scales world lengths by the projection scale', () => {
    const proj = createMinimapProjection(0, 0, 192, 192, 6400, 6400);
    expect(minimapLength(proj, 6400)).toBeCloseTo(192);
    expect(minimapLength(proj, 100)).toBeCloseTo(3);
  });
});

describe('minimap refresh throttle', () => {
  it('is due immediately first time and after backwards time', () => {
    expect(isMinimapRefreshDue(-1, 0)).toBe(true);
    expect(isMinimapRefreshDue(1000, 500)).toBe(true);
  });

  it('holds inside the interval and fires at the boundary (<= 15 Hz budget)', () => {
    expect(MINIMAP_REFRESH_MS).toBeGreaterThanOrEqual(1000 / 15);
    expect(isMinimapRefreshDue(1000, 1000 + MINIMAP_REFRESH_MS - 1)).toBe(false);
    expect(isMinimapRefreshDue(1000, 1000 + MINIMAP_REFRESH_MS)).toBe(true);
  });
});

describe('buildMinimapPins', () => {
  it('builds job, fuel, garage and landmark pins from the shipped map', () => {
    const map = validateMap(mapJson);
    const pins = buildMinimapPins(map);
    const byKind = (k: string) => pins.filter((p) => p.kind === k);

    expect(byKind('taxi')).toHaveLength(1);
    expect(byKind('food')).toHaveLength(1);
    expect(byKind('courier')).toHaveLength(1);
    expect(byKind('fuel')).toHaveLength(2);
    expect(byKind('garage')).toHaveLength(1);
    expect(byKind('landmark')).toHaveLength(map.landmarks.length);
    expect(byKind('landmark').map((p) => p.landmarkIndex)).toEqual([0, 1, 2]);
    for (const pin of pins) {
      expect(pin.x).toBeGreaterThanOrEqual(0);
      expect(pin.y).toBeGreaterThanOrEqual(0);
      expect(pin.label.length).toBeGreaterThan(0);
    }
  });

  it('places the garage pin at the garage building centre', () => {
    const map = validateMap(mapJson);
    const garage = map.buildings.find((b) => b.kind === 'garage');
    const pin = buildMinimapPins(map).find((p) => p.kind === 'garage');
    expect(garage).toBeDefined();
    expect(pin?.x).toBe(garage!.x + garage!.w / 2);
    expect(pin?.y).toBe(garage!.y + garage!.h / 2);
  });
});

describe('landmark discovery', () => {
  it('discovers within radius, stays discovered, ignores far points', () => {
    const landmarks = [
      { x: 100, y: 100 },
      { x: 5000, y: 5000 },
    ];
    const discovered = new Set<number>();
    expect(updateLandmarkDiscovery(landmarks, 200, 100, 480, discovered)).toBe(true);
    expect([...discovered]).toEqual([0]);
    // Second call at the same spot: nothing new.
    expect(updateLandmarkDiscovery(landmarks, 200, 100, 480, discovered)).toBe(false);
    // Walking away does not undiscover.
    expect(updateLandmarkDiscovery(landmarks, 6000, 6000, 480, discovered)).toBe(false);
    expect(discovered.has(0)).toBe(true);
    expect(discovered.has(1)).toBe(false);
  });

  it('uses an inclusive radius boundary', () => {
    const discovered = new Set<number>();
    updateLandmarkDiscovery([{ x: 480, y: 0 }], 0, 0, 480, discovered);
    expect(discovered.has(0)).toBe(true);
  });
});

describe('distanceMetres', () => {
  it('converts using the ~800 m compressed district scale', () => {
    expect(distanceMetres(0, 0, 6400, 0, 6400)).toBeCloseTo(800);
    expect(distanceMetres(0, 0, 3200, 0, 6400)).toBeCloseTo(400);
    expect(distanceMetres(5, 5, 5, 5, 6400)).toBe(0);
  });
});
