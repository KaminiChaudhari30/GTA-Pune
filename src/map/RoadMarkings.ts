import type { GameMap } from './MapData';
import type { Pt, RoadGraph } from '../systems/RoadGraph';

/**
 * Junction marking layout derived from the RoadGraph — pure geometry, no
 * Phaser, so the 3D migration can paint the same zebras/stop lines on its
 * road ribbons (architecture.md §10). MapRenderer consumes this; tests pin
 * the shipped-map layout.
 *
 * Conventions match RoadGraph.lanePoint: lateral > 0 is the driver's LEFT
 * when travelling along (dx, dy) (screen coords, y down) — left-hand traffic.
 */

/** Along-road length of a zebra band (px). */
export const ZEBRA_BAND = 30;
/**
 * Gap between junction box edge (radius) and zebra band start. Sized so the
 * band clears the signal stop line that computeSignalHeads (systems/Signals)
 * paints at radius+8 (half-width 3): order from junction outward is box →
 * stop line → zebra, as on real signalised approaches.
 */
export const ZEBRA_GAP = 17;
/** Along-road width of a speed-breaker band (px). */
export const BREAKER_BAND = 24;
/** Distance from zebra far edge to speed-breaker centre (px). */
export const BREAKER_GAP = 46;

/**
 * Pune main roads carry a raised central median; narrow lanes don't.
 * Median = wide multi-lane arterial only — the AI lane centres at ±width/4
 * stay clear of the 13px strip for the widths that qualify (≥110px).
 */
export function hasMedian(width: number, lanes: number): boolean {
  return lanes >= 4 && width >= 110;
}
/**
 * Markings (dashes, edge lines, kerbs) are suppressed within
 * junction radius + this clearance, so they never paint across a junction
 * box or a zebra band. Must exceed the zebra far edge (ZEBRA_GAP +
 * ZEBRA_BAND = 47); 58 also keeps dashes off the stop line at radius+11.
 */
export const MARKING_CLEARANCE = 58;

export interface CrossingInfo {
  /** Unit vector pointing OUT of the junction along the incident edge. */
  dx: number;
  dy: number;
  edgeWidth: number;
  /** Distance from junction centre to zebra band centre. */
  zebraDist: number;
  /**
   * Unsignalised junctions on main roads (width ≥ 100): distance to the
   * speed-breaker band centre — the black/yellow rumble strips Pune puts
   * before crossings. 0 where there is no breaker.
   */
  breakerDist: number;
}

export interface JunctionInfo {
  nodeId: number;
  x: number;
  y: number;
  /** Max half-width of incident roads — the junction box roughly fills this. */
  radius: number;
  /** Markings suppressed within this radius of the centre. */
  clearRadius: number;
  signal: boolean;
  crossings: CrossingInfo[];
}

/** Point offset from (x, y) by `lateral` px to the LEFT of travel dir (dx, dy). */
export function offsetPoint(x: number, y: number, dx: number, dy: number, lateral: number): Pt {
  return { x: x + dy * lateral, y: y - dx * lateral };
}

/**
 * Junctions = graph nodes of degree ≥ 3, plus every signal node (a signal
 * always needs its stop lines even if a future map makes it degree 2).
 */
export function buildJunctions(map: GameMap, graph: RoadGraph): JunctionInfo[] {
  const signalNodes = new Set(map.signals.map((s) => graph.nearestNodeId(s.x, s.y)));
  const junctions: JunctionInfo[] = [];

  for (const node of graph.nodes) {
    const edgeIds = graph.adjacency.get(node.id) ?? [];
    const isSignal = signalNodes.has(node.id);
    if (edgeIds.length < 3 && !isSignal) continue;

    let radius = 0;
    for (const eid of edgeIds) radius = Math.max(radius, graph.edges[eid].width / 2);

    const zebraDist = radius + ZEBRA_GAP + ZEBRA_BAND / 2;

    const crossings: CrossingInfo[] = edgeIds.map((eid) => {
      const e = graph.edges[eid];
      const dir = graph.directedDir(e, node.id);
      const breakerDist =
        !isSignal && e.width >= 100 ? zebraDist + ZEBRA_BAND / 2 + BREAKER_GAP : 0;
      return { dx: dir.x, dy: dir.y, edgeWidth: e.width, zebraDist, breakerDist };
    });

    junctions.push({
      nodeId: node.id,
      x: node.x,
      y: node.y,
      radius,
      clearRadius: radius + MARKING_CLEARANCE,
      signal: isSignal,
      crossings,
    });
  }
  return junctions;
}

/** True when (x, y) lies within any junction's marking-suppression radius. */
export function isInJunctionClearance(
  x: number,
  y: number,
  junctions: JunctionInfo[],
  extra = 0,
): boolean {
  for (const j of junctions) {
    const r = j.clearRadius + extra;
    const dx = x - j.x;
    const dy = y - j.y;
    if (dx * dx + dy * dy < r * r) return true;
  }
  return false;
}

/**
 * Distances along segment a→b that lie OUTSIDE every junction clearance
 * circle, as sorted [start, end] spans. Markings are drawn span-by-span so
 * dashes/edge lines stop before junction boxes and zebras. `extra` widens
 * the suppression radius (e.g. negative to let kerbs run closer).
 */
export function visibleSpans(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  junctions: JunctionInfo[],
  extra = 0,
): Array<[number, number]> {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len === 0) return [];

  const blocked: Array<[number, number]> = [];
  for (const j of junctions) {
    const r = j.clearRadius + extra;
    // Projection of junction centre onto the segment (distance along, px).
    const s0 = ((j.x - ax) * dx + (j.y - ay) * dy) / len;
    if (s0 < -r || s0 > len + r) continue;
    const px = ax + (dx / len) * s0;
    const py = ay + (dy / len) * s0;
    const perp = Math.hypot(j.x - px, j.y - py);
    if (perp >= r) continue;
    const half = Math.sqrt(r * r - perp * perp);
    blocked.push([Math.max(0, s0 - half), Math.min(len, s0 + half)]);
  }

  blocked.sort((a, b) => a[0] - b[0]);
  const spans: Array<[number, number]> = [];
  let cursor = 0;
  for (const [bs, be] of blocked) {
    if (bs > cursor) spans.push([cursor, Math.min(bs, len)]);
    cursor = Math.max(cursor, be);
    if (cursor >= len) break;
  }
  if (cursor < len) spans.push([cursor, len]);
  return spans;
}
