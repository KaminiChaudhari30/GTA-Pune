import type { Pt } from './RoadGraph';
import type { RoadGraph } from './RoadGraph';

/**
 * Two-phase traffic signals (EW vs NS) at graph nodes nearest to the map's
 * signal points. Pure logic: phase is a pure function of time, so tests and
 * any future multiplayer step can evaluate it deterministically.
 *
 * Cycle (18s default): EW green 44% → EW amber 6% → NS green 44% → NS amber 6%.
 * "Red" for an approaching vehicle includes amber (stop if able).
 */
export type Axis = 'EW' | 'NS';

export interface SignalPhase {
  greenAxis: Axis;
  amberAxis: Axis | null;
  /** Police all-stop clearance: every approach must hold. */
  allStop: boolean;
}

export class SignalController {
  private readonly nodeToSignal = new Map<number, number>();
  private readonly cycleSec: number;

  public constructor(
    graph: RoadGraph,
    signalPoints: Pt[],
    cycleSec = 21,
  ) {
    this.cycleSec = cycleSec;
    signalPoints.forEach((p, i) => {
      this.nodeToSignal.set(graph.nearestNodeId(p.x, p.y), i);
    });
  }

  public signalIndexAtNode(nodeId: number): number | undefined {
    return this.nodeToSignal.get(nodeId);
  }

  public hasSignalAtNode(nodeId: number): boolean {
    return this.nodeToSignal.has(nodeId);
  }

  public phaseAt(_signalIndex: number, timeSec: number): SignalPhase {
    const t = ((timeSec % this.cycleSec) + this.cycleSec) % this.cycleSec;
    // Police-controlled cycle (21s default): the officer waves one axis
    // through, shows amber, then stops EVERYONE for 1s while the junction
    // clears (all-stop), before waving the cross axis through.
    const greenDur = this.cycleSec * (8.5 / 21);
    const amberDur = this.cycleSec * (1 / 21);
    const stopDur = amberDur;
    if (t < greenDur) return { greenAxis: 'EW', amberAxis: null, allStop: false };
    if (t < greenDur + amberDur) return { greenAxis: 'EW', amberAxis: 'EW', allStop: false };
    if (t < greenDur + amberDur + stopDur) return { greenAxis: 'EW', amberAxis: null, allStop: true };
    if (t < greenDur * 2 + amberDur + stopDur) return { greenAxis: 'NS', amberAxis: null, allStop: false };
    if (t < greenDur * 2 + amberDur * 2 + stopDur) return { greenAxis: 'NS', amberAxis: 'NS', allStop: false };
    return { greenAxis: 'NS', amberAxis: null, allStop: true };
  }

  /** Axis of travel for a heading angle (radians, 0=east, y-down). */
  public static axisForHeading(angle: number): Axis {
    return Math.abs(Math.cos(angle)) >= Math.abs(Math.sin(angle)) ? 'EW' : 'NS';
  }

  /**
   * True when traffic approaching `nodeId` on `headingAngle` must stop.
   * Amber belongs to the ending axis: that axis may proceed to clear the
   * junction, while the cross axis still waits (no all-red dead time, and
   * no vehicles braking to a halt inside the box on amber).
   */
  public isRedFor(nodeId: number, headingAngle: number, timeSec: number): boolean {
    const idx = this.nodeToSignal.get(nodeId);
    if (idx === undefined) return false;
    const phase = this.phaseAt(idx, timeSec);
    const axis = SignalController.axisForHeading(headingAngle);
    if (phase.allStop) return true; // police hold: every approach waits
    if (phase.amberAxis) return phase.amberAxis !== axis;
    return phase.greenAxis !== axis;
  }

  public isGreenFor(nodeId: number, headingAngle: number, timeSec: number): boolean {
    return !this.isRedFor(nodeId, headingAngle, timeSec);
  }
}

export interface SignalHeadDef {
  nodeId: number;
  signalIndex: number;
  edgeId: number;
  fromNode: number;
  axis: Axis;
  /** Pole position: far-left corner for this approach. */
  x: number;
  y: number;
  /** Painted stop line across the approach (left) lane at the junction mouth. */
  stopLine: { x1: number; y1: number; x2: number; y2: number };
}

/**
 * One signal head per incoming approach at each signalized junction, placed
 * at the far-left corner for that approach (real-world placement for
 * left-hand traffic): beyond the junction box along the approach direction,
 * offset to the driver's left. Opposite approaches share an axis/phase.
 */
export function computeSignalHeads(graph: RoadGraph, signalPoints: Pt[]): SignalHeadDef[] {
  const heads: SignalHeadDef[] = [];
  signalPoints.forEach((p, signalIndex) => {
    const nodeId = graph.nearestNodeId(p.x, p.y);
    const node = graph.nodes[nodeId];
    let crossHalf = 0;
    for (const eid of graph.adjacency.get(nodeId) ?? []) {
      crossHalf = Math.max(crossHalf, graph.edges[eid].width / 2);
    }
    for (const eid of graph.adjacency.get(nodeId) ?? []) {
      const edge = graph.edges[eid];
      const fromNode = graph.otherNode(edge, nodeId);
      const u = graph.directedDir(edge, fromNode);
      const leftX = u.y;
      const leftY = -u.x;
      const beyond = crossHalf + 18;
      const lateral = edge.width / 2 + 16;
      const alongStop = edge.length - (crossHalf + 8);
      const c0 = graph.lanePoint(edge, fromNode, alongStop, 0);
      const c1 = graph.lanePoint(edge, fromNode, alongStop, edge.width / 2);
      heads.push({
        nodeId,
        signalIndex,
        edgeId: eid,
        fromNode,
        axis: SignalController.axisForHeading(Math.atan2(u.y, u.x)),
        x: node.x + u.x * beyond + leftX * lateral,
        y: node.y + u.y * beyond + leftY * lateral,
        stopLine: { x1: c0.x, y1: c0.y, x2: c1.x, y2: c1.y },
      });
    }
  });
  return heads;
}
