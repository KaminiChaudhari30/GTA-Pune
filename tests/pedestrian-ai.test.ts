import { describe, expect, it } from 'vitest';
import mapJson from '../src/data/map.json';
import { validateMap } from '../src/map/MapData';
import { buildRoadGraph } from '../src/systems/RoadGraph';
import {
  createPedestrian,
  stepPedestrian,
  type PedContext,
} from '../src/systems/PedestrianAI';
import { mulberry32 } from '../src/utils/rng';

const graph = buildRoadGraph(validateMap(mapJson));
const DT = 1 / 60;

function makeCtx(vehicles: PedContext['vehicles']): PedContext {
  return { graph, rng: mulberry32(11), vehicles, honks: [] };
}

describe('pedestrian AI', () => {
  it('walks along the pavement toward the far end of its road', () => {
    const fcEdgeId = (graph.edgesByRoadId.get('fc-road') ?? [])[0];
    const rng = mulberry32(11);
    const sim = createPedestrian(graph, fcEdgeId, 0.2, 1, rng);
    // North pavement of FC Road: centreline y=3300, half-width 60 + 16 offset.
    expect(sim.y).toBeCloseTo(3300 - 76, 1);
    const startX = sim.x;
    const out = { dx: 0, dy: 0 };
    const ctx = makeCtx([]);
    for (let i = 0; i < 60; i++) {
      stepPedestrian(sim, ctx, DT, out);
      sim.x += out.dx;
      sim.y += out.dy;
    }
    expect(sim.x).toBeGreaterThan(startX + 40);
    expect(sim.kind).toBe('walk');
  });

  it('dodges away from a fast approaching vehicle', () => {
    const fcEdgeId = (graph.edgesByRoadId.get('fc-road') ?? [])[0];
    const rng = mulberry32(11);
    const sim = createPedestrian(graph, fcEdgeId, 0.2, 1, rng);
    sim.x = 500;
    sim.y = 3224;
    const ctx = makeCtx([{ x: 470, y: 3224, vx: 180, vy: 0, radius: 24 }]);
    const out = { dx: 0, dy: 0 };
    stepPedestrian(sim, ctx, DT, out);
    expect(sim.kind).toBe('dodge');
    expect(out.dx).toBeGreaterThan(0); // flees east, away from the vehicle
  });

  it('crosses at a zebra offset before the junction box, not through its centre', () => {
    const fcEdgeId = (graph.edgesByRoadId.get('fc-road') ?? [])[0];
    const sim = createPedestrian(graph, fcEdgeId, 0.99, 1, mulberry32(3));
    sim.x = sim.targetX; // at the node (1200,3300) north pavement point
    sim.y = sim.targetY;
    // rng 0.5 lands in the cross branch of chooseNextAtNode.
    const ctx = { graph, rng: () => 0.5, vehicles: [], honks: [] };
    const out = { dx: 0, dy: 0 };
    stepPedestrian(sim, ctx, DT, out);
    expect(sim.kind).toBe('cross');
    expect(sim.crossStage).toBe('toZebra');
    // Zebra near point: crossHalf(60)+30 = 90px back from node centre along FC Rd.
    expect(sim.targetX).toBeCloseTo(1110, 0);
    expect(sim.targetY).toBeCloseTo(3224, 0);
    // Walk back to the zebra, then the crossing target is the far pavement at same x.
    for (let i = 0; i < 240 && sim.crossStage === 'toZebra'; i++) {
      stepPedestrian(sim, ctx, DT, out);
      sim.x += out.dx;
      sim.y += out.dy;
    }
    expect(sim.crossStage).toBe('crossing');
    expect(sim.targetX).toBeCloseTo(1110, 0);
    expect(sim.targetY).toBeCloseTo(3376, 0);
  });

  it('waits at the curb only for vehicles heading through the crossing', () => {
    const fcEdgeId = (graph.edgesByRoadId.get('fc-road') ?? [])[0];
    const sim = createPedestrian(graph, fcEdgeId, 0.99, 1, mulberry32(3));
    sim.x = sim.targetX;
    sim.y = sim.targetY;
    const out = { dx: 0, dy: 0 };
    const clearCtx = { graph, rng: () => 0.5, vehicles: [], honks: [] };
    stepPedestrian(sim, clearCtx, DT, out); // enter cross -> toZebra
    for (let i = 0; i < 240 && sim.crossStage === 'toZebra'; i++) {
      stepPedestrian(sim, clearCtx, DT, out);
      sim.x += out.dx;
      sim.y += out.dy;
    }
    expect(sim.crossStage).toBe('crossing');
    // Fast eastbound vehicle reaching the crossing line in ~1.2s: wait.
    const dangerCtx = {
      graph,
      rng: () => 0.5,
      vehicles: [{ x: 900, y: 3270, vx: 180, vy: 0, radius: 26 }],
      honks: [],
    };
    stepPedestrian(sim, dangerCtx, DT, out);
    expect(out.dx).toBe(0);
    expect(out.dy).toBe(0);
    // Vehicle passing north of the crossing stretch never enters it: proceed.
    const farCtx = {
      graph,
      rng: () => 0.5,
      vehicles: [{ x: 1110, y: 2900, vx: 180, vy: 0, radius: 26 }],
      honks: [],
    };
    stepPedestrian(sim, farCtx, DT, out);
    expect(Math.hypot(out.dx, out.dy)).toBeGreaterThan(0);
  });
});
