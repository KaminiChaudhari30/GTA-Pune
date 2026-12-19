import Phaser from 'phaser';

/**
 * On-foot player sprite. Movement is axis-separated with a caller-supplied
 * collision test (circle vs buildings), so tunnelling is impossible at
 * walking speed and the same code path serves keyboard + touch joystick.
 */
export class Player extends Phaser.GameObjects.Image {
  public constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y, 'player-sprite');
    scene.add.existing(this);
    this.setDepth(21);
  }

  /**
   * Attempts to move by (dx, dy). `blocked(x, y)` reports whether the player
   * circle (r=11) would collide at that centre. Faces movement direction.
   */
  public tryMove(dx: number, dy: number, blocked: (x: number, y: number) => boolean): void {
    let appliedX = 0;
    let appliedY = 0;
    if (dx !== 0 && !blocked(this.x + dx, this.y)) {
      this.x += dx;
      appliedX = dx;
    }
    if (dy !== 0 && !blocked(this.x, this.y + dy)) {
      this.y += dy;
      appliedY = dy;
    }
    if (appliedX !== 0 || appliedY !== 0) {
      this.setAngle(Phaser.Math.RadToDeg(Math.atan2(appliedY, appliedX)));
    }
  }
}
