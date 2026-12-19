import Phaser from 'phaser';
import type { VehicleDef } from '../systems/VehiclePhysics';

/**
 * Procedural top-down sprite generation (no external art needed yet).
 * Every vehicle points +x (east); entity rotation follows sim.angle.
 * Textures are generated once at boot into keys `veh-<classId>`.
 */
const VEHICLE_BODY_COLORS: Record<string, number> = {
  scooter: 0xd94f30,
  motorcycle: 0x33526b,
  'auto-rickshaw': 0xf2c230,
  hatchback: 0x7d8c99,
};

function wheels(g: Phaser.GameObjects.Graphics, w: number, h: number, inset: number): void {
  g.fillStyle(0x1c1c20, 1);
  const ww = 9;
  const wh = 5;
  g.fillRect(w - inset - ww, 0, ww, wh); // front-right (screen)
  g.fillRect(inset, 0, ww, wh); // rear-right
  g.fillRect(w - inset - ww, h - wh, ww, wh); // front-left
  g.fillRect(inset, h - wh, ww, wh); // rear-left
}

function generate(
  scene: Phaser.Scene,
  key: string,
  w: number,
  h: number,
  draw: (g: Phaser.GameObjects.Graphics) => void,
): void {
  if (scene.textures.exists(key)) return;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  draw(g);
  g.generateTexture(key, w, h);
  g.destroy();
}

export function createVehicleTextures(scene: Phaser.Scene, defs: Record<string, VehicleDef>): void {
  for (const [id, def] of Object.entries(defs)) {
    const body = VEHICLE_BODY_COLORS[id] ?? 0x999999;
    const { w, h } = def;
    generate(scene, `veh-${id}`, w, h, (g) => {
      wheels(g, w, h, id === 'hatchback' || id === 'auto-rickshaw' ? 8 : 5);
      if (id === 'scooter') {
        // Step-through body, floorboard, rider.
        g.fillStyle(body, 1);
        g.fillRoundedRect(3, h / 2 - 6, w - 7, 12, 6);
        g.fillStyle(0x2b2b2e, 1);
        g.fillRect(13, h / 2 - 4, 12, 8); // seat
        g.fillStyle(0x2a4d8f, 1);
        g.fillCircle(19, h / 2, 6); // rider torso
        g.fillStyle(0xf2e8d5, 1);
        g.fillCircle(23, h / 2, 4); // helmet
        g.lineStyle(2, 0x222222, 1);
        g.lineBetween(w - 4, 2, w - 4, h - 2); // handlebar
      } else if (id === 'motorcycle') {
        g.fillStyle(body, 1);
        g.fillRoundedRect(2, h / 2 - 5, w - 5, 10, 5);
        g.fillStyle(0x1e2c38, 1);
        g.fillRect(10, h / 2 - 3, 16, 6); // seat/tank
        g.fillStyle(0x8f2418, 1);
        g.fillCircle(20, h / 2, 6); // rider jacket
        g.fillStyle(0x222222, 1);
        g.fillCircle(25, h / 2, 4); // helmet
        g.lineStyle(2, 0xcccccc, 1);
        g.lineBetween(w - 3, 1, w - 3, h - 1);
      } else if (id === 'auto-rickshaw') {
        // Yellow nose + black cabin: Pune's signature silhouette.
        g.fillStyle(0x232326, 1);
        g.fillRoundedRect(2, 2, w - 4, h - 4, 7);
        g.fillStyle(body, 1);
        g.fillRoundedRect(w - 18, 3, 16, h - 6, 5); // front hood/cowl
        g.fillStyle(0xbfe3ec, 1);
        g.fillRect(w - 22, 5, 5, h - 10); // windshield
        g.fillStyle(0x3c3c40, 1);
        g.fillRect(8, 5, 12, h - 10); // cabin interior
      } else if (id === 'bus') {
        // PMPML-style city bus: cream upper, red lower, window band.
        g.fillStyle(0xc22e24, 1);
        g.fillRoundedRect(1, 2, w - 2, h - 4, 6);
        g.fillStyle(0xf2e8d5, 1);
        g.fillRect(3, 4, w - 6, 9);
        g.fillStyle(0x2b3a44, 1);
        for (let i = 0; i < 7; i++) g.fillRect(9 + i * 11, 5, 8, 7);
        g.fillStyle(0xbfe3ec, 1);
        g.fillRect(w - 9, 4, 5, h - 8); // windshield
        g.fillStyle(0xffe9a3, 1);
        g.fillCircle(w - 3, 6, 2.5);
        g.fillCircle(w - 3, h - 6, 2.5);
      } else {
        // Hatchback: roof, glasshouse front/rear, headlights.
        g.fillStyle(body, 1);
        g.fillRoundedRect(1, 2, w - 2, h - 4, 8);
        g.fillStyle(0xbfe3ec, 1);
        g.fillRect(w - 16, 4, 6, h - 8); // windshield
        g.fillRect(6, 4, 5, h - 8); // rear window
        g.fillStyle(0x2e3438, 1);
        g.fillRect(14, 4, w - 34, h - 8); // roof panel
        g.fillStyle(0xffe9a3, 1);
        g.fillCircle(w - 3, 6, 2.5);
        g.fillCircle(w - 3, h - 6, 2.5);
      }
    });
  }
}

/** Top-down pedestrian: teal shoulders, head, small backpack behind facing (+x). */
export function createPlayerTexture(scene: Phaser.Scene): void {
  generate(scene, 'player-sprite', 24, 24, (g) => {
    g.fillStyle(0x000000, 0.25);
    g.fillCircle(13, 14, 9);
    g.fillStyle(0x8a5a33, 1);
    g.fillRect(2, 8, 6, 8); // backpack (behind)
    g.fillStyle(0x147d73, 1);
    g.fillCircle(12, 12, 8); // shoulders
    g.fillStyle(0xe8b98a, 1);
    g.fillCircle(13, 12, 4.5); // head, slight forward offset
    g.fillStyle(0x2b2b2e, 1);
    g.fillCircle(16, 12, 1.6); // cap peak hint
  });
}

/**
 * Traffic police officer, top-down facing +x (rotated toward the junction
 * centre when placed): khaki uniform shoulders, white helmet, and white
 * gloves at the shoulders. Outstretched signalling arms are drawn
 * dynamically by GameScene (they change with the controlled phase).
 */
export function createPoliceTexture(scene: Phaser.Scene): void {
  generate(scene, 'police-sprite', 28, 28, (g) => {
    g.fillStyle(0x000000, 0.25);
    g.fillCircle(15, 16, 11);
    g.fillStyle(0x8f7a4e, 1);
    g.fillCircle(14, 14, 10); // khaki shoulders/torso
    g.fillStyle(0x2b3a6b, 1);
    g.fillRect(4, 10, 5, 8); // trousers hint (rear)
    g.fillStyle(0xf5f2e6, 1);
    g.fillCircle(15, 13, 6); // white helmet
    g.fillStyle(0xd8d2bd, 1);
    g.fillRect(9, 13, 12, 3); // helmet brim shadow line
  });
}
