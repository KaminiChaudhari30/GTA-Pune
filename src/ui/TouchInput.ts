/**
 * Shared touch-input state written by TouchControls (HudScene) and read by
 * GameScene each frame. Deliberately a plain mutable singleton: zero
 * allocation, no event plumbing per frame. Queued one-shot actions
 * (honk/context) are reset by the consumer after reading.
 */
export const TouchInput = {
  /** Joystick -1..1 (moveX: left/right, moveY: up is negative). */
  moveX: 0,
  moveY: 0,
  gas: false,
  brake: false,
  handbrake: false,
  honkQueued: false,
  actionQueued: false,
};

export function resetTouchInput(): void {
  TouchInput.moveX = 0;
  TouchInput.moveY = 0;
  TouchInput.gas = false;
  TouchInput.brake = false;
  TouchInput.handbrake = false;
  TouchInput.honkQueued = false;
  TouchInput.actionQueued = false;
}
