// 推荐顺序取决于当前定位。备选只展示有明确用途的套装，不从全图鉴按稀有度补位。
import { alignStars, buildGrade, forRelicGrade } from './gradeStars'
import { roleFor, rolePlans } from './relicPlans'
import { recommendedCone, tierNames } from './conePlans'
import { midConeChoices } from './coneAllocation'
import { limitedStock, middleSource } from './coneTypes'
import { character, cones, sets, type Member } from './model'
import { changeEquipment, equipGrade } from './relics'
import type { Grade } from './relicTypes'

export type GearKind = 'cone' | 'cavern' | 'planar'
export type GearChoice = { id: string; other?: string; reason: string; rank?: number }
const coneCatalog = new Map(cones.map((c) => [c.id, c]))
const setCatalog = new Map(sets.map((s) => [s.id, s]))
export const itemName = (id: string) =>
  coneCatalog.get(id)?.name ?? setCatalog.get(id)?.name ?? '未装备'
export function gearName({ id, other }: Pick<GearChoice, 'id' | 'other'>) {
  return other !== undefined && other !== id
    ? [itemName(id), itemName(other)].join(' + ')
    : itemName(id)
}
export function worn(m: Member, kind: GearKind): GearChoice {
  if (kind === 'cavern') return { id: m.set1, other: m.set2, reason: '当前' }
  if (kind === 'planar') return { id: m.planar, reason: '当前' }
  return { id: m.cone, rank: m.rank, reason: '当前' }
}
export const sameGear = (a: GearChoice, b: GearChoice) =>
  (a.id === b.id && a.other === b.other) || (a.id === b.other && a.other === b.id)
export function applyGear(m: Member, kind: GearKind, opt: GearChoice) {
  if (kind === 'cone') {
    const rank =
      opt.id === m.cone ? m.rank : (opt.rank ?? (coneCatalog.get(opt.id)?.rarity === 5 ? 1 : 5))
    return changeEquipment(m, { cone: opt.id, rank })
  }
  if (kind === 'planar') return changeEquipment(m, { planar: opt.id })
  return changeEquipment(m, { set1: opt.id, set2: opt.other ?? opt.id })
}
// 手点 E0 也是显式指定，切换档位或定位时都应保留。仅在有明确档位时解除锁定并回到默认星魂。
export function chooseStars(m: Member, eidolon: number) {
  return changeEquipment(m, { eidolon, eidolonPinned: true })
}
export function toggleStarPin(m: Member) {
  if (!m.eidolonPinned) return { ...m, eidolonPinned: true }
  const base = { ...m, eidolonPinned: undefined }
  const g = buildGrade(m)
  if (!g) return base
  return changeEquipment(base, { eidolon: alignStars(base, g).eidolon })
}
// 单独换遗器不指定星魂和光锥，也不改变套装。自选主属性由编辑器携带原值重算。
export function relicGradeBase(m: Member, grade: Grade): Member {
  return equipGrade(forRelicGrade(m, grade), grade, true)
}
export function gradeBase(member: Member, grade: Grade) {
  const m = alignStars(member, grade)
  if (m.mode === 'gear' && (m.relicFit || m.set1 || m.set2 || m.planar)) return equipGrade(m, grade)
  const [set1, set2, planar] = roleFor(m.id, m.relicRole).sets
  return equipGrade({ ...m, set1, set2, planar }, grade)
}
// 主推荐为整个四件组合，备选给出另一条可辨认的收益或触发门槛。
type RelicOption = [string, string] | [string, string, string]
const speed: RelicOption = ['114', '两套速度各加 6%', '121']
const atk: RelicOption = ['102', '两套攻击各加 12%', '116']
const critical: RelicOption = ['122', '两套暴击各加 8%', '127']
const recharge: RelicOption = ['110', '终结技后行动提前']
const cavernChoices: Record<string, RelicOption[]> = {
  '102': [speed, ['114', '提高全队速度']],
  '105': [['122', '提高战技和终结技伤害'], atk],
  '108': [['122', '提高战技和终结技伤害'], critical],
  '110': [speed],
  '111': [['122', '提高终结技伤害'], recharge],
  '113': [
    ['132', '攻击减防目标时提高暴伤'],
    ['113', '提高生命与暴击', '127'],
  ],
  '114': [speed, recharge],
  '115': [['115', '强化追击与暴击', '127'], critical],
  '116': [['116', '提高攻击与速度', '114'], atk],
  '117': [['122', '提高战技和终结技伤害'], critical],
  '118': [['118', '提高击破与速度', '114'], speed],
  '119': [
    ['119', '两套击破各加 16%', '118'],
    ['119', '提高击破与速度', '114'],
  ],
  '120': [
    ['115', '追击时叠攻击'],
    ['122', '提高终结技伤害'],
  ],
  '121': [speed, recharge],
  '122': [['131', '频繁战技叠加增伤'], critical],
  '123': [
    ['127', '忆灵在场时增益全队'],
    ['114', '提高速度与暴伤', '126'],
  ],
  '124': [['113', '提高生命与暴击', '127']],
  '125': [speed, ['101', '提高治疗量，开战多 1 点战技点']],
  '126': [
    ['122', '提高终结技伤害'],
    ['131', '战技为终结技叠加增伤'],
  ],
  '127': [speed, ['113', '提高生命与暴击', '127']],
  '128': [
    ['103', '提高防御与护盾量'],
    ['128', '提高施盾量与速度', '114'],
  ],
  '129': [
    ['130', '兼顾提速与全队欢愉度'],
    ['129', '提高暴伤与速度', '130'],
  ],
  '130': [speed, ['129', '强化本人欢愉伤害']],
  '131': [['122', '提高战技和终结技伤害'], critical],
  '132': [
    ['113', '受击或耗血后提高暴击'],
    ['117', '面向多负面目标'],
  ],
  '133': [['130', '首次欢愉技后全队获益'], speed],
  '134': [
    ['102', '兼顾普攻与速度'],
    ['134', '提高暴伤与暴击', '127'],
  ],
}
function cavernAlternatives(id: string, a: string, b: string): RelicOption[] {
  const key = a + '-' + b
  if (key === '114-121' || key === '114-125')
    return id === '1009' || id === '1207'
      ? [['114', '提高全队速度'], recharge]
      : [recharge, ['114', '提高速度与暴伤', '126']]
  if (key === '113-106')
    return [
      ['113', '提高生命与速度', '114'],
      ['106', '低血时回复生命与能量'],
    ]
  if (key === '119-121') return [speed, ['119', '提高击破伤害']]
  if (id === '1308')
    return a === '110'
      ? [
          ['117', '强化多负面目标的单次伤害'],
          ['122', '提高终结技伤害'],
        ]
      : [recharge, ['122', '提高终结技伤害']]
  if (id === '1504')
    return a === '110'
      ? [speed, ['115', '叠加攻击，强化追击']]
      : [recharge, ['117', '提高饲饵目标的伤害']]
  if (id === '1205')
    return [
      ['113', '提高生命与暴击', '127'],
      ['113', '提高生命与暴伤', '126'],
    ]
  if (id === '1212' || id === '1404') return [['113', '受击或耗血后提高暴击'], critical]
  if (id === '1107')
    return [
      ['115', '强化反击'],
      ['105', '攻击和受击时叠攻击'],
    ]
  if (id === '1407')
    return [
      ['127', '忆灵在场时增益全队'],
      ['113', '队内耗血时叠暴击'],
    ]
  if (id === '1314')
    return [
      ['115', '追击时叠攻击'],
      ['108', '面向量子弱点敌人'],
    ]
  if (id === '1403' && a === '124') return [recharge, ['113', '受击或耗血后提高暴击']]
  if (id === '1223' && a === '117')
    return [
      ['115', '追击时叠攻击'],
      ['115', '提高追击与暴击', '127'],
    ]
  if (id === '1305' || (id === '1304' && a === '117'))
    return [['115', '提高追击与暴击', '127'], critical]
  if (id === '1402')
    return [
      ['127', '忆灵在场时增益全队'],
      ['134', '强化连携普攻'],
    ]
  if (id === '1515') return [speed, ['121', '向单体友方提供暴伤']]
  if (id === '1213')
    return [
      ['102', '兼顾普攻与速度'],
      ['112', '面向减益与禁锢队伍'],
    ]
  if (id === '1201')
    return [
      ['108', '面向量子弱点敌人'],
      ['102', '兼顾普攻与速度'],
    ]
  if (id === '1009' || id === '1215') return [speed, recharge]
  if (id === '1414') return [speed, ['128', '施盾量和攻击力', '102']]
  if (id === '1507' && a === '110') return [['132', '提高伤害与团队增益'], speed]
  if (id === '1015')
    return [
      ['108', '面向量子弱点敌人'],
      ['122', '提高战技和终结技伤害'],
    ]
  if (id === '1510')
    return [
      ['122', '强化战技与终结技'],
      ['107', '强化火伤和战技'],
    ]
  if (id === '1309')
    return [
      ['102', '提高攻击与速度', '114'],
      ['114', '提高全队速度'],
    ]
  return cavernChoices[a] ?? []
}
const bone: RelicOption = ['310', '抵抗达 30% 时全队获得暴伤']
const first: RelicOption = ['308', '120 速首动提前，充能提高']
const firstAtk: RelicOption = ['317', '为首位队友增攻，充能提高']
const follow: RelicOption = ['306', '50% 暴击率时强化终结技和追击']
const group: RelicOption = ['313', '多目标收割时叠加暴伤']
const pursuit: RelicOption = ['315', '追击队叠加伤害与暴伤']
const basic: RelicOption = ['309', '70% 暴击率时强化普攻和战技']
const speedAtk: RelicOption = ['311', '按速度提高伤害']
const hp: RelicOption = ['319', '生命达 5000 时提高暴伤']
const planarChoices: Record<string, RelicOption[]> = {
  '302': [['320', '提高速度与治疗量'], bone],
  '303': [['301', '按速度提高攻击'], speedAtk],
  '306': [group, basic],
  '307': [
    ['316', '命中火弱点时提高击破'],
    ['330', '145 速时团队提高击破'],
  ],
  '308': [firstAtk, bone],
  '309': [speedAtk, ['301', '120 速时提高攻击']],
  '310': [first, firstAtk],
  '311': [basic, follow],
  '312': [firstAtk, bone],
  '313': [follow, pursuit],
  '314': [group, follow],
  '315': [follow, ['326', '追击时增攻，消灭敌人后全队获益']],
  '316': [
    ['307', '145 速时提高击破'],
    ['330', '145 速时团队提高击破'],
  ],
  '317': [first, bone],
  '318': [follow, pursuit],
  '319': [
    ['321', '场上友方人数变化时增伤'],
    ['318', '有召唤物时提高暴伤'],
  ],
  '320': [first, bone],
  '321': [hp, ['323', '忆灵在场时提高全队速度']],
  '322': [speedAtk, ['301', '120 速时提高攻击']],
  '323': [first, firstAtk],
  '324': [basic, speedAtk],
  '325': [['329', '提高速度，欢愉度足够时首动提前']],
  '326': [pursuit, follow],
  '327': [basic, follow],
  '328': [follow, speedAtk],
  '329': [['325', '欢愉度达标时提高暴伤'], first],
  '330': [first, ['307', '145 速时提高击破']],
}
function planarAlternatives(id: string, p: string): RelicOption[] {
  if (id === '1308') return [follow, group]
  if (id === '1504' && p === '308') return [firstAtk, ['326', '团队暴伤与个人追击增攻']]
  if (id === '1502' || id === '8009' || id === '1503')
    return [
      ['329', '提高速度，欢愉度足够时首动提前'],
      ['325', '欢愉度达标时提高暴伤'],
    ]
  if (id === '1301' && p === '316') return [first, ['330', '145 速时团队提高击破']]
  if (id === '1409') return [['323', '忆灵在场时提高全队速度'], first]
  if (id === '1402') return [basic, ['323', '忆灵在场时提高全队速度']]
  if (id === '1408') return [basic, follow]
  if (id === '1004' && p === '303') return [follow, basic]
  if (id === '1413' || id === '1407')
    return [hp, ['321', '场上友方人数变化时增伤'], ['318', '有召唤物时提高暴伤']]
  if (id === '1403' && p === '319') return [follow, pursuit]
  if (id === '1507' && p === '319') return [follow, basic]
  if (id === '1205' || id === '1212' || id === '1404') return [basic, follow]
  if (
    id === '1410' ||
    id === '1307' ||
    id === '1108' ||
    id === '1210' ||
    (id === '1111' && p === '322')
  )
    return [['322', '按攻击提高持续伤害'], ['303', '按效果命中折算攻击'], speedAtk]
  if (id === '1302' && p === '313') return [follow, ['328', '能量上限超过 200 时增伤']]
  if (id === '1302' && p === '306') return [group, ['328', '能量上限超过 200 时增伤']]
  if (id === '1508' && p === '324') return [basic, ['314', '双智识时提高暴击']]
  if (id === '1510') return [basic, ['314', '双智识时提高暴击']]
  return planarChoices[p] ?? []
}
export function gearChoices(m: Member, kind: GearKind): GearChoice[] {
  const plan = roleFor(m.id, m.relicRole),
    [a, b, p] = plan.sets
  if (kind === 'cone') {
    const options: GearChoice[] = []
    for (const role of [plan, ...rolePlans[m.id].filter((r) => r !== plan)]) {
      for (const g of ['高', '中', '低'] as const) {
        const { cone, rank, tier } = recommendedCone(m.id, g, role.key)
        const label = role === plan ? tierNames[tier] : role.title
        const existing = options.find((x) => x.id === cone)
        if (existing) {
          if (role === plan) existing.reason += ' / ' + label
          continue
        }
        const origin = middleSource(cone) ?? limitedStock.get(cone)?.source
        options.push({ id: cone, rank, reason: label + (origin ? ' · ' + origin : '') })
      }
    }
    for (const id of midConeChoices(m).slice(1)) {
      const alt = options.find((x) => x.id === id)
      if (!alt) options.push({ id, rank: 5, reason: '中配备选' })
      else if (id === '21064') alt.reason += ' / 中配备选'
    }
    return options.slice(0, 5)
  }
  const options: GearChoice[] = [
    kind === 'cavern'
      ? { id: a, other: b, reason: '首选 · ' + plan.title }
      : { id: p, reason: '首选 · ' + plan.title },
  ]
  for (const [id, reason, other] of kind === 'cavern'
    ? cavernAlternatives(m.id, a, b)
    : planarAlternatives(m.id, p)) {
    const item = kind === 'cavern' ? { id, other: other ?? id, reason } : { id, reason }
    if (!options.some((x) => sameGear(x, item))) options.push(item)
  }
  return options.slice(0, 3)
}
const normalized = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[·•&!。・\s]/gu, '')
export function availableGear(m: Member, kind: GearKind, search = '', filter = '') {
  const query = normalized(search),
    path = character(m.id).path
  if (kind === 'cone')
    return cones
      .filter(
        (c) =>
          (!filter || filter === c.path) &&
          normalized(c.name + c.path + c.rarity + '星' + c.id).includes(query),
      )
      .sort(
        (a, b) =>
          Number(b.path === path) - Number(a.path === path) ||
          b.rarity - a.rarity ||
          Number(b.release) - Number(a.release) ||
          a.id.localeCompare(b.id),
      )
      .map((c) => ({
        id: c.id,
        reason: c.path + ' · ' + c.rarity + '星' + (path === c.path ? '' : ' · 仅基础属性'),
      }))
  return sets
    .filter((s) => s.kind === kind && normalized(s.name + s.id).includes(query))
    .sort((a, b) => Number(b.release) - Number(a.release) || b.id.localeCompare(a.id))
    .map((s) => ({ id: s.id, reason: kind === 'cavern' ? '隧洞遗器' : '位面饰品' }))
}
