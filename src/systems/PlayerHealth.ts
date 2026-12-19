/**
 * Player health (pure logic — zero Phaser imports, architecture.md §10).
 * Health is 0..100. Damage is soft/comedic by design (design.md §3/§13):
 * speed-scaled chips from hard driving impacts and from being clipped by
 * traffic on foot, a short invulnerability window so one crash counts once,
 * slow regeneration after a calm period, faster healing at chai stalls,
 * and a knockout at 0 (GameScene respawns the player at the start point).
 *
 * Units: speeds px/s (same as VehiclePhysics), health points, seconds.
 */

export interface PlayerHealthState {
  /** 0..100 */
  health: number;
  /** Seconds since the last applied damage (drives the regen delay). */
  sinceDamageSec: number;
  /** Remaining damage-cooldown seconds (one crash = one hit). */
  invulnerableSec: number;
  /** Knockouts this run (preserved across respawns). */
  knockouts: number;
}

export const PLAYER_MAX_HEALTH = 100;
/** Calm period before passive regeneration kicks in. */
export const PLAYER_REGEN_DELAY_SEC = 5;
/** Passive regeneration points/sec after the delay. */
export const PLAYER_REGEN_PER_SEC = 4;
/** Standing within this range of a chai stall heals at the chai rate. */
export const PLAYER_CHAI_HEAL_RADIUS = 72;
export const PLAYER_CHAI_HEAL_PER_SEC = 14;
/** After applied damage, further damage is ignored for this long. */
export const PLAYER_DAMAGE_COOLDOWN_SEC = 0.75;
/** Driving impact speeds at/below this (px/s) only dent the vehicle. */
export const DRIVING_IMPACT_THRESHOLD = 220;
export const DRIVING_IMPACT_DAMAGE_SCALE = 0.045;
/** Traffic slower than this (px/s) only shoves on foot, never damages. */
export const ON_FOOT_STRIKE_THRESHOLD = 55;
export const ON_FOOT_STRIKE_DAMAGE_SCALE = 0.09;

export function createPlayerHealth(): PlayerHealthState {
  return {
    health: PLAYER_MAX_HEALTH,
    sinceDamageSec: 0,
    invulnerableSec: 0,
    knockouts: 0,
  };
}

/** Health lost from an impact closing speed while driving (0 below threshold). */
export function drivingImpactDamage(impactSpeed: number): number {
  if (!(impactSpeed > DRIVING_IMPACT_THRESHOLD)) return 0;
  return (impactSpeed - DRIVING_IMPACT_THRESHOLD) * DRIVING_IMPACT_DAMAGE_SCALE;
}

/** Health lost when clipped on foot by traffic at `vehicleSpeed` (0 below threshold). */
export function onFootStrikeDamage(vehicleSpeed: number): number {
  if (!(vehicleSpeed > ON_FOOT_STRIKE_THRESHOLD)) return 0;
  return (vehicleSpeed - ON_FOOT_STRIKE_THRESHOLD) * ON_FOOT_STRIKE_DAMAGE_SCALE;
}

/**
 * Applies damage unless on cooldown. Returns true if damage was applied
 * (health reduced, regen timer reset, cooldown started). Reaching 0 is a
 * knockout — count it here so respawn bookkeeping stays in one place.
 */
export function applyPlayerDamage(state: PlayerHealthState, amount: number): boolean {
  if (!(amount > 0) || state.invulnerableSec > 0 || state.health <= 0) return false;
  state.health = Math.max(0, state.health - amount);
  state.sinceDamageSec = 0;
  state.invulnerableSec = PLAYER_DAMAGE_COOLDOWN_SEC;
  if (state.health <= 0) state.knockouts += 1;
  return true;
}

export function isKnockedOut(state: PlayerHealthState): boolean {
  return state.health <= 0;
}

/** Advances timers and healing. Chai healing applies immediately; passive regen waits out the calm delay. */
export function stepPlayerHealth(state: PlayerHealthState, dt: number, nearChaiStall: boolean): void {
  if (dt <= 0) return;
  state.sinceDamageSec += dt;
  if (state.invulnerableSec > 0) {
    state.invulnerableSec = Math.max(0, state.invulnerableSec - dt);
  }
  if (state.health <= 0 || state.health >= PLAYER_MAX_HEALTH) return;
  if (nearChaiStall) {
    state.health = Math.min(PLAYER_MAX_HEALTH, state.health + PLAYER_CHAI_HEAL_PER_SEC * dt);
  } else if (state.sinceDamageSec >= PLAYER_REGEN_DELAY_SEC) {
    state.health = Math.min(PLAYER_MAX_HEALTH, state.health + PLAYER_REGEN_PER_SEC * dt);
  }
}

/** Full restore after a knockout respawn. Knockout count is preserved. */
export function resetPlayerHealth(state: PlayerHealthState): void {
  state.health = PLAYER_MAX_HEALTH;
  state.sinceDamageSec = 0;
  state.invulnerableSec = 0;
}
