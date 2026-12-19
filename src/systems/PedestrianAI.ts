import type { RoadGraph } from './RoadGraph';

/**
 * Pedestrian behaviour: walk pavements (offset width/2+16 from centrelines),
 * cross roads at nodes, turn onto side streets, dodge vehicles, and pause
 * when honked at. Pure logic returning a desired displacement per step;
 * the entity applies it with building collision (GameScene).
 */
export type PedKind = 'walk' | 'cross' | 'dodge';

export interface PedestrianSim {
  x: number;
  y: number;
  angle: number;
  speed: number;
  kind: PedKind;
  prevKind: PedKind;
  edgeId: number;
  fromNode: number; // node we walked from (travels toward targetNode)
  targetNode: number;
  /** Physical pavement side, canonical to edge a→b: +1 = left of a→b, -1 = right. */
  sideSign: 1 | -1;
  targetX: number;
  targetY: number;
  waitTimer: number;
  dodgeTimer: number;
  dodgeVx: number;
  dodgeVy: number;
  crossDist: number;
  /** Crossing two-phase state: walk back to the zebra near point, then cross. */
  crossStage: 'toZebra' | 'crossing';
  /** Far-side zebra point (final crossing target), set when entering 'cross'. */
  crossFarX: number;
  crossFarY: number;
  /** True just after completing a crossing — suppresses immediate re-crossing (corner yo-yo/clustering). */
  justCrossed: boolean;
  /** Seconds spent waiting at a curb for traffic to clear before crossing anyway. */
  crossWaitTimer: number;
  age: number;
  maxAge: number;
  walkPhase: number;
  tintIndex: number;
}

export interface NearVehicle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
}

export interface PedContext {
  graph: RoadGraph;
  rng: () => number;
  vehicles: ReadonlyArray<NearVehicle>;
  honks: ReadonlyArray<{ x: number; y: number; ttl: number }>;
}

export interface Displacement {
  dx: number;
  dy: number;
}

const PAVEMENT_OFFSET = 16;

/** Pavement point at a canonical along-edge position (0 = edge.a end). */
function pavementPointAt(
  graph: RoadGraph,
  edgeId: number,
  along: number,
  sideSign: 1 | -1,
): { x: number; y: number } {
  const edge = graph.edges[edgeId];
  return graph.lanePoint(edge, edge.a, along, (edge.width / 2 + PAVEMENT_OFFSET) * sideSign);
}

function pavementPoint(
  graph: RoadGraph,
  edgeId: number,
  nodeId: number,
  sideSign: 1 | -1,
): { x: number; y: number } {
  const edge = graph.edges[edgeId];
  const along = nodeId === edge.a ? 0 : edge.length;
  return pavementPointAt(graph, edgeId, along, sideSign);
}

/** Half-width of the widest road at a node (junction box extent along any arm). */
function crossHalfAt(graph: RoadGraph, nodeId: number): number {
  let half = 0;
  for (const eid of graph.adjacency.get(nodeId) ?? []) {
    half = Math.max(half, graph.edges[eid].width / 2);
  }
  return half;
}

function setTarget(sim: PedestrianSim, graph: RoadGraph): void {
  const p = pavementPoint(graph, sim.edgeId, sim.targetNode, sim.sideSign);
  sim.targetX = p.x;
  sim.targetY = p.y;
}

export function createPedestrian(
  graph: RoadGraph,
  edgeId: number,
  t: number,
  sideSign: 1 | -1,
  rng: () => number,
): PedestrianSim {
  const edge = graph.edges[edgeId];
  const along = t * edge.length;
  const start = graph.lanePoint(edge, edge.a, along, (edge.width / 2 + PAVEMENT_OFFSET) * sideSign);
  const forward = t < 0.5;
  const sim: PedestrianSim = {
    x: start.x,
    y: start.y,
    angle: 0,
    speed: 85 + rng() * 35, // px/s
    kind: 'walk',
    prevKind: 'walk',
    edgeId,
    fromNode: forward ? edge.a : edge.b,
    targetNode: forward ? edge.b : edge.a,
    sideSign,
    targetX: 0,
    targetY: 0,
    waitTimer: 0,
    dodgeTimer: 0,
    dodgeVx: 0,
    dodgeVy: 0,
    crossDist: 0,
    crossStage: 'crossing',
    crossFarX: 0,
    crossFarY: 0,
    justCrossed: false,
    crossWaitTimer: 0,
    age: 0,
    maxAge: 25 + rng() * 25,
    walkPhase: rng() * Math.PI * 2,
    tintIndex: Math.floor(rng() * 6),
  };
  setTarget(sim, graph);
  sim.angle = Math.atan2(sim.targetY - sim.y, sim.targetX - sim.x);
  return sim;
}

/** At a node: reverse, cross the road, or turn onto a side street. */
function chooseNextAtNode(sim: PedestrianSim, ctx: PedContext): void {
  const graph = ctx.graph;
  const nodeId = sim.targetNode;
  const others = (graph.adjacency.get(nodeId) ?? []).filter((id) => id !== sim.edgeId);
  const r = ctx.rng();
  // Just crossed the road at this node: don't immediately cross back
  // (that caused corner clustering/yo-yoing) — turn or reverse instead.
  const recross = sim.justCrossed;
  sim.justCrossed = false;

  if (r < 0.38 || others.length === 0) {
    // Reverse along the same pavement.
    const oldFrom = sim.fromNode;
    sim.fromNode = nodeId;
    sim.targetNode = oldFrom;
    sim.kind = 'walk';
  } else if (r < 0.68 && !recross) {
    // Cross THIS arm at a zebra just outside the junction box (like real
    // crossings): first walk back along the pavement to the near zebra
    // point, then cross perpendicular to the carriageway. (Previously the
    // target was the opposite corner at the node — a diagonal through the
    // middle of the junction box.)
    const edge = graph.edges[sim.edgeId];
    const backDist = crossHalfAt(graph, nodeId) + 30;
    const alongNear = Math.max(
      24,
      Math.min(edge.length - 24, sim.targetNode === edge.b ? edge.length - backDist : backDist),
    );
    const near = pavementPointAt(graph, sim.edgeId, alongNear, sim.sideSign);
    const farSide: 1 | -1 = sim.sideSign === 1 ? -1 : 1;
    const far = pavementPointAt(graph, sim.edgeId, alongNear, farSide);
    sim.crossStage = 'toZebra';
    sim.crossFarX = far.x;
    sim.crossFarY = far.y;
    sim.targetX = near.x;
    sim.targetY = near.y;
    sim.kind = 'cross';
    sim.crossDist = 0;
    sim.crossWaitTimer = 0;
  } else {
    // Turn onto a side street, keeping the closer pavement corner.
    const edgeId = others[Math.floor(ctx.rng() * others.length)];
    const edge = graph.edges[edgeId];
    const pPlus = pavementPoint(graph, edgeId, nodeId, 1);
    const pMinus = pavementPoint(graph, edgeId, nodeId, -1);
    const dPlus = Math.hypot(pPlus.x - sim.x, pPlus.y - sim.y);
    const dMinus = Math.hypot(pMinus.x - sim.x, pMinus.y - sim.y);
    sim.edgeId = edgeId;
    sim.fromNode = nodeId;
    sim.targetNode = graph.otherNode(edge, nodeId);
    sim.sideSign = dPlus <= dMinus ? 1 : -1;
    sim.kind = 'walk';
  }
  // Crossing sets its own zebra targets; other choices target the node point.
  if (sim.kind !== 'cross') setTarget(sim, graph);
}

export function stepPedestrian(sim: PedestrianSim, ctx: PedContext, dt: number, out: Displacement): void {
  out.dx = 0;
  out.dy = 0;
  sim.age += dt;

  // --- vehicle scan: nearest threat + general proximity ------------------
  let threat: NearVehicle | null = null;
  let threatDist = Infinity;
  let speedFactor = 1;
  for (const v of ctx.vehicles) {
    const dx = sim.x - v.x;
    const dy = sim.y - v.y;
    const dist = Math.hypot(dx, dy);
    const reach = v.radius + 30;
    if (dist >= reach + 50) continue;
    const vehSpeed = Math.hypot(v.vx, v.vy);
    const approaching = v.vx * dx + v.vy * dy > 0;
    if (dist < reach && (vehSpeed > 55 || approaching) && dist < threatDist) {
      threat = v;
      threatDist = dist;
    } else if (dist < reach + 18) {
      speedFactor = Math.min(speedFactor, 0.35);
    }
  }

  // --- honk scan ------------------------------------------------------------
  let honkNear = false;
  for (const h of ctx.honks) {
    if (h.ttl <= 0) continue;
    const dx = sim.x - h.x;
    const dy = sim.y - h.y;
    if (dx * dx + dy * dy < 135 * 135) {
      honkNear = true;
      break;
    }
  }

  // --- dodge state -----------------------------------------------------------
  if (sim.kind === 'dodge') {
    sim.dodgeTimer -= dt;
    out.dx = sim.dodgeVx * dt;
    out.dy = sim.dodgeVy * dt;
    if (sim.dodgeTimer <= 0) sim.kind = sim.prevKind === 'dodge' ? 'walk' : sim.prevKind;
    return;
  }

  if (threat) {
    sim.prevKind = sim.kind;
    sim.kind = 'dodge';
    sim.dodgeTimer = 0.45;
    let ax = sim.x - threat.x;
    let ay = sim.y - threat.y;
    const len = Math.hypot(ax, ay);
    if (len < 1) {
      const vl = Math.hypot(threat.vx, threat.vy) || 1;
      ax = -threat.vy / vl;
      ay = threat.vx / vl;
    } else {
      ax /= len;
      ay /= len;
    }
    sim.dodgeVx = ax * 235;
    sim.dodgeVy = ay * 235;
    if (Math.abs(sim.dodgeVx) > 0.01 || Math.abs(sim.dodgeVy) > 0.01) {
      sim.angle = Math.atan2(sim.dodgeVy, sim.dodgeVx);
    }
    out.dx = sim.dodgeVx * dt;
    out.dy = sim.dodgeVy * dt;
    return;
  }

  if (sim.waitTimer > 0) {
    sim.waitTimer -= dt;
    return;
  }
  if (honkNear && sim.kind === 'walk') {
    sim.waitTimer = 0.45; // startled pause at the honk
    return;
  }

  // --- crossing caution: only while actually on the carriageway -----------
  // Corridor-based danger: a fast vehicle close to the crossing segment and
  // moving toward it. (Radius-based checks made peds freeze for vehicles
  // that were never going to pass through the crossing.)
  if (sim.kind === 'cross' && sim.crossStage === 'crossing') {
    const edge = ctx.graph.edges[sim.edgeId];
    let danger = false;
    const segDx = sim.targetX - sim.x;
    const segDy = sim.targetY - sim.y;
    const segLen = Math.hypot(segDx, segDy) || 1;
    const ux = segDx / segLen;
    const uy = segDy / segLen;
    const nx = -uy;
    const ny = ux;
    for (const v of ctx.vehicles) {
      const vehSpeed = Math.hypot(v.vx, v.vy);
      if (vehSpeed < 50) continue;
      const rx = v.x - sim.x;
      const ry = v.y - sim.y;
      // Vehicle beside the crossing stretch (along-segment span)?
      const alongSeg = rx * ux + ry * uy;
      if (alongSeg < -40 || alongSeg > segLen + 40) continue;
      // Closing on the crossing line within ~1.3s?
      const signed = rx * nx + ry * ny;
      const velNormal = v.vx * nx + v.vy * ny;
      if (signed * velNormal >= 0) continue;
      const timeToLine = Math.abs(signed) / Math.max(1, Math.abs(velNormal));
      if (timeToLine < 1.3) {
        danger = true;
        break;
      }
    }
    if (danger && sim.crossDist < edge.width * 0.45) {
      sim.crossWaitTimer += dt;
      if (sim.crossWaitTimer < 3.5) return; // wait at curb, displacement stays zero
      // After 3.5s: cross anyway (hurried below); dodge logic still protects.
    }
    speedFactor = Math.min(1.5, speedFactor * 1.5);
  }

  // --- move toward target -----------------------------------------------------
  const tdx = sim.targetX - sim.x;
  const tdy = sim.targetY - sim.y;
  const distToTarget = Math.hypot(tdx, tdy);
  if (distToTarget < 9) {
    if (sim.kind === 'cross' && sim.crossStage === 'toZebra') {
      // Reached the zebra near point: start the actual crossing.
      sim.crossStage = 'crossing';
      sim.targetX = sim.crossFarX;
      sim.targetY = sim.crossFarY;
      sim.crossDist = 0;
      sim.crossWaitTimer = 0;
    } else if (sim.kind === 'cross') {
      // Crossing complete: now on the opposite pavement. Walk to the node
      // point on this side, then decide there (justCrossed suppresses an
      // immediate re-cross).
      sim.sideSign = sim.sideSign === 1 ? -1 : 1;
      sim.justCrossed = true;
      sim.kind = 'walk';
      setTarget(sim, ctx.graph);
      sim.waitTimer = Math.max(sim.waitTimer, 0.12);
    } else {
      chooseNextAtNode(sim, ctx);
    }
    // Fall through and move toward the (possibly new) target this same step.
  }
  const ndx = sim.targetX - sim.x;
  const ndy = sim.targetY - sim.y;
  const ndist = Math.hypot(ndx, ndy);
  if (ndist < 0.5) return;
  const stepLen = sim.speed * speedFactor * dt;
  out.dx = (ndx / ndist) * stepLen;
  out.dy = (ndy / ndist) * stepLen;
  sim.angle = Math.atan2(out.dy, out.dx);
  sim.walkPhase += dt * 9 * speedFactor;
  if (sim.kind === 'cross') {
    sim.crossDist += stepLen;
    sim.crossWaitTimer = 0;
  }
}
