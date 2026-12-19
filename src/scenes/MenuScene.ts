import Phaser from 'phaser';

export class MenuScene extends Phaser.Scene {
  public constructor() {
    super('Menu');
  }

  public create(): void {
    const { width, height } = this.scale;

    this.add.rectangle(0, 0, width, height, 0x1d2b1f).setOrigin(0, 0);

    this.add
      .text(width / 2, height * 0.3, 'GTA PUNE', {
        fontFamily: 'Georgia, serif',
        fontSize: '72px',
        color: '#ffd23c',
      })
      .setOrigin(0.5);

    this.add
      .text(width / 2, height * 0.3 + 70, 'Prototype — Pune hustle, minus the traffic jam (soon)', {
        fontFamily: 'Arial, sans-serif',
        fontSize: '18px',
        color: '#ffffff',
      })
      .setOrigin(0.5);

    const play = this.add
      .text(width / 2, height * 0.55, '▶  PLAY', {
        fontFamily: 'Arial, sans-serif',
        fontSize: '36px',
        color: '#ffffff',
        backgroundColor: '#b5341f',
        padding: { x: 28, y: 12 },
      })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true });

    play.on('pointerdown', () => {
      this.scene.start('Game');
      this.scene.launch('Hud');
    });
    play.on('pointerover', () => play.setColor('#ffd23c'));
    play.on('pointerout', () => play.setColor('#ffffff'));

    this.add
      .text(
        width / 2,
        height * 0.55 + 90,
        'WASD / arrows move & drive • E enter/exit • H honk • M map • F1 FPS overlay',
        {
          fontFamily: 'Arial, sans-serif',
          fontSize: '15px',
          color: '#bbbbbb',
        },
      )
      .setOrigin(0.5);
  }
}
