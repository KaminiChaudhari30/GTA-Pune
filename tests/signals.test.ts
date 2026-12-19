import { describe, expect, it } from 'vitest';
import mapJson from '../src/data/map.json';
import { validateMap } from '../src/map/MapData';
import { buildRoadGraph } from '../src/systems/RoadGraph';
import { SignalController, computeSignalHeads } from '../src/systems/Signals';

const map = validateMap(mapJson);
const graph = buildRoadGraph(map);
const heads = computeSignalHeads(graph, map.signals);

describe('computeSignalHeads (per-approach corner signals)', () => {
  it('creates one head per incoming approach at every signal junction', () => {
    const expected = map.signals.reduce((sum, p) => {
      const nodeId = graph.nearestNodeId(p.x, p.y);
      return sum + (graph.adjacency.get(nodeId)?.length ?? 0);
    }, 0);
    expect(heads.length).toBe(expected);
    expect(heads.length).toBe(13); // 4 + 3 + 3 + 3 approaches at the 4 junctions
  });

  it('assigns each head the axis of its approach heading', () => {
    for (const head of heads) {
      const edge = graph.edges[head.edgeId];
      const dir = graph.directedDir(edge, head.fromNode);
      expect(head.axis).toBe(SignalController.axisForHeading(Math.atan2(dir.y, dir.x)));
    }
  });

  it('places the eastbound head at the far-left (NE) corner of FC junction', () => {
    const nodeId = graph.nearestNodeId(1200, 3300);
    const east = heads.find((h) => h.nodeId === nodeId && h.axis === 'EW' && h.x > 1200 && h.y < 3300);
    expect(east).toBeDefined();
    // beyond = crossHalf(60)+18 = 78 east of centre; lateral = 60+16 = 76 north.
    expect(east?.x).toBeCloseTo(1278, 0);
    expect(east?.y).toBeCloseTo(3224, 0);
  });

  it('places opposite approaches on opposite corners with the same axis', () => {
    const nodeId = graph.nearestNodeId(1200, 3300);
    const ew = heads.filter((h) => h.nodeId === nodeId && h.axis === 'EW');
    expect(ew.length).toBe(2);
    const xs = ew.map((h) => h.x);
    expect(Math.min(...xs)).toBeLessThan(1200); // westbound head west of junction
    expect(Math.max(...xs)).toBeGreaterThan(1200); // eastbound head east of junction
  });

  it('gives the 4-way junction four distinct corner heads', () => {
    const nodeId = graph.nearestNodeId(1200, 3300);
    const atNode = heads.filter((h) => h.nodeId === nodeId);
    expect(atNode.length).toBe(4);
    const quadrants = new Set(atNode.map((h) => `${Math.sign(h.x - 1200)},${Math.sign(h.y - 3300)}`));
    expect(quadrants.size).toBe(4);
  });

  it('computes a stop line across the eastbound lane before the box', () => {
    const nodeId = graph.nearestNodeId(1200, 3300);
    const east = heads.find(
      (h) => h.nodeId === nodeId && h.axis === 'EW' && h.x > 1200 && h.y < 3300,
    );
    expect(east).toBeDefined();
    if (!east) return;
    // crossHalf(60)+8 = 68px before node centre → x≈1132, spanning centreline→left edge.
    expect(east.stopLine.x1).toBeCloseTo(1132, 0);
    expect(east.stopLine.x2).toBeCloseTo(1132, 0);
    expect(east.stopLine.y1).toBeCloseTo(3300, 0);
    expect(east.stopLine.y2).toBeCloseTo(3240, 0);
  });
});
