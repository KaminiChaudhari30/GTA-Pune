import Phaser from 'phaser';
import { BootScene } from './scenes/BootScene';
import { MenuScene } from './scenes/MenuScene';
import { GameScene } from './scenes/GameScene';
import { HudScene } from './scenes/HudScene';

// Renderer-agnostic rule (architecture.md §10): scenes only DRAW sim state.
// Keep game logic in src/systems/ free of Phaser types so the planned
// Three.js migration is a renderer swap, not a rewrite.
const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO, // WebGL where available, Canvas fallback
  parent: 'game',
  backgroundColor: '#141414',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: 1280,
    height: 720,
  },
  fps: {
    target: 60,
  },
  scene: [BootScene, MenuScene, GameScene, HudScene],
  render: {
    pixelArt: false,
    roundPixels: true,
  },
};

const game = new Phaser.Game(config);

// Dev/debug handle (browser console + automated verification): lets tests
// reach the scene graph without playing input through synthetic events.
(window as unknown as { __gtaPune?: Phaser.Game }).__gtaPune = game;

export default game;
