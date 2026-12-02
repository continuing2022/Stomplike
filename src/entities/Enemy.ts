import { HEIGHT } from '../engine/GameEngine';
import { move, type Body, type Collider } from '../engine/Physics';
import type { PixelRenderer, Sprite } from '../graphics/PixelRenderer';
import { pixels } from '../graphics/SpriteData';
import { Tile, type TileMap } from '../level/TileMap';
import type { StrikeMode } from './Player';

export type EnemyKind = 'walker' | 'koopa' | 'plant' | 'wing' | 'miner' | 'mage' | 'guard' | 'cannonball' | 'goldball';
export type EnemyState = 'active' | 'squashed' | 'shell' | 'rolling' | 'gone';
export interface EnemyShot { x: number; y: number; vx: number; vy: number; type: 'wrench' | 'magic' | 'cannon' }

const cap = [
  '.....dddd....... ...ddggggdd..... ..dggwwggggd.... .dggggwwwgggd... .dggggggggggd... dggggggggggggd.. ddsgdsgdsgdsdd.. ..dffddfffd..... ..dfwdfwfdd..... ..dffffffffd.... .ddgddddgddd.... .ddddd.ddddd....',
  '.....dddd....... ...ddggggdd..... ..dggwwggggd.... .dggggwwwgggd... .dggggggggggd... dggggggggggggd.. ddsgdsgdsgdsdd.. ..dffddfffd..... ..dfwdfwfdd..... ..dffffffffd.... ...ddddggd...... ...ddddddd......',
].map(rows => pixels(rows, { d: '#3e2740', g: '#e17379', w: '#f5aea0', s: '#a44d69', f: '#fbd0a5' }));

const shellPalette = { d: '#293653', g: '#27867c', w: '#aaeb9e', s: '#3eae90', f: '#ffda8d' };
const koopa = pixels('..........ddd... .........dfwdd.. .........dfffd.. ........ddfffdd. ...dddd.dffd.... ..dswwddffd..... .dsggggddfdd.... .dsgsggdffd..... dsggggggdffd.... ddddddddffdd.... ..ddffddffd..... ..ddddd.dddd....', shellPalette);

const makeBall = (d: string, g: string, s: string, w: string, f: string): Sprite =>
  pixels(
    '....dddddddd.... ..ddggwwwwggdd.. .dggwwssssggwwd. dgwwssggggssggwd dgssggggggggssgd dggggswwwwsggggd dddddddddddddddd .dffdffffffdffd. ..ddffffffffdd.. ....dddddddd....',
    { d, g, s, w, f },
  );

const BALL_SPRITES: Record<'default' | 'koopa' | 'arcane' | 'iron' | 'ice' | 'gold' | 'fire', Sprite> = {
  default: makeBall('#3b213d', '#e45c73', '#a83b58', '#ffd6cc', '#ffe3a8'),
  koopa: makeBall('#22344f', '#289687', '#44c29e', '#bef7bd', '#ffe094'),
  arcane: makeBall('#2d1f4d', '#8e5ce6', '#b88cff', '#f6e6ff', '#ffe8a3'),
  iron: makeBall('#24253d', '#6d7ea8', '#9eb1db', '#ffffff', '#ffbe76'),
  ice: makeBall('#1e3d69', '#5bc0f8', '#9be8ff', '#ffffff', '#d8f8ff'),
  gold: makeBall('#4d2e16', '#f5a623', '#ffd166', '#ffffff', '#fff3b0'),
  fire: makeBall('#541822', '#ff5733', '#ff9f1c', '#fff7bd', '#ffd166'),
};

const plant = pixels('...dddd...dddd.. ..dgrggd.drgggd. .dggrgggddggrggd .dgggggggggggggd .ddddddddddddddd ..dwwddddwwddd.. .....dggd....... ...ddgggddd..... ..dggggggggd.... ...ddddddgd..... ......dggd...... ......dggd......', { d: '#243851', r: '#ffdd80', g: '#e4587d', w: '#fff6cf' });
const wing = pixels('....w......w.... ...www....www... ..gwwww..wwwwg.. ...ggwwddwwgg... .....ddggdd..... ....dsggggsd.... ...dsgwgwgsd.... ...dgwgwggsd.... ....dggggsd..... ....dddddd...... .....d..d.......', { d: '#30284d', g: '#5f75bc', w: '#f0dbff', s: '#a691ef' });
const miner = pixels('.....dddddd..... ....dwwwwwwd.... ...dssssssssd... ..dddddddddddd.. ....dgwwgwd..... ....dgggggd..... ..ddggggggdd.... ..dbbbbbsbdd.... .ddgbbbsbbd.dd.. ..dgbbbsbddd.... ...ddddddd...... ..ddd..ddd......', { d: '#22233f', w: '#fff0ad', s: '#efae5b', g: '#f4a48a', b: '#5fa5c6' });
const mage = pixels('........w....... .......dwd...... ......dwgwd..... .....dggggwd.... ....dggggggwd... ...ddddddddddd.. .....dwwswd..... ....dswwsssd.... ...dsgggggssd... ..dggsgsggggsd.. .dggggsggggggsd. .dddddddddddddd.', { d: '#33234f', g: '#9b68df', w: '#fff1ba', s: '#d59ffb' });
const guard = pixels('.....ddd........ ....ddwdd....... ...dswwsddd..... ...dssgswdd..... ...dddddddd..ssd ..dswwwwsd..sssd .dswdsssd..ssgsd .dswdsssd..ssgsd .dswwssd...ssgsd .dssssdd...ssssd ..dddddd....ddd. ..ddd.ddd.......', { d: '#392e56', s: '#bc9bba', w: '#fff0b6', g: '#d46b90' });
const cannon = pixels('..ddddddd... .dsssssssdd. dsswssssgggd dswwsssggggd dsswssssgggd .dsssssssdd. ..ddddddd...', { d: '#342542', s: '#715879', w: '#e0a5a5', g: '#4c425f' });

export class Enemy implements Body {
  w = 26;
  h = 25;
  vx = 0;
  vy = 0;
  age = 0;
  hp: number;
  state: EnemyState = 'active';
  stateTime = 0;
  shellIdle = 0;
  stunned = 0;
  slide = 0;
  toss = 0;
  hitFlash = 0;
  scaleX = 1;
  scaleY = 1;
  spinAngle = 0;
  support?: Collider;
  chilled = 0;
  burn = 0;
  burnTick = 0;
  shellKills = 0;
  bounces = 0;
  maxBounces = 9;
  split = false;
  flaming = false;
  magnetic = false;
  electrified = false;
  homing = false;
  wingLost = false;
  frozenShell = false;
  spiking = false;
  spikedGround = false;
  hitWallTile?: Tile;
  hitCeilingTile?: Tile;
  hitBumperTile?: Tile;
  orbitCooldown = 0;
  shellCooldown = 0;
  nextShot = 0.8;
  armor = 0;
  private homeX: number;
  private homeY: number;

  constructor(public kind: EnemyKind, public x: number, public y: number, public face: number, strength = 0, world = 0, depth = 0, eliteBoost = 0) {
    this.homeX = x;
    this.homeY = y;
    const worldHp = world === 0 ? 0 : world === 1 ? 0.15 + Math.min(2, depth) * 0.06 : 0.35 + Math.min(2, depth) * 0.08;
    const roleHp = kind === 'guard' ? 0.85 : (kind === 'mage' || kind === 'miner') ? 0.2 : 0;
    this.hp = Number(((1 + worldHp + roleHp + eliteBoost) * (1 + strength * 0.12)).toFixed(2));
    if (kind === 'guard') this.armor = 1;
    if (kind === 'plant') { this.w = 23; this.h = 23; }
    if (kind === 'cannonball') { this.h = 18; this.vx = face * 165; }
    if (kind === 'goldball') {
      this.w = 22;
      this.h = 20;
      this.state = 'shell';
      this.homing = true;
      this.maxBounces = 10;
    }
  }

  get alive() { return this.state !== 'gone' && this.state !== 'squashed'; }
  get visible() { return this.kind !== 'plant' || this.y < this.homeY + 8; }
  get center() { return this.x + this.w / 2; }
  get isBall() { return this.state === 'shell' || this.state === 'rolling'; }

  deform(sx: number, sy: number) {
    this.scaleX = sx;
    this.scaleY = sy;
  }

  squash() {
    this.state = 'squashed';
    this.stateTime = 0.34;
    this.vx = 0;
    this.hitFlash = 0.08;
    this.deform(1.4, 0.45);
  }

  hideInShell(frozen = false) {
    if (this.kind === 'plant') return;
    this.frozenShell = frozen;
    this.wingLost = true;
    this.armor = 0;
    this.state = 'shell';
    this.stateTime = 0.14;
    this.shellIdle = 0;
    this.spiking = false;
    const ballH = 19;
    this.y += this.h - ballH;
    this.h = ballH;
    this.w = 24;
    this.vx = 0;
    this.vy = Math.max(0, this.vy);
    this.hitFlash = 0.09;
    this.deform(1.36, 0.65);
  }

  kick(direction: number, speed: number) {
    this.launch(direction * speed, -45, 'flat');
  }

  launch(vx: number, vy: number, mode: StrikeMode = 'flat') {
    if (!this.isBall) this.hideInShell(this.frozenShell);
    this.state = 'rolling';
    this.face = Math.sign(vx) || this.face || 1;
    this.vx = vx;
    this.vy = vy;
    this.stateTime = 0.13;
    this.shellIdle = 0;
    this.bounces = 0;
    this.split = false;
    this.spiking = mode === 'spike';
    this.hitFlash = 0.08;
    this.deform(mode === 'up' ? 0.78 : 1.32, mode === 'up' ? 1.28 : 0.74);
  }

  tick(dt: number, map: TileMap, heroX: number, speed: number, emit: (shot: EnemyShot) => void) {
    this.hitWallTile = undefined;
    this.hitCeilingTile = undefined;
    this.hitBumperTile = undefined;
    this.spikedGround = false;

    if (this.state === 'gone') return;
    this.age += dt * (this.kind === 'plant' && this.chilled > 0 ? 0.35 : 1);
    this.stateTime = Math.max(0, this.stateTime - dt);
    this.stunned = Math.max(0, this.stunned - dt);
    this.chilled = Math.max(0, this.chilled - dt);
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    this.orbitCooldown = Math.max(0, this.orbitCooldown - dt);
    this.shellCooldown = Math.max(0, this.shellCooldown - dt);

    const relax = 1 - Math.exp(-dt * 18);
    this.scaleX += (1 - this.scaleX) * relax;
    this.scaleY += (1 - this.scaleY) * relax;

    if (this.state === 'squashed') {
      if (this.toss) {
        this.x += this.face * 95 * dt;
        this.y += this.toss * dt;
        this.toss += 980 * dt;
        this.spinAngle += 14 * dt;
      }
      if (!this.stateTime) this.state = 'gone';
      return;
    }

    if (this.kind === 'plant' && this.state === 'active') {
      const phase = (this.age + this.x * 0.001) % 3.4;
      const lift = Math.abs(heroX - this.center) < 46 || this.stunned ? 0 : Math.min(1, phase * 4, Math.max(0, 2.4 - phase) * 4);
      this.y = this.homeY + 31 - lift * 32;
      return;
    }

    if (this.kind === 'cannonball' && this.state === 'active') {
      this.x += this.vx * dt;
      if (this.age > 5 || this.x < -45 || this.x > map.width + 45) this.state = 'gone';
      return;
    }

    // Idle Monster Ball recovery timer (wakes back up unless goldball/homing)
    if (this.state === 'shell') {
      this.shellIdle += dt * (this.frozenShell ? 0.55 : 1);
      if (this.shellIdle >= 8.0) {
        if (this.kind === 'goldball' || this.kind === 'cannonball' || this.homing) {
          this.state = 'gone';
          return;
        }
        this.state = 'active';
        this.frozenShell = false;
        this.w = 26;
        this.y -= 25 - this.h;
        this.h = 25;
        this.shellIdle = 0;
        this.deform(0.8, 1.25);
      }
    }

    if (this.state === 'active' && !this.stunned) this.act(dt, heroX, speed, emit);
    if (this.state === 'active' && ((this.kind === 'wing' && !this.wingLost) || this.kind === 'mage')) {
      if (this.kind === 'mage' && this.stunned > 0) this.y = this.homeY - 20 + Math.sin(this.age * 24) * 3;
      return;
    }

    if (this.state === 'shell' || (this.stunned > 0 && this.state === 'active')) this.vx = 0;
    if (this.slide) {
      this.vx = this.slide;
      this.slide *= Math.exp(-dt * 3.5);
      if (Math.abs(this.slide) < 8) this.slide = 0;
    }

    if (this.state === 'rolling') {
      this.spinAngle += (this.vx * 0.045) * dt * 60 * 0.05;
      // Maintain minimum lively horizontal speed when rolling
      const minRoll = 360;
      if (Math.abs(this.vx) < minRoll) this.vx = (Math.sign(this.vx) || this.face || 1) * minRoll;
    }

    const preVx = this.vx;
    const preVy = this.vy;
    const gravityMul = this.state === 'rolling' && !this.spiking ? 0.88 : 1;
    this.vy = Math.min(790, this.vy + 1180 * gravityMul * dt);
    const result = move(this, map, dt);
    this.support = result.floor;

    if (this.state === 'rolling') {
      // Check ceiling collision (Uppercut ball smashing overhead blocks!)
      if (result.ceiling instanceof Tile) {
        this.hitCeilingTile = result.ceiling;
        if (result.ceiling.kind === 'bumper' || result.ceiling.kind === 'spring') {
          this.hitBumperTile = result.ceiling;
          this.vy = Math.max(380, Math.abs(preVy) * 1.05);
          this.vx = (Math.sign(preVx) || this.face) * Math.min(680, Math.abs(preVx) * 1.15);
        } else {
          this.vy = Math.max(190, Math.abs(preVy) * 0.72);
        }
        this.deform(1.28, 0.74);
      }

      // Check floor bounce (Spike slam or spring/bumper)
      if (result.floor instanceof Tile && (result.floor.kind === 'spring' || result.floor.kind === 'bumper')) {
        this.hitBumperTile = result.floor;
        result.floor.bump = 0.22;
        const dir = Math.sign(preVx || this.face) || 1;
        this.face = dir;
        this.vx = dir * Math.min(680, Math.max(495, Math.abs(preVx) * 1.15));
        this.vy = result.floor.kind === 'bumper' ? -480 : -440;
        this.spiking = false;
        this.deform(0.78, 1.28);
      } else if (result.floor && (this.spiking || preVy > 340)) {
        if (this.spiking) this.spikedGround = true;
        this.spiking = false;
        this.vy = -Math.min(430, Math.max(245, preVy * 0.64));
        this.deform(1.38, 0.66);
      }

      // Check wall ricochet
      if (result.wall) {
        if (result.wall instanceof Tile) {
          if (result.wall.kind === 'spring' || result.wall.kind === 'bumper') {
            this.hitBumperTile = result.wall;
            result.wall.bump = 0.22;
            const bounceDir = -Math.sign(preVx || this.face) || 1;
            this.face = bounceDir;
            this.vx = bounceDir * Math.min(680, Math.max(510, Math.abs(preVx) * 1.18));
            if (this.vy > -180) this.vy = -310;
          } else {
            this.hitWallTile = result.wall;
            this.face = -Math.sign(preVx || this.face) || -1;
            this.vx = this.face * Math.abs(preVx);
            this.bounces++;
          }
        } else {
          this.face = -Math.sign(preVx || this.face) || -1;
          this.vx = this.face * Math.abs(preVx);
          this.bounces++;
        }
        this.deform(0.72, 1.32);
      }
    } else if (result.wall) {
      this.slide = 0;
      this.face *= -1;
    }

    if (this.x < 0 || this.x + this.w > map.width) {
      this.x = Math.max(0, Math.min(map.width - this.w, this.x));
      this.face *= -1;
      if (this.state === 'rolling') {
        this.vx = -preVx;
        this.bounces++;
        this.deform(0.72, 1.32);
      }
    }

    if (this.state === 'active' && (this.kind === 'koopa' || this.kind === 'guard' || this.kind === 'miner') && result.floor && !result.wall) {
      const probe = { x: this.face > 0 ? this.x + this.w + 3 : this.x - 5, y: this.y + this.h, w: 2, h: 5 };
      if (!map.colliders(probe).length) this.face *= -1;
    }
    if (this.y > HEIGHT + 45) this.state = 'gone';
  }

  private act(dt: number, heroX: number, speed: number, emit: (shot: EnemyShot) => void) {
    const slowdown = this.chilled > 0 ? 0.28 : 1;
    if (this.kind === 'wing' && !this.wingLost) {
      this.x = this.homeX + Math.sin(this.age * 1.6 * slowdown) * 47;
      this.y = this.homeY + Math.sin(this.age * 3.2 * slowdown) * 22;
      return;
    }
    if (this.kind === 'miner' || this.kind === 'mage') {
      this.nextShot -= dt * slowdown;
      if (this.kind === 'mage') this.y = this.homeY - 20 - Math.sin(this.age * 3.5 * slowdown) * 20;
      if (this.nextShot <= 0 && Math.abs(heroX - this.x) < 470) {
        if (this.kind === 'mage') {
          const offset = this.x >= this.homeX ? -56 : 56;
          this.x = this.homeX + offset;
        }
        const face = Math.sign(heroX - this.x) || 1;
        this.face = face;
        emit({ x: this.center, y: this.y + 7, vx: face * (this.kind === 'mage' ? 190 : 178), vy: this.kind === 'mage' ? 72 : -310, type: this.kind === 'mage' ? 'magic' : 'wrench' });
        this.nextShot = this.kind === 'mage' ? 2.15 : 2.85;
      }
    }
    this.vx = this.face * (this.kind === 'koopa' ? 65 : this.kind === 'guard' ? 43 : 48) * slowdown * speed;
  }

  private ballSprite(): Sprite {
    if (this.flaming) return BALL_SPRITES.fire;
    if (this.frozenShell) return BALL_SPRITES.ice;
    if (this.kind === 'goldball') return BALL_SPRITES.gold;
    if (this.kind === 'koopa') return BALL_SPRITES.koopa;
    if (this.kind === 'mage' || this.kind === 'wing') return BALL_SPRITES.arcane;
    if (this.kind === 'guard' || this.kind === 'miner' || this.kind === 'cannonball') return BALL_SPRITES.iron;
    return BALL_SPRITES.default;
  }

  draw(ctx: CanvasRenderingContext2D, renderer: PixelRenderer, time: number) {
    if (this.state === 'gone' || !this.visible) return;
    const sprite = this.isBall
      ? this.ballSprite()
      : {
          walker: cap[Math.floor(time * 8) % 2],
          koopa,
          plant,
          wing: this.wingLost ? cap[1] : wing,
          miner,
          mage,
          guard,
          cannonball: cannon,
          goldball: BALL_SPRITES.gold,
        }[this.kind];

    ctx.save();
    if (this.kind === 'plant' && this.state === 'active') {
      ctx.beginPath();
      ctx.rect(this.homeX - 14, this.homeY - 10, 55, 42);
      ctx.clip();
    }
    if (this.stunned > 0 || this.chilled > 0) ctx.globalAlpha = 0.72 + Math.sin(time * 28) * 0.2;
    if (this.flaming || this.burn > 0) { ctx.shadowColor = '#ff7b39'; ctx.shadowBlur = 14; }
    else if (this.electrified) { ctx.shadowColor = '#56cfe1'; ctx.shadowBlur = 14; }
    else if (this.magnetic) { ctx.shadowColor = '#c77dff'; ctx.shadowBlur = 14; }
    else if (this.state === 'rolling') { ctx.shadowColor = '#ffe66d'; ctx.shadowBlur = 9; }
    else if (this.state === 'shell') { ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 5; }

    const baseW = this.w + 8;
    const baseH = this.state === 'squashed' ? 9 : this.h + 5;
    const drawW = baseW * this.scaleX;
    const drawH = baseH * this.scaleY;
    const shakeX = this.state === 'shell' && this.shellIdle > 6.2 ? Math.sin(time * 55) * 2.5 : 0;
    const cx = this.center + shakeX;
    const cy = this.y + this.h - drawH / 2;

    if (this.state === 'rolling' || (this.state === 'squashed' && this.toss !== 0)) {
      ctx.translate(cx, cy);
      ctx.rotate(this.spinAngle);
      if (this.hitFlash > 0) renderer.drawWhite(ctx, sprite, -drawW / 2, -drawH / 2, drawW, drawH, false);
      else renderer.draw(ctx, sprite, -drawW / 2, -drawH / 2, drawW, drawH, false);
    } else {
      const dx = cx - drawW / 2;
      const dy = this.y + this.h - drawH;
      if (this.hitFlash > 0) renderer.drawWhite(ctx, sprite, dx, dy, drawW, drawH, this.face < 0);
      else renderer.draw(ctx, sprite, dx, dy, drawW, drawH, this.face < 0);
      // Draw armor glint on armored guard
      if (this.armor > 0 && this.state === 'active') {
        ctx.fillStyle = '#fff5b8';
        ctx.fillRect(Math.round(this.center + this.face * 9 - 2), Math.round(this.y + 4), 4, 14);
      }
    }
    ctx.restore();
  }
}
