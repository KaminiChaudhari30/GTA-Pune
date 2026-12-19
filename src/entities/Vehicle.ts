import Phaser from 'phaser';
import {
  createVehicleState,
  speedOf,
  type VehicleDef,
  type VehicleState,
} from '../systems/VehiclePhysics';

/**
 * Phaser sprite wrapper around the pure VehiclePhysics sim state.
 * The sim (position/angle/velocity/fuel/condition) is renderer-neutral:
 * this class only draws it, per the 3D-migration rules (architecture §10).
 */
export class Vehicle extends Phaser.GameObjects.Image {
  public sim: VehicleState;
  private tinted = false;

  public constructor(
    scene: Phaser.Scene,
    public readonly defId: string,
    public readonly def: VehicleDef,
    x: number,
    y: number,
    angleRad: number,
    fuel = 80,
    condition = 100,
  ) {
    super(scene, x, y, `veh-${defId}`);
    this.sim = createVehicleState(x, y, angleRad, fuel, condition);
    scene.add.existing(this);
    this.setDepth(20);
    this.syncFromSim();
  }

  public get speed(): number {
    return speedOf(this.sim);
  }

  /** Resets the sim in place (pool reuse): zero velocity, fresh fuel/condition defaults. */
  public reset(x: number, y: number, angleRad: number, fuel = 100, condition = 100): void {
    this.sim.x = x;
    this.sim.y = y;
    this.sim.angle = angleRad;
    this.sim.vx = 0;
    this.sim.vy = 0;
    this.sim.steer = 0;
    this.sim.fuel = fuel;
    this.sim.condition = condition;
    this.syncFromSim();
  }

  public syncFromSim(): void {
    this.setPosition(this.sim.x, this.sim.y);
    this.setAngle(Phaser.Math.RadToDeg(this.sim.angle));
    const damaged = this.sim.condition < 40;
    if (damaged !== this.tinted) {
      this.tinted = damaged;
      if (damaged) this.setTint(0xb08a76);
      else this.clearTint();
    }
  }
}
