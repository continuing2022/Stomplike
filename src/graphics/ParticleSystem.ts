interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  spin: number;
  angle: number;
  age: number;
  life: number;
  size: number;
  maxSize?: number;
  color: string;
  shape: 'square' | 'star' | 'text' | 'ring' | 'arc';
  label?: string;
  face?: number;
}

export class ParticleSystem {
  private active: Particle[] = [];
  private pool: Particle[] = [];

  private add(spec: Particle) {
    if (this.active.length >= 520) return;
    const slot = this.pool.pop();
    if (slot) {
      slot.maxSize = undefined;
      slot.label = undefined;
      slot.face = undefined;
      this.active.push(Object.assign(slot, spec));
    } else {
      this.active.push(spec);
    }
  }

  burst(x: number, y: number, count: number, colors: readonly string[], speed = 105, gravity = 75, star = false) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const force = (0.3 + Math.random() * 0.7) * speed;
      this.add({
        x, y,
        vx: Math.cos(angle) * force,
        vy: Math.sin(angle) * force - speed * 0.25,
        gravity, spin: 0, angle: 0, age: 0,
        life: 0.24 + Math.random() * 0.4,
        size: 2 + Math.random() * 4.5,
        color: colors[i % colors.length],
        shape: star ? 'star' : 'square',
      });
    }
  }

  streak(x: number, y: number, vx: number, vy: number, color: string, size = 5) {
    this.add({
      x: x + (Math.random() - 0.5) * 8,
      y: y + (Math.random() - 0.5) * 8,
      vx: -vx * 0.18 + (Math.random() - 0.5) * 35,
      vy: -vy * 0.18 + (Math.random() - 0.5) * 35,
      gravity: 0,
      spin: 8,
      angle: Math.random() * Math.PI,
      age: 0,
      life: 0.18,
      size,
      color,
      shape: 'square',
    });
  }

  ring(x: number, y: number, maxRadius: number, color = '#fff3b0', life = 0.22) {
    this.add({
      x, y, vx: 0, vy: 0, gravity: 0, spin: 0, angle: 0,
      age: 0, life, size: 6, maxSize: maxRadius, color, shape: 'ring',
    });
  }

  slash(x: number, y: number, face: number, angle = 0, color = '#fff5c0', radius = 26) {
    this.add({
      x, y, vx: face * 45, vy: Math.sin(angle) * 35, gravity: 0, spin: 0, angle,
      age: 0, life: 0.15, size: radius, color, shape: 'arc', face,
    });
  }

  dust(x: number, y: number, heavy = false) {
    this.burst(x, y - 3, heavy ? 13 : 6, ['#e7d0af', '#fff0ce', '#a593a1'], heavy ? 130 : 72, -20);
  }

  debris(x: number, y: number, colors: readonly string[]) {
    for (let i = 0; i < 4; i++) {
      this.add({
        x, y,
        vx: (i - 1.5) * 82,
        vy: -158 - (i % 2) * 56,
        gravity: 480,
        spin: (i - 1.5) * 7,
        angle: 0,
        age: 0,
        life: 0.72,
        size: 9,
        color: colors[i % colors.length],
        shape: 'square',
      });
    }
  }

  text(x: number, y: number, label: string, color = '#fff1a0', big = false) {
    this.add({
      x, y, vx: 0, vy: big ? -58 : -46, gravity: 0, spin: 0, angle: 0,
      age: 0, life: big ? 0.92 : 0.78, size: big ? 21 : 17, color, shape: 'text', label,
    });
  }

  tick(dt: number) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.pool.push(p);
        this.active[i] = this.active[this.active.length - 1];
        this.active.pop();
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
    }
  }

  draw(ctx: CanvasRenderingContext2D) {
    ctx.save();
    ctx.textAlign = 'center';
    for (const p of this.active) {
      const progress = p.age / p.life;
      ctx.globalAlpha = Math.min(1, (1 - progress) * 3.2);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.color;
      const x = Math.round(p.x);
      const y = Math.round(p.y);
      const size = Math.round(p.size);
      if (p.shape === 'ring') {
        const ease = 1 - (1 - progress) * (1 - progress);
        const radius = p.size + ((p.maxSize ?? 36) - p.size) * ease;
        ctx.lineWidth = Math.max(1.5, (1 - progress) * 5);
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.shape === 'arc') {
        const dir = p.face ?? 1;
        ctx.save();
        ctx.translate(x, y);
        if (dir < 0) ctx.scale(-1, 1);
        ctx.rotate(p.angle);
        ctx.lineWidth = Math.max(2, (1 - progress) * 7);
        ctx.beginPath();
        ctx.arc(0, 0, p.size * (0.8 + progress * 0.35), -0.95, 0.95);
        ctx.stroke();
        ctx.restore();
      } else if (p.shape === 'star') {
        ctx.fillRect(x - 1, y - size, 2, size * 2 + 1);
        ctx.fillRect(x - size, y - 1, size * 2 + 1, 2);
      } else if (p.shape === 'text') {
        const pop = p.age < 0.1 ? 1 + (0.1 - p.age) * 3.2 : 1;
        ctx.font = `900 ${Math.round(p.size * pop)}px monospace`;
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#242037';
        ctx.strokeText(p.label ?? '', x, y);
        ctx.fillText(p.label ?? '', x, y);
      } else if (p.spin) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(p.angle);
        ctx.fillRect(-size / 2, -size / 2, size, size);
        ctx.restore();
      } else {
        ctx.fillRect(x, y, size, size);
      }
    }
    ctx.restore();
  }
}
