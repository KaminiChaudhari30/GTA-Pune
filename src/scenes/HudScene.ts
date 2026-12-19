import Phaser from 'phaser';
import { createTouchControls } from '../ui/TouchControls';
import { MINIMAP_SIZE, createMinimapSnapshot, type MinimapSnapshot } from '../map/Minimap';
import { MinimapView } from '../map/MinimapView';
import type { GameScene } from './GameScene';

/**
 * Parallel HUD scene: dev FPS overlay (F1), minimap (M / tap to expand),
 * and touch controls on touch devices.
 * The minimap view redraws at 10 Hz max (architecture.md §4.5/§7);
 * the FPS overlay refreshes at 4 Hz — neither runs per frame.
 */
export class HudScene extends Phaser.Scene {
  private fpsText!: Phaser.GameObjects.Text;
  private overlayVisible = true;
  private nextRefresh = 0;
  private minimap!: MinimapView;
  private readonly minimapSnapshot: MinimapSnapshot = createMinimapSnapshot();

  public constructor() {
    super('Hud');
  }

  public create(): void {
    this.fpsText = this.add
      .text(12, 12, 'FPS: --  draws: --', {
        fontFamily: 'monospace',
        fontSize: '14px',
        color: '#7dff6a',
        backgroundColor: 'rgba(0,0,0,0.55)',
        padding: { x: 8, y: 5 },
      })
      .setScrollFactor(0);

    this.input.keyboard?.on('keydown-F1', () => {
      this.overlayVisible = !this.overlayVisible;
      this.fpsText.setVisible(this.overlayVisible);
    });
    this.input.keyboard?.on('keydown-M', () => this.minimap?.toggleExpanded());
    this.input.keyboard?.on('keydown-ESC', () => {
      if (this.minimap?.isExpanded()) this.minimap.setExpanded(false);
    });

    // No-ops on desktop; creates joystick + buttons on touch devices.
    // Bottom-left is the design.md §9 minimap spot, but on touch devices
    // the joystick owns it — so the minimap moves top-left there.
    const touch = createTouchControls(this);
    const smallY = touch ? 44 : this.scale.height - MINIMAP_SIZE - 12;
    this.minimap = new MinimapView(this, 12, smallY);
  }

  public update(time: number): void {
    if (this.overlayVisible && time >= this.nextRefresh) {
      this.nextRefresh = time + 250;
      const fps = Math.round(this.game.loop.actualFps);
      // Only Phaser's CanvasRenderer exposes a public drawCount (checked in
      // phaser/src/renderer); WebGL builds have no equivalent public counter,
      // so report the renderer type instead of inventing a number.
      const renderer = this.game.renderer as unknown as {
        drawCount?: number;
        drawCalls?: number;
      };
      const calls = renderer.drawCount ?? renderer.drawCalls;
      const drawsLabel = calls !== undefined ? String(calls) : 'webgl';
      this.fpsText.setText(`FPS: ${fps}  draws: ${drawsLabel}  [F1]`);
    }

    // Poll GameScene into the reused snapshot; the view throttles drawing.
    const game = this.scene.get('Game') as GameScene;
    if (game.fillMinimapSnapshot(this.minimapSnapshot)) {
      this.minimap.update(time, this.minimapSnapshot);
    }
  }
}
