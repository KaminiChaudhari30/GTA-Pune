import { describe, expect, it } from 'vitest';
import mapJson from '../src/data/map.json';
import { validateMap } from '../src/map/MapData';
import { buildRoadGraph } from '../src/systems/RoadGraph';
import { TrafficSpawner } from '../src/systems/Spawner';
import { createTrafficAI } from '../src/systems/TrafficAI';
import { mulberry32 } from '../src/utils/rng';

const graph = buildRoadGraph(validateMap(mapJson));

function distToSegment(
  px: number,
  py: number,
  a: { x: number; y: number },
  b: { x: number; y: number },
): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const len2 = vx * vx + vy * vy;
  let t = len2 === 0 ? 0 : ((px - a.x) * vx + (py - a.y) * vy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (a.x + vx * t), py - (a.y + vy * t));
}

describe('TrafficSpawner route alignment', () => {
  it('always spawns vehicles on the first edge of their route lane path', () => {
    const spawner = new TrafficSpawner(graph, mulberry32(42));
    // Band around the FC Road spawn area (same rect the game uses at start).
    const view = { x: 260, y: 3075, w: 1280, h: 720 };
    let checked = 0;
    for (let i = 0; i < 40 && checked < 12; i++) {
      const spawn = spawner.trySpawn(view, () => false);
      if (!spawn) continue;
      checked++;
      const ai = createTrafficAI(graph, spawn.fromNode, spawn.toNode, 200);
      expect(ai).not.toBeNull();
      if (!ai) continue;
      // Route starts along the spawn edge (the cross-country bug).
      expect(ai.routeEdges[0]).toBe(spawn.edgeId);
      // Spawn point lies on the first lane-path segment.
      const d = distToSegment(spawn.x, spawn.y, ai.lanePath[0], ai.lanePath[1]);
      expect(d).toBeLessThan(2);
      // Spawn heading matches the lane direction.
      const segAngle = Math.atan2(ai.lanePath[1].y - ai.lanePath[0].y, ai.lanePath[1].x - ai.lanePath[0].x);
      let diff = Math.abs(segAngle - spawn.angle);
      diff = Math.min(diff, Math.PI * 2 - diff);
      expect(diff).toBeLessThan(0.02);
    }
    expect(checked).toBeGreaterThanOrEqual(10);
  });
});
