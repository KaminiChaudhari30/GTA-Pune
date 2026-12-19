import { describe, expect, it } from 'vitest';
import mapJson from '../src/data/map.json';
import vehiclesJson from '../src/data/vehicles.json';
import { validateMap } from '../src/map/MapData';
import { buildRoadGraph } from '../src/systems/RoadGraph';
import { SignalController } from '../systems/Signals';
import { createTrafficAI, stepTrafficAI, type TrafficContext } from '../src/systems/TrafficAI';
import {
  createVehicleState,
  stepVehicle,
  type VehicleDef,
  type VehicleState,
} from '../src/systems/VehiclePhysics';
import { mulberry32 } from '../src/utils/rng';

const graph = buildRoadGraph(validateMap(mapJson));
const signals = new SignalController(graph, validateMap(mapJson).signals);
const defs = vehiclesJson as unknown as Record<string, VehicleDef>;
const DT = 1 / 60;

function makeCtx(vehicles: TrafficContext['vehicles'], timeSec: number): TrafficContext {
  return { graph, signals, timeSec, vehicles, honks: [], rng: mulberry32(7) };
}

describe('traffic AI', () => {
  it('drives along its route and advances past the first edge', () => {
    const def = defs.hatchback;
    const from = graph.nearestNodeId(0, 3300);
    const to = graph.nearestNodeId(4300, 3300);
    const ai = createTrafficAI(graph, from, to, 200);
    expect(ai).not.toBeNull();
    if (!ai) return;
    const edge = graph.edges[ai.routeEdges[0]];
    const start = graph.lanePoint(edge, from, 10, edge.width / 4);
    const sim = createVehicleState(start.x, start.y, 0, 100, 100);
    const self = { sim, def };
    for (let i = 0; i < 600; i++) {
      const input = stepTrafficAI(ai, sim, def, makeCtx([self], i * DT), DT);
      stepVehicle(sim, def, input, DT);
    }
    expect(ai.routePos).toBeGreaterThanOrEqual(1);
    expect(sim.x).toBeGreaterThan(1200);
  });

  it('stops at a red light instead of cruising through', () => {
    const def = defs.hatchback;
    const from = graph.nearestNodeId(2400, 3300);
    const to = graph.nearestNodeId(4300, 3300);
    const ai = createTrafficAI(graph, from, to, 200);
    expect(ai).not.toBeNull();
    if (!ai) return;
    // Eastbound approach to the signal node at (3200,3300), t=12s = NS green / EW red.
    // Stop line is before the junction box: crossHalf(60) + radius(26) + 6 = 92px
    // before the node centre, i.e. stops at x≈3108 — well clear of the box.
    const sim = createVehicleState(3000, 3270, 0, 100, 100);
    sim.vx = 160;
    const self = { sim, def };
    for (let i = 0; i < 150; i++) {
      const input = stepTrafficAI(ai, sim, def, makeCtx([self], 12), DT);
      stepVehicle(sim, def, input, DT);
    }
    const speed = Math.hypot(sim.vx, sim.vy);
    expect(speed).toBeLessThan(45);
    expect(sim.x).toBeGreaterThan(3000);
    expect(sim.x).toBeLessThan(3260); // stopped at the line before the box, not cruising through
  });

  it('signal phases: EW red at t=12, NS red at t=2', () => {
    const node = graph.nearestNodeId(3200, 3300);
    expect(signals.isRedFor(node, 0, 12)).toBe(true); // eastbound at NS-green phase
    expect(signals.isRedFor(node, -Math.PI / 2, 12)).toBe(false); // northbound has green
    expect(signals.isRedFor(node, 0, 2)).toBe(false); // eastbound at EW-green phase
    expect(signals.isRedFor(node, -Math.PI / 2, 2)).toBe(true); // northbound red
    // Amber (t=8.5, EW amber window): ending axis proceeds to clear, cross axis waits.
    expect(signals.isRedFor(node, 0, 8.5)).toBe(false);
    expect(signals.isRedFor(node, -Math.PI / 2, 8.5)).toBe(true);
    // Police all-stop clearance windows (t=10 and t=20.5 of the 21s cycle):
    // every approach holds while the officer clears the junction.
    expect(signals.phaseAt(0, 10).allStop).toBe(true);
    expect(signals.isRedFor(node, 0, 10)).toBe(true);
    expect(signals.isRedFor(node, -Math.PI / 2, 10)).toBe(true);
    expect(signals.isRedFor(node, 0, 20.5)).toBe(true);
    expect(signals.isRedFor(node, -Math.PI / 2, 20.5)).toBe(true);
  });

  it('car-following: closes up behind a stopped leader without passing through', () => {
    const def = defs.hatchback;
    const leaderDef = defs['auto-rickshaw'];
    const from = graph.nearestNodeId(0, 3300);
    const to = graph.nearestNodeId(4300, 3300);
    const ai = createTrafficAI(graph, from, to, 200);
    expect(ai).not.toBeNull();
    if (!ai) return;
    const sim = createVehicleState(500, 3270, 0, 100, 100);
    sim.vx = 150;
    const leader = createVehicleState(600, 3270, 0, 100, 100);
    const vehicles = [
      { sim, def },
      { sim: leader, def: leaderDef },
    ];
    for (let i = 0; i < 90; i++) {
      const input = stepTrafficAI(ai, sim, def, makeCtx(vehicles, i * DT), DT);
      stepVehicle(sim, def, input, DT);
    }
    const centerDist = Math.hypot(leader.x - sim.x, leader.y - sim.y);
    const radii = def.radius + leaderDef.radius;
    expect(centerDist).toBeGreaterThan(radii + 2); // no overlap / pass-through
    expect(Math.hypot(sim.vx, sim.vy)).toBeLessThan(70); // slowed to queue speed
  });

  it('recovers onto the lane after starting offset (straight road)', () => {
    const def = defs.hatchback;
    const from = graph.nearestNodeId(0, 3300);
    const to = graph.nearestNodeId(4300, 3300);
    const ai = createTrafficAI(graph, from, to, 200);
    expect(ai).not.toBeNull();
    if (!ai) return;
    // Eastbound FC lane centre is y=3270; start 25px to its left (y=3245).
    const sim = createVehicleState(200, 3245, 0, 100, 100);
    const self = { sim, def };
    let maxErrAfterSettle = 0;
    for (let i = 0; i < 480; i++) {
      const input = stepTrafficAI(ai, sim, def, makeCtx([self], 2), DT);
      stepVehicle(sim, def, input, DT);
      if (i > 120 && sim.x < 4200) {
        maxErrAfterSettle = Math.max(maxErrAfterSettle, Math.abs(sim.y - 3270));
      }
    }
    expect(Math.abs(sim.y - 3270)).toBeLessThan(8); // settled onto lane centre
    expect(maxErrAfterSettle).toBeLessThan(14); // no weaving after settling
  });

  it('stays within the road corridor through the Koregaon Park diagonal bend', () => {
    const def = defs.hatchback;
    const from = graph.nearestNodeId(4300, 3300);
    const to = graph.nearestNodeId(5600, 2600);
    const ai = createTrafficAI(graph, from, to, 220);
    expect(ai).not.toBeNull();
    if (!ai) return;
    const sim = createVehicleState(4050, 3270, 0, 100, 100);
    const self = { sim, def };
    const centreline: Array<[number, number]> = [
      [3200, 3300],
      [4300, 3300],
      [5000, 3000],
      [5600, 2600],
    ];
    const distToCentreline = (x: number, y: number): number => {
      let best = Infinity;
      for (let i = 0; i < centreline.length - 1; i++) {
        const [ax, ay] = centreline[i];
        const [bx, by] = centreline[i + 1];
        const vx = bx - ax;
        const vy = by - ay;
        const len2 = vx * vx + vy * vy;
        let t = ((x - ax) * vx + (y - ay) * vy) / len2;
        t = Math.max(0, Math.min(1, t));
        best = Math.min(best, Math.hypot(x - (ax + vx * t), y - (ay + vy * t)));
      }
      return best;
    };
    let maxDist = 0;
    for (let i = 0; i < 600; i++) {
      const input = stepTrafficAI(ai, sim, def, makeCtx([self], 2), DT);
      stepVehicle(sim, def, input, DT);
      maxDist = Math.max(maxDist, distToCentreline(sim.x, sim.y));
    }
    // Lane centre sits width/4 (~28px) from centreline; bound = halfwidth(55) + margin.
    expect(maxDist).toBeLessThan(64);
    expect(sim.x).toBeGreaterThan(5000); // completed the bend
  });

  it('yields on a right turn to oncoming traffic (and proceeds when clear)', () => {
    const def = defs.hatchback;
    const from = graph.nearestNodeId(0, 3300);
    const to = graph.nearestNodeId(1200, 4600); // south end of the south-link: eastbound → right turn south at (1200,3300)
    const runScenario = (withOncoming: boolean) => {
      const ai = createTrafficAI(graph, from, to, 200);
      if (!ai) throw new Error('no route');
      const sim = createVehicleState(1000, 3270, 0, 100, 100);
      sim.vx = 150;
      const vehicles = [{ sim, def }];
      if (withOncoming) {
        // Westbound vehicle on the opposite lane approaching the junction.
        const oncoming = createVehicleState(1380, 3330, Math.PI, 100, 100);
        oncoming.vx = -170;
        vehicles.push({ sim: oncoming, def });
      }
      for (let i = 0; i < 120; i++) {
        const input = stepTrafficAI(ai, sim, def, makeCtx(vehicles, 2), DT);
        stepVehicle(sim, def, input, DT);
      }
      return sim;
    };
    const held = runScenario(true);
    expect(Math.hypot(held.vx, held.vy)).toBeLessThan(30); // yielded to a stop
    expect(held.x).toBeLessThan(1180); // stopped before the junction box

    const clear = runScenario(false);
    expect(clear.x).toBeGreaterThan(1210); // turned south through the junction
  });
});

export type { VehicleState };
