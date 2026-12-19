import { describe, expect, it } from 'vitest';
import mapJson from '../src/data/map.json';
import { validateMap } from '../src/map/MapData';
import { buildRoadGraph } from '../src/systems/RoadGraph';
import {
  MARKING_CLEARANCE,
  ZEBRA_BAND,
  ZEBRA_GAP,
  buildJunctions,
  hasMedian,
  isInJunctionClearance,
  offsetPoint,
  visibleSpans,
} from '../src/map/RoadMarkings';

const map = validateMap(mapJson);
const graph = buildRoadGraph(map);
const junctions = buildJunctions(map, graph);

function junctionAt(x: number, y: number) {
  return junctions.find((j) => j.x === x && j.y === y);
}

describe('junction markings from shipped map', () => {
  it('flags every authored signal as a signal junction', () => {
    for (const sg of map.signals) {
      const j = junctions.find((jj) => Math.hypot(jj.x - sg.x, jj.y - sg.y) < 2);
      expect(j, `signal at ${sg.x},${sg.y}`).toBeDefined();
      expect(j?.signal).toBe(true);
    }
  });

  it('gives the main signal junction a zebra crossing on every approach', () => {
    const j = junctionAt(3200, 3300);
    expect(j).toBeDefined();
    if (!j) return;
    // FC Road west+east and Bund Garden south meet here (3 approaches).
    expect(j.crossings.length).toBe(3);
    for (const cr of j.crossings) {
      // Zebra band starts ZEBRA_GAP outside the junction box — clear of the
      // radius+8 stop line computeSignalHeads paints (box → stop → zebra).
      expect(cr.zebraDist - ZEBRA_BAND / 2).toBe(j.radius + ZEBRA_GAP);
      expect(cr.breakerDist).toBe(0); // no breakers at signal junctions
      expect(Math.hypot(cr.dx, cr.dy)).toBeCloseTo(1, 5);
    }
  });

  it('puts speed breakers on main-road approaches to unsignalised junctions only', () => {
    const j = junctionAt(2400, 3300); // FC Road × Cantonment Cut, no signal
    expect(j).toBeDefined();
    if (!j) return;
    expect(j.signal).toBe(false);
    for (const cr of j.crossings) {
      if (cr.edgeWidth >= 100) {
        expect(cr.breakerDist).toBeGreaterThan(cr.zebraDist + ZEBRA_BAND / 2);
      } else {
        expect(cr.breakerDist).toBe(0); // narrow lane (90px) gets no breaker
      }
    }
    const kp = junctionAt(5000, 3000);
    expect(kp?.crossings.every((cr) => cr.breakerDist > 0)).toBe(true);
  });

  it('keeps marking clearance beyond the zebra so dashes never cross it', () => {
    for (const j of junctions) {
      expect(j.clearRadius).toBe(j.radius + MARKING_CLEARANCE);
      for (const cr of j.crossings) {
        expect(j.clearRadius).toBeGreaterThanOrEqual(cr.zebraDist + ZEBRA_BAND / 2);
      }
    }
  });

  it('reserves raised medians for wide Pune arterials', () => {
    expect(hasMedian(120, 4)).toBe(true); // FC Road
    expect(hasMedian(110, 4)).toBe(true); // KP Main / Viman Road
    expect(hasMedian(100, 4)).toBe(false); // University Road — painted centre
    expect(hasMedian(90, 2)).toBe(false); // Cantonment Cut lane
    expect(hasMedian(120, 2)).toBe(false); // wide but single carriageway pair
  });
});

describe('visibleSpans', () => {
  it('breaks markings around a junction the segment passes through', () => {
    // Horizontal segment straight through the 3200,3300 signal junction.
    const spans = visibleSpans(2600, 3300, 3800, 3300, junctions);
    const total = spans.reduce((n, [a, b]) => n + (b - a), 0);
    expect(spans.length).toBeGreaterThanOrEqual(2);
    expect(total).toBeLessThan(1200);
    for (const [a, b] of spans) {
      expect(b).toBeLessThanOrEqual(1600);
      expect(a).toBeGreaterThanOrEqual(0);
    }
    // Nothing drawn inside the clear circle around the junction centre.
    for (const [a, b] of spans) {
      const mid = 2600 + (a + b) / 2;
      expect(Math.abs(mid - 3200)).toBeGreaterThan(50);
    }
  });

  it('leaves segments far from junctions untouched', () => {
    const spans = visibleSpans(100, 100, 900, 100, junctions);
    expect(spans).toEqual([[0, 800]]);
  });

  it('clips a blocked interval that starts before the segment', () => {
    // Segment starting inside the junction clear zone.
    const spans = visibleSpans(3200, 3300, 4000, 3300, junctions);
    expect(spans.length).toBe(1);
    expect(spans[0][0]).toBeGreaterThan(50);
    expect(spans[0][1]).toBe(800);
  });
});

describe('offsetPoint / clearance helpers', () => {
  it('offsets to the driver\'s left (north when heading east)', () => {
    const p = offsetPoint(100, 200, 1, 0, 30);
    expect(p.x).toBe(100);
    expect(p.y).toBe(170);
    const q = offsetPoint(100, 200, 0, 1, 30); // heading south -> left is east
    expect(q.x).toBe(130);
    expect(q.y).toBe(200);
  });

  it('reports junction centres as inside clearance and distant points as clear', () => {
    const j = junctionAt(3200, 3300);
    if (!j) throw new Error('junction missing');
    expect(isInJunctionClearance(j.x, j.y, junctions)).toBe(true);
    expect(isInJunctionClearance(100, 100, junctions)).toBe(false);
  });
});
