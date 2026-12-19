import Phaser from 'phaser';
import mapJson from '../data/map.json';
import vehiclesJson from '../data/vehicles.json';
import { validateMap, type GameMap } from '../map/MapData';
import {
  LANDMARK_DISCOVERY_RADIUS,
  buildMinimapPins,
  updateLandmarkDiscovery,
  type MinimapObjective,
  type MinimapPin,
  type MinimapSnapshot,
} from '../map/Minimap';
import { MapRenderer } from '../map/MapRenderer';
import { Player } from '../entities/Player';
import { Vehicle } from '../entities/Vehicle';
import { TrafficVehicle } from '../entities/TrafficVehicle';
import { Pedestrian } from '../entities/Pedestrian';
import { SpatialHash } from '../systems/SpatialHash';
import {
  ZERO_INPUT,
  stepVehicle,
  type DriveInput,
  type VehicleDef,
} from '../systems/VehiclePhysics';
import { buildRoadGraph, type RoadGraph } from '../systems/RoadGraph';
import { SignalController, computeSignalHeads, type Axis } from '../systems/Signals';
import {
  createTrafficAI,
  stepTrafficAI,
  type TrafficAIState,
  type TrafficContext,
} from '../systems/TrafficAI';
import {
  createPedestrian,
  stepPedestrian,
  type NearVehicle,
  type PedContext,
} from '../systems/PedestrianAI';
import { PedestrianSpawner, TrafficSpawner, isOutsideView, type ViewRect } from '../systems/Spawner';
import { ObjectPool } from '../utils/ObjectPool';
import { mulberry32 } from '../utils/rng';
import { TouchInput } from '../ui/TouchInput';
import {
  ON_FOOT_STRIKE_THRESHOLD,
  PLAYER_CHAI_HEAL_RADIUS,
  applyPlayerDamage,
  createPlayerHealth,
  drivingImpactDamage,
  isKnockedOut,
  onFootStrikeDamage,
  resetPlayerHealth,
  stepPlayerHealth,
  type PlayerHealthState,
} from '../systems/PlayerHealth';

// Milestone 3: living traffic + pedestrians over the M1 map / M2 driving.
// AI vehicles reuse the exact VehiclePhysics sim + collision pipeline as the
// player (pooled splats, road-graph routes, signal stops, car-following).

const WALK_SPEED = 215;
const PLAYER_RADIUS = 11;
const REQUIRED_VEHICLE_IDS = ['scooter', 'motorcycle', 'auto-rickshaw', 'hatchback'] as const;
const TRAFFIC_TARGET = 42;
const PED_TARGET = 90;
// Token-bucket spawn pacing: budgets refill per second so population
// recovers smoothly after despawn waves instead of bursting 2/frame.
const TRAFFIC_SPAWN_RATE = 7; // tokens/sec
const TRAFFIC_SPAWN_CAP = 14; // burst buffer (also the initial-population ramp)
const PED_SPAWN_RATE = 12;
const PED_SPAWN_CAP = 20;

// [classId, x, y, angleDeg, fuel%, condition%]
const PARKED_PLACEMENTS: Array<[string, number, number, number, number, number]> = [
  ['scooter', 620, 3180, 0, 72, 100],
  ['motorcycle', 4550, 3180, 0, 58, 78],
  ['auto-rickshaw', 980, 3410, 0, 84, 100],
  ['hatchback', 5920, 2260, 0, 91, 100],
  ['scooter', 1500, 1930, 90, 64, 100],
];

const SIGNAL_GREEN = 0x53e06b;
const SIGNAL_GREEN_DIM = 0x1e5631;
const SIGNAL_AMBER = 0xffc42e;
const SIGNAL_AMBER_DIM = 0x6b5518;
const SIGNAL_RED = 0xff4444;
const SIGNAL_RED_DIM = 0x5c2320;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export class GameScene extends Phaser.Scene {
  private player!: Player;
  private parkedVehicles: Vehicle[] = [];
  private readonly parkedSet = new Set<Vehicle>();
  private readonly allVehicles: Vehicle[] = [];
  private activeVehicle: Vehicle | null = null;
  private nearestVehicle: Vehicle | null = null;

  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private mapRenderer!: MapRenderer;
  private gameMap!: GameMap;

  // --- Minimap state (read by HudScene via fillMinimapSnapshot) ---
  private minimapPins: MinimapPin[] = [];
  private minimapObjective: MinimapObjective | null = null;
  private readonly discoveredLandmarks = new Set<number>();
  private minimapReady = false;
  private worldW = 6400;
  private worldH = 6400;

  private readonly buildingHash = new SpatialHash(128);
  private readonly vehicleHash = new SpatialHash(128);
  private readonly candidatesB: number[] = [];
  private readonly candidatesV: number[] = [];

  // --- M3 living-world state ---
  private graph!: RoadGraph;
  private signals!: SignalController;
  private trafficSpawner!: TrafficSpawner;
  private pedSpawner!: PedestrianSpawner;
  private vehicleDefs!: Record<string, VehicleDef>;
  private readonly trafficPools = new Map<string, ObjectPool<TrafficVehicle>>();
  private pedPool!: ObjectPool<Pedestrian>;
  private trafficSpawnBudget = TRAFFIC_SPAWN_CAP;
  private pedSpawnBudget = PED_SPAWN_CAP;
  private trafficCtx!: TrafficContext;
  private pedCtx!: PedContext;
  private readonly rng = mulberry32(20261219);
  private simTime = 0;
  private readonly honkEvents = [
    { x: 0, y: 0, ttl: 0 },
    { x: 0, y: 0, ttl: 0 },
    { x: 0, y: 0, ttl: 0 },
    { x: 0, y: 0, ttl: 0 },
  ];
  private honkIndex = 0;
  private readonly pedNear: NearVehicle[] = [];
  private readonly pedNearPool: NearVehicle[] = [];
  private readonly pedDesired = { dx: 0, dy: 0 };
  private readonly pedBlocked = (x: number, y: number): boolean => this.circleHitsBuilding(x, y, 9);
  private signalVisuals: Array<{
    red: Phaser.GameObjects.Arc;
    amber: Phaser.GameObjects.Arc;
    green: Phaser.GameObjects.Arc;
    index: number;
    axis: Axis;
  }> = [];
  private signalNodes: Array<{ nodeId: number; index: number; x: number; y: number; crossHalf: number }> = [];
  private officers: Array<{
    x: number;
    y: number;
    index: number;
    gfx: Phaser.GameObjects.Graphics;
    lastGesture: string;
  }> = [];
  private readonly insideSignalNodes = new Set<number>();
  private scriptedAuto: TrafficVehicle | null = null;
  private waitingPassenger: Phaser.GameObjects.Image | null = null;
  private passengerDone = false;

  private pumpPoints: Array<{ x: number; y: number }> = [];
  private garageCenter: { x: number; y: number } | null = null;
  private serviceLabel = '';

  // --- Player health (systems/PlayerHealth.ts) ---
  private chaiPoints: Array<{ x: number; y: number }> = [];
  private playerHealth: PlayerHealthState = createPlayerHealth();
  private atChaiStall = false;
  private knockVx = 0;
  private knockVy = 0;
  private hurtFlash!: Phaser.GameObjects.Rectangle;
  private hurtFlashTweening = false;
  private knockoutText!: Phaser.GameObjects.Text;

  private promptText!: Phaser.GameObjects.Text;
  private infoText!: Phaser.GameObjects.Text;
  private honkText!: Phaser.GameObjects.Text;
  private lastToggleAt = -1000;
  private infoTimer = 0;
  private readonly driveInput: DriveInput = { throttle: 0, steer: 0, handbrake: false };

  public constructor() {
    super('Game');
  }

  public create(): void {
    const map = validateMap(mapJson);
    this.gameMap = map;
    this.worldW = map.size.w * map.tileSize;
    this.worldH = map.size.h * map.tileSize;
    this.simTime = 0;
    this.trafficSpawnBudget = TRAFFIC_SPAWN_CAP;
    this.pedSpawnBudget = PED_SPAWN_CAP;
    this.passengerDone = false;
    this.scriptedAuto = null;
    this.waitingPassenger = null;

    // Repeating ground tile under the baked roads/buildings (TileSprite =
    // camera-culled, no giant world texture; see architecture.md §4).
    const g = this.make.graphics({ x: 0, y: 0 }, false);
    g.fillStyle(0x4a7c3a, 1);
    g.fillRect(0, 0, 128, 128);
    g.fillStyle(0x527f40, 1);
    g.fillRect(0, 0, 64, 64);
    g.fillRect(64, 64, 64, 64);
    g.lineStyle(1, 0x3c6630, 0.6);
    g.lineBetween(0, 0, 0, 128);
    g.lineBetween(0, 0, 128, 0);
    g.generateTexture('stub-ground-tile', 128, 128);
    g.destroy();
    this.add
      .tileSprite(0, 0, this.worldW, this.worldH, 'stub-ground-tile')
      .setOrigin(0, 0)
      .setDepth(0);

    // Road graph first: the renderer paints junction markings from the same
    // graph the AI drives on (zebras/stop lines where vehicles stop/turn).
    this.graph = buildRoadGraph(map);
    this.mapRenderer = new MapRenderer(this, map, this.graph);
    this.buildingHash.clear();
    this.mapRenderer.collisionRects.forEach((r, i) => {
      this.buildingHash.insertBounds(i, r.x, r.y, r.x + r.w, r.y + r.h);
    });

    // --- M3: signals, spawners --------------------------------------------
    this.signals = new SignalController(this.graph, map.signals);
    this.trafficSpawner = new TrafficSpawner(this.graph, this.rng);
    this.pedSpawner = new PedestrianSpawner(this.graph, this.rng);
    this.trafficCtx = {
      graph: this.graph,
      signals: this.signals,
      timeSec: 0,
      vehicles: this.allVehicles,
      honks: this.honkEvents,
      rng: this.rng,
    };
    this.pedCtx = {
      graph: this.graph,
      rng: this.rng,
      vehicles: this.pedNear,
      honks: this.honkEvents,
    };

    // Per-approach signal heads (one per incoming road) on far-left corners,
    // each showing its own axis aspect — like real signals. Poles are static
    // graphics; only lamp colours update (updateSignalVisuals).
    const heads = computeSignalHeads(this.graph, map.signals);
    const poleGfx = this.add.graphics().setDepth(15);
    for (const head of heads) {
      poleGfx.fillStyle(0x000000, 0.25);
      poleGfx.fillCircle(head.x + 3, head.y + 4, 10);
      poleGfx.fillStyle(0x55585f, 1);
      poleGfx.fillRect(head.x - 2, head.y + 14, 4, 12);
      poleGfx.fillStyle(0x22242a, 1);
      poleGfx.fillRoundedRect(head.x - 9, head.y - 19, 18, 38, 4);
      poleGfx.lineStyle(2, 0x0c0d10, 1);
      poleGfx.strokeRoundedRect(head.x - 9, head.y - 19, 18, 38, 4);
    }
    this.signalVisuals = heads.map((head) => ({
      red: this.add.circle(head.x, head.y - 12, 4.5, SIGNAL_RED_DIM, 1).setDepth(16),
      amber: this.add.circle(head.x, head.y, 4.5, SIGNAL_AMBER_DIM, 1).setDepth(16),
      green: this.add.circle(head.x, head.y + 12, 4.5, SIGNAL_GREEN, 1).setDepth(16),
      index: head.signalIndex,
      axis: head.axis,
    }));

    // Traffic police: one officer per signalized junction, standing on its
    // NE corner pavement, directing traffic with hand gestures synced to
    // the signal phases (arms along the flowing axis, crossed on all-stop).
    this.signalNodes = map.signals.map((p, index) => {
      const nodeId = this.graph.nearestNodeId(p.x, p.y);
      const node = this.graph.nodes[nodeId];
      let crossHalf = 0;
      for (const eid of this.graph.adjacency.get(nodeId) ?? []) {
        crossHalf = Math.max(crossHalf, this.graph.edges[eid].width / 2);
      }
      return { nodeId, index, x: node.x, y: node.y, crossHalf };
    });
    this.officers = this.signalNodes.map((sn) => {
      const d = (sn.crossHalf + 16) * 0.7071;
      const ox = sn.x + d;
      const oy = sn.y - d;
      const sprite = this.add.image(ox, oy, 'police-sprite').setDepth(23);
      sprite.setAngle(Phaser.Math.RadToDeg(Math.atan2(sn.y - oy, sn.x - ox)));
      const gfx = this.add.graphics().setDepth(24);
      return { x: ox, y: oy, index: sn.index, gfx, lastGesture: '' };
    });

    // Services (M2 stubs): fuel pumps from props, garage from its building.
    this.pumpPoints = map.props.filter((p) => p.kind === 'fuel-pump').map((p) => ({ x: p.x, y: p.y }));
    this.chaiPoints = map.props.filter((p) => p.kind === 'chai-stall').map((p) => ({ x: p.x, y: p.y }));
    const garage = map.buildings.find((b) => b.kind === 'garage');
    this.garageCenter = garage ? { x: garage.x + garage.w / 2, y: garage.y + garage.h / 2 } : null;

    // Vehicle classes + traffic pools (one per class, sprites created lazily).
    this.vehicleDefs = vehiclesJson as unknown as Record<string, VehicleDef>;
    for (const id of REQUIRED_VEHICLE_IDS) {
      if (!this.vehicleDefs[id]) throw new Error(`Missing vehicle class "${id}" in vehicles.json`);
    }
    this.trafficPools.clear();
    for (const id of Object.keys(this.vehicleDefs)) {
      const def = this.vehicleDefs[id];
      this.trafficPools.set(
        id,
        new ObjectPool<TrafficVehicle>(
          () => new TrafficVehicle(this, id, def, 0, 0, 0),
          (v) => v.setVisible(false),
        ),
      );
    }
    this.pedPool = new ObjectPool<Pedestrian>(
      () => new Pedestrian(this, createPedestrian(this.graph, this.graph.edges[0].id, 0, 1, this.rng)),
      (p) => p.setVisible(false),
    );

    // Parked player-driveable vehicles.
    this.parkedVehicles = PARKED_PLACEMENTS.map(([id, x, y, angleDeg, fuel, condition]) => {
      const def = this.vehicleDefs[id];
      return new Vehicle(this, id, def, x, y, Phaser.Math.DegToRad(angleDeg), fuel, condition);
    });
    this.parkedSet.clear();
    for (const v of this.parkedVehicles) this.parkedSet.add(v);

    // Scripted chokepoint auto (stops for a passenger on FC Road).
    this.spawnScriptedAuto();

    // Player on foot, spawned on the FC Road south sidewalk.
    const start = map.spawnZones.playerStart;
    this.player = new Player(this, start.x, start.y + 135);

    this.promptText = this.add
      .text(0, 0, '', {
        fontFamily: 'Arial, sans-serif',
        fontSize: '18px',
        color: '#ffffff',
        backgroundColor: 'rgba(0,0,0,0.65)',
        padding: { x: 8, y: 4 },
      })
      .setOrigin(0.5, 1)
      .setDepth(40)
      .setVisible(false);

    this.infoText = this.add
      .text(12, 44, '', {
        fontFamily: 'monospace',
        fontSize: '14px',
        color: '#ffffff',
        backgroundColor: 'rgba(0,0,0,0.55)',
        padding: { x: 8, y: 5 },
      })
      .setScrollFactor(0)
      .setDepth(60)
      .setVisible(true); // health readout is always shown (on foot too)

    // Hurt vignette flash + knockout banner (depths below infoText/compass UI).
    this.hurtFlash = this.add
      .rectangle(0, 0, this.scale.width, this.scale.height, 0xff2222, 0)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(58);
    this.knockoutText = this.add
      .text(this.scale.width / 2, this.scale.height * 0.38, 'KNOCKED OUT! Waking up on FC Road…', {
        fontFamily: 'Arial Black, Arial, sans-serif',
        fontSize: '28px',
        color: '#ff7a6b',
        backgroundColor: 'rgba(0,0,0,0.7)',
        padding: { x: 14, y: 8 },
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(65)
      .setVisible(false);

    this.honkText = this.add
      .text(0, 0, 'HONK!', {
        fontFamily: 'Arial Black, Arial, sans-serif',
        fontSize: '22px',
        color: '#ffd23c',
      })
      .setOrigin(0.5)
      .setDepth(41)
      .setVisible(false);

    const keys: Record<string, Phaser.Input.Keyboard.Key> = {};
    const cursors = this.input.keyboard?.createCursorKeys();
    if (cursors) {
      keys.LEFT = cursors.left;
      keys.RIGHT = cursors.right;
      keys.UP = cursors.up;
      keys.DOWN = cursors.down;
    }
    const wasd = this.input.keyboard?.addKeys('W,A,S,D,SPACE') as
      | Record<string, Phaser.Input.Keyboard.Key>
      | undefined;
    if (wasd) Object.assign(keys, wasd);
    this.keys = keys;

    this.input.keyboard?.on('keydown-E', () => this.toggleVehicle());
    this.input.keyboard?.on('keydown-H', () => this.honk());

    const cam = this.cameras.main;
    cam.setBounds(0, 0, this.worldW, this.worldH);
    cam.setDeadzone(240, 140);
    cam.startFollow(this.player, true, 0.12, 0.12);
    // Snap the scroll now so camera.worldView (used by spawners/despawn) is
    // valid from frame 1, not only after the first rendered frame.
    cam.centerOn(this.player.x, this.player.y);

    // Player health reset per run.
    this.playerHealth = createPlayerHealth();
    this.atChaiStall = false;
    this.knockVx = 0;
    this.knockVy = 0;

    // Minimap pins/discovery reset per run (session-only until SaveSystem, M4).
    this.minimapPins = buildMinimapPins(map);
    this.minimapObjective = null;
    this.discoveredLandmarks.clear();
    this.minimapReady = true;

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.minimapReady = false;
      this.mapRenderer.destroy();
      this.parkedVehicles = [];
      this.parkedSet.clear();
      this.allVehicles.length = 0;
      this.activeVehicle = null;
    });
  }

  public update(_time: number, deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 1 / 20);
    this.simTime += dt;

    // Rebuild the all-vehicle broadphase (parked + traffic).
    this.allVehicles.length = 0;
    for (const v of this.parkedVehicles) this.allVehicles.push(v);
    for (const pool of this.trafficPools.values()) {
      for (const v of pool.active) this.allVehicles.push(v);
    }
    this.vehicleHash.clear();
    this.allVehicles.forEach((v, i) => this.vehicleHash.insert(i, v.sim.x, v.sim.y));

    for (const h of this.honkEvents) {
      if (h.ttl > 0) h.ttl -= dt;
    }

    if (TouchInput.actionQueued) {
      TouchInput.actionQueued = false;
      this.toggleVehicle();
    }
    if (TouchInput.honkQueued) {
      TouchInput.honkQueued = false;
      this.honk();
    }

    if (this.activeVehicle) {
      this.updateDriving(dt);
    } else {
      this.updateOnFoot(dt);
    }
    this.updateRolling(dt);
    this.updatePlayerHealth(dt);
    this.checkSignalViolations();
    this.updateTraffic(dt);
    this.updatePedestrians(dt);
    this.maintainTraffic(dt);
    this.maintainPedestrians(dt);
    this.updateScriptedPassenger();

    this.infoTimer += deltaMs;
    if (this.infoTimer >= 100) {
      this.infoTimer = 0;
      this.refreshPrompts();
      this.updateSignalVisuals();
    }

    this.mapRenderer.update(this.cameras.main);
  }

  // ------------------------------------------------------------------ foot
  private updateOnFoot(dt: number): void {
    const k = this.keys;
    let ix = (k['D']?.isDown || k['RIGHT']?.isDown ? 1 : 0) - (k['A']?.isDown || k['LEFT']?.isDown ? 1 : 0);
    let iy = (k['S']?.isDown || k['DOWN']?.isDown ? 1 : 0) - (k['W']?.isDown || k['UP']?.isDown ? 1 : 0);
    ix += TouchInput.moveX;
    iy += TouchInput.moveY;
    const len = Math.hypot(ix, iy);
    if (len > 1) {
      ix /= len;
      iy /= len;
    }
    if (ix !== 0 || iy !== 0) {
      this.player.tryMove(ix * WALK_SPEED * dt, iy * WALK_SPEED * dt, (x, y) =>
        this.circleHitsBuilding(x, y, PLAYER_RADIUS),
      );
      this.player.x = clamp(this.player.x, PLAYER_RADIUS, this.worldW - PLAYER_RADIUS);
      this.player.y = clamp(this.player.y, PLAYER_RADIUS, this.worldH - PLAYER_RADIUS);
    }

    // Knockback impulse from traffic strikes: decaying shove, wall-blocked.
    if (this.knockVx !== 0 || this.knockVy !== 0) {
      this.player.tryMove(this.knockVx * dt, this.knockVy * dt, (x, y) =>
        this.circleHitsBuilding(x, y, PLAYER_RADIUS),
      );
      this.player.x = clamp(this.player.x, PLAYER_RADIUS, this.worldW - PLAYER_RADIUS);
      this.player.y = clamp(this.player.y, PLAYER_RADIUS, this.worldH - PLAYER_RADIUS);
      const decay = Math.exp(-6 * dt);
      this.knockVx *= decay;
      this.knockVy *= decay;
      if (Math.abs(this.knockVx) < 1) this.knockVx = 0;
      if (Math.abs(this.knockVy) < 1) this.knockVy = 0;
    }
    this.checkOnFootStrikes();

    // Nearest enterable (parked/player-owned) vehicle via SpatialHash.
    this.nearestVehicle = null;
    let bestDist = Infinity;
    this.vehicleHash.query(this.player.x, this.player.y, 96, this.candidatesV);
    for (const i of this.candidatesV) {
      const v = this.allVehicles[i];
      if (!v || !this.parkedSet.has(v)) continue;
      const d = Math.hypot(v.sim.x - this.player.x, v.sim.y - this.player.y);
      if (d < v.def.radius + 44 && d < bestDist) {
        bestDist = d;
        this.nearestVehicle = v;
      }
    }
  }

  // --------------------------------------------------------------- driving
  private readDriveInput(): DriveInput {
    const k = this.keys;
    let throttle = 0;
    let steer = 0;
    if (k['W']?.isDown || k['UP']?.isDown || TouchInput.gas) throttle += 1;
    if (k['S']?.isDown || k['DOWN']?.isDown || TouchInput.brake) throttle -= 1;
    if (k['D']?.isDown || k['RIGHT']?.isDown) steer += 1;
    if (k['A']?.isDown || k['LEFT']?.isDown) steer -= 1;
    if (TouchInput.moveY < -0.15) throttle = Math.max(throttle, -TouchInput.moveY);
    if (TouchInput.moveY > 0.55) throttle = Math.min(throttle, -0.7);
    steer += TouchInput.moveX;
    this.driveInput.throttle = clamp(throttle, -1, 1);
    this.driveInput.steer = clamp(steer, -1, 1);
    this.driveInput.handbrake = Boolean(k['SPACE']?.isDown || TouchInput.handbrake);
    return this.driveInput;
  }

  private updateDriving(dt: number): void {
    const v = this.activeVehicle;
    if (!v) return;
    const input = this.readDriveInput();
    this.stepVehicleWithCollisions(v, input, dt);
    this.applyServices(v, dt);
  }

  private updateRolling(dt: number): void {
    for (const v of this.parkedVehicles) {
      if (v === this.activeVehicle) continue;
      if (v.speed > 5) this.stepVehicleWithCollisions(v, ZERO_INPUT, dt);
    }
  }

  /** Substeps physics so displacement per substep stays below ~8px (no tunnelling). */
  private stepVehicleWithCollisions(v: Vehicle, input: DriveInput, dt: number): void {
    const dist = v.speed * dt;
    const steps = clamp(Math.ceil(dist / 8), 1, 6);
    const subDt = dt / steps;
    for (let i = 0; i < steps; i++) {
      stepVehicle(v.sim, v.def, input, subDt);
      v.sim.x = clamp(v.sim.x, v.def.radius, this.worldW - v.def.radius);
      v.sim.y = clamp(v.sim.y, v.def.radius, this.worldH - v.def.radius);
      this.collideVehicleBuildings(v);
      this.collideVehicleVehicles(v);
    }
    v.syncFromSim();
  }

  private applyServices(v: Vehicle, dt: number): void {
    this.serviceLabel = '';
    if (v.speed > 20) return;
    for (const pump of this.pumpPoints) {
      if (Math.hypot(pump.x - v.sim.x, pump.y - v.sim.y) < 90 && v.sim.fuel < 100) {
        v.sim.fuel = Math.min(100, v.sim.fuel + 30 * dt);
        this.serviceLabel = 'Refuelling…';
        return;
      }
    }
    if (
      this.garageCenter &&
      Math.hypot(this.garageCenter.x - v.sim.x, this.garageCenter.y - v.sim.y) < 140 &&
      v.sim.condition < 100
    ) {
      v.sim.condition = Math.min(100, v.sim.condition + 25 * dt);
      this.serviceLabel = 'Repairing…';
    }
  }

  // -------------------------------------------------------------- player health
  /** Regen/chai tick. Chai healing only applies on foot at a chai stall. */
  private updatePlayerHealth(dt: number): void {
    this.atChaiStall = false;
    if (!this.activeVehicle) {
      for (const stall of this.chaiPoints) {
        const dx = stall.x - this.player.x;
        const dy = stall.y - this.player.y;
        if (dx * dx + dy * dy < PLAYER_CHAI_HEAL_RADIUS * PLAYER_CHAI_HEAL_RADIUS) {
          this.atChaiStall = true;
          break;
        }
      }
    }
    stepPlayerHealth(this.playerHealth, dt, this.atChaiStall);
  }

  /**
   * Single damage entry point (driving impacts + on-foot strikes).
   * The pure system's damage cooldown makes one crash count once even
   * though collision resolution runs per substep.
   */
  private damagePlayer(amount: number): void {
    if (amount <= 0) return;
    if (!applyPlayerDamage(this.playerHealth, amount)) return;
    this.hurtFlashTweening = true;
    this.hurtFlash.setAlpha(Math.min(0.45, 0.15 + amount * 0.01));
    this.tweens.killTweensOf(this.hurtFlash);
    this.tweens.add({
      targets: this.hurtFlash,
      alpha: 0,
      duration: 380,
      onComplete: () => {
        this.hurtFlashTweening = false;
      },
    });
    this.cameras.main.shake(140, 0.004);
    if (!this.activeVehicle) {
      this.player.setTint(0xff6666);
      this.time.delayedCall(180, () => this.player.clearTint());
    }
    if (isKnockedOut(this.playerHealth)) this.knockOutPlayer();
  }

  /** Soft knockout: stop any driven vehicle where it is, wake at playerStart at full health. */
  private knockOutPlayer(): void {
    const v = this.activeVehicle;
    if (v) {
      v.sim.vx = 0;
      v.sim.vy = 0;
      v.sim.steer = 0;
      v.syncFromSim();
      this.activeVehicle = null;
    }
    this.knockVx = 0;
    this.knockVy = 0;
    const start = this.gameMap.spawnZones.playerStart;
    this.player.setPosition(start.x, start.y + 135);
    this.player.setAngle(0);
    this.player.setVisible(true);
    this.player.clearTint();
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12);
    this.cameras.main.centerOn(this.player.x, this.player.y);
    resetPlayerHealth(this.playerHealth);
    this.hurtFlash.setAlpha(0);
    this.hurtFlashTweening = false;
    this.tweens.killTweensOf(this.hurtFlash);
    this.knockoutText.setVisible(true);
    this.knockoutText.setAlpha(1);
    this.tweens.killTweensOf(this.knockoutText);
    this.tweens.add({
      targets: this.knockoutText,
      alpha: 0,
      delay: 1400,
      duration: 400,
      onComplete: () => this.knockoutText.setVisible(false),
    });
  }

  /**
   * Traffic clipping the on-foot player: radial knockback always,
   * health damage speed-scaled (slow creep only shoves). Nearest
   * overlapping vehicle wins; the damage cooldown stops re-hits
   * while the same vehicle passes through.
   */
  private checkOnFootStrikes(): void {
    this.vehicleHash.query(this.player.x, this.player.y, 80, this.candidatesV);
    let best: Vehicle | null = null;
    let bestDist2 = Infinity;
    let bdx = 0;
    let bdy = 0;
    for (const i of this.candidatesV) {
      const v = this.allVehicles[i];
      if (!v || v.speed < ON_FOOT_STRIKE_THRESHOLD) continue;
      const dx = this.player.x - v.sim.x;
      const dy = this.player.y - v.sim.y;
      const minDist = v.def.radius + PLAYER_RADIUS;
      const dist2 = dx * dx + dy * dy;
      if (dist2 < minDist * minDist && dist2 < bestDist2) {
        best = v;
        bestDist2 = dist2;
        bdx = dx;
        bdy = dy;
      }
    }
    if (!best) return;
    const speed = best.speed;
    const d = Math.sqrt(bestDist2);
    let ux: number;
    let uy: number;
    if (d > 0.01) {
      ux = bdx / d;
      uy = bdy / d;
    } else {
      ux = Math.cos(best.sim.angle);
      uy = Math.sin(best.sim.angle);
    }
    const impulse = 120 + speed * 0.45;
    this.knockVx = ux * impulse;
    this.knockVy = uy * impulse;
    this.damagePlayer(onFootStrikeDamage(speed));
  }

  // -------------------------------------------------------------- enter/exit
  private toggleVehicle(): void {
    const now = this.time.now;
    if (now - this.lastToggleAt < 250) return;
    this.lastToggleAt = now;
    if (this.activeVehicle) {
      this.exitVehicle();
    } else if (this.nearestVehicle) {
      this.enterVehicle(this.nearestVehicle);
    }
  }

  private enterVehicle(v: Vehicle): void {
    this.activeVehicle = v;
    this.player.setVisible(false);
    this.promptText.setVisible(false);
    this.infoText.setVisible(true);
    this.cameras.main.startFollow(v, true, 0.12, 0.12);
    this.cameras.main.centerOn(v.sim.x, v.sim.y);
  }

  private exitVehicle(): void {
    const v = this.activeVehicle;
    if (!v) return;
    this.activeVehicle = null;
    if (v.speed < 50) {
      v.sim.vx = 0;
      v.sim.vy = 0;
      v.sim.steer = 0;
    }
    const off = v.def.radius + 18;
    let px = v.sim.x + Math.cos(v.sim.angle - Math.PI / 2) * off;
    let py = v.sim.y + Math.sin(v.sim.angle - Math.PI / 2) * off;
    if (this.circleHitsBuilding(px, py, PLAYER_RADIUS)) {
      px = v.sim.x + Math.cos(v.sim.angle + Math.PI / 2) * off;
      py = v.sim.y + Math.sin(v.sim.angle + Math.PI / 2) * off;
    }
    this.player.setPosition(px, py);
    this.player.setAngle(Phaser.Math.RadToDeg(Math.atan2(py - v.sim.y, px - v.sim.x)));
    this.player.setVisible(true);
    this.infoText.setVisible(false);
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12);
    this.cameras.main.centerOn(this.player.x, this.player.y);
  }

  private honk(): void {
    const ax = this.activeVehicle ? this.activeVehicle.sim.x : this.player.x;
    const ay = this.activeVehicle ? this.activeVehicle.sim.y : this.player.y;
    const ev = this.honkEvents[this.honkIndex % this.honkEvents.length];
    this.honkIndex++;
    ev.x = ax;
    ev.y = ay;
    ev.ttl = 1.2;
    this.honkText.setText('HONK!');
    this.honkText.setColor('#ffd23c');
    this.honkText.setPosition(ax, ay - 46);
    this.honkText.setVisible(true);
    this.honkText.setAlpha(1);
    this.tweens.killTweensOf(this.honkText);
    this.tweens.add({
      targets: this.honkText,
      alpha: 0,
      y: ay - 82,
      duration: 500,
      onComplete: () => this.honkText.setVisible(false),
    });
  }

  // -------------------------------------------------------------- M3: traffic
  /**
   * Camera view derived from scroll directly: `worldView` is only refreshed
   * on rendered frames, so it can be stale (default NW corner) on frame 1 —
   * which made spawners/despawn use the wrong area. scrollX/Y are synchronous.
   */
  private currentViewRect(): ViewRect {
    const cam = this.cameras.main;
    return { x: cam.scrollX, y: cam.scrollY, w: cam.width, h: cam.height };
  }

  /** Spawn-relevant population: unfinished vehicles only. Finished vehicles
   * parked at their destination inside the view remain as scenery (until the
   * far-despawn) but must not block replacement spawns. */
  private totalTraffic(): number {
    let n = 0;
    for (const pool of this.trafficPools.values()) {
      for (const v of pool.active) {
        if (v.ai && !v.ai.finished) n++;
      }
    }
    return n;
  }

  private obtainTraffic(defId: string, x: number, y: number, angle: number, ai: TrafficAIState | null): TrafficVehicle {
    const pool = this.trafficPools.get(defId);
    if (!pool) throw new Error(`No traffic pool for class "${defId}"`);
    const v = pool.acquire();
    v.reset(x, y, angle, 100, 100);
    v.ai = ai;
    v.setVisible(true);
    v.syncFromSim();
    return v;
  }

  private maintainTraffic(dt: number): void {
    // Token bucket: smooth refill (no 2-per-frame bursts), burst buffer so a
    // fresh area still populates within ~2s of the camera arriving.
    this.trafficSpawnBudget = Math.min(TRAFFIC_SPAWN_CAP, this.trafficSpawnBudget + dt * TRAFFIC_SPAWN_RATE);
    if (this.totalTraffic() >= TRAFFIC_TARGET || this.trafficSpawnBudget < 1) return;
    const viewRect = this.currentViewRect();
    while (this.totalTraffic() < TRAFFIC_TARGET && this.trafficSpawnBudget >= 1) {
      this.trafficSpawnBudget -= 1;
      const spawn = this.trafficSpawner.trySpawn(viewRect, (x, y, r) => {
        this.vehicleHash.query(x, y, r + 10, this.candidatesV);
        return this.candidatesV.length > 0;
      });
      if (!spawn) break;
      const def = this.vehicleDefs[spawn.defId];
      const ai = createTrafficAI(
        this.graph,
        spawn.fromNode,
        spawn.toNode,
        def.topSpeed * (0.55 + this.rng() * 0.3),
      );
      if (!ai) break;
      const v = this.obtainTraffic(spawn.defId, spawn.x, spawn.y, spawn.angle, ai);
      // Register immediately so a second spawn this same frame can't overlap.
      this.vehicleHash.insert(this.allVehicles.length, v.sim.x, v.sim.y);
      this.allVehicles.push(v);
    }
  }

  private updateTraffic(dt: number): void {
    this.trafficCtx.timeSec = this.simTime;
    const viewRect = this.currentViewRect();
    for (const pool of this.trafficPools.values()) {
      for (let i = pool.active.length - 1; i >= 0; i--) {
        const v = pool.active[i];
        const ai = v.ai;
        if (!ai) {
          pool.release(v);
          continue;
        }
        stepTrafficAI(ai, v.sim, v.def, this.trafficCtx, dt);
        this.stepVehicleWithCollisions(v, ai.input, dt);
        // The scripted chokepoint auto is exempt from far-despawn until its
        // route finishes (it may legitimately drive beyond the camera band).
        const far = this.scriptedAuto !== v && isOutsideView(v.sim.x, v.sim.y, viewRect, 560);
        const finishedFar =
          ai.finished && ai.finishedTimer > 1.5 && isOutsideView(v.sim.x, v.sim.y, viewRect, 240);
        if (far || finishedFar) {
          if (this.scriptedAuto === v) this.scriptedAuto = null;
          v.ai = null;
          pool.release(v);
        }
      }
    }
  }

  /** One scripted auto that stops for a waiting passenger on FC Road (chokepoint). */
  private spawnScriptedAuto(): void {
    const fcEdges = this.graph.edgesByRoadId.get('fc-road') ?? [];
    if (fcEdges.length === 0) return;
    const edge = this.graph.edges[fcEdges[0]];
    const fromNode = edge.a;
    const toNode = this.graph.nearestNodeId(5000, 3000);
    const def = this.vehicleDefs['auto-rickshaw'];
    const ai = createTrafficAI(this.graph, fromNode, toNode, def.topSpeed * 0.62);
    if (!ai) return;
    const startPt = this.graph.lanePoint(edge, fromNode, 150, edge.width / 4);
    const stopPt = this.graph.lanePoint(edge, fromNode, 1050, edge.width / 4);
    ai.stopPoint = stopPt;
    ai.stopEdgeId = edge.id;
    ai.stopRouteIndex = ai.routeEdges.indexOf(edge.id);
    ai.stopState = ai.stopRouteIndex >= 0 ? 'approaching' : 'missed';
    const dir = this.graph.directedDir(edge, fromNode);
    const v = this.obtainTraffic('auto-rickshaw', startPt.x, startPt.y, Math.atan2(dir.y, dir.x), ai);
    this.scriptedAuto = v;

    this.waitingPassenger = this.add
      .image(stopPt.x, stopPt.y - 52, 'player-sprite')
      .setTint(0xff8c42)
      .setDepth(21);
  }

  private updateScriptedPassenger(): void {
    if (this.passengerDone || !this.scriptedAuto || !this.waitingPassenger) return;
    const ai = this.scriptedAuto.ai;
    if (ai && ai.stopState === 'done') {
      this.passengerDone = true;
      const target = this.scriptedAuto;
      const passenger = this.waitingPassenger;
      this.tweens.add({
        targets: passenger,
        x: target.sim.x,
        y: target.sim.y,
        scale: 0.2,
        alpha: 0,
        duration: 350,
        onComplete: () => passenger.setVisible(false),
      });
    }
  }

  // ---------------------------------------------------------- M3: pedestrians
  private maintainPedestrians(dt: number): void {
    this.pedSpawnBudget = Math.min(PED_SPAWN_CAP, this.pedSpawnBudget + dt * PED_SPAWN_RATE);
    if (this.pedPool.active.length >= PED_TARGET || this.pedSpawnBudget < 1) return;
    const viewRect = this.currentViewRect();
    while (this.pedPool.active.length < PED_TARGET && this.pedSpawnBudget >= 1) {
      this.pedSpawnBudget -= 1;
      const sim = this.pedSpawner.trySpawn(viewRect, (x, y, r) => {
        this.vehicleHash.query(x, y, r + 10, this.candidatesV);
        if (this.candidatesV.length > 0) return true;
        if (this.circleHitsBuilding(x, y, 10)) return true;
        // Keep peds from stacking on the same pavement point (incl. spawns
        // made earlier this same frame — pool.active updates immediately).
        for (const other of this.pedPool.active) {
          const dx = other.sim.x - x;
          const dy = other.sim.y - y;
          if (dx * dx + dy * dy < 36 * 36) return true;
        }
        return false;
      });
      if (!sim) break;
      const ped = this.pedPool.acquire();
      ped.reset(sim);
    }
  }

  private updatePedestrians(dt: number): void {
    const viewRect = this.currentViewRect();
    for (let i = this.pedPool.active.length - 1; i >= 0; i--) {
      const ped = this.pedPool.active[i];
      const sim = ped.sim;

      this.pedNear.length = 0;
      this.vehicleHash.query(sim.x, sim.y, 120, this.candidatesV);
      for (const idx of this.candidatesV) {
        const veh = this.allVehicles[idx];
        if (!veh) continue;
        let slot = this.pedNearPool[this.pedNear.length];
        if (!slot) {
          slot = { x: 0, y: 0, vx: 0, vy: 0, radius: 0 };
          this.pedNearPool.push(slot);
        }
        slot.x = veh.sim.x;
        slot.y = veh.sim.y;
        slot.vx = veh.sim.vx;
        slot.vy = veh.sim.vy;
        slot.radius = veh.def.radius;
        this.pedNear.push(slot);
      }
      this.pedCtx.vehicles = this.pedNear;

      stepPedestrian(sim, this.pedCtx, dt, this.pedDesired);
      ped.tryMove(this.pedDesired.dx, this.pedDesired.dy, this.pedBlocked);
      ped.syncFromSim();

      const far = isOutsideView(sim.x, sim.y, viewRect, 360);
      const expired = sim.age > sim.maxAge && isOutsideView(sim.x, sim.y, viewRect, 160);
      if (far || expired) this.pedPool.release(ped);
    }
  }

  // -------------------------------------------------------------- collisions
  private circleHitsBuilding(x: number, y: number, r: number): boolean {
    this.buildingHash.query(x, y, r + 8, this.candidatesB);
    for (const i of this.candidatesB) {
      const rect = this.mapRenderer.collisionRects[i];
      const cx = clamp(x, rect.x, rect.x + rect.w);
      const cy = clamp(y, rect.y, rect.y + rect.h);
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy < r * r) return true;
    }
    return false;
  }

  private collideVehicleBuildings(v: Vehicle): void {
    const r = v.def.radius;
    this.buildingHash.query(v.sim.x, v.sim.y, r + 16, this.candidatesB);
    for (const i of this.candidatesB) {
      const rect = this.mapRenderer.collisionRects[i];
      const cx = clamp(v.sim.x, rect.x, rect.x + rect.w);
      const cy = clamp(v.sim.y, rect.y, rect.y + rect.h);
      let dx = v.sim.x - cx;
      let dy = v.sim.y - cy;
      const dist2 = dx * dx + dy * dy;
      if (dist2 >= r * r) continue;

      if (dist2 > 1e-6) {
        const dist = Math.sqrt(dist2);
        const nx = dx / dist;
        const ny = dy / dist;
        v.sim.x = cx + nx * r;
        v.sim.y = cy + ny * r;
        const vn = v.sim.vx * nx + v.sim.vy * ny;
        if (vn < 0) {
          const impact = -vn;
          v.sim.vx -= 1.25 * vn * nx;
          v.sim.vy -= 1.25 * vn * ny;
          if (impact > 140) {
            v.sim.condition = Math.max(0, v.sim.condition - (impact - 140) * 0.02);
          }
        }
      } else {
        const left = v.sim.x - rect.x;
        const right = rect.x + rect.w - v.sim.x;
        const top = v.sim.y - rect.y;
        const bottom = rect.y + rect.h - v.sim.y;
        const min = Math.min(left, right, top, bottom);
        if (min === left) {
          v.sim.x = rect.x - r;
          v.sim.vx = Math.min(0, v.sim.vx);
        } else if (min === right) {
          v.sim.x = rect.x + rect.w + r;
          v.sim.vx = Math.max(0, v.sim.vx);
        } else if (min === top) {
          v.sim.y = rect.y - r;
          v.sim.vy = Math.min(0, v.sim.vy);
        } else {
          v.sim.y = rect.y + rect.h + r;
          v.sim.vy = Math.max(0, v.sim.vy);
        }
      }
    }
  }

  private collideVehicleVehicles(v: Vehicle): void {
    this.vehicleHash.query(v.sim.x, v.sim.y, v.def.radius + 48, this.candidatesV);
    for (const i of this.candidatesV) {
      const other = this.allVehicles[i];
      if (!other || other === v) continue;
      const dx = other.sim.x - v.sim.x;
      const dy = other.sim.y - v.sim.y;
      const minDist = v.def.radius + other.def.radius;
      const dist2 = dx * dx + dy * dy;
      if (dist2 >= minDist * minDist) continue;
      const dist = Math.max(0.01, Math.sqrt(dist2));
      const nx = dx / dist;
      const ny = dy / dist;
      const overlap = minDist - dist;
      const otherIsActive = other === this.activeVehicle;
      v.sim.x -= nx * overlap * (otherIsActive ? 1 : 0.5);
      v.sim.y -= ny * overlap * (otherIsActive ? 1 : 0.5);
      if (!otherIsActive) {
        other.sim.x += nx * overlap * 0.5;
        other.sim.y += ny * overlap * 0.5;
      }
      const rvx = other.sim.vx - v.sim.vx;
      const rvy = other.sim.vy - v.sim.vy;
      const vn = rvx * nx + rvy * ny;
      if (vn < 0) {
        const jn = -vn * 0.6;
        v.sim.vx -= jn * nx;
        v.sim.vy -= jn * ny;
        if (!otherIsActive) {
          other.sim.vx += jn * nx;
          other.sim.vy += jn * ny;
        }
        if (-vn > 160) {
          const dmg = (-vn - 160) * 0.015;
          v.sim.condition = Math.max(0, v.sim.condition - dmg);
          if (!otherIsActive) other.sim.condition = Math.max(0, other.sim.condition - dmg);
        }
      }
      if (!otherIsActive) other.syncFromSim();
    }
  }

  // -------------------------------------------------------------------- HUD
  /** Sets/clears the mission destination shown on the minimap (M4 MissionSystem hook). */
  public setMinimapObjective(objective: MinimapObjective | null): void {
    this.minimapObjective = objective;
  }

  /**
   * Fills the HudScene-owned minimap snapshot in place (no allocation:
   * arrays/Set are shared references set once at create). Returns false
   * until create() has finished and after shutdown, so HudScene can gate
   * its 10 Hz draw. Also advances landmark discovery at poll rate.
   */
  public fillMinimapSnapshot(out: MinimapSnapshot): boolean {
    if (!this.minimapReady) return false;
    out.worldW = this.worldW;
    out.worldH = this.worldH;
    out.roads = this.gameMap.roads;
    out.buildings = this.gameMap.buildings;
    if (this.activeVehicle) {
      out.playerX = this.activeVehicle.sim.x;
      out.playerY = this.activeVehicle.sim.y;
      out.angleRad = this.activeVehicle.sim.angle;
      out.inVehicle = true;
    } else {
      out.playerX = this.player.x;
      out.playerY = this.player.y;
      out.angleRad = Phaser.Math.DegToRad(this.player.angle);
      out.inVehicle = false;
    }
    const view = this.currentViewRect();
    out.camera.x = view.x;
    out.camera.y = view.y;
    out.camera.w = view.w;
    out.camera.h = view.h;
    out.hasCamera = true;
    out.pins = this.minimapPins;
    out.objective = this.minimapObjective;
    out.discoveredLandmarks = this.discoveredLandmarks;
    updateLandmarkDiscovery(
      this.gameMap.landmarks,
      out.playerX,
      out.playerY,
      LANDMARK_DISCOVERY_RADIUS,
      this.discoveredLandmarks,
    );
    return true;
  }

  private refreshPrompts(): void {
    if (this.activeVehicle) {
      const v = this.activeVehicle;
      const fuelWarn = v.sim.fuel <= 0 ? ' • OUT OF FUEL' : '';
      const service = this.serviceLabel ? ` • ${this.serviceLabel}` : '';
      this.infoText.setText(
        `${v.def.label} • speed ${Math.round(v.speed)} • fuel ${Math.round(v.sim.fuel)}% • ` +
          `condition ${Math.round(v.sim.condition)}% • E exit • Space handbrake • H honk${fuelWarn}${service}`,
      );
      this.promptText.setVisible(false);
      return;
    }
    const near = this.nearestVehicle;
    if (near) {
      this.promptText.setVisible(true);
      this.promptText.setPosition(near.sim.x, near.sim.y - near.def.radius - 14);
      this.promptText.setText(`E — ${near.def.label} • fuel ${Math.round(near.sim.fuel)}% • condition ${Math.round(near.sim.condition)}%`);
    } else {
      this.promptText.setVisible(false);
    }
  }

  private updateSignalVisuals(): void {
    for (const s of this.signalVisuals) {
      const phase = this.signals.phaseAt(s.index, this.simTime);
      const green = !phase.allStop && phase.greenAxis === s.axis && phase.amberAxis !== s.axis;
      const amber = !phase.allStop && phase.amberAxis === s.axis;
      s.green.setFillStyle(green ? SIGNAL_GREEN : SIGNAL_GREEN_DIM, 1);
      s.amber.setFillStyle(amber ? SIGNAL_AMBER : SIGNAL_AMBER_DIM, 1);
      s.red.setFillStyle(phase.allStop || (!green && !amber) ? SIGNAL_RED : SIGNAL_RED_DIM, 1);
    }
    // Officers mirror the same phases with hand gestures: arms along the
    // flowing axis, crossed arms (X) on all-stop.
    for (const officer of this.officers) {
      const phase = this.signals.phaseAt(officer.index, this.simTime);
      const gesture = phase.allStop ? 'X' : phase.greenAxis;
      if (gesture !== officer.lastGesture) {
        officer.lastGesture = gesture;
        this.drawOfficerArms(officer, gesture);
      }
    }
  }

  private drawOfficerArms(
    officer: { x: number; y: number; gfx: Phaser.GameObjects.Graphics },
    gesture: string,
  ): void {
    const { gfx, x, y } = officer;
    gfx.clear();
    gfx.lineStyle(6, 0xc2a878, 1); // khaki sleeves
    const arm = (x2: number, y2: number) => {
      gfx.lineBetween(x, y, x2, y2);
      gfx.fillStyle(0xf5f2e6, 1); // white glove
      gfx.fillCircle(x2, y2, 4.5);
    };
    if (gesture === 'EW') {
      arm(x - 27, y);
      arm(x + 27, y);
    } else if (gesture === 'NS') {
      arm(x, y - 27);
      arm(x, y + 27);
    } else {
      // All-stop: both hands raised/crossed — stop every approach.
      arm(x - 19, y - 19);
      arm(x + 19, y - 19);
      arm(x - 19, y + 19);
      arm(x + 19, y + 19);
    }
  }

  /**
   * Player signal violations: entering a junction box against the police/
   * signal aspect earns a whistle. Tracked per node so one entry = one
   * whistle (re-arms after leaving the junction area). Fines/heat arrive
   * with the M4 economy; for now the officer's whistle is the consequence.
   */
  private checkSignalViolations(): void {
    const v = this.activeVehicle;
    if (!v) {
      this.insideSignalNodes.clear();
      return;
    }
    for (const sn of this.signalNodes) {
      const dist = Math.hypot(v.sim.x - sn.x, v.sim.y - sn.y);
      const boundary = sn.crossHalf + v.def.radius + 6;
      if (dist < boundary) {
        if (!this.insideSignalNodes.has(sn.nodeId)) {
          this.insideSignalNodes.add(sn.nodeId);
          if (this.signals.isRedFor(sn.nodeId, v.sim.angle, this.simTime)) {
            this.honkText.setText('WHISTLE!');
            this.honkText.setColor('#ff7b6b');
            this.honkText.setPosition(v.sim.x, v.sim.y - 46);
            this.honkText.setVisible(true);
            this.honkText.setAlpha(1);
            this.tweens.killTweensOf(this.honkText);
            this.tweens.add({
              targets: this.honkText,
              alpha: 0,
              y: v.sim.y - 82,
              duration: 700,
              onComplete: () => this.honkText.setVisible(false),
            });
          }
        }
      } else if (dist > boundary + 70) {
        this.insideSignalNodes.delete(sn.nodeId);
      }
    }
  }
}
