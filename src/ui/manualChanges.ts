import { traceKeys, traceNames, traceLevel } from '../engine/eidolonData'
import { type Config, type Member, character, configSchema, resolve } from '../engine/model'
import { mainEdits, numericEdits, type MemberEdit, type SettingEdit } from '../engine/editKeys'
import { pointLimit } from '../engine/capacity'
import { alignStars, buildGrade, forRelicGrade, gradeStars, gradeLabel } from '../engine/gradeStars'
import { recommendedCone, withGradeCone } from '../engine/conePlans'
import { itemName, relicGradeBase } from '../engine/gearChoices'
import { startingSkills } from '../engine/teamBench'
import { budgetCap, fundedRelicGrade, isPaidCone } from '../engine/teamBudget'
import { techniques } from '../engine/techniques'
import { planFor } from '../engine/relicPlans'
import { type Budget, type Packed, type RelicPlan, statNames, slots } from '../engine/relicTypes'
import {
  budgetOf,
  changeEquipment,
  equipGrade,
  equipRecommended,
  hasRelicPreset,
  relicKit,
} from '../engine/relics'
import { stat, fmt } from './numbers'
import { assumptions, ruleApplies } from '../engine/assumptions'

export type Change = { name: string; old: string; next: string }
export type ChangeGroup = { id?: string; name: string; changes: Change[]; note?: string }
export type CalculateKit = (
  mains: RelicPlan['mains'],
  weights: RelicPlan['weights'],
  budget: Budget,
) => Promise<Packed>
const sideNames = ['上半', '下半', '第三队']
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const withTags = (m: Member, tags: Set<MemberEdit>): Member => {
  const copy = { ...m }
  const grade = buildGrade(m)
  // 分金预设里的个人遗器可能高于整队档。主动降回整队档仍是一次手改。
  const automatic =
    grade &&
    fundedRelicGrade(
      m.id,
      grade,
      tags.has('eidolon') ? undefined : m.eidolon,
      tags.has('cone') ? undefined : m.cone,
    )
  if (!m.relicFit || m.relicFit.grade === '自定义' || m.relicFit.grade === automatic)
    tags.delete('relicGrade')
  // 榜单分配的星魂、付费光锥、库存替补可能偏离单人推荐，空标签表示自动来源。
  const standard = grade && recommendedCone(m.id, grade, m.relicRole)
  if (
    tags.size ||
    (grade &&
      standard &&
      ((!!m.relicFit && m.relicFit.grade !== grade) ||
        standard.cone !== m.cone ||
        standard.rank !== m.rank ||
        gradeStars(m.id, grade) !== (m.eidolon ?? 0)))
  )
    copy.manualFields = [...tags]
  else delete copy.manualFields
  return copy
}
const numeric = (key: MemberEdit): key is (typeof numericEdits)[number] =>
  numericEdits.some((k) => k === key)
const main = (k: MemberEdit): k is (typeof mainEdits)[number] => mainEdits.some((v) => v === k)
function mainKeys(m: Member) {
  const fit = m.relicFit
  if (!fit?.manualMains) return []
  const standard =
    fit.grade === '自定义'
      ? planFor(m.id, m.relicRole, fit.grade).mains
      : equipGrade(m, fit.grade, true).relicFit!.mains
  return mainEdits.filter((_, i) => fit.mains[i] !== standard[i])
}
// 重新指定主属性时，清除上次手选、这次已还原的部位。
export function recordMains(m: Member): Member {
  const tags = new Set(m.manualFields)
  for (const k of mainEdits) tags.delete(k)
  const keys = mainKeys(m)
  for (const k of keys) tags.add(k)
  if (m.relicFit?.manualMains && !keys.length) {
    m = { ...m, relicFit: { ...m.relicFit } }
    delete m.relicFit!.manualMains
  }
  if (m.relicFit?.grade === '自定义') {
    tags.add('budget')
    if (!buildGrade(m)) tags.delete('grade')
  } else tags.delete('budget')
  return withTags(m, tags)
}
function fields(m: Member) {
  const tags = new Set(m.manualFields)
  if (m.training) tags.add('training')
  if (m.eidolonPinned) tags.add('eidolon')
  if (m.conePinned) tags.add('cone')
  const fit = m.relicFit
  if (fit?.grade === '自定义') tags.add('budget')
  if (fit?.manualMains && !mainEdits.some((k) => tags.has(k))) for (const k of mainKeys(m)) tags.add(k)
  return tags
}
function value(m: Member, k: MemberEdit) {
  if (main(k)) return m.relicFit?.mains[mainEdits.indexOf(k)]
  if (k === 'grade') return buildGrade(m)
  if (k === 'relicGrade') return m.relicFit?.grade
  if (k === 'role') return m.relicRole ?? 'main'
  if (k === 'budget') return m.relicFit?.budget
  if (k === 'cone') return [m.cone, m.rank, !!m.conePinned]
  if (k === 'eidolon') return [m.eidolon ?? 0, !!m.eidolonPinned]
  if (k === 'exRank') return !!m.exRank
  if (k === 'panel') return [m.mode, ...numericEdits.map((key) => m[key])]
  return m[k] ?? 0
}

export function recordChoice(old: Member, next: Member, k: 'grade' | 'relicGrade' | 'role') {
  const tags = fields(next)
  if (!equal(value(old, k), value(next, k)) || fields(old).has(k)) tags.add(k)
  if (k === 'grade') {
    tags.delete('relicGrade')
    if (!buildGrade(next)) tags.delete('grade')
  }
  if (next.relicFit?.grade !== '自定义') tags.delete('budget')
  return withTags(next, tags)
}
// 明确编辑只标记改动的字段。星魂或光锥触发的作弊档自动重排不属于手填属性。
export function recordMember(before: Member, next: Member, keys: readonly MemberEdit[]) {
  const tags = fields(before)
  for (const k of keys) {
    if (equal(value(before, k), value(next, k))) continue
    tags.add(k)
    const grade = buildGrade(next)
    if (k === 'training' && !next.training) tags.delete(k)
    if (k === 'eidolon' && !next.eidolonPinned) tags.delete(k)
    if (k === 'cone' && !next.conePinned && grade) {
      const standard = recommendedCone(next.id, grade, next.relicRole)
      if (next.cone === standard.cone && next.rank === standard.rank) tags.delete(k)
    }
    if (k === 'set1' || k === 'set2' || k === 'planar') {
      if (next[k] === planFor(next.id, next.relicRole).sets[k === 'set1' ? 0 : k === 'set2' ? 1 : 2])
        tags.delete(k)
    }
  }
  if (!next.relicFit) {
    for (const k of mainEdits) tags.delete(k)
    tags.delete('budget')
    tags.delete('grade')
  }
  if (next.mode === 'panel' && (keys.includes('panel') || keys.some(numeric))) {
    tags.add('panel')
    for (const k of numericEdits) tags.delete(k)
  }
  return withTags(next, tags)
}

// 只对没有来源标记的旧存档做一次推断。推荐角色、奇缘示例与按档自动分配的差异不作手改。
export function recoverConfig(c: Config): Config {
  const team = c.team.map((m) => {
    if (m.manualFields) return m
    const tags = fields(m)
    if (m.start !== 50) tags.add('start')
    if (m.elation) tags.add('elation')
    if (m.mode === 'panel') tags.add('panel')
    else {
      const fit = m.relicFit
      const build = buildGrade(m)
      if (fit && build) {
        if (fit.grade !== '自定义' && fit.grade !== build) tags.add('relicGrade')
        const cone = recommendedCone(m.id, build, m.relicRole)
        if (m.cone !== cone.cone || m.rank !== cone.rank) tags.add('cone')
        if ((m.eidolon ?? 0) !== gradeStars(m.id, build)) tags.add('eidolon')
      }
      const set = planFor(m.id, m.relicRole).sets
      if (m.set1 !== set[0]) tags.add('set1')
      if (m.set2 !== set[1]) tags.add('set2')
      if (m.planar !== set[2]) tags.add('planar')
      let ref: Member | undefined
      if (fit)
        try {
          ref = relicKit(m, fit.grade, fit.mains, fit.budget, fit.packed).member
        } catch {
          /* 旧表已变，保留手填合计。 */
        }
      for (const k of numericEdits) if (!ref || Math.abs(m[k] - ref[k]) > 1e-7) tags.add(k)
      if (!fit) tags.add('cone')
    }
    return tags.size ? withTags(m, tags) : m
  })
  const result = { ...c, team }
  return c.manualSettings?.includes('techniques') ? techniqueTags(result, techniqueEdits(c)) : result
}

const settings: SettingEdit[] = [
  'seed',
  'sp',
  'threshold',
  'strategy',
  'cycles',
  'techniques',
  'priority',
  'rules',
  'target',
]
const ids = (c: Config) => c.team.map((m) => m.id)
const times = (list: string[], id: string) => list.filter((t) => t === id).length
const uses = (c: Config, id: string) => times(c.encounter?.techniques ?? [], id)
function exclusive(id: string) {
  const kind = techniques[id]?.kind
  return kind === 'attack' || kind === 'field' ? kind : undefined
}
function displaced(c: Config, id: string) {
  const kind = exclusive(id)
  return !!kind && !!c.encounter?.techniques?.some((other) => other !== id && exclusive(other) === kind)
}

// 旧存档只有队级标记。与该队的推荐开场逐人比较，互斥导致的自动取消不算一次手动关闭。
function techniqueEdits(c: Config) {
  if (!c.manualSettings?.includes('techniques') || !c.encounter) return []
  if (!c.manualTechniques && !c.encounter.techniques) return []
  const members = ids(c)
  const defaults = startingSkills(members)
  return members.filter(
    (id) =>
      techniques[id] &&
      (c.manualTechniques
        ? c.manualTechniques.includes(id)
        : uses(c, id) !== times(defaults, id) && !displaced(c, id)),
  )
}

function techniqueTags(c: Config, edited: string[]) {
  const tags = new Set(c.manualSettings)
  const out = { ...c }
  const current = ids(c).filter((id) => edited.includes(id))
  if (current.length && c.encounter) {
    tags.add('techniques')
    out.manualTechniques = current
  } else {
    tags.delete('techniques')
    delete out.manualTechniques
  }
  if (tags.size) out.manualSettings = [...tags]
  else delete out.manualSettings
  return out
}

function mergeTechniques(old: Config, next: Config, changed: string[]) {
  let selected = [...(next.encounter?.techniques ?? [])]
  for (const id of changed) {
    const count = uses(old, id)
    const kind = count ? exclusive(id) : undefined
    selected = selected.filter((other) => other !== id && (!kind || exclusive(other) !== kind))
    selected.push(...Array<string>(count).fill(id))
  }
  return selected
}
function setting(c: Config, key: SettingEdit) {
  if (key === 'formation') return ids(c)
  if (key === 'target') {
    const { techniques, initiator, priority, rules, ...target } = c.encounter ?? {}
    return [
      c.enemyLevel,
      c.enemySpd,
      c.enemyRes,
      c.resistance,
      c.shred,
      c.vulnerability,
      c.broken,
      target,
    ]
  }
  if (key === 'techniques') return c.encounter?.techniques
  if (key === 'priority') return c.encounter?.priority ?? 'auto'
  if (key === 'rules') return c.encounter?.rules ?? {}
  return c[key]
}
export function recordSettings(before: Config, next: Config, keys: SettingEdit[] = settings): Config {
  const tags = new Set(before.manualSettings)
  const sameRoster = ids(next).every((id) => ids(before).includes(id))
  for (const key of keys) {
    if (key === 'techniques' || (key === 'formation' && !sameRoster)) continue
    if (!equal(setting(before, key), setting(next, key))) tags.add(key)
  }
  const out = tags.size ? { ...next, manualSettings: [...tags] } : next
  if (!keys.includes('techniques')) return out
  const edits = new Set(techniqueEdits(before))
  // 换队、换模式和单纯重排均不能把新队的推荐秘技变成玩家手改。
  if (before.encounter && next.encounter && equal(ids(before), ids(next))) {
    const members = ids(next)
    const defaults = startingSkills(members)
    const reset = members.every((id) => uses(next, id) === times(defaults, id))
    for (const id of members) {
      if (!techniques[id] || uses(before, id) === uses(next, id)) continue
      if (reset || displaced(next, id) || (edits.has(id) && uses(next, id) === times(defaults, id)))
        edits.delete(id)
      else edits.add(id)
    }
  }
  return techniqueTags(out, [...edits])
}
const priorityName = {
  auto: '自动',
  low: '优先低生命',
  high: '优先高生命',
  center: '中心',
  weak: '优先弱点',
}
const settingNames: Record<SettingEdit, string> = {
  seed: '随机种子',
  sp: '初始战技点',
  threshold: '伤害目标',
  cycles: '轮数',
  strategy: '策略',
  techniques: '战前秘技',
  priority: '选敌',
  rules: '机制校准',
  target: '敌方设置',
  formation: '队员站位',
}
function describe(c: Config, k: SettingEdit) {
  const e = c.encounter
  switch (k) {
    case 'formation':
      return ids(c)
        .map((id) => character(id).name)
        .join(' / ')
    case 'target':
      return (
        (e?.challenge ?? (e?.moc ? '混沌第 ' + e.moc.floor + ' 层' : e ? '自定义战斗' : '固定单靶')) +
        ' · Lv.' +
        c.enemyLevel +
        (e
          ? ' · ' + fmt(e.waves?.flat().reduce((sum, x) => sum + x.hp, 0) ?? e.hp) + ' 生命'
          : ' · ' + stat(c.enemySpd) + ' 速')
      )
    case 'priority':
      return priorityName[e?.priority ?? 'auto']
    case 'rules':
      return (
        assumptions
          .filter((a) => e?.rules?.[a.key] != null)
          .map((a) => a.title)
          .join('、') || '标准规则'
      )
    case 'techniques':
      return !e?.techniques ? '默认' : e.techniques.map((id) => character(id).name).join('、') || '关闭'
    case 'strategy':
      return c.strategy === 'smart' ? '智能寻优' : '拟合自动'
    case 'seed':
      return String(c.seed)
    default:
      return fmt(c[k])
  }
}
const custom = (c: Config) => !c.encounter?.moc && !c.encounter?.challenge
function retainSetting(
  old: Config,
  next: Config,
  k: Exclude<SettingEdit, 'techniques'>,
): Config | undefined {
  const tags = [...new Set([...(next.manualSettings ?? []), k])]
  const c = { ...next, manualSettings: tags }
  if (k === 'priority' || k === 'rules') {
    if (!c.encounter || !old.encounter) return
    if (
      k === 'rules' &&
      assumptions.some(
        (a) =>
          old.encounter?.rules?.[a.key] !== undefined &&
          !ruleApplies(a, c.team, c.encounter?.challenge),
      )
    )
      return
    c.encounter = { ...c.encounter, [k]: old.encounter[k] }
  } else if (k === 'formation') {
    if (ids(old).some((id) => !ids(c).includes(id))) return
    c.team = ids(old).map((id) => c.team.find((m) => m.id === id)!)
  } else if (k === 'target') {
    if (!custom(old) || !custom(next) || !!old.encounter !== !!next.encounter) return
    // 自定义敌人的标识与波次不同就只备份，不将原关卡的首领或血量套入其他敌人。
    const lineup = (v: Config) =>
      (v.encounter?.waves ?? [v.encounter?.enemies ?? []]).map((w) => w.map((x) => x.enemyId))
    if (!equal(lineup(old), lineup(next))) return
    const { enemyLevel, enemySpd, enemyRes, resistance, shred, vulnerability, broken } = old
    Object.assign(c, { enemyLevel, enemySpd, enemyRes, resistance, shred, vulnerability, broken })
    if (old.encounter)
      c.encounter = {
        ...old.encounter,
        techniques: c.encounter?.techniques,
        priority: c.encounter?.priority,
        rules: c.encounter?.rules,
      }
  } else {
    if (k === 'cycles' && (!custom(next) || old.cycles > 10)) return
    if (k === 'sp' && old.sp > pointLimit(c.team)) return
    Object.assign(c, { [k]: old[k] })
  }
  return c
}

const labels: Record<MemberEdit, string> = {
  ...statNames,
  grade: '个人配装档位',
  relicGrade: '遗器档位',
  role: '角色定位',
  spd: '固定速度',
  spdPct: '速度加成',
  elation: '欢愉度',
  start: '初始能量',
  cone: '光锥与叠影',
  eidolon: '星魂',
  exRank: '奇缘星魂',
  training: '技能等级',
  set1: '隧洞 · 前两件',
  set2: '隧洞 · 后两件',
  planar: '位面饰品',
  panel: '手填面板',
  body: slots[2],
  boots: slots[3],
  sphere: slots[4],
  rope: slots[5],
  budget: '遗器自定义预算',
}
function display(m: Member | undefined, k: MemberEdit) {
  if (!m) return '不在新队伍'
  const f = m.relicFit
  if (k === 'grade') return gradeLabel(buildGrade(m) ?? '手填')
  if (k === 'relicGrade') return gradeLabel(f?.grade ?? '手填')
  if (k === 'role') return planFor(m.id, m.relicRole).title
  if (main(k)) {
    const v = f?.mains[mainEdits.indexOf(k)]
    return v ? statNames[v] + (v.endsWith('Pct') ? '%' : '') : '手填合计'
  }
  if (k === 'budget') {
    const b = f?.budget
    return b
      ? fmt(b.total) +
          ' 件 · 尘脂 ' +
          b.resin +
          ' · 骰子 ' +
          b.dice +
          ' · 密钥 ' +
          b.keys +
          (b.outer ? ' · 隧洞 ' + b.outer : '')
      : gradeLabel(f?.grade ?? '手填合计')
  }
  if (k === 'cone')
    return (m.cone ? itemName(m.cone) + ' · 叠 ' + m.rank : '未装备') + (m.conePinned ? ' · 固定' : '')
  if (k === 'eidolon') return 'E' + (m.eidolon ?? 0) + (m.eidolonPinned ? ' · 固定' : '')
  if (k === 'exRank') return m.exRank ? '开启' : '关闭'
  if (k === 'training')
    return m.training
      ? traceKeys(m.id)
          .map((key) => traceNames[key] + traceLevel(m.id, m.eidolon ?? 0, key, m.training))
          .join(' · ')
      : '满级'
  if (k === 'panel') return m.mode === 'panel' ? '最终属性' : '由装备计算'
  if (k === 'set1' || k === 'set2' || k === 'planar') return itemName(m[k])
  return stat(m[k] ?? 0) + (['atk', 'def', 'hp', 'spd'].includes(k) ? '' : '%')
}
function changesFor(old: Member, next: Member | undefined, keys: MemberEdit[]) {
  const changes: Change[] = []
  for (const k of keys) {
    if (k === 'panel') {
      const proposal = next && next.mode === 'gear' ? resolve(next) : next
      changes.push({ name: labels.panel, old: display(old, k), next: display(next, k) })
      for (const key of numericEdits) {
        if (key.endsWith('Pct') || old[key] === proposal?.[key]) continue
        const name = labels[key].replace('固定', '')
        changes.push({ name, old: display(old, key), next: display(proposal, key) })
      }
    } else changes.push({ name: labels[k], old: display(old, k), next: display(next, k) })
  }
  return changes
}

function activeFields(old: Member, target?: Member) {
  return [...fields(old)].filter(
    (k) =>
      !target || !equal(value(old, k), value(target, k)) || (old.mode !== target.mode && numeric(k)),
  )
}
function cleanFields(old: Member, target: Member, changed: MemberEdit[]) {
  const keys = fields(target)
  // 展开旧成员生成的自动方案会继承旧标签，只有仍保留原值的手改才沿用。
  if (target.manualFields === old.manualFields) for (const k of changed) keys.delete(k)
  for (const k of fields(old)) if (!changed.includes(k)) keys.add(k)
  return withTags(target, keys)
}
async function retainMember(old: Member, next: Member, compute: CalculateKit) {
  const tags = fields(old)
  const numbers = [...tags].filter(numeric)
  if (
    tags.has('panel') ||
    (old.mode !== next.mode &&
      (numbers.length ||
        mainEdits.some((k) => tags.has(k)) ||
        tags.has('budget') ||
        tags.has('relicGrade')))
  ) {
    return {
      ...old,
      ...(!tags.has('eidolon') && { eidolon: next.eidolon, eidolonPinned: next.eidolonPinned }),
      ...(!tags.has('exRank') && { exRank: next.exRank }),
      ...(!tags.has('start') && { start: next.start }),
    }
  }
  const patch: Partial<Member> = {}
  for (const k of tags) {
    if (k === 'cone')
      Object.assign(patch, { cone: old.cone, rank: old.rank, conePinned: old.conePinned })
    if (k === 'eidolon')
      Object.assign(patch, { eidolon: old.eidolon, eidolonPinned: old.eidolonPinned })
    if (['training', 'exRank', 'set1', 'set2', 'planar', 'start', 'elation'].includes(k))
      Object.assign(patch, { [k]: old[k as keyof Member] })
  }
  const role = tags.has('role') ? old.relicRole : next.relicRole
  const build = tags.has('grade') ? buildGrade(old) : buildGrade(next)
  const relic = tags.has('relicGrade')
    ? old.relicFit?.grade
    : tags.has('grade')
      ? build
      : next.relicFit?.grade
  const regear = role !== next.relicRole || build !== buildGrade(next)
  let prepared: Member = { ...next, relicRole: role }
  if (regear && build) {
    if (tags.has('grade')) prepared = alignStars(prepared, build)
    // 保留旧定位只换遗器方案，不能连带丢掉新队按整队预算买下的付费光锥。
    const paid = !tags.has('grade') && budgetCap(build) !== undefined && isPaidCone(next.cone)
    prepared = withGradeCone(prepared, build, paid)
    if (relic && relic !== '自定义') {
      prepared = equipRecommended(prepared, relic, true)
      if (build !== relic) prepared.buildGrade = build
      else delete prepared.buildGrade
    }
  } else if (relic && relic !== '自定义' && relic !== next.relicFit?.grade) {
    // 仅迁移遗器时，新队里的光锥、叠影、星魂、套装和站位照常生效。
    prepared = relicGradeBase(prepared, relic)
  }
  let out = changeEquipment(prepared, patch)
  const mains = mainEdits.some((k) => tags.has(k))
  const rerollBudget = regear && relic === '自定义' && out.relicFit?.budget
  if ((tags.has('budget') || mains || rerollBudget) && old.relicFit) {
    const grade = tags.has('budget') ? '自定义' : (out.relicFit?.grade ?? old.relicFit.grade)
    const plan = planFor(out.id, out.relicRole, grade)
    const pick: RelicPlan['mains'] = [
      ...(rerollBudget ? plan.mains : (out.relicFit?.mains ?? plan.mains)),
    ]
    mainEdits.forEach((k, j) => {
      if (tags.has(k)) pick[j] = old.relicFit!.mains[j]
    })
    const budget = budgetOf(grade, tags.has('budget') ? old.relicFit.budget : out.relicFit?.budget)
    let packed: Packed | undefined
    if (
      grade === old.relicFit.grade &&
      old.relicRole === out.relicRole &&
      equal(old.relicFit.mains, pick) &&
      equal(old.relicFit.budget, grade === '自定义' ? budget : undefined)
    )
      packed = old.relicFit.packed
    if (budget && !packed && !hasRelicPreset(out, grade, pick))
      packed = await compute(pick, plan.weights, budget)
    out = relicKit(
      forRelicGrade(out, grade),
      grade,
      pick,
      grade === '自定义' ? budget : undefined,
      packed,
    ).member
    if (mains) out.relicFit!.manualMains = true
  }
  for (const k of numbers) out[k] = old[k]
  if (numbers.length) out.relicFit = undefined
  return withTags(out, new Set([...fields(next), ...tags]))
}

export function reviewSwitch(before: Config[], after: Config[]) {
  const groups: ChangeGroup[] = []
  const backups = new Set<number>()
  const patches: { old: Member; target: number }[] = []
  const replace = after.map((c) => ({ ...c, team: [...c.team] }))
  const keep = after.map((c) => ({ ...c, team: [...c.team] }))
  for (const [index, c] of before.entries()) {
    const side = before.length > 1 ? sideNames[index] + ' · ' : ''
    for (const old of c.team) {
      if (!fields(old).size) continue
      // 精确角色形态优先，不把同一身份的不同命途互相迁移。
      const target = after.findIndex((x) => ids(x).includes(old.id))
      const pos = target < 0 ? -1 : ids(after[target]).indexOf(old.id)
      const next = after[target]?.team[pos]
      const changed = activeFields(old, next)
      if (next) {
        const clean = cleanFields(old, next, changed)
        replace[target].team[pos] = clean
        keep[target].team[pos] = clean
        if (changed.length) patches.push({ old, target })
      } else backups.add(index)
      if (changed.length)
        groups.push({
          id: old.id,
          name: side + character(old.id).name,
          changes: changesFor(old, next, changed),
          note: !next
            ? '未入队，保留时备份原方案'
            : fields(old).has('panel') || old.mode !== next.mode
              ? '保留时沿用原录入模式与面板'
              : changed.some(numeric)
                ? '保留后以手填合计为准，其他属性按新方案更新'
                : undefined,
        })
    }
    const choices: Change[] = []
    const next = after[index]
    let skipped = false
    const shared = new Set(next?.manualSettings)
    for (const key of c.manualSettings ?? []) {
      if (key === 'techniques') continue
      if (next && equal(setting(c, key), setting(next, key))) {
        shared.add(key)
        continue
      }
      if (next?.manualSettings === c.manualSettings) shared.delete(key)
    }
    if (next && c.manualSettings?.length) {
      replace[index].manualSettings = keep[index].manualSettings = shared.size ? [...shared] : undefined
    }
    for (const key of c.manualSettings ?? []) {
      if (key === 'techniques' || (next && equal(setting(c, key), setting(next, key)))) continue
      const merged = keep[index] && retainSetting(c, keep[index], key)
      if (merged) keep[index] = merged
      else {
        skipped = true
        backups.add(index)
      }
      choices.push({
        name: settingNames[key],
        old: describe(c, key),
        next: (next ? describe(next, key) : '未启用') + (!merged ? ' · 仅备份' : ''),
      })
    }
    if (next && c.manualSettings?.includes('techniques')) {
      const carry = techniqueEdits(c).filter((id) => next.encounter && ids(next).includes(id))
      const changed = carry.filter((id) => uses(c, id) !== uses(next, id))
      const retained = carry.filter((id) => !changed.includes(id))
      const incoming =
        next.manualSettings === c.manualSettings ||
        (c.manualTechniques && c.manualTechniques === next.manualTechniques)
          ? []
          : techniqueEdits(next)
      replace[index] = techniqueTags(replace[index], [...incoming, ...retained])
      const result = keep[index]
      if (changed.length && result.encounter) {
        result.encounter = { ...result.encounter, techniques: mergeTechniques(c, result, changed) }
        for (const id of changed) {
          const describeCount = (n: number) => (n ? '开启 ×' + n : '关闭')
          choices.push({
            name: '战前秘技 · ' + character(id).name,
            old: describeCount(uses(c, id)),
            next: describeCount(uses(next, id)),
          })
        }
      }
      keep[index] = techniqueTags(result, [
        ...incoming.filter((id) => uses(result, id) === uses(next, id)),
        ...carry,
      ])
    }
    if (choices.length)
      groups.push({
        name: side + '队伍与战斗',
        changes: choices,
        note: skipped ? '标记为仅备份的项目不套入新关卡' : undefined,
      })
  }
  return {
    groups,
    backups: [...backups].map((i) => before[i]),
    replace,
    async keep(compute: CalculateKit) {
      const result = keep.map((c) => ({ ...c, team: [...c.team] }))
      for (const patch of patches) {
        const c = result[patch.target]
        // 站位也可能被保留，在应用队员字段时再次按角色定位。
        const j = c.team.findIndex((m) => m.id === patch.old.id)
        c.team[j] = await retainMember(patch.old, c.team[j], compute)
      }
      for (const c of result) {
        c.sp = Math.min(c.sp, pointLimit(c.team))
        if (!configSchema.safeParse(c).success)
          throw Error('合并后的配置与新关卡不兼容，原配置未改动。可取消后保存原方案。')
      }
      return result
    },
  }
}
