import { defaultConfig, resolve, template, type Member, type Config } from './model'
import { withGradeCone } from './conePlans'
import { pct } from './starNotes'
import {
  gearCritCap,
  boardCritCap,
  presets,
  grades,
  blankSpend,
  completion,
  poolCounts,
  tableScale,
  type Budget,
  type Packed,
  type Spending,
  type BudgetGrade,
  mainKeyList,
  mainStats,
  subKeys,
  maxRoll,
  chances,
  type MainKey,
  type SubKey,
  type Grade,
  type RelicPlan,
} from './relicTypes'
import { roleFor, planFor, planAddress } from './relicPlans'
import expected from './relicExpected.json'

import { buildGrade, gradeStars } from './gradeStars'
export const defaultGrade: Grade = '中'
export type Mains = RelicPlan['mains']
type Values = Partial<Record<SubKey, number>>
const address: Record<string, number> = expected.lookup
export const isRecommended = (
  id: string,
  mains: Mains,
  role?: string,
  grade: BudgetGrade = defaultGrade,
) => {
  const plan = planFor(id, role, grade)
  return mains.every((k, j) => k === plan.mains[j])
}
function gridKey(base: Member, grade: BudgetGrade, mains: Mains) {
  const plan = planFor(base.id, base.relicRole, grade)
  const index = planAddress(base.id, base.relicRole, grade)
  if (mains.every((k, j) => k === plan.mains[j])) return index
  if (
    mains[0] === 'cd' &&
    plan.mains[0] === 'crit' &&
    mains.slice(1).every((k, j) => k === plan.mains[j + 1])
  )
    return index + ':cd'
}
// 允许精确命中预制的备用暴伤衣。自定义预算与作弊算法均不从普通四档表读取。
export function hasRelicPreset(base: Member, grade: BudgetGrade, mains: Mains): boolean {
  if (grade === '自定义' || grade === '作弊') return false
  const key = gridKey(base, grade, mains)
  return !!key && !!expected.rows[address[key]]?.[grades.indexOf(grade)]
}
export function budgetOf(grade: BudgetGrade, custom?: Budget): Budget | undefined {
  if (grade === '作弊') return
  if (grade === '自定义') return custom
  return presets[grades.indexOf(grade)]
}
function mainOnly(base: Member, mains: Mains) {
  const m: Member = {
    ...base,
    mode: 'gear',
    elation: base.mode === 'panel' ? 0 : base.elation,
    relicFit: undefined,
    atk: 0,
    def: 0,
    hp: 0,
    atkPct: 0,
    hpPct: 0,
    defPct: 0,
    spd: 0,
    spdPct: 0,
    crit: 0,
    cd: 0,
    ehr: 0,
    res: 0,
    bonus: 0,
    err: 0,
    break: 0,
    heal: 0,
  }
  for (const k of mainKeyList(mains)) m[k] = (m[k] ?? 0) + mainStats[k]
  return m
}
// 这里只为作弊档安排暴击词条时给本人的典型输出形态留余量，不向面板写入临时增益。
function reservedCrit(m: Member) {
  switch (m.id) {
    case '1212':
      return pct(resolve(m), 'talent', 6)
    case '1302':
      return pct(resolve(m), 'talent', 1) * ((m.eidolon ?? 0) >= 4 ? 12 : 10)
    case '1205':
      return (m.set1 === '113' && m.set2 === '113' ? 16 : 0) + ((m.eidolon ?? 0) >= 2 ? 15 : 0)
    case '1209':
      return 60
    case '1305':
      return (m.eidolon ?? 0) > 0 ? 25 : 15
    case '8009':
    case '1003':
      return 15
    case '1505':
      return 30
    case '1507':
      return 20
    case '1511':
      return (m.eidolon ?? 0) >= 2 ? 20 : 12
    case '1512':
    case '1515':
      return 50
    default:
      return 0
  }
}
// 每件选择 4 个合法且互异的满档副属性，另有 5 次满档升级。
// 固定分给暴击的次数后，其他副属性可按权重贪心；按累计暴击次数跨六件优化。
// 暴击与暴伤同为核心时把二者视为等值，得分相同时优先更高的期望暴击倍率。
function perfectSubs(m: Member, mains: Mains, speedCrit = 0): Values[] {
  const w = planFor(m.id, m.relicRole, '作弊').weights
  const unit = resolve(m),
    crit = unit.crit + reservedCrit(m) + speedCrit,
    cd = unit.cd
  const pair = Math.min(w.crit ?? 0, w.cd ?? 0) >= 7 && Math.max(w.crit ?? 0, w.cd ?? 0) >= 9
  const score = (k: SubKey) =>
    pair && (k === 'crit' || k === 'cd') ? Math.max(w.crit!, w.cd!) : (w[k] ?? 0)
  const other: SubKey[] = [
    'cd',
    'spd',
    'atkPct',
    'hpPct',
    'defPct',
    'break',
    'ehr',
    'res',
    'atk',
    'hp',
    'def',
  ]
  const cap = Math.max(0, (gearCritCap - crit) / maxRoll('crit'))
  type State = { points: number; cd: number; rows: Values[] }
  let dp = new Map<number, State>([[0, { points: 0, cd: 0, rows: [] }]])
  for (const main of mainKeyList(mains)) {
    const ranked = other.filter((k) => k !== main).sort((a, b) => score(b) - score(a))
    const next = new Map<number, State>()
    for (let n = 0; n <= (main === 'crit' || !w.crit ? 0 : 6); n++) {
      const chosen = ranked.slice(0, n ? 3 : 4)
      const values: Values = {}
      let points = 0
      for (const [j, k] of chosen.entries()) {
        const rolls = j === 0 ? 6 - Math.max(0, n - 1) : 1
        values[k] = maxRoll(k) * rolls
        points += score(k) * rolls
      }
      if (n) values.crit = maxRoll('crit') * n
      for (const [count, prev] of dp) {
        const total = count + n
        if (total > Math.floor(cap + 1e-9)) continue
        const add = prev.points + points + n * score('crit'),
          damage = prev.cd + (values.cd ?? 0)
        const last = next.get(total)
        if (!last || add > last.points || (add === last.points && damage > last.cd)) {
          next.set(total, { points: add, cd: damage, rows: prev.rows.concat(values) })
        }
      }
    }
    dp = next
  }
  let best: State | undefined,
    benefit = -1
  for (const [n, x] of dp) {
    const chance = Math.min(100, crit + n * maxRoll('crit'))
    const power = chance * (cd + x.cd)
    if (!best || x.points > best.points || (x.points === best.points && power > benefit)) {
      best = x
      benefit = power
    }
  }
  // 卜者穿戴者可由副词条跨过战前暴击分档。先以实际分配到的速度读取效果，
  // 再把额外暴击列入上限，空出的强化次数仍由同一套权重选择。
  if (!speedCrit && m.set1 === '130' && m.set2 === '130') {
    const spd = best!.rows.reduce((value, row) => value + (row.spd ?? 0), m.spd)
    const bonus = resolve({ ...m, spd }).crit - unit.crit
    if (bonus > 1e-7) return perfectSubs(m, mains, bonus)
  }
  return best!.rows
}

export type RelicPiece = {
  main: MainKey
  value: number
  chance: number
  pool: number
  expected: number
  success: number
  subs: Values
  spend: Spending
}
export function relicKit(
  base: Member,
  grade: BudgetGrade,
  mains: Mains,
  custom?: Budget,
  packed?: Packed,
) {
  const m = mainOnly(base, mains)
  const budget = budgetOf(grade, custom)
  const counts = budget ? poolCounts(mains, budget) : undefined
  const cheat = grade === '作弊'
  const perfect = cheat ? perfectSubs(m, mains) : undefined
  const key = gridKey(base, grade, mains)
  if (!cheat && !packed && (!key || grade === '自定义')) throw Error('自选搭配还没有期望值')
  const snapshot = cheat
    ? undefined
    : (packed ?? expected.rows[address[key!]][grades.indexOf(grade as Grade)])
  const pieces = mainKeyList(mains).map((main, j): RelicPiece => {
    const p = chances(j, main),
      pool = counts?.[j < 4 ? 0 : 1] ?? 0,
      per = p / (j < 4 ? 4 : 2)
    const subs: Values = perfect?.[j] ?? {}
    const spend = snapshot?.spend[j] ?? blankSpend()
    for (const [i, k] of subKeys.entries()) {
      if (snapshot) subs[k] = snapshot.values[j * subKeys.length + i] / tableScale
      m[k] = (m[k] ?? 0) + (subs[k] ?? 0)
    }
    const success = cheat || spend.crafts.some(Boolean) ? 1 : -Math.expm1(pool * Math.log1p(-per))
    return { main, value: mainStats[main], chance: p, pool, expected: pool * per, success, subs, spend }
  })
  m.relicFit = {
    grade,
    mains: [...mains],
    ...(grade === '自定义' ? { budget } : {}),
    ...(packed && !cheat ? { packed } : {}),
  }
  const complete = budget && snapshot ? completion(mains, budget, snapshot.spend) : 1
  return { pieces, member: m, budget, counts, complete }
}
export function savedKit(m: Member) {
  const f = m.relicFit
  if (m.mode !== 'gear' || !f || (!f.packed && f.grade !== '作弊' && !gridKey(m, f.grade, f.mains)))
    return
  const kit = relicKit(m, f.grade, f.mains, f.budget, f.packed)
  // 兼容手改的导入文件。已有数值始终有优先权，不用新表静默覆盖之前保存的装备。
  for (const k of [...subKeys, 'bonus', 'err', 'heal', 'spdPct'] as const)
    if (Math.abs((kit.member[k] ?? 0) - (m[k] ?? 0)) > 1e-7) return
  return kit
}
// 显式选择养成档位才套用光锥；查询、导入、战斗和单独调整遗器不会调用此分支。
export function equipGrade(
  base: Member,
  grade: Grade,
  keepCone = false,
  critCap: number = gearCritCap,
) {
  const prepared = withGradeCone(base, grade, keepCone)
  const { mains } = planFor(base.id, base.relicRole, grade)
  const next = relicKit(prepared, grade, mains).member
  if (mains[0] === 'crit' && resolve(next).crit > critCap + 1e-8) {
    return relicKit(prepared, grade, ['cd', mains[1], mains[2], mains[3]]).member
  }
  return next
}
export function equipRecommended(
  base: Member,
  grade: Grade = defaultGrade,
  keepCone = false,
  critCap: number = gearCritCap,
) {
  const [set1, set2, planar] = roleFor(base.id, base.relicRole).sets
  return equipGrade({ ...base, set1, set2, planar }, grade, keepCone, critCap)
}
// 旧对照显式传入普通星魂，避免重建历史样本时自动抬高基准。
export function newMember(
  id: string,
  grade: Grade = defaultGrade,
  role?: string,
  eidolon = gradeStars(id, grade),
  outfit?: { relicGrade: Grade; paid?: string },
) {
  const base = {
    ...template(id),
    ...(eidolon ? { eidolon } : {}),
    ...(role && role !== 'main' ? { relicRole: role } : {}),
  }
  if (!outfit) return equipRecommended(base, grade)
  // 榜单先按整队档位选光锥，再以实装星魂和光锥判断是否换暴伤衣，只取一次遗器期望。
  const equipped = outfit.paid ? { ...base, cone: outfit.paid, rank: 1 } : withGradeCone(base, grade)
  if (outfit.relicGrade !== grade) equipped.buildGrade = grade
  return equipRecommended(equipped, outfit.relicGrade, true, boardCritCap)
}
// 手选角色定位时换用对应的整套配置，已固定的光锥由 withGradeCone 保留。
export function changeRole(base: Member, key: string): Member {
  const grade = base.relicFit?.grade
  const relic = grade && grade !== '自定义' ? grade : defaultGrade
  const next = { ...base, relicRole: key === 'main' ? undefined : key }
  return equipRecommended(withGradeCone(next, buildGrade(base) ?? relic), relic, true)
}
export function newLineup(): Config {
  const config = defaultConfig()
  return { ...config, team: config.team.map((m) => newMember(m.id)) }
}

// 单独换光锥、调叠影或星魂时，不碰四个普通档的遗器期望。作弊档需重排可用的暴击次数。
export function changeEquipment(base: Member, changes: Partial<Member>): Member {
  const next = { ...base, ...changes }
  const fit = next.relicFit
  if (
    next.mode !== 'gear' ||
    fit?.grade !== '作弊' ||
    !(['cone', 'rank', 'set1', 'set2', 'planar', 'eidolon'] as const).some((k) => next[k] !== base[k])
  )
    return next
  const result = relicKit(next, '作弊', fit.mains).member
  if (fit.manualMains) result.relicFit!.manualMains = true
  return result
}

// 加金可能提前取得原本只在另一档默认提供的专光。只借配装思路，预算列始终从当前遗器档位读取。
// 对应的普通衣与暴伤衣都由既有期望表提供，不能在求解过程中估填副属性。
export function profileGear(m: Member, key: string, profile: Grade, critBody: boolean) {
  const grade = m.relicFit?.grade
  if (m.mode !== 'gear' || !grade || grade === '自定义' || grade === '作弊') return
  const plan = planFor(m.id, key, profile)
  const mains: Mains = [...plan.mains]
  const backup = mains[0] === 'crit' && !critBody
  if (backup) mains[0] = 'cd'
  const name = planAddress(m.id, key, profile) + (backup ? ':cd' : '')
  const packed = expected.rows[address[name]]?.[grades.indexOf(grade)]
  if (!packed) return
  const [set1, set2, planar] = plan.sets
  const base = { ...m, set1, set2, planar, relicRole: key === 'main' ? undefined : key }
  const different = planAddress(m.id, key, grade) !== planAddress(m.id, key, profile)
  const equipped = relicKit(base, grade, mains, undefined, different ? packed : undefined).member
  if (different) equipped.relicFit!.profileGrade = profile
  return equipped
}
