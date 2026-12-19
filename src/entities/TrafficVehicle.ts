import type { TrafficAIState } from '../systems/TrafficAI';
import { Vehicle } from './Vehicle';

/**
 * AI-driven vehicle: the player-driveable Vehicle sprite plus its TrafficAI
 * brain. Pooled by GameScene (one ObjectPool per vehicle class).
 */
export class TrafficVehicle extends Vehicle {
  public ai: TrafficAIState | null = null;
}
