import Phaser from 'phaser';
import { TouchInput, resetTouchInput } from './TouchInput';

/**
 * Touch UI for HudScene: left virtual joystick + right action buttons.
 * Created only on touch-capable devices (see createTouchControls).
 * All state lives in the TouchInput singleton read by GameScene.
 */
export class TouchControls {
  private activePointerId: number | null = null;

  public constructor(scene: Phaser.Scene) {
    const w = scene.scale.width;
    const h = scene.scale.height;
    const joyX = 112;
    const joyY = h - 112;

    const base = scene.add
      .circle(joyX, joyY, 58, 0x000000, 0.35)
      .setScrollFactor(0)
      .setDepth(1000)
      .setStrokeStyle(2, 0xffffff, 0.45);
    const knob = scene.add
      .circle(joyX, joyY, 26, 0xffffff, 0.55)
      .setScrollFactor(0)
      .setDepth(1001);

    scene.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (Math.hypot(p.x - joyX, p.y - joyY) < 88) {
        this.activePointerId = p.id;
        this.updateJoystick(p.x, p.y, joyX, joyY, knob);
      }
    });
    scene.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (p.id === this.activePointerId) this.updateJoystick(p.x, p.y, joyX, joyY, knob);
    });
    const release = (p: Phaser.Input.Pointer) => {
      if (p.id === this.activePointerId) {
        this.activePointerId = null;
        knob.setPosition(joyX, joyY);
        TouchInput.moveX = 0;
        TouchInput.moveY = 0;
      }
    };
    scene.input.on('pointerup', release);
    scene.input.on('pointerupoutside', release);

    const label = (x: number, y: number, text: string) =>
      scene.add
        .text(x, y, text, {
          fontFamily: 'Arial, sans-serif',
          fontSize: '14px',
          fontStyle: 'bold',
          color: '#ffffff',
        })
        .setOrigin(0.5)
        .setScrollFactor(0)
        .setDepth(1002);

    const button = (
      x: number,
      y: number,
      r: number,
      color: number,
      text: string,
      down: () => void,
      up?: () => void,
    ) => {
      const c = scene.add
        .circle(x, y, r, color, 0.5)
        .setScrollFactor(0)
        .setDepth(1001)
        .setStrokeStyle(2, 0xffffff, 0.5)
        .setInteractive({ useHandCursor: true });
      label(x, y, text);
      c.on('pointerdown', () => {
        c.setAlpha(0.85);
        down();
      });
      const releaseBtn = () => {
        c.setAlpha(0.5);
        up?.();
      };
      c.on('pointerup', releaseBtn);
      c.on('pointerout', releaseBtn);
    };

    button(w - 84, h - 212, 38, 0x2e8b40, 'GAS', () => (TouchInput.gas = true), () => (TouchInput.gas = false));
    button(w - 84, h - 96, 38, 0xb5341f, 'BRK', () => (TouchInput.brake = true), () => (TouchInput.brake = false));
    button(w - 198, h - 212, 34, 0x2a4d8f, 'HONK', () => (TouchInput.honkQueued = true));
    button(w - 198, h - 96, 34, 0xb8860b, 'HB', () => (TouchInput.handbrake = true), () => (TouchInput.handbrake = false));
    button(w - 312, h - 96, 34, 0x6b2d8f, 'ACT', () => (TouchInput.actionQueued = true));

    base.setAlpha(0.35);
  }

  private updateJoystick(
    px: number,
    py: number,
    cx: number,
    cy: number,
    knob: Phaser.GameObjects.Arc,
  ): void {
    const maxR = 56;
    let dx = px - cx;
    let dy = py - cy;
    const len = Math.hypot(dx, dy);
    if (len > maxR) {
      dx = (dx / len) * maxR;
      dy = (dy / len) * maxR;
    }
    knob.setPosition(cx + dx, cy + dy);
    const nx = dx / maxR;
    const ny = dy / maxR;
    TouchInput.moveX = Math.abs(nx) < 0.12 ? 0 : nx;
    TouchInput.moveY = Math.abs(ny) < 0.12 ? 0 : ny;
  }
}

/** Creates touch controls only on touch-capable devices; null on desktop. */
export function createTouchControls(scene: Phaser.Scene): TouchControls | null {
  const coarse =
    typeof window !== 'undefined' &&
    (('ontouchstart' in window) || (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches));
  if (!coarse) return null;
  return new TouchControls(scene);
}

export { resetTouchInput };
