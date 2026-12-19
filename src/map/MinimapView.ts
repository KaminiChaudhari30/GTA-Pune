import Phaser from 'phaser';
import {
  MINIMAP_EXPANDED_SIZE,
  MINIMAP_SIZE,
  createMinimapProjection,
  distanceMetres,
  isMinimapRefreshDue,
  minimapLength,
  worldToMinimap,
  type MinimapPin,
  type MinimapProjection,
  type MinimapSnapshot,
} from './Minimap';

/**
 * Phaser drawing for the HUD minimap (architecture.md §2 `map/Minimap.ts`
 * render half; the pure model is Minimap.ts). North-up full-world panel,
 * redrawn at most 10 Hz (MINIMAP_REFRESH_MS) — never per frame.
 *
 * Static geometry (9 roads, 63 buildings) is cheap to restroke at 10 Hz,
 * so no baked RenderTexture is kept: one reused Graphics object, scratch
 * Vector2 arrays rebuilt only when the roads array reference changes, and
 * pooled Text labels whose strings change only when pins change.
 *
 * Pins are shape + letter coded (never colour alone, design.md §12):
 * taxi = yellow diamond T, food = orange circle F, courier = blue square C,
 * petrol = green hexagon P, repair = grey square R, landmark = gold star
 * (faint diamond until discovered), destination = ring-and-dot target.
 * Tap the minimap (or press M) for the expanded map with labels + legend.
 */
const DEPTH_GFX = 900;
const DEPTH_TEXT = 950;
const DEPTH_ZONE = 990;
const MAX_LETTER_LABELS = 16;
const MAX_PIN_LABELS = 12;

const COL_BG = 0x263d2c;
const COL_BUILDING = 0x4a5c45;
const COL_SIDEWALK = 0x8f897c;
const COL_ROAD = 0x404149;
const COL_CAMERA_FILL = 0xffffff;
const COL_PIN_OUTLINE = 0x141414;

const PIN_FILL: Partial<Record<MinimapPin['kind'], number>> = {
  taxi: 0xffd23c,
  food: 0xff8c42,
  courier: 0x4da3ff,
  fuel: 0x53e06b,
  garage: 0xd7dde6,
};
const PIN_LETTER: Partial<Record<MinimapPin['kind'], string>> = {
  taxi: 'T',
  food: 'F',
  courier: 'C',
  fuel: 'P',
  garage: 'R',
};

export class MinimapView {
  private readonly gfx: Phaser.GameObjects.Graphics;
  private readonly zone: Phaser.GameObjects.Zone;
  private readonly letterTexts: Phaser.GameObjects.Text[] = [];
  private readonly letterCache: string[] = [];
  private readonly pinLabelTexts: Phaser.GameObjects.Text[] = [];
  private readonly pinLabelCache: string[] = [];
  private readonly northText: Phaser.GameObjects.Text;
  private readonly hintText: Phaser.GameObjects.Text;
  private readonly titleText: Phaser.GameObjects.Text;
  private readonly legendText: Phaser.GameObjects.Text;
  private readonly objectiveText: Phaser.GameObjects.Text;
  private objectiveCache = '';

  // Dedicated reused point buffers per shape (no slice/alloc per redraw).
  private readonly diamondScratch: Phaser.Math.Vector2[] = [];
  private readonly hexScratch: Phaser.Math.Vector2[] = [];
  private readonly starScratch: Phaser.Math.Vector2[] = [];
  private readonly arrowScratch: Phaser.Math.Vector2[] = [];
  private roadScratch: Phaser.Math.Vector2[][] = [];
  private roadScratchFor: unknown = null;
  private readonly pt = { x: 0, y: 0 };
  private readonly pt2 = { x: 0, y: 0 };

  private expanded = false;
  private lastRedrawMs = -1;
  private forceRedraw = true;

  public constructor(
    private readonly scene: Phaser.Scene,
    private readonly smallX: number,
    private readonly smallY: number,
  ) {
    this.gfx = scene.add.graphics().setScrollFactor(0).setDepth(DEPTH_GFX);

    const mkText = (size: number, color: string, bold = true) =>
      scene.add
        .text(0, 0, '', {
          fontFamily: 'Arial, sans-serif',
          fontSize: `${size}px`,
          fontStyle: bold ? 'bold' : 'normal',
          color,
        })
        .setOrigin(0.5)
        .setScrollFactor(0)
        .setDepth(DEPTH_TEXT)
        .setVisible(false);

    for (let i = 0; i < MAX_LETTER_LABELS; i++) {
      this.letterTexts.push(mkText(11, '#141414'));
      this.letterCache.push('');
    }
    for (let i = 0; i < MAX_PIN_LABELS; i++) {
      const t = scene.add
        .text(0, 0, '', {
          fontFamily: 'Arial, sans-serif',
          fontSize: '12px',
          fontStyle: 'bold',
          color: '#ffffff',
          backgroundColor: 'rgba(0,0,0,0.65)',
          padding: { x: 4, y: 2 },
        })
        .setOrigin(0, 0.5)
        .setScrollFactor(0)
        .setDepth(DEPTH_TEXT)
        .setVisible(false);
      this.pinLabelTexts.push(t);
      this.pinLabelCache.push('');
    }

    this.northText = mkText(12, '#ffffff');
    this.northText.setBackgroundColor('rgba(0,0,0,0.55)');
    this.northText.setPadding(4, 1);
    this.hintText = mkText(11, '#ffd23c');
    this.hintText.setBackgroundColor('rgba(0,0,0,0.55)');
    this.hintText.setPadding(4, 1);
    this.titleText = mkText(16, '#ffd23c');
    this.titleText.setText('PUNE MAP — tap anywhere or press M to close');
    this.legendText = scene.add
      .text(0, 0, 'T Taxi · F Food · C Courier · P Petrol · R Repair · ★ Landmark · ◎ Destination', {
        fontFamily: 'Arial, sans-serif',
        fontSize: '13px',
        color: '#e8e3c8',
      })
      .setOrigin(0.5, 0.5)
      .setScrollFactor(0)
      .setDepth(DEPTH_TEXT)
      .setVisible(false);
    this.objectiveText = mkText(12, '#ffffff');
    this.objectiveText.setBackgroundColor('rgba(0,0,0,0.65)');
    this.objectiveText.setPadding(4, 2);

    this.zone = scene.add
      .zone(0, 0, 1, 1)
      .setScrollFactor(0)
      .setDepth(DEPTH_ZONE)
      .setInteractive({ useHandCursor: true });
    this.zone.on('pointerdown', () => this.toggleExpanded());
    this.layoutZone();

    for (let i = 0; i < 4; i++) this.diamondScratch.push(new Phaser.Math.Vector2());
    for (let i = 0; i < 6; i++) this.hexScratch.push(new Phaser.Math.Vector2());
    for (let i = 0; i < 16; i++) this.starScratch.push(new Phaser.Math.Vector2());
    for (let i = 0; i < 4; i++) this.arrowScratch.push(new Phaser.Math.Vector2());
  }

  public isExpanded(): boolean {
    return this.expanded;
  }

  public setExpanded(expanded: boolean): void {
    if (this.expanded === expanded) return;
    this.expanded = expanded;
    this.forceRedraw = true;
    this.layoutZone();
  }

  public toggleExpanded(): void {
    this.setExpanded(!this.expanded);
  }

  /** Throttled redraw: call every frame, draws at most every 100 ms. */
  public update(nowMs: number, snapshot: MinimapSnapshot): void {
    if (!this.forceRedraw && !isMinimapRefreshDue(this.lastRedrawMs, nowMs)) return;
    this.forceRedraw = false;
    this.lastRedrawMs = nowMs;
    this.draw(snapshot);
  }

  private layoutZone(): void {
    const { width, height } = this.scene.scale;
    if (this.expanded) {
      this.zone.setPosition(width / 2, height / 2);
      this.zone.setSize(width, height);
    } else {
      this.zone.setPosition(this.smallX + MINIMAP_SIZE / 2, this.smallY + MINIMAP_SIZE / 2);
      this.zone.setSize(MINIMAP_SIZE, MINIMAP_SIZE);
    }
  }

  private setTextCached(
    texts: Phaser.GameObjects.Text[],
    cache: string[],
    index: number,
    value: string,
  ): void {
    if (cache[index] !== value) {
      cache[index] = value;
      texts[index].setText(value);
    }
  }

  private draw(snapshot: MinimapSnapshot): void {
    const { width: screenW, height: screenH } = this.scene.scale;
    const g = this.gfx;
    g.clear();

    let panelX = this.smallX;
    let panelY = this.smallY;
    let panelSize = MINIMAP_SIZE;
    let insetTop = 4;
    let insetBottom = 4;
    if (this.expanded) {
      panelSize = MINIMAP_EXPANDED_SIZE;
      panelX = (screenW - panelSize) / 2;
      panelY = (screenH - panelSize) / 2;
      insetTop = 34;
      insetBottom = 34;
      g.fillStyle(0x000000, 0.55);
      g.fillRect(0, 0, screenW, screenH);
    }

    const mapX = panelX + 4;
    const mapY = panelY + insetTop;
    const mapW = panelSize - 8;
    const mapH = panelSize - insetTop - insetBottom;
    const proj = createMinimapProjection(mapX, mapY, mapW, mapH, snapshot.worldW, snapshot.worldH);

    // Panel + backdrop.
    g.fillStyle(COL_BG, 1);
    g.fillRoundedRect(panelX, panelY, panelSize, panelSize, 10);
    g.lineStyle(2, 0x000000, 0.55);
    g.strokeRoundedRect(panelX, panelY, panelSize, panelSize, 10);
    g.lineStyle(1, 0xffffff, 0.3);
    g.strokeRoundedRect(panelX + 2, panelY + 2, panelSize - 4, panelSize - 4, 8);

    this.drawCameraView(g, proj, snapshot);
    this.drawBuildings(g, proj, snapshot);
    this.drawRoads(g, proj, snapshot);
    this.drawObjective(g, proj, snapshot);
    this.drawPins(g, proj, snapshot);
    this.drawPlayerArrow(g, proj, snapshot);

    // Fixed texts.
    this.northText.setVisible(true);
    this.northText.setPosition(panelX + panelSize / 2, mapY + 10);
    this.hintText.setVisible(!this.expanded);
    this.hintText.setPosition(panelX + panelSize - 14, panelY + 12);
    this.titleText.setVisible(this.expanded);
    this.titleText.setPosition(screenW / 2, panelY + 17);
    this.legendText.setVisible(this.expanded);
    this.legendText.setPosition(screenW / 2, panelY + panelSize - 17);
  }

  private drawCameraView(
    g: Phaser.GameObjects.Graphics,
    proj: MinimapProjection,
    snapshot: MinimapSnapshot,
  ): void {
    if (!snapshot.hasCamera) return;
    worldToMinimap(proj, snapshot.camera.x, snapshot.camera.y, this.pt);
    const cw = Math.max(2, minimapLength(proj, snapshot.camera.w));
    const ch = Math.max(2, minimapLength(proj, snapshot.camera.h));
    g.fillStyle(COL_CAMERA_FILL, 0.08);
    g.fillRect(this.pt.x, this.pt.y, cw, ch);
    g.lineStyle(1, 0xffffff, 0.35);
    g.strokeRect(this.pt.x, this.pt.y, cw, ch);
  }

  private drawBuildings(
    g: Phaser.GameObjects.Graphics,
    proj: MinimapProjection,
    snapshot: MinimapSnapshot,
  ): void {
    g.fillStyle(COL_BUILDING, 0.9);
    for (const b of snapshot.buildings) {
      worldToMinimap(proj, b.x, b.y, this.pt);
      const w = Math.max(1, minimapLength(proj, b.w));
      const h = Math.max(1, minimapLength(proj, b.h));
      g.fillRect(this.pt.x, this.pt.y, w, h);
    }
  }

  private drawRoads(
    g: Phaser.GameObjects.Graphics,
    proj: MinimapProjection,
    snapshot: MinimapSnapshot,
  ): void {
    if (this.roadScratchFor !== snapshot.roads) {
      this.roadScratchFor = snapshot.roads;
      this.roadScratch = snapshot.roads.map((r) =>
        r.points.map(() => new Phaser.Math.Vector2()),
      );
    }
    for (let i = 0; i < snapshot.roads.length; i++) {
      const road = snapshot.roads[i];
      const pts = this.roadScratch[i];
      for (let p = 0; p < road.points.length; p++) {
        worldToMinimap(proj, road.points[p][0], road.points[p][1], this.pt);
        pts[p].set(this.pt.x, this.pt.y);
      }
      const asphalt = Math.max(1.5, minimapLength(proj, road.width));
      const walk = Math.max(2.5, minimapLength(proj, road.width + 28));
      g.lineStyle(walk, COL_SIDEWALK, 0.9);
      g.strokePoints(pts);
      for (const p of pts) g.fillCircle(p.x, p.y, walk / 2);
      g.lineStyle(asphalt, COL_ROAD, 1);
      g.strokePoints(pts);
      for (const p of pts) g.fillCircle(p.x, p.y, asphalt / 2);
    }
  }

  private drawObjective(
    g: Phaser.GameObjects.Graphics,
    proj: MinimapProjection,
    snapshot: MinimapSnapshot,
  ): void {
    const obj = snapshot.objective;
    this.objectiveText.setVisible(false);
    if (!obj) {
      this.objectiveCache = '';
      return;
    }
    worldToMinimap(proj, snapshot.playerX, snapshot.playerY, this.pt);
    worldToMinimap(proj, obj.x, obj.y, this.pt2);
    // Dashed straight line player -> destination (no GPS path in MVP, §6).
    const dx = this.pt2.x - this.pt.x;
    const dy = this.pt2.y - this.pt.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 14) {
      const ux = dx / dist;
      const uy = dy / dist;
      g.lineStyle(2, 0xffffff, 0.75);
      for (let d = 10; d + 6 < dist; d += 12) {
        g.lineBetween(this.pt.x + ux * d, this.pt.y + uy * d, this.pt.x + ux * (d + 6), this.pt.y + uy * (d + 6));
      }
    }
    const r = this.expanded ? 10 : 7;
    g.lineStyle(2.5, 0xffffff, 1);
    g.strokeCircle(this.pt2.x, this.pt2.y, r);
    g.fillStyle(0xff4444, 1);
    g.fillCircle(this.pt2.x, this.pt2.y, 3);
    g.lineStyle(2, 0xffffff, 1);
    g.lineBetween(this.pt2.x - r - 4, this.pt2.y, this.pt2.x - r + 1, this.pt2.y);
    g.lineBetween(this.pt2.x + r - 1, this.pt2.y, this.pt2.x + r + 4, this.pt2.y);
    g.lineBetween(this.pt2.x, this.pt2.y - r - 4, this.pt2.x, this.pt2.y - r + 1);
    g.lineBetween(this.pt2.x, this.pt2.y + r - 1, this.pt2.x, this.pt2.y + r + 4);

    if (this.expanded) {
      const metres = Math.round(distanceMetres(snapshot.playerX, snapshot.playerY, obj.x, obj.y, snapshot.worldW));
      const text = `${obj.label} · ${metres} m`;
      if (this.objectiveCache !== text) {
        this.objectiveCache = text;
        this.objectiveText.setText(text);
      }
      this.objectiveText.setOrigin(0.5, 1);
      this.objectiveText.setPosition(this.pt2.x, this.pt2.y - r - 6);
      this.objectiveText.setVisible(true);
    }
  }

  private drawPins(
    g: Phaser.GameObjects.Graphics,
    proj: MinimapProjection,
    snapshot: MinimapSnapshot,
  ): void {
    const r = this.expanded ? 9 : 6;
    let letterIdx = 0;
    let labelIdx = 0;
    for (const pin of snapshot.pins) {
      worldToMinimap(proj, pin.x, pin.y, this.pt);
      const x = this.pt.x;
      const y = this.pt.y;
      if (pin.kind === 'landmark') {
        const discovered =
          pin.landmarkIndex >= 0 && snapshot.discoveredLandmarks.has(pin.landmarkIndex);
        if (discovered) {
          this.drawStar(g, x, y, r + 2);
        } else {
          // Undiscovered: faint diamond hint, no letter.
          g.lineStyle(1.5, 0xffffff, 0.45);
          g.strokePoints(this.diamondPts(x, y, r * 0.7), true);
        }
      } else {
        const fill = PIN_FILL[pin.kind] ?? 0xffffff;
        g.fillStyle(fill, 1);
        g.lineStyle(1.5, COL_PIN_OUTLINE, 1);
        if (pin.kind === 'taxi') {
          g.fillPoints(this.diamondPts(x, y, r + 1), true);
          g.strokePoints(this.diamondPts(x, y, r + 1), true);
        } else if (pin.kind === 'food') {
          g.fillCircle(x, y, r);
          g.strokeCircle(x, y, r);
        } else if (pin.kind === 'fuel') {
          g.fillPoints(this.hexPts(x, y, r + 1), true);
          g.strokePoints(this.hexPts(x, y, r + 1), true);
        } else {
          g.fillRect(x - r, y - r, r * 2, r * 2);
          g.strokeRect(x - r, y - r, r * 2, r * 2);
        }
        const letter = PIN_LETTER[pin.kind];
        if (letter && letterIdx < MAX_LETTER_LABELS) {
          this.setTextCached(this.letterTexts, this.letterCache, letterIdx, letter);
          this.letterTexts[letterIdx].setPosition(x, y);
          this.letterTexts[letterIdx].setVisible(true);
          letterIdx++;
        }
      }
      if (this.expanded && labelIdx < MAX_PIN_LABELS) {
        const text = this.pinLabelTexts[labelIdx];
        this.setTextCached(this.pinLabelTexts, this.pinLabelCache, labelIdx, pin.label);
        // Labelling to the right, flipping left when it would leave the panel.
        if (x + r + text.width + 10 > proj.x + proj.w) {
          text.setOrigin(1, 0.5);
          text.setPosition(x - r - 3, y);
        } else {
          text.setOrigin(0, 0.5);
          text.setPosition(x + r + 3, y);
        }
        text.setVisible(true);
        labelIdx++;
      }
    }
    for (let i = letterIdx; i < MAX_LETTER_LABELS; i++) this.letterTexts[i].setVisible(false);
    for (let i = labelIdx; i < MAX_PIN_LABELS; i++) this.pinLabelTexts[i].setVisible(false);
  }

  private diamondPts(x: number, y: number, r: number): Phaser.Math.Vector2[] {
    const pts = this.diamondScratch;
    pts[0].set(x, y - r);
    pts[1].set(x + r, y);
    pts[2].set(x, y + r);
    pts[3].set(x - r, y);
    return pts;
  }

  private hexPts(x: number, y: number, r: number): Phaser.Math.Vector2[] {
    const pts = this.hexScratch;
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 3;
      pts[i].set(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    return pts;
  }

  private drawStar(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number): void {
    const pts = this.starScratch;
    for (let i = 0; i < 16; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 8;
      const rad = i % 2 === 0 ? r : r * 0.45;
      pts[i].set(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
    }
    g.fillStyle(0xffd23c, 1);
    g.fillPoints(pts, true);
    g.lineStyle(1.5, COL_PIN_OUTLINE, 1);
    g.strokePoints(pts, true);
  }

  private drawPlayerArrow(
    g: Phaser.GameObjects.Graphics,
    proj: MinimapProjection,
    snapshot: MinimapSnapshot,
  ): void {
    worldToMinimap(proj, snapshot.playerX, snapshot.playerY, this.pt);
    const s = this.expanded ? 1.5 : 1.15;
    const cos = Math.cos(snapshot.angleRad);
    const sin = Math.sin(snapshot.angleRad);
    const pts = this.arrowScratch;
    pts[0].set(this.pt.x + 10 * s * cos, this.pt.y + 10 * s * sin);
    pts[1].set(this.pt.x + -7 * s * cos - 6 * s * sin, this.pt.y + -7 * s * sin + 6 * s * cos);
    pts[2].set(this.pt.x + -4 * s * cos, this.pt.y + -4 * s * sin);
    pts[3].set(this.pt.x + -7 * s * cos + 6 * s * sin, this.pt.y + -7 * s * sin - 6 * s * cos);
    g.fillStyle(snapshot.inVehicle ? 0xffd23c : 0xffffff, 1);
    g.fillPoints(pts, true);
    g.lineStyle(1.5, COL_PIN_OUTLINE, 1);
    g.strokePoints(pts, true);
  }
}
