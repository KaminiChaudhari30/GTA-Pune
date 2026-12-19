import { describe, expect, it } from 'vitest';
import vehiclesJson from '../src/data/vehicles.json';
import {
  createVehicleState,
  forwardSpeedOf,
  stepVehicle,
  type DriveInput,
  type VehicleDef,
  type VehicleState,
} from '../src/systems/VehiclePhysics';

const defs = vehiclesJson as unknown as Record<string, VehicleDef>;
const DT = 1 / 60;
const FULL: DriveInput = { throttle: 1, steer: 0, handbrake: false };

function simulate(
  defId: string,
  seconds: number,
  input: DriveInput,
  initial?: Partial<VehicleState>,
): VehicleState {
  const s = createVehicleState(0, 0, 0, 100, 100);
  Object.assign(s, initial ?? {});
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) stepVehicle(s, defs[defId], input, DT);
  return s;
}

describe('vehicle physics', () => {
  it('accelerates forward under throttle', () => {
    const s = simulate('scooter', 1, FULL);
    expect(forwardSpeedOf(s)).toBeGreaterThan(150);
    expect(s.x).toBeGreaterThan(100);
  });

  it('caps forward speed at topSpeed', () => {
    const s = simulate('hatchback', 6, FULL);
    expect(forwardSpeedOf(s)).toBeLessThanOrEqual(defs.hatchback.topSpeed + 1);
    expect(forwardSpeedOf(s)).toBeGreaterThan(defs.hatchback.topSpeed * 0.8);
  });

  it('reverses at a capped speed when braking from a stop', () => {
    const s = simulate('scooter', 2, { throttle: -1, steer: 0, handbrake: false });
    const cap = defs.scooter.topSpeed * 0.35;
    expect(forwardSpeedOf(s)).toBeLessThan(-50);
    expect(forwardSpeedOf(s)).toBeGreaterThanOrEqual(-cap - 1);
  });

  it('turns when steered at speed', () => {
    const s = simulate('hatchback', 0.6, { throttle: 0.6, steer: 1, handbrake: false }, { vx: 250 });
    expect(s.angle).toBeGreaterThan(0.2);
  });

  it('handbrake loosens lateral grip (drift) and brakes harder', () => {
    // Lateral: handbrake drops grip to 0.3x, so slide is RETAINED (drift)
    // instead of being cancelled by tyre grip — that's what makes tight
    // handbrake turns possible.
    const base = createVehicleState(0, 0, 0, 100, 100);
    base.vy = 220;
    const grippy = { ...base };
    const handbrake = { ...base };
    for (let i = 0; i < 30; i++) {
      stepVehicle(grippy, defs.hatchback, { throttle: 0, steer: 0, handbrake: false }, DT);
      stepVehicle(handbrake, defs.hatchback, { throttle: 0, steer: 0, handbrake: true }, DT);
    }
    expect(Math.abs(handbrake.vy)).toBeGreaterThan(Math.abs(grippy.vy));
    expect(Math.abs(handbrake.vy)).toBeGreaterThan(40); // slide clearly retained

    // Longitudinal: handbrake drag (3x) bleeds forward speed faster.
    const fwdA = createVehicleState(0, 0, 0, 100, 100);
    fwdA.vx = 250;
    const fwdB = { ...fwdA };
    for (let i = 0; i < 30; i++) {
      stepVehicle(fwdA, defs.hatchback, { throttle: 0, steer: 0, handbrake: false }, DT);
      stepVehicle(fwdB, defs.hatchback, { throttle: 0, steer: 0, handbrake: true }, DT);
    }
    expect(fwdB.vx).toBeLessThan(fwdA.vx);
  });

  it('drains fuel under throttle and cannot accelerate on empty', () => {
    const dry = simulate('scooter', 1, FULL, { fuel: 0 });
    expect(forwardSpeedOf(dry)).toBeLessThan(1);
    const wet = simulate('scooter', 1, FULL);
    expect(wet.fuel).toBeLessThan(100);
    expect(wet.fuel).toBeGreaterThan(90); // ~0.22%/s at full throttle by design
  });
});
