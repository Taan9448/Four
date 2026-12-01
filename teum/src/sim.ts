// 「틈」 엔진(2026-11-18 2차, 2026-11-19 장 5분): 스토리 한 장(5분)을 지형 판 위에서 돌린다. 순수 함수 + 시드 RNG — 화면(render.ts)·입력(main.ts)과 떨어져 있어
// 테스트·봇이 그대로 돌린다. 무공은 종류(kind)마다 움직임이 정해져 있고 수치는 data — 무공·적별 코드는 없다(GAME_DESIGN 4·8절).
import { createRng, type Rng } from '../../src/engine/rng';
import rulesRaw from '../data/rules.json';
import storyRaw from '../data/story.json';
import foesRaw from '../data/foes.json';
import weaponsRaw from '../data/weapons.json';
import heroesRaw from '../data/heroes.json';
import itemsRaw from '../data/items.json';
import affixesRaw from '../data/affixes.json';
import areasRaw from '../data/zones.json';
import formsRaw from '../data/forms.json';
import abyssAffixes from '../../data/abyss_affixes.json';
import { cardSkills } from './cards';
import { blocksShot, buildTerrain, CELL, cellAt, flowDir, moveCircle, T, updateFlow, walkable, type Terrain, type TerrainDef, type TerrainStep, type ZoneStamp } from './terrain';

export type Kind = 'slash' | 'bolt' | 'wave' | 'orbit' | 'nova' | 'aura' | 'strike' | 'rain' | 'chain' | 'beam' | 'heal';
export interface WeaponLevel {
  damage: number;
  cooldown: number;
  area: number;
  count: number;
  speed: number;
  pierce: number;
  duration: number;
}
export interface WeaponDef {
  id: string;
  name: string;
  owner: string;
  kind: Kind;
  desc: string;
  color: string;
  levels: WeaponLevel[];
  /** 맞은 적에게 남기는 것: ice 느림 · fire 태움 · shock 잠깐 멈춤 · vuln 받는 피해 +25% · (2026-11-25 디버프) poison 중독 · bleed 출혈 · weaken 쇠약 · fear 공포 · silence 침묵 · root 속박 */
  element?: 'ice' | 'fire' | 'shock' | 'vuln' | Debuff;
  knock?: number;
  fx?: string;
  evolved?: boolean;
  evolve?: { with: string; into: string };
  /** 「천외귀환」 카드에서 온 무공(카드 그림이 아이콘) */
  card?: string;
  /** 카드 등급(잠김 해제 값·보스 비급 무게) */
  rarity?: string;
  /** 비전(2026-11-25): 구역 보스를 쓰러뜨려야만 얻는다 — 무공 칸 밖 비전 칸 */
  relic?: boolean;
  /** 무한 모드에만 나오는 고유 무공(2026-11-25) */
  endless?: boolean;
  /** 이펙트 변형(fx_teum_<종류>_b·_c, 2026-11-25) — 없으면 id로 고른다 */
  fxStyle?: 'a' | 'b' | 'c';
  /** 아이콘 칸 [시트, 칸](icons_teum_skills_<시트>) — 없으면 예전 순서 */
  icon?: [number, number];
  /** 자동 극(2026-11-28)의 바탕 등급(C·B·A·S · 비전) — 약한 무공일수록 크게 오른다 */
  xTier?: string;
  /** 자동 극의 바탕 무공 id(아이콘·설명을 빌린다) */
  xFrom?: string;
  /** 공격 방식(2026-12-01 forms.json) — 없으면 종류의 default */
  form?: string;
}
/** 공격 방식(forms.json): 종류 아래 움직임 · damage·cooldown·area 배율 + 방식마다 쓰는 값 */
export interface FormDef {
  kind: Kind;
  name: string;
  desc: string;
  damage: number;
  cooldown: number;
  area: number;
  [k: string]: number | string;
}
/** 플레이어가 거는 디버프(2026-11-25 rules.json debuffs) */
export type Debuff = 'poison' | 'bleed' | 'weaken' | 'fear' | 'silence' | 'root';
export const DEBUFFS: Debuff[] = ['poison', 'bleed', 'weaken', 'fear', 'silence', 'root'];
/** 저항 열쇠(rules.json resist.names) */
export type ResistKey = 'slow' | 'freeze' | 'knock' | 'burn' | 'stun' | 'vuln' | Debuff;
export interface PassiveDef {
  id: string;
  name: string;
  desc: string;
  stat: string;
  per: number;
  max: number;
  card?: string;
  rarity?: string;
  endless?: boolean;
  icon?: [number, number];
}
/** 적 탄 모양(2026-11-22 "원거리 공격이 다 똑같다"): orb 알 · arrow 화살 · flame 불덩이 · shard 얼음 조각 · spark 번개 · bubble 독 거품 · shadow 그림자 · bone 뼈 · needle 독침 · blade 검기 */
export type ShotStyle = 'orb' | 'arrow' | 'flame' | 'shard' | 'spark' | 'bubble' | 'shadow' | 'bone' | 'needle' | 'blade';
/** 탄 꾸밈: style 모양 · homing 초당 꺾는 정도(라디안) · zone 사라질 때 남기는 웅덩이 */
interface ShotMod {
  style?: ShotStyle;
  homing?: number;
  r?: number;
  zone?: { seconds: number; dps: number; radius: number; element?: string };
}
export type FoeSkill =
  | ({ kind: 'aimed'; every: number; damage: number; speed: number; color: string; fx?: string } & ShotMod)
  | ({ kind: 'fan'; every: number; count: number; spread: number; damage: number; speed: number; color: string } & ShotMod)
  | ({ kind: 'radial'; every: number; count: number; damage: number; speed: number; color: string } & ShotMod)
  /** 광역 예고(2026-11-22): line 그림자에서 인물 쪽 곧은 띠 · cone 앞쪽 부채꼴 · ring 제 둘레 고리 충격파 · lob 인물 자리에 던져 웅덩이 */
  | { kind: 'line'; every: number; damage: number; len: number; width: number; delay: number; color: string }
  | { kind: 'cone'; every: number; damage: number; radius: number; spread: number; delay: number; color: string; range?: number }
  | { kind: 'ring'; every: number; damage: number; radius: number; width: number; delay: number; color: string; range?: number }
  | { kind: 'lob'; every: number; damage: number; radius: number; delay: number; color: string; zone?: { seconds: number; dps: number; radius: number; element?: string } }
  /** 돕는 기술: heal 둘레 그림자 체력 회복 · shield 둘레 그림자가 받는 피해 줄임 · burrow 땅속으로 숨었다가 인물 곁에서 솟는다 */
  | { kind: 'heal'; every: number; radius: number; amount: number }
  | { kind: 'shield'; every: number; radius: number; seconds: number; mul: number }
  | { kind: 'burrow'; every: number; delay: number; radius: number; damage: number; color: string }
  | { kind: 'slam'; every: number; damage: number; radius: number; delay: number; color: string; count: number; fx?: string }
  | { kind: 'charge'; every: number; damage: number }
  | { kind: 'summon'; every: number; foe: string; count: number };
export interface FoeDef {
  id: string;
  name: string;
  ref?: string;
  sprite: string;
  role: string;
  hp: number;
  speed: number;
  damage: number;
  xp: number;
  radius: number;
  scale: number;
  rank?: 'elite' | 'boss';
  move?: 'chase' | 'charge' | 'ranged' | 'burst';
  fly?: boolean;
  element?: string;
  skills?: FoeSkill[];
  /** 자폭(2026-11-22): 가까우면 내달려 불이 붙고 delay초 뒤 radius 안을 터뜨린다(다른 그림자도 다친다) */
  fuse?: FuseDef;
  /** 쓰러지면 작은 것 n으로 갈라진다 */
  split?: number;
  /** 특수 그림자(2026-11-22): 장 무리와 따로 from장(0부터)부터 섞여 나온다 */
  special?: { from: number; weight: number };
  /** Codex 그림이 오기 전에 쓸 「천외귀환」 그림 */
  fallback?: string;
  /** 다른 그림자 탄이 아닌 제 몸 빛(변종·속성 색) */
  tint?: string;
  /** 구역 보스(2026-11-25 zones.json): 구역 밖으로는 쫓아오지 않는다 */
  area?: boolean;
  /** 저항 0~1(1 면역, 2026-11-25) — 일반 그림자는 없다 */
  resist?: Partial<Record<ResistKey, number>>;
  /** 경험치 보석 등급(rules.json gems.tiers id) — 없으면 몫·급으로 */
  gem?: string;
}
export interface FuseDef {
  range: number;
  delay: number;
  radius: number;
  damage: number;
  sprint: number;
}
/** 변종(rules.json variants, 2026-11-22 사용자 "강화된 적·특성 적·속성 적·자폭병"): 보통 그림자에 덧붙는 성질 */
export interface VariantDef {
  id: string;
  name: string;
  color: string;
  weight: number;
  from?: number;
  hp?: number;
  damage?: number;
  speed?: number;
  scale?: number;
  xp?: number;
  armor?: number;
  regen?: number;
  split?: number;
  element?: 'fire' | 'ice' | 'shock' | 'poison';
  fuse?: FuseDef;
  firm?: boolean;
  shots?: { every: number; speed: number; damage: number; style: ShotStyle };
}
export interface HeroDef {
  id: string;
  name: string;
  title: string;
  sprite: string;
  /** 「틈」 전용 옆 그림(대기·걷기·쓰러짐) — 그림이 오면 sprite 대신 쓴다. 8방향은 sprite 그대로(2026-11-24 카일 붉은 검·눈꽃 방패) */
  side?: string;
  stand: string;
  hp: number;
  speed: number;
  armor?: number;
  start: string;
  pool: string[];
  /** 보법(오른쪽 아래 첫 단추) — 인물마다 다르다(2026-11-21) */
  dash: { kind: 'cut' | 'charge' | 'blink' | 'stomp'; name: string; glyph: string; desc: string; cooldown: number; damage?: number; radius?: number; knock?: number; shield?: number; distance?: number; slow?: number; stun?: number };
  /** 마지막 기술(둘째 단추) */
  ult: {
    id: string;
    name: string;
    kind: 'waves' | 'vow' | 'starfall' | 'quake';
    glyph: string;
    desc: string;
    damage: number;
    heal?: number;
    color: string;
    waves?: number;
    waveDamage?: number;
    shield?: number;
    pulse?: number;
    pulseRadius?: number;
    pulseDamage?: number;
    count?: number;
    seconds?: number;
    radius?: number;
    stun?: number;
    armor?: number;
  };
  unlock: null | { kind: 'chapter'; chapter: number; text: string };
}
type Role = 'main' | 'fast' | 'tank' | 'ranged' | 'fly' | 'prev';
interface SpawnDef {
  from: number;
  to: number;
  rate: [number, number];
  mix: Partial<Record<Role, number>>;
}
export interface TimelineEvent {
  at: number;
  kind: 'swarm' | 'ring' | 'bigwave' | 'mid' | 'boss' | 'rain' | 'blizzard' | 'golden' | 'fog' | 'frenzy' | 'xp' | 'surge' | 'ambush' | 'treasure' | 'place' | 'supply';
  /** 돌발 이벤트 id(random) */
  id?: string;
  item?: string;
  mul?: number;
  xp?: number;
  hp?: number;
  role?: Role;
  mix?: Partial<Record<Role, number>>;
  count?: number;
  text: string;
  dur?: number;
  every?: number;
  damage?: number;
  radius?: number;
  color?: string;
  slow?: number;
}
export interface ChapterDef {
  id: string;
  name: string;
  stage: string;
  line: string;
  ground: string;
  terrain: string;
  cg: string;
  /** 바닥 · 바닥 무늬 · 벽 · 위험(용암·물·허공) */
  color: [string, string, string, string];
  terrainDef: TerrainDef;
  roles: Record<Role, string[]> & { mid: string; boss: string };
  hp: number;
  dmg: number;
  rate: number;
  extra: TimelineEvent[];
  /** 장 대표 기믹(2026-11-21) */
  gimmick?: Gimmick;
  /** 안개 속 비석 이야기 조각 */
  steles?: string[];
  /** 그리기 결(2026-11-22): rift = 무한 모드 전용 「갈라진 들」(둥근 균열·바위 조각, 칸 네모 없이) */
  style?: 'rift';
  /** 무늬 시트(Codex tex_teum_rift: 땅 · 오염된 땅 · 바위 · 허공) */
  tex?: string;
}
export interface Gimmick {
  kind: 'gust' | 'howl' | 'lava' | 'whiteout' | 'hands' | 'eclipse' | 'alley' | 'palm' | 'meteor' | 'collapse';
  name: string;
  text: string;
  every: number;
  dur?: number;
  force?: number;
  count?: number;
  cells?: number;
  warn?: number;
  slow?: number;
  radius?: number;
  damage?: number;
  delay?: number;
}
/** 정예 수식어(data/affixes.json + 「천외귀환」 심연 이름·글자) */
export interface AffixDef {
  id: string;
  name: string;
  glyph: string;
  desc: string;
  hp?: number;
  speed?: number;
  damage?: number;
  poison?: number;
  thorns?: number;
  split?: number;
  chill?: number;
  steadfast?: boolean;
  noBoss?: boolean;
  deathSlam?: { radius: number; damage: number; delay: number };
}
const abyssName = new Map((abyssAffixes as { id: string; name: string; glyph: string }[]).map((a) => [a.id, a]));
export const AFFIXES: AffixDef[] = (affixesRaw.affixes as Omit<AffixDef, 'name' | 'glyph'>[]).map((a) => ({ ...a, name: abyssName.get(a.id)?.name ?? a.id, glyph: abyssName.get(a.id)?.glyph ?? '?' }));
const AFFIX = new Map(AFFIXES.map((a) => [a.id, a]));

export const RULES = rulesRaw as unknown as {
  player: { hp: number; speed: number; radius: number; pickup: number; hurtCooldown: number; slots: { weapons: number; passives: number } };
  dash: { duration: number; speed: number; cooldown: number; graze: { radius: number; damage: number } };
  ult: { max: number; kill: number; elite: number; boss: number; radius: number; scale: { base: number; perMin: number; perChapter: number; max: number }; rankMul: { boss: number; elite: number }; rankCap: { boss: number; elite: number } };
  xp: { base: number; perLevel: number; square: number };
  foes: { max: number; spawnRadius: [number, number]; despawn: number; hpPerMinute: number; overtimeDamagePerMinute: number; separation: number };
  props: { hp: number };
  /** 장이 오를수록 이미 어려운 채 시작(2026-11-21) */
  story: { warmSeconds: number; warmMax: number; openWave: { base: number; perChapter: number } };
  /** 무공 해금(2026-11-21): 카드 무공·심법은 잠겨 있다 — 보스·중간 보스·비급·무공서고 */
  unlock: { boss: number; mid: number; rarityWeight: Record<string, number>; ownWeight: number; price: Record<string, number>; shop: { offers: number; reroll: number } };
  build: { bookMax: number; bookAuto: number; reroll: number; banish: number; skip: number; skipGold: number; partnerWeight: number };
  sets: Record<'fire' | 'ice' | 'shock' | 'vuln', { need: number; name: string; desc: string; damage?: number; radius?: number; mul?: number; frac?: number; range?: number }>;
  upgrades: { list: { id: string; name: string; desc: string; per: number; cost: number[]; icon?: [string, number] }[] };
  /** 극 자동 생성(2026-11-28) — 정해 둔 각성이 없는 무공 · 비전 10레벨과 극 */
  evolveAuto: {
    with: Record<string, string>;
    tiers: { upTo: number; grade: string; damage: number; cooldown: number; count: number; area: number; floor: number; line: string }[];
    countKinds: string[];
    ref: { at: number; mul: number };
    cap: number;
    relic: { levels: number; step: { damage: number; cooldown: number; area: number }; x: { damage: number; cooldown: number; count: number; area: number } };
  };
  counter: { window: number; might: number; slowmo: number; ult: number; shotRadius: number; cooldown: number; grazeUlt: number };
  explore: { steles: number; altars: number; merchants: number; minDist: number; reward: number; gold: number; altar: { seconds: number; base: number; perChapter: number; chests: number } };
  fall: { rank: number; every: number };
  vault: { cells: number };
  affix: { count: number; lateFrom: number; lateCount: number };
  boss: { phases: number[]; haste: number; speed: number; summon: number; arena: number; spawn: [number, number]; phasesFrom: number };
  endless: {
    slots: { weapons: number; passives: number };
    hp: { perMin: number; sq: number };
    dmg: { perMin: number; sq: number };
    spawn: { base: number; perMin: number; max: number };
    event: [number, number];
    boss: { aoeFrom: number; every: number; first: number; enrage: number; speed: number; damage: number; skillHaste: number; crowdSpeed: number; crowdSpawn: number; rampEvery: number; ramp: number; hpBase: number; hpPerStage: number; escort: [number, number]; dmgBase: number; dmgPerStage: number };
    shop: { every: number; stay: number; skills: number };
    dojo: { every: number; stay: number };
    /** 판마다 무작위 무공 풀(2026-11-22 사용자 "무한 모드 무공은 무작위 — 직업 특성은 지킨다, 40~50종") */
    pool: { weapons: [number, number]; passives: [number, number]; own: number; unique: { weapons: [number, number]; passives: [number, number] } };
    /** 상인·수련소가 파는 다른 문파 무공 값 배율 */
    foreignPrice: number;
    chests: number;
    /** 판 곳곳에 상자가 새로 놓이는 간격(초) · 정예가 상자를 떨굴 확률(2026-11-28) */
    chestEvery: number;
    eliteChest: number;
    secrets: { steles: number; altars: number; merchants: number };
    dojoPrices: { buy: number; buyPerMin: number; up: number; upPerLv: number; sell: number };
  };
  /** 안개(2026-11-19 사용자 "맵이 전부 밝혀진 채 시작하면 안 된다"): 인물 둘레 cells칸을 every초마다 밝힌다 */
  sight: { cells: number; every: number };
  /** 변종(2026-11-22): 보통 그림자가 이 확률로 변종이 된다(장·분마다 오른다) */
  resist: { names: Record<ResistKey, string> };
  debuffs: {
    poison: { seconds: number; dps: number };
    bleed: { seconds: number; perStack: number; maxStacks: number };
    weaken: { seconds: number; mul: number };
    fear: { seconds: number; speed: number };
    silence: { seconds: number };
    root: { seconds: number };
    names: Record<Debuff, string>;
    colors: Record<Debuff, string>;
  };
  gems: { tiers: { id: string; name: string; color: string }[]; byRole: Record<string, string> };
  variants: { chance: { base: number; perChapter: number; perMin: number; max: number; endlessFrom: number }; list: VariantDef[]; element: Record<string, { trail?: { every: number; radius: number; seconds: number; dps: number }; deathZone?: { radius: number; seconds: number; dps: number }; chill?: number; poison?: number; zap?: { every: number; range: number; delay: number; damage: number; width: number }; deathRing?: { radius: number; delay: number; damage: number } }> };
  /** 특수 그림자(2026-11-22): 장 무리 대신 이 확률로 섞인다 */
  specials: { chance: { base: number; perChapter: number; perMin: number; max: number; endlessFrom: number } };
};
/** 저항(0~1): 일반 그림자는 0 */
export const resistOf = (f: { def: FoeDef }, k: ResistKey): number => Math.max(0, Math.min(1, f.def.resist?.[k] ?? 0));
/** 경험치 보석 등급 번호: foes.json gem → 몫·급 */
export function gemTierOf(def: FoeDef): number {
  const G = RULES.gems;
  const key = def.gem ?? (def.rank === 'boss' ? G.byRole.boss : def.area ? G.byRole.zboss : def.role === 'nest' ? G.byRole.nest : def.rank === 'elite' ? G.byRole.mid : def.special ? G.byRole.special : (G.byRole[def.fly ? 'fly' : def.role] ?? G.byRole.main));
  return Math.max(0, G.tiers.findIndex((t) => t.id === key));
}
export const STORY = storyRaw as unknown as {
  difficulties: Difficulty[];
  /** 무한 모드 판(2026-11-21) */
  endless: { name: string; line: string; ground: string; terrain: string; cg: string; color: [string, string, string, string]; terrainDef: TerrainDef; style?: 'rift'; tex?: string };
  timeline: { length: number; spawns: SpawnDef[]; events: TimelineEvent[]; chests: { every: number; min: number; max: number }; jitter: { seconds: number; roles: Record<string, Role[]> } };
  chapters: ChapterDef[];
  /** 돌발 이벤트(2026-11-21): 장마다 시드로 몇 개를 고른다 */
  random: { count: [number, number]; window: [number, number]; gap: number; events: (TimelineEvent & { id: string; weight: number })[] };
};
/** 스토리 난이도(2026-11-21 노말/하드): 그림자 체력·공격·무리 배율, 시계 앞당김 더하기, 정예 수식어 더하기, 보스 단계가 시작되는 장 */
export interface Difficulty {
  id: string;
  name: string;
  open: boolean;
  note?: string;
  hp: number;
  dmg: number;
  rate: number;
  warm: number;
  affix: number;
  phasesFrom: number;
}
/** 줍는 것(data/items.json) — ops는 기본 동작(useItem)만 */
export type ItemOp =
  | { op: 'heal'; amount?: number; full?: boolean }
  | { op: 'maxhp'; amount: number }
  | { op: 'magnet' }
  | { op: 'bomb'; damage: number; radius: number }
  | { op: 'freeze'; seconds: number }
  | { op: 'gold'; min: number; max: number }
  | { op: 'shield'; seconds: number }
  | { op: 'buff'; stat: 'might' | 'haste' | 'speed' | 'area'; mul: number; seconds: number }
  | { op: 'reveal'; cells: number }
  | { op: 'xp'; frac: number }
  | { op: 'storm'; count: number; seconds: number; damage: number; radius: number; color: string }
  | { op: 'purge' }
  | { op: 'random'; pool?: 'blessing' }
  | { op: 'field'; seconds: number; radius: number; damage: number; element?: WeaponDef['element']; color: string }
  | { op: 'push'; radius: number; force: number; damage: number }
  | { op: 'slowfoes'; seconds: number; mul: number }
  | { op: 'unlock'; count: number }
  | { op: 'shop'; count: number; skills?: number }
  | { op: 'ambush'; count: number }
  | { op: 'chest' }
  | { op: 'stele' }
  | { op: 'trial' }
  | { op: 'skillshop'; count: number }
  | { op: 'sacrifice'; frac: number };
/** 줍는 것 기본 동작 이름 전부 — 데이터(items.json·zones.json)가 없는 이름을 쓰면 테스트가 잡는다(2026-11-26 제단 sacrifice 누락) */
export const ITEM_OPS: Record<ItemOp['op'], true> = {
  heal: true, maxhp: true, magnet: true, bomb: true, freeze: true, gold: true, shield: true, buff: true, reveal: true, xp: true,
  storm: true, purge: true, random: true, field: true, push: true, slowfoes: true, unlock: true, shop: true, ambush: true,
  chest: true, stele: true, trial: true, skillshop: true, sacrifice: true,
};
export interface ItemDef {
  id: string;
  name: string;
  desc: string;
  glyph: string;
  color: string;
  icon?: [string, number];
  drop?: number;
  prop?: number;
  event?: boolean;
  /** 장소(2026-11-22 "상인·수련소는 줍는 것이 아니라 장소 — 안에 NPC가 판다"): 들어가면(radius) 가게가 열리고 사라지지 않는다. stay초 뒤 떠난다(무한 모드) */
  place?: { radius: number; npc: string; name: string };
  ops: ItemOp[];
}
/** 구역(2026-11-25 사용자 "맵에 특성이 없다 — 악마 관련 성 4~5, 엑스트라 보스, 잡으면 특별한 스킬, 매판 다르게") — zones.json */
export type AreaAura =
  | { kind: 'pull'; every: number; force: number; sight: number }
  | { kind: 'tyrant'; speed: number; xp: number }
  | { kind: 'drain'; perSec: number; heal: number }
  | { kind: 'revive'; chance: number }
  | { kind: 'chill'; speed: number }
  | { kind: 'geyser'; every: number; damage: number; radius: number; delay: number }
  | { kind: 'echo'; every: number; count: number }
  | { kind: 'poison'; seconds: number };
export interface AreaDef {
  id: string;
  name: string;
  line: string;
  color: string;
  ground: string;
  tex: string;
  props: string;
  aura: AreaAura;
  inner: TerrainStep[];
  foes: string[];
  boss: string;
  relic: string;
}
export interface MapEventDef {
  id: string;
  kind: 'horde' | 'trap' | 'nest' | 'portal' | 'rescue' | 'camp' | 'golden' | 'item';
  name?: string;
  text?: string;
  weight: number;
  trigger?: number;
  count?: [number, number];
  perChapter?: number;
  dur?: number;
  every?: number;
  damage?: number;
  radius?: number;
  delay?: number;
  area?: number;
  foe?: string;
  seconds?: number;
  spawn?: number;
  chests?: number;
  ops?: ItemOp[];
  done?: string;
  hp?: number;
  item?: string;
}
type Range = [number, number];
export const AREAS = areasRaw as unknown as {
  count: { story: Range; endless: Range };
  half: { story: Range; endless: Range };
  minStart: number;
  gap: number;
  gates: Range;
  gateWidth: number;
  minions: number;
  ambush: { story: Range; endless: Range; perChapter: number };
  leash: { regen: number; speed: number; margin: number };
  boss: { hpPerChapter: number; endlessHpPerMin: number; dmgPerChapter: number; respawn: number; gold: Range; killStep: { hp: number; damage: number } };
  relicSlots: number;
  reward: { xp: number };
  zones: AreaDef[];
  eventCount: { story: Range; endless: Range };
  eventMinDist: number;
  endlessRefill: { every: number; count: number; minDist: number };
  events: MapEventDef[];
};
/** 판 위의 구역 하나 */
export interface AreaSite {
  def: AreaDef;
  /** 가운데(세계 좌표) · 반 너비(px) · 칸 좌표 */
  x: number;
  y: number;
  half: number;
  cx: number;
  cy: number;
  /** 성문 쪽(0 위 · 1 오른쪽 · 2 아래 · 3 왼쪽) · 반 너비(칸) */
  gates: number[];
  hc: number;
  /** 들어가 봤나(첫 입장 매복·보스) · 지도에 보이나 · 보스 · 넘겼나 · (무한) 다시 깨어날 때 · 다음 특성 때 */
  entered: boolean;
  seen: boolean;
  boss: Foe | null;
  cleared: boolean;
  respawnAt: number;
  /** 이 구역 보스를 쓰러뜨린 횟수(무한 모드 — 다시 깨어날수록 ×2·×3·×4 …) */
  kills?: number;
  nextAura: number;
}
/** 맵 이벤트 하나(안개 속 자리) */
export interface MapEvent {
  def: MapEventDef;
  x: number;
  y: number;
  state: 'idle' | 'active' | 'done';
  until: number;
  next: number;
  progress: number;
  foe?: number;
}

const ITEM_DATA = itemsRaw as unknown as { items: ItemDef[]; blessing: ItemOp[]; prices: Record<string, number> };
export const ITEMS = new Map(ITEM_DATA.items.map((i) => [i.id, i]));
export const ITEM_PRICES = ITEM_DATA.prices;
export const FOES = new Map((foesRaw.foes as unknown as FoeDef[]).map((f) => [f.id, f]));
// 손으로 맞춘 무공·심법(weapons.json) + 「천외귀환」 카드 286장에서 바꾼 것(cards.ts, 2026-11-19 스킬 10배)
const handWeapons = weaponsRaw.weapons as unknown as WeaponDef[];
const handPassives = weaponsRaw.passives as PassiveDef[];
const fromCards = cardSkills(new Set([...handWeapons.map((w) => w.name), ...handPassives.map((p) => p.name)]), Object.fromEntries(handPassives.map((p) => [p.id, p.name])));
export const WEAPONS = new Map([...handWeapons, ...fromCards.weapons].map((w) => [w.id, w]));
// 공격 방식(2026-12-01 forms.json)
const FORM_DATA = formsRaw as unknown as { default: Record<Kind, string>; forms: Record<string, FormDef> };
export const FORMS = new Map(Object.entries(FORM_DATA.forms));
export const DEFAULT_FORM = FORM_DATA.default;
/** 무공의 공격 방식 id(없거나 종류가 다르면 그 종류의 기본) */
export function formOf(d: WeaponDef): string {
  return d.form && FORMS.get(d.form)?.kind === d.kind ? d.form : DEFAULT_FORM[d.kind];
}
/** 방식마다 쓰는 값 */
const fv = (fm: FormDef, k: string, dflt: number): number => (typeof fm[k] === 'number' ? (fm[k] as number) : dflt);
autoEvolve();

/** 바탕 힘: 마지막 레벨의 피해 × 개수 × 범위 × 관통 / 대기 — 극 등급(약할수록 크게)과 바닥값을 정한다 */
function weaponPower(w: WeaponDef): number {
  const t = w.levels[w.levels.length - 1];
  return (t.damage * Math.max(1, t.count) * t.area * (1 + t.pierce * 0.15)) / Math.max(0.2, t.cooldown);
}
/** 극 레벨 하나: 마지막 레벨에 배율 */
function xLevel(kind: string, top: WeaponLevel, m: { damage: number; cooldown: number; count: number; area: number }): WeaponLevel {
  const EA = RULES.evolveAuto;
  return {
    ...top,
    damage: Math.max(1, Math.round(top.damage * m.damage)),
    cooldown: Math.round(top.cooldown * m.cooldown * 100) / 100,
    count: top.count + (EA.countKinds.includes(kind) ? m.count : 0),
    area: Math.round(top.area * m.area * 100) / 100,
    duration: kind === 'orbit' || kind === 'rain' ? Math.round(top.duration * 1.3 * 100) / 100 : top.duration,
  };
}
/**
 * 극 자동 생성(2026-11-28 사용자 "모든 무기가 극으로 · 시작 무기도 극 · C/D급은 약하지만 극이 되면 강해지는 메커니즘 · 4대 천왕 무기 10강 → 11강 극" → 같은 날 「강화 3번 + 극 1번」):
 * ① 정해 둔 각성이 없는 무공(손으로 맞춘 것 · 카드 · 인물 시작 무공)에 「<이름> · 극」을 만들어 evolve를 단다 — 짝은 종류별 심법(rules.json evolveAuto.with).
 *    바탕 힘 순위로 등급(C·B·A·S)을 매겨 약할수록 배율이 크고, 기준 힘(ref)의 floor배 이상 · cap배 이하로 피해를 맞춘다 — 약할수록 바닥이 높아 극에서는 C급이 S급과 맞먹는다.
 * ② 비전(구역 보스 무공)은 relic.levels(4)에 맞추고, 「<이름> · 극」(relic.x)을 만든다 — 비전은 구역 보스를 다시 쓰러뜨릴 때만 오르고, 끝 레벨에서 한 번 더면 극.
 */
function autoEvolve(): void {
  const EA = RULES.evolveAuto;
  const base = [...WEAPONS.values()].filter((w) => !w.evolved && !w.relic);
  const powers = base.map(weaponPower).sort((a, b) => a - b);
  const pct = (v: number) => powers.filter((p) => p <= v).length / powers.length;
  const ref = powers[Math.min(powers.length - 1, Math.floor(powers.length * EA.ref.at))] * EA.ref.mul;
  const passiveName = (id: string) => handPassives.find((p) => p.id === id)?.name ?? id;
  for (const w of base) {
    if (w.evolve) continue;
    const partner = EA.with[w.kind];
    if (!partner || WEAPONS.has(`${w.id}_x`)) continue;
    const tier = EA.tiers.find((t) => pct(weaponPower(w)) <= t.upTo) ?? EA.tiers[EA.tiers.length - 1];
    const lv = xLevel(w.kind, w.levels[w.levels.length - 1], tier);
    const x: WeaponDef = { ...w, id: `${w.id}_x`, name: `${w.name} · 극`, levels: [lv], evolved: true, evolve: undefined, xTier: tier.grade, xFrom: w.id, desc: `극 — ${w.name} 최대 레벨 + 「${passiveName(partner)}」 심법(상자). ${tier.line}.` };
    // 약할수록 바닥이 높다(C급 극 ≈ S급 극), 모든 극은 상한 아래
    const p = weaponPower(x);
    const want = Math.min(ref * EA.cap, Math.max(p, ref * tier.floor));
    if (want !== p) lv.damage = Math.max(1, Math.round(lv.damage * (want / p)));
    w.evolve = { with: partner, into: x.id };
    WEAPONS.set(x.id, x);
  }
  const R = EA.relic;
  for (const w of [...WEAPONS.values()].filter((d) => d.relic && !d.evolved)) {
    // 기본 레벨이 더 많으면 처음·끝을 남기고 고르게 골라 줄인다(5 → 4: 1·2·4·5)
    if (w.levels.length > R.levels) w.levels = Array.from({ length: R.levels }, (_, i) => w.levels[Math.round((i * (w.levels.length - 1)) / (R.levels - 1))]);
    while (w.levels.length < R.levels) {
      const t = w.levels[w.levels.length - 1];
      const n = w.levels.length + 1;
      w.levels.push({ ...t, damage: Math.round(t.damage * (1 + R.step.damage)), cooldown: Math.round(t.cooldown * R.step.cooldown * 100) / 100, area: Math.round((t.area + R.step.area) * 100) / 100, count: t.count + (n % 2 === 0 && EA.countKinds.includes(w.kind) ? 1 : 0) });
    }
    if (!WEAPONS.has(`${w.id}_x`)) WEAPONS.set(`${w.id}_x`, { ...w, id: `${w.id}_x`, name: `${w.name} · 극`, levels: [xLevel(w.kind, w.levels[w.levels.length - 1], R.x)], evolved: true, xTier: '비전', xFrom: w.id, desc: `비전의 극 — 레벨 ${R.levels}에서 구역 보스를 한 번 더 쓰러뜨리면. ${w.desc.replace(/^비전 — /, '')}` });
  }
}
export const PASSIVES = new Map([...handPassives, ...fromCards.passives].map((p) => [p.id, p]));
export const HEROES = heroesRaw.heroes as unknown as HeroDef[];
export const CHAPTER_LENGTH = STORY.timeline.length;

export const DT = 1 / 60;

export interface Foe {
  uid: number;
  def: FoeDef;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  damage: number;
  vx: number;
  vy: number;
  hitAt: number;
  slowUntil: number;
  burnUntil: number;
  stunUntil: number;
  vulnUntil: number;
  /** 기술마다 다음 쓸 때 */
  skillAt: number[];
  /** 돌진: 끝나는 때 */
  dashUntil: number;
  dashAt: number;
  /** 터지는 놈: 불이 붙은 때 */
  fuseAt: number;
  dead: boolean;
  boss?: boolean;
  /** 중간 보스(잡으면 비급) */
  mid?: boolean;
  /** 정예(매복·저주 상자): 상자를 떨군다 */
  elite?: boolean;
  /** 금빛 그림자: 이때까지 달아나다 사라진다 */
  golden?: number;
  /** 정예 수식어 id */
  affixes?: string[];
  /** 보스 단계(0부터) */
  phase?: number;
  /** 위험 칸에 빠진 때(정예·보스는 every초에 한 번만 큰 피해) */
  fellAt?: number;
  /** 나온 때(무한 모드 보스 광폭화) */
  bornAt?: number;
  /** 광폭화(무한 모드) */
  enraged?: boolean;
  /** 이 그림자의 기술(탄·예고 원) 피해 배율(무한 모드 보스) */
  dmgMul?: number;
  /** 작은 그림자(갈라진 것): 다시 갈라지지 않는다 */
  small?: boolean;
  /** 변종 id · 속성(변종이나 정의) */
  variant?: string;
  element?: string;
  /** 크기 배율(변종) */
  scale?: number;
  /** 방패 그림자가 씌운 보호: 이때까지 받는 피해 ×guardMul */
  guardUntil?: number;
  guardMul?: number;
  /** 땅속(burrow): 이때 솟는다 — 그 전엔 맞지 않고 닿지 않는다 */
  burrowUntil?: number;
  /** 불타는 그림자가 다음에 불 자국을 남길 때 · 번개 품은 그림자가 다음에 번개를 칠 때 */
  trailAt?: number;
  zapAt?: number;
  /** 구역 보스: 지키는 구역 번호(s.areas) */
  area?: number;
  /** 맵 이벤트로 나온 것(둥지·야영지) */
  mapEvent?: number;
  /** 플레이어가 건 디버프(2026-11-25): 끝나는 때 · 출혈 겹 · 다음 독·출혈 피해 때 */
  debuff?: Partial<Record<Debuff, number>>;
  bleedStacks?: number;
  dotAt?: number;
  /** 마지막 기술: 이번 한 번(ultCast)에 받은 피해(보스·정예 상한) */
  ultCast?: number;
  ultDealt?: number;
}
export interface Shot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  damage: number;
  life: number;
  color: string;
  weapon?: string;
  pierce: number;
  hit?: Set<number>;
  element?: WeaponDef['element'];
  knock?: number;
  /** 적 탄 모양 · 따라옴 · 끝에 남기는 웅덩이(2026-11-22) */
  style?: ShotStyle;
  homing?: number;
  zone?: { seconds: number; dps: number; radius: number; element?: string };
  /** 내 탄의 공격 방식(forms.json) · 난 뒤 시간 · 처음 각도·크기 · 되돌아오는 중 · 남은 튕김 · 다음 지짐 */
  form?: string;
  age?: number;
  a0?: number;
  r0?: number;
  back?: boolean;
  bounces?: number;
  zapAt?: number;
  life0?: number;
}
/** 적이 남긴 웅덩이(불·독·서리): 안에 있으면 0.5초마다 피해(방어 무시 작은 피해) */
export interface FoeZone {
  x: number;
  y: number;
  r: number;
  dps: number;
  until: number;
  born: number;
  element: string;
  next: number;
}
export interface Zone {
  x: number;
  y: number;
  r: number;
  damage: number;
  until: number;
  every: number;
  next: number;
  weapon: string;
  color: string;
  element?: WeaponDef['element'];
  /** 공격 방식(2026-12-01): storm 몸 둘레를 돈다 · mine 밟으면 터진다 · volley 작은 화살이 꽂힌다 · pillar 빛기둥 · trail 발자취 */
  form?: string;
  ang?: number;
}
/** 내 무공의 늦게 맞는 한 방(연속 베기·운석·줄벼락·휩쓸기) */
export interface WeaponHit {
  at: number;
  op: 'slash' | 'line' | 'circle';
  weapon: string;
  follow?: boolean;
  x: number;
  y: number;
  angle: number;
  r: number;
  arc: number;
  len: number;
  w: number;
  damage: number;
  knock: number;
  element?: WeaponDef['element'];
  color: string;
  form: string;
  evo?: boolean;
}
/** 붉게 예고한 원(내려찍기·낙석·화살비) — at에 맞는다 */
export interface Slam {
  x: number;
  y: number;
  r: number;
  damage: number;
  born: number;
  at: number;
  color: string;
  fx?: string;
  /** 모양(2026-11-22): circle(기본) · line(x,y에서 angle로 len, 반폭 w) · cone(반지름 r, 반각 w) · ring(r0~r) */
  shape?: 'circle' | 'line' | 'cone' | 'ring';
  angle?: number;
  len?: number;
  w?: number;
  r0?: number;
  /** 떨어진 뒤 남기는 웅덩이 */
  zone?: { seconds: number; dps: number; radius: number; element?: string };
  /** 그림자도 다친다(자폭) */
  hurtsFoes?: boolean;
  /** 이 그림자가 떨어뜨리는 것(땅굴: 솟는 자리) */
  owner?: number;
}
export interface Gem {
  x: number;
  y: number;
  xp: number;
  pulled: boolean;
  taken?: boolean;
  /** 끌려온 시간(곡선) */
  pt?: number;
  /** 보석 등급(rules.json gems.tiers 번호, 2026-11-25) */
  tier?: number;
}
/** items.json의 id */
export type ItemKind = string;
export interface Item {
  x: number;
  y: number;
  kind: ItemKind;
  taken?: boolean;
  /** 안개 속 숨은 것(비석·제단·비밀 상인): 밝혀진 칸에서만 보인다 */
  hidden?: boolean;
  /** 비석 번호(장 안에서 0부터) */
  stele?: number;
  /** 장소: 떠나는 때 · 진열(처음 들어갈 때 정한다) · 지금 안에 있나 */
  until?: number;
  stock?: Choice[];
  inside?: boolean;
}
export interface Prop {
  x: number;
  y: number;
  alive: boolean;
  kind: number;
}
export interface OwnedWeapon {
  id: string;
  lv: number;
  next: number;
  touched?: Map<number, number>;
  /** 고리들(겹 고리·오므라드는 고리, 2026-12-01) */
  rings?: { at: number; hit: Set<number>; mul: number; inward: boolean; r: number; shown?: boolean }[];
  /** 호위검: 칼마다 이번 바퀴의 과녁 */
  sent?: { n: number; tx?: number; ty?: number }[];
  /** 잇기: 이어진 적 · 끝 · 다음 깎음 */
  tether?: { until: number; uids: number[]; next: number };
  /** 발자취: 다음 남길 때 */
  dropAt?: number;
}
export type FxEvent =
  | { type: 'slash'; x: number; y: number; angle: number; r: number; arc: number; color: string; evo?: boolean; wid?: string; form?: string }
  | { type: 'nova'; x: number; y: number; r: number; color: string; weapon: string; evo?: boolean; form?: string; inward?: boolean }
  | { type: 'strike'; x: number; y: number; r: number; color: string; fx?: string; evo?: boolean; wid?: string; form?: string }
  /** 내 무공이 떨어질 자리 표시(운석) */
  | { type: 'mark'; x: number; y: number; r: number; color: string; delay: number; wid?: string }
  | { type: 'hit'; x: number; y: number; damage: number; crit: boolean }
  | { type: 'kill'; x: number; y: number; foe: string; rank?: string }
  | { type: 'hurt'; damage: number }
  | { type: 'level'; level: number }
  | { type: 'chest'; text: string }
  | { type: 'item'; kind: ItemKind; x: number; y: number }
  | { type: 'graze'; x: number; y: number }
  | { type: 'ult'; x: number; y: number; fx: string; color: string }
  | { type: 'event'; text: string; kind: string }
  | { type: 'skill'; x: number; y: number; fx?: string; color: string; kind?: 'charge' | 'summon' | 'slam' | 'heal' | 'shield' | 'burrow' | 'line' | 'cone' | 'ring' | 'zone'; angle?: number; r?: number; len?: number; w?: number; r0?: number }
  | { type: 'chain'; pts: [number, number][]; color: string; evo?: boolean; wid?: string; form?: string }
  | { type: 'beam'; x: number; y: number; angle: number; len: number; w: number; color: string; evo?: boolean; wid?: string; form?: string }
  /** 상태·디버프가 새로 걸린 순간(2026-11-25 적중 그림) */
  | { type: 'status'; x: number; y: number; k: string }
  | { type: 'heal'; amount: number; wid?: string; form?: string }
  | { type: 'burst'; x: number; y: number; r: number }
  | { type: 'prop'; x: number; y: number }
  | { type: 'bomb'; x: number; y: number }
  | { type: 'freeze' }
  | { type: 'clear' }
  | { type: 'unlock'; id: string; name: string }
  | { type: 'counter'; x: number; y: number }
  | { type: 'phase'; phase: number; name: string }
  | { type: 'fall'; x: number; y: number }
  | { type: 'stele'; id: string; text: string }
  | { type: 'warn'; cells: number[]; at: number }
  | { type: 'terrain' }
  | { type: 'dash'; kind: string; x: number; y: number; x2: number; y2: number; color: string }
  | { type: 'buy'; id: string; kind: string }
  /** 소리용(2026-11-22): 결 조각 주움 · 그림자가 쏨/예고함 */
  | { type: 'gem' }
  | { type: 'foeAct'; act: 'shot' | 'warn'; x: number; y: number }
  /** 구역(2026-11-25): 들어섬(이름 띠) · 보스가 깨어남(boss) · 비전을 얻음 */
  | { type: 'area'; id: string; name: string; line: string; color: string; boss: boolean }
  | { type: 'relic'; id: string; name: string; text: string; color: string; x: number; y: number };
export interface Choice {
  /** buy: 떠돌이 상인 물건(lv = 값) · leave: 그냥 지나간다 · buyskill/upskill/sellskill: 수련소(무한 모드, lv = 값/돌려받는 금화) */
  kind: 'weapon' | 'passive' | 'food' | 'gold' | 'buy' | 'leave' | 'buyskill' | 'upskill' | 'sellskill';
  id: string;
  lv: number;
}
export interface Input {
  x: number;
  y: number;
  dash?: boolean;
  ult?: boolean;
}
/** 장을 넘어 이어 가는 것(자동 저장) */
export interface Carry {
  hero: string;
  level: number;
  xp: number;
  weapons: { id: string; lv: number }[];
  passives: [string, number][];
  bonusHp: number;
  gold: number;
  kills: number;
  playTime: number;
  /** 봉인한 것(장을 넘어도 이어 간다) */
  banished?: string[];
}
export interface State {
  seed: string;
  rng: Rng;
  hero: HeroDef;
  chapter: ChapterDef;
  chapterIndex: number;
  terrain: Terrain;
  t: number;
  player: {
    x: number;
    y: number;
    hp: number;
    maxHp: number;
    facing: number;
    moving: boolean;
    hurtUntil: number;
    dashUntil: number;
    dashReady: number;
    dashX: number;
    dashY: number;
    grazed: Set<number>;
    /** 이때까지 어떤 공격도 받지 않는다(금강부·서약·보법) */
    shieldUntil: number;
    /** 보법이 움직이는 종류인가(점멸은 제자리 무적만) */
    dashMove: boolean;
    /** 내려찍기: 보법이 끝나면 터진다 */
    stompPending: boolean;
    dashFromX: number;
    dashFromY: number;
  };
  level: number;
  xp: number;
  weapons: OwnedWeapon[];
  passives: Map<string, number>;
  bonusHp: number;
  foes: Foe[];
  /** 적이 남긴 웅덩이(불·독·서리, 2026-11-22) · 다음에 웅덩이가 다치게 하는 때 */
  foeZones: FoeZone[];
  zoneHurtAt: number;
  shots: Shot[];
  zones: Zone[];
  slams: Slam[];
  gems: Gem[];
  items: Item[];
  props: Prop[];
  ult: number;
  kills: number;
  chapterKills: number;
  gold: number;
  playTime: number;
  bossKills: string[];
  boss: Foe | null;
  pending: Choice[] | null;
  queuedLevels: number;
  nextEvent: number;
  events: FxEvent[];
  result: null | 'clear' | 'lose';
  uid: number;
  spawnCarry: number;
  flowAt: number;
  chestAt: number;
  freezeUntil: number;
  slowUntil: number;
  slowMul: number;
  rains: { until: number; every: number; next: number; damage: number; radius: number; color: string }[];
  /** 화면에 보이는 반지름(무작위 낙뢰 등) */
  view: number;
  /** 가 본 칸(지도 안개) — 1이면 밝혀졌다 */
  explored: Uint8Array;
  exploredAt: number;
  /** 이 장의 시간표(공통 틀을 흔들고 돌발 이벤트를 섞은 것) */
  timeline: TimelineEvent[];
  /** 잠긴 무공·심법 id(null이면 다 열림 — 점검·봇) */
  locked: Set<string> | null;
  /** 이 장에서 새로 연 것(장 끝에 계정에 더한다) */
  unlocks: string[];
  /** 앞 장까지 모은 금화 합계(기록) — 판 금화 s.gold는 장마다 0부터 */
  goldStart: number;
  /** 잠깐 오르는 능력(질풍환·혈기단·청심환·축복·굳기) */
  buffs: { stat: string; mul: number; add: number; until: number }[];
  /** 판 전체 효과: foeSpeed 그림자 빠르기 · xp 결 조각 · spawn 무리 · fog 안개 */
  effects: { kind: 'foeSpeed' | 'xp' | 'spawn' | 'fog'; mul: number; until: number }[];
  /** 벼락·별비: 보이는 그림자 위로 every초마다 */
  storms: { until: number; every: number; next: number; damage: number; r: number; color: string; ult?: boolean }[];
  /** 서약: 둘레를 밀치며 벤다 */
  pulses: { until: number; every: number; next: number; damage: number; r: number; color: string }[];
  /** 늦게 시작한 장의 앞당김(초) */
  warm: number;
  /** 무공록: 들고 들어간 카드 무공·심법(그 밖의 카드 것은 레벨업에 안 나온다). null이면 제한 없음 */
  book: Set<string> | null;
  /** 봉인: 이번 이야기에서 다시 안 나온다 */
  banished: Set<string>;
  rerolls: number;
  banishes: number;
  skips: number;
  /** 장터 수련 레벨 */
  meta: Record<string, number>;
  /** 되살아나는 숨(장터) 남은 횟수 */
  revives: number;
  /** 중간 보스를 쓰러뜨린 순간(이어 하기 자리) */
  checkpoint: { t: number; carry: Carry } | null;
  /** 간파 반격: 이때까지 위력 ↑, slowmoUntil까지 시간 느려짐(화면) */
  counterUntil: number;
  counterReadyAt: number;
  slowmoUntil: number;
  grazeCombo: number;
  /** 수련 제단 도전 */
  trial: { until: number; goal: number; start: number } | null;
  exploredCount: number;
  exploreRewarded: boolean;
  /** 이 장에서 읽은 비석 id */
  steles: string[];
  /** 지형이 바뀐 횟수(기믹·보스 아레나 — 지도 다시 그리기) */
  terrainRev: number;
  gimmickAt: number;
  /** 곧 바뀔 칸(용암·무너짐 예고) */
  warnCells: { cells: number[]; at: number; to: number } | null;
  /** 보스 아레나로 막은 칸 */
  arena: number[];
  poisonUntil: number;
  chillUntil: number;
  thornAt: number;
  /** 늦게 맞는 내 무공(2026-12-01 공격 방식) */
  wq: WeaponHit[];
  /** 호신강기: 이때까지 받는 피해 × wardMul */
  wardUntil: number;
  wardMul: number;
  /** 산바람: 이때까지 (dx, dy)로 밀린다 */
  gust: { until: number; dx: number; dy: number } | null;
  /** 스토리 · 무한 */
  mode: 'story' | 'endless';
  /** 난이도 */
  diff: Difficulty;
  /** 무공·심법 칸(무한 모드는 5·5) */
  slots: { weapons: number; passives: number };
  /** 무한 모드: 넘긴 보스 수(그림자 무리가 다음 장 것으로 바뀐다) · 다음 보스·이벤트·상인·수련소 때 */
  stage: number;
  nextBossAt: number;
  nextRandomAt: number;
  nextShopAt: number;
  nextDojoAt: number;
  /** 무한 모드 무공 풀(판마다 무작위 40~50종) — 레벨업은 이 안에서만, 상인·수련소는 이 밖의 것을 판다. 스토리는 null */
  pool: Set<string> | null;
  /** 지금 열린 가게(장소) */
  shopItem: Item | null;
  /** 구역(성, 2026-11-25) · 인물이 지금 선 구역(-1 = 밖) · 끌려가기(몽마) */
  areas: AreaSite[];
  areaIn: number;
  areaPull: { until: number; x: number; y: number; force: number } | null;
  /** 맵 이벤트(안개 속) · 무한 모드 다음 채우기 */
  mapEvents: MapEvent[];
  nextMapEventsAt: number;
  /** 마지막 기술을 쓴 횟수(한 번마다 보스 피해 상한을 새로 센다) */
  ultCast: number;
}

export function xpNeed(level: number): number {
  const x = RULES.xp;
  return Math.round(x.base + x.perLevel * (level - 1) + x.square * (level - 1) ** 2);
}

/** 심법 능력치: 같은 능력치(stat)를 올리는 심법을 모두 더한다(카드 심법도 같은 능력치를 나눠 쓴다) */
const pv = (s: State, stat: string): number => {
  let v = 0;
  for (const [id, lv] of s.passives) {
    const d = PASSIVES.get(id);
    if (d && (d.stat ?? id) === stat) v += lv * d.per;
  }
  return v;
};
/** 잠깐 오른 능력: 곱(mul)과 더하기(add) */
const buffMul = (s: State, st: string): number => s.buffs.reduce((m, b) => (b.stat === st && s.t < b.until ? m * b.mul : m), 1);
const buffAdd = (s: State, st: string): number => s.buffs.reduce((m, b) => (b.stat === st && s.t < b.until ? m + b.add : m), 0);
/** 판 전체 효과 배율 */
export const effMul = (s: State, kind: State['effects'][number]['kind']): number => s.effects.reduce((m, e) => (e.kind === kind && s.t < e.until ? m * e.mul : m), 1);
export const effOn = (s: State, kind: State['effects'][number]['kind']): boolean => s.effects.some((e) => e.kind === kind && s.t < e.until);
/** 장터 수련 값(레벨 × per) */
const UPG = new Map(RULES.upgrades.list.map((u) => [u.id, u]));
export const metaVal = (s: { meta: Record<string, number> }, id: string): number => (s.meta[id] ?? 0) * (UPG.get(id)?.per ?? 0);
export const stat = {
  might: (s: State) => (1 + pv(s, 'might') + metaVal(s, 'might')) * buffMul(s, 'might') * (s.t < s.counterUntil ? RULES.counter.might : 1),
  haste: (s: State) => Math.max(0.25, Math.max(0.35, 1 - pv(s, 'haste') - metaVal(s, 'haste')) * buffMul(s, 'haste')),
  area: (s: State) => (1 + pv(s, 'area') + metaVal(s, 'area')) * buffMul(s, 'area'),
  speed: (s: State) => RULES.player.speed * s.hero.speed * (1 + pv(s, 'swift') + metaVal(s, 'speed')) * buffMul(s, 'speed') * (s.t < s.slowUntil ? s.slowMul : 1) * (s.t < s.chillUntil ? 0.7 : 1) * areaSpeed(s),
  armor: (s: State) => (s.hero.armor ?? 0) + pv(s, 'vigor') + buffAdd(s, 'armor') + metaVal(s, 'armor'),
  regen: (s: State) => pv(s, 'breath') + metaVal(s, 'regen'),
  crit: (s: State) => pv(s, 'grain') + metaVal(s, 'crit'),
  pickup: (s: State) => RULES.player.pickup * (1 + pv(s, 'yoke') + metaVal(s, 'pickup')),
  xpMul: (s: State) => 1 + pv(s, 'yoke') * 0.17 + metaVal(s, 'growth'),
  amount: (s: State) => Math.floor(pv(s, 'amount') + metaVal(s, 'amount')),
  duration: (s: State) => 1 + pv(s, 'duration') + metaVal(s, 'duration'),
  critMul: (s: State) => 2 + pv(s, 'critdmg'),
  greed: (s: State) => 1 + pv(s, 'greed') + metaVal(s, 'greed'),
  /** 보법 쿨타임 배율(잔영보) */
  dashcd: (s: State) => Math.max(0.4, 1 - pv(s, 'dashcd') - metaVal(s, 'dash')),
  /** 간파 피해·반격 시간(간파의 눈) */
  graze: (s: State) => 1 + pv(s, 'graze'),
  thorns: (s: State) => pv(s, 'thorns'),
  luck: (s: State) => pv(s, 'luck') + metaVal(s, 'luck'),
  /** 마지막 기술 게이지가 차는 배율(장터 수련 필살 기운) */
  ultGain: (s: State) => 1 + metaVal(s, 'ult'),
};

/** 굳은살 같은(능력치 vigor) 심법 레벨의 합 — 레벨마다 최대 체력 +10 */
export const vigorLevels = (passives: Map<string, number>): number => [...passives].reduce((a, [id, lv]) => a + ((PASSIVES.get(id)?.stat ?? id) === 'vigor' ? lv : 0), 0);

export const freshCarry = (hero: string): Carry => {
  const h = HEROES.find((x) => x.id === hero) ?? HEROES[0];
  return { hero: h.id, level: 1, xp: 0, weapons: [{ id: h.start, lv: 1 }], passives: [], bonusHp: 0, gold: 0, kills: 0, playTime: 0 };
};

/** 카드에서 온(처음엔 잠긴) 무공·심법 id — 각성(★)은 각성으로만 얻으니 빼고 */
export const LOCKABLE: string[] = [...[...WEAPONS.values()].filter((w) => w.card && !w.evolved).map((w) => w.id), ...[...PASSIVES.values()].filter((p) => p.card).map((p) => p.id)];
export const rarityOf = (id: string): string => WEAPONS.get(id)?.rarity ?? PASSIVES.get(id)?.rarity ?? 'common';
export const nameOf = (id: string): string => WEAPONS.get(id)?.name ?? PASSIVES.get(id)?.name ?? id;

/** 장의 시간표: 공통 틀의 때를 조금 흔들고(무리 종류도) 돌발 이벤트를 몇 개 섞는다 — 장마다·시드마다 다르다 */
function buildTimeline(c: ChapterDef, rng: Rng): TimelineEvent[] {
  const J = STORY.timeline.jitter;
  const out = chapterEvents(c).map((ev) => {
    const e = { ...ev };
    if (e.kind !== 'boss') e.at = Math.max(6, Math.round(e.at + (rng.next() * 2 - 1) * J.seconds));
    const roles = J.roles[e.kind];
    if (roles && !e.role) e.role = roles[rng.int(0, roles.length - 1)];
    else if (roles && rng.next() < 0.5) e.role = roles[rng.int(0, roles.length - 1)];
    return e;
  });
  const R = STORY.random;
  const pool = [...R.events];
  const n = rng.int(R.count[0], R.count[1]);
  for (let i = 0; i < n && pool.length; i++) {
    const pick = rng.weighted(pool, (e) => e.weight)!;
    pool.splice(pool.indexOf(pick), 1);
    for (let k = 0; k < 24; k++) {
      const at = Math.round(R.window[0] + rng.next() * (R.window[1] - R.window[0]));
      if (out.every((e) => Math.abs(e.at - at) >= R.gap)) {
        out.push({ ...pick, at });
        break;
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** 한 장을 연다. carry가 있으면 레벨·무공·심법을 이어받는다(체력은 가득). unlocked: 계정에서 연 카드 무공(주지 않으면 다 열림) */
export interface ChapterOpts {
  /** 계정에서 연 카드 무공(주지 않으면 다 열림) */
  unlocked?: Iterable<string>;
  /** 무공록(주지 않으면 제한 없음) */
  book?: Iterable<string>;
  /** 장터 수련 레벨 */
  meta?: Record<string, number>;
  /** 중간 보스 뒤에서 다시: 이 시각부터(시간표는 그 뒤 것만) */
  startAt?: number;
  /** 재편성: 장을 열자마자 고를 것 수 */
  rebuild?: number;
  /** 스토리 난이도 id(normal · hard) */
  difficulty?: string;
  /** 무한 모드(2026-11-21) */
  endless?: boolean;
}

/** 무한 모드 판: 장 틀을 빌려 쓰고 지형·바닥·이름만 바꾼다(그림자 무리는 stage마다 장을 따라 바뀐다) */
function endlessChapter(): ChapterDef {
  const E = STORY.endless;
  const base = STORY.chapters[0];
  return { ...base, id: 'endless', name: E.name, line: E.line, ground: E.ground, terrain: E.terrain, cg: E.cg, color: E.color, terrainDef: E.terrainDef, style: E.style, tex: E.tex, hp: 1, dmg: 1, rate: 1, extra: [], gimmick: undefined, steles: [], roles: { ...base.roles } };
}
/** 무한 모드 무공 풀: 인물 것(own 비율)과 공통 것을 섞은 무공 + 심법 — 시작 무공·각성 짝은 꼭 넣는다 */
export function endlessPool(hero: HeroDef, rng: Rng): Set<string> {
  const P = RULES.endless.pool;
  const nW = rng.int(P.weapons[0], P.weapons[1]);
  const nP = rng.int(P.passives[0], P.passives[1]);
  const shuffle = <T>(a: T[]): T[] => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  // 인물의 바탕 무공(heroes.json pool — 직업 특성)은 늘 들고, 나머지는 인물 카드 무공(own 비율)과 공통 카드 무공에서 무작위
  const core = [hero.start, ...hero.pool.filter((id) => id !== hero.start && WEAPONS.has(id))];
  const base = [...WEAPONS.values()].filter((d) => !d.evolved && !d.relic && !d.endless && !core.includes(d.id));
  const own = shuffle(base.filter((d) => d.owner === hero.id).map((d) => d.id));
  const common = shuffle(base.filter((d) => d.owner === '*').map((d) => d.id));
  const rest = Math.max(0, nW - core.length);
  const nOwn = Math.min(own.length, Math.round(rest * P.own));
  // 무한 모드 고유 무공(2026-11-25): 판마다 unique만큼 섞는다
  const U = P.unique;
  const uniq = shuffle([...WEAPONS.values()].filter((d) => d.endless && !d.evolved).map((d) => d.id)).slice(0, rng.int(U.weapons[0], U.weapons[1]));
  const weapons = [...core, ...own.slice(0, nOwn), ...common.slice(0, rest - nOwn), ...uniq];
  const out = new Set(weapons);
  for (const id of shuffle([...PASSIVES.values()].filter((p) => p.endless).map((p) => p.id)).slice(0, rng.int(U.passives[0], U.passives[1]))) out.add(id);
  // 각성 짝 심법은 먼저(각성을 노릴 수 있게), 나머지는 무작위
  const cap = nW + nP + U.weapons[1] + U.passives[1];
  for (const id of weapons) {
    const ev = WEAPONS.get(id)?.evolve;
    // 짝 심법은 늘 든다 — 판의 어떤 무공이든 극까지 갈 수 있게(2026-11-28)
    if (ev) out.add(ev.with);
  }
  for (const id of shuffle([...PASSIVES.values()].filter((p) => !p.endless).map((p) => p.id))) {
    if (out.size >= cap) break;
    out.add(id);
  }
  return out;
}
/** 무한 모드를 연다 */
export function createEndless(seed: string, hero: string, opts: Omit<ChapterOpts, 'endless' | 'startAt' | 'rebuild'> = {}): State {
  return createChapter(0, seed, freshCarry(hero), { ...opts, endless: true });
}
export function createChapter(chapterIndex: number, seed: string, carry: Carry, opts: ChapterOpts = {}): State {
  const hero = HEROES.find((h) => h.id === carry.hero) ?? HEROES[0];
  const endless = !!opts.endless;
  const diff = STORY.difficulties.find((d) => d.id === opts.difficulty) ?? STORY.difficulties[0];
  const story = STORY.chapters[Math.max(0, Math.min(STORY.chapters.length - 1, chapterIndex))];
  // 난이도는 장 배율에 곱한다
  const chapter: ChapterDef = endless ? endlessChapter() : { ...story, hp: story.hp * diff.hp, dmg: story.dmg * diff.dmg, rate: story.rate * diff.rate };
  const rng = createRng(`teum:${seed}:${chapter.id}`);
  // 구역(성): 판마다 시드로 고르고 자리를 정해 지형에 새긴다
  const plan = planAreas(chapter.terrainDef, rng.fork('areas'), endless);
  const terrain = buildTerrain(chapter.terrainDef, rng.fork('terrain'), plan.map((p) => p.stamp));
  const passives = new Map(carry.passives);
  const meta = opts.meta ?? {};
  const maxHp = hero.hp + carry.bonusHp + vigorLevels(passives) * 10 + metaVal({ meta }, 'hp');
  const s: State = {
    seed,
    rng: rng.fork('run'),
    hero,
    chapter,
    chapterIndex,
    terrain,
    t: 0,
    player: { x: terrain.start.x, y: terrain.start.y, hp: maxHp, maxHp, facing: 0, moving: false, hurtUntil: 0, dashUntil: 0, dashReady: 0, dashX: 1, dashY: 0, grazed: new Set(), shieldUntil: 0, dashMove: true, stompPending: false, dashFromX: 0, dashFromY: 0 },
    level: carry.level,
    xp: carry.xp,
    weapons: carry.weapons.map((w) => ({ id: w.id, lv: w.lv, next: 0.5 })),
    passives,
    bonusHp: carry.bonusHp,
    foes: [],
    foeZones: [],
    zoneHurtAt: 0,
    shots: [],
    zones: [],
    slams: [],
    gems: [],
    items: [],
    props: terrain.props.map((p, i) => ({ ...p, alive: true, kind: i % 2 })),
    ult: 0,
    kills: carry.kills,
    chapterKills: 0,
    // 판 금화는 장마다 0부터 — 장 끝에 지갑으로 간다(carry.gold는 모은 합계 기록)
    gold: 0,
    playTime: carry.playTime,
    bossKills: [],
    boss: null,
    pending: null,
    queuedLevels: 0,
    nextEvent: 0,
    events: [],
    result: null,
    uid: 1,
    spawnCarry: 0,
    flowAt: -1,
    chestAt: STORY.timeline.chests.every,
    freezeUntil: 0,
    slowUntil: 0,
    slowMul: 1,
    rains: [],
    view: 560,
    explored: new Uint8Array(terrain.w * terrain.h),
    exploredAt: 0,
    timeline: endless ? [] : buildTimeline(chapter, rng.fork('timeline')),
    locked: null,
    unlocks: [],
    goldStart: carry.gold,
    buffs: [],
    effects: [],
    storms: [],
    pulses: [],
    warm: endless ? 0 : Math.min(RULES.story.warmMax + diff.warm, Math.max(0, chapterIndex) * RULES.story.warmSeconds + diff.warm),
    book: opts.book ? new Set(opts.book) : null,
    banished: new Set(carry.banished ?? []),
    rerolls: RULES.build.reroll + Math.round(metaVal({ meta }, 'reroll')),
    banishes: RULES.build.banish + Math.round(metaVal({ meta }, 'banish')),
    skips: RULES.build.skip + Math.round(metaVal({ meta }, 'skip')),
    meta,
    revives: Math.round(metaVal({ meta }, 'revive')),
    checkpoint: null,
    counterUntil: 0,
    counterReadyAt: 0,
    slowmoUntil: 0,
    grazeCombo: 0,
    trial: null,
    exploredCount: 0,
    exploreRewarded: false,
    steles: [],
    terrainRev: 0,
    gimmickAt: chapter.gimmick?.every ?? 1e9,
    warnCells: null,
    arena: [],
    poisonUntil: 0,
    chillUntil: 0,
    thornAt: 0,
    wq: [],
    wardUntil: 0,
    wardMul: 1,
    gust: null,
    mode: endless ? 'endless' : 'story',
    diff,
    slots: endless ? { ...RULES.endless.slots } : { ...RULES.player.slots },
    stage: 0,
    nextBossAt: RULES.endless.boss.first,
    nextRandomAt: RULES.endless.event[0],
    nextShopAt: RULES.endless.shop.every,
    nextDojoAt: RULES.endless.dojo.every,
    pool: null,
    shopItem: null,
    areas: plan.map((p) => ({ def: p.def, x: (p.stamp.cx + 0.5) * CELL, y: (p.stamp.cy + 0.5) * CELL, half: (p.stamp.half + 0.5) * CELL, cx: p.stamp.cx, cy: p.stamp.cy, gates: p.stamp.gates, hc: p.stamp.half, entered: false, seen: false, boss: null, cleared: false, respawnAt: Infinity, nextAura: 0 })),
    areaIn: -1,
    areaPull: null,
    mapEvents: [],
    nextMapEventsAt: endless ? AREAS.endlessRefill.every : Infinity,
    ultCast: 0,
  };
  if (endless) {
    s.chestAt = RULES.endless.chests;
    s.pool = endlessPool(hero, rng.fork('pool'));
  }
  if (opts.unlocked) {
    const open = new Set(opts.unlocked);
    s.locked = new Set(LOCKABLE.filter((id) => !open.has(id)));
  }
  updateFlow(terrain, s.player.x, s.player.y);
  placeSecrets(s, rng.fork('secrets'), endless ? RULES.endless.secrets : undefined);
  const mr = rng.fork('mapEvents');
  const em = AREAS.eventCount[endless ? 'endless' : 'story'];
  placeMapEvents(s, mr, mr.int(em[0], em[1]), AREAS.eventMinDist, s.player);
  // 중간 보스 뒤에서 다시: 시계·시간표를 그 자리로
  if (opts.startAt) {
    s.t = opts.startAt;
    s.nextEvent = s.timeline.findIndex((e) => e.at > opts.startAt!);
    if (s.nextEvent < 0) s.nextEvent = s.timeline.length;
    s.chestAt = s.t + STORY.timeline.chests.every;
    s.gimmickAt = s.t + (chapter.gimmick?.every ?? 1e9);
  }
  reveal(s);
  // 둘째 장부터는 그림자가 기다리고 있다(이미 쌓인 무공만큼 처음부터 어렵게)
  const ow = !endless && (chapterIndex > 0 || opts.startAt) ? RULES.story.openWave.base + RULES.story.openWave.perChapter * chapterIndex : 0;
  for (let i = 0; i < ow; i++) spawnAround(s, pickRole(s, { main: 3, fast: 1, ranged: 1 }), 400, 600, (i / ow) * Math.PI * 2);
  // 재편성: 버린 만큼 바로 고른다
  if (opts.rebuild) {
    s.queuedLevels += opts.rebuild;
    offerChoices(s);
  }
  return s;
}

/** 구역 고르기·자리(2026-11-25): zones 중 count개를 섞어 시작 자리에서 minStart칸 넘게, 서로 gap칸 넘게 띄운다. 성문은 2~4쪽(판 가운데 쪽은 꼭) */
function planAreas(def: TerrainDef, rng: Rng, endless: boolean): { def: AreaDef; stamp: ZoneStamp }[] {
  const A = AREAS;
  const mode = endless ? 'endless' : 'story';
  const n = rng.int(A.count[mode][0], A.count[mode][1]);
  const pool = rng.shuffle([...A.zones]);
  const out: { def: AreaDef; stamp: ZoneStamp }[] = [];
  const mx = Math.floor(def.w / 2);
  const my = Math.floor(def.h / 2);
  for (const d of pool) {
    if (out.length >= n) break;
    const half = rng.int(A.half[mode][0], A.half[mode][1]);
    for (let tries = 0; tries < 80; tries++) {
      const cx = rng.int(half + 6, def.w - half - 7);
      const cy = rng.int(half + 6, def.h - half - 7);
      if (Math.max(Math.abs(cx - mx), Math.abs(cy - my)) < A.minStart + half) continue;
      if (out.some((o) => Math.max(Math.abs(o.stamp.cx - cx), Math.abs(o.stamp.cy - cy)) < o.stamp.half + half + A.gap + 6)) continue;
      // 판 가운데를 향한 쪽 성문은 꼭
      const toMid = Math.abs(mx - cx) > Math.abs(my - cy) ? (mx > cx ? 1 : 3) : my > cy ? 2 : 0;
      const sides = [toMid, ...rng.shuffle([0, 1, 2, 3].filter((g) => g !== toMid))].slice(0, rng.int(A.gates[0], A.gates[1]));
      out.push({ def: d, stamp: { cx, cy, half, gates: sides, gateWidth: A.gateWidth, inner: d.inner } });
      break;
    }
  }
  return out;
}

/** 구역 번호(-1 = 밖) */
export const areaAt = (s: State, x: number, y: number): number => {
  const t = s.terrain;
  const cx = Math.floor(x / CELL);
  const cy = Math.floor(y / CELL);
  if (cx < 0 || cy < 0 || cx >= t.w || cy >= t.h) return -1;
  return t.zone[cy * t.w + cx] - 1;
};
/** 비전 무공인가 · 무공 칸을 차지하는 무공 수(비전 빼고) · 가진 비전 수 */
export const isRelic = (id: string): boolean => !!WEAPONS.get(id)?.relic;
export const slotWeapons = (s: { weapons: { id: string }[] }): number => s.weapons.filter((w) => !isRelic(w.id)).length;
export const relicCount = (s: { weapons: { id: string }[] }): number => s.weapons.filter((w) => isRelic(w.id)).length;

/** 맵 이벤트를 안개 속 자리에 놓는다(구역 밖 · from에서 minDist 넘게 · 서로 400px 넘게). item 종류는 숨은 물건으로 */
function placeMapEvents(s: State, rng: Rng, count: number, minDist: number, from: { x: number; y: number }): void {
  const t = s.terrain;
  for (let i = 0; i < count; i++) {
    const def = rng.weighted(AREAS.events, (e) => e.weight)!;
    for (let tries = 0; tries < 60; tries++) {
      const x = (rng.int(3, t.w - 4) + 0.5) * CELL;
      const y = (rng.int(3, t.h - 4) + 0.5) * CELL;
      if (!walkable(t, x, y) || areaAt(s, x, y) >= 0 || Math.hypot(x - from.x, y - from.y) < minDist) continue;
      if (s.mapEvents.some((e) => e.state !== 'done' && Math.hypot(e.x - x, e.y - y) < 400)) continue;
      if (s.items.some((it) => it.hidden && Math.hypot(it.x - x, it.y - y) < 300)) continue;
      if (def.kind === 'item') s.items.push({ x, y, kind: def.item!, hidden: true });
      else s.mapEvents.push({ def, x, y, state: 'idle', until: 0, next: 0, progress: 0 });
      break;
    }
  }
}

/** (x, y) 둘레 r0~r1의 걸을 수 있는 자리 */
function spotNear(s: State, x: number, y: number, r0: number, r1: number, fly = false): [number, number] | null {
  for (let i = 0; i < 16; i++) {
    const a = s.rng.next() * Math.PI * 2;
    const r = r0 + s.rng.next() * (r1 - r0);
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (fly ? cellAt(s.terrain, px, py) !== T.Wall : walkable(s.terrain, px, py)) return [px, py];
  }
  return null;
}

/** 구역 보스를 깨운다: 장·분만큼 단단하게 */
function wakeAreaBoss(s: State, ai: number): void {
  const z = s.areas[ai];
  if (z.cleared || z.boss) return;
  const f = spawnFoe(s, z.def.boss, z.x, z.y);
  if (!f) return;
  const B = AREAS.boss;
  const k = s.mode === 'endless' ? 1 + B.endlessHpPerMin * (s.t / 60) + s.stage * 0.25 : 1 + B.hpPerChapter * s.chapterIndex;
  const kills = z.kills ?? 0;
  f.hp = f.maxHp = Math.round(f.maxHp * k * (1 + kills * B.killStep.hp));
  f.damage *= (1 + B.dmgPerChapter * (s.mode === 'endless' ? s.stage : s.chapterIndex)) * (1 + kills * B.killStep.damage);
  f.area = ai;
  z.boss = f;
  s.events.push({ type: 'area', id: z.def.id, name: f.def.name, line: `${z.def.name}의 주인이 깨어났다 — 쓰러뜨리면 비전 「${WEAPONS.get(z.def.relic)?.name ?? ''}」`, color: z.def.color, boss: true });
}

/** 테스트용: 구역 보스 깨우기 */
export const __wakeAreaBoss = (s: State, ai: number): void => wakeAreaBoss(s, ai);

/** 구역에 들어섰다: 이름 띠 · 첫 입장이면 매복 + 보스 */
function enterArea(s: State, ai: number): void {
  const z = s.areas[ai];
  const first = !z.entered;
  z.entered = true;
  z.seen = true;
  s.events.push({ type: 'area', id: z.def.id, name: z.def.name, line: z.def.line, color: z.def.color, boss: false });
  if (!first) return;
  const A = AREAS.ambush;
  const r = A[s.mode];
  const n = Math.round(s.rng.int(r[0], r[1]) + A.perChapter * (s.mode === 'endless' ? s.stage + s.t / 120 : s.chapterIndex));
  for (let i = 0; i < n; i++) {
    const id = z.def.foes[s.rng.int(0, z.def.foes.length - 1)];
    const def = FOES.get(id);
    const pt = def ? spotNear(s, s.player.x, s.player.y, 260, 420, !!def.fly) : null;
    if (pt) spawnFoe(s, id, pt[0], pt[1]);
  }
  s.events.push({ type: 'event', text: `매복 — ${z.def.name}의 그림자들이 덮쳐 온다!`, kind: 'ambush' });
  wakeAreaBoss(s, ai);
}

/** 구역 보스를 넘겼다: 비전 무공(가진 것이면 레벨 +1, 비전 칸이 가득이면 금화) · 상자 · 금괴 */
export function areaBossDown(s: State, f: Foe): void {
  const z = s.areas[f.area!];
  if (!z) return;
  z.boss = null;
  z.cleared = true;
  z.kills = (z.kills ?? 0) + 1;
  if (s.mode === 'endless') z.respawnAt = s.t + AREAS.boss.respawn;
  const id = z.def.relic;
  const d = WEAPONS.get(id);
  // 비전은 구역 보스를 다시 쓰러뜨릴 때만 오른다(무한 모드, Lv.4까지 = 강화 3번) — 그 뒤 한 번 더면 「극」(2026-11-28)
  const own = s.weapons.find((w) => w.id === id || w.id === `${id}_x`);
  let text: string;
  if (own && own.id !== id) {
    s.gold += 60;
    text = `「${WEAPONS.get(own.id)?.name}」은 이미 극 — 금화 60`;
  } else if (own) {
    if (d && own.lv < d.levels.length) {
      own.lv++;
      text = own.lv === d.levels.length ? `비전 「${d.name}」 Lv.${own.lv} — 한 번 더 쓰러뜨리면 극` : `비전 「${d?.name}」 Lv.${own.lv}`;
    } else if (WEAPONS.has(`${id}_x`)) {
      own.id = `${id}_x`;
      own.lv = 1;
      own.next = s.t;
      text = `비전의 극 — 「${WEAPONS.get(own.id)!.name}」`;
    } else text = `비전 「${d?.name}」 Lv.${own.lv}`;
  } else if (relicCount(s) < AREAS.relicSlots) {
    s.weapons.push({ id, lv: 1, next: s.t });
    text = `비전 「${d?.name}」을 얻었다`;
  } else {
    s.gold += 60;
    text = `비전 칸이 가득 — 금화 60`;
  }
  const g = AREAS.boss.gold;
  s.gold += Math.round(s.rng.int(g[0], g[1]) * stat.greed(s));
  s.items.push({ x: f.x - 30, y: f.y, kind: 'chest' }, { x: f.x + 30, y: f.y, kind: 'gold_bar' });
  s.events.push({ type: 'relic', id, name: d?.name ?? id, text, color: z.def.color, x: f.x, y: f.y });
}

/** 구역: 들어섬·특성·보스 다시 깨어남(무한) · 매 걸음 */
function runAreas(s: State): void {
  const p = s.player;
  const ai = areaAt(s, p.x, p.y);
  if (ai !== s.areaIn) {
    s.areaIn = ai;
    if (ai >= 0) enterArea(s, ai);
  }
  for (const z of s.areas) {
    if (!z.seen && Math.max(Math.abs(z.x - p.x), Math.abs(z.y - p.y)) < z.half + 520) z.seen = true;
    // 무한 모드: 넘긴 구역의 주인이 시간이 지나 다시 깨어난다(더 단단하게)
    if (z.cleared && s.t >= z.respawnAt) {
      z.cleared = false;
      z.respawnAt = Infinity;
      z.entered = false;
      s.events.push({ type: 'event', text: `${z.def.name}의 주인이 다시 깨어났다 — 지도의 해골 표식`, kind: 'boss' });
    }
  }
  if (ai < 0) return;
  const z = s.areas[ai];
  const au = z.def.aura;
  const due = s.t >= z.nextAura;
  switch (au.kind) {
    case 'pull':
      if (due) {
        z.nextAura = s.t + au.every;
        if (Math.hypot(z.x - p.x, z.y - p.y) > 90) {
          s.areaPull = { until: s.t + 0.7, x: z.x, y: z.y, force: au.force };
          s.events.push({ type: 'event', text: '몽마의 속삭임 — 성 한가운데로 끌려간다', kind: 'area' });
        }
      }
      break;
    case 'drain':
      p.hp = Math.max(1, p.hp - au.perSec * DT);
      break;
    case 'geyser':
      if (due) {
        z.nextAura = s.t + au.every;
        const a = s.rng.next() * Math.PI * 2;
        const r = s.rng.next() * 60;
        s.slams.push({ x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r, r: au.radius, damage: au.damage * s.chapter.dmg, born: s.t, at: s.t + au.delay, color: '#ff6a1a', zone: { seconds: 2.5, dps: 4 * s.chapter.dmg, radius: au.radius * 0.8, element: 'fire' } });
      }
      break;
    case 'echo':
      if (due) {
        z.nextAura = s.t + au.every;
        const near = s.foes.filter((f) => !f.dead && !f.def.rank && !f.small && areaAt(s, f.x, f.y) === ai).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y)).slice(0, au.count);
        for (const f of near) {
          const k = spawnFoe(s, f.def.id, f.x + 24, f.y - 10);
          if (k) {
            k.small = true;
            k.hp = k.maxHp = Math.max(1, Math.round(f.maxHp * 0.6));
            k.variant = undefined;
            s.events.push({ type: 'burst', x: k.x, y: k.y, r: 30 });
          }
        }
      }
      break;
    case 'poison':
      if (cellAt(s.terrain, p.x, p.y) === T.Slow) s.poisonUntil = Math.max(s.poisonUntil, s.t + au.seconds);
      break;
  }
}
/** 구역 특성 걸음 배율(서리 감옥) · 그림자 빠르기(마왕의 옥좌) · 결 조각 배율 · 시야(몽마) */
const areaAura = (s: State): AreaAura | null => (s.areaIn >= 0 ? (s.areas[s.areaIn]?.def.aura ?? null) : null);
export const areaSpeed = (s: State): number => {
  const a = areaAura(s);
  return a?.kind === 'chill' ? a.speed : 1;
};
const areaFoeSpeed = (s: State): number => {
  const a = areaAura(s);
  return a?.kind === 'tyrant' ? a.speed : 1;
};
const areaSight = (s: State): number | null => {
  const a = areaAura(s);
  return a?.kind === 'pull' ? a.sight : null;
};

/** 맵 이벤트: 가까이 가면 깨어난다 */
function runMapEvents(s: State): void {
  const p = s.player;
  const n = (r?: [number, number]) => (r ? s.rng.int(r[0], r[1]) : 1);
  s.mapEvents.forEach((e, ei) => {
    if (e.state === 'done') return;
    const d = e.def;
    const dist = Math.hypot(e.x - p.x, e.y - p.y);
    if (e.state === 'idle') {
      if (dist > (d.trigger ?? 300)) return;
      reveal(s, 4, e);
      if (d.text) s.events.push({ type: 'event', text: d.text, kind: 'mapev' });
      e.state = 'active';
      switch (d.kind) {
        case 'horde': {
          const k = Math.round(n(d.count) + (d.perChapter ?? 0) * (s.mode === 'endless' ? s.stage + s.t / 120 : s.chapterIndex));
          const a = s.rng.next() * Math.PI * 2;
          for (let i = 0; i < k; i++) spawnAround(s, pickRole(s, { main: 3, fast: 2, tank: 1 }), 360, 520, a);
          e.state = 'done';
          break;
        }
        case 'trap':
          e.until = s.t + (d.dur ?? 8);
          e.next = s.t;
          break;
        case 'nest': {
          const f = spawnFoe(s, d.foe ?? 'rift_nest', e.x, e.y);
          if (f) {
            f.mapEvent = ei;
            e.foe = f.uid;
          } else e.state = 'done';
          break;
        }
        case 'camp': {
          const k = n(d.count);
          for (let i = 0; i < k; i++) {
            const id = pickRole(s, { tank: 2, main: 1 });
            const pt = spotNear(s, e.x, e.y, 20, 90);
            const f = pt ? spawnFoe(s, id, pt[0], pt[1]) : null;
            if (!f) continue;
            f.hp = f.maxHp = f.maxHp * 4;
            f.damage *= 1.4;
            f.elite = true;
            giveAffixes(s, f);
          }
          e.state = 'done';
          break;
        }
        case 'golden': {
          const pool = rolePool(s.chapter, 'fast');
          const f = spawnFoe(s, pool[s.rng.int(0, pool.length - 1)], e.x, e.y);
          if (f) {
            f.hp = f.maxHp = Math.round(f.maxHp * (d.hp ?? 30));
            f.golden = s.t + (d.dur ?? 22);
            f.damage = 0;
          }
          e.state = 'done';
          break;
        }
      }
      return;
    }
    // 깨어난 것
    switch (d.kind) {
      case 'trap':
        if (s.t >= e.until) {
          e.state = 'done';
          break;
        }
        while (s.t >= e.next) {
          e.next += d.every ?? 0.5;
          // 반은 인물 발밑 둘레, 반은 함정 지대 아무 데나
          const onMe = s.rng.next() < 0.5 && dist < (d.area ?? 300) * 1.4;
          const a = s.rng.next() * Math.PI * 2;
          const r = s.rng.next() * (onMe ? 70 : (d.area ?? 300));
          const ox = onMe ? p.x : e.x;
          const oy = onMe ? p.y : e.y;
          s.slams.push({ x: ox + Math.cos(a) * r, y: oy + Math.sin(a) * r, r: d.radius ?? 58, damage: (d.damage ?? 12) * s.chapter.dmg, born: s.t, at: s.t + (d.delay ?? 0.9), color: '#d8d0c0' });
        }
        break;
      case 'nest':
        if (!s.foes.some((f) => f.uid === e.foe && !f.dead)) e.state = 'done';
        break;
      case 'portal':
      case 'rescue': {
        const inside = dist < (d.radius ?? 100);
        e.progress = inside ? e.progress + DT : Math.max(0, e.progress - DT * 0.5);
        if (d.kind === 'portal' && s.t >= e.next) {
          e.next = s.t + 1 / (d.spawn ?? 1.2);
          const id = pickRole(s, { main: 3, fast: 2 });
          const def = FOES.get(id);
          const pt = def ? spotNear(s, e.x, e.y, (d.radius ?? 100) + 40, (d.radius ?? 100) + 140, !!def.fly) : null;
          if (pt) spawnFoe(s, id, pt[0], pt[1]);
        }
        if (e.progress >= (d.seconds ?? 5)) {
          e.state = 'done';
          if (d.kind === 'portal') {
            for (let i = 0; i < (d.chests ?? 2); i++) s.items.push({ x: e.x + (i - 0.5) * 50, y: e.y, kind: 'chest' });
            s.events.push({ type: 'event', text: `${d.name} — 닫았다! 상자 ${d.chests ?? 2}`, kind: 'mapev' });
            s.events.push({ type: 'burst', x: e.x, y: e.y, r: 160 });
          } else {
            const fake = { id: d.id, name: d.name ?? '', desc: '', glyph: '', color: '#ffd27a', ops: d.ops ?? [] } as unknown as ItemDef;
            for (const o of d.ops ?? []) applyOp(s, o, fake);
            s.events.push({ type: 'event', text: d.done ?? `${d.name} — 끝`, kind: 'mapev' });
          }
        }
        break;
      }
    }
  });
  // 무한 모드: 다 쓴 이벤트 대신 새로(인물에게서 멀리)
  if (s.t >= s.nextMapEventsAt) {
    s.nextMapEventsAt = s.t + AREAS.endlessRefill.every;
    s.mapEvents = s.mapEvents.filter((e) => e.state !== 'done');
    placeMapEvents(s, s.rng, AREAS.endlessRefill.count, AREAS.endlessRefill.minDist, p);
  }
}

/** 안개 속 숨은 것: 비석(이야기 조각) · 수련 제단 · 비밀 상인 — 시작 자리에서 멀리 */
function placeSecrets(s: State, rng: Rng, counts?: { steles: number; altars: number; merchants: number }): void {
  const E = { ...RULES.explore, ...(counts ?? {}) };
  const t = s.terrain;
  const spot = (): [number, number] | null => {
    for (let i = 0; i < 200; i++) {
      const x = (rng.int(2, t.w - 3) + 0.5) * CELL;
      const y = (rng.int(2, t.h - 3) + 0.5) * CELL;
      if (walkable(t, x, y) && Math.hypot(x - s.player.x, y - s.player.y) > E.minDist && t.dist[Math.floor(y / CELL) * t.w + Math.floor(x / CELL)] >= 0) return [x, y];
    }
    return null;
  };
  const n = Math.min(E.steles, s.chapter.steles?.length ?? 0);
  for (let i = 0; i < n; i++) {
    const p = spot();
    if (p) s.items.push({ x: p[0], y: p[1], kind: 'stele', hidden: true, stele: i });
  }
  for (let i = 0; i < E.altars; i++) {
    const p = spot();
    if (p) s.items.push({ x: p[0], y: p[1], kind: 'altar', hidden: true });
  }
  for (let i = 0; i < E.merchants; i++) {
    const p = spot();
    if (p) s.items.push({ x: p[0], y: p[1], kind: 'merchant', hidden: true });
  }
}

/** 인물 둘레를 밝힌다(가 본 곳만 지도에 보인다) */
export function reveal(s: State, cells?: number, at?: { x: number; y: number }): void {
  const t = s.terrain;
  // 짙은 안개(돌발 이벤트) 동안은 둘레 3칸만
  const r = cells ?? (effOn(s, 'fog') ? 3 : (areaSight(s) ?? RULES.sight.cells));
  const o = at ?? s.player;
  const cx = Math.floor(o.x / CELL);
  const cy = Math.floor(o.y / CELL);
  for (let y = Math.max(0, cy - r); y <= Math.min(t.h - 1, cy + r); y++)
    for (let x = Math.max(0, cx - r); x <= Math.min(t.w - 1, cx + r); x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r && !s.explored[y * t.w + x]) {
        s.explored[y * t.w + x] = 1;
        s.exploredCount++;
      }
}
export const isExplored = (s: State, x: number, y: number): boolean => {
  const cx = Math.floor(x / CELL);
  const cy = Math.floor(y / CELL);
  return cx >= 0 && cy >= 0 && cx < s.terrain.w && cy < s.terrain.h && s.explored[cy * s.terrain.w + cx] === 1;
};

/** 장 끝(또는 저장)에 이어 갈 것 */
export function carryOf(s: State): Carry {
  return {
    hero: s.hero.id,
    level: s.level,
    xp: s.xp,
    weapons: s.weapons.map((w) => ({ id: w.id, lv: w.lv })),
    passives: [...s.passives.entries()],
    bonusHp: s.bonusHp,
    gold: s.goldStart + s.gold,
    kills: s.kills,
    playTime: s.playTime,
    banished: [...s.banished],
  };
}

/** 장의 시간표: 공통 틀 + 그 장만의 이벤트(시간 순) */
export const chapterEvents = (c: ChapterDef): TimelineEvent[] => [...STORY.timeline.events, ...c.extra].sort((a, b) => a.at - b.at);

const lvOf = (w: OwnedWeapon): WeaponLevel => {
  const d = WEAPONS.get(w.id)!;
  return d.levels[Math.min(w.lv, d.levels.length) - 1];
};

function nearest(s: State, x: number, y: number, skip?: Set<number>): Foe | null {
  let best: Foe | null = null;
  let bd = Infinity;
  for (const f of s.foes) {
    if (f.dead || skip?.has(f.uid)) continue;
    const d = (f.x - x) ** 2 + (f.y - y) ** 2;
    if (d < bd) {
      bd = d;
      best = f;
    }
  }
  return best;
}

/** 속성 세트: 같은 효과를 남기는 무공 수 */
export function elementCounts(s: State): Record<string, number> {
  const c: Record<string, number> = {};
  for (const w of s.weapons) {
    const el = WEAPONS.get(w.id)?.element;
    if (el) c[el] = (c[el] ?? 0) + 1;
  }
  return c;
}
/** 속성 세트가 있는 효과인가(디버프는 세트가 없다) */
export const isSetElem = (el: string | undefined): el is keyof typeof RULES.sets => !!el && el !== '$comment' && el in RULES.sets;
/** 효과 이름(세트 이름 또는 디버프 이름) */
export const elemName = (el: string | undefined): string => (!el ? '' : isSetElem(el) ? RULES.sets[el].name : (RULES.debuffs.names[el as Debuff] ?? el));
/** 각성 짝을 가졌나(심법 또는 무공, 2026-11-25 무공 + 무공 합성) */
export const hasPartner = (s: { passives: Map<string, number>; weapons: { id: string }[] }, id: string): boolean => s.passives.has(id) || s.weapons.some((w) => w.id === id);
/** 각성 짝 이름 · 무공인가 */
export const partnerName = (id: string): string => PASSIVES.get(id)?.name ?? WEAPONS.get(id)?.name ?? id;
export const setOn = (s: State, el: keyof typeof RULES.sets): boolean => (elementCounts(s)[el] ?? 0) >= RULES.sets[el].need;
const hasAffix = (f: Foe, id: string): boolean => !!f.affixes?.includes(id);

/** 디버프 심법 능력치 → 디버프 */
const PROC_STATS: [string, Debuff][] = [
  ['poisonOn', 'poison'],
  ['bleedOn', 'bleed'],
  ['weakenOn', 'weaken'],
  ['fearOn', 'fear'],
  ['silenceOn', 'silence'],
  ['rootOn', 'root'],
];
/** 디버프를 건다(저항만큼 짧게, 면역이면 안 걸린다) */
export function applyDebuff(s: State, f: Foe, k: Debuff): void {
  const r = resistOf(f, k);
  if (r >= 1 || f.dead) return;
  const D = RULES.debuffs;
  const until = s.t + D[k].seconds * (1 - r);
  if ((f.debuff?.[k] ?? 0) <= s.t && s.events.length < 400) s.events.push({ type: 'status', x: f.x, y: f.y, k });
  f.debuff ??= {};
  f.debuff[k] = Math.max(f.debuff[k] ?? 0, until);
  if (k === 'bleed') f.bleedStacks = Math.min(D.bleed.maxStacks, (f.bleedStacks ?? 0) + 1);
  f.dotAt ??= s.t + 0.5;
}
/** 디버프가 걸려 있나 */
export const hasDebuff = (s: State, f: Foe, k: Debuff): boolean => (f.debuff?.[k] ?? 0) > s.t;
/** 지속 피해 배율(뒤 장·무한 모드 분마다 오른다) */
const dotScale = (s: State): number => 1 + 0.35 * (s.mode === 'endless' ? s.stage + s.t / 180 : s.chapterIndex);

function damageFoe(s: State, f: Foe, base: number, knock = 0, element?: WeaponDef['element'], chained = false, cap = Infinity): number {
  if (f.dead) return 0;
  // 땅속에 있는 동안은 맞지 않는다
  if (f.burrowUntil && s.t < f.burrowUntil) return 0;
  // 갑옷 두른(변종) · 방패 그림자의 보호
  const va = variantOf(f);
  base *= (1 - (va?.armor ?? 0)) * (f.guardUntil && s.t < f.guardUntil ? (f.guardMul ?? 0.5) : 1);
  const crit = s.rng.next() < stat.crit(s);
  const S = RULES.sets;
  const vulnMul = s.t < f.vulnUntil ? (setOn(s, 'vuln') ? S.vuln.mul! : 1.25) : 1;
  const iceMul = s.t < f.slowUntil && setOn(s, 'ice') ? S.ice.mul! : 1;
  const dmg = Math.min(Math.max(0, Math.floor(cap)), Math.round(base * stat.might(s) * (crit ? stat.critMul(s) : 1) * vulnMul * iceMul));
  f.hp -= dmg;
  f.hitAt = s.t;
  const firm = hasAffix(f, 'steadfast') || !!va?.firm;
  // 같은 속성의 그림자는 그 속성이 듣지 않는다(불타는 놈은 안 탄다)
  // 저항(2026-11-25 foes.json resist): 상태 시간·밀림에 (1 - 저항)
  const rs = (k: ResistKey) => 1 - resistOf(f, k);
  const fresh = (until: number, k: string) => {
    if (until <= s.t && s.events.length < 400) s.events.push({ type: 'status', x: f.x, y: f.y, k });
  };
  if (element === 'ice' && rs('slow') > 0 && f.element !== 'ice') fresh(f.slowUntil, 'ice');
  if (element === 'fire' && rs('burn') > 0 && f.element !== 'fire') fresh(f.burnUntil, 'fire');
  if (element === 'shock' && rs('stun') > 0) fresh(f.stunUntil, 'shock');
  if (element === 'vuln' && rs('vuln') > 0) fresh(f.vulnUntil, 'vuln');
  if (element === 'ice' && !firm && f.element !== 'ice' && rs('slow') > 0) f.slowUntil = Math.max(f.slowUntil, s.t + 1.2 * rs('slow'));
  if (element === 'fire' && f.element !== 'fire' && rs('burn') > 0) f.burnUntil = Math.max(f.burnUntil, s.t + 2 * rs('burn'));
  if (element === 'shock' && !firm && rs('stun') > 0) f.stunUntil = Math.max(f.stunUntil, s.t + 0.35 * rs('stun'));
  if (element === 'vuln' && rs('vuln') > 0) f.vulnUntil = Math.max(f.vulnUntil, s.t + (setOn(s, 'vuln') ? 5 : 3) * rs('vuln'));
  if (element && (DEBUFFS as string[]).includes(element)) applyDebuff(s, f, element as Debuff);
  // 디버프 심법: 맞힐 때 확률(독·출혈·지속 피해에는 다시 걸지 않는다)
  if (!chained)
    for (const [st, k] of PROC_STATS) {
      const c = pv(s, st);
      if (c > 0 && s.rng.next() < c) applyDebuff(s, f, k);
    }
  // 가시 돋친(되돌리는) 정예: 때린 쪽이 조금 받는다
  if (hasAffix(f, 'spiteful') && s.t >= s.thornAt) {
    s.thornAt = s.t + 0.5;
    hurtPlayer(s, AFFIX.get('spiteful')!.thorns ?? 3, true);
  }
  if (knock && !firm && rs('knock') > 0) {
    knock *= rs('knock');
    const dx = f.x - s.player.x;
    const dy = f.y - s.player.y;
    const d = Math.hypot(dx, dy) || 1;
    // 위험 칸(용암·물·허공)으로 밀려나면 빠진다
    const tx = f.x + (dx / d) * knock;
    const ty = f.y + (dy / d) * knock;
    if (!f.def.fly && cellAt(s.terrain, tx, ty) === T.Hazard) {
      f.x = tx;
      f.y = ty;
      fallFoe(s, f);
    } else {
      const [nx, ny] = f.def.fly ? [tx, ty] : moveCircle(s.terrain, f.x, f.y, (dx / d) * knock, (dy / d) * knock, f.def.radius * 0.6);
      f.x = nx;
      f.y = ny;
    }
  }
  if (s.events.length < 400) s.events.push({ type: 'hit', x: f.x, y: f.y, damage: dmg, crit });
  // 뇌전 세트: 가까운 하나로 튄다
  if (element === 'shock' && !chained && setOn(s, 'shock')) {
    let best: Foe | null = null;
    let bd = S.shock.range! ** 2;
    for (const o of s.foes) {
      if (o === f || o.dead) continue;
      const dd = (o.x - f.x) ** 2 + (o.y - f.y) ** 2;
      if (dd < bd) {
        bd = dd;
        best = o;
      }
    }
    if (best) {
      s.events.push({ type: 'chain', pts: [[f.x, f.y - 20], [best.x, best.y - 20]], color: '#cdb8ff' });
      damageFoe(s, best, base * S.shock.frac!, 0, undefined, true);
    }
  }
  if (f.boss && !f.dead) bossPhase(s, f);
  if (f.hp <= 0 && !f.dead) killFoe(s, f);
  return dmg;
}
/** 마지막 기술 피해(2026-11-25): 보스·정예는 rankMul배, 한 번 쓸 때 최대 체력의 rankCap까지만 */
function ultHit(s: State, f: Foe, base: number, knock = 0, element?: WeaponDef['element']): void {
  const U = RULES.ult;
  const rank = f.boss || f.def.rank === 'boss' ? 'boss' : f.def.rank || f.elite || f.area !== undefined ? 'elite' : null;
  if (!rank) {
    damageFoe(s, f, base, knock, element);
    return;
  }
  if (f.ultCast !== s.ultCast) {
    f.ultCast = s.ultCast;
    f.ultDealt = 0;
  }
  const left = f.maxHp * U.rankCap[rank] - (f.ultDealt ?? 0);
  if (left <= 0) return;
  f.ultDealt = (f.ultDealt ?? 0) + damageFoe(s, f, base * U.rankMul[rank], knock, element, false, left);
}
/** 마지막 기술 피해 배율: 시간(스토리는 장마다 더)마다 오른다 */
export const ultScale = (s: State): number => {
  const S = RULES.ult.scale;
  const m = s.t / 60 + (s.mode === 'endless' ? 0 : s.chapterIndex * S.perChapter);
  return Math.min(S.max, S.base + S.perMin * m);
};

/** 위험 칸에 빠짐: 보통 그림자는 끝, 정예·보스는 큰 피해(every초에 한 번) */
function fallFoe(s: State, f: Foe): void {
  if (f.dead) return;
  s.events.push({ type: 'fall', x: f.x, y: f.y });
  if (!f.def.rank && !f.elite && !f.golden) return killFoe(s, f);
  if (s.t - (f.fellAt ?? -99) < RULES.fall.every) return;
  f.fellAt = s.t;
  f.hp -= f.maxHp * RULES.fall.rank;
  if (f.hp <= 0) killFoe(s, f);
}

/** 보스 단계: 체력이 줄 때마다 빨라지고 무리를 부른다 */
function bossPhase(s: State, f: Foe): void {
  const B = RULES.boss;
  const ph = f.phase ?? 0;
  if (s.mode === 'story' ? s.chapterIndex + 1 < s.diff.phasesFrom : s.stage < 1) return;
  if (ph >= B.phases.length || f.hp > f.maxHp * B.phases[ph]) return;
  f.phase = ph + 1;
  s.events.push({ type: 'phase', phase: f.phase + 1, name: f.def.name });
  s.events.push({ type: 'event', text: `${f.def.name}이(가) 분노한다 — ${f.phase + 1}단계`, kind: 'boss' });
  for (let i = 0; i < B.summon; i++) {
    const a = (i / B.summon) * Math.PI * 2;
    const x = f.x + Math.cos(a) * 90;
    const y = f.y + Math.sin(a) * 90;
    if (walkable(s.terrain, x, y)) spawnFoe(s, pickRole(s, { main: 2, fast: 1 }), x, y);
  }
}

/** 깨지는 것(항아리·등불): 무공이 닿으면 깨져 물건을 떨군다 */
function hitProps(s: State, x: number, y: number, r: number): void {
  for (const p of s.props) {
    if (!p.alive || (p.x - x) ** 2 + (p.y - y) ** 2 > (r + 16) ** 2) continue;
    p.alive = false;
    s.events.push({ type: 'prop', x: p.x, y: p.y });
    const kind = s.rng.weighted(PROP_ITEMS, (d) => d.prop ?? 0)!.id;
    s.items.push({ x: p.x, y: p.y, kind });
  }
}

const PROP_ITEMS = [...ITEMS.values()].filter((d) => (d.prop ?? 0) > 0);
const DROP_ITEMS = [...ITEMS.values()].filter((d) => (d.drop ?? 0) > 0);

/** 잠긴 무공·심법 n개를 연다(보스·중간 보스·비급): 이 인물의 것은 무겁게, 귀한 것은 가볍게 */
export function unlockRandom(s: State, n: number): string[] {
  const got: string[] = [];
  if (!s.locked) return got;
  const U = RULES.unlock;
  for (let i = 0; i < n && s.locked.size; i++) {
    const ids = [...s.locked];
    const id = s.rng.weighted(ids, (x) => (U.rarityWeight[rarityOf(x)] ?? 0.5) * ((WEAPONS.get(x)?.owner ?? '*') === s.hero.id ? U.ownWeight : 1))!;
    s.locked.delete(id);
    s.unlocks.push(id);
    got.push(id);
    s.events.push({ type: 'unlock', id, name: nameOf(id) });
  }
  return got;
}

function killFoe(s: State, f: Foe): void {
  f.dead = true;
  s.kills++;
  s.chapterKills++;
  // 구역: 쓰러진 자리의 특성(피의 성당 회복 · 납골당 되살아남) · 결 조각 더
  const fa = areaAt(s, f.x, f.y);
  const fau = fa >= 0 ? s.areas[fa]?.def.aura : undefined;
  if (fau?.kind === 'drain' && s.areaIn === fa) s.player.hp = Math.min(s.player.maxHp, s.player.hp + fau.heal);
  if (fau?.kind === 'revive' && !f.def.rank && !f.small && !f.golden && s.rng.next() < fau.chance) {
    const k = spawnFoe(s, f.def.id, f.x, f.y);
    if (k) {
      k.small = true;
      k.hp = k.maxHp = Math.max(1, Math.round(f.maxHp * 0.5));
      k.variant = undefined;
      k.burrowUntil = s.t + 0.8;
      s.events.push({ type: 'skill', x: f.x, y: f.y, color: '#e8dcb8', kind: 'burrow' });
    }
  }
  if (f.area !== undefined) areaBossDown(s, f);
  // 갈라지는(정의·변종): 작은 것 n
  const nSplit = f.small ? 0 : (f.def.split ?? variantOf(f)?.split ?? 0);
  for (let i = 0; i < nSplit; i++) {
    const a = (i / nSplit) * Math.PI * 2;
    const k = spawnFoe(s, f.def.id, f.x + Math.cos(a) * 20, f.y + Math.sin(a) * 20);
    if (k) {
      k.small = true;
      k.variant = undefined;
      k.scale = 0.7;
      k.hp = k.maxHp = Math.max(1, Math.round(f.maxHp * 0.3));
      k.damage = f.damage * 0.6;
      k.element = f.element;
    }
  }
  // 속성 그림자가 쓰러지며 남기는 것: 불 웅덩이 · 독 구름 · 서리 고리
  const EL = f.element ? RULES.variants.element[f.element] : undefined;
  if (EL?.deathZone) addFoeZone(s, f.x, f.y, EL.deathZone.radius, EL.deathZone.dps * s.chapter.dmg, EL.deathZone.seconds, f.element!);
  if (EL?.deathRing) s.slams.push({ x: f.x, y: f.y, r: EL.deathRing.radius, damage: EL.deathRing.damage * s.chapter.dmg, born: s.t, at: s.t + EL.deathRing.delay, color: '#8fd3ff', shape: 'ring', r0: EL.deathRing.radius * 0.55 });
  // 자폭병을 먼저 쓰러뜨리면: 그 자리에서 터져 둘레 그림자만 다친다(인물은 안 다친다)
  const fz = fuseOf(f);
  if (fz) {
    s.events.push({ type: 'burst', x: f.x, y: f.y, r: fz.radius });
    for (const o of s.foes) if (!o.dead && o !== f && (o.x - f.x) ** 2 + (o.y - f.y) ** 2 < fz.radius ** 2) damageFoe(s, o, f.maxHp * 1.5 + 20, 30, undefined, true);
  }
  // 화염 세트: 불붙은 채 쓰러지면 둘레로 번진다
  if (s.t < f.burnUntil && setOn(s, 'fire')) {
    const F = RULES.sets.fire;
    s.events.push({ type: 'burst', x: f.x, y: f.y, r: F.radius! });
    for (const o of s.foes) if (!o.dead && (o.x - f.x) ** 2 + (o.y - f.y) ** 2 < F.radius! ** 2) {
      o.burnUntil = s.t + 2;
      damageFoe(s, o, F.damage! * (1 + s.chapterIndex * 0.3), 0, undefined, true);
    }
  }
  // 수식어: 갈라짐 · 죽으며 터짐
  for (const id of f.affixes ?? []) {
    const a = AFFIX.get(id);
    if (a?.split && !f.small)
      for (let i = 0; i < a.split; i++) {
        const k = spawnFoe(s, rolePool(s.chapter, 'main')[0], f.x + (i ? 18 : -18), f.y);
        if (k) {
          k.small = true;
          k.hp = k.maxHp = Math.round(k.maxHp * 0.6);
        }
      }
    if (a?.deathSlam) s.slams.push({ x: f.x, y: f.y, r: a.deathSlam.radius, damage: a.deathSlam.damage * s.chapter.dmg, born: s.t, at: s.t + a.deathSlam.delay, color: '#ff4a6a' });
  }
  const rank = f.def.rank;
  s.ult = Math.min(RULES.ult.max, s.ult + (rank === 'boss' ? RULES.ult.boss : rank === 'elite' ? RULES.ult.elite : RULES.ult.kill) * stat.ultGain(s));
  s.events.push({ type: 'kill', x: f.x, y: f.y, foe: f.def.id, rank });
  if (f.def.xp > 0) s.gems.push({ tier: gemTierOf(f.def), x: f.x, y: f.y, xp: f.def.xp * (1 + 0.15 * s.chapterIndex) * (fa >= 0 ? AREAS.reward.xp * (fau?.kind === 'tyrant' ? fau.xp : 1) : 1), pulled: false });
  if (f.golden) {
    // 금빛 그림자: 금괴 셋 + 상자
    for (let i = 0; i < 3; i++) s.items.push({ x: f.x + (i - 1) * 26, y: f.y + 14, kind: 'gold_bar' });
    s.items.push({ x: f.x, y: f.y - 18, kind: 'chest' });
  } else if ((rank || f.elite) && (s.mode !== 'endless' || rank === 'boss' || s.rng.next() < RULES.endless.eliteChest)) s.items.push({ x: f.x, y: f.y, kind: 'chest' });
  else {
    const r = s.rng.next();
    let acc = 0;
    for (const d of DROP_ITEMS) {
      acc += d.drop!;
      if (r < acc) {
        s.items.push({ x: f.x, y: f.y, kind: d.id });
        break;
      }
    }
  }
  if (f.mid) {
    unlockRandom(s, RULES.unlock.mid);
    // 이어 하기 자리: 여기서 지면 중간 보스 뒤에서 다시
    s.checkpoint = { t: s.t, carry: carryOf(s) };
    s.events.push({ type: 'event', text: '중간 보스를 넘었다 — 여기서부터 다시 할 수 있다', kind: 'checkpoint' });
  }
  if (f.boss && s.arena.length) openArena(s);
  if (f.boss) unlockRandom(s, RULES.unlock.boss);
  if (f.boss) {
    s.bossKills.push(f.def.id);
    if (s.mode === 'endless') endlessBossDown(s, f);
    else {
      s.result = 'clear';
      s.events.push({ type: 'clear' });
    }
  }
}

export function spawnFoe(s: State, id: string, x: number, y: number, boss = false): Foe | null {
  const def = FOES.get(id);
  if (!def) return null;
  if (!boss && !def.rank && s.foes.length >= RULES.foes.max) return null;
  // 늦은 장은 체력 시계도 앞당겨 시작한다
  const minute = (s.t + s.warm) / 60;
  const ch = s.chapter;
  const hp = Math.round(def.hp * ch.hp * (1 + RULES.foes.hpPerMinute * minute * (def.rank === 'boss' ? 0.3 : 1)));
  const f: Foe = {
    uid: s.uid++,
    def,
    x,
    y,
    hp,
    maxHp: hp,
    damage: def.damage * ch.dmg,
    vx: 0,
    vy: 0,
    hitAt: -9,
    slowUntil: 0,
    burnUntil: 0,
    stunUntil: 0,
    vulnUntil: 0,
    skillAt: (def.skills ?? []).map((k) => s.t + k.every * (0.4 + s.rng.next() * 0.6)),
    dashUntil: 0,
    dashAt: s.t + 1 + s.rng.next() * 2,
    fuseAt: 0,
    dead: false,
    boss,
  };
  s.foes.push(f);
  if (boss) s.boss = f;
  if (def.rank === 'elite') giveAffixes(s, f);
  f.element = def.element;
  if (!def.rank && !boss) giveVariant(s, f);
  return f;
}

/** 변종: 보통 그림자에 강화·특성·속성·자폭 중 하나(장·분마다 확률이 오른다) */
const VARIANTS = new Map(RULES.variants.list.map((v) => [v.id, v]));
function giveVariant(s: State, f: Foe): void {
  const V = RULES.variants;
  if (s.mode === 'endless' && s.t / 60 < V.chance.endlessFrom) return;
  const level = s.mode === 'endless' ? s.stage + s.t / 240 : s.chapterIndex;
  const chance = Math.min(V.chance.max, V.chance.base + V.chance.perChapter * level + (V.chance.perMin * s.t) / 60) * (level < 1 ? 0.35 : 1);
  if (s.rng.next() >= chance) return;
  const pool = V.list.filter((v) => (v.from ?? 0) <= level && !(v.element && f.def.element) && !(v.fuse && f.def.fuse));
  const v = s.rng.weighted(pool, (x) => x.weight);
  if (v) applyVariant(f, v);
}
export function applyVariant(f: Foe, v: VariantDef): void {
  f.variant = v.id;
  if (v.hp) f.hp = f.maxHp = Math.round(f.maxHp * v.hp);
  if (v.damage) f.damage *= v.damage;
  if (v.scale) f.scale = v.scale;
  if (v.element) f.element = v.element;
}
const variantOf = (f: Foe): VariantDef | undefined => (f.variant ? VARIANTS.get(f.variant) : undefined);
const fuseOf = (f: Foe): FuseDef | undefined => f.def.fuse ?? variantOf(f)?.fuse;

/** 정예 수식어를 붙인다(뒤 장은 둘) */
function giveAffixes(s: State, f: Foe): void {
  const A = RULES.affix;
  const n = (s.mode === 'endless' ? Math.min(3, 1 + Math.floor(s.stage / 2)) : s.chapterIndex + 1 >= A.lateFrom ? A.lateCount : A.count) + s.diff.affix;
  const pool = AFFIXES.filter((a) => !(a.noBoss && f.boss));
  f.affixes = [];
  for (let i = 0; i < n && pool.length; i++) {
    const a = pool.splice(s.rng.int(0, pool.length - 1), 1)[0];
    f.affixes.push(a.id);
    if (a.hp) f.hp = f.maxHp = Math.round(f.maxHp * a.hp);
    if (a.damage) f.damage *= a.damage;
  }
}
/** 수식어 걸음 배율 */
const affixSpeed = (f: Foe): number => (f.affixes ?? []).reduce((m, id) => m * (AFFIX.get(id)?.speed ?? 1), 1);

/** 인물 둘레(min~max) 걸을 수 있는 자리. 나는 놈은 벽만 아니면 */
function spawnPoint(s: State, fly: boolean, min = RULES.foes.spawnRadius[0], max = RULES.foes.spawnRadius[1], angle?: number): [number, number] | null {
  const W = s.terrain.w * CELL;
  const H = s.terrain.h * CELL;
  for (let i = 0; i < 14; i++) {
    const a = angle !== undefined ? angle + (s.rng.next() - 0.5) * 0.5 : s.rng.next() * Math.PI * 2;
    const r = min + s.rng.next() * (max - min);
    const x = s.player.x + Math.cos(a) * r;
    const y = s.player.y + Math.sin(a) * r;
    if (x < CELL || y < CELL || x > W - CELL || y > H - CELL) continue;
    if (fly ? cellAt(s.terrain, x, y) !== T.Wall : walkable(s.terrain, x, y)) return [x, y];
  }
  return null;
}

const rolePool = (c: ChapterDef, role: Role): string[] => (c.roles[role]?.length ? c.roles[role] : c.roles.main);
/** 특수 그림자(자폭병·저격수·무녀…): 장마다·분마다 오르는 확률로 장 무리 대신 */
const SPECIALS = [...FOES.values()].filter((f) => f.special);
function pickRole(s: State, mix: Partial<Record<Role, number>>): string {
  const SC = RULES.specials.chance;
  // 무한 모드: endlessFrom분부터, 보스 넘긴 수 + 4분마다 한 장씩
  const level = s.mode === 'endless' ? (s.t / 60 < SC.endlessFrom ? -99 : s.stage + s.t / 240) : s.chapterIndex;
  // 1장은 덜(처음 만나는 장이 너무 거칠지 않게)
  const chance = Math.min(SC.max, SC.base + SC.perChapter * level + (SC.perMin * s.t) / 60) * (level < 1 ? 0.35 : 1);
  if (SPECIALS.length && s.rng.next() < chance) {
    const open = SPECIALS.filter((f) => f.special!.from <= level);
    const pick = open.length ? s.rng.weighted(open, (f) => f.special!.weight) : null;
    if (pick) return pick.id;
  }
  // 구역 안: 그 구역의 무리가 섞여 나온다
  if (s.areaIn >= 0 && s.rng.next() < AREAS.minions) {
    const af = s.areas[s.areaIn].def.foes;
    return af[s.rng.int(0, af.length - 1)];
  }
  const roles = Object.keys(mix) as Role[];
  const role = s.rng.weighted(roles, (r) => mix[r] ?? 0) ?? 'main';
  const pool = rolePool(s.chapter, role);
  return pool[s.rng.int(0, pool.length - 1)];
}
function spawnAround(s: State, id: string, min?: number, max?: number, angle?: number): Foe | null {
  const def = FOES.get(id);
  if (!def) return null;
  const pt = spawnPoint(s, !!def.fly, min, max, angle);
  return pt ? spawnFoe(s, id, pt[0], pt[1]) : null;
}

/** 물건 하나를 인물 둘레 min~max 걸을 수 있는 곳에 놓는다 */
function placeItem(s: State, kind: string, min: number, max: number, stay?: number): boolean {
  const pt = spawnPoint(s, false, min, max);
  if (pt) {
    s.items.push({ x: pt[0], y: pt[1], kind, until: stay ? s.t + stay : undefined });
    // 장소는 지도에 보이게 둘레를 밝힌다
    if (ITEMS.get(kind)?.place) reveal(s, 3, { x: pt[0], y: pt[1] });
  }
  return !!pt;
}
/** 정예: 단단한 놈을 네 배 체력으로(상자를 떨군다) */
function spawnElite(s: State, min: number, max: number): void {
  const f = spawnAround(s, pickRole(s, { tank: 2, main: 1 }), min, max);
  if (!f) return;
  f.hp *= 4;
  f.maxHp = f.hp;
  f.damage *= 1.4;
  f.elite = true;
  giveAffixes(s, f);
}

/** 보스 아레나: 인물 둘레 arena칸 반지름 고리의 바닥을 벽으로 닫는다(보스가 쓰러지면 연다) */
function closeArena(s: State): void {
  const t = s.terrain;
  const R = RULES.boss.arena;
  const cx = Math.floor(s.player.x / CELL);
  const cy = Math.floor(s.player.y / CELL);
  for (let y = cy - R - 1; y <= cy + R + 1; y++)
    for (let x = cx - R - 1; x <= cx + R + 1; x++) {
      if (x < 0 || y < 0 || x >= t.w || y >= t.h) continue;
      const d = Math.hypot(x - cx, y - cy);
      const i = y * t.w + x;
      if (d >= R - 0.5 && d < R + 0.7 && t.cells[i] !== T.Wall) {
        s.arena.push(i * 8 + t.cells[i]);
        t.cells[i] = T.Wall;
      }
    }
  // 고리 밖 그림자는 틈 너머로 사라진다(보스와 호위만 남는다)
  for (const f of s.foes) if (!f.dead && Math.hypot(f.x / CELL - cx, f.y / CELL - cy) > R - 1) f.dead = true;
  s.terrainRev++;
  s.events.push({ type: 'terrain' });
  s.events.push({ type: 'event', text: '틈이 닫혔다 — 보스와 둘만 남았다', kind: 'boss' });
}
function openArena(s: State): void {
  for (const v of s.arena) s.terrain.cells[v >> 3] = v & 7;
  s.arena = [];
  s.terrainRev++;
  s.events.push({ type: 'terrain' });
}

/** 장 대표 기믹(story.json chapters[].gimmick) — every초마다 */
function runGimmick(s: State): void {
  const g = s.chapter.gimmick;
  const p = s.player;
  // 예고한 칸이 바뀐다(용암 범람·무너짐)
  if (s.warnCells && s.t >= s.warnCells.at) {
    for (const i of s.warnCells.cells) s.terrain.cells[i] = s.warnCells.to;
    s.warnCells = null;
    s.terrainRev++;
    s.events.push({ type: 'terrain' });
    // 그 칸에 있던 그림자는 빠진다
    for (const f of s.foes) if (!f.dead && !f.def.fly && cellAt(s.terrain, f.x, f.y) === T.Hazard) fallFoe(s, f);
  }
  if (s.gust && s.t < s.gust.until) [p.x, p.y] = moveCircle(s.terrain, p.x, p.y, s.gust.dx * DT, s.gust.dy * DT, RULES.player.radius * 0.8);
  if (!g || s.t < s.gimmickAt || s.result) return;
  s.gimmickAt = s.t + g.every;
  s.events.push({ type: 'event', text: g.text, kind: 'gimmick' });
  const dmg = (g.damage ?? 15) * s.chapter.dmg;
  switch (g.kind) {
    case 'gust': {
      const a = s.rng.next() * Math.PI * 2;
      s.gust = { until: s.t + (g.dur ?? 5), dx: Math.cos(a) * (g.force ?? 70), dy: Math.sin(a) * (g.force ?? 70) };
      break;
    }
    case 'howl':
      for (let i = 0; i < (g.count ?? 10); i++) spawnAround(s, pickRole(s, { fast: 2, main: 1 }), 360, 430, (i / (g.count ?? 10)) * Math.PI * 2);
      break;
    case 'alley':
      for (let i = 0; i < (g.count ?? 7); i++) spawnAround(s, pickRole(s, { fast: 2, main: 1 }), 150, 260);
      break;
    case 'whiteout':
      s.effects.push({ kind: 'fog', mul: 1, until: s.t + (g.dur ?? 12) });
      s.slowUntil = s.t + (g.dur ?? 12);
      s.slowMul = g.slow ?? 0.85;
      break;
    case 'eclipse':
      s.effects.push({ kind: 'fog', mul: 1, until: s.t + (g.dur ?? 10) }, { kind: 'foeSpeed', mul: 1.2, until: s.t + (g.dur ?? 10) });
      break;
    case 'meteor':
      s.rains.push({ until: s.t + (g.dur ?? 8), every: 0.45, next: s.t, damage: dmg, radius: g.radius ?? 80, color: '#ff6a3a' });
      break;
    case 'palm':
      s.slams.push({ x: p.x, y: p.y, r: g.radius ?? 150, damage: dmg, born: s.t, at: s.t + (g.delay ?? 1.5), color: '#c0283a' });
      break;
    case 'hands': {
      // 인물 둘레 벽 옆 칸에서 손이 솟는다
      const t = s.terrain;
      const cx = Math.floor(p.x / CELL);
      const cy = Math.floor(p.y / CELL);
      const near: number[] = [];
      for (let y = cy - 7; y <= cy + 7; y++)
        for (let x = cx - 7; x <= cx + 7; x++) {
          if (x < 1 || y < 1 || x >= t.w - 1 || y >= t.h - 1 || !walkable(t, (x + 0.5) * CELL, (y + 0.5) * CELL)) continue;
          if ([t.cells[y * t.w + x - 1], t.cells[y * t.w + x + 1], t.cells[(y - 1) * t.w + x], t.cells[(y + 1) * t.w + x]].includes(T.Wall)) near.push(y * t.w + x);
        }
      for (let i = 0; i < (g.count ?? 3) && near.length; i++) {
        const c = near.splice(s.rng.int(0, near.length - 1), 1)[0];
        s.slams.push({ x: ((c % t.w) + 0.5) * CELL, y: (Math.floor(c / t.w) + 0.5) * CELL, r: g.radius ?? 70, damage: dmg, born: s.t, at: s.t + 1.1, color: '#8a6a4a' });
      }
      break;
    }
    case 'lava':
    case 'collapse': {
      // 위험 칸 옆 바닥을 몇 칸 골라 예고(인물 자리는 빼고) → warn초 뒤 위험 칸
      const t = s.terrain;
      const cand: number[] = [];
      const cx = Math.floor(p.x / CELL);
      const cy = Math.floor(p.y / CELL);
      for (let y = cy - 14; y <= cy + 14; y++)
        for (let x = cx - 14; x <= cx + 14; x++) {
          if (x < 1 || y < 1 || x >= t.w - 1 || y >= t.h - 1) continue;
          const i = y * t.w + x;
          if (t.cells[i] !== T.Floor && t.cells[i] !== T.Slow) continue;
          if (Math.abs(x - cx) <= 1 && Math.abs(y - cy) <= 1) continue;
          if ([t.cells[i - 1], t.cells[i + 1], t.cells[i - t.w], t.cells[i + t.w]].includes(T.Hazard)) cand.push(i);
        }
      const cells: number[] = [];
      for (let k = 0; k < (g.cells ?? 14) && cand.length; k++) cells.push(cand.splice(s.rng.int(0, cand.length - 1), 1)[0]);
      if (cells.length) {
        s.warnCells = { cells, at: s.t + (g.warn ?? 3), to: T.Hazard };
        s.events.push({ type: 'warn', cells, at: s.warnCells.at });
      }
      break;
    }
  }
}

/** 무한 모드 한 칸: 시계에 따라 강해지고, 1~2분마다 돌발 이벤트, 3분마다 보스(못 잡으면 광폭화), 상인·수련소 */
function runEndless(s: State): void {
  const E = RULES.endless;
  const m = s.t / 60;
  // 그림자 체력·공격은 분마다 오른다(장 틀 위에)
  s.chapter.hp = 1 + E.hp.perMin * m + E.hp.sq * m * m;
  s.chapter.dmg = 1 + E.dmg.perMin * m + E.dmg.sq * m * m;
  // 그림자 무리는 보스를 넘길 때마다 다음 장 것으로
  const src = STORY.chapters[s.stage % STORY.chapters.length];
  if (s.chapter.roles !== src.roles) s.chapter.roles = src.roles;
  if (s.t >= s.nextRandomAt) {
    s.nextRandomAt = s.t + E.event[0] + s.rng.next() * (E.event[1] - E.event[0]);
    // 처음 4분은 거센 이벤트(매복·쏟아짐·광폭·저주 상자)를 빼고 몸을 풀게 한다
    const harsh = (e: TimelineEvent) => ['ambush', 'surge', 'frenzy', 'rain'].includes(e.kind) || e.item === 'cursed' || e.kind === 'bigwave';
    const pool = [...STORY.random.events, ...STORY.timeline.events.filter((e) => ['swarm', 'ring', 'bigwave'].includes(e.kind))].filter((e) => m >= 4 || !harsh(e));
    const ev = s.rng.weighted(pool, (e) => ('weight' in e ? (e as { weight: number }).weight : 2))!;
    s.timeline.push({ ...ev, at: s.t });
  }
  if (s.t >= s.nextBossAt && !s.boss) {
    s.nextBossAt = Infinity;
    s.timeline.push({ kind: 'boss', at: s.t, count: E.boss.escort[0] + s.stage * E.boss.escort[1], text: '보스' });
  }
  if (s.t >= s.nextShopAt) {
    s.nextShopAt = s.t + E.shop.every;
    if (placeItem(s, 'merchant', 300, 650, E.shop.stay)) s.events.push({ type: 'event', text: `떠돌이 상인이 수레를 세웠다 — 지도의 수레 표식, ${E.shop.stay}초 뒤 떠난다`, kind: 'chest' });
  }
  if (s.t >= s.nextDojoAt) {
    s.nextDojoAt = s.t + E.dojo.every;
    if (placeItem(s, 'dojo', 300, 650, E.dojo.stay)) s.events.push({ type: 'event', text: `수련소가 열렸다 — 풀에 없는 무공을 사고·올리고·내려놓는다(${E.dojo.stay}초)`, kind: 'chest' });
  }
  // 보스 광폭화: 나온 뒤 enrage초 안에 못 잡으면 보스와 무리가 거세진다(점점 더)
  const b = s.boss;
  if (b && !b.dead && b.bornAt !== undefined) {
    const over = s.t - b.bornAt - E.boss.enrage;
    if (over >= 0 && !b.enraged) {
      b.enraged = true;
      b.damage *= E.boss.damage;
      b.dmgMul = (b.dmgMul ?? 1) * E.boss.damage;
      s.effects.push({ kind: 'foeSpeed', mul: E.boss.crowdSpeed, until: Infinity }, { kind: 'spawn', mul: E.boss.crowdSpawn, until: Infinity });
      s.events.push({ type: 'event', text: `${b.def.name} 광폭화 — 빨라지고 거세진다! 어서 쓰러뜨려라`, kind: 'boss' });
      s.events.push({ type: 'phase', phase: 9, name: b.def.name });
    }
    if (b.enraged && Math.floor(over / E.boss.rampEvery) !== Math.floor((over - DT) / E.boss.rampEvery)) {
      b.damage *= 1 + E.boss.ramp;
      b.dmgMul = (b.dmgMul ?? 1) * (1 + E.boss.ramp);
    }
  }
}
/** 무한 모드 보스를 넘겼다: 광폭화를 풀고, 다음 장 무리로, 상자·비급 */
function endlessBossDown(s: State, f: Foe): void {
  s.stage++;
  s.boss = null;
  s.nextBossAt = s.t + RULES.endless.boss.every;
  s.effects = s.effects.filter((e) => e.until !== Infinity);
  s.items.push({ x: f.x + 30, y: f.y, kind: 'chest' }, { x: f.x - 30, y: f.y, kind: 'gold_bar' });
  s.events.push({ type: 'event', text: `보스 ${s.stage}을 넘었다 — 그림자가 ${STORY.chapters[s.stage % STORY.chapters.length].name.replace(/^\d+장 /, '')}의 것으로 바뀐다`, kind: 'boss' });
}
/** 무한 모드 · 판 위 경과·다음 보스까지 */
export const endlessInfo = (s: State): { stage: number; bossIn: number; enraged: boolean } => ({ stage: s.stage, bossIn: Math.max(0, s.nextBossAt - s.t), enraged: !!s.boss?.enraged });

/** 판의 무공 풀 밖의 것(무한 모드 상인·수련소가 판다): 인물 것·공통 것 먼저, 가끔 다른 문파 무공(값 foreignPrice배) */
function offPool(s: State, count: number, price: number): Choice[] {
  const owned = new Set([...s.weapons.map((w) => w.id), ...s.passives.keys()]);
  const free = (id: string) => !owned.has(id) && !s.pool?.has(id) && !s.banished.has(id);
  const mine = [...WEAPONS.values()].filter((d) => !d.evolved && !d.relic && free(d.id) && (d.owner === s.hero.id || d.owner === '*')).map((d) => d.id);
  const foreign = [...WEAPONS.values()].filter((d) => !d.evolved && !d.relic && free(d.id) && d.owner !== s.hero.id && d.owner !== '*').map((d) => d.id);
  const passives = [...PASSIVES.keys()].filter(free);
  const out: Choice[] = [];
  const take = (arr: string[], mul: number) => {
    if (!arr.length) return;
    const id = arr.splice(s.rng.int(0, arr.length - 1), 1)[0];
    const r = rarityOf(id);
    const rk = r === 'legendary' ? 1.8 : r === 'epic' ? 1.45 : r === 'rare' ? 1.2 : 1;
    out.push({ kind: 'buyskill', id, lv: Math.round(price * mul * rk) });
  };
  for (let i = 0; i < count; i++) {
    const roll = s.rng.next();
    if (roll < 0.22 && foreign.length) take(foreign, RULES.endless.foreignPrice);
    else if (roll < 0.45 && passives.length) take(passives, 0.8);
    else if (mine.length) take(mine, 1);
    else take(passives, 0.8);
  }
  return out;
}
/** 수련소(무한 모드): 풀 밖의 새 무공·심법 사기 · 가진 것 올리기 · 가진 것 내려놓기(금화를 돌려받고 칸을 비운다) + 지나가기 */
function offerSkillShop(s: State, count: number): void {
  const P = RULES.endless.dojoPrices;
  const m = s.t / 60;
  const out: Choice[] = s.pool ? offPool(s, count, P.buy + P.buyPerMin * m) : [];
  if (!s.pool) {
    const fresh = choicePool(s).filter((c) => c.lv === 1);
    for (let i = 0; i < count && fresh.length; i++) {
      const c = fresh.splice(s.rng.int(0, fresh.length - 1), 1)[0];
      out.push({ kind: 'buyskill', id: c.id, lv: Math.round(P.buy + P.buyPerMin * m) });
    }
  }
  const ups = s.weapons.filter((w) => w.lv < WEAPONS.get(w.id)!.levels.length && !isRelic(w.id));
  for (let i = 0; i < 2 && ups.length; i++) {
    const w = ups.splice(s.rng.int(0, ups.length - 1), 1)[0];
    out.push({ kind: 'upskill', id: w.id, lv: P.up + P.upPerLv * (w.lv + 1) });
  }
  const sellable = s.weapons.slice(1).filter((w) => !isRelic(w.id));
  if (sellable.length) {
    const w = sellable[s.rng.int(0, sellable.length - 1)];
    out.push({ kind: 'sellskill', id: w.id, lv: P.sell + 10 * w.lv });
  }
  s.pending = [...out, { kind: 'leave', id: 'leave', lv: 0 }];
}

function runTimeline(s: State): void {
  const evs = s.timeline;
  while (s.nextEvent < evs.length && s.t >= evs[s.nextEvent].at) {
    const ev = evs[s.nextEvent++];
    const c = s.chapter;
    const label = ev.kind === 'mid' ? `중간 보스 — ${FOES.get(c.roles.mid)?.name}` : ev.kind === 'boss' ? `보스 — ${FOES.get(c.roles.boss)?.name}` : ev.text;
    s.events.push({ type: 'event', text: label, kind: ev.kind });
    // 무리 수도 장의 빠르기 배율을 따른다(1장은 적게)
    const n = Math.round((ev.count ?? 20) * c.rate);
    switch (ev.kind) {
      case 'swarm': {
        const a = s.rng.next() * Math.PI * 2;
        for (let i = 0; i < n; i++) spawnAround(s, pickRole(s, { [ev.role ?? 'main']: 1 }), 600, 760, a);
        break;
      }
      case 'ring':
        for (let i = 0; i < n; i++) spawnAround(s, pickRole(s, { [ev.role ?? 'main']: 1 }), 360, 420, (i / n) * Math.PI * 2);
        break;
      case 'bigwave':
        for (let i = 0; i < n; i++) spawnAround(s, pickRole(s, ev.mix ?? { main: 1 }), 560, 900, (i / n) * Math.PI * 2);
        break;
      case 'mid':
      case 'boss': {
        const id = ev.kind === 'mid' ? c.roles.mid : c.roles.boss;
        const boss = ev.kind === 'boss';
        const pt = (boss ? spawnPoint(s, false, RULES.boss.spawn[0], RULES.boss.spawn[1]) : spawnPoint(s, false, 460, 560)) ?? [s.player.x + 300, s.player.y];
        if (boss && s.mode === 'story') closeArena(s);
        const big = spawnFoe(s, id, pt[0], pt[1], boss);
        if (big) big.bornAt = s.t;
        // 무한 모드 보스: 넘긴 보스 수만큼 단단해진다
        if (big && boss && s.mode === 'endless') {
          big.hp = big.maxHp = Math.round(big.maxHp * (RULES.endless.boss.hpBase + RULES.endless.boss.hpPerStage * s.stage));
          big.dmgMul = RULES.endless.boss.dmgBase + RULES.endless.boss.dmgPerStage * s.stage;
          big.damage *= big.dmgMul;
        }
        if (big && ev.kind === 'mid') big.mid = true;
        for (let i = 0; i < n; i++) spawnAround(s, pickRole(s, { main: 2, fast: 1, ranged: 1 }), 520, 860, (i / n) * Math.PI * 2);
        break;
      }
      case 'rain':
        s.rains.push({ until: s.t + (ev.dur ?? 20), every: ev.every ?? 0.6, next: s.t, damage: (ev.damage ?? 10) * c.dmg, radius: ev.radius ?? 60, color: ev.color ?? '#ff4a4a' });
        break;
      case 'blizzard':
        s.slowUntil = s.t + (ev.dur ?? 30);
        s.slowMul = ev.slow ?? 0.75;
        break;
      // ── 돌발 이벤트(2026-11-21) ──
      case 'golden': {
        const pool = rolePool(c, 'fast');
        const f = spawnAround(s, pool[s.rng.int(0, pool.length - 1)], 300, 420);
        if (f) {
          f.hp = f.maxHp = Math.round(f.maxHp * (ev.hp ?? 30));
          f.golden = s.t + (ev.dur ?? 25);
          f.damage = 0;
        }
        break;
      }
      case 'fog':
        s.effects.push({ kind: 'fog', mul: 1, until: s.t + (ev.dur ?? 25) });
        break;
      case 'frenzy':
        s.effects.push({ kind: 'foeSpeed', mul: ev.mul ?? 1.35, until: s.t + (ev.dur ?? 20) }, { kind: 'xp', mul: ev.xp ?? 1.5, until: s.t + (ev.dur ?? 20) });
        break;
      case 'xp':
        s.effects.push({ kind: 'xp', mul: ev.xp ?? 2, until: s.t + (ev.dur ?? 25) });
        break;
      case 'surge':
        s.effects.push({ kind: 'spawn', mul: ev.mul ?? 2.5, until: s.t + (ev.dur ?? 18) });
        break;
      case 'ambush':
        for (let i = 0; i < (ev.count ?? 2); i++) spawnElite(s, 300, 420);
        break;
      case 'treasure':
        for (let i = 0; i < (ev.count ?? 3); i++) placeItem(s, 'chest', 350, 900);
        break;
      case 'place':
        placeItem(s, ev.item ?? 'chest', 320, 700);
        break;
      case 'supply':
        for (let i = 0; i < (ev.count ?? 6); i++) placeItem(s, s.rng.weighted(DROP_ITEMS.filter((d) => d.id !== 'gold'), (d) => d.drop!)!.id, 120, 420);
        break;
    }
  }
  // 늘 나오는 무리
  if (s.mode === 'endless') runEndless(s);
  // 늦은 장은 무리 시계를 앞당겨 시작한다(장 끝 전까지만 — 넘어가면 진짜 시간)
  const ts = s.mode === 'endless' ? Math.min(CHAPTER_LENGTH - 1, s.t) : s.t >= CHAPTER_LENGTH ? s.t : Math.min(CHAPTER_LENGTH - 1, s.t + s.warm);
  const sp = STORY.timeline.spawns.find((x) => ts >= x.from && ts < x.to);
  if (sp && s.foes.length < RULES.foes.max) {
    const k = Math.min(1, (ts - sp.from) / Math.max(1, Math.min(sp.to, CHAPTER_LENGTH) - sp.from));
    const E = RULES.endless.spawn;
    const rate = s.mode === 'endless' ? Math.min(E.max, E.base + (E.perMin * s.t) / 60) : sp.rate[0] + (sp.rate[1] - sp.rate[0]) * k;
    s.spawnCarry += rate * s.chapter.rate * effMul(s, 'spawn') * DT;
    while (s.spawnCarry >= 1) {
      s.spawnCarry -= 1;
      spawnAround(s, pickRole(s, sp.mix));
    }
  }
  // 판 곳곳의 보물상자
  if (s.t >= s.chestAt) {
    // 무한 모드는 따로(2026-11-28 「15분에 극 10개 + 비전 4개 — 상자를 줄여 25분쯤 다 만들게」)
    s.chestAt = s.t + (s.mode === 'endless' ? RULES.endless.chestEvery : STORY.timeline.chests.every);
    const pt = spawnPoint(s, false, STORY.timeline.chests.min, STORY.timeline.chests.max);
    if (pt) {
      s.items.push({ x: pt[0], y: pt[1], kind: 'chest' });
      s.events.push({ type: 'event', text: '어딘가에 상자가 나타났다 — 지도를 보라', kind: 'chest' });
    }
  }
  // 하늘에서 떨어지는 것(장 이벤트): 인물 둘레에 붉은 원
  for (const r of s.rains) {
    if (s.t >= r.until || s.t < r.next) continue;
    r.next = s.t + r.every;
    const a = s.rng.next() * Math.PI * 2;
    const d = s.rng.next() * 260;
    s.slams.push({ x: s.player.x + Math.cos(a) * d, y: s.player.y + Math.sin(a) * d, r: r.radius, damage: r.damage, born: s.t, at: s.t + 0.9, color: r.color });
  }
  s.rains = s.rains.filter((r) => s.t < r.until);
  // 벼락(뇌전부)·별비(엘리아): 보이는 그림자 하나 위로
  for (const st of s.storms) {
    if (s.t >= st.until || s.t < st.next) continue;
    st.next = s.t + st.every;
    const seen = s.foes.filter((f) => !f.dead && (f.x - s.player.x) ** 2 + (f.y - s.player.y) ** 2 < s.view * s.view);
    if (!seen.length) continue;
    const t = seen[s.rng.int(0, seen.length - 1)];
    s.events.push({ type: 'strike', x: t.x, y: t.y, r: st.r, color: st.color });
    for (const f of s.foes) if (!f.dead && (f.x - t.x) ** 2 + (f.y - t.y) ** 2 < (st.r + f.def.radius) ** 2) (st.ult ? ultHit(s, f, st.damage, 0, 'shock') : damageFoe(s, f, st.damage, 0, 'shock'));
  }
  s.storms = s.storms.filter((x) => s.t < x.until);
  // 서약: 둘레를 밀치며 벤다
  for (const pu of s.pulses) {
    if (s.t >= pu.until || s.t < pu.next) continue;
    pu.next = s.t + pu.every;
    s.events.push({ type: 'nova', x: s.player.x, y: s.player.y, r: pu.r, color: pu.color, weapon: '' });
    for (const f of s.foes) if (!f.dead && (f.x - s.player.x) ** 2 + (f.y - s.player.y) ** 2 < (pu.r + f.def.radius) ** 2) ultHit(s, f, pu.damage, 40);
  }
  s.pulses = s.pulses.filter((x) => s.t < x.until);
  s.buffs = s.buffs.filter((b) => s.t < b.until);
  s.effects = s.effects.filter((e) => s.t < e.until);
}

/** minor: 가시·독처럼 작은 피해(무적 시간을 주지 않고, 무적 시간도 무시하지 않는다) */
function hurtPlayer(s: State, raw: number, minor = false): void {
  const p = s.player;
  if ((!minor && s.t < p.hurtUntil) || s.t < p.dashUntil || s.t < p.shieldUntil || s.result) return;
  const over = s.mode === 'endless' ? 0 : Math.max(0, (s.t - CHAPTER_LENGTH) / 60);
  const ward = s.t < s.wardUntil ? s.wardMul : 1;
  const dmg = Math.max(1, Math.round(raw * ward * (1 + RULES.foes.overtimeDamagePerMinute * over) - (minor ? 0 : stat.armor(s))));
  p.hp -= dmg;
  if (!minor) p.hurtUntil = s.t + RULES.player.hurtCooldown;
  s.events.push({ type: 'hurt', damage: dmg });
  if (p.hp <= 0) {
    // 되살아나는 숨(장터)
    if (s.revives > 0) {
      s.revives--;
      p.hp = p.maxHp / 2;
      p.shieldUntil = s.t + 2.5;
      s.events.push({ type: 'event', text: '되살아나는 숨 — 다시 일어섰다', kind: 'revive' });
      for (const f of s.foes) if (!f.dead && (f.x - p.x) ** 2 + (f.y - p.y) ** 2 < 300 ** 2) damageFoe(s, f, 60, 60);
      return;
    }
    p.hp = 0;
    s.result = 'lose';
  }
}

/** 간파: 보법 무적 동안 아슬하게 피했다 — 시간이 느려지고 위력이 오른다 */
function counter(s: State, x: number, y: number): void {
  const C = RULES.counter;
  if (s.t < s.counterReadyAt) return;
  s.counterReadyAt = s.t + C.cooldown;
  s.counterUntil = s.t + C.window + (stat.graze(s) - 1) * 1.25;
  s.slowmoUntil = s.t + C.slowmo;
  s.ult = Math.min(RULES.ult.max, s.ult + C.ult * stat.ultGain(s));
  s.events.push({ type: 'counter', x, y });
}

const ELEMENT_STYLE: Record<string, ShotStyle> = { fire: 'flame', ice: 'shard', shock: 'spark', poison: 'bubble' };
function shoot(s: State, f: Foe, a: number, speed: number, damage: number, color: string, mod: ShotMod = {}): void {
  const style = mod.style ?? (f.element ? ELEMENT_STYLE[f.element] : undefined) ?? 'orb';
  s.shots.push({ x: f.x, y: f.y - 20, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, r: mod.r ?? (style === 'needle' || style === 'arrow' ? 5 : style === 'flame' ? 9 : 7), damage: damage * s.chapter.dmg * (f.dmgMul ?? 1), life: 4, color, pierce: 0, style, homing: mod.homing, zone: mod.zone });
}
/** 웅덩이(불·독·서리)를 놓는다 — 너무 많으면 오래된 것부터 */
function addFoeZone(s: State, x: number, y: number, r: number, dps: number, seconds: number, element: string): void {
  if (s.foeZones.length > 40) s.foeZones.shift();
  s.foeZones.push({ x, y, r, dps, until: s.t + seconds, born: s.t, element, next: s.t + 0.3 });
}
/** 속성 그림자의 걸음: 불 자국 · 번개 치기 */
function elementTick(s: State, f: Foe, d: number): void {
  const el = f.element ? RULES.variants.element[f.element] : undefined;
  if (!el) return;
  if (el.trail && s.t >= (f.trailAt ?? 0)) {
    f.trailAt = s.t + el.trail.every;
    if (d < 700) addFoeZone(s, f.x, f.y, el.trail.radius, el.trail.dps * s.chapter.dmg, el.trail.seconds, f.element!);
  }
  if (el.zap && d < el.zap.range && s.t >= (f.zapAt ?? s.t + 1)) {
    f.zapAt = s.t + el.zap.every * (0.8 + s.rng.next() * 0.4);
    const p = s.player;
    const a = Math.atan2(p.y - f.y, p.x - f.x);
    s.slams.push({ x: f.x, y: f.y, r: 0, damage: el.zap.damage * s.chapter.dmg, born: s.t, at: s.t + el.zap.delay, color: '#ffe45a', shape: 'line', angle: a, len: d + 60, w: el.zap.width });
  }
  if (f.zapAt === undefined) f.zapAt = s.t + 1 + s.rng.next() * 2;
}

function useSkills(s: State, f: Foe, d: number): void {
  const skills = f.def.skills;
  // 일반 그림자는 가까이(화면 안쪽) 와서야 쏜다 — 화면 밖에서 날아오는 탄은 피할 수 없다
  if (!skills?.length || d > (f.def.rank ? 680 : 460)) return;
  const p = s.player;
  const aim = Math.atan2(p.y - 20 - (f.y - 20), p.x - f.x);
  skills.forEach((k, i) => {
    if (s.t < f.skillAt[i]) return;
    // 무한 모드 첫 보스(들)는 광역 예고 없이 — 보스를 aoeFrom번 넘긴 뒤부터
    if (f.boss && s.mode === 'endless' && s.stage < RULES.endless.boss.aoeFrom && (k.kind === 'line' || k.kind === 'cone' || k.kind === 'ring' || k.kind === 'lob')) return;
    f.skillAt[i] = s.t + k.every * (f.def.rank ? 1 : 1 + s.rng.next() * 0.4) * (f.boss ? RULES.boss.haste ** (f.phase ?? 0) : 1);
    if (s.events.length < 400) s.events.push({ type: 'foeAct', act: k.kind === 'aimed' || k.kind === 'fan' || k.kind === 'radial' ? 'shot' : 'warn', x: f.x, y: f.y });
    switch (k.kind) {
      case 'aimed':
        shoot(s, f, aim, k.speed, k.damage, k.color, k);
        break;
      case 'fan':
        for (let j = 0; j < k.count; j++) shoot(s, f, aim + (k.count > 1 ? (j / (k.count - 1) - 0.5) * k.spread * 2 : 0), k.speed, k.damage, k.color, k);
        break;
      case 'radial':
        for (let j = 0; j < k.count; j++) shoot(s, f, aim + (j / k.count) * Math.PI * 2, k.speed, k.damage, k.color, k);
        break;
      case 'line':
        s.slams.push({ x: f.x, y: f.y - 10, r: 0, damage: k.damage * s.chapter.dmg * (f.dmgMul ?? 1), born: s.t, at: s.t + k.delay, color: k.color, shape: 'line', angle: Math.atan2(p.y - f.y, p.x - f.x), len: k.len, w: k.width });
        break;
      case 'cone':
        if (k.range && d > k.range) {
          f.skillAt[i] = s.t + 0.5;
          break;
        }
        s.slams.push({ x: f.x, y: f.y, r: k.radius, damage: k.damage * s.chapter.dmg * (f.dmgMul ?? 1), born: s.t, at: s.t + k.delay, color: k.color, shape: 'cone', angle: Math.atan2(p.y - f.y, p.x - f.x), w: k.spread });
        break;
      case 'ring':
        if (k.range && d > k.range) {
          f.skillAt[i] = s.t + 0.5;
          break;
        }
        s.slams.push({ x: f.x, y: f.y, r: k.radius, damage: k.damage * s.chapter.dmg * (f.dmgMul ?? 1), born: s.t, at: s.t + k.delay, color: k.color, shape: 'ring', r0: k.radius - k.width });
        break;
      case 'lob':
        s.slams.push({ x: p.x + (s.rng.next() - 0.5) * 60, y: p.y + (s.rng.next() - 0.5) * 60, r: k.radius, damage: k.damage * s.chapter.dmg * (f.dmgMul ?? 1), born: s.t, at: s.t + k.delay, color: k.color, zone: k.zone });
        break;
      case 'heal': {
        let healed = 0;
        for (const o of s.foes)
          if (!o.dead && o !== f && o.hp < o.maxHp && (o.x - f.x) ** 2 + (o.y - f.y) ** 2 < k.radius ** 2) {
            o.hp = Math.min(o.maxHp, o.hp + o.maxHp * k.amount);
            healed++;
          }
        if (healed) s.events.push({ type: 'skill', x: f.x, y: f.y, color: '#7dff9a', kind: 'heal', r: k.radius });
        break;
      }
      case 'shield': {
        for (const o of s.foes)
          if (!o.dead && (o.x - f.x) ** 2 + (o.y - f.y) ** 2 < k.radius ** 2) {
            o.guardUntil = s.t + k.seconds;
            o.guardMul = k.mul;
          }
        s.events.push({ type: 'skill', x: f.x, y: f.y, color: '#9fd8ff', kind: 'shield', r: k.radius });
        break;
      }
      case 'burrow': {
        if (d > 520) {
          f.skillAt[i] = s.t + 1;
          break;
        }
        const tx = p.x + (s.rng.next() - 0.5) * 80;
        const ty = p.y + (s.rng.next() - 0.5) * 80;
        if (!f.def.fly && !walkable(s.terrain, tx, ty)) break;
        f.burrowUntil = s.t + k.delay;
        s.events.push({ type: 'skill', x: f.x, y: f.y, color: k.color, kind: 'burrow' });
        s.slams.push({ x: tx, y: ty, r: k.radius, damage: k.damage * s.chapter.dmg * (f.dmgMul ?? 1), born: s.t, at: s.t + k.delay, color: k.color, owner: f.uid });
        break;
      }
      case 'slam':
        for (let j = 0; j < (k.count ?? 1); j++) {
          const ox = j ? (s.rng.next() - 0.5) * 240 : 0;
          const oy = j ? (s.rng.next() - 0.5) * 180 : 0;
          s.slams.push({ x: p.x + ox, y: p.y + oy, r: k.radius, damage: k.damage * s.chapter.dmg * (f.dmgMul ?? 1), born: s.t, at: s.t + k.delay, color: k.color, fx: k.fx });
        }
        break;
      case 'charge':
        f.dashUntil = s.t + 0.7;
        f.vx = Math.cos(aim);
        f.vy = Math.sin(aim);
        s.events.push({ type: 'skill', x: f.x, y: f.y, color: '#ffffff', kind: 'charge', angle: aim });
        break;
      case 'summon':
        for (let j = 0; j < k.count; j++) {
          const a = (j / k.count) * Math.PI * 2;
          const x = f.x + Math.cos(a) * 70;
          const y = f.y + Math.sin(a) * 70;
          if (FOES.get(k.foe)?.fly || walkable(s.terrain, x, y)) spawnFoe(s, k.foe, x, y);
        }
        s.events.push({ type: 'skill', x: f.x, y: f.y, color: '#c0283a', kind: 'summon' });
        break;
    }
  });
}

function moveFoes(s: State): void {
  const p = s.player;
  const frozen = s.t < s.freezeUntil;
  if (s.t >= s.flowAt) {
    s.flowAt = s.t + 0.25;
    updateFlow(s.terrain, p.x, p.y);
  }
  const cell = 48;
  const grid = new Map<number, Foe[]>();
  const key = (gx: number, gy: number) => ((gx + 4096) << 13) ^ (gy + 4096);
  for (const f of s.foes) {
    if (f.dead) continue;
    const k = key(Math.floor(f.x / cell), Math.floor(f.y / cell));
    const arr = grid.get(k);
    if (arr) arr.push(f);
    else grid.set(k, [f]);
  }
  for (const f of s.foes) {
    if (f.dead) continue;
    const dx = p.x - f.x;
    const dy = p.y - f.y;
    const d = Math.hypot(dx, dy) || 1;
    // 금빛 그림자: 달아나다 때가 되면 사라진다
    if (f.golden) {
      if (s.t >= f.golden) {
        f.dead = true;
        s.events.push({ type: 'event', text: '금빛 그림자가 틈으로 달아났다', kind: 'golden' });
        continue;
      }
      if (frozen || s.t < f.stunUntil) continue;
      const v = stat.speed(s) * 0.82 * (s.t < f.slowUntil ? 0.55 : 1) * DT;
      [f.x, f.y] = moveCircle(s.terrain, f.x, f.y, (-dx / d) * v + Math.sin(s.t * 2 + f.uid) * v * 0.6, (-dy / d) * v + Math.cos(s.t * 2 + f.uid) * v * 0.6, Math.min(16, f.def.radius * 0.6));
      continue;
    }
    // 구역 보스: 인물이 그 구역 밖이면 쫓지 않고 제자리로 돌아가며 체력을 되찾는다(2026-11-25 "구역을 벗어나면 다시 원래 구역으로")
    if (f.area !== undefined) {
      const z = s.areas[f.area];
      if (z && s.areaIn !== f.area) {
        const hx = z.x - f.x;
        const hy = z.y - f.y;
        const hd = Math.hypot(hx, hy);
        if (hd > 6) {
          const v = Math.min(hd, f.def.speed * AREAS.leash.speed * DT);
          [f.x, f.y] = f.def.fly ? [f.x + (hx / hd) * v, f.y + (hy / hd) * v] : moveCircle(s.terrain, f.x, f.y, (hx / hd) * v, (hy / hd) * v, Math.min(16, f.def.radius * 0.6));
        }
        if (f.hp < f.maxHp) f.hp = Math.min(f.maxHp, f.hp + f.maxHp * AREAS.leash.regen * DT);
        continue;
      }
    }
    if (d > RULES.foes.despawn && !f.def.rank && !f.boss && !f.elite) {
      const pt = spawnPoint(s, !!f.def.fly);
      if (pt) [f.x, f.y] = pt;
      continue;
    }
    // 빙결 저항이 반 넘으면 얼리는 물건(빙결부)이 듣지 않는다
    if ((frozen && resistOf(f, 'freeze') < 0.5) || s.t < f.stunUntil) continue;
    // 디버프: 독·출혈 지속 피해(0.5초마다) · 출혈이 끝나면 겹이 풀린다
    if (f.debuff) {
      const D = RULES.debuffs;
      if (f.bleedStacks && !hasDebuff(s, f, 'bleed')) f.bleedStacks = 0;
      if (s.t >= (f.dotAt ?? 0)) {
        f.dotAt = s.t + 0.5;
        const k = dotScale(s);
        if (hasDebuff(s, f, 'poison')) damageFoe(s, f, (D.poison.dps / 2) * k, 0, undefined, true);
        if (!f.dead && f.bleedStacks) damageFoe(s, f, (D.bleed.perStack / 2) * f.bleedStacks * k, 0, undefined, true);
        if (f.dead) continue;
      }
    }
    // 땅속(땅굴 그림자): 솟을 때까지 숨어 있다
    if (f.burrowUntil) {
      if (s.t < f.burrowUntil) continue;
      f.burrowUntil = 0;
    }
    const va = variantOf(f);
    if (va?.regen && f.hp < f.maxHp) f.hp = Math.min(f.maxHp, f.hp + f.maxHp * va.regen * DT);
    // 자폭(터지는 놈·자폭병·자폭 변종): 가까우면 내달리고, 붙으면 멈춰 불이 붙었다가 터진다(둘레 그림자도 다친다)
    const fz = f.def.move === 'burst' ? (f.def.fuse ?? { range: 60, delay: 0.6, radius: 80, damage: 1, sprint: 1 }) : fuseOf(f);
    if (fz) {
      if (!f.fuseAt && d < fz.range) f.fuseAt = s.t + fz.delay;
      if (f.fuseAt) {
        if (s.t >= f.fuseAt) {
          if (d < fz.radius + RULES.player.radius && s.t >= p.dashUntil) hurtPlayer(s, f.damage * fz.damage);
          else if (d < fz.radius + RULES.player.radius) counter(s, p.x, p.y);
          killFoe(s, f);
        }
        continue;
      }
    }
    elementTick(s, f, d);
    let speed = f.def.speed * (va?.speed ?? 1) * (fz && d < 280 ? fz.sprint : 1) * (s.t < f.slowUntil ? 0.55 : 1) * effMul(s, 'foeSpeed') * affixSpeed(f) * (f.boss ? RULES.boss.speed ** (f.phase ?? 0) : 1) * areaFoeSpeed(s);
    let ux = dx / d;
    let uy = dy / d;
    if (!f.def.fly) {
      const fd = flowDir(s.terrain, f.x, f.y);
      if (fd) [ux, uy] = fd;
    }
    if (f.def.move === 'ranged' && d < 240) {
      ux = -dx / d;
      uy = -dy / d;
      speed *= 0.6;
    }
    // 공포: 인물에게서 달아난다 · 속박: 걷지 못한다(2026-11-25 디버프)
    const feared = hasDebuff(s, f, 'fear');
    if (feared) {
      ux = -dx / d;
      uy = -dy / d;
      speed *= RULES.debuffs.fear.speed;
    }
    if (f.def.move === 'charge' && s.t >= f.dashAt && d < 420) {
      f.dashUntil = s.t + 0.45;
      f.dashAt = s.t + 3 + s.rng.next() * 2;
      f.vx = dx / d;
      f.vy = dy / d;
    }
    if (s.t < f.dashUntil) {
      ux = f.vx;
      uy = f.vy;
      speed *= 2.4;
    }
    if (hasDebuff(s, f, 'root')) speed = 0;
    let mx = ux * speed * DT;
    let my = uy * speed * DT;
    const cx = Math.floor(f.x / cell);
    const cy = Math.floor(f.y / cell);
    for (let gx = cx - 1; gx <= cx + 1; gx++)
      for (let gy = cy - 1; gy <= cy + 1; gy++) {
        const arr = grid.get(key(gx, gy));
        if (!arr) continue;
        for (const o of arr) {
          if (o === f) continue;
          const ox = f.x - o.x;
          const oy = f.y - o.y;
          const rr = f.def.radius + o.def.radius;
          const od = ox * ox + oy * oy;
          if (od > 0.01 && od < rr * rr) {
            const odd = Math.sqrt(od);
            const push = ((rr - odd) / rr) * RULES.foes.separation * speed * DT * 3;
            mx += (ox / odd) * push;
            my += (oy / odd) * push;
          }
        }
      }
    if (f.def.fly) {
      f.x += mx;
      f.y += my;
    } else [f.x, f.y] = moveCircle(s.terrain, f.x, f.y, mx, my, Math.min(16, f.def.radius * 0.6));
    // 구역 보스는 제 성 밖으로 나가지 않는다
    if (f.area !== undefined && s.areas[f.area]) {
      const z = s.areas[f.area];
      const lim = z.half - CELL * (1.5 + AREAS.leash.margin);
      f.x = Math.max(z.x - lim, Math.min(z.x + lim, f.x));
      f.y = Math.max(z.y - lim, Math.min(z.y + lim, f.y));
    }
    if (s.t < f.burnUntil && Math.floor(s.t * 2) !== Math.floor((s.t - DT) * 2)) damageFoe(s, f, 4);
    if (f.dead) continue;
    const rr = f.def.radius + RULES.player.radius;
    const weakMul = hasDebuff(s, f, 'weaken') ? RULES.debuffs.weaken.mul : 1;
    if (!feared && (p.x - f.x) ** 2 + (p.y - f.y) ** 2 < rr * rr) {
      if (s.t < p.dashUntil) {
        if (!p.grazed.has(f.uid)) {
          p.grazed.add(f.uid);
          s.events.push({ type: 'graze', x: f.x, y: f.y });
          // 간파: 스칠 때마다 마지막 기술이 차고, 돌진하던 정예·보스를 피하면 반격
          s.grazeCombo++;
          s.ult = Math.min(RULES.ult.max, s.ult + RULES.counter.grazeUlt * stat.ultGain(s));
          if ((f.def.rank || f.elite) && s.t < f.dashUntil) counter(s, f.x, f.y);
          const gd = RULES.dash.graze.damage * (1 + 0.06 * s.level) * stat.graze(s);
          for (const o of s.foes) if (!o.dead && (o.x - f.x) ** 2 + (o.y - f.y) ** 2 < RULES.dash.graze.radius ** 2) damageFoe(s, o, gd);
        }
      } else if (s.t < p.shieldUntil) {
        // 막고 있는 동안 닿은 놈은 살짝 밀려난다
      } else {
        const before = p.hurtUntil;
        hurtPlayer(s, f.damage * weakMul);
        if (p.hurtUntil !== before) {
          if (hasAffix(f, 'venom')) s.poisonUntil = s.t + 3;
          if (hasAffix(f, 'frosty')) s.chillUntil = s.t + (AFFIX.get('frosty')!.chill ?? 2);
          const el = f.element ? RULES.variants.element[f.element] : undefined;
          if (el?.chill) s.chillUntil = Math.max(s.chillUntil, s.t + el.chill);
          if (el?.poison) s.poisonUntil = Math.max(s.poisonUntil, s.t + el.poison);
        }
        // 되갚기(카드 심법): 몸으로 친 적에게 그대로 돌려준다
        if (p.hurtUntil !== before && stat.thorns(s) > 0) damageFoe(s, f, stat.thorns(s));
      }
    }
    // 공포·침묵: 기술을 못 쓴다 · 쇠약: 이번에 낸 탄·예고의 피해가 준다
    if (feared || hasDebuff(s, f, 'silence')) continue;
    const n0 = s.shots.length;
    const m0 = s.slams.length;
    useSkills(s, f, d);
    if (weakMul < 1) {
      for (let i = n0; i < s.shots.length; i++) s.shots[i].damage *= weakMul;
      for (let i = m0; i < s.slams.length; i++) s.slams[i].damage *= weakMul;
    }
  }
}

/** 무공 한 개의 지금 값: 레벨 값 × 공격 방식 배율 + 심법(개수·지속) — 엔진·화면이 같이 쓴다(2026-12-01 공격 방식) */
export function weaponNow(s: State, w: OwnedWeapon): { d: WeaponDef; form: string; fm: FormDef; L: WeaponLevel } {
  const d = WEAPONS.get(w.id)!;
  const form = formOf(d);
  const fm = FORMS.get(form)!;
  const L0 = lvOf(w);
  // 개수(카드 심법)는 여러 개를 내는 종류에만, 지속 시간은 둘레 칼·장판에
  const multi = d.kind === 'bolt' || d.kind === 'orbit' || d.kind === 'strike' || d.kind === 'rain' || d.kind === 'chain' || d.kind === 'wave';
  const L = {
    ...L0,
    damage: L0.damage * fm.damage,
    cooldown: L0.cooldown * fm.cooldown,
    area: L0.area * fm.area,
    count: L0.count + (multi ? stat.amount(s) : 0),
    duration: L0.duration * (d.kind === 'orbit' || d.kind === 'rain' ? stat.duration(s) : 1),
  };
  return { d, form, fm, L };
}

/** 둘레 칼 자리(공격 방식마다) — 엔진이 맞히고 화면이 그린다 */
export function orbitBlades(s: State, w: OwnedWeapon): { x: number; y: number; a: number }[] {
  const { form, fm, L } = weaponNow(s, w);
  const p = s.player;
  const period = L.cooldown * stat.haste(s);
  if (!(L.duration >= period || s.t % period < L.duration)) return [];
  const R = 72 * L.area * stat.area(s);
  const out: { x: number; y: number; a: number }[] = [];
  const n = L.count + (form === 'twin' ? fv(fm, 'extra', 1) : 0);
  for (let i = 0; i < n; i++) {
    let a = s.t * L.speed + (i / n) * Math.PI * 2;
    let r = R;
    if (form === 'breathe') r = R * (fv(fm, 'min', 0.6) + (fv(fm, 'max', 1.6) - fv(fm, 'min', 0.6)) * (0.5 + 0.5 * Math.sin(s.t * fv(fm, 'freq', 2) + i * 0.6)));
    else if (form === 'twin') {
      const outer = i % 2 === 1;
      r = R * (outer ? fv(fm, 'outer', 1.35) : fv(fm, 'inner', 0.6));
      a = (outer ? -0.8 : 1) * s.t * L.speed + (Math.floor(i / 2) / Math.ceil(n / 2)) * Math.PI * 2 + (outer ? Math.PI / n : 0);
    } else if (form === 'sentinel') {
      a = s.t * L.speed * 0.5 + (i / n) * Math.PI * 2;
      r = R * 0.8;
      const hx = p.x + Math.cos(a) * r;
      const hy = p.y + Math.sin(a) * r;
      const c = fv(fm, 'cycle', 0.9);
      const u = ((s.t + (i * c) / n) % c) / c;
      const tg = w.sent?.[i];
      if (tg?.tx !== undefined && tg.ty !== undefined && u < 0.55) {
        const k = Math.sin((u / 0.55) * Math.PI);
        out.push({ x: hx + (tg.tx - hx) * k, y: hy + (tg.ty - hy) * k, a: Math.atan2(tg.ty - hy, tg.tx - hx) });
      } else out.push({ x: hx, y: hy, a: a + Math.PI / 2 });
      continue;
    }
    out.push({ x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r, a: a + (Math.PI / 2) * Math.sign(L.speed || 1) });
  }
  return out;
}

/** 부채꼴 안 적(반지름 R, 너비 arc) */
function hitArc(s: State, x: number, y: number, a: number, R: number, arc: number, dmg: number, knock: number, el: WeaponDef['element']): void {
  for (const f of s.foes) {
    if (f.dead) continue;
    const dx = f.x - x;
    const dy = f.y - y;
    const dist = Math.hypot(dx, dy);
    if (dist > R + f.def.radius) continue;
    let da = Math.atan2(dy, dx) - a;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    if (arc >= Math.PI * 2 - 0.01 || Math.abs(da) <= arc / 2 || dist < f.def.radius + 10) damageFoe(s, f, dmg, knock, el);
  }
}
/** 띠 안 적((x,y)에서 a쪽으로 len, 반폭 wd) */
function hitLine(s: State, x: number, y: number, a: number, len: number, wd: number, dmg: number, knock: number, el: WeaponDef['element']): void {
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  for (const f of s.foes) {
    if (f.dead) continue;
    const rx = f.x - x;
    const ry = f.y - y;
    const along = rx * ux + ry * uy;
    if (along < -f.def.radius || along > len + f.def.radius) continue;
    if (Math.abs(rx * uy - ry * ux) < wd + f.def.radius) damageFoe(s, f, dmg, knock, el);
  }
}
/** 원 안 적 */
function hitCircle(s: State, x: number, y: number, R: number, dmg: number, knock: number, el: WeaponDef['element']): void {
  hitProps(s, x, y, R);
  for (const f of s.foes) if (!f.dead && (f.x - x) ** 2 + (f.y - y) ** 2 < (R + f.def.radius) ** 2) damageFoe(s, f, dmg, knock, el);
}
/** 늦게 맞는 한 방을 줄 세운다 */
function queueHit(s: State, h: Partial<WeaponHit> & Pick<WeaponHit, 'at' | 'op' | 'weapon' | 'damage' | 'color' | 'form'>): void {
  s.wq.push({ x: 0, y: 0, angle: 0, r: 0, arc: 0, len: 0, w: 0, knock: 0, ...h });
}
/** 때가 된 늦은 한 방 */
function runWeaponQueue(s: State): void {
  if (!s.wq.length) return;
  const p = s.player;
  const keep: WeaponHit[] = [];
  for (const h of s.wq) {
    if (s.t < h.at) {
      keep.push(h);
      continue;
    }
    const x = h.follow ? p.x : h.x;
    const y = h.follow ? p.y : h.y;
    if (h.op === 'slash') {
      hitProps(s, x, y, h.r * 0.8);
      hitArc(s, x, y, h.angle, h.r, h.arc, h.damage, h.knock, h.element);
      s.events.push({ type: 'slash', x, y, angle: h.angle, r: h.r, arc: h.arc, color: h.color, evo: h.evo, wid: h.weapon, form: h.form });
    } else if (h.op === 'line') {
      hitLine(s, x, y, h.angle, h.len, h.w, h.damage, h.knock, h.element);
      s.events.push({ type: 'beam', x, y: y - 20, angle: h.angle, len: h.len, w: h.w, color: h.color, evo: h.evo, wid: h.weapon, form: h.form });
    } else {
      hitCircle(s, x, y, h.r, h.damage, h.knock, h.element);
      s.events.push({ type: 'strike', x, y, r: h.r, color: h.color, fx: WEAPONS.get(h.weapon)?.fx, evo: h.evo, wid: h.weapon, form: h.form });
    }
  }
  s.wq = keep;
}

/** 큰 그림자(보스·정예)·버티는 그림자는 끌려오지 않는다 */
const pullable = (f: Foe): boolean => !f.def.rank && !f.def.area && !hasAffix(f, 'steadfast') && !variantOf(f)?.firm;

function fireWeapons(s: State): void {
  const p = s.player;
  const area = stat.area(s);
  const near = nearest(s, p.x, p.y);
  const aim = near && (near.x - p.x) ** 2 + (near.y - p.y) ** 2 < 420 * 420 ? Math.atan2(near.y - p.y, near.x - p.x) : p.facing;
  for (const w of s.weapons) {
    const { d, form, fm, L } = weaponNow(s, w);
    const color = d.color;
    const el = d.element;
    const evo = d.evolved;
    if (d.kind === 'orbit') {
      // 호위검: 바퀴마다 과녁을 고른다
      if (form === 'sentinel') {
        const n = L.count;
        const c = fv(fm, 'cycle', 0.9);
        w.sent ??= [];
        const taken = new Set<number>();
        for (let i = 0; i < n; i++) {
          const k = Math.floor((s.t + (i * c) / n) / c);
          if (w.sent[i]?.n === k) continue;
          const reach = fv(fm, 'reach', 240) * area;
          let best: Foe | null = null;
          let bd = reach * reach;
          for (const f of s.foes) {
            if (f.dead || taken.has(f.uid)) continue;
            const dd = (f.x - p.x) ** 2 + (f.y - p.y) ** 2;
            if (dd < bd) {
              bd = dd;
              best = f;
            }
          }
          if (best) taken.add(best.uid);
          w.sent[i] = best ? { n: k, tx: best.x, ty: best.y } : { n: k };
        }
      }
      w.touched ??= new Map();
      const br = 16 * area * (form === 'sentinel' ? 1.2 : 1);
      for (const b of orbitBlades(s, w)) {
        hitProps(s, b.x, b.y, br);
        for (const f of s.foes) {
          if (f.dead) continue;
          const rr = f.def.radius + br;
          if ((f.x - b.x) ** 2 + (f.y - b.y) ** 2 > rr * rr) continue;
          if (s.t - (w.touched.get(f.uid) ?? -9) < 0.45) continue;
          w.touched.set(f.uid, s.t);
          damageFoe(s, f, L.damage, d.knock ?? 6, el);
        }
      }
      continue;
    }
    if (d.kind === 'aura') {
      const R = 90 * L.area * area;
      if (form === 'trail') {
        // 발자취: 지나간 자리에 잠깐 남는 작은 결계
        if (s.t >= (w.dropAt ?? 0)) {
          w.dropAt = s.t + fv(fm, 'drop', 0.22);
          s.zones.push({ x: p.x, y: p.y, r: R, damage: L.damage, until: s.t + fv(fm, 'linger', 1.3), every: L.cooldown, next: s.t + 0.05, weapon: d.id, color, element: el, form });
        }
        continue;
      }
      if (form === 'vortex') {
        // 소용돌이: 둘레 적을 몸 쪽으로 끈다
        const reach = R * fv(fm, 'reach', 1.5);
        const pull = fv(fm, 'pull', 55) * DT;
        for (const f of s.foes) {
          if (f.dead || !pullable(f)) continue;
          const dx = p.x - f.x;
          const dy = p.y - f.y;
          const dd = Math.hypot(dx, dy);
          if (dd > reach || dd < R * 0.35) continue;
          [f.x, f.y] = f.def.fly ? [f.x + (dx / dd) * pull, f.y + (dy / dd) * pull] : moveCircle(s.terrain, f.x, f.y, (dx / dd) * pull, (dy / dd) * pull, f.def.radius * 0.6);
        }
      }
      if (s.t >= w.next) {
        w.next = s.t + L.cooldown * (form === 'pulse' ? stat.haste(s) : 1);
        hitCircle(s, p.x, p.y, R, L.damage, form === 'pulse' ? 10 : 0, el);
        if (form === 'pulse') s.events.push({ type: 'nova', x: p.x, y: p.y, r: R, color, weapon: d.id, evo, form });
      }
      continue;
    }
    if (d.kind === 'nova' && w.rings?.length) {
      // 퍼지는(오므라드는) 고리가 지나가며 맞힌다
      for (const g of w.rings) {
        const k = Math.max(0, (s.t - g.at) / 0.45);
        if (k <= 0) continue;
        // 뒤따르는 고리는 퍼지기 시작할 때 그린다
        if (!g.shown) {
          g.shown = true;
          s.events.push({ type: 'nova', x: p.x, y: p.y, r: g.r, color, weapon: d.id, evo, form, inward: g.inward });
        }
        const r = g.inward ? g.r * (1 - Math.min(1, k)) : g.r * Math.min(1, k);
        for (const f of s.foes) {
          if (f.dead || g.hit.has(f.uid)) continue;
          const dist = Math.hypot(f.x - p.x, f.y - p.y);
          const inside = g.inward ? dist > r - f.def.radius && dist < g.r + f.def.radius : dist < r + f.def.radius;
          if (!inside) continue;
          g.hit.add(f.uid);
          const knock = form === 'implode' ? (pullable(f) ? -Math.min(fv(fm, 'pull', 26), Math.max(0, dist - 34)) : 0) : form === 'quake' ? fv(fm, 'knock', 26) : (d.knock ?? 8);
          damageFoe(s, f, L.damage * g.mul, knock, form === 'quake' ? (el ?? 'shock') : el);
        }
        if (k >= 1 && !g.inward) hitProps(s, p.x, p.y, g.r);
      }
      w.rings = w.rings.filter((g) => s.t - g.at < 0.45);
    }
    if (d.kind === 'chain' && w.tether) {
      // 잇기: 이어진 적을 때마다 깎는다(멀어지면 끊긴다)
      const te = w.tether;
      if (s.t >= te.until) w.tether = undefined;
      else if (s.t >= te.next) {
        te.next = s.t + fv(fm, 'tick', 0.2);
        const reach = fv(fm, 'reach', 300) * 1.3 * area;
        te.uids = te.uids.filter((u) => {
          const f = s.foes.find((x) => x.uid === u);
          if (!f || f.dead || (f.x - p.x) ** 2 + (f.y - p.y) ** 2 > reach * reach) return false;
          damageFoe(s, f, L.damage, 0, el ?? 'shock', true);
          s.events.push({ type: 'chain', pts: [[p.x, p.y - 20], [f.x, f.y - 20]], color, evo, wid: d.id, form });
          return true;
        });
        if (!te.uids.length) w.tether = undefined;
      }
    }
    if (s.t < w.next) continue;
    // 위기 회복: 체력이 넉넉하면 쏘지 않고 잠깐 뒤 다시 본다
    if (form === 'surge' && p.hp > p.maxHp * fv(fm, 'below', 0.5)) {
      w.next = s.t + fv(fm, 'retry', 0.5);
      continue;
    }
    w.next = s.t + L.cooldown * stat.haste(s);
    switch (d.kind) {
      case 'slash': {
        const R = 92 * L.area * area;
        const dirs = L.count >= 4 ? [0, Math.PI / 2, Math.PI, -Math.PI / 2] : L.count >= 2 ? [0, Math.PI] : [0];
        const knock = d.knock ?? 8;
        if (form === 'spin') {
          // 회전 베기: 한 바퀴 — 개수만큼 더 빨리 다시 돈다
          hitProps(s, p.x, p.y, R * 0.8);
          hitArc(s, p.x, p.y, 0, R, Math.PI * 2, L.damage, knock, el);
          s.events.push({ type: 'slash', x: p.x, y: p.y, angle: aim, r: R, arc: Math.PI * 2, color, evo, wid: d.id, form });
          if (dirs.length >= 2) w.next = s.t + (L.cooldown * stat.haste(s)) / (dirs.length >= 4 ? 1.6 : 1.3);
          break;
        }
        for (const off of dirs) {
          const a = aim + off;
          if (form === 'thrust') {
            const len = R * fv(fm, 'len', 2.3);
            const wd = fv(fm, 'width', 16) * L.area * area;
            hitLine(s, p.x, p.y, a, len, wd, L.damage, knock * fv(fm, 'knock', 1.8), el);
            s.events.push({ type: 'beam', x: p.x, y: p.y - 20, angle: a, len, w: wd, color, evo, wid: d.id, form });
          } else if (form === 'combo') {
            const hits = fv(fm, 'hits', 3);
            const sw = fv(fm, 'swing', 0.45);
            for (let j = 0; j < hits; j++) {
              const turn = j === hits - 1 ? 0 : j % 2 ? -sw : sw;
              queueHit(s, { at: s.t + j * fv(fm, 'gap', 0.12), op: 'slash', weapon: d.id, follow: true, angle: a + turn, r: R, arc: (110 * Math.PI) / 180, damage: L.damage, knock: j === hits - 1 ? knock : 2, element: el, color, form, evo });
            }
          } else if (form === 'cross') {
            const len = R * fv(fm, 'len', 1.7);
            const wd = fv(fm, 'width', 14) * L.area * area;
            const cx = p.x + Math.cos(a) * R * 0.55;
            const cy = p.y + Math.sin(a) * R * 0.55;
            for (const t of [a + Math.PI / 4, a - Math.PI / 4]) {
              const sx = cx - (Math.cos(t) * len) / 2;
              const sy = cy - (Math.sin(t) * len) / 2;
              hitLine(s, sx, sy, t, len, wd, L.damage, knock, el);
              s.events.push({ type: 'beam', x: sx, y: sy - 20, angle: t, len, w: wd, color, evo, wid: d.id, form });
            }
          } else {
            const arc = (130 * Math.PI) / 180;
            hitProps(s, p.x, p.y, R * 0.8);
            hitArc(s, p.x, p.y, a, R, arc, L.damage, knock, el);
            s.events.push({ type: 'slash', x: p.x, y: p.y, angle: a, r: R, arc, color, evo, wid: d.id, form });
          }
        }
        break;
      }
      case 'bolt': {
        const skip = new Set<number>();
        const base = { r: 9 * L.area * area, damage: L.damage, color, weapon: d.id, element: el, knock: d.knock ?? 4, form };
        if (form === 'fan') {
          // 부채살: 한 적 쪽으로 여러 발
          const n = L.count + fv(fm, 'extra', 2);
          const t = nearest(s, p.x, p.y);
          const a0 = t ? Math.atan2(t.y - p.y, t.x - p.x) : p.facing;
          for (let i = 0; i < n; i++) {
            const a = a0 + (i - (n - 1) / 2) * fv(fm, 'spread', 0.18);
            s.shots.push({ ...base, x: p.x, y: p.y - 20, vx: Math.cos(a) * L.speed, vy: Math.sin(a) * L.speed, life: L.duration, pierce: L.pierce, hit: new Set() });
          }
          break;
        }
        for (let i = 0; i < L.count; i++) {
          const t = nearest(s, p.x, p.y, skip);
          const a = t ? Math.atan2(t.y - p.y, t.x - p.x) : p.facing + (i - (L.count - 1) / 2) * 0.25;
          if (t) skip.add(t.uid);
          const sp = L.speed * fv(fm, 'speed', 1);
          const life = Math.max(L.duration, fv(fm, 'life', 0));
          const pierce = form === 'boomerang' ? fv(fm, 'pierce', 99) : form === 'ricochet' ? 0 : L.pierce;
          s.shots.push({ ...base, x: p.x, y: p.y - 20, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life, life0: life, pierce, hit: new Set(), age: 0, bounces: form === 'ricochet' ? fv(fm, 'bounces', 3) + L.pierce : undefined });
        }
        break;
      }
      case 'wave': {
        const n = form === 'star' ? Math.max(fv(fm, 'dirs', 8), L.count) : L.count;
        for (let i = 0; i < n; i++) {
          const a = form === 'star' ? aim + (i * Math.PI * 2) / n : L.count >= 4 ? aim + (i * Math.PI) / 2 : aim + (i - (L.count - 1) / 2) * 0.22;
          const sp = L.speed * fv(fm, 'speed', 1);
          const life = form === 'swell' ? fv(fm, 'life', 1.5) : L.duration;
          const r = 22 * L.area * area;
          s.shots.push({ x: p.x, y: p.y - 20, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r, r0: r, damage: L.damage, life, life0: life, color, weapon: d.id, pierce: L.pierce + (form === 'swell' ? 4 : 0), hit: new Set(), element: el, knock: d.knock ?? 6, form, age: 0, a0: a });
        }
        break;
      }
      case 'nova': {
        const R = 150 * L.area * area;
        w.rings ??= [];
        const inward = form === 'implode';
        w.rings.push({ at: s.t, hit: new Set(), mul: 1, inward, r: R, shown: true });
        s.events.push({ type: 'nova', x: p.x, y: p.y, r: R, color, weapon: d.id, evo, form, inward });
        if (form === 'echo') {
          const dl = fv(fm, 'delay', 0.3);
          w.rings.push({ at: s.t + dl, hit: new Set(), mul: fv(fm, 'echo', 0.8), inward: false, r: R * 1.15 });
        }
        if (L.count >= 2) w.next = s.t + (L.cooldown * stat.haste(s)) / 2;
        break;
      }
      case 'strike': {
        const near2 = s.foes.filter((f) => !f.dead && (f.x - p.x) ** 2 + (f.y - p.y) ** 2 < s.view * s.view);
        const R = 46 * L.area * area;
        const knock = d.knock ?? 0;
        if (form === 'march') {
          // 줄벼락: 가까운 적 쪽으로 한 줄
          const t = nearest(s, p.x, p.y);
          const a = t ? Math.atan2(t.y - p.y, t.x - p.x) : p.facing;
          const n = L.count + fv(fm, 'extra', 3);
          for (let j = 0; j < n; j++) {
            const dd = 60 + j * fv(fm, 'step', 58) * area;
            queueHit(s, { at: s.t + j * fv(fm, 'gap', 0.08), op: 'circle', weapon: d.id, x: p.x + Math.cos(a) * dd, y: p.y + Math.sin(a) * dd, r: R, damage: L.damage, knock, element: el, color, form, evo });
          }
          break;
        }
        for (let i = 0; i < L.count && near2.length; i++) {
          const t = near2.splice(s.rng.int(0, near2.length - 1), 1)[0];
          if (form === 'meteor') {
            const dl = fv(fm, 'delay', 0.6);
            s.events.push({ type: 'mark', x: t.x, y: t.y, r: R, color, delay: dl, wid: d.id });
            queueHit(s, { at: s.t + dl, op: 'circle', weapon: d.id, x: t.x, y: t.y, r: R, damage: L.damage, knock: Math.max(knock, 14), element: el, color, form, evo });
          } else if (form === 'scatter') {
            const per = fv(fm, 'per', 3) + 1;
            const sp = fv(fm, 'spread', 150) * area;
            for (let j = 0; j < per; j++) {
              const x = j === 0 ? t.x : t.x + (s.rng.next() - 0.5) * sp * 2;
              const y = j === 0 ? t.y : t.y + (s.rng.next() - 0.5) * sp * 1.4;
              queueHit(s, { at: s.t + j * 0.05, op: 'circle', weapon: d.id, x, y, r: R, damage: L.damage, knock, element: el, color, form, evo });
            }
          } else {
            s.events.push({ type: 'strike', x: t.x, y: t.y, r: R, color, fx: d.fx, evo, wid: d.id, form });
            hitCircle(s, t.x, t.y, R, L.damage, knock, el);
            if (form === 'pillar') s.zones.push({ x: t.x, y: t.y, r: R * 0.8, damage: L.damage * 0.4, until: s.t + fv(fm, 'linger', 1.6), every: fv(fm, 'tick', 0.3), next: s.t + 0.3, weapon: d.id, color, element: el, form });
          }
        }
        break;
      }
      case 'chain': {
        const reach = 190 * L.area * area;
        if (form === 'tether') {
          const r2 = (fv(fm, 'reach', 300) * area) ** 2;
          const uids = s.foes
            .filter((f) => !f.dead && (f.x - p.x) ** 2 + (f.y - p.y) ** 2 < r2)
            .sort((a, b) => (a.x - p.x) ** 2 + (a.y - p.y) ** 2 - ((b.x - p.x) ** 2 + (b.y - p.y) ** 2))
            .slice(0, L.count + 1)
            .map((f) => f.uid);
          if (uids.length) w.tether = { until: s.t + fv(fm, 'life', 1.6), uids, next: s.t };
          break;
        }
        if (form === 'orb') {
          const sp = fv(fm, 'speed', 120);
          s.shots.push({ x: p.x, y: p.y - 20, vx: Math.cos(aim) * sp, vy: Math.sin(aim) * sp, r: 14 * L.area * area, damage: L.damage, life: fv(fm, 'life', 2.6), color, weapon: d.id, pierce: 0, hit: new Set(), element: el ?? 'shock', form, age: 0, zapAt: s.t });
          break;
        }
        let t = nearest(s, p.x, p.y);
        if (!t || (t.x - p.x) ** 2 + (t.y - p.y) ** 2 > 380 * 380) break;
        const hit = new Set<number>();
        const nextFrom = (fx: number, fy: number, k = 1): Foe[] =>
          s.foes
            .filter((f) => !f.dead && !hit.has(f.uid) && (f.x - fx) ** 2 + (f.y - fy) ** 2 < reach * reach)
            .sort((a, b) => (a.x - fx) ** 2 + (a.y - fy) ** 2 - ((b.x - fx) ** 2 + (b.y - fy) ** 2))
            .slice(0, k);
        if (form === 'fork') {
          // 갈래: 첫 적에서 여러 갈래로 한꺼번에, 갈래마다 한 번 더
          hit.add(t.uid);
          damageFoe(s, t, L.damage, 0, el ?? 'shock');
          s.events.push({ type: 'chain', pts: [[p.x, p.y - 20], [t.x, t.y - 20]], color, evo, wid: d.id, form });
          for (const b of nextFrom(t.x, t.y, L.count)) {
            hit.add(b.uid);
            damageFoe(s, b, L.damage * 0.9, 0, el ?? 'shock');
            const pts: [number, number][] = [[t.x, t.y - 20], [b.x, b.y - 20]];
            const c2 = nextFrom(b.x, b.y)[0];
            if (c2) {
              hit.add(c2.uid);
              damageFoe(s, c2, L.damage * 0.8, 0, el ?? 'shock');
              pts.push([c2.x, c2.y - 20]);
            }
            s.events.push({ type: 'chain', pts, color, evo, wid: d.id, form });
          }
          break;
        }
        // 튀기: 가장 가까운 적에서 시작해 가까운 적으로 count번 튄다
        const pts: [number, number][] = [[p.x, p.y - 20]];
        for (let i = 0; i <= L.count && t; i++) {
          hit.add(t.uid);
          pts.push([t.x, t.y - 20]);
          damageFoe(s, t, L.damage * (1 - i * 0.08), 0, el ?? 'shock');
          t = nextFrom(t.x, t.y)[0] ?? null;
        }
        s.events.push({ type: 'chain', pts, color, evo, wid: d.id, form });
        break;
      }
      case 'beam': {
        const len = 520 * L.area * area * (form === 'lance' ? fv(fm, 'len', 0.42) : 1);
        const wdt = 18 * L.area * area * (form === 'lance' ? fv(fm, 'width', 2.6) : 1);
        const knock = form === 'lance' ? fv(fm, 'knock', 24) : (d.knock ?? 4);
        if (form === 'sweep') {
          const n = fv(fm, 'beams', 6);
          const arc = fv(fm, 'arc', 1.5);
          for (let j = 0; j < n; j++) queueHit(s, { at: s.t + j * fv(fm, 'gap', 0.07), op: 'line', weapon: d.id, follow: true, angle: aim - arc / 2 + (arc * j) / (n - 1), len, w: wdt, damage: L.damage, knock, element: el, color, form, evo });
          break;
        }
        const n = form === 'prism' ? fv(fm, 'beams', 3) : 1;
        for (let j = 0; j < n; j++) {
          const a = aim + (j - (n - 1) / 2) * fv(fm, 'spread', 0.38);
          hitLine(s, p.x, p.y, a, len, wdt, L.damage, knock, el);
          s.events.push({ type: 'beam', x: p.x, y: p.y - 20, angle: a, len, w: wdt, color, evo, wid: d.id, form });
        }
        break;
      }
      case 'heal': {
        const before = p.hp;
        if (form === 'ward') {
          s.wardUntil = s.t + fv(fm, 'seconds', 2.5);
          s.wardMul = fv(fm, 'mul', 0.45);
          s.events.push({ type: 'nova', x: p.x, y: p.y, r: 60, color, weapon: d.id, evo, form });
        }
        let amount = L.damage;
        if (form === 'drain') {
          // 흡혈: 둘레 적을 깎고, 맞힌 수만큼 되찾는다(넷까지)
          const R = fv(fm, 'radius', 120) * area;
          let n = 0;
          for (const f of s.foes)
            if (!f.dead && (f.x - p.x) ** 2 + (f.y - p.y) ** 2 < (R + f.def.radius) ** 2) {
              damageFoe(s, f, L.damage * fv(fm, 'hit', 2.2), 0, el);
              n++;
            }
          amount = L.damage * fv(fm, 'per', 0.3) * Math.min(4, n);
          s.events.push({ type: 'nova', x: p.x, y: p.y, r: R, color, weapon: d.id, evo, form, inward: true });
        }
        p.hp = Math.min(p.maxHp, p.hp + amount);
        if (p.hp > before) s.events.push({ type: 'heal', amount: Math.round(p.hp - before), wid: d.id, form });
        break;
      }
      case 'rain': {
        if (form === 'storm') {
          // 몸 둘레를 도는 폭풍(지난 것은 걷는다)
          s.zones = s.zones.filter((z) => z.weapon !== d.id);
          for (let i = 0; i < L.count; i++) s.zones.push({ x: p.x, y: p.y, r: 70 * L.area * area, damage: L.damage, until: s.t + L.duration, every: 0.35, next: s.t, weapon: d.id, color, element: el, form, ang: (i / L.count) * Math.PI * 2 });
          break;
        }
        for (let i = 0; i < L.count; i++) {
          if (form === 'mine') {
            const a = s.rng.next() * Math.PI * 2;
            const dd = (0.35 + 0.65 * s.rng.next()) * fv(fm, 'place', 150) * area;
            s.zones.push({ x: p.x + Math.cos(a) * dd, y: p.y + Math.sin(a) * dd * 0.8, r: 70 * L.area * area, damage: L.damage, until: s.t + fv(fm, 'life', 8), every: 0.1, next: s.t + 0.4, weapon: d.id, color, element: el, form });
            continue;
          }
          const t = s.foes.length ? s.foes[s.rng.int(0, s.foes.length - 1)] : null;
          const close = t && !t.dead && (t.x - p.x) ** 2 + (t.y - p.y) ** 2 < 300 * 300;
          const x = close ? t.x : p.x + (s.rng.next() - 0.5) * 400;
          const y = close ? t.y : p.y + (s.rng.next() - 0.5) * 300;
          s.zones.push({ x, y, r: 70 * L.area * area, damage: L.damage, until: s.t + L.duration, every: form === 'volley' ? fv(fm, 'every', 0.1) : 0.35, next: s.t, weapon: d.id, color, element: el, form });
        }
        // 덫은 너무 쌓이지 않게(무공마다 열둘)
        if (form === 'mine') {
          const mine = s.zones.filter((z) => z.weapon === d.id);
          if (mine.length > 12) {
            const drop = new Set(mine.slice(0, mine.length - 12));
            s.zones = s.zones.filter((z) => !drop.has(z));
          }
        }
        break;
      }
    }
  }
  runWeaponQueue(s);
}

/** 내 탄의 공격 방식(2026-12-01): 쫓기·되돌아오기·굽이치기·커지기·지지기 */
function steerShot(s: State, sh: Shot): void {
  const p = s.player;
  const fm = FORMS.get(sh.form!);
  if (!fm) return;
  sh.age = (sh.age ?? 0) + DT;
  const sp = Math.hypot(sh.vx, sh.vy);
  const point = (a: number) => {
    sh.vx = Math.cos(a) * sp;
    sh.vy = Math.sin(a) * sp;
  };
  switch (sh.form) {
    case 'seek': {
      const t = nearest(s, sh.x, sh.y + 20, sh.hit);
      if (!t) break;
      const cur = Math.atan2(sh.vy, sh.vx);
      let da = Math.atan2(t.y - 20 - sh.y, t.x - sh.x) - cur;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      const k = fv(fm, 'turn', 5) * DT;
      point(cur + Math.max(-k, Math.min(k, da)));
      break;
    }
    case 'boomerang':
      if (!sh.back && sh.age >= (sh.life0 ?? 1.4) / 2) {
        sh.back = true;
        sh.hit = new Set();
      }
      if (sh.back) {
        point(Math.atan2(p.y - 20 - sh.y, p.x - sh.x));
        if ((p.x - sh.x) ** 2 + (p.y - 20 - sh.y) ** 2 < 26 * 26) sh.life = 0;
      }
      break;
    case 'snake':
      point((sh.a0 ?? 0) + Math.cos(sh.age * fv(fm, 'freq', 9)) * fv(fm, 'sway', 0.7));
      break;
    case 'swell':
      sh.r = (sh.r0 ?? sh.r) * (1 + (fv(fm, 'grow', 2.6) - 1) * Math.min(1, sh.age / (sh.life0 ?? 1.5)));
      break;
    case 'orb': {
      if (s.t < (sh.zapAt ?? 0)) break;
      sh.zapAt = s.t + fv(fm, 'zap', 0.3);
      const reach = fv(fm, 'reach', 150) * stat.area(s);
      const hits = s.foes
        .filter((f) => !f.dead && (f.x - sh.x) ** 2 + (f.y - 20 - sh.y) ** 2 < reach * reach)
        .sort((a, b) => (a.x - sh.x) ** 2 + (a.y - sh.y) ** 2 - ((b.x - sh.x) ** 2 + (b.y - sh.y) ** 2))
        .slice(0, 2);
      for (const f of hits) {
        damageFoe(s, f, sh.damage, 0, sh.element, true);
        s.events.push({ type: 'chain', pts: [[sh.x, sh.y], [f.x, f.y - 20]], color: sh.color, wid: sh.weapon, form: 'orb' });
      }
      break;
    }
  }
}

function moveShots(s: State): void {
  const p = s.player;
  const spawned: Shot[] = [];
  for (const sh of s.shots) {
    if (sh.weapon && sh.form) steerShot(s, sh);
    // 따라오는 탄(그림자 탄): 인물 쪽으로 조금씩 꺾는다
    if (sh.homing && !sh.weapon && sh.life > 1) {
      const want = Math.atan2(p.y - 20 - sh.y, p.x - sh.x);
      const cur = Math.atan2(sh.vy, sh.vx);
      let da = want - cur;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      const turn = Math.max(-sh.homing * DT, Math.min(sh.homing * DT, da));
      const sp = Math.hypot(sh.vx, sh.vy);
      sh.vx = Math.cos(cur + turn) * sp;
      sh.vy = Math.sin(cur + turn) * sp;
    }
    sh.x += sh.vx * DT;
    sh.y += sh.vy * DT;
    sh.life -= DT;
    // 웅덩이는 맞힌 자리(인물·벽)에만 — 날아가다 사라진 탄은 남기지 않는다(판이 웅덩이로 덮이지 않게)
    if (sh.life <= 0) continue;
    // 벽은 적 탄과 불덩이·검광(관통이 적은 탄)을 막는다 — 검기(wave)는 넘는다
    const wallStop = !sh.weapon || WEAPONS.get(sh.weapon)?.kind === 'bolt';
    if (wallStop && blocksShot(s.terrain, sh.x, sh.y + 20)) {
      sh.life = 0;
      if (sh.zone) addFoeZone(s, sh.x, sh.y + 20, sh.zone.radius, sh.zone.dps * s.chapter.dmg, sh.zone.seconds, sh.zone.element ?? 'fire');
      continue;
    }
    if (!sh.weapon) {
      const rr = sh.r + RULES.player.radius;
      const d2 = (sh.x - p.x) ** 2 + (sh.y - p.y + 20) ** 2;
      if (d2 < rr * rr && s.t >= p.dashUntil) {
        hurtPlayer(s, sh.damage);
        sh.life = 0;
        if (sh.zone) addFoeZone(s, sh.x, sh.y + 20, sh.zone.radius, sh.zone.dps * s.chapter.dmg, sh.zone.seconds, sh.zone.element ?? 'fire');
      } else if (s.t < p.dashUntil && p.dashMove && d2 < RULES.counter.shotRadius ** 2) {
        // 보법으로 탄을 아슬하게 비켰다
        sh.life = 0;
        counter(s, sh.x, sh.y);
      }
      continue;
    }
    hitProps(s, sh.x, sh.y + 20, sh.r * 0.5);
    // 구슬 번개는 닿아서가 아니라 둘레를 지져서 맞힌다
    if (sh.form === 'orb') continue;
    for (const f of s.foes) {
      if (f.dead || sh.hit!.has(f.uid)) continue;
      const rr = sh.r + f.def.radius;
      if ((f.x - sh.x) ** 2 + (f.y - 20 - sh.y) ** 2 > rr * rr) continue;
      sh.hit!.add(f.uid);
      if (sh.weapon === 'ult') ultHit(s, f, sh.damage, sh.knock ?? 0, sh.element);
      else damageFoe(s, f, sh.damage, sh.knock ?? 0, sh.element);
      // 쪼개짐: 처음 맞히면 세 갈래로
      if (sh.form === 'split' && !sh.back) {
        sh.back = true;
        const fm = FORMS.get('split')!;
        const n = fv(fm, 'shards', 3);
        const a0 = Math.atan2(sh.vy, sh.vx);
        const sp = Math.hypot(sh.vx, sh.vy);
        for (let j = 0; j < n; j++) {
          const a = a0 + (j - (n - 1) / 2) * fv(fm, 'shardAngle', 0.5);
          spawned.push({ x: sh.x, y: sh.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: sh.r * 0.7, damage: sh.damage * fv(fm, 'shardDamage', 0.5), life: 0.55, color: sh.color, weapon: sh.weapon, pierce: 0, hit: new Set([f.uid]), element: sh.element, knock: 2 });
        }
      }
      // 튕김: 다음 적으로 꺾는다(관통을 쓰지 않는다)
      if (sh.form === 'ricochet' && (sh.bounces ?? 0) > 0) {
        sh.bounces = (sh.bounces ?? 0) - 1;
        const reach = fv(FORMS.get('ricochet')!, 'reach', 260);
        let nx: Foe | null = null;
        let bd = reach * reach;
        for (const g of s.foes) {
          if (g.dead || sh.hit!.has(g.uid)) continue;
          const dd = (g.x - f.x) ** 2 + (g.y - f.y) ** 2;
          if (dd < bd) {
            bd = dd;
            nx = g;
          }
        }
        if (nx) {
          const sp = Math.hypot(sh.vx, sh.vy);
          const a = Math.atan2(nx.y - f.y, nx.x - f.x);
          sh.vx = Math.cos(a) * sp;
          sh.vy = Math.sin(a) * sp;
          sh.life = Math.max(sh.life, 0.8);
          break;
        }
      }
      if (sh.pierce-- <= 0) {
        sh.life = 0;
        break;
      }
    }
  }
  s.shots = s.shots.filter((x) => x.life > 0);
  if (spawned.length) s.shots.push(...spawned);
  for (const z of s.zones) {
    // 따라 도는 폭풍: 몸 둘레를 돈다
    if (z.form === 'storm') {
      const fm = FORMS.get('storm')!;
      z.ang = (z.ang ?? 0) + fv(fm, 'spin', 1.6) * DT;
      const R = fv(fm, 'radius', 120) * stat.area(s);
      z.x = p.x + Math.cos(z.ang) * R;
      z.y = p.y + Math.sin(z.ang) * R * 0.8;
    }
    if (s.t < z.next) continue;
    z.next = s.t + z.every;
    if (z.form === 'mine') {
      // 덫: 밟으면 크게 터진다
      const tr = z.r * fv(FORMS.get('mine')!, 'trigger', 0.45);
      if (s.foes.some((f) => !f.dead && (f.x - z.x) ** 2 + (f.y - z.y) ** 2 < (tr + f.def.radius) ** 2)) {
        hitCircle(s, z.x, z.y, z.r, z.damage, 14, z.element);
        s.events.push({ type: 'strike', x: z.x, y: z.y, r: z.r, color: z.color, wid: z.weapon, form: 'mine' });
        z.until = s.t;
      }
      continue;
    }
    if (z.form === 'volley') {
      // 화살비: 자리 안 아무 데나 작은 화살 하나
      const a = s.rng.next() * Math.PI * 2;
      const dd = Math.sqrt(s.rng.next()) * z.r;
      const x = z.x + Math.cos(a) * dd;
      const y = z.y + Math.sin(a) * dd * 0.8;
      const r = z.r * fv(FORMS.get('volley')!, 'bolt', 0.28);
      hitCircle(s, x, y, r, z.damage, 0, z.element);
      if (s.events.length < 300) s.events.push({ type: 'strike', x, y, r, color: z.color, wid: z.weapon, form: 'volley' });
      continue;
    }
    hitProps(s, z.x, z.y, z.r);
    for (const f of s.foes) if (!f.dead && (f.x - z.x) ** 2 + (f.y - z.y) ** 2 < (z.r + f.def.radius) ** 2) damageFoe(s, f, z.damage, 0, z.element);
  }
  s.zones = s.zones.filter((z) => s.t < z.until);
  // 예고한 자리(원·띠·부채꼴·고리)가 떨어진다
  for (const m of s.slams) {
    if (s.t < m.at) continue;
    if (inSlam(m, p.x, p.y, RULES.player.radius)) {
      // 내려찍기가 떨어지는 순간 보법 중이면 간파
      if (s.t < p.dashUntil) counter(s, p.x, p.y);
      else hurtPlayer(s, m.damage);
    }
    if (m.hurtsFoes) for (const f of s.foes) if (!f.dead && inSlam(m, f.x, f.y, f.def.radius)) damageFoe(s, f, m.damage * 2, 20, undefined, true);
    if (m.zone) addFoeZone(s, m.x, m.y, m.zone.radius, m.zone.dps * s.chapter.dmg, m.zone.seconds, m.zone.element ?? 'poison');
    // 땅굴 그림자: 이 자리에서 솟는다
    if (m.owner !== undefined) {
      const f = s.foes.find((x) => x.uid === m.owner);
      if (f && !f.dead) {
        f.x = m.x;
        f.y = m.y;
        f.burrowUntil = 0;
      }
    }
    s.events.push({ type: 'skill', x: m.x, y: m.y, fx: m.fx, color: m.color, kind: m.shape && m.shape !== 'circle' ? m.shape : m.zone ? 'zone' : undefined, angle: m.angle, r: m.r, len: m.len, w: m.w, r0: m.r0 });
  }
  s.slams = s.slams.filter((m) => s.t < m.at);
  // 웅덩이: 안에 있으면 0.5초마다 — 겹쳐도 가장 센 것 하나만(보법 중엔 안 다친다)
  if (s.t >= s.zoneHurtAt && s.t >= p.dashUntil) {
    let worst: FoeZone | null = null;
    for (const z of s.foeZones) if (s.t - z.born > 0.3 && (p.x - z.x) ** 2 + (p.y - z.y) ** 2 < (z.r + RULES.player.radius * 0.5) ** 2 && (!worst || z.dps > worst.dps)) worst = z;
    if (worst) {
      s.zoneHurtAt = s.t + 0.5;
      hurtPlayer(s, worst.dps * 0.35, true);
      if (worst.element === 'ice') s.chillUntil = Math.max(s.chillUntil, s.t + 1);
    }
  }
  s.foeZones = s.foeZones.filter((z) => s.t < z.until);
}

/** 예고 모양 안인가(pad: 맞는 쪽 반지름) */
export function inSlam(m: Slam, x: number, y: number, pad: number): boolean {
  const dx = x - m.x;
  const dy = y - m.y;
  switch (m.shape ?? 'circle') {
    case 'line': {
      const c = Math.cos(m.angle ?? 0);
      const sn = Math.sin(m.angle ?? 0);
      const along = dx * c + dy * sn;
      const perp = Math.abs(-dx * sn + dy * c);
      return along > -pad && along < (m.len ?? 0) + pad && perp < (m.w ?? 20) + pad;
    }
    case 'cone': {
      const d = Math.hypot(dx, dy);
      if (d > m.r + pad) return false;
      if (d < pad) return true;
      let da = Math.atan2(dy, dx) - (m.angle ?? 0);
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      return Math.abs(da) < (m.w ?? 0.6) + pad / d;
    }
    case 'ring': {
      const d = Math.hypot(dx, dy);
      return d < m.r + pad && d > (m.r0 ?? 0) - pad;
    }
    default:
      return dx * dx + dy * dy < (m.r + pad) ** 2;
  }
}

function pickups(s: State): void {
  const p = s.player;
  const reach = stat.pickup(s);
  for (const g of s.gems) {
    const d = Math.hypot(p.x - g.x, p.y - g.y);
    if (d < reach) g.pulled = true;
    if (!g.pulled) continue;
    // 빨려 드는 곡선: 처음엔 살짝 밀려났다가 점점 빨라지며 휘어 들어온다
    g.pt = (g.pt ?? 0) + DT;
    const v = Math.max(280, stat.speed(s) * 1.7) * Math.min(2.6, g.pt < 0.12 ? -0.6 : 0.4 + g.pt * 3) * DT;
    const ux = (p.x - g.x) / (d || 1);
    const uy = (p.y - g.y) / (d || 1);
    const swirl = Math.max(0, 0.5 - g.pt) * 0.9;
    g.x += (ux - uy * swirl) * Math.min(v, d);
    g.y += (uy + ux * swirl) * Math.min(v, d);
    if (d < 18) {
      g.taken = true;
      if (s.events.length < 400) s.events.push({ type: 'gem' });
      gainXp(s, g.xp * effMul(s, 'xp'));
    }
  }
  s.gems = s.gems.filter((g) => !g.taken);
  if (s.gems.length > 500) {
    const far = s.gems.filter((g) => !g.pulled).sort((a, b) => Math.hypot(b.x - p.x, b.y - p.y) - Math.hypot(a.x - p.x, a.y - p.y));
    const merge = far.slice(0, s.gems.length - 400);
    const keep = far[merge.length];
    if (keep)
      for (const g of merge) {
        keep.xp += g.xp;
        keep.tier = Math.max(keep.tier ?? 0, g.tier ?? 0);
      }
    const drop = new Set(merge);
    s.gems = s.gems.filter((g) => !drop.has(g));
  }
  for (const it of s.items) {
    const def0 = ITEMS.get(it.kind);
    // 장소(상인·수련소): 떠날 때가 되면 사라지고, 들어가면 가게가 열린다(나갔다 다시 들어오면 또)
    if (def0?.place) {
      const inR = Math.hypot(p.x - it.x, p.y - it.y) < def0.place.radius;
      if (it.until !== undefined && s.t >= it.until && !inR) {
        it.taken = true;
        s.events.push({ type: 'event', text: `${def0.place.name}이 떠났다`, kind: 'item' });
        continue;
      }
      if (inR && !it.inside && !s.pending && (!it.hidden || isExplored(s, it.x, it.y))) {
        it.inside = true;
        it.hidden = false;
        openPlace(s, it, def0);
      } else if (!inR) it.inside = false;
      continue;
    }
    if (Math.hypot(p.x - it.x, p.y - it.y) > RULES.player.radius + 22) continue;
    it.taken = true;
    s.events.push({ type: 'item', kind: it.kind, x: it.x, y: it.y });
    const def = ITEMS.get(it.kind);
    if (def) for (const op of def.ops) applyOp(s, op, def, it);
  }
  s.items = s.items.filter((it) => !it.taken);
}

/** 장소에 들어갔다: 처음이면 진열을 정하고(ops), 남은 진열 + 지나가기를 띄운다 */
function openPlace(s: State, it: Item, def: ItemDef): void {
  if (!it.stock) {
    s.pending = null;
    for (const op of def.ops) applyOp(s, op, def, it);
    const got = (s as { pending: Choice[] | null }).pending ?? [];
    it.stock = got.filter((c) => c.kind !== 'leave');
  }
  s.shopItem = it;
  s.pending = [...it.stock.map((c) => ({ ...c })), { kind: 'leave', id: 'leave', lv: 0 }];
  s.events.push({ type: 'item', kind: it.kind, x: it.x, y: it.y });
}
/** 가게에서 하나 샀다: 진열에서 빼고 가게는 그대로(지나가기를 누를 때까지) */
function afterBuy(s: State, c: Choice): void {
  const it = s.shopItem;
  if (it?.stock) {
    const k = it.stock.findIndex((x) => x.kind === c.kind && x.id === c.id);
    if (k >= 0) it.stock.splice(k, 1);
    // 올리기는 다음 레벨 값으로 다시 건다
    if (c.kind === 'upskill') {
      const w = s.weapons.find((x) => x.id === c.id);
      if (w && w.lv < WEAPONS.get(w.id)!.levels.length && !isRelic(w.id)) it.stock.splice(Math.max(0, k), 0, { kind: 'upskill', id: w.id, lv: RULES.endless.dojoPrices.up + RULES.endless.dojoPrices.upPerLv * (w.lv + 1) });
    }
    if (c.kind === 'sellskill') it.stock = it.stock.filter((x) => x.id !== c.id);
    s.pending = [...it.stock.map((x) => ({ ...x })), { kind: 'leave', id: 'leave', lv: 0 }];
  } else s.pending = null;
}
/** 가게를 닫는다 */
function closeShop(s: State): void {
  s.pending = null;
  s.shopItem = null;
  if (s.queuedLevels > 0) offerChoices(s);
}

/** 줍는 것의 기본 동작 하나(items.json ops) */
function applyOp(s: State, op: ItemOp, def: ItemDef, it?: Item): void {
  const p = s.player;
  switch (op.op) {
    case 'heal':
      p.hp = op.full ? p.maxHp : Math.min(p.maxHp, p.hp + (op.amount ?? 0));
      break;
    case 'maxhp':
      s.bonusHp += op.amount;
      p.maxHp += op.amount;
      break;
    case 'magnet':
      s.gems.forEach((g) => (g.pulled = true));
      break;
    case 'bomb':
      s.events.push({ type: 'bomb', x: p.x, y: p.y });
      for (const f of s.foes) if (!f.dead && (f.x - p.x) ** 2 + (f.y - p.y) ** 2 < op.radius ** 2) damageFoe(s, f, op.damage * (1 + s.chapterIndex * 0.6));
      break;
    case 'freeze':
      s.freezeUntil = s.t + op.seconds;
      s.events.push({ type: 'freeze' });
      break;
    case 'gold':
      s.gold += Math.round(s.rng.int(op.min, op.max) * stat.greed(s));
      break;
    case 'shield':
      p.shieldUntil = Math.max(p.shieldUntil, s.t + op.seconds);
      break;
    case 'buff':
      s.buffs.push({ stat: op.stat, mul: op.mul, add: 0, until: s.t + op.seconds });
      break;
    case 'reveal':
      reveal(s, op.cells);
      // 판 위 상자가 지도에 보이게
      for (const it of s.items) if (it.kind === 'chest') reveal(s, 2, it);
      break;
    case 'xp':
      gainXp(s, (xpNeed(s.level) * op.frac) / stat.xpMul(s));
      break;
    case 'storm':
      s.storms.push({ until: s.t + op.seconds, every: op.seconds / op.count, next: s.t, damage: op.damage * (1 + s.chapterIndex * 0.5), r: op.radius, color: op.color });
      break;
    case 'purge':
      s.shots = s.shots.filter((x) => x.weapon);
      s.slams = [];
      s.events.push({ type: 'nova', x: p.x, y: p.y, r: 500, color: '#dff4ff', weapon: '' });
      break;
    case 'random': {
      if (op.pool === 'blessing') {
        applyOp(s, ITEM_DATA.blessing[s.rng.int(0, ITEM_DATA.blessing.length - 1)], def);
        break;
      }
      const inner = s.rng.weighted(
        DROP_ITEMS.filter((d) => d.id !== 'pouch' && d.id !== 'secret_book'),
        (d) => d.drop!,
      )!;
      s.events.push({ type: 'event', text: `${def.name} — 「${inner.name}」`, kind: 'item' });
      for (const o of inner.ops) applyOp(s, o, inner);
      break;
    }
    case 'field':
      s.zones.push({ x: p.x, y: p.y, r: op.radius, damage: op.damage * (1 + s.chapterIndex * 0.5), until: s.t + op.seconds, every: 0.4, next: s.t, weapon: '', color: op.color, element: op.element });
      break;
    case 'push':
      s.events.push({ type: 'nova', x: p.x, y: p.y, r: op.radius, color: def.color, weapon: '' });
      for (const f of s.foes) if (!f.dead && (f.x - p.x) ** 2 + (f.y - p.y) ** 2 < op.radius ** 2) damageFoe(s, f, op.damage * (1 + s.chapterIndex * 0.5), op.force);
      break;
    case 'slowfoes':
      s.effects.push({ kind: 'foeSpeed', mul: op.mul, until: s.t + op.seconds });
      break;
    case 'unlock':
      if (!unlockRandom(s, op.count).length) s.gold += 30;
      break;
    case 'shop':
      offerShop(s, op.count, op.skills ?? 0);
      break;
    case 'skillshop':
      offerSkillShop(s, op.count);
      break;
    case 'ambush':
      for (let i = 0; i < op.count; i++) spawnElite(s, 220, 340);
      break;
    case 'chest':
      openChest(s);
      break;
    case 'sacrifice': {
      // 피를 바친다: 최대 체력의 frac만큼 잃되 쓰러지지는 않는다(악마의 제단)
      const cost = Math.round(p.maxHp * op.frac);
      const lost = Math.min(cost, Math.max(0, p.hp - 1));
      p.hp -= lost;
      if (lost > 0) s.events.push({ type: 'hurt', damage: lost });
      break;
    }
    case 'stele': {
      const n = it?.stele ?? 0;
      const id = `${s.chapter.id}-${n}`;
      if (!s.steles.includes(id)) s.steles.push(id);
      s.events.push({ type: 'stele', id, text: s.chapter.steles?.[n] ?? '' });
      s.gold += 10;
      break;
    }
    case 'trial': {
      const A = RULES.explore.altar;
      s.trial = { until: s.t + A.seconds, goal: A.base + A.perChapter * s.chapterIndex, start: s.chapterKills };
      s.events.push({ type: 'event', text: `수련 제단 — ${A.seconds}초 안에 그림자 ${s.trial.goal}을 쓰러뜨려라`, kind: 'trial' });
      // 도전 동안 무리가 몰려든다
      for (let i = 0; i < s.trial.goal; i++) spawnAround(s, pickRole(s, { main: 2, fast: 1 }), 320, 520, (i / s.trial.goal) * Math.PI * 2);
      break;
    }
  }
}

/** 떠돌이 상인: 물건 count개(+ 무한 모드는 풀 밖 무공 skills개) + 지나가기 */
function offerShop(s: State, count: number, skills = 0): void {
  const ids = Object.keys(ITEM_DATA.prices).filter((id) => ITEMS.has(id));
  const picks: Choice[] = [];
  while (picks.length < count && ids.length) {
    const id = ids.splice(s.rng.int(0, ids.length - 1), 1)[0];
    picks.push({ kind: 'buy', id, lv: Math.round(ITEM_DATA.prices[id] * (1 + s.chapterIndex * 0.15 + (s.mode === 'endless' ? s.t / 600 : 0))) });
  }
  if (s.pool && skills) {
    const P = RULES.endless.dojoPrices;
    picks.push(...offPool(s, skills, (P.buy + P.buyPerMin * (s.t / 60)) * 1.1));
  }
  picks.push({ kind: 'leave', id: 'leave', lv: 0 });
  s.pending = picks;
}

function gainXp(s: State, xp: number): void {
  s.xp += xp * stat.xpMul(s);
  while (s.xp >= xpNeed(s.level)) {
    s.xp -= xpNeed(s.level);
    s.level++;
    s.queuedLevels++;
    s.events.push({ type: 'level', level: s.level });
  }
  if (!s.pending && s.queuedLevels > 0) offerChoices(s);
}

function openChest(s: State): void {
  for (const w of s.weapons) {
    const d = WEAPONS.get(w.id)!;
    if (d.evolve && w.lv >= d.levels.length && hasPartner(s, d.evolve.with)) {
      // 짝이 무공이면 두 무공이 하나로 합쳐진다(짝 무공은 사라져 칸이 빈다)
      if (WEAPONS.has(d.evolve.with)) s.weapons = s.weapons.filter((o) => o === w || o.id !== d.evolve!.with);
      w.id = d.evolve.into;
      w.lv = 1;
      w.next = s.t;
      s.events.push({ type: 'chest', text: `각성 — ${WEAPONS.get(w.id)!.name}` });
      return;
    }
  }
  const up = s.weapons.filter((w) => w.lv < WEAPONS.get(w.id)!.levels.length && !isRelic(w.id));
  if (up.length) {
    const w = up[s.rng.int(0, up.length - 1)];
    w.lv++;
    s.events.push({ type: 'chest', text: `${WEAPONS.get(w.id)!.name} Lv.${w.lv}` });
  } else {
    const g = 10 + s.rng.int(0, 10);
    s.gold += g;
    s.player.hp = s.player.maxHp;
    s.events.push({ type: 'chest', text: `체력을 되찾고 금화 ${g}` });
  }
}

const LOCKABLE_SET = new Set(LOCKABLE);
/** 새로 나올 수 있나: 잠기지 않았고, 봉인하지 않았고, 카드 것이면 무공록에 있어야 */
function offerable(s: State, id: string): boolean {
  if (s.banished.has(id)) return false;
  // 무한 모드: 판의 무공 풀 안에서만(잠김·무공록과 상관없이)
  if (s.pool) return s.pool.has(id);
  if (s.locked?.has(id)) return false;
  if (s.book && LOCKABLE_SET.has(id) && !s.book.has(id)) return false;
  return true;
}
/** 가진 무공의 각성 짝 심법 id */
export function partnersOf(s: State): Map<string, string> {
  const m = new Map<string, string>();
  for (const w of s.weapons) {
    const ev = WEAPONS.get(w.id)?.evolve;
    if (ev) m.set(ev.with, w.id);
  }
  return m;
}

/** 각성 조합표 한 줄(2026-11-25 사용자 "무기 진화 조합표를 게임 중에 확인") */
export interface EvolveRow {
  weapon: string;
  passive: string;
  into: string;
  /** 가진 무공 Lv(0 = 없음) · 만렙 */
  lv: number;
  max: number;
  /** 가진 심법 Lv(0 = 없음) */
  plv: number;
  /** done 각성함 · ready 상자를 열면 각성 · lv 둘 다 있고 무공 Lv 모자람 · passive 심법 없음 · weapon 무공 없음 · none 둘 다 없음 */
  state: 'done' | 'ready' | 'lv' | 'passive' | 'weapon' | 'none';
  /** 이 판에서 아직 무공·심법을 얻을 수 있나(가진 것은 true) */
  open: boolean;
  /** 못 얻는 까닭: slots 칸이 가득 · locked 잠김·봉인·이 판 풀에 없음 */
  why?: 'slots' | 'locked';
  /** 이 인물 것(아니면 공통·다른 인물 것) */
  own: boolean;
}
/** 각성 조합표: 이 인물·공통 무공의 조합 + 가진 다른 인물 무공의 조합. 진행 중인 것 → 얻을 수 있는 것 → 막힌 것 순 */
export function evolveTable(s: State): EvolveRow[] {
  const has = new Map(s.weapons.map((w) => [w.id, w.lv]));
  const rows: EvolveRow[] = [];
  for (const d of WEAPONS.values()) {
    if (!d.evolve) continue;
    const lv = has.get(d.id) ?? 0;
    const done = has.has(d.evolve.into);
    const mine = (d.owner === s.hero.id || d.owner === '*' || s.hero.pool.includes(d.id)) && (!d.endless || s.mode === 'endless');
    if (!mine && !lv && !done) continue;
    const plv = s.passives.get(d.evolve.with) ?? s.weapons.find((o) => o.id === d.evolve!.with)?.lv ?? 0;
    const max = d.levels.length;
    const state = done ? 'done' : lv >= max && plv ? 'ready' : lv && plv ? 'lv' : lv ? 'passive' : plv ? 'weapon' : 'none';
    const canW = lv > 0 || done || (slotWeapons(s) < s.slots.weapons && offerable(s, d.id));
    const pIsW = WEAPONS.has(d.evolve.with);
    const canP = plv > 0 || ((pIsW ? slotWeapons(s) < s.slots.weapons - (lv ? 0 : 1) : s.passives.size < s.slots.passives) && offerable(s, d.evolve.with));
    const slotsFull = (!lv && !done && slotWeapons(s) >= s.slots.weapons) || (!plv && (pIsW ? slotWeapons(s) >= s.slots.weapons : s.passives.size >= s.slots.passives));
    const open = done || (canW && canP);
    rows.push({ weapon: d.id, passive: d.evolve.with, into: d.evolve.into, lv: done ? max : lv, max, plv, state, open, why: open ? undefined : slotsFull ? 'slots' : 'locked', own: d.owner === s.hero.id });
  }
  const rank = (r: EvolveRow) => (r.state === 'ready' ? 0 : r.state === 'done' ? 4 : r.lv || r.plv ? 1 : r.open ? 2 : 3);
  return rows.sort((a, b) => rank(a) - rank(b) || Number(b.own) - Number(a.own));
}

export function choicePool(s: State): Choice[] {
  const out: Choice[] = [];
  for (const w of s.weapons) {
    const d = WEAPONS.get(w.id)!;
    // 비전은 레벨업으로 오르지 않는다(구역 보스를 다시 쓰러뜨려야, 2026-11-28)
    if (w.lv < d.levels.length && !d.relic) out.push({ kind: 'weapon', id: w.id, lv: w.lv + 1 });
  }
  if (slotWeapons(s) < s.slots.weapons) {
    const owned = new Set(s.weapons.map((w) => w.id));
    for (const w of s.weapons) for (const d of WEAPONS.values()) if (d.evolve?.into === w.id) owned.add(d.id);
    for (const d of WEAPONS.values()) if (!d.evolved && !d.relic && (!d.endless || s.mode === 'endless') && !owned.has(d.id) && offerable(s, d.id) && (s.pool || d.owner === '*' || d.owner === s.hero.id || s.hero.pool.includes(d.id))) out.push({ kind: 'weapon', id: d.id, lv: 1 });
  }
  for (const pd of PASSIVES.values()) {
    const lv = s.passives.get(pd.id) ?? 0;
    if (lv >= pd.max) continue;
    if (pd.endless && s.mode !== 'endless') continue;
    if (lv === 0 && (s.passives.size >= s.slots.passives || !offerable(s, pd.id))) continue;
    out.push({ kind: 'passive', id: pd.id, lv: lv + 1 });
  }
  return out;
}

function offerChoices(s: State): void {
  const pool = choicePool(s);
  if (!pool.length) {
    // 다 찼으면: 최대 체력 +10(이어 간다) · 금화
    s.pending = [
      { kind: 'food', id: 'vigor_up', lv: 0 },
      { kind: 'gold', id: 'gold', lv: 0 },
    ];
    return;
  }
  const picks: Choice[] = [];
  const rest = [...pool];
  // 고를 것이 많아(카드 무공) 가진 것 올리기가 묻히지 않게: 올리기는 무겁게, 새 것은 하나하나 가볍게
  const fresh = rest.filter((x) => x.lv === 1).length;
  const ups = rest.length - fresh;
  const many = s.rng.next() < stat.luck(s) ? 4 : 3;
  // 각성 짝 심법은 잘 나오게(2026-11-21 "각성을 노리고 키우는 게 사실상 불가능")
  const partners = partnersOf(s);
  while (picks.length < many && rest.length) {
    const c = s.rng.weighted(rest, (x) => (x.lv > 1 ? Math.max(1.6, fresh / Math.max(1, ups) / 2) : 1) * (partners.has(x.id) && x.lv === 1 ? RULES.build.partnerWeight : 1))!;
    picks.push(c);
    rest.splice(rest.indexOf(c), 1);
  }
  s.pending = picks;
}

/** 레벨업 후보 손보기(장마다 횟수 제한): 다시 뽑기 · 봉인(이 후보를 이번 이야기에서 빼고 다시 뽑기) · 건너뛰기(금화) */
export function reroll(s: State): boolean {
  if (!s.pending || s.rerolls <= 0 || s.pending.some((c) => c.kind === 'buy' || c.kind === 'leave')) return false;
  s.rerolls--;
  s.pending = null;
  offerChoices(s);
  return true;
}
export function banish(s: State, i: number): boolean {
  const c = s.pending?.[i];
  if (!c || s.banishes <= 0 || (c.kind !== 'weapon' && c.kind !== 'passive') || c.lv !== 1) return false;
  s.banishes--;
  s.banished.add(c.id);
  s.pending = null;
  offerChoices(s);
  return true;
}
export function skip(s: State): boolean {
  if (!s.pending || s.skips <= 0 || s.pending.some((c) => c.kind === 'buy' || c.kind === 'leave')) return false;
  s.skips--;
  s.gold += RULES.build.skipGold;
  s.pending = null;
  s.queuedLevels = Math.max(0, s.queuedLevels - 1);
  if (s.queuedLevels > 0) offerChoices(s);
  return true;
}

export function choose(s: State, i: number): void {
  const c = s.pending?.[i];
  if (!c) return;
  // 가게(상인·수련소): 사도 가게는 열린 채, 지나가기로 닫는다
  if (c.kind === 'leave') return closeShop(s);
  if (c.kind === 'buyskill' || c.kind === 'upskill' || c.kind === 'sellskill' || c.kind === 'buy') {
    if (c.kind !== 'sellskill' && s.gold < c.lv) return;
    if (c.kind === 'buy') {
      s.gold -= c.lv;
      const def = ITEMS.get(c.id);
      const keep = s.pending;
      s.pending = null;
      if (def) for (const op of def.ops) applyOp(s, op, def);
      // 물건이 다른 창(상자·가게)을 띄우지 않았으면 가게로 돌아간다
      if (s.pending && s.pending !== keep) return;
    } else if (c.kind === 'buyskill') {
      if (WEAPONS.has(c.id)) {
        if (slotWeapons(s) >= s.slots.weapons) return;
        s.weapons.push({ id: c.id, lv: 1, next: s.t });
      } else {
        if (s.passives.size >= s.slots.passives) return;
        s.passives.set(c.id, 1);
        if ((PASSIVES.get(c.id)?.stat ?? c.id) === 'vigor') {
          s.player.maxHp += 10;
          s.player.hp += 10;
        }
      }
      // 산 것은 이 판의 풀에 든다(레벨업에서 올릴 수 있게)
      s.pool?.add(c.id);
      s.gold -= c.lv;
    } else if (c.kind === 'upskill') {
      const w = s.weapons.find((x) => x.id === c.id);
      if (!w || w.lv >= WEAPONS.get(w.id)!.levels.length) return;
      w.lv++;
      s.gold -= c.lv;
    } else {
      s.weapons = s.weapons.filter((x) => x.id !== c.id);
      s.gold += c.lv;
    }
    s.events.push({ type: 'buy', id: c.id, kind: c.kind });
    if (s.shopItem) return afterBuy(s, c);
    s.pending = null;
    if (s.queuedLevels > 0) offerChoices(s);
    return;
  }
  if (c.kind === 'weapon') {
    const w = s.weapons.find((x) => x.id === c.id);
    if (w) w.lv = c.lv;
    else s.weapons.push({ id: c.id, lv: 1, next: s.t });
  } else if (c.kind === 'passive') {
    s.passives.set(c.id, c.lv);
    if ((PASSIVES.get(c.id)?.stat ?? c.id) === 'vigor') {
      s.player.maxHp += 10;
      s.player.hp += 10;
    }
  } else if (c.kind === 'gold') s.gold += 15;
  else {
    s.bonusHp += 10;
    s.player.maxHp += 10;
    s.player.hp = Math.min(s.player.maxHp, s.player.hp + 30);
  }
  s.pending = null;
  s.queuedLevels = Math.max(0, s.queuedLevels - 1);
  if (s.queuedLevels > 0) offerChoices(s);
}

/** 마지막 기술 — 인물마다 다르다(heroes.json ult.kind, 2026-11-21) */
function useUlt(s: State): void {
  if (s.ult < RULES.ult.max) return;
  s.ult = 0;
  const p = s.player;
  const u = s.hero.ult;
  s.events.push({ type: 'ult', x: p.x, y: p.y, fx: `fx_gyeol_tech_${u.id}_a`, color: u.color });
  s.ultCast++;
  const k = ultScale(s);
  const inRange = (f: Foe) => !f.dead && (f.x - p.x) ** 2 + (f.y - p.y) ** 2 < RULES.ult.radius ** 2;
  switch (u.kind) {
    case 'waves': {
      for (const f of s.foes) if (inRange(f)) ultHit(s, f, u.damage * k);
      const n = u.waves ?? 8;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        s.shots.push({ x: p.x, y: p.y - 20, vx: Math.cos(a) * 560, vy: Math.sin(a) * 560, r: 34, damage: (u.waveDamage ?? 120) * k, life: 1.4, color: u.color, weapon: 'ult', pierce: 999, hit: new Set(), knock: 16 });
      }
      p.shieldUntil = Math.max(p.shieldUntil, s.t + (u.shield ?? 1.5));
      break;
    }
    case 'vow':
      p.shieldUntil = Math.max(p.shieldUntil, s.t + (u.shield ?? 6));
      s.pulses.push({ until: s.t + (u.shield ?? 6), every: u.pulse ?? 0.5, next: s.t, damage: (u.pulseDamage ?? 40) * k, r: u.pulseRadius ?? 220, color: u.color });
      break;
    case 'starfall': {
      const n = u.count ?? 30;
      s.storms.push({ until: s.t + (u.seconds ?? 4), every: (u.seconds ?? 4) / n, next: s.t, damage: u.damage * k, r: u.radius ?? 90, color: u.color, ult: true });
      break;
    }
    case 'quake':
      for (const f of s.foes)
        if (inRange(f)) {
          f.stunUntil = s.t + (u.stun ?? 2.5) * (f.def.rank ? 0.4 : 1);
          ultHit(s, f, u.damage * k);
        }
      s.buffs.push({ stat: 'armor', mul: 1, add: u.armor ?? 6, until: s.t + (u.seconds ?? 10) });
      break;
  }
  if (u.heal) p.hp = Math.min(p.maxHp, p.hp + u.heal);
}

/** 보법을 쓴다 — 인물마다 다르다(heroes.json dash.kind) */
function useDash(s: State): void {
  const p = s.player;
  const D = s.hero.dash;
  p.dashReady = s.t + D.cooldown * stat.dashcd(s);
  p.grazed.clear();
  s.grazeCombo = 0;
  p.dashFromX = p.x;
  p.dashFromY = p.y;
  p.dashMove = true;
  p.dashUntil = s.t + RULES.dash.duration;
  if (D.kind === 'charge') {
    p.dashUntil = s.t + 0.3;
    p.shieldUntil = Math.max(p.shieldUntil, s.t + 0.3 + (D.shield ?? 1));
  } else if (D.kind === 'stomp') {
    p.dashUntil = s.t + 0.3;
    p.stompPending = true;
  } else if (D.kind === 'blink') {
    // 벽 너머라도 걸을 수 있는 가장 먼 곳으로 — 떠난 자리에 서리
    p.dashMove = false;
    p.dashUntil = s.t + 0.25;
    for (let d = D.distance ?? 240; d >= 30; d -= 10) {
      const x = p.x + p.dashX * d;
      const y = p.y + p.dashY * d;
      if (walkable(s.terrain, x, y)) {
        p.x = x;
        p.y = y;
        break;
      }
    }
    const r = D.radius ?? 130;
    s.events.push({ type: 'nova', x: p.dashFromX, y: p.dashFromY, r, color: '#9fe6ff', weapon: '' });
    for (const f of s.foes) if (!f.dead && (f.x - p.dashFromX) ** 2 + (f.y - p.dashFromY) ** 2 < r * r) f.slowUntil = s.t + (D.slow ?? 2.5) * (1 - resistOf(f, 'slow'));
  }
  // 얇은 벽·강 넘기: 바로 앞이 막혔으면 vault칸 안의 걸을 수 있는 곳으로 건너뛴다
  if (p.dashMove) {
    const ahead = (k: number) => [p.x + p.dashX * CELL * k, p.y + p.dashY * CELL * k] as const;
    const [ax, ay] = ahead(1);
    if (!walkable(s.terrain, ax, ay)) {
      for (let k = 2; k <= RULES.vault.cells; k++) {
        const [bx, by] = ahead(k);
        if (walkable(s.terrain, bx, by)) {
          p.x = bx;
          p.y = by;
          p.dashMove = false;
          break;
        }
      }
    }
  }
  s.events.push({ type: 'dash', kind: D.kind, x: p.dashFromX, y: p.dashFromY, x2: p.x, y2: p.y, color: s.hero.ult.color });
}

/** 보법 중 한 칸: 베며 지나가기·밀치기, 끝나면 내려찍기 */
function dashTick(s: State): void {
  const p = s.player;
  const D = s.hero.dash;
  if (s.t < p.dashUntil && (D.kind === 'cut' || D.kind === 'charge')) {
    const r = D.radius ?? 60;
    for (const f of s.foes) {
      if (f.dead || p.grazed.has(-f.uid) || (f.x - p.x) ** 2 + (f.y - p.y) ** 2 > (r + f.def.radius) ** 2) continue;
      p.grazed.add(-f.uid);
      damageFoe(s, f, (D.damage ?? 30) * (1 + 0.04 * s.level), D.knock ?? 0);
      if (D.kind === 'cut' && s.events.length < 400) s.events.push({ type: 'graze', x: f.x, y: f.y });
    }
  }
  if (p.stompPending && s.t >= p.dashUntil) {
    p.stompPending = false;
    const r = D.radius ?? 150;
    s.events.push({ type: 'nova', x: p.x, y: p.y, r, color: s.hero.ult.color, weapon: '' });
    hitProps(s, p.x, p.y, r);
    for (const f of s.foes)
      if (!f.dead && (f.x - p.x) ** 2 + (f.y - p.y) ** 2 < (r + f.def.radius) ** 2) {
        if (!f.def.rank) f.stunUntil = s.t + (D.stun ?? 1);
        damageFoe(s, f, (D.damage ?? 50) * (1 + 0.04 * s.level), 20);
      }
  }
}

/** 처음 안내용 연습 원(2026-11-21 튜토리얼): 인물 자리에 아주 약한 붉은 원 — 떨어지는 순간 보법으로 피하면 간파 */
export function practiceSlam(s: State, delay = 1.4): void {
  s.slams.push({ x: s.player.x, y: s.player.y, r: 70, damage: 1, born: s.t, at: s.t + delay, color: '#ff4a4a' });
}

/** 보법 쿨타임(인물마다) */
export const dashCooldown = (s: State): number => s.hero.dash.cooldown * stat.dashcd(s);

/** 판에서 벽이 아닌 칸 비율(다 밝히기 기준) — 장마다 한 번 */
const walkShareCache = new WeakMap<Terrain, number>();
function walkShare(s: State): number {
  let v = walkShareCache.get(s.terrain);
  if (v === undefined) {
    let n = 0;
    for (const c of s.terrain.cells) if (c !== T.Wall) n++;
    v = n / s.terrain.cells.length;
    walkShareCache.set(s.terrain, v);
  }
  return v;
}
export const exploredShare = (s: State): number => s.exploredCount / (s.terrain.w * s.terrain.h * walkShare(s));

/** 한 칸(1/60초). 레벨업 고르기·끝난 장은 멈춰 있다 */
export function step(s: State, input: Input): void {
  if (s.result || s.pending) return;
  s.t += DT;
  s.playTime += DT;
  const p = s.player;
  const len = Math.hypot(input.x, input.y);
  p.moving = len > 0.05;
  // 느린 땅(덤불·눈·핏물)
  const slowGround = cellAt(s.terrain, p.x, p.y) === T.Slow ? 0.62 : 1;
  if (p.moving) {
    const ux = input.x / Math.max(1, len);
    const uy = input.y / Math.max(1, len);
    p.facing = Math.atan2(uy, ux);
    const ul = Math.hypot(ux, uy) || 1;
    p.dashX = ux / ul;
    p.dashY = uy / ul;
    if (s.t >= p.dashUntil) [p.x, p.y] = moveCircle(s.terrain, p.x, p.y, ux * stat.speed(s) * slowGround * DT, uy * stat.speed(s) * slowGround * DT, RULES.player.radius * 0.8);
  }
  if (input.dash && s.t >= p.dashReady) useDash(s);
  if (s.t < p.dashUntil && p.dashMove) {
    const v = s.hero.dash.kind === 'charge' ? RULES.dash.speed * 0.8 : s.hero.dash.kind === 'stomp' ? RULES.dash.speed * 0.7 : RULES.dash.speed;
    [p.x, p.y] = moveCircle(s.terrain, p.x, p.y, p.dashX * v * DT, p.dashY * v * DT, RULES.player.radius * 0.8);
  }
  dashTick(s);
  if (input.ult) useUlt(s);
  if (s.t >= s.exploredAt) {
    s.exploredAt = s.t + RULES.sight.every;
    reveal(s);
  }
  p.hp = Math.min(p.maxHp, p.hp + stat.regen(s) * DT);
  // 독(수식어): 초당 3
  if (s.t < s.poisonUntil && Math.floor(s.t * 2) !== Math.floor((s.t - DT) * 2)) hurtPlayer(s, 1.5, true);
  // 수련 제단
  if (s.trial) {
    if (s.chapterKills - s.trial.start >= s.trial.goal) {
      s.trial = null;
      for (let i = 0; i < RULES.explore.altar.chests; i++) s.items.push({ x: p.x + (i - 0.5) * 50, y: p.y + 40, kind: 'chest' });
      s.events.push({ type: 'event', text: '수련 제단을 넘었다 — 상자 둘', kind: 'trial' });
    } else if (s.t >= s.trial.until) {
      s.trial = null;
      s.events.push({ type: 'event', text: '수련 제단 — 시간이 다 됐다', kind: 'trial' });
    }
  }
  // 판을 거의 다 밝히면 보상
  if (!s.exploreRewarded && s.exploredCount >= s.terrain.w * s.terrain.h * RULES.explore.reward * walkShare(s)) {
    s.exploreRewarded = true;
    s.gold += RULES.explore.gold;
    s.events.push({ type: 'event', text: `지도를 다 밝혔다 — 금화 ${RULES.explore.gold}`, kind: 'explore' });
  }
  // 몽마: 성 한가운데로 끌려간다
  if (s.areaPull && s.t < s.areaPull.until) {
    const pu = s.areaPull;
    const dx = pu.x - p.x;
    const dy = pu.y - p.y;
    const dd = Math.hypot(dx, dy) || 1;
    if (dd > 40) [p.x, p.y] = moveCircle(s.terrain, p.x, p.y, (dx / dd) * pu.force * DT, (dy / dd) * pu.force * DT, RULES.player.radius * 0.8);
  }
  runAreas(s);
  runMapEvents(s);
  runGimmick(s);
  runTimeline(s);
  moveFoes(s);
  fireWeapons(s);
  moveShots(s);
  s.foes = s.foes.filter((f) => !f.dead);
  if (s.boss?.dead) s.boss = null;
  pickups(s);
}

/** 장을 마치면 「천외귀환」 수련 경험치 */
export function trainingXp(s: State): number {
  return Math.floor(s.t / 60) * 4 + (s.result === 'clear' ? 40 : 0);
}
