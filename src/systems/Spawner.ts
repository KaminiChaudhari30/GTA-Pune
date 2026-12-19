import type { GraphEdge, RoadGraph } from './RoadGraph';
import { createPedestrian, type PedestrianSim } from './PedestrianAI';

/**
 * Population control for traffic + pedestrians (architecture.md §6).
 * Spawn points must land in the annulus just outside the camera view
 * (beyond the spawn margin, but inside the despawn margin) — accepting
 * points anywhere off-screen would let the far-despawn rule kill them
 * next frame. Pure logic; entity pooling lives in GameScene.
 */
export interface ViewRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function isOutsideView(x: number, y: number, view: ViewRect, margin: number): boolean {
  return (
    x < view.x - margin ||
    x > view.x + view.w + margin ||
    y < view.y - margin ||
    y > view.y + view.h + margin
  );
}

/** True when (x,y) is beyond `inner` margin but within `outer` margin of the view. */
function inSpawnBand(x: number, y: number, view: ViewRect, inner: number, outer: number): boolean {
  return isOutsideView(x, y, view, inner) && !isOutsideView(x, y, view, outer);
}

export interface TrafficSpawn {
  x: number;
  y: number;
  angle: number;
  defId: string;
  edgeId: number;
  fromNode: number;
  toNode: number;
}

const CLASS_WEIGHTS: Array<[string, number]> = [
  ['bus', 0.08],
  ['scooter', 0.22],
  ['motorcycle', 0.18],
  ['auto-rickshaw', 0.25],
  ['hatchback', 0.27],
];

/** Liang–Barsky segment/rect intersection test (no allocations). */
function segmentIntersectsRect(ax: number, ay: number, bx: number, by: number, rect: ViewRect): boolean {
  let tMin = 0;
  let tMax = 1;
  const dx = bx - ax;
  const dy = by - ay;
  if (Math.abs(dx) < 1e-9) {
    if (ax < rect.x || ax > rect.x + rect.w) return false;
  } else {
    let t1 = (rect.x - ax) / dx;
    let t2 = (rect.x + rect.w - ax) / dx;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }
  if (Math.abs(dy) < 1e-9) {
    if (ay < rect.y || ay > rect.y + rect.h) return false;
  } else {
    let t1 = (rect.y - ay) / dy;
    let t2 = (rect.y + rect.h - ay) / dy;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }
  return true;
}

/**
 * Edges that can possibly spawn into the band around `view` — picking from
 * these (length-weighted) instead of the whole network makes spawn attempts
 * succeed in a handful of tries rather than dozens of rejects.
 */
function bandEdges(graph: RoadGraph, view: ViewRect, outer: number): GraphEdge[] {
  const rect: ViewRect = { x: view.x - outer, y: view.y - outer, w: view.w + outer * 2, h: view.h + outer * 2 };
  return graph.edges.filter((e) => {
    const a = graph.nodes[e.a];
    const b = graph.nodes[e.b];
    return segmentIntersectsRect(a.x, a.y, b.x, b.y, rect);
  });
}

function pickWeightedEdge(edges: GraphEdge[], rng: () => number): GraphEdge {
  let total = 0;
  for (const e of edges) total += e.length;
  let r = rng() * total;
  for (const e of edges) {
    r -= e.length;
    if (r <= 0) return e;
  }
  return edges[edges.length - 1];
}

export class TrafficSpawner {
  public constructor(
    private readonly graph: RoadGraph,
    private readonly rng: () => number,
  ) {}

  public pickDefId(): string {
    const r = this.rng();
    let acc = 0;
    for (const [id, w] of CLASS_WEIGHTS) {
      acc += w;
      if (r < acc) return id;
    }
    return 'hatchback';
  }

  /**
   * Attempts to find a spawn in the annulus outside view+240 but inside
   * view+560 (matching the despawn margins in GameScene).
   * `occupied(x, y, radius)` reports whether the point is too close to an
   * existing entity.
   */
  public trySpawn(view: ViewRect, occupied: (x: number, y: number, r: number) => boolean): TrafficSpawn | null {
    const graph = this.graph;
    const rng = this.rng;
    const candidates = bandEdges(graph, view, 560);
    if (candidates.length === 0) return null;
    for (let attempt = 0; attempt < 24; attempt++) {
      const edge = pickWeightedEdge(candidates, rng);
      const forward = rng() < 0.5;
      const fromNode = forward ? edge.a : edge.b;
      const along = rng() * edge.length;
      const pt = graph.lanePoint(edge, fromNode, along, edge.width / 4);
      if (!inSpawnBand(pt.x, pt.y, view, 240, 560)) continue;
      // Keep spawn points out of junction boxes so vehicles never pop in
      // on top of turning/crossing traffic.
      let nearNode = false;
      for (const n of graph.nodes) {
        const dx = pt.x - n.x;
        const dy = pt.y - n.y;
        if (dx * dx + dy * dy < 90 * 90) {
          nearNode = true;
          break;
        }
      }
      if (nearNode) continue;
      if (occupied(pt.x, pt.y, Math.max(30, edge.width / 2))) continue;

      // Destination: a reasonably distant node so routes last a while.
      let toNode = fromNode;
      let ok = false;
      for (let tries = 0; tries < 4 && !ok; tries++) {
        const candidate = graph.nodes[Math.floor(rng() * graph.nodes.length)].id;
        if (candidate === fromNode) continue;
        const route = graph.findRoute(fromNode, candidate);
        // The route MUST start along the spawn edge in the spawn direction —
        // otherwise the vehicle spawns on one road with a lane path that
        // starts on another, and drives cross-country to reach it.
        if (route && route.edges.length >= 2 && route.edges[0] === edge.id) {
          toNode = candidate;
          ok = true;
        }
      }
      if (!ok) continue;

      const dir = graph.directedDir(edge, fromNode);
      return {
        x: pt.x,
        y: pt.y,
        angle: Math.atan2(dir.y, dir.x),
        defId: this.pickDefId(),
        edgeId: edge.id,
        fromNode,
        toNode,
      };
    }
    return null;
  }
}

export class PedestrianSpawner {
  public constructor(
    private readonly graph: RoadGraph,
    private readonly rng: () => number,
  ) {}

  public trySpawn(view: ViewRect, occupied: (x: number, y: number, r: number) => boolean): PedestrianSim | null {
    const graph = this.graph;
    const rng = this.rng;
    const candidates = bandEdges(graph, view, 360);
    if (candidates.length === 0) return null;
    for (let attempt = 0; attempt < 16; attempt++) {
      const edge = pickWeightedEdge(candidates, rng);
      const sideSign: 1 | -1 = rng() < 0.5 ? 1 : -1;
      const t = rng();
      const pt = graph.lanePoint(edge, edge.a, t * edge.length, (edge.width / 2 + 16) * sideSign);
      if (!inSpawnBand(pt.x, pt.y, view, 200, 360)) continue;
      if (occupied(pt.x, pt.y, 30)) continue;
      return createPedestrian(graph, edge.id, t, sideSign, rng);
    }
    return null;
  }
}
