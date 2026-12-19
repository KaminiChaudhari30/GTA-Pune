import Phaser from 'phaser';
import vehicleDefsJson from '../data/vehicles.json';
import { createPlayerTexture, createPoliceTexture, createVehicleTextures } from '../entities/sprites';
import type { VehicleDef } from '../systems/VehiclePhysics';

/**
 * Generates all placeholder textures procedurally at boot (zero external
 * assets): vehicle class sprites from data/vehicles.json + player sprite.
 * The real shared atlas replaces these in a later art pass (§4 budgets hold).
 */
export class BootScene extends Phaser.Scene {
  public constructor() {
    super('Boot');
  }

  public create(): void {
    const defs = vehicleDefsJson as unknown as Record<string, VehicleDef>;
    createVehicleTextures(this, defs);
    createPlayerTexture(this);
    createPoliceTexture(this);
    this.scene.start('Menu');
  }
}
