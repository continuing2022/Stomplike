import type { ChiptuneAudio } from '../audio/ChiptuneAudio';
import { Camera } from '../engine/Camera';
import { HEIGHT, TILE, WIDTH } from '../engine/GameEngine';
import type { InputManager } from '../engine/InputManager';
import { clamp, move, overlaps, stomped, type Body } from '../engine/Physics';
import { Boss, type BossEvents, type BossHitSource } from '../entities/Boss';
import { Enemy, type EnemyShot } from '../entities/Enemy';
import { Player, type PlayerEvents, type StrikeMode } from '../entities/Player';
import { Projectile } from '../entities/Projectile';
import { ARSENAL_DURATION, EMBLEM_META, pickEmblem, RAPID_DURATION, SupplyPod, WingedEmblem } from '../entities/SupplyPod';
import { drawBackground } from '../graphics/Background';
import { ParticleSystem } from '../graphics/ParticleSystem';
import type { PixelRenderer } from '../graphics/PixelRenderer';
import { CASTLE, COINS, CRYSTAL, FLAG, STAR } from '../graphics/SpriteData';
import { GUARD_COOLDOWN } from '../roguelike/Characters';
import { countTags, MAX_SHIELD, pickPreferredTag, TEMPER_BONUS, type Effect } from '../roguelike/Relics';
import type { RunManager } from '../roguelike/RunManager';
import { TRIAL_META, type Level, type Modifier, type TrialKind } from './LevelGenerator';
import { Footprints } from './Footprints';
import { Tile, TileMap } from './TileMap';

export type FlagGrade = 'clear' | 'great' | 'perfect';
export interface StageResult { grade: FlagGrade; coins: number; kills: number; bestCombo: number; trialDone: boolean }

export interface StageFeedback { audio: ChiptuneAudio; freeze: (seconds: number) => void }
const GOLD = ['#fff1a0', '#ffd05c', '#ffad51'];
const CYAN = ['#ffffff', '#9be8ff', '#56cfe1'];
const NEON = ['#ff5d8f', '#ffe66d', '#72efdd'];

interface Pickup extends Body { kind: 'coin' | 'crystal' | 'crest'; life: number; moving: boolean; value: number; harmful: boolean }

export class Stage {
  readonly particles = new ParticleSystem();
  private redFlash = 0;
  readonly camera = new Camera();
  readonly pickups: Pickup[] = [];
  readonly pods: SupplyPod[] = [];
  readonly emblems: WingedEmblem[] = [];
  readonly player: Player;
  readonly boss?: Boss;
  private readonly bossEvents: BossEvents;
  readonly enemies: Enemy[] = [];
  readonly projectiles: Projectile[] = [];
  private readonly effects = new Set<Effect>();
  private readonly tags;
  private readonly random: () => number;
  private readonly alternateBackground: boolean;
  private charges = 0;
  private siphons = 0;
  private talismans = 0;
  private coinChain = 0;
  private lastCoin = -Infinity;
  private strikeDelay = 0;
  private guardWindow = 0;
  private guardCooldown = 0;
  private brickDelay = 0;
  private heavyBoost = 0;
  private nextShell = 5.5;
  private podMilestones: number[];
  private nextArenaPod = 5.0;
  private lastBossPhase = 1;
  private nextFireRain = 1.1;
  private fireCycle = 0;
  private readonly pendingEmbers: Array<{ x: number; timer: number }> = [];
  private readonly footprints: Footprints;
  readonly map: TileMap;
  readonly world: number;
  readonly modifier: Modifier;
  readonly trial: TrialKind;
  readonly trialTarget: number;
  trialProgress = 0;
  trialDone = false;
  private flagTime = 0;
  private flagY = 0;
  private flagStartY = 0;
  grade: FlagGrade = 'clear';
  kills = 0;
  bestCombo = 0;
  time = 0;
  coins = 0;
  balance: number;
  finished = false;
  private readonly playerEvents: PlayerEvents;

  constructor(readonly level: Level, private readonly input: InputManager, private readonly feedback: StageFeedback, readonly run: RunManager) {
    this.balance = run.coins;
    this.tags = countTags(run.relics);
    this.random = run.random;
    for (const relic of run.relics) relic.hook(this.effects);
    this.map = level.map;
    this.footprints = new Footprints(this.map);
    this.world = level.world;
    this.alternateBackground = level.arena || run.current.kind === 'elite' || run.depth % 2 === 1;
    this.modifier = level.modifier;
    this.trial = level.trial;
    this.trialTarget = TRIAL_META[level.trial].target;
    this.podMilestones = level.arena ? [] : run.current.kind === 'elite' ? [0.14, 0.39, 0.64, 0.84] : [0.16, 0.48, 0.76];
    const character = run.character;
    this.player = new Player(84, 13 * TILE - 30, character.skin, character.trait === 'glide');
    this.player.doubleJump = character.doubleJump;
    this.player.speedScale = character.speed;
    this.player.jumpScale = character.jump;
    this.boss = level.arena ? new Boss(level.world, run.heat) : undefined;
    this.bossEvents = {
      emit: (kind, x, y, vx, vy, hostile) => this.projectiles.push(new Projectile(kind, x, y, vx, vy, 1, hostile)),
      minion: (x, y) => {
        if (this.enemies.filter(enemy => enemy.alive).length < 5) {
          this.enemies.push(new Enemy('walker', x, y, x > this.player.x ? -1 : 1, run.heat));
        }
      },
      cannon: (x, y, face) => this.enemies.push(new Enemy('cannonball', x + face * 46, y, face)),
      slam: (x, y, strength) => {
        this.camera.shake(strength);
        this.camera.kick(0, 8);
        this.feedback.audio.play('impact');
        this.particles.dust(x, y, true);
        this.particles.ring(x, y - 6, 68, '#ff9b7c', 0.25);
        if (this.player.grounded && Math.abs(this.player.center - x) < 114) this.hurt(Math.sign(this.player.center - x));
      },
      clouds: () => {
        for (let i = 0; i < 5; i++) {
          const x = clamp(Math.round(this.player.center / TILE) - 2 + i, 3, 26);
          const y = i === 0 || i === 4 ? 11 : 10;
          if (!this.map.get(x, y)) {
            const tile = this.map.set(x, y, 'cloud');
            if (tile) tile.life = 5;
          }
        }
      },
    };
    this.player.hearts = run.hearts;
    this.player.maxHearts = run.maxHearts;
    this.player.shield = Math.min(MAX_SHIELD, run.shield);
    for (const coin of level.coins) this.pickup(coin.x, coin.y, 'coin', 1);
    for (const crest of level.crests) this.pickup(crest.x, crest.y, 'crest', 8);
    const eliteBoost = run.current.kind === 'elite' ? (this.modifier === 'double-coins' ? 0.45 : 0.25) : 0;
    for (const spawn of level.enemies) {
      this.enemies.push(new Enemy(spawn.kind, spawn.x, spawn.y, spawn.direction, run.heat, this.world, run.depth, eliteBoost));
    }
    this.flagY = level.flag.top + 6;
    this.playerEvents = {
      jump: () => { this.particles.dust(this.player.center, this.player.feet); this.feedback.audio.play('jump'); },
      skid: () => this.particles.dust(this.player.center, this.player.feet, true),
      land: (pound, dive) => this.land(pound, dive),
      skill: () => {},
      strike: mode => this.strike(mode),
      block: tile => this.hitBlock(tile),
      fall: () => this.hurt(0, true),
    };
  }

  pickup(x: number, y: number, kind: Pickup['kind'] = 'coin', value = 1, moving = false, vx = 0, vy = 0, harmful = false) {
    this.pickups.push({ x, y, w: kind === 'coin' ? 16 : 24, h: kind === 'coin' ? 16 : 24, vx, vy, kind, value, moving, harmful, life: moving && kind === 'coin' ? 8 : Infinity });
  }

  private has(effect: Effect) { return this.effects.has(effect); }

  private advanceTrial(kind: TrialKind, value = 1, absolute = false) {
    if (this.boss || this.trialDone || this.trial !== kind) return;
    this.trialProgress = Math.min(this.trialTarget, absolute ? Math.max(this.trialProgress, value) : this.trialProgress + value);
    if (this.trialProgress >= this.trialTarget) {
      this.trialDone = true;
      this.feedback.audio.play('powerup');
      this.particles.ring(this.player.center, this.player.y + 8, 56, '#72efdd', 0.28);
      this.particles.burst(this.player.center, this.player.y - 8, 24, ['#72efdd', '#ffe66d', '#ffffff'], 140, 50, true);
      this.particles.text(this.player.center, this.player.y - 22, this.run.current.kind === 'elite' ? 'TRIAL CLEAR!' : 'RELIC +1!', '#72efdd', true);
    }
  }

  private spawnGoldBall(x: number, y: number, dir: number, autoLaunch = false, vy = -210) {
    const ball = new Enemy('goldball', clamp(x, 8, this.map.width - 32), y, dir);
    this.enemies.push(ball);
    if (autoLaunch) {
      this.imbueBall(ball);
      ball.launch(dir * 470, vy, vy < -260 ? 'up' : 'flat');
    } else {
      ball.vy = -190;
      ball.slide = dir * 95;
    }
    this.particles.burst(ball.center, ball.y + 8, 10, GOLD, 110, 45, true);
    return ball;
  }

  private addBlockCharge(x: number, y: number) {
    if (this.player.star <= 0 && this.has('charge') && ++this.charges % 5 === 0) {
      this.player.star = Math.max(this.player.star, 3.5);
      this.feedback.audio.play('powerup');
      this.particles.ring(x, y, 48, '#fff08e');
      this.particles.text(x, y - 24, 'BUMPER STAR!', '#fff08e', true);
    }
  }

  private triggerBlockSynergy(x: number, y: number, direct = true) {
    if (this.tags.block >= 4) {
      for (let i = 0; i < 4; i++) {
        this.projectiles.push(new Projectile('shard', x, y - 16, (i - 1.5) * 135, -210 - (i % 2) * 70, this.damage(1.2, false, 'block')));
      }
    }
    if (direct) this.addBlockCharge(x, y);
  }

  private spawnPod(arena = false) {
    const cycling = this.random() < (arena ? 0.42 : this.run.current.kind === 'elite' ? 0.48 : 0.34);
    const kind = pickEmblem(this.random, this.player.arsenal, pickPreferredTag(this.tags, this.random));
    if (arena) {
      const fromLeft = this.player.center > WIDTH * 0.5;
      const spawnX = fromLeft ? 44 : WIDTH - 80;
      const baseY = this.world === 2 ? 236 : 252;
      this.pods.push(new SupplyPod(spawnX, baseY, fromLeft ? 1 : -1, kind, cycling, this.random() * Math.PI * 2));
      return;
    }
    const maxSpawnX = Math.max(180, this.level.flag.x - 110);
    const spawnX = clamp(this.camera.x + WIDTH - 14, 160, maxSpawnX);
    const sampleCol = clamp(Math.floor((spawnX - 140) / TILE), 0, this.map.columns - 1);
    let groundY = 13 * TILE;
    for (let row = 6; row <= 13; row++) {
      const tile = this.map.get(sampleCol, row);
      if (tile && tile.kind === 'ground') { groundY = row * TILE; break; }
    }
    const baseY = clamp(groundY - 134, 168, 286);
    this.pods.push(new SupplyPod(spawnX, baseY, -1, kind, cycling, this.random() * Math.PI * 2));
  }

  private breakPod(pod: SupplyPod) {
    if (!pod.alive) return;
    pod.alive = false;
    const meta = EMBLEM_META[pod.kind];
    const cx = pod.center;
    const cy = pod.y + pod.h * 0.5;
    this.feedback.audio.play('capsuleBreak');
    this.feedback.freeze(0.035);
    this.camera.shake(3.5);
    this.particles.ring(cx, cy, 40, meta.color);
    this.particles.burst(cx, cy, 18, [meta.color, '#fff4b8', '#9fb3d9'], 135, 65, true);
    this.particles.debris(cx, cy, ['#eef4ff', '#6c7ba8']);
    this.triggerBlockSynergy(cx, cy);
    if (this.run.character.id === 'leo') this.sprayCoins(cx, cy - 6, 2, 1);
    const drift = clamp((this.player.center - cx) * 0.22, -48, 48);
    this.emblems.push(new WingedEmblem(cx - 13, pod.y, pod.kind, this.map, drift));
  }

  private applyEmblem(emblem: WingedEmblem) {
    const p = this.player;
    const meta = EMBLEM_META[emblem.kind];
    this.feedback.audio.play('weaponGet');
    this.particles.ring(emblem.center, emblem.y + 10, 52, meta.color, 0.26);
    this.particles.burst(emblem.center, emblem.y + 10, 22, [meta.color, meta.core, '#ffffff'], 135, 45, true);
    if (emblem.kind === 'B') {
      const overcharge = p.shield > 0 || p.star > 0;
      p.star = Math.max(p.star, 4.8);
      p.shield = Math.min(MAX_SHIELD, p.shield + 1);
      if (overcharge) {
        for (const shot of this.projectiles) if (shot.hostile) shot.life = 0;
        this.shock(p.center, p.y + 12, this.damage(1.3), true);
      }
      this.particles.text(p.center, p.y - 14, overcharge ? 'MAX BUMPER!' : meta.callout, meta.color, true);
      return;
    }
    if (emblem.kind === 'R') {
      p.rapidTime = RAPID_DURATION;
      // MULTIBALL FEVER: spawn 2 golden pinballs ready to kick!
      this.spawnGoldBall(p.center + p.face * 28, p.y - 8, p.face, false);
      this.spawnGoldBall(p.center - p.face * 26, p.y - 14, -p.face, false);
      if (p.arsenal && p.arsenalTime > 0) {
        p.arsenalLevel = 2;
        p.arsenalTime = p.arsenalMax;
        p.arsenalExtended = 0;
        this.particles.text(p.center, p.y - 14, 'MULTIBALL MAX!', meta.color, true);
      } else {
        this.particles.text(p.center, p.y - 14, meta.callout, meta.color, true);
      }
      return;
    }
    const upgrade = (p.arsenal === emblem.kind && p.arsenalTime > 0) || p.rapidTime > 0;
    p.arsenal = emblem.kind;
    p.arsenalLevel = upgrade ? 2 : 1;
    p.arsenalMax = ARSENAL_DURATION;
    p.arsenalTime = ARSENAL_DURATION;
    p.arsenalExtended = 0;
    // Upgrade any existing rolling balls immediately!
    for (const e of this.enemies) if (e.isBall) this.imbueBall(e);
    this.particles.text(p.center, p.y - 14, upgrade ? meta.name + ' MAX!' : meta.callout, meta.color, true);
  }

  private onBumperHit(tile: Tile, ball?: Enemy) {
    tile.bump = 0.22;
    const cx = tile.x + 16;
    const cy = tile.y + 16;
    this.feedback.audio.play('bumper', ball ? ball.bounces + 1 : 1);
    this.particles.ring(cx, cy, 38, '#ff5d8f', 0.2);
    this.particles.burst(cx, cy, 10, NEON, 125, 30, true);
    this.camera.shake(2.5);
    this.addBlockCharge(cx, cy);
    this.triggerBlockSynergy(cx, cy, false);
    if (ball && tile.cooldown <= 0) {
      tile.cooldown = 0.35;
      ball.maxBounces = Math.min(20, ball.maxBounces + 2);
      if (this.tags.block >= 2 || this.run.character.id === 'leo') this.collect(cx, cy - 14, 3);
      if (this.has('alchemist')) this.sprayCoins(cx, cy - 12, 3, 2, true);
      if (this.has('dice') && this.random() < 0.35) {
        if (this.random() < 0.5) this.collect(cx, cy - 22, 6);
        else this.spawnGoldBall(cx - 10, cy - 20, ball.face, true, -280);
      }
    }
  }

  private hitBlock(tile: Tile, force = false, direct = !force) {
    if (tile.kind === 'bumper') {
      if (tile.bump <= 0) this.onBumperHit(tile);
      return;
    }
    if (tile.kind === 'switch' && tile.bump <= 0 && tile.cooldown <= 0 && this.boss) {
      tile.bump = 0.2;
      tile.cooldown = this.world === 1 ? 7.0 : 4.2;
      if (this.world === 1) this.boss.expose();
      else if (this.world === 0) this.bossEvents.emit('rock', tile.x + 4, tile.y + 36, 0, 140, false);
      this.feedback.audio.play('powerup');
      this.particles.ring(tile.x + 16, tile.y + 16, 44, '#7bd7f7');
      this.particles.burst(tile.x + 16, tile.y + 16, 16, ['#bcfcff', '#7bd7f7'], 120, 40, true);
      return;
    }
    if (tile.kind === 'switch') { this.feedback.audio.play('blockBump'); return; }
    if (!['question', 'brick', 'bomb'].includes(tile.kind) || tile.bump > 0) return;
    const kind = tile.kind;
    tile.bump = 0.2;
    const x = tile.x + 16;
    const y = tile.y + 16;
    const broken = kind === 'bomb' || (kind === 'brick' && (force || this.player.powered || this.has('blast')));
    const steel = this.run.character.id === 'leo';

    // Enemies standing on bumped block get flipped straight into Monster Balls!
    for (const enemy of this.enemies) {
      if (!enemy.alive || Math.abs(enemy.center - x) >= (steel ? 45 : 28) || enemy.y + enemy.h < tile.y - 18 || enemy.y + enemy.h > tile.y + 10) continue;
      if (enemy.kind === 'plant') {
        this.defeat(enemy, 0, this.player.face);
      } else {
        enemy.hideInShell(this.has('ice'));
        enemy.vy = -260;
      }
    }

    if (kind === 'question') {
      // Leo or Block 2+ turns opened question blocks into Pinball Bumpers!
      tile.kind = steel || this.tags.block >= 2 ? 'bumper' : 'used';
      if (tile.loot === 'crystal') this.pickup(tile.x + 4, tile.y - 26, 'crystal', 0, true, 82, -130);
      else this.collect(x, tile.y - 22, tile.loot === 'hidden' ? 10 : 5);
      if (this.has('dice')) {
        const roll = this.random();
        if (roll < 0.34) this.collect(x, tile.y - 38, 6);
        else if (roll < 0.67) this.player.speedBoost = 4;
        else this.spawnGoldBall(x - 11, tile.y - 26, this.player.face, true, -260);
      }
    }
    if (direct && this.tags.block >= 1) this.player.extendArsenal(1.2);
    this.triggerBlockSynergy(x, y - 8, direct);
    if (!broken) { this.feedback.audio.play('blockBump'); return; }

    this.map.remove(tile);
    if (steel && kind === 'brick') this.sprayCoins(x, y - 8, 2, 1);
    if (this.has('alchemist')) this.sprayCoins(x, y - 9, 4, 2, true);
    else this.particles.debris(x, y, ['#f0a27c', '#aa5d59']);

    if (this.tags.block >= 4 && this.random() < 0.3 && kind === 'brick') {
      const bonus = this.map.set(tile.x / TILE, tile.y / TILE, 'bumper');
      if (bonus) { bonus.life = 7; bonus.bump = 0.22; }
    }
    if (this.has('blast') || kind === 'bomb') {
      const radius = kind === 'bomb' ? 290 : 74;
      this.particles.ring(x, y, radius * 0.65, '#ff9b7c', 0.26);
      this.particles.burst(x, y, 24, ['#ff9b7c', '#ffd082', '#ed6387'], 155);
      for (const enemy of this.enemies) {
        if (enemy.alive && Math.hypot(enemy.center - x, enemy.y - y) < radius) this.defeat(enemy, 1, Math.sign(enemy.center - x) || 1);
      }
      if (!force && this.has('blast')) {
        const adjacent = this.map.candidates({ x: tile.x - TILE + 2, y: tile.y - TILE + 2, w: TILE * 3 - 4, h: TILE * 3 - 4 });
        for (const other of adjacent) if (other !== tile && other.kind === 'brick') this.hitBlock(other, true, false);
      }
    }
    this.feedback.audio.play('blockBreak');
    this.feedback.freeze(0.04);
    this.camera.shake(kind === 'bomb' ? 8.5 : 4.2);
  }

  private sprayCoins(x: number, y: number, amount: number, value: number, harmful = false) {
    for (let i = 0; i < amount; i++) {
      this.pickup(x - 8, y, 'coin', value, true, (i - (amount - 1) / 2) * 42, -180 - (i % 4) * 46, harmful);
    }
  }

  private collect(x: number, y: number, value: number) {
    if (this.has('midas')) {
      this.coinChain = this.time - this.lastCoin < 0.85 ? this.coinChain + 1 : 1;
      this.lastCoin = this.time;
      value = Math.round(value * Math.min(1.5, 1 + (this.coinChain - 1) * 0.1));
    }
    this.coins += value;
    this.balance += value;
    this.run.coinTowardsLife += value;
    while (this.run.coinTowardsLife >= 160) {
      this.run.coinTowardsLife -= 160;
      if (this.player.hearts < this.player.maxHearts) {
        this.player.hearts++;
        this.particles.text(this.player.center, this.player.y - 10, '1UP!', '#a8f1bd', true);
      } else if (this.player.shield < MAX_SHIELD) {
        this.player.shield++;
        this.particles.text(this.player.center, this.player.y - 10, '+1 SHIELD', '#8ceaff', true);
      } else {
        this.player.speedBoost = Math.max(this.player.speedBoost, 3.5);
        this.particles.text(this.player.center, this.player.y - 10, 'BOOST!', '#ffe66d', true);
      }
      this.feedback.audio.play('powerup');
    }
    if (this.tags.greed >= 2) this.player.coinBoost = 4;
    if (this.tags.greed >= 4 && this.random() < 0.2) {
      const target = this.nearby(x, y, 480)[0];
      if (target) {
        const dart = new Projectile('dart', x, y, 0, 0, this.damage(1.8, false, 'projectile'));
        dart.target = target;
        this.projectiles.push(dart);
      }
    }
    this.feedback.audio.play('coin');
    this.particles.burst(x, y, 7, GOLD, 65, 35, true);
    this.particles.text(x, y - 8, '+' + value);
  }

  private nearby(x: number, y: number, max: number) {
    const dist = (enemy: Enemy) => Math.hypot(enemy.center - x, enemy.y - y);
    return this.enemies.filter(e => e.alive && e.visible && dist(e) < max).sort((a, b) => dist(a) - dist(b));
  }

  private damage(base: number, expensive = false, category: 'any' | 'stomp' | 'projectile' | 'block' = 'any') {
    const buckBonus = this.run.character.id === 'buck' ? Math.min(0.6, Math.floor(this.balance / 50) * 0.1) : 0;
    const crownBonus = this.has('crown') ? Math.min(0.8, Math.floor(this.balance / 100) * 0.2) : 0;
    const temperBonus = this.run.temper * TEMPER_BONUS;
    const blockBonus = this.tags.block >= 4 ? 0.22 : this.tags.block >= 2 ? 0.1 : 0;
    const catBonus = category === 'stomp'
      ? (this.tags.stomp >= 4 ? 0.3 : this.tags.stomp >= 2 ? 0.15 : 0)
      : category === 'projectile'
        ? (this.tags.projectile >= 4 ? 0.35 : this.tags.projectile >= 2 ? 0.18 : 0)
        : 0;
    let value = base * (1 + buckBonus + crownBonus + temperBonus + blockBonus + catBonus);
    if (expensive && this.has('heavy')) {
      if (this.heavyBoost > 0) value *= 1.45;
      else if (this.balance >= 4) {
        this.balance -= 4;
        this.heavyBoost = 0.35;
        value *= 1.45;
      }
    }
    return value;
  }

  private imbueBall(ball: Enemy) {
    const p = this.player;
    const arsenal = p.arsenalTime > 0 ? p.arsenal : undefined;
    ball.maxBounces = 9 + (this.tags.projectile >= 2 ? 4 : 0) + (this.has('billiards') ? 4 : 0);
    ball.flaming = ball.flaming || this.has('fire') || this.has('billiards') || this.has('lava') || arsenal === 'F';
    ball.frozenShell = ball.frozenShell || this.has('ice') || this.run.character.id === 'ji';
    ball.electrified = ball.electrified || arsenal === 'L' || this.has('thunder');
    ball.magnetic = ball.magnetic || arsenal === 'M' || this.has('gravity');
  }

  private launchMonsterBall(ball: Enemy, dir: number, mode: StrikeMode) {
    const p = this.player;
    const direction = dir || p.face || 1;
    this.imbueBall(ball);
    if (this.has('insoles')) p.speedBoost = 3;
    if (this.has('heavy') && this.balance >= 4 && this.heavyBoost <= 0) {
      this.balance -= 4;
      this.heavyBoost = 0.5;
      this.particles.burst(ball.center, ball.y + 8, 10, GOLD, 120, 40, true);
    }

    const baseSpeed = (this.run.character.id === 'pip' ? 565 : 495)
      * (this.tags.projectile >= 2 ? 1.22 : 1)
      * (this.input.held('run') ? 1.15 : 1)
      * (p.rapidTime > 0 ? 1.16 : 1)
      * (p.arsenal === 'L' && p.arsenalTime > 0 ? 1.24 : 1);

    if (mode === 'up') {
      ball.launch(direction * baseSpeed * 0.72, -595, 'up');
      this.particles.ring(ball.center, ball.y + 8, 36, '#82cffa', 0.2);
      this.particles.text(ball.center, ball.y - 10, '挑射！', '#82cffa');
      this.feedback.audio.play('uppercut');
      this.camera.kick(-direction * 4, -6);
    } else if (mode === 'spike') {
      ball.launch(direction * baseSpeed * 0.95, 650, 'spike');
      this.particles.ring(ball.center, ball.y + 8, 44, '#ff8b94', 0.22);
      this.particles.text(ball.center, ball.y - 10, '暴扣！', '#ff8b94', true);
      this.feedback.audio.play('spike');
      this.camera.kick(0, 9);
    } else {
      ball.launch(direction * baseSpeed, -52, 'flat');
      this.particles.ring(ball.center, ball.y + 8, 34, '#ffe66d', 0.18);
      this.feedback.audio.play('kick');
      this.camera.kick(-direction * 6, 2);
    }
    this.particles.burst(ball.center, ball.y + 8, 12, ball.flaming ? ['#ff924c', '#fff3b0'] : ball.frozenShell ? CYAN : GOLD, 135, 45, true);
  }

  private strike(mode: StrikeMode) {
    const p = this.player;
    if (this.strikeDelay > 0) return;
    this.input.consumeSkill();
    const haste = (p.rapidTime > 0 ? 1.45 : 1) * (p.coinBoost > 0 ? 1.15 : 1);
    this.strikeDelay = 0.24 / haste;

    p.lunge(mode);
    const angle = mode === 'up' ? -0.78 : mode === 'spike' ? 0.85 : 0;
    const slashColor = p.arsenal && p.arsenalTime > 0 ? EMBLEM_META[p.arsenal].color : mode === 'up' ? '#82cffa' : mode === 'spike' ? '#ff8b94' : '#fff3b0';
    this.particles.slash(p.center + p.face * 18, p.y + p.h * 0.45, p.face, angle, slashColor, this.tags.projectile >= 2 ? 32 : 25);

    const reachW = this.tags.projectile >= 2 ? 72 : 58;
    const strikeBox = {
      x: p.face > 0 ? p.x - 10 : p.x + p.w - reachW + 10,
      y: mode === 'up' ? p.y - 22 : mode === 'spike' ? p.y : p.y - 8,
      w: reachW,
      h: p.h + 22,
    };

    // 1. Smash pods in melee range
    for (const pod of this.pods) {
      if (pod.alive && overlaps(strikeBox, pod)) this.breakPod(pod);
    }

    // 2. Hit overhead / front blocks on uppercut or spike
    if (mode === 'up' || mode === 'spike') {
      for (const tile of this.map.candidates(strikeBox)) {
        if (['question', 'brick', 'bomb', 'switch', 'bumper'].includes(tile.kind)) {
          this.hitBlock(tile, mode === 'spike', true);
        }
      }
    }

    // 3. Launch Monster Balls OR Roundhouse-curl active enemies!
    let launchedAny = false;
    let curledAny = false;
    for (const e of this.enemies) {
      if (!e.alive || !e.visible || e.kind === 'plant' || !overlaps(strikeBox, e)) continue;
      if (e.isBall) {
        this.launchMonsterBall(e, p.face, mode);
        launchedAny = true;
      } else if (e.state === 'active') {
        if (e.armor > 0 && !this.has('heavy') && mode !== 'spike') {
          e.armor = 0;
          e.stunned = 1.0;
          e.hitFlash = 0.1;
          e.slide = p.face * 210;
          e.deform(1.32, 0.72);
          this.particles.ring(e.center, e.y + 10, 32, '#fff5b8');
          this.particles.text(e.center, e.y - 10, '破防！', '#ffe66d');
          this.feedback.audio.play('blockBump');
          curledAny = true;
        } else {
          e.hideInShell(this.has('ice') || this.run.character.id === 'ji');
          if (mode === 'spike' || this.tags.projectile >= 2 || (p.arsenal && p.arsenalTime > 0)) {
            this.launchMonsterBall(e, p.face, mode);
            launchedAny = true;
          } else {
            e.vy = mode === 'up' ? -290 : -125;
            e.slide = p.face * 175;
            this.particles.ring(e.center, e.y + 10, 28, '#ffffff');
            this.feedback.audio.play('stomp', 1);
            curledAny = true;
          }
        }
      }
    }

    if (launchedAny) {
      this.feedback.freeze(mode === 'spike' ? 0.065 : 0.05);
      if (mode === 'spike' && !p.grounded) p.bounce(this.input.held('jump'), 0.92);
    } else if (curledAny) {
      this.feedback.freeze(0.038);
      this.camera.kick(-p.face * 4, 2);
    } else {
      this.feedback.audio.play('jump');
    }

    // 4. Frost Curling Shot (Ji or Ice Emblem)
    if (this.run.character.trait === 'frost' || this.has('ice')) {
      const vy = mode === 'up' ? -275 : mode === 'spike' ? 220 : -95;
      this.fire('ice', p.center + p.face * 14 - 7, p.y + 10, p.face, vy, this.damage(1.0, false, 'projectile'));
    } else if (p.arsenal === 'S' && p.arsenalTime > 0 && !launchedAny) {
      for (const a of [-0.24, 0, 0.24]) {
        const shot = new Projectile('spread', p.center + p.face * 14 - 7, p.y + 10, p.face * Math.cos(a) * 450, Math.sin(a) * 450, this.damage(0.85, false, 'projectile'), false, 1);
        this.projectiles.push(shot);
      }
    }

    // 5. Portable Pinball Bumper deployment while airborne
    if (!p.grounded && this.has('portable') && this.brickDelay <= 0 && !launchedAny) {
      const bx = clamp(Math.floor((p.center + p.face * 56) / TILE), 1, this.map.columns - 2);
      const by = clamp(Math.floor(p.y / TILE), 4, 12);
      if (!this.map.get(bx, by)) {
        const bumper = this.map.set(bx, by, 'bumper');
        if (bumper) {
          bumper.life = 6;
          bumper.bump = 0.2;
          this.brickDelay = 1.2;
          this.feedback.audio.play('bumper', 1);
        }
      }
    }
  }

  private fire(type: 'fire' | 'ice', x: number, y: number, face: number, vy = -95, power = 1) {
    const bounces = (this.tags.projectile >= 4 ? 2 : 1) + Number(type === 'ice' && this.run.character.trait === 'frost');
    const shot = new Projectile(type, x, y, face * 430, vy, power, false, bounces);
    const sparks = type === 'ice' ? CYAN : ['#ffd684', '#ff8f69'];
    shot.onWall = body => this.particles.burst(body.x, body.y, 5, sparks);
    this.projectiles.push(shot);
  }

  private shock(x: number, y: number, power: number, curlEnemies = false) {
    const wide = this.tags.stomp >= 4 || this.has('pound');
    const radius = wide ? 175 : 118;
    this.particles.ring(x, y, radius * 0.72, '#ff9f8a', 0.24);
    for (const face of [-1, 1]) this.projectiles.push(new Projectile('wave', x, y, face * 395, 0, power));
    for (const e of this.nearby(x, y, radius)) {
      if (e.kind === 'plant') {
        this.defeat(e, 0, Math.sign(e.center - x) || 1);
      } else if (curlEnemies && e.state === 'active') {
        e.hideInShell(this.has('ice'));
        e.vy = -310;
      } else {
        e.stunned = Math.max(e.stunned, 0.95);
        e.vy = -245;
      }
    }
    this.camera.shake(5.5);
  }

  private lava(x: number, y: number) {
    for (const face of [-1, 1]) {
      this.fire('fire', x, y, face, -135, this.damage(1.15, false, 'projectile'));
      this.fire('fire', x, y - 4, face, -265, this.damage(1.15, false, 'projectile'));
    }
    for (const e of this.enemies) {
      if (e.isBall && Math.hypot(e.center - x, e.y - y) < 160) e.flaming = true;
    }
  }

  private land(pound: boolean, dive = false) {
    const p = this.player;
    this.particles.dust(p.center, p.feet, pound);
    if (!pound || !p.support) return;

    const centerTile = this.map.get(Math.floor(p.center / TILE), Math.round(p.feet / TILE));
    const floor = p.support instanceof Tile && centerTile?.y === p.feet ? centerTile : p.support;
    const id = this.run.character.id;
    const reach = (id === 'pip' ? 2 : 3) + (this.has('pound') ? 2 : 0) + Math.floor(this.tags.stomp / 2);
    const element = id === 'ji' || this.has('ice') ? 'ice' : this.has('fire') || this.has('lava') ? 'fire' : 'earth';
    const hit = new Set<Enemy | Boss>();

    // Slam pops nearby enemies into airborne Monster Balls ready to kick or spike!
    const harvest = this.footprints.impact(floor, reach, element, id === 'buck' || this.tags.greed >= 2, (surface, dir) => {
      const box = { x: surface.x - 4, y: surface.y - 18, w: surface.w + 8, h: 20 };
      for (const enemy of this.enemies) {
        if (!enemy.alive || !enemy.visible || hit.has(enemy) || !overlaps(enemy, box)) continue;
        hit.add(enemy);
        if (enemy.kind === 'plant') {
          this.defeat(enemy, 0, dir || p.face);
          continue;
        }
        if (enemy.isBall) {
          this.launchMonsterBall(enemy, dir || p.face, dive ? 'flat' : 'up');
          continue;
        }
        enemy.hideInShell(element === 'ice');
        enemy.vy = -310;
        if (element === 'ice') enemy.slide = (dir || p.face) * 240;
        if (element === 'fire') enemy.flaming = true;
      }
      if (this.boss && !hit.has(this.boss) && overlaps(this.boss, box)) {
        hit.add(this.boss);
        if (this.hitBoss(this.damage(1.8, false, 'stomp'), this.boss.center, surface.y, 'stomp')) this.feedback.freeze(0.08);
      }
    });

    if (harvest) this.sprayCoins(p.center, floor.y - 12, 5, 1);
    if (floor instanceof Tile) {
      const wasBrick = floor.kind === 'brick';
      this.hitBlock(floor, true, true);
      if (wasBrick && (id === 'leo' || this.tags.block >= 2) && !this.map.get(floor.x / TILE, floor.y / TILE)) {
        this.map.ledge(floor.x, floor.y, floor.w, '#f4be83');
      }
    }
    if (this.has('portable')) {
      const bx = clamp(Math.floor((p.center + p.face * 64) / TILE), 1, this.map.columns - 2);
      const by = clamp(Math.floor((p.feet - TILE) / TILE), 4, 12);
      if (!this.map.get(bx, by)) {
        const bumper = this.map.set(bx, by, 'bumper');
        if (bumper) { bumper.life = 6; bumper.bump = 0.22; }
      }
    } else if (this.tags.block >= 2) {
      this.map.ledge(p.center + p.face * 42 - 18, p.feet - 30, 36, '#f4be83');
    }
    if (id === 'taro' && this.guardCooldown <= 0) { this.guardWindow = 0.32; this.guardCooldown = GUARD_COOLDOWN; }
    if (this.tags.stomp >= 2 || this.has('pound')) this.shock(p.center, p.feet - 14, this.damage(1.4, false, 'stomp'), true);
    if (this.has('lava')) this.lava(p.center, p.feet - 20);
    p.compression = 0.14;
    this.particles.ring(p.center, p.feet - 4, 52, '#fff0ce', 0.22);
    this.camera.kick(dive ? p.face * 4 : 0, 9);
    this.feedback.audio.play('impact');
    this.feedback.freeze(0.065);
  }

  private stompEffects(x: number, y: number) {
    const p = this.player;
    this.advanceTrial('combo3', this.bestCombo, true);
    if (p.combo === 3 || p.combo === 4) this.advanceTrial('combo4', 1);
    if (this.tags.stomp >= 1) p.extendArsenal(1.6);
    if (this.has('thunder')) {
      const enemies = this.nearby(x, y, 230).filter(e => Math.abs(e.center - x) > 10 && e.state === 'active').slice(0, 2);
      for (const e of enemies) {
        const bolt = new Projectile('lightning', e.center, e.y + 9, 0, 0, 0);
        bolt.line = { x, y };
        this.projectiles.push(bolt);
        e.hideInShell(false);
        e.electrified = true;
      }
    }
    if (this.has('gravity')) {
      for (const e of this.nearby(x, y, 120)) {
        const offset = Math.sign(x - e.center) * 32;
        if (!this.map.colliders({ ...e, x: e.x + offset }).some(tile => overlaps({ ...e, x: e.x + offset }, tile))) e.x += offset;
      }
    }
    if (this.has('insoles')) p.speedBoost = 3;
    if (this.has('siphon') && p.combo % 3 === 0 && this.siphons < 2 && p.shield < MAX_SHIELD) {
      this.siphons++;
      p.shield = Math.min(MAX_SHIELD, p.shield + 1);
      this.particles.text(p.center, p.y - 14, '+1 SHIELD', '#8ceaff', true);
    }
    if (this.tags.stomp >= 4 && p.combo % 3 === 0) {
      this.shock(x, y, this.damage(1.1, false, 'stomp'), true);
      if (p.doubleJump && !p.extraJump) p.extraJump = true;
      else p.bonusJump = true;
      this.particles.text(p.center, p.y - 16, 'AIR JUMP!', '#f89198', true);
    }
    if (this.has('lava')) this.lava(x, y);
    if (this.has('windfall') && p.combo % 2 === 0) this.sprayCoins(x, y - 14, 10, 1);
  }

  protected hurt(direction: number, fall = false) {
    const p = this.player;
    if (!fall && (p.invulnerable > 0 || p.star > 0)) return;
    if (!fall && p.grounded && this.guardWindow > 0) {
      this.guardWindow = 0;
      p.invulnerable = 0.65;
      // Taro's Goalie Counter: turns all nearby enemies into Monster Balls!
      for (const enemy of this.nearby(p.center, p.y, 135)) {
        if (enemy.kind !== 'plant') {
          enemy.hideInShell(false);
          enemy.vy = -240;
          enemy.slide = (Math.sign(enemy.center - p.center) || p.face) * 160;
        }
      }
      this.particles.ring(p.center, p.y + 12, 75, this.run.character.accent, 0.25);
      this.particles.burst(p.center, p.y + 12, 20, [this.run.character.accent, '#fff4d4'], 135, 32, true);
      this.particles.text(p.center, p.y - 14, '门将震球！', this.run.character.accent, true);
      this.feedback.audio.play('bumper', 4);
      this.feedback.freeze(0.055);
      this.camera.kick(0, 6);
      return;
    }
    if (fall && this.run.parachutes > 0) {
      this.run.parachutes--;
      this.particles.text(p.center, p.y - 45, 'SAFE!', '#a4f3dd', true);
      return;
    }
    if (!fall && this.has('talisman') && this.balance >= 40 && this.talismans < 2) {
      this.talismans++;
      this.balance -= 40;
      p.invulnerable = 1.5;
      this.spawnGoldBall(p.center + 20, p.y, 1, true, -180);
      this.spawnGoldBall(p.center - 20, p.y, -1, true, -180);
      this.sprayCoins(p.center, p.y, 5, 2);
      this.feedback.audio.play('bumper', 5);
      return;
    }
    if (p.shield) {
      p.shield--;
      if (fall) this.particles.text(p.center, p.y - 45, 'SHIELD!', '#8ceaff', true);
    } else if (!fall && p.powered) p.setPower(false, this.map);
    else p.hearts--;
    if (!fall && this.modifier === 'double-coins' && this.balance > 0) {
      const lost = Math.min(12, this.balance);
      this.balance -= lost;
      this.particles.text(p.center, p.y - 18, '−' + lost + 'G', '#ff9b7c');
    }
    if (p.arsenalTime > 0) p.arsenalTime = Math.max(1.5, p.arsenalTime - 2.5);
    p.invulnerable = 1.5;
    p.hurtTime = 0.28;
    p.combo = 0;
    if (!fall) { p.vx = direction * 215; p.vy = -300; }
    this.redFlash = 0.22;
    this.feedback.audio.play('hurt');
    this.feedback.freeze(0.045);
    this.camera.shake(fall ? 4 : 7.5);
  }

  get result(): StageResult {
    return { grade: this.grade, coins: this.coins, kills: this.kills, bestCombo: this.bestCombo, trialDone: this.trialDone };
  }

  get guardStatus() {
    if (this.run.character.trait !== 'guard') return undefined;
    if (this.guardWindow > 0) return '格挡中';
    if (this.guardCooldown > 0) return `格挡 ${(Math.ceil(this.guardCooldown * 10) / 10).toFixed(1)}s`;
    return '格挡就绪';
  }

  private defeat(enemy: Enemy, ballChain = 0, knockDir = 1) {
    if (!enemy.alive) return;
    enemy.face = knockDir;
    enemy.squash();
    if (ballChain > 0) enemy.toss = -285;
    this.kills++;
    this.advanceTrial('slayer8', this.kills, true);
    if (enemy.kind === 'wing' || enemy.kind === 'mage') this.advanceTrial('aerial', 1);
    if (ballChain > 0) {
      this.advanceTrial('shell3', 1);
      this.advanceTrial('shell4', 1);
    }
    const greedBonus = this.tags.greed >= 2 && ballChain > 0 ? 3 : 0;
    const bounty = this.modifier === 'double-coins' ? 2 : 1;
    const reward = (4 + ballChain * 2.5 + greedBonus) * (this.has('midas') ? 1.4 : 1) * bounty;
    this.pickup(enemy.center - 8, enemy.y - 12, 'coin', Math.ceil(reward), true, ballChain ? knockDir * 56 : 0, -155);
    this.particles.burst(enemy.center, enemy.y + 8, 12, GOLD, 125, 110, true);
    if (ballChain >= 3) {
      this.particles.text(enemy.center, enemy.y - 14, ballChain >= 5 ? 'CLEAR!! x' + ballChain : 'STRIKE! x' + ballChain, '#ffe66d', true);
    } else if (ballChain > 1) {
      this.particles.text(enemy.center, enemy.y - 10, 'x' + ballChain + '!', '#fff1a0', true);
    }

    // Siphon Shield on 3-kill ball chain
    if (this.has('siphon') && ballChain === 3 && this.siphons < 2 && this.player.shield < MAX_SHIELD) {
      this.siphons++;
      this.player.shield = Math.min(MAX_SHIELD, this.player.shield + 1);
      this.particles.text(this.player.center, this.player.y - 14, '+1 SHIELD', '#8ceaff', true);
    }
    // Windfall on double ball kills
    if (this.has('windfall') && ballChain > 0 && ballChain % 2 === 0) {
      this.sprayCoins(enemy.center, enemy.y - 14, 10, 1);
    }
    // Greed 4-set JACKPOT on every 3rd ball chain kill!
    if (this.tags.greed >= 4 && ballChain > 0 && ballChain % 3 === 0) {
      this.particles.ring(enemy.center, enemy.y, 64, '#ffdc7e', 0.28);
      this.particles.text(enemy.center, enemy.y - 28, 'JACKPOT!!', '#ffdc7e', true);
      this.sprayCoins(enemy.center, enemy.y - 16, 8, 2, true);
      this.feedback.audio.play('powerup');
    }
    // Pocket Bomb Brick
    if (this.has('demolition') && ballChain > 0 && this.random() < 0.45) {
      const x = clamp(Math.floor(enemy.center / TILE), 1, this.map.columns - 2);
      const y = clamp(Math.floor(enemy.y / TILE) - 1, 5, 11);
      if (!this.map.get(x, y)) {
        const bomb = this.map.set(x, y, 'bomb');
        if (bomb) bomb.life = 8;
      }
    }
  }

  private emit(shot: EnemyShot) {
    this.projectiles.push(new Projectile(shot.type, shot.x, shot.y, shot.vx, shot.vy, 1, true));
  }

  private splitBall(ball: Enemy) {
    const canSplit = (this.player.arsenal === 'S' && this.player.arsenalTime > 0) || this.has('twin') || this.tags.projectile >= 4;
    if (!canSplit || ball.split || this.enemies.filter(e => e.state === 'rolling').length >= 7) return;
    ball.split = true;
    const count = this.player.arsenal === 'S' && this.player.arsenalLevel === 2 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const dir = i === 0 ? -(Math.sign(ball.vx) || 1) : (Math.sign(ball.vx) || 1);
      this.spawnGoldBall(ball.center - 11, ball.y - 6, dir, true, -260 - i * 90);
    }
    this.particles.ring(ball.center, ball.y + 8, 36, '#ff6b6b');
  }

  private orbitTick() {
    const orbs = this.player.orbitPositions();
    if (!orbs.length) return;
    for (const orb of orbs) {
      const box = { x: orb.x - 9, y: orb.y - 9, w: 18, h: 18 };
      for (const shot of this.projectiles) {
        if (shot.hostile && shot.life > 0 && shot.type !== 'rock' && overlaps(box, shot)) {
          shot.life = 0;
          this.particles.burst(shot.x, shot.y, 6, ['#ff924c', '#fff3b0']);
        }
      }
      for (const e of this.enemies) {
        if (!e.alive || !e.visible || e.orbitCooldown > 0 || !overlaps(box, e)) continue;
        e.orbitCooldown = 0.45;
        if (e.state === 'active' && e.kind !== 'plant') {
          e.hideInShell(false);
          e.flaming = true;
          this.particles.burst(orb.x, orb.y, 8, ['#ff924c', '#fff3b0']);
        } else if (e.kind === 'plant') {
          this.defeat(e, 0, this.player.face);
        }
      }
      if (this.boss && this.boss.vulnerable && this.boss.orbitCooldown <= 0 && overlaps(box, this.boss)) {
        this.hitBoss(this.damage(0.6, false, 'projectile'), orb.x, orb.y, 'orbit');
      }
    }
  }

  private podTick(dt: number) {
    const p = this.player;
    if (!this.level.arena) {
      const progress = p.center / this.level.flag.x;
      if (this.podMilestones.length && progress >= this.podMilestones[0]) {
        this.podMilestones.shift();
        this.spawnPod(false);
      }
    } else if (this.boss && !this.boss.dead) {
      if (this.time >= this.nextArenaPod && this.pods.length < 2) {
        this.nextArenaPod = this.time + 12.5;
        this.spawnPod(true);
      }
      if (this.boss.phase > this.lastBossPhase) {
        this.lastBossPhase = this.boss.phase;
        this.spawnPod(true);
      }
    }

    for (const pod of this.pods) {
      pod.tick(dt, this.camera.x, Boolean(this.level.arena));
      if (!pod.alive) continue;
      if (Math.floor(pod.age * 60) % 5 === 0) {
        const tailX = pod.vx < 0 ? pod.x + pod.w : pod.x;
        this.particles.burst(tailX, pod.y + pod.h * 0.5, 1, [EMBLEM_META[pod.kind].color, '#fff3b0'], 32, 0);
      }
      for (const ball of this.enemies) {
        if (ball.state === 'rolling' && overlaps(ball, pod)) {
          this.advanceTrial('shell3', 1);
          this.breakPod(pod);
          break;
        }
      }
      if (!pod.alive || p.recover > 0 || p.hearts <= 0) continue;
      if (stomped(p, p.previousFeet, pod, p.falling)) {
        p.combo++;
        this.bestCombo = Math.max(this.bestCombo, p.combo);
        p.y = Math.min(p.y, pod.y - p.h);
        p.bounce(this.input.held('jump'), this.tags.stomp >= 2 ? 1.15 : 1);
        this.stompEffects(pod.center, pod.y);
        this.feedback.audio.play('stomp', p.combo);
        if (p.combo > 1) this.particles.text(p.center, p.y - 7, 'x' + p.combo + '!');
        this.breakPod(pod);
      } else if (overlaps(p, pod) && (p.vy < 0 || p.star > 0 || p.pounding)) {
        if (p.vy < 0 && !p.star) p.vy = Math.max(p.vy, -60);
        this.breakPod(pod);
      }
    }
    for (let i = this.pods.length - 1; i >= 0; i--) if (!this.pods[i].alive) this.pods.splice(i, 1);

    const magnet = Math.max(92, this.run.character.magnet * 1.6, this.tags.greed >= 2 ? 130 : 0);
    for (const emblem of this.emblems) {
      emblem.tick(dt, this.map, p.center, p.y + p.h * 0.5, p.recover > 0 ? 0 : magnet);
      if (emblem.life > 0 && emblem.ready && !p.recover && overlaps(emblem, p)) {
        emblem.life = 0;
        this.applyEmblem(emblem);
      }
    }
    for (let i = this.emblems.length - 1; i >= 0; i--) if (this.emblems[i].life <= 0) this.emblems.splice(i, 1);
  }

  private projectileTick(dt: number) {
    const p = this.player;
    for (const shot of this.projectiles) {
      shot.tick(dt, this.map);
      if (shot.life <= 0 || shot.type === 'lightning') continue;
      if (!shot.hostile && this.boss && this.boss.world === 0 && shot.type === 'rock' && this.boss.vulnerable && overlaps(shot, this.boss)) {
        this.boss.expose();
        this.hitBoss(this.damage(1.8, false, 'block'), shot.x, shot.y, 'ball');
        shot.life = 0;
        continue;
      }
      if (shot.hostile) {
        // Rolling balls smash hostile enemy projectiles out of the air!
        if (this.enemies.some(b => b.state === 'rolling' && overlaps(b, shot))) {
          shot.life = 0;
          this.particles.burst(shot.x, shot.y, 6, GOLD);
          continue;
        }
        if (!p.recover && overlaps(shot, p)) { this.hurt(Math.sign(p.center - shot.x)); shot.life = 0; }
        continue;
      }
      for (const pod of this.pods) {
        if (pod.alive && overlaps(shot, pod)) {
          this.breakPod(pod);
          if (!shot.pierce) { shot.life = 0; break; }
        }
      }
      if (shot.life <= 0) continue;

      if (this.boss && this.boss.vulnerable && !shot.hit.has(this.boss) && overlaps(shot, this.boss)) {
        shot.hit.add(this.boss);
        this.hitBoss(shot.damage * 0.7, shot.x, shot.y, 'shot');
        if (!shot.pierce) { shot.life = 0; continue; }
      }
      if ((shot.type === 'fire' || shot.type === 'ice') && Math.floor(shot.age * 60) % 3 === 0) {
        this.particles.burst(shot.x + shot.w * 0.5, shot.y + shot.h * 0.5, 1, shot.type === 'ice' ? CYAN : ['#fdb26d', '#ff7b47'], 38, 35);
      }
      for (const e of this.enemies) {
        if (!e.alive || !e.visible || shot.hit.has(e) || !overlaps(shot, e)) continue;
        if (e.isBall) {
          if (shot.type === 'fire') {
            e.flaming = true;
            if (e.state === 'shell') this.launchMonsterBall(e, Math.sign(shot.vx) || 1, 'flat');
            shot.hit.add(e);
            if (!shot.pierce) { shot.life = 0; break; }
          }
          continue;
        }
        if (shot.type === 'ice' && e.kind !== 'plant') {
          e.hideInShell(true);
          e.slide = (Math.sign(shot.vx) || p.face) * 235;
          this.particles.burst(e.center, e.y + 8, 8, CYAN);
        } else if (shot.type === 'dart' || shot.type === 'shard') {
          this.defeat(e, 1, Math.sign(shot.vx) || 1);
        } else {
          if (e.kind === 'plant') this.defeat(e, 0, Math.sign(shot.vx) || 1);
          else {
            e.hideInShell(false);
            if (shot.type === 'fire') e.flaming = true;
          }
        }
        shot.hit.add(e);
        if (!shot.pierce) {
          if (shot.bounces > 0) { shot.bounces--; shot.vx *= -1; shot.vy = -220; }
          else shot.life = 0;
          break;
        }
      }
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) if (this.projectiles[i].life <= 0) this.projectiles.splice(i, 1);
  }

  private enemyTick(dt: number) {
    const p = this.player;
    const modSpeed = this.modifier === 'double-coins' ? 1.35 : this.modifier === 'low-gravity' ? 1.18 : 1;
    const speed = modSpeed * (1 + this.world * 0.06 + this.run.heat * 0.08);

    for (const enemy of this.enemies) {
      if (enemy.state !== 'rolling' && Math.abs(enemy.center - p.center) > WIDTH * 1.15) continue;

      // Neve's Glide Wind Control: gently floats nearby balls along with her!
      if (p.isGliding && enemy.state === 'shell' && Math.hypot(enemy.center - p.center, enemy.y - p.feet) < 125) {
        enemy.x += (p.center + p.face * 26 - enemy.center) * Math.min(1, dt * 8);
        enemy.y += (p.feet + 4 - enemy.y) * Math.min(1, dt * 8);
        enemy.vy = 0;
      }

      if (enemy.homing && enemy.state === 'rolling') {
        const target = this.nearby(enemy.center, enemy.y, 280).find(e => e !== enemy && e.state === 'active');
        if (target && Math.abs(target.y - enemy.y) < 48 && enemy.stateTime === 0) {
          enemy.vx = (Math.sign(target.center - enemy.center) || enemy.face) * Math.abs(enemy.vx);
        }
      }

      const priorBounces = enemy.bounces;
      enemy.tick(dt, this.map, p.center, speed, shot => this.emit(shot));
      if (!enemy.alive || !enemy.visible) continue;

      const imprint = this.footprints.markAt(enemy.support);
      if (imprint?.element === 'fire' && enemy.isBall) enemy.flaming = true;
      else if (imprint?.element === 'ice' && enemy.state === 'active' && !enemy.slide) {
        enemy.hideInShell(true);
        enemy.slide = enemy.face * 200;
      }

      // Rolling Monster Ball Physics & Effects
      if (enemy.state === 'rolling') {
        if (enemy.bounces >= enemy.maxBounces) {
          this.particles.burst(enemy.center, enemy.y + 8, 12, GOLD, 120, 60, true);
          enemy.state = 'gone';
          continue;
        }
        if (Math.floor(enemy.age * 60) % 2 === 0) {
          const trailColor = enemy.flaming ? '#ff7b39' : enemy.electrified ? '#56cfe1' : enemy.magnetic ? '#c77dff' : enemy.frozenShell ? '#9be8ff' : '#ffe66d';
          this.particles.streak(enemy.center, enemy.y + enemy.h * 0.5, enemy.vx, enemy.vy, trailColor);
        }

        // Spike Ground Meteor Shockwave!
        if (enemy.spikedGround) {
          this.shock(enemy.center, enemy.y + enemy.h - 6, this.damage(1.65, false, 'stomp'), true);
          if (this.tags.stomp >= 4) {
            this.shock(enemy.center, enemy.y + enemy.h - 6, this.damage(1.1, false, 'stomp'), true);
          }
          if (enemy.flaming && (this.player.arsenal === 'F' || this.has('lava'))) this.lava(enemy.center, enemy.y);
          this.feedback.audio.play('impact');
          this.camera.kick(0, 8);
        }

        // Bumper Bounce
        if (enemy.hitBumperTile) this.onBumperHit(enemy.hitBumperTile, enemy);

        // Ceiling / Wall Block Smash!
        const smashPower = enemy.flaming || enemy.electrified || this.has('wrecking') || this.has('blast') || Math.abs(enemy.vx) >= 530;
        if (enemy.hitCeilingTile && enemy.hitCeilingTile !== enemy.hitBumperTile) {
          this.hitBlock(enemy.hitCeilingTile, smashPower, false);
        }
        if (enemy.hitWallTile) {
          const wallKind = enemy.hitWallTile.kind;
          if (['question', 'brick', 'bomb', 'switch'].includes(wallKind)) {
            this.hitBlock(enemy.hitWallTile, smashPower, false);
            if (smashPower && (wallKind === 'brick' || wallKind === 'bomb')) {
              // Ball blasts straight through smashed bricks without losing momentum!
              enemy.face = -enemy.face;
              enemy.vx = -enemy.vx;
              enemy.bounces = Math.max(0, enemy.bounces - 1);
            }
          }
        }
        if (enemy.bounces > priorBounces) {
          if (this.has('billiards')) enemy.vx = Math.sign(enemy.vx) * Math.min(700, Math.abs(enemy.vx) * 1.14);
          if (enemy.flaming && this.player.arsenal === 'F' && this.player.arsenalTime > 0) {
            this.particles.burst(enemy.center, enemy.y + 8, 12, ['#ff924c', '#fff3b0'], 135, 50, true);
          }
          this.splitBall(enemy);
          this.feedback.audio.play('blockBump');
        }

        // Magnetic Vortex Core (M / Gravity): sucks nearby enemies and coins into the rolling ball!
        if (enemy.magnetic) {
          const pullRadius = this.player.arsenal === 'M' && this.player.arsenalLevel === 2 ? 155 : 115;
          for (const other of this.enemies) {
            if (other !== enemy && other.state === 'active' && other.kind !== 'plant') {
              const dx = enemy.center - other.center;
              const dy = enemy.y - other.y;
              const dist = Math.hypot(dx, dy);
              if (dist < pullRadius && dist > 4) {
                other.x += (dx / dist) * 260 * dt;
                other.y += (dy / dist) * 210 * dt;
              }
            }
          }
        }

        // Rail Lightning Core (L): zaps nearby enemies as ball flies past!
        if (enemy.electrified && Math.floor(enemy.age * 30) % 4 === 0) {
          const zapTarget = this.nearby(enemy.center, enemy.y, 130).find(e => e !== enemy && e.state === 'active');
          if (zapTarget) {
            const bolt = new Projectile('lightning', zapTarget.center, zapTarget.y + 9, 0, 0, 0);
            bolt.line = { x: enemy.center, y: enemy.y + 9 };
            this.projectiles.push(bolt);
            this.defeat(zapTarget, ++enemy.shellKills, Math.sign(enemy.vx) || 1);
          }
        }

        // Ball-on-Enemy & Ball-on-Ball Collisions!
        for (const target of this.enemies) {
          if (target === enemy || !target.alive || !target.visible || target.shellCooldown > 0 || !overlaps(enemy, target)) continue;

          // Billiard Transfer: rolling ball hits stationary Monster Ball -> launches both!
          if (target.state === 'shell') {
            target.shellCooldown = 0.25;
            enemy.shellCooldown = 0.2;
            const dir = Math.sign(target.center - enemy.center) || Math.sign(enemy.vx) || 1;
            this.imbueBall(target);
            target.launch(dir * Math.max(510, Math.abs(enemy.vx) * 1.05), -230, 'flat');
            enemy.vy = Math.min(enemy.vy, -135);
            this.particles.ring((enemy.center + target.center) * 0.5, target.y + 8, 36, '#ffffff');
            this.feedback.audio.play('ricochet', 3);
            this.feedback.freeze(0.03);
            continue;
          }

          if (target.state === 'active') {
            target.shellCooldown = 0.3;
            this.splitBall(enemy);
            const chain = ++enemy.shellKills;
            this.defeat(target, chain, Math.sign(enemy.vx) || 1);
            this.particles.ring(target.center, target.y + 10, 32, '#ffe66d', 0.18);
            this.feedback.audio.play('ricochet', chain);
            this.feedback.freeze(0.028);
            this.camera.shake(3.2);
          }
        }
      }

      if (p.recover > 0 || p.hearts <= 0) continue;

      // Bumper Shield / Star Power: touching any active enemy blasts them into a launched Monster Ball!
      if (p.star > 0 && overlaps(p, enemy)) {
        if (enemy.kind === 'plant') {
          this.defeat(enemy, 1, p.face);
        } else if (!enemy.isBall || enemy.state === 'shell') {
          this.launchMonsterBall(enemy, Math.sign(enemy.center - p.center) || p.face, 'flat');
        }
        continue;
      }

      // Walk-into-Ball Auto-Kick (supports holding UP for auto-uppercut!)
      if (enemy.state === 'shell' && enemy.stateTime <= 0 && overlaps(p, enemy)) {
        const kickDir = Math.sign(enemy.center - p.center) || p.face;
        this.launchMonsterBall(enemy, kickDir, this.input.held('up') ? 'up' : 'flat');
        this.feedback.freeze(0.04);
        continue;
      }

      // Stomp Interaction: Stomp into Ball / Running Kick / Dive Spike!
      const diveHit = p.diving && overlaps({ x: p.x - 8, y: p.y + 2, w: p.w + 16, h: p.h + 8 }, enemy);
      if (enemy.kind !== 'plant' && enemy.stateTime <= 0 && (diveHit || (enemy.state !== 'shell' && stomped(p, p.previousFeet, enemy, p.falling)))) {
        p.combo++;
        const spike = p.pounding;
        const runSend = !spike && this.input.held('run') && Math.abs(p.vx) >= 145;

        if (enemy.kind === 'cannonball' && this.boss?.world === 1 && spike) {
          this.boss.expose();
        }

        if (spike) {
          // Aerial Dive Spike! Shatters armor and spikes enemy straight toward the floor!
          this.launchMonsterBall(enemy, p.face, 'spike');
          p.y = Math.min(p.y, enemy.y - p.h);
          p.bounce(this.input.held('jump'), this.tags.stomp >= 2 ? 1.12 : 1.0);
          this.feedback.freeze(0.065);
        } else if (runSend && (enemy.armor <= 0 || this.has('heavy') || this.has('insoles'))) {
          // Sprint Drop-Kick!
          const dir = Math.sign(p.vx) || p.face;
          p.face = dir;
          this.launchMonsterBall(enemy, dir, 'flat');
          p.vx *= this.run.character.id === 'pip' ? 0.98 : 0.78;
          p.y = Math.min(p.y, enemy.y - p.h);
          p.bounce(this.input.held('jump'), this.tags.stomp >= 2 ? 1.15 : 1);
          this.feedback.freeze(0.05);
        } else if (enemy.armor > 0 && !this.has('heavy')) {
          // Break heavy guard's shield!
          enemy.armor = 0;
          enemy.stunned = 1.15;
          enemy.hitFlash = 0.1;
          enemy.deform(1.36, 0.68);
          p.y = Math.min(p.y, enemy.y - p.h);
          p.bounce(this.input.held('jump'), 1.05);
          this.particles.ring(enemy.center, enemy.y + 8, 36, '#fff5b8');
          this.particles.text(enemy.center, enemy.y - 10, '破盾！', '#ffe66d', true);
          this.feedback.audio.play('blockBump');
          this.camera.kick(0, 6);
          this.feedback.freeze(0.045);
        } else {
          // Universal Pinball Rule: 1 Stomp = Instant Monster Ball!
          const top = enemy.y;
          enemy.hideInShell(this.has('ice') || this.run.character.id === 'ji');
          this.map.ledge(enemy.x - 3, top, enemy.w + 6, '#ffd49d');
          p.y = Math.min(p.y, top - p.h);
          p.bounce(this.input.held('jump'), this.tags.stomp >= 2 ? 1.15 : 1);
          p.compression = 0.085;
          this.particles.ring(enemy.center, top + 6, 32, '#fff1a0', 0.19);
          this.feedback.audio.play('stomp', p.combo);
          this.camera.kick(0, 6);
          this.feedback.freeze(0.045);
        }

        this.bestCombo = Math.max(this.bestCombo, p.combo);
        this.stompEffects(enemy.center, enemy.y);
        if (p.combo > 1) this.particles.text(p.center, p.y - 8, 'x' + p.combo + '!', '#fff1a0', p.combo >= 3);
        this.particles.burst(p.center, p.feet + 2, 10, GOLD, 115, 95, true);
      } else if (enemy.state === 'active' && !enemy.stunned && enemy.chilled > 0 && enemy.kind !== 'plant' && overlaps(p, enemy)) {
        this.launchMonsterBall(enemy, Math.sign(enemy.center - p.center) || p.face, this.input.held('up') ? 'up' : 'flat');
      } else if (!enemy.isBall && enemy.stateTime <= 0 && !enemy.stunned && overlaps(p, enemy)) {
        this.hurt(Math.sign(p.center - enemy.center) || -p.face);
      }
    }

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (this.enemies[i].state === 'gone') this.enemies.splice(i, 1);
    }
  }

  private stompDamage() {
    const p = this.player;
    return this.damage((p.pounding ? 2.2 : 1.25) * (1 + (this.run.character.comboDamage + (this.tags.stomp >= 2 ? 0.25 : 0)) * Math.max(0, p.combo - 1)), true, 'stomp');
  }

  private hitBoss(damage: number, x: number, y: number, source: BossHitSource = 'shot') {
    const boss = this.boss;
    if (!boss) return false;
    const dealt = boss.hit(damage, source);
    if (!dealt) return false;
    this.particles.ring(x, y, source === 'ball' ? 52 : 38, '#ffe66d', 0.22);
    this.particles.text(x, y - 10, '−' + Number(dealt.toFixed(1)), '#ffe66d', source === 'ball' || dealt >= 2);
    this.particles.burst(x, y, 16, GOLD, 145, 130, true);
    this.feedback.freeze(source === 'ball' ? 0.06 : 0.048);
    this.camera.shake(source === 'ball' ? 7.5 : 5.5);
    this.camera.kick(0, 6);
    if (boss.dead) {
      for (const enemy of this.enemies) enemy.state = 'gone';
      for (const shot of this.projectiles) if (shot.hostile) shot.life = 0;
      this.feedback.audio.setTrack('quiet');
      this.feedback.audio.play('victory');
      this.collect(boss.center, boss.y - 18, boss.world === 2 ? 55 : 27);
      this.particles.ring(boss.center, boss.y + 30, 140, '#ffe66d', 0.45);
      this.particles.burst(boss.center, boss.y + 30, boss.world === 2 ? 100 : 65, GOLD, 238, 195, true);
      this.sprayCoins(boss.center, boss.y - 28, boss.world === 2 ? 24 : 12, 2);
    }
    return true;
  }

  private bossTick(dt: number) {
    const boss = this.boss;
    if (!boss) return;
    const p = this.player;
    boss.tick(dt, this.map, p, this.bossEvents);
    if (boss.dead) { this.finished = boss.deadTime > 1.8; return; }
    if (p.recover > 0) return;

    // Monster Balls slam into Boss for massive billiard damage & shell-cracking!
    for (const ball of this.enemies) {
      if (ball.state !== 'rolling' || ball.stateTime > 0 || !overlaps(ball, boss)) continue;
      if (boss.world === 1 && !boss.vulnerable) boss.expose();
      const power = this.damage((ball.flaming ? 3.1 : 2.3) * (1 + Math.min(4, ball.bounces) * 0.18), false, 'projectile');
      if (this.hitBoss(power, ball.center, ball.y, 'ball')) {
        this.feedback.audio.play('ricochet', ball.bounces + 2);
        ball.stateTime = 0.28;
        ball.face = Math.sign(ball.center - boss.center) || -ball.face;
        ball.vx = ball.face * Math.max(460, Math.abs(ball.vx));
        ball.vy = -260;
        ball.bounces++;
        this.splitBall(ball);
      }
    }

    if (stomped(p, p.previousFeet, boss, p.falling)) {
      if (boss.vulnerable) {
        p.combo++;
        if (this.hitBoss(this.stompDamage(), boss.center, boss.y, 'stomp')) {
          this.bestCombo = Math.max(this.bestCombo, p.combo);
          this.feedback.audio.play(p.pounding ? 'spike' : 'stomp', p.combo);
          this.stompEffects(boss.center, boss.y);
        }
      } else {
        this.feedback.audio.play('blockBump');
      }
      p.y = Math.min(p.y, boss.y - p.h);
      p.bounce(this.input.held('jump'), this.tags.stomp >= 2 ? 1.15 : 1);
    } else if (overlaps(p, boss)) {
      const side = Math.sign(p.center - boss.center) || 1;
      if (boss.mode === 'exposed') {
        if (side > 0) p.x = boss.x + boss.w;
        else p.x = boss.x - p.w;
      } else this.hurt(side);
    }
  }

  private flagTick(dt: number) {
    const p = this.player;
    const flag = this.level.flag;
    if (this.flagTime > 0) {
      this.flagTime += dt;
      const t = clamp(this.flagTime / 0.73, 0, 1);
      p.y = this.flagStartY + (flag.bottom - p.h - this.flagStartY) * t;
      p.x = flag.x - p.w;
      this.flagY = p.y + 3;
      if (this.flagTime > 1.0) this.finished = true;
      return;
    }
    if (p.recover || p.center + 16 < flag.x || p.center - 16 > flag.x || p.feet < flag.top - 18 || p.y > flag.bottom) return;
    const fraction = clamp((flag.bottom - (p.y + p.h / 2)) / (flag.bottom - flag.top), 0, 1);
    this.grade = fraction >= 0.85 ? 'perfect' : fraction >= 0.4 ? 'great' : 'clear';
    this.flagTime = dt;
    this.flagStartY = p.y;
    p.vx = p.vy = 0;
    p.face = 1;
    p.invulnerable = 0;
    this.feedback.audio.play('flagpole');
    const bonus = this.grade === 'perfect' ? 25 : this.grade === 'great' ? 15 : 10;
    this.collect(flag.x, p.y - 18, bonus * (this.has('crown') ? 2 : 1));
    this.particles.ring(flag.x, p.y, 64, '#ffe66d', 0.3);
    this.particles.burst(flag.x, p.y, this.grade === 'perfect' ? 54 : 21, GOLD, 170, 150, true);
    this.particles.text(flag.x, p.y - 29, this.grade === 'perfect' ? 'PERFECT!' : this.grade === 'great' ? 'GREAT!' : 'CLEAR!', '#ffe66d', true);
    if (this.grade === 'perfect') this.feedback.freeze(0.055);
  }

  private fireRainTick(dt: number) {
    if (this.boss || !this.level.fireZones.length) return;
    for (let i = this.pendingEmbers.length - 1; i >= 0; i--) {
      const ember = this.pendingEmbers[i];
      ember.timer -= dt;
      if (Math.floor(ember.timer * 30) % 3 === 0) {
        this.particles.burst(ember.x, 34, 2, ['#fff4b4', '#ff7b47'], 28, 0);
      }
      if (ember.timer <= 0) {
        this.projectiles.push(new Projectile('rain', ember.x - 8, 28, -36, 175, 1, true));
        this.pendingEmbers.splice(i, 1);
      }
    }
    if (this.time < this.nextFireRain) return;
    this.nextFireRain = this.time + 1.35;
    const active = this.level.fireZones.find(z => z.endX > this.camera.x + 80 && z.startX < this.camera.x + WIDTH - 80);
    if (!active) return;
    const minX = Math.max(active.startX, this.camera.x + 96);
    const maxX = Math.min(active.endX, this.camera.x + WIDTH - 64);
    if (maxX <= minX) return;
    const phaseShift = (this.fireCycle++ % 2) * 116;
    for (let x = minX + phaseShift; x <= maxX; x += 232) {
      this.pendingEmbers.push({ x, timer: 0.45 });
      this.particles.burst(x, 34, 6, ['#fff4b4', '#ff924c'], 45, 0);
    }
  }

  tick(dt: number) {
    if (this.finished || this.player.hearts <= 0) return;
    this.time += dt;
    this.redFlash = Math.max(0, this.redFlash - dt);
    this.brickDelay = Math.max(0, this.brickDelay - dt);
    this.heavyBoost = Math.max(0, this.heavyBoost - dt);
    this.strikeDelay = Math.max(0, this.strikeDelay - dt);
    this.particles.tick(dt);
    this.footprints.tick(dt);
    this.map.tick(dt, this.time);
    if (this.flagTime > 0) { this.flagTick(dt); this.camera.tick(dt); return; }

    this.player.tick(
      dt,
      this.input,
      this.map,
      this.playerEvents,
      this.modifier === 'low-gravity' ? 0.72 : 1,
      this.modifier === 'ice' ? 0.46 : 1,
      this.world === 2 ? HEIGHT - 17 : undefined,
    );

    if (this.run.character.trait === 'guard') {
      const p = this.player;
      this.guardWindow = p.grounded ? Math.max(0, this.guardWindow - dt) : 0;
      this.guardCooldown = Math.max(0, this.guardCooldown - dt);
      if (p.grounded && p.crouch && !p.recover && p.hurtTime <= 0 && this.guardCooldown <= 0 && this.input.pressed('down')) {
        this.guardWindow = 0.34;
        this.guardCooldown = GUARD_COOLDOWN;
        this.particles.ring(p.center, p.y + 15, 28, this.run.character.accent, 0.16);
      }
    }

    if (this.has('perpetual') && this.time >= this.nextShell) {
      this.nextShell += 5.5;
      this.spawnGoldBall(this.player.center + this.player.face * 32, this.player.y - 14, this.player.face, false);
    }

    this.enemyTick(dt);
    this.bossTick(dt);
    this.podTick(dt);
    this.orbitTick();
    this.fireRainTick(dt);
    this.projectileTick(dt);

    const activeBalls = this.enemies.filter(e => e.state === 'rolling');
    for (const item of this.pickups) {
      item.life -= dt;
      if (item.moving) {
        const direction = Math.sign(item.vx);
        item.vy = Math.min(650, item.vy + 850 * dt);
        const result = move(item, this.map, dt);
        if (result.floor) item.harmful = false;
        if (result.wall && item.kind === 'crystal') item.vx = -direction * 82;
      }
      if (item.y > HEIGHT + 60) item.life = 0;

      // Alchemist weaponized coins curl enemies straight into balls!
      if (item.harmful) {
        const enemy = this.enemies.find(e => e.state === 'active' && e.visible && overlaps(e, item));
        if (enemy) {
          if (enemy.kind === 'plant') this.defeat(enemy, 0, Math.sign(item.vx) || 1);
          else { enemy.hideInShell(false); enemy.vy = -180; }
          item.harmful = false;
        }
      }

      // Coin magnet (Player + Magnetic Rolling Balls!)
      if (item.kind === 'coin' && !this.player.recover) {
        const playerMag = Math.max(this.run.character.magnet, this.tags.greed >= 2 ? 105 : 0);
        if (playerMag > 0) {
          const dx = this.player.center - item.x - item.w / 2;
          const dy = this.player.y + 15 - item.y - item.h / 2;
          if (Math.hypot(dx, dy) < playerMag) {
            item.x += dx * Math.min(dt * 12, 1);
            item.y += dy * Math.min(dt * 12, 1);
          }
        }
        for (const ball of activeBalls) {
          if (ball.magnetic && Math.hypot(ball.center - item.x, ball.y - item.y) < 120) {
            item.x += (ball.center - item.x) * Math.min(dt * 14, 1);
            item.y += (ball.y - item.y) * Math.min(dt * 14, 1);
          }
        }
      }

      // Rolling Monster Balls can snipe Coins & High-Altitude Star Crests!
      const hitByBall = (item.kind === 'coin' || item.kind === 'crest') && activeBalls.some(ball => overlaps(item, ball));
      if (item.life > 0 && !this.player.recover && (overlaps(item, this.player) || hitByBall)) {
        item.life = 0;
        if (item.kind === 'crystal') {
          const alreadyPowered = this.player.powered;
          this.player.setPower(true, this.map);
          if (alreadyPowered) {
            if (this.player.shield < MAX_SHIELD) {
              this.player.shield++;
              this.particles.text(this.player.center, this.player.y - 12, '+1 SHIELD', '#8ceaff', true);
            } else {
              this.collect(item.x + 8, item.y, 12);
            }
            this.player.extendArsenal(3);
          } else {
            this.particles.text(this.player.center, this.player.y - 12, 'POWER UP!', '#ffad9b', true);
          }
          this.feedback.audio.play('powerup');
          this.particles.burst(item.x, item.y, 18, ['#ffad9b', '#ff7e91', '#ffdf9a'], 130, 40, true);
        } else if (item.kind === 'crest') {
          this.collect(item.x + 12, item.y, item.value);
          this.advanceTrial('crests', 1);
          this.particles.ring(item.x + 12, item.y + 12, 38, '#72efdd');
          this.particles.burst(item.x + 12, item.y + 12, 16, ['#72efdd', '#fff1a0', '#ffffff'], 115, 35, true);
        } else {
          this.collect(item.x + 8, item.y, item.value);
        }
      }
    }

    for (let i = this.pickups.length - 1; i >= 0; i--) if (this.pickups[i].life <= 0) this.pickups.splice(i, 1);
    this.camera.follow(this.player.center, this.player.vx, this.map.width, dt);
    this.camera.tick(dt);
    if (!this.boss) this.flagTick(dt);
  }

  draw(ctx: CanvasRenderingContext2D, renderer: PixelRenderer) {
    const scroll = this.map.width - WIDTH;
    const progress = scroll > 0 ? clamp(this.camera.x / scroll, 0, 1) : 0.5;
    drawBackground(ctx, renderer, this.world, this.camera.x, this.time, this.alternateBackground, progress);
    ctx.save();
    ctx.translate(-Math.round(this.camera.x) + this.camera.dx, this.camera.dy);
    if (this.world === 2) {
      ctx.fillStyle = '#9c527d';
      ctx.fillRect(this.camera.x - 20, HEIGHT - 19, WIDTH + 40, 24);
      for (let x = Math.floor(this.camera.x / 32) * 32; x < this.camera.x + WIDTH + 32; x += 32) {
        ctx.fillStyle = '#ffb275';
        ctx.fillRect(x, HEIGHT - 18 + Math.sin(x + this.time * 5) * 2, 18, 3);
        ctx.fillStyle = '#d2738e';
        ctx.fillRect(x + 10, HEIGHT - 9, 17, 3);
      }
    }
    const flag = this.level.flag;
    if (flag.x < this.camera.x + WIDTH + 30) {
      renderer.draw(ctx, CASTLE, flag.x + 104, flag.bottom - 132, 192, 132);
      ctx.fillStyle = '#34536b';
      ctx.fillRect(flag.x - 3, flag.top, 8, flag.bottom - flag.top);
      ctx.fillStyle = '#fff4b0';
      ctx.fillRect(flag.x - 1, flag.top, 3, flag.bottom - flag.top);
      renderer.draw(ctx, STAR, flag.x - 12, flag.top - 13, 24, 24);
      renderer.draw(ctx, FLAG[Math.floor(this.time * 7) % 3], flag.x + 4, this.flagY, 43, 22);
    }
    this.map.draw(ctx, renderer, this.camera.x, this.time, this.world);
    this.footprints.draw(ctx);
    this.boss?.draw(ctx, renderer);
    for (const enemy of this.enemies) if (enemy.x >= this.camera.x - 48 && enemy.x <= this.camera.x + WIDTH + 48) enemy.draw(ctx, renderer, this.time);
    for (const pod of this.pods) if (pod.x >= this.camera.x - 56 && pod.x <= this.camera.x + WIDTH + 56) pod.draw(ctx, renderer, this.time);
    for (const emblem of this.emblems) if (emblem.x >= this.camera.x - 40 && emblem.x <= this.camera.x + WIDTH + 40) emblem.draw(ctx, renderer, this.time);
    for (const item of this.pickups) {
      if (item.x < this.camera.x - 26 || item.x > this.camera.x + WIDTH + 26) continue;
      const bob = item.moving ? 0 : Math.sin(this.time * 5 + item.x) * 2;
      if (item.kind === 'crest') {
        ctx.save();
        ctx.shadowColor = '#72efdd';
        ctx.shadowBlur = 11;
        renderer.draw(ctx, STAR, item.x, item.y + bob, item.w, item.h);
        ctx.restore();
      } else {
        const frame = Math.floor(this.time * 9 + item.x * 0.02) % 4;
        renderer.draw(ctx, item.kind === 'coin' ? COINS[frame] : CRYSTAL, item.x, item.y + bob, item.w, item.h);
      }
    }
    for (const shot of this.projectiles) shot.draw(ctx, renderer);
    this.player.draw(ctx, renderer, this.time);
    this.particles.draw(ctx);
    ctx.restore();
    if (this.redFlash > 0) {
      ctx.fillStyle = 'rgba(244,75,95,' + this.redFlash * 1.05 + ')';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }
    if (this.player.recover > 0) {
      ctx.fillStyle = `rgba(20,19,39,${0.66 * Math.sin((this.player.recover / 0.35) * Math.PI)})`;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }
  }
}
