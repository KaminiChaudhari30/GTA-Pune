import { describe, expect, it } from 'vitest';
import mapJson from '../src/data/map.json';
import { buildRoadGraph } from '../src/systems/RoadGraph';
import { validateMap } from '../src/map/MapData';

const graph = buildRoadGraph(validateMap(mapJson));

describe('RoadGraph from shipped map', () => {
  it('derives a connected network with split edges', () => {
    expect(graph.nodes.length).toBeGreaterThanOrEqual(18);
    // 19 authored segments, more edges after junction splitting.
    expect(graph.edges.length).toBeGreaterThanOrEqual(24);
  });

  it('routes between distant nodes with connected edges', () => {
    const from = graph.nearestNodeId(900, 3300);
    const to = graph.nearestNodeId(5900, 1700);
    const route = graph.findRoute(from, to);
    expect(route).not.toBeNull();
    if (!route) return;
    expect(route.edges.length).toBeGreaterThanOrEqual(3);
    expect(route.nodes[0]).toBe(from);
    expect(route.nodes[route.nodes.length - 1]).toBe(to);
    for (let i = 0; i < route.edges.length; i++) {
      const e = graph.edges[route.edges[i]];
      const connects =
        (e.a === route.nodes[i] && e.b === route.nodes[i + 1]) ||
        (e.b === route.nodes[i] && e.a === route.nodes[i + 1]);
      expect(connects).toBe(true);
    }
  });

  it('places a node exactly on the main signal junction', () => {
    const id = graph.nearestNodeId(3200, 3300);
    expect(graph.nodes[id].x).toBe(3200);
    expect(graph.nodes[id].y).toBe(3300);
  });

  it('puts the left-hand lane north of eastbound travel', () => {
    const fcEdge = graph.edges[(graph.edgesByRoadId.get('fc-road') ?? [])[0]];
    const pt = graph.lanePoint(fcEdge, fcEdge.a, 100, fcEdge.width / 4);
    expect(pt.x).toBe(100);
    expect(pt.y).toBeCloseTo(3300 - fcEdge.width / 4, 1); // north = left when heading east
  });
});
