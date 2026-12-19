import type { RoadGraph, Pt } from './RoadGraph';
import type { SignalController } from './Signals';
import {
  forwardSpeedOf,
  speedOf,
  type DriveInput,
  type VehicleDef,
  type VehicleState,
} from './VehiclePhysics';

/**
 * Traffic driver AI: turns a route (node path from RoadGraph) into DriveInput
 * for the shared VehiclePhysics sim — the same code path the player uses.
 * Pure logic, no Phaser. Lane discipline: travellers keep to the LEFT lane
 * (lane centre = centreline + width/4 to the driver's left), per Indian roads.
 */
export interface TrafficContext {
  graph: RoadGraph;
  signals: SignalController;
  timeSec: number;
  vehicles: ReadonlyArray<{ sim: VehicleState; def: VehicleDef }>;
  honks: ReadonlyArray<{ x: number; y: number; ttl: number }>;
  rng: () => number;
}

export type StopState = 'none' | 'approaching' | 'dwelling' | 'done' | 'missed';

export interface TrafficAIState {
  routeNodes: number[];
  routeEdges: number[];
  routePos: number; // index of current edge in routeEdges
  cruiseSpeed: number; // px/s desired on clear road
  /** Smoothed LEFT-lane reference path for the whole route (corner points per edge). */
  lanePath: Pt[];
  /** Index of the lane-path segment currently being followed. */
  pathSeg: number;
  /** Node id where this vehicle is held at a red light (-1 = not held). Latches so creep past the stop line can't release it onto red. */
  signalHoldNode: number;
  /** Node id where this vehicle is yielding to oncoming traffic for a right turn (-1 = not yielding). */
  yieldHoldNode: number;
  honkTimer: number;
  stuckTimer: number;
  finished: boolean;
  finishedTimer: number;
  stopState: StopState;
  stopEdgeId: number;
  stopRouteIndex: number;
  stopPoint: Pt | null;
  dwellTimer: number;
  input: DriveInput;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Desired speed when stopping at a line `stopOffset` px before the target
 * point (remaining is measured to that target). Constant-deceleration
 * profile v = sqrt(2·a·d) with a=170px/s² — gentle, trackable by the brake
 * (≥700px/s²) at any approach speed, so vehicles settle AT the line instead
 * of overshooting into the junction from a late, steep ramp.
 */
function speedForStop(remaining: number, cruise: number, stopOffset = 50): number {
  const over = remaining - stopOffset;
  if (over <= 0) return 0;
  return Math.min(cruise, Math.sqrt(2 * 170 * over));
}

/**
 * Builds the LEFT-lane reference path for a route: lane-centre points at each
 * node (incoming lane end + outgoing lane start), so corners become short
 * path segments across the junction quadrant instead of target jumps.
 * Following this path (arc-length pure pursuit) keeps vehicles in lane on
 * straights, bends and diagonals alike.
 */
function buildLanePath(graph: RoadGraph, routeNodes: number[], routeEdges: number[]): Pt[] {
  const pts: Pt[] = [];
  const push = (p: Pt) => {
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1) pts.push(p);
  };
  routeEdges.forEach((eid, i) => {
    const edge = graph.edges[eid];
    const from = routeNodes[i];
    push(graph.lanePoint(edge, from, 0, edge.width / 4));
    push(graph.lanePoint(edge, from, edge.length, edge.width / 4));
  });
  return pts;
}

/**
 * Pure-pursuit target: the point `lookahead` px along the lane path ahead of
 * the vehicle's closest point on the path (searched in a small window around
 * the current segment for stability).
 */
function laneLookaheadPoint(ai: TrafficAIState, sim: VehicleState, speed: number): Pt {
  const path = ai.lanePath;
  if (path.length < 2) return { x: sim.x, y: sim.y };

  let bestSeg = Math.min(ai.pathSeg, path.length - 2);
  let bestT = 0;
  let bestD2 = Infinity;
  const lo = Math.max(0, ai.pathSeg - 1);
  const hi = Math.min(path.length - 2, ai.pathSeg + 3);
  for (let seg = lo; seg <= hi; seg++) {
    const a = path[seg];
    const b = path[seg + 1];
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const len2 = vx * vx + vy * vy;
    let t = len2 === 0 ? 0 : ((sim.x - a.x) * vx + (sim.y - a.y) * vy) / len2;
    t = clamp(t, 0, 1);
    const px = a.x + vx * t;
    const py = a.y + vy * t;
    const d2 = (sim.x - px) * (sim.x - px) + (sim.y - py) * (sim.y - py);
    if (d2 < bestD2) {
      bestD2 = d2;
      bestSeg = seg;
      bestT = t;
    }
  }
  if (bestD2 > 120 * 120) {
    // Displaced far off-path (collision shove): rejoin at the truly closest
    // segment instead of steering toward a wrong local segment forever.
    for (let seg = 0; seg < path.length - 1; seg++) {
      const a = path[seg];
      const b = path[seg + 1];
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const len2 = vx * vx + vy * vy;
      let t = len2 === 0 ? 0 : ((sim.x - a.x) * vx + (sim.y - a.y) * vy) / len2;
      t = clamp(t, 0, 1);
      const px = a.x + vx * t;
      const py = a.y + vy * t;
      const d2 = (sim.x - px) * (sim.x - px) + (sim.y - py) * (sim.y - py);
      if (d2 < bestD2) {
        bestD2 = d2;
        bestSeg = seg;
        bestT = t;
      }
    }
  }
  ai.pathSeg = bestSeg;

  let remaining = clamp(46 + speed * 0.55, 52, 130);
  let seg = bestSeg;
  let t = bestT;
  while (remaining > 0 && seg < path.length - 1) {
    const a = path[seg];
    const b = path[seg + 1];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    const segRemaining = (1 - t) * segLen;
    if (remaining <= segRemaining) {
      const tt = segLen === 0 ? 0 : (t * segLen + remaining) / segLen;
      return { x: a.x + (b.x - a.x) * tt, y: a.y + (b.y - a.y) * tt };
    }
    remaining -= segRemaining;
    seg++;
    t = 0;
  }
  return path[path.length - 1];
}

export function createTrafficAI(
  graph: RoadGraph,
  fromNode: number,
  toNode: number,
  cruiseSpeed: number,
): TrafficAIState | null {
  const route = graph.findRoute(fromNode, toNode);
  if (!route || route.edges.length === 0) return null;
  return {
    routeNodes: route.nodes,
    routeEdges: route.edges,
    routePos: 0,
    cruiseSpeed,
    lanePath: buildLanePath(graph, route.nodes, route.edges),
    pathSeg: 0,
    signalHoldNode: -1,
    yieldHoldNode: -1,
    honkTimer: 0,
    stuckTimer: 0,
    finished: false,
    finishedTimer: 0,
    stopState: 'none',
    stopEdgeId: -1,
    stopRouteIndex: -1,
    stopPoint: null,
    dwellTimer: 0,
    input: { throttle: 0, steer: 0, handbrake: false },
  };
}

export function stepTrafficAI(
  ai: TrafficAIState,
  sim: VehicleState,
  def: VehicleDef,
  ctx: TrafficContext,
  dt: number,
): DriveInput {
  const input = ai.input;
  input.throttle = 0;
  input.steer = 0;
  input.handbrake = false;

  if (ai.finished) {
    ai.finishedTimer += dt;
    return input;
  }

  // Dwell counting happens once per step, before any route-rebuild loop.
  if (ai.stopState === 'dwelling') {
    ai.dwellTimer += dt;
    if (ai.dwellTimer > 2.1) ai.stopState = 'done';
  }

  const graph = ctx.graph;

  // Honk reactions (player honked nearby): slow down / creep forward if
  // boxed in — the "yield" players feel in jams. Lane position is kept
  // (no lateral shift) so honking never pushes vehicles out of lane.
  for (const h of ctx.honks) {
    if (h.ttl <= 0) continue;
    const dx = sim.x - h.x;
    const dy = sim.y - h.y;
    if (dx * dx + dy * dy < 150 * 150) ai.honkTimer = Math.max(ai.honkTimer, 0.8);
  }
  ai.honkTimer = Math.max(0, ai.honkTimer - dt);

  for (let attempt = 0; attempt < 3; attempt++) {
    if (ai.routePos >= ai.routeEdges.length) {
      ai.finished = true;
      ai.finishedTimer = 0;
      return input;
    }
    const edge = graph.edges[ai.routeEdges[ai.routePos]];
    const fromNode = ai.routeNodes[ai.routePos];
    const toNode = ai.routeNodes[ai.routePos + 1];
    const fromPt = graph.nodes[fromNode];
    const toPt = graph.nodes[toNode];
    const dirX = (toPt.x - fromPt.x) / edge.length;
    const dirY = (toPt.y - fromPt.y) / edge.length;
    const leftX = dirY; // driver's left in y-down coords
    const leftY = -dirX;

    const relX = sim.x - fromPt.x;
    const relY = sim.y - fromPt.y;
    const along = relX * dirX + relY * dirY;
    const remaining = edge.length - along;

    // Node arrival → advance along route and recompute on the next edge.
    const endLaneX = toPt.x + leftX * (edge.width / 4);
    const endLaneY = toPt.y + leftY * (edge.width / 4);
    const distToEnd = Math.hypot(endLaneX - sim.x, endLaneY - sim.y);
    if (along >= edge.length - 6 || distToEnd < 16) {
      ai.routePos++;
      if (ai.stopState === 'approaching' && ai.routePos > ai.stopRouteIndex) {
        ai.stopState = 'missed';
      }
      continue;
    }

    const speed = speedOf(sim);

    // --- steering: pure pursuit along the precomputed lane path ----------
    // Arc-length lookahead on the whole-route lane path (corner points per
    // node) — no per-edge target jumps at nodes, no corner cutting across
    // opposing lanes. Honk yields no longer shift the lane target (lane
    // discipline wins; honk only slows/creeps, below).
    const lookPt = laneLookaheadPoint(ai, sim, speed);
    const desired = Math.atan2(lookPt.y - sim.y, lookPt.x - sim.x);
    const headingErr = normalizeAngle(desired - sim.angle);
    input.steer = clamp(headingErr * 1.9, -1, 1);

    // --- desired speed: cruise, curves, signals, scripted stop, queue ----
    let targetSpeed = ai.cruiseSpeed;
    const absErr = Math.abs(headingErr);
    if (absErr > 0.55) targetSpeed *= 0.6;
    else if (absErr > 0.3) targetSpeed *= 0.8;

    if (ctx.signals.hasSignalAtNode(toNode)) {
      // Stop line BEFORE the junction box: crossHalf = widest road half-width
      // at this node, plus vehicle radius and a margin. Previously the line
      // was 50px from the node centre — inside the box for longer vehicles.
      let crossHalf = 0;
      for (const eid of graph.adjacency.get(toNode) ?? []) {
        crossHalf = Math.max(crossHalf, graph.edges[eid].width / 2);
      }
      const stopOffset = crossHalf + def.radius + 6;
      if (ai.signalHoldNode === toNode) {
        // Held at red: stay held until green (creep past the line must not
        // release the vehicle into cross traffic), then discharge.
        if (ctx.signals.isGreenFor(toNode, sim.angle, ctx.timeSec)) {
          ai.signalHoldNode = -1;
        } else {
          targetSpeed = 0;
        }
      } else if (remaining > stopOffset && ctx.signals.isRedFor(toNode, sim.angle, ctx.timeSec)) {
        // Not yet committed: brake for the line. Vehicles already past the
        // line when the light changes (remaining <= stopOffset) proceed
        // through and clear the box instead of stopping inside it.
        const sigSpeed = speedForStop(remaining, ai.cruiseSpeed, stopOffset);
        targetSpeed = Math.min(targetSpeed, sigSpeed);
        if (sigSpeed < 6 || (speed < 10 && remaining < stopOffset + 40)) {
          ai.signalHoldNode = toNode;
        }
      }
    }

    // --- right-turn yield: turning across oncoming traffic gives way -------
    // In left-hand traffic a right turn (heading change ≈ +90° in y-down
    // coords) crosses the oncoming lane. Hold before the box while an
    // oncoming vehicle is approaching the node; latch so creeping past the
    // yield line doesn't release the turn into the stream.
    if (ai.routePos + 1 < ai.routeEdges.length) {
      const nextEdge = graph.edges[ai.routeEdges[ai.routePos + 1]];
      const nextNode = ai.routeNodes[ai.routePos + 2];
      const nDir = graph.directedDir(nextEdge, toNode);
      const turnAngle = normalizeAngle(Math.atan2(nDir.y, nDir.x) - Math.atan2(dirY, dirX));
      if (turnAngle > 0.9 && remaining < 240) {
        let oncoming = false;
        for (const other of ctx.vehicles) {
          if (other.sim === sim) continue;
          const osp = speedOf(other.sim);
          if (osp < 40) continue;
          const dotDir = (other.sim.vx * dirX + other.sim.vy * dirY) / osp;
          if (dotDir > -0.75) continue;
          const toNodeX = toPt.x - other.sim.x;
          const toNodeY = toPt.y - other.sim.y;
          const approaching = other.sim.vx * toNodeX + other.sim.vy * toNodeY > 0;
          if (approaching && Math.hypot(toNodeX, toNodeY) < 200) {
            oncoming = true;
            break;
          }
        }
        let crossHalf = 0;
        for (const eid of graph.adjacency.get(toNode) ?? []) {
          crossHalf = Math.max(crossHalf, graph.edges[eid].width / 2);
        }
        const stopOffset = crossHalf + def.radius + 6;
        if (ai.yieldHoldNode === toNode) {
          if (!oncoming) ai.yieldHoldNode = -1;
          else targetSpeed = 0;
        } else if (oncoming && remaining > stopOffset) {
          const yieldSpeed = speedForStop(remaining, ai.cruiseSpeed, stopOffset);
          targetSpeed = Math.min(targetSpeed, yieldSpeed);
          if (yieldSpeed < 6 || (speed < 10 && remaining < stopOffset + 40)) {
            ai.yieldHoldNode = toNode;
          }
        }
        // Already past the yield line and not held: committed — proceed.
      } else if (ai.yieldHoldNode === toNode) {
        ai.yieldHoldNode = -1;
      }
    }

    if (ai.stopState === 'approaching' && ai.stopPoint) {
      if (ai.routePos > ai.stopRouteIndex) {
        ai.stopState = 'missed';
      } else if (edge.id === ai.stopEdgeId) {
        const stopAlong = (ai.stopPoint.x - fromPt.x) * dirX + (ai.stopPoint.y - fromPt.y) * dirY;
        const remStop = stopAlong - along;
        if (remStop < -24) {
          ai.stopState = 'missed';
        } else {
          targetSpeed = Math.min(targetSpeed, speedForStop(remStop, ai.cruiseSpeed, def.radius + 24));
          if (remStop <= 54 && speed < 14) {
            ai.stopState = 'dwelling';
            ai.dwellTimer = 0;
          }
          else if (remStop <= 54) {
            targetSpeed = 0;
          }
        }
      }
    }
    if (ai.stopState === 'dwelling') targetSpeed = 0;

    // Car-following (same-direction traffic ahead in our lane).
    const fwdX = Math.cos(sim.angle);
    const fwdY = Math.sin(sim.angle);
    const leftHx = fwdY;
    const leftHy = -fwdX;
    let followCap = Infinity;
    for (const other of ctx.vehicles) {
      if (other.sim === sim) continue;
      const rx = other.sim.x - sim.x;
      const ry = other.sim.y - sim.y;
      const ahead = rx * fwdX + ry * fwdY;
      if (ahead <= 0 || ahead > 115) continue;
      const lat = Math.abs(rx * leftHx + ry * leftHy);
      const radii = def.radius + other.def.radius;
      if (lat >= radii * 0.72) continue;
      const gap = ahead - radii;
      let cap: number;
      if (gap < 16) cap = 0;
      else if (gap < 58) cap = Math.max(0, forwardSpeedOf(other.sim)) + (gap - 16) * 1.6;
      else cap = Infinity;
      if (ai.honkTimer > 0 && gap >= 6) cap = Math.max(cap, 50); // creep when honked at
      if (cap < followCap) followCap = cap;
    }
    targetSpeed = Math.min(targetSpeed, followCap);
    if (ai.honkTimer > 0 && speed > 5) targetSpeed *= 0.6;
    targetSpeed = Math.max(0, targetSpeed);

    // --- stuck? reroute from the next node -------------------------------
    if (speed < 6 && targetSpeed > 55 && ai.stopState !== 'dwelling') {
      ai.stuckTimer += dt;
    } else {
      ai.stuckTimer = 0;
    }
    if (ai.stuckTimer > 7) {
      ai.stuckTimer = 0;
      let dest = toNode;
      for (let tries = 0; tries < 6 && dest === toNode; tries++) {
        dest = graph.nodes[Math.floor(ctx.rng() * graph.nodes.length)].id;
      }
      const reroute = graph.findRoute(toNode, dest);
      if (reroute && reroute.edges.length > 0) {
        ai.routeNodes = [fromNode, toNode, ...reroute.nodes.slice(1)];
        ai.routeEdges = [edge.id, ...reroute.edges];
        ai.routePos = 0;
        ai.lanePath = buildLanePath(graph, ai.routeNodes, ai.routeEdges);
        ai.pathSeg = 0;
        if (ai.stopPoint) {
          ai.stopRouteIndex = ai.routeEdges.indexOf(ai.stopEdgeId);
          if (ai.stopRouteIndex === -1 && ai.stopState === 'approaching') ai.stopState = 'missed';
          else if (ai.stopRouteIndex > 0) ai.stopState = 'missed'; // stop was behind us on old route
        }
        continue;
      }
    }

    // --- throttle control --------------------------------------------------
    const fwdSpeed = forwardSpeedOf(sim);
    if (targetSpeed > fwdSpeed + 4) {
      input.throttle = clamp((targetSpeed - fwdSpeed) / 130, 0.15, 1);
    } else if (targetSpeed < fwdSpeed - 12) {
      input.throttle = -0.75;
    } else {
      input.throttle = 0;
    }
    return input;
  }
  return input;
}
