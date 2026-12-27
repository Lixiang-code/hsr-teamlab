import { amphoreusItem, amphoreusEffects } from './amphoreusItems'
import { baseSpeedBonus as priorSpeed } from './amphoreusItems'
import { planarcadiaEffects, planarcadiaItem, planarcadiaParams } from './planarcadiaItems'
export function baseSpeedBonus(id: string, rank: number) {
  return id === '23065' ? (planarcadiaParams(id, rank)[0] ?? 0) : priorSpeed(id, rank)
}
import { penaconyEffects } from './itemData'

// 采用 StarRailRes 编号。百分数以 10 表示 10%。
// 数值为零的说明用于标注不能简单相加的机制。
export type Effect = {
  stat:
    | 'atkPct'
    | 'hpPct'
    | 'defPct'
    | 'spdPct'
    | 'crit'
    | 'cd'
    | 'bonus'
    | 'basicBonus'
    | 'skillBonus'
    | 'ultBonus'
    | 'followBonus'
    | 'break'
    | 'ehr'
    | 'res'
    | 'heal'
    | 'err'
    | 'ignore'
    | 'advance'
    | 'elation'
    | 'note'
  value: number
  when?: string
  element?: string
}

function effect(stat: Effect['stat'], value: number, when?: string, element?: string): Effect {
  const result: Effect = { stat, value }
  if (when) result.when = when
  if (element) result.element = element
  return result
}

const note = (when: string) => effect('note', 0, when)
const elemental = (element: string, value = 10, when?: string) => effect('bonus', value, when, element)
const basicSkill = (value: number, when?: string) => [
  effect('basicBonus', value, when),
  effect('skillBonus', value, when),
]

type Snapshot = { spd: number; crit: number; ehr: number; res: number; def: number }

// 阈值文案与判定共用映射。311 两档互斥，达到 160 速时替换低档加成。
const gates = {
  '战前120≤速度<160': (s: Snapshot) => s.spd >= 120 && s.spd < 160,
  '战前速度≥160': (s: Snapshot) => s.spd >= 160,
  '战前95≤速度<110': (s: Snapshot) => s.spd >= 95 && s.spd < 110,
  '战前速度<95': (s: Snapshot) => s.spd < 95,
  '速度≥120': (s: Snapshot) => s.spd >= 120,
  '效果命中≥50%': (s: Snapshot) => s.ehr >= 50,
  '暴击率≥50%': (s: Snapshot) => s.crit >= 50,
  '速度≥145': (s: Snapshot) => s.spd >= 145,
  '入场且速度≥120': (s: Snapshot) => s.spd >= 120,
  '暴击率≥70%': (s: Snapshot) => s.crit >= 70,
  '135≤速度<160': (s: Snapshot) => s.spd >= 135 && s.spd < 160,
  '速度≥160': (s: Snapshot) => s.spd >= 160,
}

// 仅检查穿戴者的面板门槛，入场提前只处理一次，动态事件另算。
export function applies(when: string, s: Snapshot): boolean {
  return Object.prototype.hasOwnProperty.call(gates, when) && gates[when as keyof typeof gates](s)
}

function relics(id: string, pieces: number): Effect[] {
  if (!Number.isInteger(pieces) || pieces < 2) return []
  const set = (pair: Effect, ...four: Effect[]) => (pieces >= 4 ? [pair, ...four] : [pair])
  switch (id) {
    case '101':
      return set(effect('heal', 10), note('开战时全队战技点 +1'))
    case '102':
      return set(effect('atkPct', 12), effect('spdPct', 6), effect('basicBonus', 10))
    case '103':
      return set(effect('defPct', 15), note('施加的护盾量 +20%'))
    case '104':
      return set(elemental('Ice'), effect('cd', 25, '施放终结技起 2 回合'))
    case '105':
      return set(elemental('Physical'), effect('atkPct', 5, '攻击或受击后每层，战斗内至多 5 层'))
    case '106':
      return set(note('承伤降低 8%'), note('回合初生命≤50%时回复 8% 最大生命及 5 能量'))
    case '107':
      return set(
        elemental('Fire'),
        effect('skillBonus', 12),
        elemental('Fire', 12, '终结技后下一次攻击'),
      )
    case '108':
      return set(elemental('Quantum'), effect('ignore', 10), effect('ignore', 10, '目标有量子弱点'))
    case '109':
      return set(elemental('Thunder'), effect('atkPct', 20, '施放战技起 1 回合'))
    case '110':
      return set(elemental('Wind'), effect('advance', 25, '终结技后自身'))
    case '111':
      return set(effect('break', 16), effect('break', 16), note('自身造成弱点击破时能量 +3'))
    case '112':
      return set(
        elemental('Imaginary'),
        effect('crit', 10, '目标有负面效果'),
        effect('cd', 20, '目标被禁锢'),
      )
    case '113':
      return set(
        effect('hpPct', 12),
        effect('crit', 8, '受击或我方消耗自身生命后每层，持续 2 回合，至多 2 层'),
      )
    case '114':
      return set(effect('spdPct', 6), effect('spdPct', 12, '对友方施放终结技时全队生效 1 回合，不叠加'))
    case '115':
      return set(
        effect('followBonus', 20),
        effect('atkPct', 6, '追击每次伤害叠 1 层，至多 8 层，3 回合或下次追击时清空'),
      )
    case '116':
      return set(effect('atkPct', 12), effect('ignore', 6, '目标每有 1 个持续伤害效果，至多计 3 个'))
    case '301':
      return [effect('atkPct', 12), effect('atkPct', 12, '速度≥120')]
    case '302':
      return [effect('hpPct', 12), effect('atkPct', 8, '速度≥120时全队生效')]
    case '303':
      return [effect('ehr', 10), effect('atkPct', 0.25, '每 1% 效果命中折算，攻击力加成上限 25%')]
    case '304':
      return [effect('defPct', 15), effect('defPct', 15, '效果命中≥50%')]
    case '305':
      return [effect('cd', 16), effect('crit', 60, '入场暴伤≥120%时，首次攻击结束前有效')]
    case '306':
      return [
        effect('crit', 8),
        effect('ultBonus', 15, '暴击率≥50%'),
        effect('followBonus', 15, '暴击率≥50%'),
      ]
    case '307':
      return [effect('break', 16), effect('break', 20, '速度≥145')]
    case '308':
      return [effect('err', 5), effect('advance', 40, '入场且速度≥120')]
    case '309':
      return [effect('crit', 8), ...basicSkill(20, '暴击率≥70%')]
    case '310':
      return [effect('res', 10), effect('cd', 10, '效果抵抗≥30%时全队生效')]
    case '311':
      return [
        effect('atkPct', 12),
        effect('bonus', 12, '135≤速度<160'),
        effect('bonus', 18, '速度≥160'),
      ]
    case '312':
      return [effect('err', 5), effect('bonus', 10, '仅属性相同的其他队友')]
    default:
      return []
  }
}

// 命途由调用者检查。套装忽略叠影，未知条目与无效叠影不产生效果。
export function equipmentEffects(id: string, rank: number, pieces: number): Effect[] {
  if (planarcadiaItem(id)) return planarcadiaEffects(id, rank, pieces)
  if (amphoreusItem(id)) return amphoreusEffects(id, rank, pieces)
  if (id.length === 3)
    return (id >= '117' && id <= '122') || (id >= '313' && id <= '318')
      ? penaconyEffects(id, rank, pieces)
      : relics(id, pieces)
  if (!Number.isInteger(rank) || rank < 1 || rank > 5) return []
  if (
    (id >= '21035' && id <= '21048') ||
    (id >= '22002' && id <= '22003') ||
    (id >= '23021' && id <= '23035') ||
    id === '24004'
  )
    return penaconyEffects(id, rank, pieces)
  // 首批 83 件光锥均已核对五档叠影的线性增量。
  const scaled = (first: number, last: number) =>
    Math.round((first + ((last - first) * (rank - 1)) / 4) * 10000) / 10000
  const stat = (key: Effect['stat'], first: number, last: number, when?: string) =>
    effect(key, scaled(first, last), when)
  const nextAlly = '战技后下一位行动的其他队友，持续 1 回合'
  const speedStacks = '实战速度超出 100 的部分每满 10 点计 1 层，至多 6 层'
  const spring = '入场生效，损血后暂停至下个回合结束'
  const cloud = '开战及自身回合初全队随机三选一，不重复、不叠加，装备者倒下时失效'
  const roar = '普攻时每层，持续 2 回合，至多 2 层'
  switch (id) {
    case '20000':
      return [stat('crit', 12, 24, '开战后前 3 回合')]
    case '20001':
      return [stat('heal', 12, 24, '仅战技或终结技')]
    case '20002':
      return basicSkill(scaled(20, 40))
    case '20003':
      return [stat('defPct', 16, 32), stat('defPct', 16, 32, '自身生命<50%')]
    case '20004':
      return [stat('ehr', 20, 40, '开战后前 3 回合')]
    case '20005':
      return [stat('atkPct', 8, 12, '入场后全队生效，同类不叠加')]
    case '20006':
      return [stat('ultBonus', 28, 56)]
    case '20007':
      return [stat('atkPct', 24, 48, '击杀后 3 回合')]
    case '20008':
      return [note(`开战时全队能量 +${scaled(6, 12)}`)]
    case '20009':
      return [stat('bonus', 20, 40, '目标生命>50%')]
    case '20010':
      return [note(`施放终结技时自疗最大生命的 ${scaled(18, 30)}%`)]
    case '20011':
      return [stat('bonus', 24, 48, '目标已减速')]
    case '20012':
      return [note(`攻击或受击后能量 +${scaled(4, 8)}，每回合限 1 次`)]
    case '20013':
      return [note(`战技后能量 +${scaled(8, 12)}，每回合限 1 次`)]
    case '20014':
      return [stat('spdPct', 10, 18, '击杀后 2 回合')]
    case '20015':
      return [stat('advance', 12, 20, '普攻后自身')]
    case '20016':
      return [stat('crit', 12, 24, '自身生命<80%')]
    case '20017':
      return [note(`自身造成弱点击破时自疗最大生命的 ${scaled(12, 20)}%`)]
    case '20018':
      return [note(`战技后的下次普攻附加攻击力 ${scaled(60, 120)}% 的伤害`)]
    case '20019':
      return [note(`入场时全队固定速度 +${scaled(12, 20)}，持续 1 回合`)]
    case '20020':
      return [stat('atkPct', 24, 48, '施放终结技起 2 回合')]
    case '21000':
      return [stat('err', 8, 16), stat('heal', 12, 24, '仅终结技')]
    case '21001':
      return [stat('bonus', 12, 24, '目标每个负面效果，至多 3 层，含持续伤害')]
    case '21002':
      return [stat('defPct', 16, 24), note(`入场后全队全属性抗性 +${scaled(8, 12)}%，同类不叠加`)]
    case '21003':
      return [stat('atkPct', 16, 32), stat('crit', 12, 24, '场上敌人≤2 名')]
    case '21004':
      return [stat('break', 28, 56), note(`攻击后能量 +${scaled(4, 8)}，每回合限 1 次`)]
    case '21005':
      return [stat('atkPct', 12, 24, '普攻、战技、终结技攻击后各计 1 层，至多 3 层')]
    case '21006':
      return [stat('followBonus', 24, 48), stat('followBonus', 24, 48, '目标生命≤50%')]
    case '21007':
      return [stat('heal', 10, 20), note(`施放战技时全队能量 +${scaled(2, 4)}`)]
    case '21008':
      return [stat('ehr', 20, 40), stat('bonus', 24, 48, '仅持续伤害')]
    case '21009':
      return [note(`更易被选中为目标，承伤降低 ${scaled(16, 24)}%`)]
    case '21010':
      return [stat('bonus', 8, 16, '连续命中同一目标时每层，至多 5 层，转火清空')]
    case '21011':
      return [stat('bonus', 12, 24, '全队与装备者属性一致的伤害')]
    case '21012':
      return [stat('bonus', 20, 40), stat('bonus', 20, 40, '目标生命百分比≥自身生命百分比')]
    case '21013':
      return [stat('ultBonus', 32, 64), note(`入场时能量 +${scaled(20, 32)}`)]
    case '21014':
      return [
        stat('res', 16, 32),
        stat('heal', 0.33, 0.45, `每 1% 效果抵抗折算，治疗加成上限 ${scaled(15, 27)}%`),
      ]
    case '21015':
      return [
        note(
          `命中未被攻陷的敌人时，基础概率 ${scaled(60, 100)}% 施加 ${scaled(12, 16)}% 减防，持续 1 回合`,
        ),
      ]
    case '21016':
      return [
        stat('defPct', 16, 32),
        note(
          `受击后以 ${scaled(100, 120)}% 基础概率灼烧攻击者，每回合伤害为防御力的 ${scaled(40, 80)}%，持续 2 回合`,
        ),
      ]
    case '21017':
      return [...basicSkill(scaled(24, 48)), ...basicSkill(scaled(24, 48), '能量已满')]
    case '21018':
      return [stat('advance', 16, 24, '终结技后全队')]
    case '21019':
      return [stat('atkPct', 16, 32), stat('crit', 12, 24, '击杀后 3 回合')]
    case '21020':
      return [stat('atkPct', 16, 32), stat('cd', 24, 48, '击杀后 3 回合')]
    case '21021':
      return [note(`回合初从能量<50% 的其他队友中随机选 1 名，能量 +${scaled(8, 16)}`)]
    case '21022':
      return [stat('break', 16, 32), stat('bonus', 16, 32, '目标触电或风化，含持续伤害')]
    case '21023':
      return [
        note(`开战时全队回复各自已损生命的 ${scaled(30, 50)}%，且前 5 回合承伤降低 ${scaled(8, 16)}%`),
      ]
    case '21024':
      return [stat('spdPct', 8, 12, spring), stat('bonus', 12, 24, spring)]
    case '21025':
      return [stat('bonus', 16, 32, nextAlly)]
    case '21026':
      return [stat('atkPct', 10, 20), stat('bonus', 16, 32, '目标灼烧或裂伤，含持续伤害')]
    case '21027':
      return [stat('bonus', 12, 24), stat('atkPct', 4, 8, '每击杀 1 名敌人，至多 3 层')]
    case '21028':
      return [stat('hpPct', 16, 32), note(`普攻或战技后全队回复各自最大生命的 ${scaled(2, 4)}%`)]
    case '21029':
      return [note(`普攻或战技后随机对 1 名命中目标附加攻击力 ${scaled(48, 96)}% 的伤害`)]
    case '21030':
      return [
        stat('defPct', 16, 32),
        note(`终结技伤害另加防御力的 ${scaled(60, 120)}%，每次每名敌人限 1 次`),
      ]
    case '21031':
      return [
        stat('crit', 12, 24),
        note(`暴击后固定概率 ${scaled(16, 32)}% 驱散目标 1 个增益，每次攻击限 1 次`),
      ]
    case '21032':
      return [stat('atkPct', 10, 20, cloud), stat('cd', 12, 24, cloud), stat('err', 6, 12, cloud)]
    case '21033':
      return [stat('atkPct', 24, 48), note(`击杀后自疗攻击力的 ${scaled(12, 24)}%`)]
    case '21034':
      return [stat('bonus', 0.2, 0.4, '按能量上限每点计，至多计 160 点')]
    case '22000':
      return [stat('ehr', 20, 40), note(`攻击被减防的目标后能量 +${scaled(4, 8)}`)]
    case '22001':
      return [stat('hpPct', 8, 12), stat('heal', 16, 28, '施放战技起 2 回合')]
    case '23000':
      return [
        stat('atkPct', 9, 15, '场上每名敌人，至多 5 层'),
        stat('bonus', 30, 50, '敌方发生弱点击破后 1 回合'),
      ]
    case '23001':
      return [
        stat('crit', 18, 30),
        ...basicSkill(scaled(6, 10), speedStacks),
        stat('cd', 12, 20, '仅终结技，' + speedStacks),
      ]
    case '23002':
      return [
        stat('atkPct', 24, 40),
        stat('bonus', 24, 40, '击杀或受击后至自身下回合末，每回合限 1 次，不叠加'),
        note(`同次触发自疗攻击力的 ${scaled(8, 12)}%`),
      ]
    case '23003':
      return [
        stat('err', 10, 18),
        stat('bonus', 30, 50, nextAlly),
        note('对友方使用终结技可回 1 战技点，每 2 次终结技限触发 1 次'),
      ]
    case '23004':
      return [
        stat('bonus', 24, 40, '目标有负面效果'),
        stat('ehr', 18, 30, '仅本次战技'),
        stat('atkPct', 24, 40, '仅本次战技'),
      ]
    case '23005':
      return [
        stat('defPct', 24, 40),
        stat('ehr', 24, 40),
        note('更易被选中为目标'),
        stat('defPct', 24, 40, '受击后至自身回合末'),
      ]
    case '23006':
      return [
        stat('bonus', 24, 40),
        stat('spdPct', 4.8, 8, '每次攻击后叠 1 层，至多 3 层'),
        note(
          `命中无游丝的敌人时以 100% 基础概率施加游丝，视为触电，敌方回合初造成攻击力 ${scaled(60, 100)}% 的雷持续伤害，持续 1 回合`,
        ),
      ]
    case '23007':
      return [
        stat('ehr', 24, 40),
        stat('crit', 12, 20, '目标负面效果≥3 个'),
        note(
          `普攻、战技或终结技后随机选 1 名未被编码的受击目标，基础概率 100% 使其易伤 ${scaled(12, 20)}%，持续 1 回合`,
        ),
      ]
    case '23008':
      return [
        stat('atkPct', 24, 40),
        note(`攻击后按不同目标各回 ${scaled(3, 5)} 能量，每次至多计 3 名`),
        note(`终结技后全队固定速度 +${scaled(12, 20)}，持续 1 回合`),
      ]
    case '23009':
      return [
        stat('crit', 18, 30),
        stat('hpPct', 18, 30),
        stat('bonus', 24, 40, '受击或自行耗血后，至下次攻击结束'),
      ]
    case '23010':
      return [
        stat('cd', 36, 60),
        stat('skillBonus', 18, 30),
        stat('ultBonus', 18, 30),
        stat('followBonus', 48, 80, '战技或终结技后的下一次追击'),
      ]
    case '23011':
      return [
        stat('hpPct', 24, 40),
        stat('err', 12, 20),
        stat('bonus', 9, 15, '自身损血时全队生效 2 回合'),
        note(`每波开始时全队各自回复已损生命的 ${scaled(80, 100)}%`),
      ]
    case '23012':
      return [
        stat('cd', 30, 50),
        stat('crit', 36, 60, '普攻或战技未暴击后持续 1 回合，3 回合内限 1 次'),
      ]
    case '23013':
      return [
        stat('hpPct', 18, 30),
        stat('heal', 12, 20),
        note(
          `我方攻击后随机对 1 名命中目标附加记录治疗量 ${scaled(36, 60)}% 的装备者属性伤害，不受加成，每回合限 1 次`,
        ),
      ]
    case '23014':
      return [
        stat('cd', 20, 32),
        stat('bonus', 14, 24, '队友受击或耗血时每层，至多 3 层，下次攻击后清空'),
        stat('ignore', 12, 20, '满 3 层时的下一次攻击'),
      ]
    case '23015':
      return [stat('crit', 18, 30), stat('atkPct', 18, 30, roar), stat('err', 6, 10, roar)]
    case '23016':
      return [
        stat('crit', 18, 30),
        stat('followBonus', 30, 50),
        stat('cd', 12, 20, '追击后给目标叠温驯，我方命中该目标时每层生效，至多 2 层'),
      ]
    case '23017':
      return [
        stat('err', 12, 20),
        stat('atkPct', 2.4, 4, '每次治疗给受疗者叠 1 层，持续 2 回合，至多 5 层'),
        note(`我方使用终结技时，治疗生命百分比最低的友方，回复其最大生命的 ${scaled(10, 14)}%`),
      ]
    case '23018':
      return [stat('cd', 36, 60), stat('ultBonus', 0.36, 0.6, '按能量上限每点计，至多计 180 点')]
    case '23019':
      return [
        stat('break', 60, 100),
        stat('bonus', 24, 40, '终结技后全队生效 3 回合'),
        note('终结技后若击破特攻≥150%，战技点 +1'),
        note(`每波开始时全队能量 +${scaled(10, 20)}，同类不叠加`),
      ]
    case '23020':
      return [
        stat('cd', 20, 32),
        stat('cd', 8, 12, '目标每个负面效果，至多 3 层'),
        stat('bonus', 36, 60, '终结技攻击敌人时起算 2 回合'),
        stat('ignore', 24, 40, '终结技攻击敌人起 2 回合内的追击'),
      ]
    case '24000':
      return [
        stat('atkPct', 8, 16, '攻击时每层，战斗内至多 4 层'),
        stat('bonus', 12, 24, '自身造成弱点击破后 2 回合'),
      ]
    case '24001':
      return [
        stat('crit', 8, 16),
        stat('crit', 8, 16, '目标生命≤50%'),
        stat('atkPct', 20, 40, '击杀后 2 回合'),
      ]
    case '24002':
      return [
        stat('res', 8, 16),
        note(`无盾时受击后获得最大生命 ${scaled(16, 32)}% 的护盾，持续 2 回合，3 回合内限 1 次`),
        note(`有盾时承伤降低 ${scaled(12, 24)}%`),
      ]
    case '24003':
      return [
        stat('break', 20, 40),
        stat('bonus', 24, 48, '施放终结技起 2 回合内的持续伤害'),
        note(`带有自身所施持续伤害的敌人死亡时能量 +${scaled(4, 6)}`),
      ]
    default:
      return []
  }
}
