/**
 * Custom arcade vehicle physics (architecture.md §6): velocity decomposed
 * into forward/lateral components, lateral grip bleeds slide, handbrake
 * kills grip. Pure logic — mutates plain state, zero Phaser imports — so the
 * planned Three.js migration reuses vehicle handling unchanged (§10).
 *
 * Angles: radians, 0 = +x (east), positive = clockwise (screen y-down).
 * Units: px, px/s, s. Fuel/condition are 0..100 percentages.
 */

export interface VehicleDef {
  label: string;
  topSpeed: number; // px/s forward
  accel: number; // px/s^2 at full throttle
  brake: number; // px/s^2 decelerating while moving forward
  turnRate: number; // rad/s at full lock & full speed factor
  grip: number; // lateral velocity decay per second (higher = grippier)
  drag: number; // rolling drag coefficient (1/s)
  fuelRate: number; // fuel %/s at full throttle
  radius: number; // collision circle px
  w: number; // sprite px
  h: number; // sprite px
}

export interface VehicleState {
  x: number;
  y: number;
  angle: number;
  vx: number;
  vy: number;
  /** Smoothed steering -1..1 (left..right). */
  steer: number;
  fuel: number; // 0..100
  condition: number; // 0..100
}

export interface DriveInput {
  /** -1 (brake/reverse) .. 1 (full throttle). */
  throttle: number;
  /** -1 (left) .. 1 (right). */
  steer: number;
  handbrake: boolean;
}

export const ZERO_INPUT: DriveInput = { throttle: 0, steer: 0, handbrake: false };

export function createVehicleState(x: number, y: number, angle: number, fuel = 80, condition = 100): VehicleState {
  return { x, y, angle, vx: 0, vy: 0, steer: 0, fuel, condition };
}

export function speedOf(s: VehicleState): number {
  return Math.hypot(s.vx, s.vy);
}

/** Forward speed component (signed). */
export function forwardSpeedOf(s: VehicleState): number {
  return s.vx * Math.cos(s.angle) + s.vy * Math.sin(s.angle);
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Advances the vehicle one step. Mutates `s` in place (no allocation).
 * Caller is responsible for collision resolution afterwards; GameScene
 * substeps this when displacement per step grows large (anti-tunnelling).
 */
export function stepVehicle(s: VehicleState, def: VehicleDef, input: DriveInput, dt: number): void {
  if (dt <= 0) return;

  // --- decompose velocity into forward / lateral -------------------------
  const fx = Math.cos(s.angle);
  const fy = Math.sin(s.angle);
  const lx = -fy;
  const ly = fx;
  let vF = s.vx * fx + s.vy * fy;
  let vL = s.vx * lx + s.vy * ly;

  // --- steering (smoothed, speed-sensitive) ------------------------------
  const steerTarget = clamp(input.steer, -1, 1);
  s.steer += (steerTarget - s.steer) * Math.min(1, dt * 10);
  const speedFactor = clamp(vF / 180, -1, 1); // sign flips turning in reverse
  s.angle += s.steer * def.turnRate * speedFactor * dt;
  // Normalise to [-PI, PI].
  while (s.angle > Math.PI) s.angle -= Math.PI * 2;
  while (s.angle < -Math.PI) s.angle += Math.PI * 2;

  // --- longitudinal ------------------------------------------------------
  const hasFuel = s.fuel > 0;
  const throttle = hasFuel ? clamp(input.throttle, -1, 1) : 0;
  if (throttle > 0) {
    // Taper engine force near top speed so we asymptotically approach it.
    const headroom = clamp(1 - Math.max(0, vF) / def.topSpeed, 0, 1);
    vF += def.accel * throttle * (0.5 + 0.5 * headroom) * dt;
  } else if (throttle < 0) {
    if (vF > 5) {
      vF -= def.brake * -throttle * dt; // braking while moving forward
      if (vF < 0) vF = 0;
    } else {
      vF -= def.accel * 0.5 * -throttle * dt; // reversing
      const revCap = -def.topSpeed * 0.35;
      if (vF < revCap) vF = revCap;
    }
  }
  if (vF > def.topSpeed) vF = def.topSpeed;
  // Rolling drag (stronger with handbrake).
  const dragRate = def.drag * (input.handbrake ? 3 : 1);
  vF *= Math.max(0, 1 - dragRate * dt);

  // --- lateral grip ------------------------------------------------------
  const gripRate = def.grip * (input.handbrake ? 0.3 : 1);
  vL *= Math.exp(-gripRate * dt);

  // --- recompose with the new heading ------------------------------------
  const nfx = Math.cos(s.angle);
  const nfy = Math.sin(s.angle);
  s.vx = nfx * vF - nfy * vL;
  s.vy = nfy * vF + nfx * vL;
  s.x += s.vx * dt;
  s.y += s.vy * dt;

  // --- fuel --------------------------------------------------------------
  if (hasFuel) {
    s.fuel = Math.max(0, s.fuel - def.fuelRate * Math.abs(throttle) * (input.handbrake ? 0.5 : 1) * dt);
  }
}
