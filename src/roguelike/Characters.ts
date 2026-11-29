export type CharacterId = 'leo' | 'pip' | 'buck' | 'taro' | 'neve' | 'ji';

export const GLIDE_DURATION = 0.75;
export const GUARD_COOLDOWN = 2.4;

export interface Character {
  id: CharacterId; name: string; role: string; equipment: string; description: string;
  skin: number; accent: string; hearts: number; shield: number; coins: number;
  speed: number; jump: number; doubleJump: boolean; comboDamage: number; magnet: number; discount: number;
  trait?: 'guard' | 'glide' | 'frost';
}

export const CHARACTERS: readonly Character[] = [
  { id: 'leo', name: '工匠·里奥', role: '均衡', equipment: '精钢工帽', description: '3 心 · 顶砖范围扩大，碎砖额外掉币并震晕上方敌人。',
    skin: 0, accent: '#ffb67a', hearts: 3, shield: 0, coins: 0, speed: 1, jump: 1, doubleJump: false, comboDamage: 0, magnet: 0, discount: 1 },
  { id: 'pip', name: '疾风·皮普', role: '敏捷', equipment: '羽翼短靴', description: '2 心 · 1 护盾 · 高跳与二段跳，空中每次连踩追加 35% 伤害。',
    skin: 1, accent: '#9ddbfa', hearts: 2, shield: 1, coins: 0, speed: 1.07, jump: 1.1, doubleJump: true, comboDamage: 0.35, magnet: 0, discount: 1 },
  { id: 'buck', name: '财迷·巴克', role: '经济', equipment: '聚宝背包', description: '3 心 · 60 金币 · 金币磁铁，商店八折，每 50 金币增伤 10%（最高 +60%）。',
    skin: 2, accent: '#e9b0fa', hearts: 3, shield: 0, coins: 60, speed: 0.96, jump: 1, doubleJump: false, comboDamage: 0, magnet: 68, discount: 0.8 },
  { id: 'taro', name: '岩卫·塔洛', role: '防守', equipment: '岩晶盾',
    description: `3 心 · 1 护盾 · 在地面按下蹲短暂格挡。挡下攻击时震晕附近敌人，冷却 ${GUARD_COOLDOWN} 秒。`,
    skin: 3, accent: '#ffce89', hearts: 3, shield: 1, coins: 0, speed: 1, jump: 1, doubleJump: false, comboDamage: 0, magnet: 0, discount: 1, trait: 'guard' },
  { id: 'neve', name: '云翼·奈芙', role: '滑翔', equipment: '云帆披风',
    description: `2 心 · 1 护盾 · 下落时按住跳跃可减速滑翔，每次腾空最多 ${GLIDE_DURATION} 秒，落地恢复。`,
    skin: 4, accent: '#99edb0', hearts: 2, shield: 1, coins: 0, speed: 1, jump: 1, doubleJump: false, comboDamage: 0, magnet: 0, discount: 1, trait: 'glide' },
  { id: 'ji', name: '霜术师·霁', role: '控场', equipment: '寒晶法杖',
    description: '2 心 · 1 护盾 · 技能自带弱冰球，冰球可多反弹一次。还能用冰霜花提升伤害。',
    skin: 5, accent: '#b4a9ff', hearts: 2, shield: 1, coins: 0, speed: 1, jump: 1, doubleJump: false, comboDamage: 0, magnet: 0, discount: 1, trait: 'frost' },
];
