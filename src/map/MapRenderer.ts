import Phaser from 'phaser';
import type { BuildingDef, GameMap } from './MapData';
import { buildRoadGraph, type RoadGraph } from '../systems/RoadGraph';
import {
  BREAKER_BAND,
  ZEBRA_BAND,
  buildJunctions,
  hasMedian,
  isInJunctionClearance,
  offsetPoint,
  visibleSpans,
  type JunctionInfo,
} from './RoadMarkings';
import { computeSignalHeads, type SignalHeadDef } from '../systems/Signals';
import { mulberry32, seedFromString } from '../utils/rng';

/**
 * Bakes the static city into 512px RenderTexture chunks, created on demand
 * around the camera and evicted when far away (architecture.md §4).
 * Baking the whole 6400x6400 world up front would allocate ~164 MB of GPU
 * texture; the chunk cache keeps only ~16 chunks resident.
 *
 * Draw order per chunk: ALL sidewalks → ALL asphalt → ALL markings →
 * buildings/props. Layering per-pass (not per-road) keeps road
 * crossings clean: a crossing road's pavement never paints over another
 * road's carriageway, and markings break before junction boxes (see
 * RoadMarkings). Dynamic entities (car depth 20) render above; labels 30.
 */
const CHUNK = 512;
const DEPTH_CHUNK = 10;
const DEPTH_LABEL = 30;

const KIND_COLORS: Record<string, number> = {
  house: 0xb5674c,
  hostel: 0xc9a86a,
  office: 0x8fa3b8,
  'it-block': 0x6f87a8,
  'shop-row': 0xd98e4a,
  cafe: 0xa26769,
  hotel: 0x7d9b76,
  garage: 0x707882,
};

// Road palette — warm concrete city (design.md §10), markings in worn whites.
const PAVEMENT = 0xa8a294;
const PAVEMENT_SEAM = 0x8b877b;
const KERB = 0x6f6c60;
const ASPHALT = 0x3b3b42;
const ASPHALT_WEAR = 0x2e2e35;
const PATCH = 0x24242a;
const TAR_PATCH = 0x2c2c33;
const POTHOLE_RIM = 0x5a564c;
const GRATE = 0x232329;
const MANHOLE_RIM = 0x55555e;
const MANHOLE = 0x2b2b31;
const MEDIAN = 0xb3ae9e;
const MEDIAN_PLANT = 0x3d6b2e;
const MEDIAN_PLANT_LT = 0x54883f;
const BREAKER_BLACK = 0x24242a;
const BREAKER_YELLOW = 0xd8a41e;
const EDGE_LINE = 0xdcd6bd;
const LANE_LINE = 0xe4dec2;
const CENTRE_LINE = 0xe0aa3a;
const ZEBRA = 0xefe9d8;
const STOP_LINE = 0xf5f1e3;
const BOX_LINE = 0xd9a62e;

/** Pavement band width (px) beyond each asphalt edge. Peds walk at +16. */
const SIDEWALK_BAND = 18;
const SEAM_SPACING = 44;

function shade(hex: number, amt: number): number {
  const clamp = (v: number) => Math.max(0, Math.min(255, v));
  const r = clamp(((hex >> 16) & 255) + amt);
  const g = clamp(((hex >> 8) & 255) + amt);
  const b = clamp((hex & 255) + amt);
  return (r << 16) | (g << 8) | b;
}

export interface CollisionRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export class MapRenderer {
  /** Building footprints shrunk by 8px per side (forgiving, §5). */
  public readonly collisionRects: CollisionRect[];

  private readonly chunks = new Map<number, Phaser.GameObjects.RenderTexture>();
  private readonly labels: Phaser.GameObjects.Text[] = [];
  private readonly toDestroy: number[] = [];
  private readonly cols: number;
  private readonly rows: number;
  private readonly junctions: JunctionInfo[];
  /** Per-approach signal heads — only their stop lines are baked here; the
   * poles/lamps are dynamic objects in GameScene. Single source of truth
   * for stop-line placement lives in systems/Signals. */
  private readonly signalHeads: SignalHeadDef[];

  public constructor(
    private readonly scene: Phaser.Scene,
    private readonly map: GameMap,
    graph?: RoadGraph,
  ) {
    // Junction markings derive from the same graph the AI drives on, so
    // zebras/stop lines always sit where vehicles actually stop/turn.
    const roadGraph = graph ?? buildRoadGraph(map);
    this.junctions = buildJunctions(map, roadGraph);
    this.signalHeads = computeSignalHeads(roadGraph, map.signals);
    this.collisionRects = map.buildings.map((b) => ({
      x: b.x + 8,
      y: b.y + 8,
      w: b.w - 16,
      h: b.h - 16,
    }));
    this.cols = Math.ceil((map.size.w * map.tileSize) / CHUNK);
    this.rows = Math.ceil((map.size.h * map.tileSize) / CHUNK);

    for (const lm of map.landmarks) {
      const label = this.scene.add
        .text(lm.x, lm.y, lm.name, {
          fontFamily: 'Arial, sans-serif',
          fontSize: '26px',
          fontStyle: 'bold',
          color: '#ffd23c',
          backgroundColor: 'rgba(0,0,0,0.55)',
          padding: { x: 10, y: 5 },
        })
        .setOrigin(0.5, 1)
        .setDepth(DEPTH_LABEL);
      this.labels.push(label);
    }
  }

  /** Creates chunks covering the camera view (+1 margin), evicts distant ones. */
  public update(camera: Phaser.Cameras.Scene2D.Camera): void {
    const view = camera.worldView;
    const minCx = Phaser.Math.Clamp(Math.floor(view.x / CHUNK) - 1, 0, this.cols - 1);
    const maxCx = Phaser.Math.Clamp(Math.floor((view.right - 1) / CHUNK) + 1, 0, this.cols - 1);
    const minCy = Phaser.Math.Clamp(Math.floor(view.y / CHUNK) - 1, 0, this.rows - 1);
    const maxCy = Phaser.Math.Clamp(Math.floor((view.bottom - 1) / CHUNK) + 1, 0, this.rows - 1);

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const key = cy * 64 + cx;
        if (!this.chunks.has(key)) this.bakeChunk(cx, cy);
      }
    }

    // Evict anything outside a one-chunk wider keep-range (hysteresis).
    const keepMinCx = Math.max(0, minCx - 1);
    const keepMaxCx = Math.min(this.cols - 1, maxCx + 1);
    const keepMinCy = Math.max(0, minCy - 1);
    const keepMaxCy = Math.min(this.rows - 1, maxCy + 1);
    this.toDestroy.length = 0;
    this.chunks.forEach((_rt, key) => {
      const cx = key % 64;
      const cy = Math.floor(key / 64);
      if (cx < keepMinCx || cx > keepMaxCx || cy < keepMinCy || cy > keepMaxCy) {
        this.toDestroy.push(key);
      }
    });
    for (const key of this.toDestroy) {
      this.chunks.get(key)?.destroy();
      this.chunks.delete(key);
    }
  }

  public destroy(): void {
    this.chunks.forEach((rt) => rt.destroy());
    this.chunks.clear();
    for (const label of this.labels) label.destroy();
    this.labels.length = 0;
  }

  private bakeChunk(cx: number, cy: number): void {
    const ox = cx * CHUNK;
    const oy = cy * CHUNK;
    const rt = this.scene.add
      .renderTexture(ox, oy, CHUNK, CHUNK)
      .setOrigin(0, 0)
      .setDepth(DEPTH_CHUNK);

    // Draw the whole map in world coords on a throwaway Graphics, then blit
    // the chunk window into the texture (shapes outside are clipped).
    const g = this.scene.make.graphics({ x: 0, y: 0 }, false);
    this.drawRoads(g);
    this.drawBuildings(g, ox, oy);
    this.drawProps(g, ox, oy);
    rt.draw(g, -ox, -oy);
    g.destroy();

    this.chunks.set(cy * 64 + cx, rt);
  }

  private inChunk(x: number, y: number, w: number, h: number, ox: number, oy: number, pad: number): boolean {
    return x + w + pad > ox && x - pad < ox + CHUNK && y + h + pad > oy && y - pad < oy + CHUNK;
  }

  private drawRoads(g: Phaser.GameObjects.Graphics): void {
    this.drawSidewalks(g);
    this.drawAsphalt(g);
    this.drawMarkings(g);
    this.drawJunctionMarkings(g);
  }

  /** Pass 1: pavement bands + slab seams. The asphalt pass overpaints seams
   * inside junctions, so corners read as clean pavement triangles. */
  private drawSidewalks(g: Phaser.GameObjects.Graphics): void {
    for (const road of this.map.roads) {
      const pts = road.points.map((p) => new Phaser.Math.Vector2(p[0], p[1]));
      const bandW = road.width + SIDEWALK_BAND * 2;
      g.fillStyle(PAVEMENT, 1);
      g.lineStyle(bandW, PAVEMENT, 1);
      g.strokePoints(pts);
      for (const p of pts) g.fillCircle(p.x, p.y, bandW / 2);

      // Slab seams across each pavement band — breaks up the flat band and
      // gives a sense of speed along straight stretches.
      g.lineStyle(2, PAVEMENT_SEAM, 0.55);
      for (let s = 0; s < road.points.length - 1; s++) {
        const [ax, ay] = road.points[s];
        const [bx, by] = road.points[s + 1];
        const len = Math.hypot(bx - ax, by - ay);
        if (len === 0) continue;
        const ux = (bx - ax) / len;
        const uy = (by - ay) / len;
        for (let d = SEAM_SPACING; d < len; d += SEAM_SPACING) {
          const cx = ax + ux * d;
          const cy = ay + uy * d;
          for (const side of [1, -1]) {
            const a = offsetPoint(cx, cy, ux, uy, side * (road.width / 2 + 3));
            const b = offsetPoint(cx, cy, ux, uy, side * (road.width / 2 + SIDEWALK_BAND - 1));
            g.lineBetween(a.x, a.y, b.x, b.y);
          }
        }
      }
    }
  }

  /** Pass 2: carriageway, polished wheel tracks, seeded wear + manholes. */
  private drawAsphalt(g: Phaser.GameObjects.Graphics): void {
    for (const road of this.map.roads) {
      const pts = road.points.map((p) => new Phaser.Math.Vector2(p[0], p[1]));
      g.fillStyle(ASPHALT, 1);
      g.lineStyle(road.width, ASPHALT, 1);
      g.strokePoints(pts);
      for (const p of pts) g.fillCircle(p.x, p.y, road.width / 2);

      for (let s = 0; s < road.points.length - 1; s++) {
        const [ax, ay] = road.points[s];
        const [bx, by] = road.points[s + 1];
        const len = Math.hypot(bx - ax, by - ay);
        if (len === 0) continue;
        const ux = (bx - ax) / len;
        const uy = (by - ay) / len;
        const spans = visibleSpans(ax, ay, bx, by, this.junctions);

        // Darker wheel tracks along both lane centres (left-hand lanes at
        // ±width/4) — subtle, and broken at junctions like the markings.
        g.lineStyle(7, ASPHALT_WEAR, 0.4);
        for (const laneLat of [road.width / 4, -road.width / 4]) {
          for (const trackOff of [-9, 9]) {
            this.strokeSpans(g, ax, ay, ux, uy, laneLat + trackOff, spans);
          }
        }

        // Seeded wear: oil patches, manholes, monsoon potholes. Seeded per
        // segment (never per chunk) so every chunk bake agrees; kept out of
        // junction boxes.
        const rng = mulberry32(seedFromString(`wear:${road.id}:${s}`));
        let d = 120 + rng() * 200;
        while (d < len - 60) {
          const lateral = (rng() * 2 - 1) * (road.width / 2 - 18);
          const p = offsetPoint(ax + ux * d, ay + uy * d, ux, uy, lateral);
          if (!isInJunctionClearance(p.x, p.y, this.junctions)) {
            const pick = rng();
            if (pick < 0.18) {
              g.fillStyle(MANHOLE_RIM, 1);
              g.fillCircle(p.x, p.y, 10);
              g.fillStyle(MANHOLE, 1);
              g.fillCircle(p.x, p.y, 7);
            } else if (pick < 0.38) {
              // Pothole cluster: pale broken rim offset from the dark hole.
              const r = 8 + rng() * 5;
              g.fillStyle(POTHOLE_RIM, 0.55);
              g.fillCircle(p.x + 3, p.y + 4, r + 3);
              g.fillStyle(PATCH, 0.85);
              g.fillCircle(p.x, p.y, r);
              g.fillCircle(p.x + r * 0.8, p.y + r * 0.4, r * 0.55);
              g.fillCircle(p.x - r * 0.7, p.y + r * 0.5, r * 0.45);
            } else {
              g.fillStyle(PATCH, 0.12 + rng() * 0.1);
              g.fillEllipse(p.x, p.y, 30 + rng() * 44, 16 + rng() * 24);
            }
          }
          d += 240 + rng() * 320;
        }

        // Tar repair bands: the dark rectangles Pune roads are re-surfaced
        // in, laid across part of the carriageway with a pale seal edge.
        const tarRng = mulberry32(seedFromString(`tar:${road.id}:${s}`));
        const tarCount = Math.floor(len / 900);
        for (let i = 0; i < tarCount; i++) {
          const td = 300 + tarRng() * (len - 460);
          const across = road.width * (0.4 + tarRng() * 0.35);
          const latC = (tarRng() * 2 - 1) * Math.max(0, road.width / 2 - across / 2 - 6);
          const c = offsetPoint(ax + ux * td, ay + uy * td, ux, uy, latC);
          if (isInJunctionClearance(c.x, c.y, this.junctions)) continue;
          const alongW = 26 + tarRng() * 18;
          g.save();
          g.translateCanvas(c.x, c.y);
          g.rotateCanvas(Math.atan2(uy, ux));
          g.fillStyle(TAR_PATCH, 0.38);
          g.fillRect(-alongW / 2, -across / 2, alongW, across);
          g.fillStyle(POTHOLE_RIM, 0.3);
          g.fillRect(alongW / 2 - 3, -across / 2, 3, across);
          g.restore();
        }

        // Tar-snake cracks: short jagged sealed cracks wandering in the
        // segment frame, clamped inside the carriageway.
        const crackRng = mulberry32(seedFromString(`crack:${road.id}:${s}`));
        const crackCount = Math.floor(len / 700);
        for (let i = 0; i < crackCount; i++) {
          let cs = 160 + crackRng() * (len - 320);
          let clat = (crackRng() * 2 - 1) * (road.width / 2 - 22);
          g.lineStyle(2, PATCH, 0.5);
          for (let k = 0; k < 6; k++) {
            const ns = cs + 24 + crackRng() * 14;
            const nlat = Math.max(
              -(road.width / 2 - 14),
              Math.min(road.width / 2 - 14, clat + (crackRng() * 2 - 1) * 15),
            );
            const a = offsetPoint(ax + ux * cs, ay + uy * cs, ux, uy, clat);
            const b = offsetPoint(ax + ux * ns, ay + uy * ns, ux, uy, nlat);
            g.lineBetween(a.x, a.y, b.x, b.y);
            cs = ns;
            clat = nlat;
          }
        }

        // Kerb drain grates: dark slotted rectangles hugging each edge.
        const grateRng = mulberry32(seedFromString(`grate:${road.id}:${s}`));
        let gd = 220 + grateRng() * 160;
        while (gd < len - 100) {
          const side = grateRng() < 0.5 ? 1 : -1;
          const p = offsetPoint(ax + ux * gd, ay + uy * gd, ux, uy, side * (road.width / 2 - 5));
          if (!isInJunctionClearance(p.x, p.y, this.junctions, -24)) {
            g.save();
            g.translateCanvas(p.x, p.y);
            g.rotateCanvas(Math.atan2(uy, ux));
            g.fillStyle(GRATE, 0.9);
            g.fillRect(-13, -6, 26, 12);
            g.lineStyle(2, MANHOLE_RIM, 0.7);
            for (const gx of [-8, 0, 8]) g.lineBetween(gx, -4, gx, 4);
            g.restore();
          }
          gd += 420 + grateRng() * 300;
        }
      }
    }
  }

  /**
   * Pass 3: kerbs, edge lines, lane dividers, centre line/median.
   * 4-lane roads: dashed lane dividers at ±width/4 — the lane centres the AI
   * actually drives in. Wide arterials (RoadMarkings.hasMedian) get a raised
   * concrete median with black/yellow painted edges and shrubs instead of a
   * painted centre line; other 4-lane roads get a dashed amber centre.
   * 2-lane roads: double solid centre, no dividers.
   * Alphas are kept worn (< 1) — Pune markings fade fast.
   * All lines break before junctions (RoadMarkings.visibleSpans).
   */
  private drawMarkings(g: Phaser.GameObjects.Graphics): void {
    for (const road of this.map.roads) {
      const lanes = road.lanes ?? 2;
      const half = road.width / 2;
      const median = hasMedian(road.width, lanes);
      for (let s = 0; s < road.points.length - 1; s++) {
        const [ax, ay] = road.points[s];
        const [bx, by] = road.points[s + 1];
        const len = Math.hypot(bx - ax, by - ay);
        if (len === 0) continue;
        const ux = (bx - ax) / len;
        const uy = (by - ay) / len;
        const spans = visibleSpans(ax, ay, bx, by, this.junctions);

        // Kerb: crisp darker edge where asphalt meets pavement.
        g.lineStyle(5, KERB, 1);
        for (const side of [1, -1]) this.strokeSpans(g, ax, ay, ux, uy, side * half, spans);

        // Edge lines inset from the kerb.
        g.lineStyle(3, EDGE_LINE, 0.78);
        for (const side of [1, -1]) this.strokeSpans(g, ax, ay, ux, uy, side * (half - 7), spans);

        if (lanes >= 4) {
          g.lineStyle(3, LANE_LINE, 0.72);
          for (const side of [1, -1]) {
            this.strokeDashedSpans(g, ax, ay, ux, uy, side * (road.width / 4), spans, 24, 20);
          }
          if (median) {
            this.drawMedianSegment(g, road.id, s, ax, ay, ux, uy, len, spans);
          } else {
            g.lineStyle(4, CENTRE_LINE, 0.82);
            this.strokeDashedSpans(g, ax, ay, ux, uy, 0, spans, 30, 22);
          }
        } else {
          g.lineStyle(3, LANE_LINE, 0.85);
          for (const side of [1, -1]) this.strokeSpans(g, ax, ay, ux, uy, side * 3.5, spans);
        }
      }

      // Median strip joints at bends (wedge gaps between segment strips).
      if (median) {
        g.fillStyle(MEDIAN, 1);
        for (let i = 1; i < road.points.length - 1; i++) {
          g.fillCircle(road.points[i][0], road.points[i][1], 7);
        }
      }
    }
  }

  /**
   * Raised centre median for Pune arterials: concrete strip, black/yellow
   * painted kerb edges (alternating 20px dashes), seeded shrub blobs.
   * Spans break at junctions like every other marking, so turning traffic
   * crosses where the median ends.
   */
  private drawMedianSegment(
    g: Phaser.GameObjects.Graphics,
    roadId: string,
    segIndex: number,
    ax: number,
    ay: number,
    ux: number,
    uy: number,
    len: number,
    spans: Array<[number, number]>,
  ): void {
    g.lineStyle(13, MEDIAN, 1);
    this.strokeSpans(g, ax, ay, ux, uy, 0, spans);

    for (const side of [1, -1]) {
      g.lineStyle(4, BREAKER_BLACK, 0.95);
      this.strokeDashedSpans(g, ax, ay, ux, uy, side * 7, spans, 20, 20, 0);
      g.lineStyle(4, BREAKER_YELLOW, 0.95);
      this.strokeDashedSpans(g, ax, ay, ux, uy, side * 7, spans, 20, 20, 20);
    }

    const rng = mulberry32(seedFromString(`median-plant:${roadId}:${segIndex}`));
    let d = 140 + rng() * 160;
    while (d < len - 80) {
      const p = offsetPoint(ax + ux * d, ay + uy * d, ux, uy, (rng() * 2 - 1) * 3);
      if (!isInJunctionClearance(p.x, p.y, this.junctions)) {
        g.fillStyle(MEDIAN_PLANT, 1);
        g.fillEllipse(p.x, p.y, 19 + rng() * 8, 12 + rng() * 5);
        g.fillStyle(MEDIAN_PLANT_LT, 1);
        g.fillCircle(p.x - 3 + rng() * 6, p.y - 2 + rng() * 4, 4 + rng() * 3);
      }
      d += 240 + rng() * 160;
    }
  }

  /**
   * Junction furniture: zebra crossing on every approach, black/yellow
   * speed-breaker bands on main-road approaches to unsignalised junctions,
   * plus — at signal junctions — a yellow keep-clear box. Stop lines are
   * painted from computeSignalHeads geometry (systems/Signals), the same
   * placement the signal poles use. Local frame per crossing: +x points out
   * of the junction, +y is left of the approach direction (toward the
   * junction), matching RoadGraph.lanePoint.
   */
  private drawJunctionMarkings(g: Phaser.GameObjects.Graphics): void {
    // Stop lines across each signal approach's left-hand waiting half.
    g.lineStyle(6, STOP_LINE, 0.92);
    for (const head of this.signalHeads) {
      g.lineBetween(head.stopLine.x1, head.stopLine.y1, head.stopLine.x2, head.stopLine.y2);
    }

    for (const j of this.junctions) {
      if (j.signal) {
        // Yellow box: hatch clipped to the junction circle + border ring.
        const r = j.radius * 0.92;
        const d45 = Math.SQRT1_2;
        g.lineStyle(3, BOX_LINE, 0.22);
        for (let c = -r; c <= r; c += 48) {
          const halfChord = Math.sqrt(Math.max(0, r * r - c * c));
          g.lineBetween(
            j.x + d45 * c + d45 * halfChord,
            j.y - d45 * c + d45 * halfChord,
            j.x + d45 * c - d45 * halfChord,
            j.y - d45 * c - d45 * halfChord,
          );
        }
        g.lineStyle(4, BOX_LINE, 0.55);
        g.strokeCircle(j.x, j.y, r);
      }

      for (const cr of j.crossings) {
        g.save();
        g.translateCanvas(j.x, j.y);
        g.rotateCanvas(Math.atan2(cr.dy, cr.dx));

        // Zebra: bars parallel to traffic flow, repeated across the road.
        const usable = cr.edgeWidth - 16;
        const stripeW = 10;
        const period = stripeW + 8;
        const count = Math.max(1, Math.floor((usable + 8) / period));
        const startLat = -((count * period - 8) / 2);
        g.fillStyle(ZEBRA, 0.74);
        for (let i = 0; i < count; i++) {
          g.fillRect(cr.zebraDist - ZEBRA_BAND / 2, startLat + i * period, ZEBRA_BAND, stripeW);
        }

        // Speed breaker (unsignalised main-road approaches): alternating
        // black/yellow transverse segments, as painted across Pune roads.
        if (cr.breakerDist > 0) {
          const usableB = cr.edgeWidth - 12;
          const seg = 18;
          const segCount = Math.max(1, Math.floor(usableB / seg));
          const bStart = -(segCount * seg) / 2;
          for (let i = 0; i < segCount; i++) {
            g.fillStyle(i % 2 === 0 ? BREAKER_BLACK : BREAKER_YELLOW, 0.92);
            g.fillRect(cr.breakerDist - BREAKER_BAND / 2, bStart + i * seg, BREAKER_BAND, seg - 2);
          }
        }
        g.restore();
      }
    }
  }

  /** Solid offset line over the given along-segment spans. */
  private strokeSpans(
    g: Phaser.GameObjects.Graphics,
    ax: number,
    ay: number,
    ux: number,
    uy: number,
    lateral: number,
    spans: Array<[number, number]>,
  ): void {
    for (const [s0, s1] of spans) {
      const a = offsetPoint(ax + ux * s0, ay + uy * s0, ux, uy, lateral);
      const b = offsetPoint(ax + ux * s1, ay + uy * s1, ux, uy, lateral);
      g.lineBetween(a.x, a.y, b.x, b.y);
    }
  }

  /** Dashed offset line; dash phase is by distance along the segment, so
   * spans broken at junctions resume on the same dash rhythm. `phase`
   * shifts the rhythm (e.g. yellow dashes interleaved with black). */
  private strokeDashedSpans(
    g: Phaser.GameObjects.Graphics,
    ax: number,
    ay: number,
    ux: number,
    uy: number,
    lateral: number,
    spans: Array<[number, number]>,
    dash: number,
    gap: number,
    phase = 0,
  ): void {
    const period = dash + gap;
    for (const [s0, s1] of spans) {
      let d = Math.ceil((s0 - phase) / period) * period + phase;
      for (; d < s1; d += period) {
        const e = Math.min(d + dash, s1);
        const a = offsetPoint(ax + ux * d, ay + uy * d, ux, uy, lateral);
        const b = offsetPoint(ax + ux * e, ay + uy * e, ux, uy, lateral);
        g.lineBetween(a.x, a.y, b.x, b.y);
      }
    }
  }

  private drawBuildings(g: Phaser.GameObjects.Graphics, ox: number, oy: number): void {
    this.map.buildings.forEach((b: BuildingDef, i: number) => {
      if (!this.inChunk(b.x, b.y, b.w, b.h, ox, oy, 24)) return;
      const col = KIND_COLORS[b.kind] ?? KIND_COLORS.house;

      g.fillStyle(0x000000, 0.22);
      g.fillRect(b.x + 10, b.y + 12, b.w, b.h);

      g.fillStyle(col, 1);
      g.fillRect(b.x, b.y, b.w, b.h);

      g.fillStyle(shade(col, 28), 1);
      g.fillRect(b.x + 10, b.y + 10, b.w - 20, b.h - 20);

      g.lineStyle(3, shade(col, -42), 1);
      g.strokeRect(b.x, b.y, b.w, b.h);

      // Rooftop clutter — seeded per building, so identical in every chunk.
      const rng = mulberry32(seedFromString(`${b.kind}:${i}:${b.x},${b.y}`));
      const details = 2 + Math.floor(rng() * 3);
      for (let d = 0; d < details; d++) {
        const dw = 18 + rng() * 36;
        const dh = 14 + rng() * 26;
        const dx = b.x + 14 + rng() * Math.max(1, b.w - 28 - dw);
        const dy = b.y + 14 + rng() * Math.max(1, b.h - 28 - dh);
        g.fillStyle(rng() > 0.5 ? 0x4c4c52 : 0x6e6e76, 1);
        g.fillRect(dx, dy, dw, dh);
      }
      if (rng() > 0.55) {
        // Water tank.
        g.fillStyle(0x2f4858, 1);
        g.fillCircle(b.x + b.w - 30, b.y + 30, 13);
      }
    });
  }

  private drawProps(g: Phaser.GameObjects.Graphics, ox: number, oy: number): void {
    for (const prop of this.map.props) {
      if (!this.inChunk(prop.x, prop.y, 0, 0, ox, oy, 44)) continue;
      if (prop.kind === 'tree') {
        g.fillStyle(0x5d4037, 1);
        g.fillRect(prop.x - 3, prop.y - 3, 6, 12);
        g.fillStyle(0x3e7d32, 1);
        g.fillCircle(prop.x, prop.y - 8, 17);
        g.fillStyle(0x4c9440, 1);
        g.fillCircle(prop.x - 6, prop.y - 13, 10);
      } else if (prop.kind === 'chai-stall') {
        g.fillStyle(0xe07b2a, 1);
        g.fillRect(prop.x - 27, prop.y - 18, 54, 20);
        g.fillStyle(0x8a5a33, 1);
        g.fillRect(prop.x - 22, prop.y + 2, 44, 12);
        g.fillStyle(0x3a2a1a, 1);
        g.fillRect(prop.x - 2, prop.y - 2, 4, 6);
      } else if (prop.kind === 'fuel-pump') {
        g.fillStyle(0xf0ece2, 1);
        g.fillRect(prop.x - 11, prop.y - 18, 22, 34);
        g.fillStyle(0xc22e24, 1);
        g.fillRect(prop.x - 11, prop.y - 18, 22, 8);
        g.fillStyle(0x22242a, 1);
        g.fillRect(prop.x - 6, prop.y - 6, 12, 10);
        g.lineStyle(2, 0x22242a, 1);
        g.lineBetween(prop.x + 11, prop.y - 10, prop.x + 17, prop.y + 4);
      }
    }
  }

  // Signal poles/heads are dynamic per-approach objects in GameScene
  // (computeSignalHeads in systems/Signals.ts) so each corner shows its own
  // axis aspect; only stop-line/zebra paint is baked here (RoadMarkings).
}
