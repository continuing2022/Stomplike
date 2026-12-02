import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
try {
  const load = path => vite.ssrLoadModule('/src/' + path + '.ts');
  const { Stage } = await load('level/Stage');
  const { Enemy } = await load('entities/Enemy');
  const { WingedEmblem } = await load('entities/SupplyPod');
  const { generateLevel } = await load('level/LevelGenerator');
  const { RunManager } = await load('roguelike/RunManager');
  const { CHARACTERS } = await load('roguelike/Characters');
  const { RELICS } = await load('roguelike/Relics');
  const { InputManager } = await load('engine/InputManager');

  function scene(id = 'leo', relics = []) {
    const input = new InputManager();
    const run = new RunManager(123, { character: CHARACTERS.find(c => c.id === id) });
    run.relics.push(...RELICS.filter(relic => relics.includes(relic.id)));
    const level = generateLevel(123, 0, 1);
    const sounds = [];
    const stage = new Stage(level, input, { freeze() {}, audio: { play(s) { sounds.push(s); }, setTrack() {} } }, run);
    stage.enemies.length = 0;
    const player = stage.player;
    const tick = (n = 1) => { for (let i = 0; i < n; i++) { stage.tick(1 / 60); input.tick(1 / 60); } };
    function enemy(col, kind = 'walker', world = 0) {
      const e = new Enemy(kind, col * 32, 416 - 25, -1, 0, world);
      stage.enemies.push(e);
      return e;
    }
    function drop(x, feet, down = false) {
      player.x = x;
      player.y = feet - player.h;
      player.grounded = false;
      player.vy = 230;
      if (down) input.set('ArrowDown', true);
      tick();
      if (down) input.set('ArrowDown', false);
    }
    return { stage, input, player, tick, enemy, drop, sounds };
  }

  // 1. Universal 1-Stomp -> Monster Ball (even on World 2 boosted enemies!)
  {
    const s = scene('leo');
    const mob = s.enemy(4, 'miner', 2);
    s.drop(mob.x, mob.y - 1);
    assert.equal(mob.state, 'shell', 'Any standard enemy curls into a Monster Ball in 1 stomp');
    assert.ok(s.player.vy < 0 && s.stage.map.ledges.length === 1, 'Stomping into ball bounces player and leaves brief ledge');
  }

  // 2. Three-way Kick: Flat Power Kick & Billiard Ball-on-Ball + Chain Smash
  {
    const s = scene('pip', ['twin']);
    s.tick();
    const cue = s.enemy(4);
    cue.hideInShell(false);
    cue.stateTime = 0;
    const stationary = s.enemy(6);
    stationary.hideInShell(false);
    stationary.stateTime = 0;
    const victim = s.enemy(8);
    s.player.x = cue.x - 18;
    s.player.y = 416 - s.player.h;
    s.player.face = 1;
    s.input.set('KeyJ', true);
    s.tick();
    s.input.set('KeyJ', false);
    assert.equal(cue.state, 'rolling', 'Pressing J launches Monster Ball horizontally');
    assert.ok(cue.vx > 450, 'Power kick launches ball at high speed');
    s.tick(28);
    assert.equal(stationary.state, 'rolling', 'Billiard transfer launches stationary ball on collision');
    assert.ok(!victim.alive, 'Rolling ball smashes active enemies in its path');
  }

  // 3. Uppercut Kick (W + J) launches ball at steep anti-air arc
  {
    const s = scene('leo');
    s.tick();
    const ball = s.enemy(4);
    ball.hideInShell(false);
    ball.stateTime = 0;
    s.player.x = ball.x - 16;
    s.player.y = 416 - s.player.h;
    s.player.face = 1;
    s.input.set('KeyW', true);
    s.input.set('KeyJ', true);
    s.tick();
    assert.equal(ball.state, 'rolling');
    assert.ok(ball.vy < -500 && ball.vx > 250, 'Uppercut kick launches ball steeply upward');
  }

  // 4. Aerial Dive Spike shatters armored guard & triggers ground shockwave curling nearby enemies
  {
    const s = scene('pip', ['pound']);
    const guard = s.enemy(5, 'guard', 2);
    const bystander = s.enemy(7, 'walker', 2);
    assert.equal(guard.armor, 1, 'Guard starts with shield armor');
    s.player.x = guard.x - 10;
    s.player.y = guard.y - 45;
    s.player.grounded = false;
    s.player.face = 1;
    s.input.set('ArrowRight', true);
    s.input.set('ArrowDown', true);
    s.tick(4);
    assert.equal(guard.state, 'rolling', 'Dive Spike shatters guard armor and spikes it into a rolling ball');
    s.tick(8);
    assert.ok(bystander.isBall || !bystander.alive, 'Spiked ball ground impact shockwave curls nearby enemies');
  }

  // 5. Leo turns bumped Question Blocks into Pinball Bumpers & Multiball R spawns 2 gold balls
  {
    const s = scene('leo');
    const qTile = s.stage.map.set(5, 10, 'question', 'coin');
    s.player.x = 5 * 32 + 4;
    s.player.y = 11 * 32 + 2;
    s.player.vy = -420;
    s.player.grounded = false;
    s.tick(3);
    assert.equal(qTile.kind, 'bumper', 'Leo converts bumped question block into a Pinball Bumper');

    const emblem = new WingedEmblem(s.player.x, s.player.y, 'R', s.stage.map);
    emblem.age = 1;
    s.stage.emblems.push(emblem);
    s.tick(2);
    const goldBalls = s.stage.enemies.filter(e => e.kind === 'goldball');
    assert.equal(goldBalls.length, 2, 'Multiball R emblem spawns 2 golden pinballs');
  }

  // 6. Taro's Goalie Counter curls nearby attackers into balls & Ji's Frost Kick freezes enemies into curling ice balls
  {
    const taro = scene('taro');
    taro.drop(3 * 32 + 3, 414, true);
    assert.equal(taro.stage.guardStatus, '格挡中');
    const attacker = taro.enemy(3);
    taro.tick(2);
    assert.equal(attacker.state, 'shell', 'Taro guard counter shocks attacker into a Monster Ball');

    const ji = scene('ji');
    ji.tick();
    const distant = ji.enemy(6);
    ji.player.x = 3 * 32;
    ji.player.y = 416 - ji.player.h;
    ji.player.face = 1;
    ji.input.set('KeyJ', true);
    ji.tick();
    ji.input.set('KeyJ', false);
    ji.tick(18);
    assert.ok(distant.isBall && distant.frozenShell, 'Ji frost kick freezes distant enemy into a sliding ice ball');
  }

  console.log('Verified Pinball Brawl mechanics: 1-stomp ball, power kick, uppercut, dive-spike armor break, billiard transfer, bumpers, multiball, and traveler traits.');
} finally {
  await vite.close();
}
