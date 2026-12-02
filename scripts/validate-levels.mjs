import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
try {
  const { generateLevel } = await server.ssrLoadModule('/src/level/LevelGenerator.ts');
  const { findRoute } = await server.ssrLoadModule('/src/level/Reachability.ts');
  const { Player } = await server.ssrLoadModule('/src/entities/Player.ts');
  const { InputManager } = await server.ssrLoadModule('/src/engine/InputManager.ts');
  const { CHARACTERS } = await server.ssrLoadModule('/src/roguelike/Characters.ts');
  const { TILE, STEP } = await server.ssrLoadModule('/src/engine/GameEngine.ts');
  const events = { jump() {}, block() {}, fall() {}, skid() {}, land() {}, skill() {} };
  let crossings = 0;
  function checkGap(level, first, bank) {
    const gravity = level.modifier === 'low-gravity' ? 0.72 : 1;
    for (const character of CHARACTERS.filter(c => !c.doubleJump)) {
      for (const powered of [false, true]) {
        // Start at rest, half a tile back from the lip. No sprint, enemies or gear.
        const player = new Player((first - 0.5) * TILE - 11, 13 * TILE - 30);
        player.speedScale = character.speed;
        player.jumpScale = character.jump;
        player.setPower(powered, level.map);
        const input = new InputManager();
        const tick = () => { player.tick(STEP, input, level.map, events, gravity); input.tick(STEP); };
        tick();
        assert.ok(player.grounded, 'Takeoff must be stable');
        input.set('ArrowRight', true);
        input.set('Space', true);
        let landed = false;
        for (let t = 0; t < 100; t++) {
          tick();
          if (player.grounded || player.recover) {
            landed = player.grounded && ['ground', 'brick', 'question', 'pipe', 'used'].includes(player.support.kind) && player.support.x >= bank * TILE;
            break;
          }
        }
        assert.ok(landed, `Failed single jump: seed ${level.seed}, gap ${first}..${bank}, ${character.id}, powered=${powered}, end=${player.center},${player.feet}, support=${player.support?.kind}`);
        crossings++;
      }
    }
  }
  const variants = ['normal', 'ice', 'double-coins', 'low-gravity'];
  let checked = 0;
  for (let i = 0; i < 144; i++) {
    const world = i % 3;
    const seed = (Math.imul(i + 1, 0x9e3779b1) ^ 0x318a42af) >>> 0;
    const modifier = variants[i % variants.length];
    const level = generateLevel(seed, world, 1 + Math.floor(i / 12) % 3, modifier);
    assert.ok(level.chunks.length >= 6 && level.chunks.length <= 8);
    let last = 13;
    for (const chunk of level.chunks) {
      const width = chunk.layout[0].length;
      assert.ok(width >= 16 && width <= 24 && chunk.layout.length === 15 && chunk.layout.every(row => row.length === width));
      assert.ok(Math.abs(last - chunk.entryY) <= 3, `Invalid seam in ${chunk.name}`);
      let gap = 0;
      for (let col = 0; col < width; col++) {
        gap = chunk.layout.some(row => row[col] === '#') ? 0 : gap + 1;
        assert.ok(gap <= 2, `Gap too wide in ${chunk.name}`);
      }
      last = chunk.exitY;
    }
    let first = -1;
    for (let col = 0; col < level.map.columns; col++) {
      if (level.map.get(col, 13)?.kind !== 'ground') {
        if (first < 0) first = col;
      } else if (first >= 0) {
        checkGap(level, first, col);
        first = -1;
      }
    }
    const path = findRoute(level);
    assert.ok(path.length > 0, `No base-jump route for seed ${seed} (world ${world + 1}, ${modifier})`);
    for (const spawn of level.enemies) {
      const col = Math.floor((spawn.x + 10) / 32);
      const row = Math.floor((spawn.y + 10) / 32);
      if (spawn.kind !== 'plant') assert.notEqual(level.map.get(col, row)?.kind, 'spring', `Enemy ${spawn.kind} overlaps spring`);
      if (['walker', 'koopa', 'miner', 'guard'].includes(spawn.kind)) {
        let floor = false;
        for (let r = row + 1; r <= 14; r++) if (level.map.get(col, r)) { floor = true; break; }
        assert.ok(floor, `Ground enemy ${spawn.kind} spawned over pit at col ${col}`);
      }
    }
    checked++;
  }
  console.log(`Verified chunk geometry and base-jump reachability on ${checked} generated levels across all three worlds, including ${crossings} standing single-jump crossings.`);
} finally {
  await server.close();
}
