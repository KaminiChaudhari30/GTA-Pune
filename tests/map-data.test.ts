import { describe, expect, it } from 'vitest';
import mapJson from '../src/data/map.json';
import { validateMap, type GameMap } from '../src/map/MapData';

function cloneMap(): GameMap {
  return JSON.parse(JSON.stringify(mapJson)) as GameMap;
}

describe('shipped map.json', () => {
  it('validates cleanly', () => {
    const map = validateMap(mapJson);
    expect(map.roads.length).toBeGreaterThanOrEqual(9);
    expect(map.buildings.length).toBeGreaterThanOrEqual(60);
    expect(map.signals.length).toBeGreaterThanOrEqual(4);
    expect(map.landmarks.map((l) => l.name)).toContain('Koregaon Park');
  });

  it('keeps playerStart inside the world', () => {
    const map = validateMap(mapJson);
    const maxX = map.size.w * map.tileSize;
    const maxY = map.size.h * map.tileSize;
    expect(map.spawnZones.playerStart.x).toBeGreaterThanOrEqual(0);
    expect(map.spawnZones.playerStart.x).toBeLessThanOrEqual(maxX);
    expect(map.spawnZones.playerStart.y).toBeGreaterThanOrEqual(0);
    expect(map.spawnZones.playerStart.y).toBeLessThanOrEqual(maxY);
  });
});

describe('validateMap rejects bad data', () => {
  it('rejects a building placed on a road', () => {
    const bad = cloneMap();
    // Centred on fc-road (y=3300): clearance 0.
    bad.buildings.push({ x: 1000, y: 3240, w: 200, h: 120, kind: 'house' });
    expect(() => validateMap(bad)).toThrow(/overlaps road "fc-road"/);
  });

  it('rejects road points outside the world', () => {
    const bad = cloneMap();
    bad.roads[0].points[0] = [-10, 0];
    expect(() => validateMap(bad)).toThrow(/out of bounds/);
  });

  it('rejects traffic spawns on unknown roads', () => {
    const bad = cloneMap();
    bad.spawnZones.traffic.push({ roadId: 'no-such-road', t: 0.5 });
    expect(() => validateMap(bad)).toThrow(/unknown road/);
  });
});
