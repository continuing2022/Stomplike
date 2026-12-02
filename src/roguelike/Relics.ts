import { pixels } from '../graphics/SpriteData';
import type { Sprite } from '../graphics/PixelRenderer';

export type Tag = 'stomp' | 'block' | 'projectile' | 'greed';
export type Rarity = 'common' | 'rare' | 'legendary';
export const TAGS: Record<Tag, { name: string; color: string; pair: string; set: string }> = {
  stomp: {
    name: '重踏扣杀',
    color: '#f89198',
    pair: '踩踏弹高 +15%，飞踢扣杀震波扩大并挑飞周围敌人',
    set: '扣杀弹球触地掀起双倍浮空震波，每三连踩刷新空中跳跃',
  },
  block: {
    name: '弹珠机关',
    color: '#ffba83',
    pair: '顶开的问号砖化为星辉挡板，弹球撞击挡板加速并爆币',
    set: '碎砖 30% 化为星辉挡板，弹球每次撞砖或挡板飞溅四枚碎片',
  },
  projectile: {
    name: '台球连锁',
    color: '#82cffa',
    pair: '击球速度 +25%、弹射上限 +4，挥脚范围扩大并踹晕近敌',
    set: '怪物球连撞伤害递增，且首次撞墙或连撞 2 人分裂黄金子球',
  },
  greed: {
    name: '街机大奖',
    color: '#ffdc7e',
    pair: '拾币磁铁扩大，弹球连撞额外吐币并提供加速',
    set: '触发 JACKPOT：怪物球每达成 3 连撞爆出高伤追踪金币雨',
  },
};
export const RARITY_NAMES = { common: '普通', rare: '稀有', legendary: '传说' };
export const MAX_RELICS = 8;
export const MAX_SHIELD = 3;
export const MAX_TEMPER = 5;
export const TEMPER_BONUS = 0.08;
export const SMELT_COINS: Readonly<Record<Rarity, number>> = { common: 18, rare: 28, legendary: 42 };
export const OVERFLOW_SMELT_BONUS = 14;
export type Effect = 'thunder' | 'pound' | 'insoles' | 'siphon' | 'gravity' | 'blast' | 'dice' | 'portable' | 'charge' | 'demolition' |
  'fire' | 'ice' | 'twin' | 'perpetual' | 'billiards' | 'midas' | 'talisman' | 'blackmarket' | 'heavy' | 'crown' |
  'lava' | 'alchemist' | 'wrecking' | 'windfall';
export interface Relic {
  id: Effect; name: string; rarity: Rarity; tags: readonly Tag[]; iconMatrix: Sprite;
  description: string; requires?: readonly Tag[]; hook: (effects: Set<Effect>) => void;
}

const motifs = {
  stomp: '..ll.... ..ll.... ..ll.... ..lll... ..lwwl.. ..lllll. .llllll. ........',
  block: '........ .llllll. .lwwlwl. .llllll. .lwlwwl. .llllll. ........ ........',
  projectile: '....l... ...lwl.. ..lwwl.. ..lwwll. .lwlwwl. .lwwwwl. ..llll.. ........',
  greed: '...ll... ..lwwl.. .lwlwwl. .lwwlwl. .lwlwwl. ..lwwl.. ...ll... ........',
};

function item(id: Effect, name: string, rarity: Rarity, tags: readonly Tag[], description: string, requires?: readonly Tag[]): Relic {
  return { id, name, rarity, tags, description, requires, iconMatrix: pixels(motifs[tags[0]], { l: TAGS[tags[0]].color, w: '#fff0c7' }), hook: effects => { effects.add(id); } };
}

export const RELICS: readonly Relic[] = [
  item('thunder', '雷霆球杆靴', 'common', ['stomp'], '踩扁成球或扣杀时，向附近两名敌人劈下连锁闪电。'),
  item('pound', '排球重扣靴', 'common', ['stomp'], '空中飞踢与重砸扣杀范围扩大，落地地裂多延两格并震晕强敌。'),
  item('insoles', '氮气弹簧垫', 'common', ['stomp'], '踩球或踢球后 3 秒内移速与跳跃提高 20%，疾跑平踢直接破砖。'),
  item('siphon', '护盾进袋器', 'rare', ['stomp'], '达成三连踩或单球三连撞时补充 1 护盾（每关两次）。'),
  item('gravity', '黑洞母球', 'legendary', ['stomp'], '踩踏与滚动中的怪物球产生漩涡引力，把沿途敌人吸向球路。'),
  item('blast', '爆破撞针帽', 'common', ['block'], '顶砖与怪物球撞砖都会引发爆破，连环震碎相邻砖块。'),
  item('dice', '街机幸运轮', 'common', ['block'], '问号砖与星辉挡板被触发时，额外爆金币、加速或弹出黄金球。'),
  item('portable', '随身弹珠挡板', 'rare', ['block'], '重砸落地或空中挥脚时，在前方架起存在 6 秒的星辉弹珠挡板。'),
  item('charge', '挡板过载器', 'rare', ['block'], '顶砖或怪物球撞击挡板累计 5 次，激活 3.5 秒星辉霸体。'),
  item('demolition', '袋口炸弹砖', 'legendary', ['block'], '被怪物球撞倒的敌人 45% 概率留下高爆炸弹砖，再撞即清屏。'),
  item('fire', '爆炎母球徽章', 'common', ['projectile'], '踢出的怪物球燃起烈焰，直接撞穿砖墙并灼烧沿途目标。'),
  item('ice', '极寒冰壶徽章', 'common', ['projectile'], '挥脚踢击额外射出寒霜球，把前方敌人直接冻成滑行冰壶球。'),
  item('twin', '分裂子母球', 'rare', ['projectile'], '踢出的怪物球首次撞怪或撞墙时，分裂出一颗反向黄金弹珠。'),
  item('perpetual', '自动发球机', 'rare', ['projectile'], '每 5.5 秒在身边自动弹出一颗待踢的追踪黄金弹珠。'),
  item('billiards', '九球清台王', 'legendary', ['projectile'], '滚动球撞击静止球会连锁双发，且每次弹墙球速与伤害暴涨。'),
  item('midas', '点金球杆', 'common', ['greed'], '怪物球击败敌人掉币 +40%，连续拾币最高叠加 1.5 倍收益。'),
  item('talisman', '投币续命符', 'rare', ['greed'], '受击时消耗 40 金币免伤，并向两侧弹出黄金弹珠反击（每关两次）。'),
  item('blackmarket', '贵宾游戏币卡', 'common', ['greed'], '商店多一件遗物，每店首次刷新免费。'),
  item('heavy', '纯金重铅球', 'rare', ['greed'], '踢球或踩踏消耗 4 金币镀金，使该球无视护盾且伤害 +45%。'),
  item('crown', '街机大亨王冠', 'legendary', ['greed'], '每持有 100 金币全伤害 +20%（最高 +80%），旗杆奖励翻倍。'),
  item('lava', '陨石火球扣', 'legendary', ['stomp', 'projectile'], '扣杀或重砸向两侧喷射弹跳火球，并点燃附近所有怪物球。', ['stomp', 'projectile']),
  item('alchemist', '黄金弹珠台', 'legendary', ['block', 'greed'], '碎砖与挡板弹射喷出重金散弹，落地前能把敌人直接砸成球。', ['block', 'greed']),
  item('wrecking', '拆迁重锤球', 'legendary', ['projectile', 'block'], '所有怪物球无视阻力轰碎砖块、撞爆空投舱并远程撞开问号砖。', ['projectile', 'block']),
  item('windfall', '连撞大满贯', 'legendary', ['stomp', 'greed'], '偶数空中连踩或怪物球每达成双杀，当场喷出十枚大奖金币。', ['stomp', 'greed']),
];

export const STARTER_IDS: readonly Effect[] = ['fire', 'pound', 'portable', 'twin'];
export const STARTER_RELICS: readonly Relic[] = STARTER_IDS
  .map(id => RELICS.find(relic => relic.id === id))
  .filter((relic): relic is Relic => Boolean(relic));

export function countTags(relics: readonly Relic[]) {
  const counts: Record<Tag, number> = { stomp: 0, block: 0, projectile: 0, greed: 0 };
  for (const relic of relics) for (const tag of relic.tags) counts[tag]++;
  return counts;
}

export function pickPreferredTag(counts: Readonly<Record<Tag, number>>, random: () => number): Tag | undefined {
  const active = (Object.keys(TAGS) as Tag[]).filter(tag => counts[tag] > 0);
  if (!active.length) return undefined;
  const weights = active.map(tag => counts[tag] * counts[tag]);
  const total = weights.reduce((sum, w) => sum + w, 0);
  let roll = random() * total;
  for (let i = 0; i < active.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return active[i];
  }
  return active[active.length - 1];
}

export function canUnlockRelic(relic: Relic, counts: Readonly<Record<Tag, number>>) {
  if (!relic.requires) return true;
  return relic.requires.every(tag => counts[tag] >= 1) &&
    relic.requires.reduce((sum, tag) => sum + counts[tag], 0) >= 3;
}

export function relicOffer(owned: readonly Relic[], amount: number, random: () => number, luck = 0, guaranteeRare = false, excluded: readonly Relic[] = []) {
  const counts = countTags(owned);
  const eligible = RELICS.filter(relic => !owned.includes(relic) && canUnlockRelic(relic, counts));
  let pool = eligible.filter(relic => !excluded.includes(relic));
  const favoredTag = amount >= 2 ? pickPreferredTag(counts, random) : undefined;
  const result: Relic[] = [];
  for (let i = 0; i < amount; i++) {
    if (!pool.length) pool = eligible.filter(relic => !result.includes(relic));
    if (!pool.length) break;
    const roll = random();
    const rarity: Rarity = roll < 0.09 * (1 + luck) ? 'legendary' : (guaranteeRare && i === 0) || roll < 0.39 * (1 + luck) ? 'rare' : 'common';
    const matching = pool.filter(relic => relic.rarity === rarity);
    const rarer = pool.filter(relic => relic.rarity !== 'common');
    let choices = matching.length ? matching : guaranteeRare && i === 0 && rarer.length ? rarer : pool;
    if (i === 0 && favoredTag) {
      if (guaranteeRare) {
        const rareBase = matching.length && rarity !== 'common' ? matching : rarer.length ? rarer : pool;
        const rareBiased = rareBase.filter(relic => relic.tags.includes(favoredTag));
        choices = rareBiased.length ? rareBiased : rareBase;
      } else {
        const tagPool = pool.filter(relic => relic.tags.includes(favoredTag));
        if (tagPool.length) {
          const tagMatching = tagPool.filter(relic => relic.rarity === rarity);
          choices = tagMatching.length ? tagMatching : tagPool;
        }
      }
    }
    const relic = choices[Math.floor(random() * choices.length)];
    result.push(relic);
    pool = pool.filter(offer => offer !== relic);
  }
  return result;
}
