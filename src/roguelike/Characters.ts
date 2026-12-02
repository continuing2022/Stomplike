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
  { id: 'leo', name: '工匠·里奥', role: '机关师', equipment: '挡板扳手',
    description: '3 心 · 顶开的问号砖自动改造成「星辉弹珠挡板」，碎砖额外掉币并搭起短跳板。',
    skin: 0, accent: '#ffb67a', hearts: 3, shield: 0, coins: 0, speed: 1, jump: 1, doubleJump: false, comboDamage: 0, magnet: 0, discount: 1 },
  { id: 'pip', name: '疾风·皮普', role: '扣杀手', equipment: '羽翼球靴',
    description: '2 心 · 1 护盾 · 二段跳，飞踢扣杀与猛踢球速提高 20%，空中连踩增伤 +35%。',
    skin: 1, accent: '#9ddbfa', hearts: 2, shield: 1, coins: 0, speed: 1.08, jump: 1.1, doubleJump: true, comboDamage: 0.35, magnet: 0, discount: 1 },
  { id: 'buck', name: '财迷·巴克', role: '大亨', equipment: '聚宝袋口',
    description: '3 心 · 60 金币 · 商店八折与拾币磁铁，每持有 50 金币增伤 10%，重砸可开采金矿脉。',
    skin: 2, accent: '#e9b0fa', hearts: 3, shield: 0, coins: 60, speed: 0.97, jump: 1, doubleJump: false, comboDamage: 0, magnet: 68, discount: 0.8 },
  { id: 'taro', name: '岩卫·塔洛', role: '门将', equipment: '岩晶挡盾',
    description: `3 心 · 1 护盾 · 地面按↓或重砸落地短暂格挡，挡住攻击会把周围敌人全震成怪物球（冷却 ${GUARD_COOLDOWN}s）。`,
    skin: 3, accent: '#ffce89', hearts: 3, shield: 1, coins: 0, speed: 1, jump: 1, doubleJump: false, comboDamage: 0, magnet: 0, discount: 1, trait: 'guard' },
  { id: 'neve', name: '云翼·奈芙', role: '控球师', equipment: '云帆披风',
    description: `2 心 · 1 护盾 · 下落按住跳跃滑翔 ${GLIDE_DURATION}s，滑翔气流会牵引附近怪物球腾空跟随随时补踢。`,
    skin: 4, accent: '#99edb0', hearts: 2, shield: 1, coins: 0, speed: 1, jump: 1, doubleJump: false, comboDamage: 0, magnet: 0, discount: 1, trait: 'glide' },
  { id: 'ji', name: '霜术师·霁', role: '冰壶师', equipment: '寒晶球杖',
    description: '2 心 · 1 护盾 · 挥脚踢击附带反弹冰球，能远程将敌人直接冻成高速滑行的冰壶弹球。',
    skin: 5, accent: '#b4a9ff', hearts: 2, shield: 1, coins: 0, speed: 1, jump: 1, doubleJump: false, comboDamage: 0, magnet: 0, discount: 1, trait: 'frost' },
];
