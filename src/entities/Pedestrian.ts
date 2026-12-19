import Phaser from 'phaser';
import type { PedestrianSim } from '../systems/PedestrianAI';

/** Walk-cycle bob tints cycle through plausible Pune street clothing. */
const TINTS = [0x147d73, 0xd94f30, 0x8f5aa8, 0xf2c230, 0x2a6db0, 0xb5b5b5];

export class Pedestrian extends Phaser.GameObjects.Image {
  public sim: PedestrianSim;

  public constructor(scene: Phaser.Scene, sim: PedestrianSim) {
    super(scene, sim.x, sim.y, 'player-sprite');
    this.sim = sim;
    scene.add.existing(this);
    this.setDepth(21);
    this.setTint(TINTS[sim.tintIndex % TINTS.length]);
    this.syncFromSim();
  }

  /** Pool reuse: adopt a fresh sim (position/route/tint) without recreating the sprite. */
  public reset(sim: PedestrianSim): void {
    this.sim = sim;
    this.setTint(TINTS[sim.tintIndex % TINTS.length]);
    this.setVisible(true);
    this.syncFromSim();
  }

  public syncFromSim(): void {
    this.setPosition(this.sim.x, this.sim.y);
    this.setAngle(Phaser.Math.RadToDeg(this.sim.angle));
    const bob = 1 + Math.sin(this.sim.walkPhase) * 0.07;
    this.setScale(1, bob);
  }

  /** Axis-separated move with a caller collision test (same pattern as Player). */
  public tryMove(dx: number, dy: number, blocked: (x: number, y: number) => boolean): void {
    if (dx !== 0 && !blocked(this.sim.x + dx, this.sim.y)) this.sim.x += dx;
    if (dy !== 0 && !blocked(this.sim.x, this.sim.y + dy)) this.sim.y += dy;
  }
}
