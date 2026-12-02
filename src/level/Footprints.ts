import { TILE } from '../engine/GameEngine';
import type { Collider } from '../engine/Physics';
import { Tile, type TileMap } from './TileMap';

type Element = 'earth' | 'fire' | 'ice';
interface Mark { age: number; element: Element; vein: boolean }
interface Front { tile: Tile; direction: number; remaining: number; delay: number; element: Element; strike: (floor: Collider, direction: number) => void }

export class Footprints {
  private readonly marks = new Map<Collider, Mark>();
  private fronts: Front[] = [];
  private readonly mined = new WeakSet<Collider>();

  constructor(private map: TileMap) {}

  markAt(floor?: Collider) { return floor && this.marks.get(floor); }

  impact(floor: Collider, reach: number, element: Element, prospect: boolean, strike: Front['strike']) {
    const harvest = prospect && !!this.marks.get(floor)?.vein && !this.mined.has(floor);
    if (harvest) this.mined.add(floor);
    this.marks.set(floor, { age: 0, element, vein: prospect && !this.mined.has(floor) });
    strike(floor, 0);
    if (floor instanceof Tile) {
      for (const direction of [-1, 1]) this.fronts.push({ tile: floor, direction, remaining: reach, delay: 0.065, element, strike });
    }
    return harvest;
  }

  tick(dt: number) {
    for (const [tile, mark] of this.marks) {
      mark.age += dt;
      if (mark.age >= 3 || (tile instanceof Tile && this.map.get(tile.x / TILE, tile.y / TILE) !== tile)) this.marks.delete(tile);
    }
    this.fronts = this.fronts.filter(front => {
      front.delay -= dt;
      if (front.delay > 0) return true;
      const col = front.tile.x / TILE + front.direction;
      const row = front.tile.y / TILE;
      const next = this.map.get(col, row);
      const blocked = this.map.colliders({ x: col * TILE, y: row * TILE - 4, w: TILE, h: 4 })
        .some(collider => !collider.oneWay);
      if (!next || blocked || (next.kind === 'question' && next.loot === 'hidden')) return false;
      this.marks.set(next, { age: 0, element: front.element, vein: !!this.marks.get(next)?.vein });
      front.strike(next, front.direction);
      front.tile = next;
      front.delay += 0.065;
      return --front.remaining > 0;
    });
  }

  draw(ctx: CanvasRenderingContext2D) {
    ctx.save();
    for (const [tile, mark] of this.marks) {
      const { x, y, w } = tile;
      ctx.globalAlpha = Math.min(1, 3 - mark.age);
      ctx.strokeStyle = mark.vein ? '#ffdc79' : mark.element === 'ice' ? '#a5f4ff' : mark.element === 'fire' ? '#ff8e59' : '#ffcf95';
      ctx.lineWidth = mark.age < 0.15 ? 4 : 2;
      ctx.beginPath();
      ctx.moveTo(x, y + 2);
      ctx.lineTo(x + w * 0.33, y + 4);
      ctx.lineTo(x + w * 0.53, y + 1);
      ctx.lineTo(x + w * 0.7, y + 6);
      ctx.lineTo(x + w, y + 2);
      ctx.stroke();
    }
    ctx.restore();
  }
}
