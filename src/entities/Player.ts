import { HEIGHT } from '../engine/GameEngine';
import { approach, clamp, move, overlaps, type Body, type Collider } from '../engine/Physics';
import type { InputManager } from '../engine/InputManager';
import type { PixelRenderer } from '../graphics/PixelRenderer';
import { HEROES } from '../graphics/SpriteData';
import { Tile, type Platform, type TileMap } from '../level/TileMap';
import { GLIDE_DURATION } from '../roguelike/Characters';
import { FLAME_ORB } from './Projectile';
import { ARSENAL_DURATION, EMBLEM_META, type ArsenalKind } from './SupplyPod';

export type StrikeMode = 'flat' | 'up' | 'spike';

export interface PlayerEvents {
  jump: () => void;
  land: (pound: boolean, dive?: boolean) => void;
  skid: () => void;
  block: (tile: Tile) => void;
  fall: () => void;
  skill: () => void;
  strike?: (mode: StrikeMode) => void;
}

export class Player implements Body {
  w = 22;
  h = 30;
  vx = 0;
  vy = 0;
  face = 1;
  grounded = false;
  falling = false;
  previousFeet = 0;
  crouch = false;
  skidding = false;
  hearts = 3;
  maxHearts = 3;
  shield = 0;
  powered = false;
  invulnerable = 0;
  hurtTime = 0;
  recover = 0;
  combo = 0;
  star = 0;
  speedBoost = 0;
  coinBoost = 0;
  arsenal?: ArsenalKind;
  arsenalLevel: 1 | 2 = 1;
  arsenalTime = 0;
  arsenalMax = ARSENAL_DURATION;
  arsenalExtended = 0;
  rapidTime = 0;
  orbitAngle = 0;
  compression = 0;
  scaleX = 1;
  scaleY = 1;
  strikeTime = 0;
  strikeMode: StrikeMode = 'flat';
  comboGrace = 0;
  pounding = false;
  diving = false;
  doubleJump = false;
  extraJump = false;
  bonusJump = false;
  speedScale = 1;
  jumpScale = 1;
  private coyote = 0;
  private glideRemaining = GLIDE_DURATION;
  private gliding = false;
  private floor?: Collider;
  private safeX: number;
  private safeY: number;
  private readonly trail: Array<{ x: number; y: number; face: number; alpha: number }> = [];

  constructor(public x: number, public y: number, readonly skin = 0, private readonly canGlide = false) {
    this.safeX = x;
    this.safeY = y + this.h;
  }

  get support() { return this.floor; }
  get center() { return this.x + this.w / 2; }
  get feet() { return this.y + this.h; }
  get isGliding() { return this.gliding; }

  deform(sx: number, sy: number) {
    this.scaleX = sx;
    this.scaleY = sy;
  }

  lunge(mode: StrikeMode) {
    this.strikeMode = mode;
    this.strikeTime = 0.16;
    if (mode === 'up') {
      this.deform(0.8, 1.28);
      if (this.grounded) this.vy = Math.min(this.vy, -150);
    } else if (mode === 'spike') {
      this.deform(0.76, 1.32);
    } else {
      this.deform(1.3, 0.82);
      if (this.grounded && Math.abs(this.vx) < 250) this.vx = this.face * Math.max(Math.abs(this.vx), 195);
    }
  }

  setPower(active: boolean, map: TileMap) {
    if (active && this.h < 38) {
      const tall = { x: this.x, y: this.feet - 38, w: this.w, h: 38 };
      const blocked = map.colliders(tall).some(t => !t.oneWay && t.y < this.y && t.y + t.h > tall.y);
      if (!blocked) { this.y = tall.y; this.h = tall.h; }
    } else if (!active && this.h > 30) {
      this.y = this.feet - 30;
      this.h = 30;
    }
    this.powered = active;
  }

  extendArsenal(seconds: number) {
    if (this.arsenalTime <= 0 || this.arsenalExtended >= 8) return;
    const grant = Math.min(seconds, 8 - this.arsenalExtended);
    this.arsenalExtended += grant;
    this.arsenalTime = Math.min(this.arsenalMax, this.arsenalTime + grant);
  }

  orbitPositions(): Array<{ x: number; y: number }> {
    if (this.arsenal !== 'F' || this.arsenalTime <= 0 || this.recover > 0) return [];
    const count = this.arsenalLevel === 2 ? 3 : 2;
    const cy = this.y + this.h * 0.5;
    const out: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < count; i++) {
      const a = this.orbitAngle + (i * Math.PI * 2) / count;
      out.push({ x: this.center + Math.cos(a) * 34, y: cy + Math.sin(a) * 30 });
    }
    return out;
  }

  tick(dt: number, input: InputManager, map: TileMap, events: PlayerEvents, gravity = 1, friction = 1, abyss = HEIGHT + 54) {
    this.compression = Math.max(0, this.compression - dt);
    this.strikeTime = Math.max(0, this.strikeTime - dt);
    const relax = 1 - Math.exp(-dt * 18);
    this.scaleX += (1 - this.scaleX) * relax;
    this.scaleY += (1 - this.scaleY) * relax;
    for (let i = this.trail.length - 1; i >= 0; i--) {
      this.trail[i].alpha -= dt * 5.5;
      if (this.trail[i].alpha <= 0) this.trail.splice(i, 1);
    }
    if ((this.diving || this.pounding || this.strikeTime > 0.06) && this.trail.length < 6) {
      this.trail.push({ x: this.center, y: this.feet, face: this.face, alpha: 0.45 });
    }

    if (this.grounded && (this.comboGrace -= dt) <= 0) this.combo = 0;
    this.invulnerable = Math.max(0, this.invulnerable - dt);
    this.star = Math.max(0, this.star - dt);
    this.hurtTime = Math.max(0, this.hurtTime - dt);
    this.speedBoost = Math.max(0, this.speedBoost - dt);
    this.coinBoost = Math.max(0, this.coinBoost - dt);
    this.rapidTime = Math.max(0, this.rapidTime - dt);
    if (this.arsenalTime > 0) {
      this.arsenalTime = Math.max(0, this.arsenalTime - dt);
      if (!this.arsenalTime) { this.arsenal = undefined; this.arsenalLevel = 1; this.arsenalExtended = 0; }
    }
    this.orbitAngle += dt * (this.arsenalLevel === 2 ? 6.2 : 5.0);
    if (this.recover > 0) {
      this.recover = Math.max(0, this.recover - dt);
      if (!this.recover) {
        this.x = this.safeX;
        this.y = this.safeY - this.h;
        this.vx = this.vy = 0;
        this.pounding = false;
        this.diving = false;
        this.falling = false;
        this.gliding = false;
        this.glideRemaining = GLIDE_DURATION;
        this.bonusJump = false;
        this.invulnerable = 1.5;
      }
      return;
    }
    if (this.powered && this.h < 38) this.setPower(true, map);
    if (this.floor?.oneWay) {
      const platform = this.floor as Platform;
      if (platform.dx) {
        this.x += platform.dx;
        for (const tile of map.colliders(this)) {
          if (tile.oneWay || !overlaps(this, tile)) continue;
          this.x = platform.dx > 0 ? tile.x - this.w : tile.x + tile.w;
        }
      }
      if (platform.dy) {
        this.y += platform.dy;
        for (const tile of map.colliders(this)) {
          if (tile.oneWay || !overlaps(this, tile)) continue;
          this.y = platform.dy > 0 ? tile.y - this.h : tile.y + tile.h;
        }
      }
    }
    const dir = Number(input.held('right')) - Number(input.held('left'));
    this.crouch = this.grounded && input.held('down');
    if (dir && !this.diving) this.face = dir;
    const reversing = this.grounded && dir !== 0 && Math.sign(this.vx) === -dir && Math.abs(this.vx) > 55;
    if (reversing && !this.skidding) events.skid();
    this.skidding = reversing;
    const speed = (input.held('run') ? 330 : 220) * this.speedScale * (this.speedBoost > 0 ? 1.2 : 1) * (this.coinBoost > 0 ? 1.15 : 1) * (this.rapidTime > 0 ? 1.18 : 1);
    if (this.hurtTime < 0.15 && !this.diving) {
      const accel = dir && !this.crouch ? 1600 * (this.grounded ? 1 : 0.75) * (reversing ? 2.2 : 1) : 1400 * (this.grounded ? friction : 0.43);
      this.vx = approach(this.vx, this.crouch ? 0 : dir * speed, accel * dt);
    }
    this.coyote = this.grounded ? 0.1 : Math.max(0, this.coyote - dt);
    const canDouble = this.doubleJump && this.extraJump;
    if (input.bufferedJump && !this.crouch && (this.coyote > 0 || canDouble || this.bonusJump)) {
      if (!this.coyote) {
        if (this.bonusJump) this.bonusJump = false;
        else this.extraJump = false;
      }
      this.vy = -560 * this.jumpScale * (this.speedBoost > 0 ? 1.2 : 1);
      this.coyote = 0;
      this.grounded = false;
      this.pounding = false;
      this.diving = false;
      this.deform(0.78, 1.25);
      input.consumeJump();
      events.jump();
    }
    if (input.cutJump && this.vy < 0) this.vy *= 0.45;

    // Aerial Dive Spike (diagonal) or Vertical Meteor Pound
    if (!this.grounded && !this.pounding && input.pressed('down')) {
      this.pounding = true;
      if (dir !== 0) {
        this.diving = true;
        this.face = dir;
        this.vx = dir * 435 * this.speedScale;
        this.vy = 640;
      } else {
        this.diving = false;
        this.vx *= 0.35;
        this.vy = 780;
      }
      this.deform(0.74, 1.32);
    }

    // Three-way Strike (Kick / Uppercut / Aerial Spike)
    if (input.bufferedSkill) {
      const mode: StrikeMode = !this.grounded && input.held('down')
        ? 'spike'
        : input.held('up')
          ? 'up'
          : 'flat';
      if (mode === 'spike' && !this.pounding) {
        this.pounding = true;
        this.diving = true;
        this.vx = this.face * 445 * this.speedScale;
        this.vy = 650;
      }
      if (events.strike) {
        events.strike(mode);
      } else {
        input.consumeSkill();
        events.skill();
      }
    } else if (input.held('skill')) {
      events.skill();
    }

    this.previousFeet = this.feet;
    const acceleration = (this.vy < 0 ? 1450 : 2150) * (Math.abs(this.vy) < 65 && !this.grounded ? 0.55 : 1);
    this.gliding = this.canGlide && this.glideRemaining > 0 && !this.grounded && !this.pounding && this.vy >= 0 && input.held('jump');
    if (this.gliding) this.glideRemaining = Math.max(0, this.glideRemaining - dt);
    this.vy = Math.min(this.gliding ? 170 : 860, this.vy + acceleration * dt * gravity);
    this.falling = this.vy > 0;
    const wasGrounded = this.grounded;
    const result = move(this, map, dt);
    if (this.diving && result.wall) {
      this.diving = false;
      this.vx = -this.face * 130;
    }
    if (!result.ceiling && this.vy < 0) {
      const hidden = map.candidates({ x: this.x, y: this.y, w: this.w, h: 5 })
        .find(tile => tile.kind === 'question' && tile.loot === 'hidden' && this.x + this.w > tile.x && this.x < tile.x + tile.w &&
          this.y < tile.y + tile.h && this.y - this.vy * dt >= tile.y + tile.h);
      if (hidden) { this.y = hidden.y + hidden.h; this.vy = 0; events.block(hidden); }
    }
    this.floor = result.floor;
    this.grounded = Boolean(this.floor);
    if (result.ceiling instanceof Tile) events.block(result.ceiling);
    if (this.grounded) {
      this.gliding = false;
      this.glideRemaining = GLIDE_DURATION;
    }
    if (result.floor instanceof Tile && (result.floor.kind === 'spring' || result.floor.kind === 'bumper')) {
      this.pounding = false;
      this.diving = false;
      this.vy = result.floor.kind === 'bumper' ? -720 : -795;
      this.grounded = false;
      this.deform(0.76, 1.28);
      result.floor.bump = 0.22;
      events.jump();
    }
    if (result.floor instanceof Tile && result.floor.kind === 'cloud' && result.floor.collapse === Infinity) result.floor.collapse = 0.6;
    if (this.grounded) {
      const wasPound = this.pounding;
      const wasDive = this.diving;
      if (!wasGrounded || wasPound) {
        this.deform(wasPound ? 1.42 : 1.24, wasPound ? 0.62 : 0.78);
        events.land(wasPound, wasDive);
      }
      this.pounding = false;
      this.diving = false;
      this.extraJump = true;
      this.bonusJump = false;
      if (!wasGrounded) this.comboGrace = 0.72;
      if (map.safe(this.x, this.feet, this.w)) { this.safeX = this.x; this.safeY = this.feet; }
    }
    this.x = clamp(this.x, 0, map.width - this.w);
    if (this.feet > abyss) {
      this.recover = 0.35;
      this.floor = undefined;
      this.combo = 0;
      events.fall();
    }
  }

  bounce(held: boolean, bonus = 1) {
    this.vy = (held ? -655 : -398) * bonus;
    this.falling = false;
    this.pounding = false;
    this.diving = false;
    this.grounded = false;
    this.gliding = false;
    this.deform(1.34, 0.68);
  }

  draw(ctx: CanvasRenderingContext2D, renderer: PixelRenderer, time: number) {
    const orbits = this.orbitPositions();
    if (orbits.length) {
      ctx.save();
      ctx.shadowColor = '#ff8844';
      ctx.shadowBlur = 10;
      for (const orb of orbits) {
        ctx.save();
        ctx.translate(orb.x, orb.y);
        ctx.rotate(time * 12);
        renderer.draw(ctx, FLAME_ORB, -8, -8, 16, 16);
        ctx.restore();
      }
      ctx.restore();
    }
    if (this.recover > 0 || (this.invulnerable > 0 && this.hurtTime === 0 && Math.floor(time * 15) % 2)) return;
    const pose = this.hurtTime ? 'hurt' : this.crouch ? 'crouch' : this.skidding ? 'skid' :
      this.strikeTime > 0 ? 'run2' :
      this.pounding ? 'fall' : !this.grounded ? this.vy < 0 ? 'jump' : 'fall' :
      Math.abs(this.vx) > 27 ? 'run' + Math.floor(time * (Math.abs(this.vx) / 27 + 4)) % 3 : 'idle';
    const size = this.powered ? 48 : 40;

    // Draw afterimage trail during dive-spike or strike
    for (const ghost of this.trail) {
      ctx.save();
      ctx.globalAlpha = ghost.alpha * 0.45;
      renderer.drawWhite(ctx, HEROES[this.skin].fall, ghost.x - size / 2, ghost.y - size + 2, size, size, ghost.face < 0);
      ctx.restore();
    }

    if (this.gliding) {
      ctx.fillStyle = '#a6f3be';
      for (let i = 0; i < 3; i++) {
        const drift = (Math.floor(time * 42) + i * 9) % 28;
        ctx.fillRect(Math.round(this.center - this.face * (14 + drift)), Math.round(this.y + 12 + i * 5), 9 - i * 2, 2);
      }
    }
    if (this.powered || this.star > 0 || this.arsenal || this.diving) {
      ctx.shadowColor = this.star > 0 ? '#fff08e' : this.diving ? '#ff8b94' : this.arsenal ? EMBLEM_META[this.arsenal].color : '#ff9f8a';
      ctx.shadowBlur = this.star > 0 ? 16 : 10;
    }
    const squash = this.compression / 0.14;
    const height = size * this.scaleY * (1 - 0.25 * squash);
    const width = size * this.scaleX * (1 + 0.18 * squash);
    if (this.hurtTime > 0.16) {
      renderer.drawWhite(ctx, HEROES[this.skin][pose], this.center - width / 2 + (this.face > 0 ? 3 : -3), this.feet - height + 2, width, height, this.face < 0);
    } else {
      renderer.draw(ctx, HEROES[this.skin][pose], this.center - width / 2 + (this.face > 0 ? 3 : -3), this.feet - height + 2, width, height, this.face < 0);
    }
    ctx.shadowBlur = 0;
  }
}
