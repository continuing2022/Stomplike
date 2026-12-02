import { HEIGHT, TILE, WIDTH } from '../engine/GameEngine';
import { overlaps, type Box, type Collider } from '../engine/Physics';
import type { PixelRenderer } from '../graphics/PixelRenderer';
import { BRICK, CLOUD_TILE, GROUND, PIPE, pixels, QUESTION, SOIL, SPRING, USED } from '../graphics/SpriteData';

export type TileKind = 'ground' | 'brick' | 'question' | 'used' | 'pipe' | 'spring' | 'cloud' | 'switch' | 'bomb' | 'bumper';
export type Loot = 'coin' | 'crystal' | 'hidden';

const BUMPER_SPRITE = pixels(
  '..dddddddddddd.. .dwwwwwwwwwwwwd. dwppppppppppppwd dwpwwwwwwwwwwpwd dwpwyyyyyyyywpwd dwpwywwwwwwywpwd dwpwywccccwywpwd dwpwywccccwywpwd dwpwywwwwwwywpwd dwpwyyyyyyyywpwd dwpwwwwwwwwwwpwd dwppppppppppppwd .dwwwwwwwwwwwwd. ..dddddddddddd..',
  { d: '#281d42', w: '#ffffff', p: '#ff5d8f', y: '#ffe66d', c: '#72efdd' },
);

export class Tile implements Collider {
  w = TILE;
  h = TILE;
  bump = 0;
  cooldown = 0;
  life = Infinity;
  collapse = Infinity;
  constructor(public x: number, public y: number, public kind: TileKind, public loot: Loot = 'coin') {}
}

export interface Platform extends Collider {
  baseX: number; baseY: number; axis: 'x' | 'y'; range: number; phase: number; dx: number; dy: number;
}

export class TileMap {
  private readonly tiles = new Map<number, Tile>();
  private readonly regrow: Array<{ x: number; y: number; timer: number }> = [];
  readonly platforms: Platform[] = [];
  readonly ledges: Array<Collider & { life: number; color: string }> = [];

  ledge(x: number, y: number, w: number, color: string) {
    this.ledges.push({ x, y, w, h: 5, oneWay: true, color, life: 2.6 });
  }

  constructor(readonly columns: number) {}
  get width() { return this.columns * TILE; }
  private key(x: number, y: number) { return y * this.columns + x; }

  set(x: number, y: number, kind: TileKind, loot?: Loot) {
    if (x < 0 || x >= this.columns) return undefined;
    const tile = new Tile(x * TILE, y * TILE, kind, loot);
    this.tiles.set(this.key(x, y), tile);
    return tile;
  }

  get(x: number, y: number) {
    return x >= 0 && x < this.columns ? this.tiles.get(this.key(x, y)) : undefined;
  }

  remove(tile: Tile) {
    const key = this.key(tile.x / TILE, tile.y / TILE);
    if (this.tiles.get(key) === tile) this.tiles.delete(key);
  }

  candidates(box: Box) {
    const tiles: Tile[] = [];
    const minX = Math.max(0, Math.floor(box.x / TILE));
    const maxX = Math.min(this.columns - 1, Math.floor((box.x + Math.max(0, box.w - 0.001)) / TILE));
    const minY = Math.floor(box.y / TILE);
    const maxY = Math.floor((box.y + Math.max(0, box.h - 0.001)) / TILE);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const tile = this.get(x, y);
        if (tile) tiles.push(tile);
      }
    }
    return tiles;
  }

  colliders(box: Box): Collider[] {
    return [
      ...this.candidates(box).filter(tile => !(tile.kind === 'question' && tile.loot === 'hidden')),
      ...this.ledges.filter(ledge => overlaps(box, ledge)),
      ...this.platforms.filter(platform => overlaps(box, platform)),
    ];
  }

  ground(x: number, y: number, width: number) {
    for (let col = x; col < x + width; col++)
      for (let row = y; row <= Math.ceil(HEIGHT / TILE); row++) this.set(col, row, 'ground');
  }

  platform(x: number, y: number, axis: Platform['axis'], range: number, phase = 0) {
    const baseX = x * TILE;
    const baseY = y * TILE;
    this.platforms.push({ x: baseX, y: baseY, w: TILE * 2, h: 13, baseX, baseY, axis, range, phase, oneWay: true, dx: 0, dy: 0 });
  }

  safe(x: number, feet: number, width: number) {
    return [x - 5, x + width + 5].every(point => {
      const tile = this.get(Math.floor(point / TILE), Math.floor((feet + 1) / TILE));
      return tile?.kind === 'ground' && Math.abs(tile.y - feet) < 1;
    });
  }

  tick(dt: number, time: number) {
    for (let i = this.ledges.length - 1; i >= 0; i--) {
      if ((this.ledges[i].life -= dt) <= 0) this.ledges.splice(i, 1);
    }
    for (const tile of this.tiles.values()) {
      tile.bump = Math.max(0, tile.bump - dt);
      tile.cooldown = Math.max(0, tile.cooldown - dt);
      tile.life -= dt;
      tile.collapse -= dt;
      if (tile.life <= 0 || tile.collapse <= 0) {
        if (tile.kind === 'cloud' && !Number.isFinite(tile.life) && tile.collapse <= 0) {
          this.regrow.push({ x: tile.x / TILE, y: tile.y / TILE, timer: 3.0 });
        }
        this.remove(tile);
      }
    }
    for (let i = this.regrow.length - 1; i >= 0; i--) {
      const cloud = this.regrow[i];
      cloud.timer -= dt;
      if (cloud.timer <= 0) {
        if (!this.get(cloud.x, cloud.y)) this.set(cloud.x, cloud.y, 'cloud');
        this.regrow.splice(i, 1);
      }
    }
    for (const p of this.platforms) {
      const offset = Math.sin(time * 1.55 + p.phase) * p.range;
      const x = p.baseX + (p.axis === 'x' ? offset : 0);
      const y = p.baseY + (p.axis === 'y' ? offset : 0);
      p.dx = x - p.x;
      p.dy = y - p.y;
      p.x = x;
      p.y = y;
    }
  }

  draw(ctx: CanvasRenderingContext2D, renderer: PixelRenderer, camera: number, time: number, world: number) {
    for (const ledge of this.ledges) {
      ctx.globalAlpha = Math.min(1, ledge.life * 2);
      ctx.fillStyle = ledge.color;
      ctx.fillRect(ledge.x, ledge.y, ledge.w, 4);
      ctx.fillStyle = '#76546a';
      ctx.fillRect(ledge.x + 3, ledge.y + 4, ledge.w - 6, 3);
    }
    ctx.globalAlpha = 1;
    const visible = { x: camera - TILE, y: -TILE, w: WIDTH + TILE * 2, h: HEIGHT + TILE * 2 };
    for (const tile of this.candidates(visible)) {
      if (tile.kind === 'question' && tile.loot === 'hidden') continue;
      const frame = Math.floor(time * 7) % 4;
      const sprite = {
        ground: this.get(tile.x / TILE, tile.y / TILE - 1)?.kind === 'ground' ? SOIL[world] : GROUND[world],
        brick: BRICK[world],
        used: USED,
        pipe: PIPE,
        spring: SPRING,
        cloud: CLOUD_TILE,
        question: QUESTION[frame],
        switch: tile.cooldown > 0 ? USED : QUESTION[frame],
        bomb: BRICK[0],
        bumper: BUMPER_SPRITE,
      }[tile.kind];
      const bump = tile.bump ? Math.sin((tile.bump / 0.22) * Math.PI) * 8 : 0;
      const shake = tile.collapse < Infinity ? Math.sin(time * 75) * 2 : 0;
      if (tile.collapse < 0.25) ctx.globalAlpha = 0.5;
      if (tile.kind === 'bumper') {
        ctx.save();
        ctx.shadowColor = tile.bump > 0 ? '#ffe66d' : '#ff5d8f';
        ctx.shadowBlur = tile.bump > 0 ? 16 : 8;
        const scale = tile.bump > 0 ? 1 + Math.sin((tile.bump / 0.22) * Math.PI) * 0.2 : 1;
        const size = TILE * scale;
        renderer.draw(ctx, sprite, tile.x + (TILE - size) / 2, tile.y + (TILE - size) / 2, size, size);
        ctx.restore();
      } else {
        renderer.draw(ctx, sprite, tile.x + shake, tile.y - bump, TILE, TILE);
      }
      if (tile.kind === 'switch' || tile.kind === 'bomb') {
        if (tile.kind === 'switch' && tile.cooldown > 0) ctx.globalAlpha = 0.4;
        ctx.fillStyle = tile.kind === 'switch' ? '#57e8ee' : '#ffad89';
        ctx.fillRect(tile.x + 12, tile.y + 8 - bump, 8, 16);
        ctx.fillRect(tile.x + 8, tile.y + 12 - bump, 16, 8);
      }
      ctx.globalAlpha = 1;
    }
    for (const cloud of this.regrow) {
      if (cloud.timer > 0.55) continue;
      const px = cloud.x * TILE;
      const py = cloud.y * TILE;
      if (px < visible.x || px > visible.x + visible.w) continue;
      ctx.globalAlpha = 0.32;
      renderer.draw(ctx, CLOUD_TILE, px, py, TILE, TILE);
      ctx.globalAlpha = 1;
    }
    for (const p of this.platforms) {
      if (!overlaps(visible, p)) continue;
      renderer.draw(ctx, USED, p.x, p.y, 32, p.h);
      renderer.draw(ctx, USED, p.x + 32, p.y, 32, p.h);
    }
  }
}
