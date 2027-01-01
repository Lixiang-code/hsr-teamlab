import { warehouseSchema } from './warehouse'
import { tacticSchema } from './tactic'
import { duplicateCones } from './coneTypes'
import { memberEdits, settingEdits } from './editKeys'
import { exRanks } from './exRank'
import { challengeCycles, getStage, matchesStage } from './stages'
import { matchesOldTarget } from './neutralMigration'
import { pointLimit } from '../engine/capacity'
import { mocSeasonIds, mocEffects, mocSeasons } from './moc'
import { bossCatalog } from './bossCatalog'
import { rulesSchema } from './assumptions'
import { enemyCatalog } from './enemyCatalog'
import { mainMultiplier, skillLevel, traceKeys, type Trace } from './eidolonData'
import { validEntry } from './opening'
import { techniques } from './techniques'
import { z } from './schema'
import { traces } from './traces'
import { rolePlans } from './relicPlans'
import {
  grades,
  mainStats,
  mainChances,
  checkBudget,
  tableScale,
  maxBudget,
  minBudget,
  type MainKey,
} from './relicTypes'
import raw from './catalog.json'
import { profiles } from './profiles'
import { baseSpeedBonus, equipmentEffects, applies, type Effect } from './equipment'

export const version = '0.30.0'
export const catalog = raw
export function identity(id: string) {
  return id.startsWith('80') ? 'trailblazer' : id === '1224' ? '1001' : id
}
export const chars = raw.characters.filter((c) => /^[1234]\./.test(c.release))
export const cones = raw.cones.filter((c) => /^[1234]\./.test(c.release))
export const sets = raw.sets.filter((c) => /^[1234]\./.test(c.release))
export function character(id: string) {
  return chars.find((x) => x.id === id)!
}
const num = (min: number, max: number) => z.number().min(min).max(max)
const int = (min: number, max: number) => num(min, max).int()
const eq = (kind: string) =>
  z.string().refine((v) => !v || sets.some((x) => x.id === v && x.kind === kind))
const id = z.string().refine((id) => !!character(id) && Object.hasOwn(profiles, id))
const mainKey = z.enum(Object.keys(mainStats) as MainKey[])
const relicFitSchema = z
  .strictObject({
    grade: z.enum([...grades, '自定义']),
    manualMains: z.boolean().optional(),
    profileGrade: z.enum(grades).optional(),
    budget: z
      .strictObject({
        total: int(minBudget, maxBudget),
        resin: int(0, 200),
        dice: int(0, 60),
        keys: int(0, 60),
        outer: int(4, maxBudget - 2).optional(),
      })
      .refine(checkBudget)
      .optional(),
    packed: z
      .strictObject({
        values: z.array(int(0, tableScale * 300)).length(72),
        spend: z
          .array(
            z.strictObject({
              crafts: z.array(int(0, 200)).length(3),
              dice: int(0, 60),
              keys: int(0, 60),
            }),
          )
          .length(6),
      })
      .optional(),
    mains: z
      .tuple([mainKey, mainKey, mainKey, mainKey])
      .refine((a) => a.every((v, j) => Object.hasOwn(mainChances[j + 2], v)), '主属性与部位不匹配'),
  })
  .refine(
    (r) =>
      r.grade === '自定义' ? !!r.budget && !!r.packed : !r.budget && (r.grade !== '作弊' || !r.packed),
    '遗器预算与档位不匹配',
  )
  .refine(
    (r) => !r.profileGrade || (!!r.packed && r.grade !== '自定义' && r.grade !== '作弊'),
    '跨档配装须保存本档的词条期望',
  )
export const memberSchema = z
  .strictObject({
    id,
    manualFields: z.array(z.enum(memberEdits)).max(memberEdits.length).optional(),
    eidolon: int(0, 6).optional(),
    training: z
      .strictObject({
        basic: int(1, 6).optional(),
        skill: int(1, 10).optional(),
        ult: int(1, 10).optional(),
        talent: int(1, 10).optional(),
        memoSkill: int(1, 6).optional(),
        memoTalent: int(1, 6).optional(),
        elation: int(1, 10).optional(),
      })
      .optional(),
    exRank: z.boolean().optional(),
    mode: z.enum(['panel', 'gear']),
    relicFit: relicFitSchema.optional(),
    buildGrade: z.enum(grades).optional(),
    conePinned: z.boolean().optional(),
    eidolonPinned: z.boolean().optional(),
    relicRole: z.string().min(1).max(48).optional(),
    cone: z.string().refine((x) => !x || cones.some((c) => x === c.id)),
    rank: int(1, 5),
    set1: eq('cavern'),
    set2: eq('cavern'),
    planar: eq('planar'),
    spd: num(0, 400),
    atk: num(0, 30000),
    hp: num(0, 50000),
    def: num(0, 20000),
    crit: num(0, 200),
    cd: num(0, 600),
    bonus: num(0, 500),
    elation: num(0, 1000).optional(),
    err: num(0, 200),
    ehr: num(0, 300),
    res: num(0, 300),
    atkPct: num(0, 500),
    defPct: num(0, 500),
    hpPct: num(0, 500),
    spdPct: num(0, 200),
    start: num(0, 100),
    break: num(0, 600).default(0),
    heal: num(0, 200).default(0),
  })
  .refine(
    (v) =>
      v.relicRole == null ||
      (Object.hasOwn(rolePlans, v.id) && rolePlans[v.id].some((p) => p.key === v.relicRole)),
    '配装定位与角色不匹配',
  )
  .refine(
    (v) => !v.training || Object.keys(v.training).every((k) => traceKeys(v.id).includes(k as Trace)),
    '技能与角色不匹配',
  )
  .refine((v) => !v.exRank || Object.hasOwn(exRanks, v.id), '该角色未开放奇缘星魂')
  .refine((v) => v.mode === 'gear' || (v.spd >= 1 && v.atk >= 1 && v.hp >= 1 && v.err >= 1))
const weaknesses = z
  .array(z.enum(['物理', '冰', '雷', '火', '量子', '虚数', '风']))
  .max(7)
  .refine((v) => new Set(v).size === v.length)
export const enemySchema = z
  .strictObject({
    enemyId: z
      .string()
      .min(1)
      .max(40)
      .refine((k) => Object.hasOwn(enemyCatalog, k))
      .optional(),
    pollution: int(1, 4).optional(),
    support4: z
      .strictObject({
        first: num(0, 10000).optional(),
        interval: num(0, 10000).optional(),
        initial: num(0, 100).optional(),
        damage: num(0, 1e8).optional(),
        basic: num(0, 1e8).optional(),
        shots: int(0, 10).optional(),
        ttl: num(1, 10000).optional(),
      })
      .optional(),
    autoId: z.string().min(1).max(40).optional(),
    phases: int(1, 5).optional(),
    variant: z.enum(['spiderRam', 'armWait', 'deerRebirth']).optional(),
    phase2Speed: num(1, 500).optional(),
    rainbow: z
      .strictObject({
        initial: num(0, 200).optional(),
        action: num(0, 200).optional(),
        loss: num(0, 200).optional(),
        heal: num(0, 10000000).optional(),
        maxHP: num(0, 1000000).optional(),
        regen: num(0, 10000000).optional(),
      })
      .optional(),
    ironAid: z
      .strictObject({
        first: num(0, 10000).optional(),
        interval: num(1, 10000).optional(),
        single: num(0, 1e8).optional(),
        all: num(0, 1e8).optional(),
      })
      .optional(),
    wolfTiming: z
      .strictObject({ first: num(0, 10000), interval: num(1, 10000), delay: num(0, 10000) })
      .optional(),
    shadowTiming: z.strictObject({ first: num(0, 10000), interval: num(1, 10000) }).optional(),
    cocoliaVariant: z.enum(['1005010', '1005012']).optional(),
    engineRecoveryWeaknesses: z
      .array(weaknesses.refine((x) => x.length > 0))
      .min(1)
      .max(20)
      .optional(),
    phaseHP: z.array(int(1, 1000000000)).min(1).max(5).optional(),
    controlRes: num(0, 100).optional(),
    hp: int(1, 1000000000),
    toughness: num(1, 1000),
    spd: num(1, 500),
    weaknesses,
    rawDamage: num(0, 100000),
    rank: z.enum(['elite', 'normal']).optional(),
    resistance: num(-50, 90).optional(),
    effectRes: num(0, 100).optional(),
  })
  .refine((x): boolean => {
    const id = x.enemyId ?? ''
    if (x.support4) {
      if (!['8015030', '5035012', '5014020', '5034010'].includes(id)) return false
      if ((x.support4.initial != null || x.support4.shots != null) && id !== '5035012') return false
      if (x.support4.interval && x.support4.interval < 1) return false
      if ((id === '5014020' || id === '5034010') && x.support4.interval === 0) return false
      if (
        (x.support4.basic != null && id !== '5014020') ||
        (x.support4.ttl != null && id !== '5034010')
      )
        return false
    }
    if (x.rainbow && id !== '4015011') return false
    if (x.ironAid && id !== '4035010') return false
    if (x.wolfTiming && id !== '2034010') return false
    if (x.shadowTiming && id !== '2035010') return false
    if (x.engineRecoveryWeaknesses && id !== '8015010' && id !== '8013141') return false
    if ((x.cocoliaVariant || x.phase2Speed != null) && id !== '1005010') return false
    if (x.variant === 'spiderRam') return id === '1013010' || id === '1012021'
    if (x.variant === 'armWait') return id === '1014010' || id === '1012040'
    if (x.variant === 'deerRebirth') return id === '2024010' && (x.phases ?? x.phaseHP?.length) === 1
    return true
  }, '变体参数与敌人模板或阶段不匹配')
  .refine((x): boolean => {
    if (!x.phases && !x.phaseHP) return true
    const p = x.enemyId ? bossCatalog[x.enemyId] : undefined
    if (!p?.boss) return false
    const stages = x.phases ?? x.phaseHP!.length
    return stages <= p.phases && (!x.phaseHP || stages === x.phaseHP.length)
  }, '仅首领可指定阶段，血条数量须与阶段一致且不超过模板阶段数')
export type EnemySpec = z.infer<typeof enemySchema>
const encounterSchema = z
  .strictObject({
    hp: int(1000, 100000000),
    targets: int(1, 6).optional(),
    challenge: z.string().min(1).max(60).optional(),
    challengeChoice: z.string().min(1).max(40).optional(),
    enemies: z.array(enemySchema).min(2).max(5).optional(),
    rules: rulesSchema.optional(),
    waves: z.array(z.array(enemySchema).min(1).max(5)).min(1).max(5).optional(),
    moc: z
      .strictObject({
        season: z.enum(mocSeasonIds),
        separate: z.boolean().optional(),
        floor: int(1, 12),
        side: z.enum(['upper', 'lower', 'third']),
        effect: z.enum(mocEffects),
        pct: num(0, 100).optional(),
        elitePct: num(0, 100).optional(),
        fixed: num(0, 100000000).optional(),
        enabled: z.boolean().optional(),
      })
      .optional(),
    waveRule: z.enum(['memory', 'continuous']).optional(),
    priority: z.enum(['auto', 'center', 'low', 'high', 'weak']).optional(),
    initiator: id.optional(),
    techniques: z.array(id).max(6).optional(),
    elemental: z
      .partialRecord(z.enum(['火', '冰', '风', '物理', '雷', '量子', '虚数']), num(-50, 90))
      .optional(),
    controlRes: num(0, 100).optional(),
    modifiers: z
      .strictObject({ enemyDef: num(0, 100), slow: num(0, 100), slowChance: num(0, 100) })
      .optional(),
    toughness: num(10, 1000),
    weaknesses: z
      .array(z.enum(['物理', '冰', '雷', '火', '量子', '虚数', '风']))
      .max(7)
      .refine((v) => new Set(v).size === v.length),
    rawDamage: num(0, 100000),
    hitEnergy: num(0, 100),
  })
  .refine(
    (v) => !v.waves || (!v.enemies && (v.targets ?? 1) === 1),
    '波次配置与旧版单波列表或连续补位互斥',
  )
  .refine((v) => !v.enemies || (v.targets ?? 1) === 1, '同时在场与连续补位不能同时开启')
export type Encounter = z.infer<typeof encounterSchema>
export function defaultEncounter(): Encounter {
  return { hp: 220000, toughness: 90, weaknesses: ['风', '雷'], rawDamage: 3400, hitEnergy: 10 }
}
export const configSchema = z
  .strictObject({
    tactic: tacticSchema.optional(),
    warehouse: warehouseSchema.optional(),
    manualSettings: z.array(z.enum(settingEdits)).max(settingEdits.length).optional(),
    manualTechniques: z.array(id).max(4).optional(),
    encounter: encounterSchema.optional(),
    team: z
      .array(memberSchema)
      .length(4)
      .refine((list) => new Set(list.map((x) => identity(x.id))).size === 4),
    cycles: int(1, 45),
    sp: int(0, 16),
    enemyLevel: int(1, 120),
    enemySpd: num(1, 500),
    enemyRes: num(0, 100),
    resistance: num(-50, 90),
    shred: num(0, 100),
    vulnerability: num(0, 200),
    broken: z.boolean(),
    strategy: z.enum(['auto', 'smart']),
    seed: int(0, 4294967295),
    samples: int(1, 10000),
    threshold: num(1, 1e9),
  })
  .transform((c) => {
    const f = c.encounter
    const s = getStage(f?.challenge)
    if (!s || !f || !matchesOldTarget(s, c.enemyLevel, c.cycles, f.waves)) return c
    return {
      ...c,
      enemyLevel: s.level,
      cycles: challengeCycles(s.limit),
      encounter: { ...f, waves: structuredClone(s.waves) },
    }
  })
  .refine((c) => {
    if (c.sp > pointLimit(c.team)) return false
    const ids = c.encounter?.techniques ?? []
    const f = c.encounter
    if (
      f?.initiator &&
      !validEntry(
        c.team.map((m) => m.id),
        { initiator: f.initiator, techniques: ids },
      )
    )
      return false
    if (f?.challenge) {
      const stage = getStage(f.challenge)
      if (
        !stage ||
        f.moc ||
        f.enemies ||
        f.waveRule !== 'continuous' ||
        !matchesStage(stage, c.enemyLevel, c.cycles, f.waves)
      )
        return false
      if (f.challengeChoice && !stage.choices?.some((k) => k.key === f.challengeChoice)) return false
    } else if (f?.challengeChoice || (c.cycles > 10 && !f?.moc)) return false
    if (c.encounter?.moc) {
      const tag = c.encounter.moc,
        m = mocSeasons.find((x) => x.id === tag.season)
      if ((tag.side === 'third' || c.cycles > 40) && !m?.floors[tag.floor - 1]?.third) return false
      if (!m || !m.floors[tag.floor - 1] || !c.encounter.waves?.length || m.turbulence !== tag.effect)
        return false
    }
    if (
      !c.encounter?.challenge &&
      c.enemyLevel > 100 &&
      (c.encounter?.waves?.flat().some((x) => x.enemyId) ||
        c.encounter?.enemies?.some((x) => x.enemyId))
    )
      return false
    const unique = ids.filter((id) => id !== '1202')
    if (
      ids.length - unique.length > 3 ||
      new Set(unique).size !== unique.length ||
      ids.some((id) => !c.team.some((u) => u.id === id))
    )
      return false
    return ['attack', 'field'].every((k) => ids.filter((id) => techniques[id]?.kind === k).length <= 1)
  }, '只允许队内成员的秘技，领域和先手各至多一项，仅停云可重复至三次')
export type Member = z.infer<typeof memberSchema>
export type Config = z.infer<typeof configSchema>
export const scanSchema = z
  // 手填面板可为 1–400，装备模式还含基础速度、固定光锥与百分比加成。
  .strictObject({ slot: int(0, 3), min: num(1, 1000), max: num(1, 1000), step: num(0.05, 20) })
  .refine((v) => v.max > v.min && (v.max - v.min) / v.step <= 250.000001)
export type Scan = z.infer<typeof scanSchema>
export const pairSchema = z
  .strictObject({
    x: int(0, 3),
    y: int(0, 3),
    step: num(0.05, 10),
    radius: int(2, 4),
  })
  .refine((p) => p.x !== p.y)
export type Pair = z.infer<typeof pairSchema>
// 旧版草稿允许先载入后换装，发起推演时检查单份光锥的实际占用。
export const draftQuerySchema = z
  .strictObject({
    config: configSchema,
    scan: scanSchema.optional(),
    pair: pairSchema.optional(),
    baseline: configSchema.optional(),
    hall: z
      .strictObject({
        season: z.enum(mocSeasonIds),
        separate: z.boolean().optional(),
        floor: int(1, 12),
        lower: configSchema,
        third: configSchema.optional(),
        enabled: z.boolean().optional(),
        pct: num(0, 100).optional(),
        elitePct: num(0, 100).optional(),
        fixed: num(0, 100000000).optional(),
      })
      .optional(),
  })
  .refine((v) => [v.scan, v.pair, v.baseline, v.hall].filter(Boolean).length <= 1)
  .refine(
    (v) =>
      !v.hall ||
      mocSeasons.some(
        (m) => m.id === v.hall!.season && m.floors.some((f) => f.floor === v.hall!.floor),
      ),
    '该期不存在所选层数',
  )
  .refine(
    (v) =>
      !v.hall || new Set(v.config.team.concat(v.hall.lower.team).map((t) => identity(t.id))).size === 8,
    '上下半不能使用相同角色',
  )
  .refine(
    (v) =>
      !v.hall?.third ||
      !!mocSeasons.find((m) => m.id === v.hall!.season)?.floors[v.hall.floor - 1]?.third,
    '本关不开放星启模式',
  )
  .refine(
    (v) =>
      !v.hall?.third ||
      new Set([...v.config.team, ...v.hall.lower.team, ...v.hall.third.team].map((t) => identity(t.id)))
        .size === 12,
    '星启三队不能使用相同角色',
  )
export const querySchema = draftQuerySchema
  .refine(
    (q) =>
      !duplicateCones([...q.config.team, ...(q.hall?.lower.team ?? []), ...(q.hall?.third?.team ?? [])])
        .length,
    '单份光锥重复使用，请在配装页调整。',
  )
  .refine(
    (q) => !q.baseline || !duplicateCones(q.baseline.team).length,
    '基准方案中重复使用了单份光锥。',
  )
export type Query = z.infer<typeof querySchema>
export const elements: Record<string, string> = {
  物理: 'Physical',
  冰: 'Ice',
  雷: 'Thunder',
  火: 'Fire',
  量子: 'Quantum',
  虚数: 'Imaginary',
  风: 'Wind',
}
// 旧方案、研究案例和手填面板共用的空白模板。实际新增队员由 relics.ts 装配推荐遗器。
export function template(id: string, spd?: number): Member {
  const c = character(id),
    fast = profiles[id]?.role === '输出'
  return {
    id,
    mode: 'panel',
    cone: cones.find((x) => x.path === c.path && x.rarity === 4)?.id ?? '',
    rank: 1,
    set1: '',
    set2: '',
    planar: '',
    spd: spd ?? c.spd,
    atk: fast ? 2850 : 1800,
    hp: fast ? 3200 : 4200,
    def: 1000,
    crit: fast ? 70 : 10,
    cd: fast ? 140 : 60,
    bonus: fast ? 38.88 : 0,
    err: fast ? 100 : 119.44,
    ehr: 0,
    res: 0,
    atkPct: 0,
    hpPct: 0,
    defPct: 0,
    spdPct: 0,
    start: 50,
    break: 0,
    heal: id === '1105' ? 10 : 0,
  }
}
export function defaultConfig(): Config {
  return {
    team: [
      template('1002', 135),
      { ...template('1101', 134), cd: 165 },
      { ...template('1202', 158), atk: 2450 },
      template('1105', 142),
    ],
    cycles: 3,
    sp: 3,
    enemyLevel: 90,
    enemySpd: 100,
    enemyRes: 0,
    resistance: 0,
    shred: 0,
    vulnerability: 0,
    broken: false,
    strategy: 'smart',
    samples: 1000,
    seed: 2026,
    threshold: 210000,
  }
}
export function displayEffects(m: Member) {
  const c = character(m.id),
    cone = cones.find((x) => x.id === m.cone)
  const pair = m.set1 === m.set2
  const source: [string, number][] = [
    [m.cone, 0],
    [m.set1, pair ? 4 : 2],
    [pair ? '' : m.set2, 2],
    [m.planar, 2],
  ]
  return source.flatMap(([id, k]) =>
    id
      ? equipmentEffects(id, m.rank, k).map((effect) => ({
          ...effect,
          from: id,
          disabled: !!(
            (id === m.cone && cone?.path !== c.path) ||
            (effect.element && effect.element !== elements[c.element]) ||
            effect.stat === 'note'
          ),
        }))
      : [],
  )
}
function leveledProfile(m: Member) {
  const id = m.id,
    e = m.eidolon ?? 0,
    base = profiles[id]
  if (e < 3 && !m.training) return base
  const p = { ...base }
  for (const skill of ['basic', 'skill', 'ult'] as const) {
    if (m.training?.[skill] == null && skillLevel(id, e, skill) < (skill === 'basic' ? 7 : 12)) continue
    const hp = `${skill}Hp` as const
    if (base[hp]) p[hp] = mainMultiplier(id, e, skill, false, m.training)
    else if (base[skill]) p[skill] = mainMultiplier(id, e, skill, false, m.training)
  }
  return p
}
export function resolve(m: Member) {
  const rawCharacter = character(m.id),
    p = leveledProfile(m),
    cone = cones.find((x) => x.id === m.cone)
  const extraSpeed =
    m.mode === 'gear' && cone?.path === rawCharacter.path ? baseSpeedBonus(cone.id, m.rank) : 0
  const c = extraSpeed ? { ...rawCharacter, spd: rawCharacter.spd + extraSpeed } : rawCharacter
  const baseAtk = c.atk + (cone?.atk || 0)
  const effects = m.mode === 'gear' ? displayEffects(m) : []
  const used = new Set<number>()
  const sums: Partial<Record<Effect['stat'], number>> = m.mode === 'gear' ? { ...traces[m.id] } : {}
  const get = (key: Effect['stat']) => sums[key] ?? 0
  function compute() {
    return m.mode === 'panel'
      ? { ...m }
      : {
          ...m,
          spd: c.spd * (1 + (m.spdPct + get('spdPct')) / 100) + m.spd + (traces[m.id]?.spd ?? 0),
          atk: baseAtk * (1 + (m.atkPct + get('atkPct')) / 100) + m.atk,
          hp: (c.hp + (cone?.hp ?? 0)) * (1 + (m.hpPct + get('hpPct')) / 100) + m.hp,
          break: m.break + get('break'),
          heal: m.heal + get('heal') + (m.id === '1105' ? 10 : 0),
          def: (c.def + (cone?.def ?? 0)) * (1 + (m.defPct + get('defPct')) / 100) + m.def,
          crit: 5 + m.crit + get('crit'),
          cd: 50 + m.cd + get('cd'),
          err: 100 + m.err + get('err'),
          bonus: m.bonus + get('bonus'),
          elation: (m.elation ?? 0) + get('elation'),
          res: m.res + get('res'),
          ehr: m.ehr + get('ehr'),
        }
  }
  // 先汇总无条件词条，再按面板检查一次性门槛，避免装备排列影响结果。
  for (let pass = 0; pass < 3; pass++) {
    const state = compute()
    effects.forEach((e, i) => {
      const always =
        (e.from === '21003' && e.stat === 'crit') ||
        (e.from === '23000' && e.stat === 'atkPct') ||
        e.from === '21024'
      if (used.has(i) || e.disabled || (!always && e.when && (pass === 0 || !applies(e.when, state))))
        return
      sums[e.stat] = get(e.stat) + e.value
      used.add(i)
    })
  }
  const s = compute()
  const passive = m.mode === 'gear' && cone?.path === c.path ? cone.id : ''
  // 静态单体靶的敌人数量固定，能量上限取当前角色形态。
  for (const [i, e] of effects.entries()) {
    if (e.disabled || used.has(i)) continue
    if (e.from === '303' && e.stat === 'atkPct')
      s.atk += (baseAtk * Math.min(s.ehr * e.value, 25)) / 100
    else if (passive === '21034' && e.from === passive && e.stat === 'bonus')
      s.bonus += e.value * Math.min(160, c.maxEnergy ?? 0)
    else if (passive === '23018' && e.from === passive && e.stat === 'ultBonus')
      sums.ultBonus = get('ultBonus') + e.value * Math.min(180, c.maxEnergy ?? 0)
    else continue
    used.add(i)
  }
  return {
    ...s,
    c,
    p,
    passive,
    skillBoost: false,
    baseAtk,
    baseDef: c.def + (cone?.def ?? 0),
    baseHp: c.hp + (cone?.hp ?? 0),
    cap: p.ultCost ?? c.maxEnergy ?? 0,
    advance: get('advance'),
    ignore: get('ignore'),
    basicBonus: get('basicBonus'),
    skillBonus: get('skillBonus'),
    ultBonus: get('ultBonus'),
    followBonus: get('followBonus'),
    effects: effects.map((e, i) => ({ ...e, on: used.has(i) })),
  }
}
export type Unit = ReturnType<typeof resolve>
