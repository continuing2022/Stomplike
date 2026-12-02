import { WIDTH } from './GameEngine';
import { clamp } from './Physics';

export class Camera {
  x = 0;
  private shakeTime = 0;
  private strength = 0;
  private kickX = 0;
  private kickY = 0;
  private kickTime = 0;
  dx = 0;
  dy = 0;

  follow(x: number, vx: number, width: number, dt: number) {
    const target = clamp(x - WIDTH * 0.42 + vx * 0.29, 0, Math.max(0, width - WIDTH));
    this.x += (target - this.x) * (1 - Math.exp(-dt * 7.2));
  }

  reset(x = 0) {
    this.x = x;
    this.shakeTime = 0;
    this.strength = 0;
    this.kickX = 0;
    this.kickY = 0;
    this.kickTime = 0;
    this.dx = 0;
    this.dy = 0;
  }

  shake(strength: number) {
    this.shakeTime = 0.22;
    this.strength = Math.max(this.strength, strength);
  }

  kick(kx: number, ky: number) {
    this.kickX = clamp(this.kickX + kx, -16, 16);
    this.kickY = clamp(this.kickY + ky, -16, 16);
    this.kickTime = 0.19;
  }

  impact() {
    this.kick(0, 9);
  }

  tick(dt: number) {
    this.shakeTime = Math.max(0, this.shakeTime - dt);
    const power = this.strength * (this.shakeTime / 0.22);
    let ox = (Math.random() - 0.5) * 2 * power;
    let oy = (Math.random() - 0.5) * 2 * power;
    if (!this.shakeTime) this.strength = 0;

    if (this.kickTime > 0) {
      this.kickTime = Math.max(0, this.kickTime - dt);
      const t = 1 - this.kickTime / 0.19;
      const damp = Math.cos(t * Math.PI * 1.65) * (1 - t);
      ox += this.kickX * damp;
      oy += this.kickY * damp;
      if (!this.kickTime) {
        this.kickX = 0;
        this.kickY = 0;
      }
    }

    this.dx = Math.round(ox);
    this.dy = Math.round(oy);
  }
}
