import type { GameMap } from '../map/MapData';

/**
 * Road network graph derived from map.json road polylines. Pure logic, no
 * Phaser — the future 3D renderer and any headless tests reuse it unchanged.
 *
 * Construction: every polyline vertex becomes a candidate node; segment
 * pairs from different roads are split at proper crossings and at
 * endpoint-on-segment touches (T-junctions), then consecutive split points
 * become edges. Nodes are merged on a 1px grid.
 */
export interface Pt {
  x: number;
  y: number;
}

export interface GraphNode {
  id: number;
  x: number;
  y: number;
}

export interface GraphEdge {
  id: number;
  a: number; // node id
  b: number; // node id
  roadId: string;
  width: number;
  length: number;
}

export interface Route {
  nodes: number[];
  edges: number[];
}

interface RawSeg {
  roadId: string;
  width: number;
  a: Pt;
  b: Pt;
}

function cross(ax: number, ay: number, bx: number, by: number): number {
  return ax * by - ay * bx;
}

/** Distance from p to segment ab, plus projection parameter t (unclamped). */
function project(p: Pt, a: Pt, b: Pt): { t: number; dist: number; point: Pt } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  const tc = Math.max(0, Math.min(1, t));
  const point = { x: a.x + dx * tc, y: a.y + dy * tc };
  return { t, dist: Math.hypot(p.x - point.x, p.y - point.y), point };
}

/** Proper interior crossing point of segments ab and cd, or null. */
function properCrossing(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const denom = cross(rx, ry, sx, sy);
  if (Math.abs(denom) < 1e-9) return null;
  const qpx = c.x - a.x;
  const qpy = c.y - a.y;
  const t = cross(qpx, qpy, sx, sy) / denom;
  const u = cross(qpx, qpy, rx, ry) / denom;
  if (t <= 0.001 || t >= 0.999 || u <= 0.001 || u >= 0.999) return null;
  return { x: a.x + rx * t, y: a.y + ry * t };
}

export class RoadGraph {
  public readonly nodes: GraphNode[] = [];
  public readonly edges: GraphEdge[] = [];
  public readonly adjacency = new Map<number, number[]>(); // nodeId -> edgeIds
  public readonly edgesByRoadId = new Map<string, number[]>();

  private readonly cumulativeLengths: number[] = [];
  private totalLength = 0;

  public constructor(map: GameMap) {
    const segs: RawSeg[] = [];
    const vertices: Pt[] = [];
    for (const road of map.roads) {
      for (const [x, y] of road.points) vertices.push({ x, y });
      for (let i = 0; i < road.points.length - 1; i++) {
        segs.push({
          roadId: road.id,
          width: road.width,
          a: { x: road.points[i][0], y: road.points[i][1] },
          b: { x: road.points[i + 1][0], y: road.points[i + 1][1] },
        });
      }
    }

    // Split parameters per segment.
    const splits: number[][] = segs.map(() => [0, 1]);
    // Endpoint-on-segment touches (covers T-junctions and shared endpoints).
    for (const v of vertices) {
      segs.forEach((seg, si) => {
        const { t, dist } = project(v, seg.a, seg.b);
        if (dist < 1.5 && t >= -0.001 && t <= 1.001) {
          splits[si].push(Math.max(0, Math.min(1, t)));
        }
      });
    }
    // Proper crossings between segments of different roads.
    for (let i = 0; i < segs.length; i++) {
      for (let j = i + 1; j < segs.length; j++) {
        if (segs[i].roadId === segs[j].roadId) continue;
        const hit = properCrossing(segs[i].a, segs[i].b, segs[j].a, segs[j].b);
        if (!hit) continue;
        splits[i].push(project(hit, segs[i].a, segs[i].b).t);
        splits[j].push(project(hit, segs[j].a, segs[j].b).t);
      }
    }

    // Build nodes/edges from consecutive split points.
    const nodeByKey = new Map<string, number>();
    const nodeIdFor = (p: Pt): number => {
      const key = `${Math.round(p.x)},${Math.round(p.y)}`;
      let id = nodeByKey.get(key);
      if (id === undefined) {
        id = this.nodes.length;
        nodeByKey.set(key, id);
        this.nodes.push({ id, x: Math.round(p.x), y: Math.round(p.y) });
      }
      return id;
    };

    segs.forEach((seg, si) => {
      const ts = [...new Set(splits[si].map((t) => Math.round(t * 10000) / 10000))].sort((a, b) => a - b);
      const pts = ts.map((t) => ({ x: seg.a.x + (seg.b.x - seg.a.x) * t, y: seg.a.y + (seg.b.y - seg.a.y) * t }));
      for (let k = 0; k < pts.length - 1; k++) {
        const a = nodeIdFor(pts[k]);
        const b = nodeIdFor(pts[k + 1]);
        if (a === b) continue;
        const length = Math.hypot(pts[k + 1].x - pts[k].x, pts[k + 1].y - pts[k].y);
        if (length < 0.5) continue;
        const edge: GraphEdge = { id: this.edges.length, a, b, roadId: seg.roadId, width: seg.width, length };
        this.edges.push(edge);
        this.cumulativeLengths.push(this.totalLength + length);
        this.totalLength += length;
        const listA = this.adjacency.get(a) ?? [];
        listA.push(edge.id);
        this.adjacency.set(a, listA);
        const listB = this.adjacency.get(b) ?? [];
        listB.push(edge.id);
        this.adjacency.set(b, listB);
        const byRoad = this.edgesByRoadId.get(seg.roadId) ?? [];
        byRoad.push(edge.id);
        this.edgesByRoadId.set(seg.roadId, byRoad);
      }
    });
  }

  public otherNode(edge: GraphEdge, nodeId: number): number {
    return edge.a === nodeId ? edge.b : edge.a;
  }

  /** Unit direction of travel from `fromNode` across `edge`. */
  public directedDir(edge: GraphEdge, fromNode: number): Pt {
    const from = this.nodes[fromNode];
    const to = this.nodes[this.otherNode(edge, fromNode)];
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: dx / len, y: dy / len };
  }

  /**
   * Point at `alongPx` from `fromNode` along the edge (directed), offset by
   * `lateral` px to the driver's LEFT (screen coords: left of east is north).
   * Left-hand traffic lane centre = lateral +width/4; pavements = ±(width/2+16).
   */
  public lanePoint(edge: GraphEdge, fromNode: number, alongPx: number, lateral: number): Pt {
    const from = this.nodes[fromNode];
    const dir = this.directedDir(edge, fromNode);
    return {
      x: from.x + dir.x * alongPx + dir.y * lateral,
      y: from.y + dir.y * alongPx - dir.x * lateral,
    };
  }

  public nearestNodeId(x: number, y: number): number {
    let best = 0;
    let bestD = Infinity;
    for (const n of this.nodes) {
      const d = (n.x - x) * (n.x - x) + (n.y - y) * (n.y - y);
      if (d < bestD) {
        bestD = d;
        best = n.id;
      }
    }
    return best;
  }

  public nearestPoint(x: number, y: number): { edgeId: number; t: number; dist: number; point: Pt } {
    let bestEdge = 0;
    let bestT = 0;
    let bestDist = Infinity;
    let bestPoint: Pt = { x: 0, y: 0 };
    for (const e of this.edges) {
      const a = this.nodes[e.a];
      const b = this.nodes[e.b];
      const { t, dist, point } = project({ x, y }, a, b);
      if (dist < bestDist) {
        bestDist = dist;
        bestEdge = e.id;
        bestT = t;
        bestPoint = point;
      }
    }
    return { edgeId: bestEdge, t: bestT, dist: bestDist, point: bestPoint };
  }

  /** Random edge weighted by length (for spawners). */
  public randomEdge(rng: () => number): GraphEdge {
    const r = rng() * this.totalLength;
    for (let i = 0; i < this.cumulativeLengths.length; i++) {
      if (r <= this.cumulativeLengths[i]) return this.edges[i];
    }
    return this.edges[this.edges.length - 1];
  }

  /** Dijkstra shortest route (few dozen nodes — linear scan is plenty). */
  public findRoute(fromNode: number, toNode: number): Route | null {
    if (fromNode === toNode) return { nodes: [fromNode], edges: [] };
    const dist = new Map<number, number>();
    const prevNode = new Map<number, number>();
    const prevEdge = new Map<number, number>();
    const visited = new Set<number>();
    dist.set(fromNode, 0);

    for (;;) {
      let u = -1;
      let du = Infinity;
      dist.forEach((d, id) => {
        if (!visited.has(id) && d < du) {
          du = d;
          u = id;
        }
      });
      if (u === -1) return null;
      if (u === toNode) break;
      visited.add(u);
      for (const eid of this.adjacency.get(u) ?? []) {
        const e = this.edges[eid];
        const v = this.otherNode(e, u);
        const nd = du + e.length;
        if (nd < (dist.get(v) ?? Infinity)) {
          dist.set(v, nd);
          prevNode.set(v, u);
          prevEdge.set(v, eid);
        }
      }
    }

    const nodes: number[] = [toNode];
    const edges: number[] = [];
    let cur = toNode;
    while (cur !== fromNode) {
      const pe = prevEdge.get(cur);
      const pn = prevNode.get(cur);
      if (pe === undefined || pn === undefined) return null;
      edges.push(pe);
      nodes.push(pn);
      cur = pn;
    }
    nodes.reverse();
    edges.reverse();
    return { nodes, edges };
  }
}

export function buildRoadGraph(map: GameMap): RoadGraph {
  return new RoadGraph(map);
}
