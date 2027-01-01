import { beginWarehouse, markWarehouse, warehouse } from './warehouse'
import { TacticBattle, type TacticTrace } from './tacticBattle'
import { setEntry } from './opening'
import { tacticMatches } from './tactic'
import type { RoleMeter } from './roleMeter'
import type { OrderTrace } from './orderTrace'
import { damageTagKeys, emptyDamageTags, hitTags, tag, type DamageTags } from './damageTags'
import { favorableProc, outlook } from './optimistic'
import { bossState, pendingBoss, type BossProgress } from './battleProgress'
import { ExRankState } from './exRank'
import { elationBase, pureFictionElation } from './elation'
import { assistancePF, PureFiction, pfStage } from './challengePF'
import { peakSpeed } from './peakRules'
import { kingRounds } from './challengeKing'
import {
  assistanceAs,
  asDamageTaken,
  asBreakEffects,
  asResistance,
  asCanSummon,
  asAxiomEffects,
} from './challengeAS'
import { segments4 } from './segments4'
import { moon } from './enemyActions4'
import { Planarcadia, type FourthMove } from './planarcadia'
import { segments3 } from './segments3'
import { Amphoreus, specialResource, type Extra3, type Move3 } from './amphoreus'
import { mainMultiplier } from './eidolonData'
import { pointLimit } from '../engine/capacity'
import { segments2 } from './segments2'
import { Penacony } from './penacony'
import { BossBrain, type BossMove } from './bossActions'
import { enemyPreset } from './enemyCatalog'
import { mocEnemy } from './moc'
import type { LegacyHooks } from './legacyTurbulence'
import { Afflictions } from './afflictions'
import { executeEnemy } from './enemyTurn'
import type { EnemyEffect, EnemyMove } from './enemyActions'
import { has, val } from './starNotes'
import { auto4Reserve } from './auto4'
import { auto2Reserve, auto2Skill, auto2Target, auto2Ult } from './auto2'
import { auto3Bank, auto3Care } from './auto3'
import { autoCarry, autoReserve, autoShortUlt, autoUltOrder } from './auto'
import {
  selectForTaunt,
  singleTarget,
  chooseTarget,
  needsSilverWolf,
  resolveGroup,
  type TargetHit,
} from './targets'
import { DamageStars, star, pct } from './damageStars'
import { entryAdvance } from './entry'
import { openingPlans } from './techniques'
import { Cleanse } from './cleanse'
import { weights, knownCounts } from './weights'
import { Loadout } from './loadout'
import { Destruction, usesDestruction } from './destruction'
import { Specialists, type Choice } from './specialists'
import type { Action as ActionKind } from './encounter'
import { TurnLog, TurnDurations, TurnCounter, ActionOrder } from './turns'
import { battleLimit } from './stages'
import { displayTerms } from './displayTerms'
import { direct, EPS, remaining, roll, shift, windowAV, inDamageWindow } from './math'
import { totalHealth, EncounterState, type Frame, type Follow, type Tick } from './encounter'
import { resolveHits, type HitRecord, type ObserveCrit } from './hits'
import { Enhanced } from './enhanced'
import { applies } from './equipment'
import type { Config, Unit } from './model'
import type { ReplayInputs } from './replayInputs'
import { candidates, decide, trainingCandidates, type Policy } from './strategy'

// damage 含本次触发的附伤；extraOwner 为受福者槽位。hits/crits 仅统计主攻击。
export type Event = {
  exRank?: 'crimson' | 'dragon' | 'lord'
  rankProgress?: number
  argentiCost?: number
  weightAtStart?: boolean
  dragonLevel?: number
  decision?: {
    kind: 'basic' | 'skill' | 'ult' | 'assist'
    beforeSP: number
    beforeEnergy: number
    method: 'auto' | 'smart'
  }
  av: number
  slot: number
  name: string
  action: string
  reason: string
  target: string
  sp: number
  energy: number
  damage: number
  extra: number
  windBySlot?: number[]
  additions?: { slot: number; name: string; damage: number; crit?: boolean; raw?: number }[]
  extraOwner: number | null
  crits: number
  hits: number
  total: number
  speed: number
  energyTeam: number[]
  frame?: Frame
  // 固定单靶没有战场快照，只在阿哈升格生效期间补记该状态。
  fixedElationUp?: boolean
  supportRatio?: number
  segments?: HitRecord[]
  targets?: TargetHit[]
  approximateHits?: boolean
  split?: 'verified' | 'last' | 'unknown'
}
type Action = 'basic' | 'skill' | 'ult'
const actName = { basic: '普攻', skill: '战技', ult: '终结技' }
type Buff = {
  turns: number
  spd?: number
  atk?: number
  bonus?: number
  cd?: number
  pen?: number
  crit?: number
}
type BuffKey =
  | 'axiomUlt'
  | 'axiomSkill'
  | 'axiomSpeed'
  | 'exRank'
  | 'redeploy'
  | 'bronya'
  | 'benediction'
  | 'tingyun'
  | 'haste'
  | 'self'
  | 'mei'
  | 'meiUlt'
  | 'huohuo'
  | 'messenger'
  | 'yukong'
  | 'fu'
  | 'roar0'
  | 'roar1'
  | 'pre0'
  | 'pre1'
  | 'pre2'
  | 'pre3'
  | 'yukongEntry'
  | 'tingyunSpeed'
  | 'bronyaSpeed'
  | 'selfSecond'
  | 'bossAttack'
  | 'sculpture'
  | 'meiBreak'
  | 'arrows'
  | 'opening'
  | 'coneSpeed'
  | 'slow'
  | 'talent'
  | 'pass0'
  | 'pass1'
  | 'pass2'
  | 'pass3'
const durationNames: Record<BuffKey, string> = {
  axiomUlt: '破竹之势',
  axiomSkill: '气涌如山',
  axiomSpeed: '破碎乐土',
  exRank: '奇缘星魂 · 伤害提高 240%',
  redeploy: '布洛妮娅战技',
  bronya: '布洛妮娅终结技',
  benediction: '赐福',
  tingyun: '停云终结技',
  haste: '全队加速',
  self: '自身加速',
  mei: '阮·梅战技',
  meiUlt: '阮·梅终结技',
  huohuo: '藿藿终结技',
  messenger: '信使加速',
  yukong: '鸣弦号令',
  fu: '穷观阵',
  yukongEntry: '驭空入场',
  tingyunSpeed: '赐福加速',
  bronyaSpeed: '布洛妮娅加速',
  bossAttack: '敌方赋予攻击力',
  sculpture: '授勋',
  meiBreak: '阮·梅击破特攻',
  selfSecond: '希儿第二层加速',
  arrows: '锋镝',
  roar0: '龙吟 Ⅰ',
  roar1: '龙吟 Ⅱ',
  pre0: '秘技·一号位',
  pre1: '秘技·二号位',
  pre2: '秘技·三号位',
  pre3: '秘技·四号位',
  opening: '开场加速',
  coneSpeed: '光锥加速',
  slow: '减速',
  talent: '行迹增益',
  pass0: '一号位光锥增伤',
  pass1: '二号位光锥增伤',
  pass2: '三号位光锥增伤',
  pass3: '四号位光锥增伤',
}
function hasCone(u: Unit, id: string) {
  return u.passive === id
}
function four(u: Unit, id: string) {
  return u.mode === 'gear' && u.set1 === id && u.set2 === id
}
function state(u: Unit, extraEnergy: number) {
  const buffs: Partial<Record<BuffKey, Buff>> = Object.create(null)
  return {
    gap: 10000,
    energy: Math.min(u.cap, (u.cap * u.start) / 100 + extraEnergy),
    buffs,
    sums: { atk: 0, crit: 0, cd: 0, bonus: 0, spd: 0, pen: 0 },
    dirty: false,
    turns: 0,
    firstOrder: -1,
    ults: 0,
    attacks: 0,
    alliedUltimates: 0,
    damage: 0,
    ord: 0,
  }
}
type CarryOver = {
  hp: number[]
  energy: number[]
  survivalDebt?: import('./optimistic').SurvivalDebt
  moon?: import('./survival').MoonState
}
export function run(
  cfg: Config,
  team: Unit[],
  policy: Policy,
  sample: number,
  trace = false,
  expectation = false,
  observeCrit?: ObserveCrit,
  guard?: () => void,
  meter?: RoleMeter,
  observe?: OrderTrace,
  decisions?: TacticTrace,
) {
  if (cfg.tactic?.opening && tacticMatches(cfg.tactic, cfg) && cfg.encounter) {
    cfg = setEntry(cfg, cfg.tactic.opening)
    if (decisions) decisions.changed++
  }
  if (cfg.warehouse || warehouse(cfg)) cfg = beginWarehouse(cfg)
  const scene = cfg.encounter
  if (observeCrit && (scene || expectation)) throw new Error('逐段暴击统计只支持固定靶的实际伤害路径')
  if (!scene?.moc?.separate || scene.waves?.length !== 2)
    return simulate(
      cfg,
      team,
      policy,
      sample,
      trace,
      expectation,
      undefined,
      observeCrit,
      0,
      guard,
      meter,
      observe,
      decisions,
    )
  const part = (n: number, cycles: number): Config => ({
    ...cfg,
    cycles,
    seed: n ? (cfg.seed ^ 0x5fab58ef) >>> 0 : cfg.seed,
    encounter: {
      ...scene,
      waves: [scene.waves![n]],
      initiator: n ? undefined : scene.initiator,
      techniques: n ? [] : scene.techniques,
    },
  })
  const a = simulate(
    part(0, cfg.cycles),
    team,
    policy,
    sample,
    trace,
    expectation,
    undefined,
    undefined,
    0,
    guard,
    meter,
    observe,
  )
  const first = a.combat!
  if (first.clearAV == null || first.defeat) {
    first.remainingHP += scene.waves[1].reduce((v, x) => v + totalHealth(x), 0)
    // 第一组局部首领不是整场的最终目标。
    const pending = pendingBoss(cfg)
    if (pending) first.bossProgress = pending
    else delete first.bossProgress
    return a
  }
  const offset = first.clearAV
  const b = simulate(
    part(1, cfg.cycles - first.spentCycles),
    team,
    policy,
    sample,
    trace,
    expectation,
    a.carry,
    undefined,
    offset,
    guard,
    meter,
    observe,
  )
  const second = b.combat!,
    shiftTime = (v: number | null) => (v == null ? null : v + offset)
  if (trace) {
    const eventOffset = a.events.length
    for (const e of b.events) {
      e.av += offset
      e.total += a.total
      if (e.frame) e.frame.wave = 2
    }
    for (const t of b.timeline) {
      t.id += a.timeline.length
      t.av += offset
      t.start += eventOffset
      t.end += eventOffset
      if (t.kind === 'start') {
        t.kind = 'wave'
        t.owner = '第 2 组 · 独立开战'
        t.stages.unshift({
          label: '分组开战',
          note: '承接剩余生命和能量，重置战技点和开战效果。第二组不额外使用秘技。',
        })
      }
      for (const mark of t.stages) if (mark.event != null) mark.event += eventOffset
    }
  }
  const waves =
    second.waves?.map((w) => ({
      ...w,
      wave: 2,
      start: w.start + offset,
      end: shiftTime(w.end),
      enemies: w.enemies.map((x) => ({
        ...x,
        breakAV: shiftTime(x.breakAV),
        killAV: shiftTime(x.killAV),
      })),
    })) ?? []
  const combat = {
    ...second,
    endAV: offset + second.endAV,
    spentCycles: first.spentCycles + second.spentCycles,
    alive: first.alive && second.alive,
    clearAV: shiftTime(second.clearAV),
    breakAV: first.breakAV ?? shiftTime(second.breakAV),
    waves: [...(first.waves ?? []), ...waves],
    phases: [
      ...(first.phases ?? []),
      ...(second.phases ?? []).map((x) => ({ ...x, av: x.av + offset, wave: 2 })),
    ],
  }
  for (const k of [
    'direct',
    'follow',
    'dot',
    'chain',
    'breakDamage',
    'turbulence',
    'taken',
    'healed',
    'kills',
    'enemyTurns',
  ] as const)
    combat[k] += first[k]
  for (const key of damageTagKeys) {
    combat.damageTags[key] += first.damageTags[key]
    combat.damageTags300[key] += first.damageTags300[key]
  }
  const firstActions = a.units.reduce((v, x) => v + x.turns, 0)
  return {
    ...b,
    total: a.total + b.total,
    damage300: a.damage300 + b.damage300,
    events: a.events.concat(b.events),
    timeline: a.timeline.concat(b.timeline),
    combat,
    units: a.units.map((x, i) => ({
      turns: x.turns + b.units[i].turns,
      ults: x.ults + b.units[i].ults,
      damage: x.damage + b.units[i].damage,
      firstOrder:
        x.firstOrder >= 0
          ? x.firstOrder
          : b.units[i].firstOrder >= 0
            ? firstActions + b.units[i].firstOrder
            : -1,
    })),
  }
}
// 单场取证入口。正式配置、搜索策略和排行榜没有录像输入字段。
export function replayBattle(
  cfg: Config,
  team: Unit[],
  policy: Policy,
  sample: number,
  inputs: ReplayInputs,
  trace = true,
) {
  if (!cfg.encounter || cfg.encounter.moc?.separate) throw new Error('条件回放需使用连续实战配置')
  return simulate(
    cfg,
    team,
    policy,
    sample,
    trace,
    false,
    undefined,
    undefined,
    0,
    undefined,
    undefined,
    undefined,
    undefined,
    inputs,
  )
}
function simulate(
  cfg: Config,
  team: Unit[],
  policy: Policy,
  sample: number,
  trace = false,
  expectation = false,
  carried?: CarryOver,
  observeCrit?: ObserveCrit,
  offsetAV = 0,
  guard?: () => void,
  meter?: RoleMeter,
  observe?: OrderTrace,
  decisions?: TacticTrace,
  inputs?: ReplayInputs,
) {
  // 固定单靶的解析模型只处理角色自身直伤，不创建队友追击和独立召唤物。
  if (!cfg.encounter && team.some((x) => x.exRank))
    team = team.map((u) => (u.exRank ? { ...u, exRank: false } : u))
  const trial = outlook(cfg)
  const fate = team.some((u) => u.exRank) ? new ExRankState(team) : undefined
  const assisted = assistanceAs(cfg.encounter?.challenge) || assistancePF(cfg.encounter?.challenge)
  if (assisted)
    team = team.map((u) => ({
      ...u,
      atk: u.atk + 300,
      def: u.def + 240,
      hp: u.hp + 600,
      spd: u.spd + 12,
      cd: u.cd + 30,
    }))
  const rule = cfg.encounter?.moc
  if (rule && rule.enabled !== false) {
    if (rule.effect === 'healthVolley') team = team.map((u) => ({ ...u, hp: u.hp + 0.3 * u.baseHp }))
    if (rule.effect === 'weaknessWave')
      team = team.map((u) => ({
        ...u,
        skillBoost: true,
        p: {
          ...u.p,
          ...(u.p.skill
            ? { skill: mainMultiplier(u.id, u.eidolon ?? 0, 'skill', true, u.training) }
            : u.p.skillHp
              ? { skillHp: mainMultiplier(u.id, u.eidolon ?? 0, 'skill', true, u.training) }
              : {}),
        },
      }))
  }
  let district: Planarcadia | undefined
  let era: Amphoreus | undefined
  const smart = cfg.strategy === 'smart' && !policy.autoBase,
    carry = policy.carry
  let end = battleLimit(cfg),
    spentCycles = 0
  const events: Event[] = []
  const clock = trace ? new TurnLog(events) : null
  function closePoint() {
    if (decisions && fight) decisions.observe(fight, av)
    // 忆师确认阵亡后，在导致阵亡的时点结算其忆灵退场。静默模式也走相同路径。
    era?.memo.removeDead()
    guardReward()
    refill()
    clock?.close()
  }
  clock?.open('start', '战斗', 0)
  clock?.add('战斗开始', '建立初始能量、行动路程和入场效果')
  if (assisted)
    clock?.add('阿哈帮大忙了', '三级助阵 · 全队攻击 +300，防御 +240，生命 +600，速度 +12，暴伤 +30%')
  const atEntry = (i: number) => !carried || carried.hp[i] > 0
  const startEnergy = team.reduce(
    (s, u, i) => s + (atEntry(i) && hasCone(u, '20008') ? 6 + 1.5 * (u.rank - 1) : 0),
    0,
  )
  const states = team.map((u, i) =>
    state(
      carried ? { ...u, start: (100 * carried.energy[i]) / Math.max(1, u.cap) } : u,
      atEntry(i) ? startEnergy + (hasCone(u, '21013') ? 17 + u.rank * 3 : 0) : 0,
    ),
  )
  const initialSpeed = Math.max(
    ...team.map((u, i) => (atEntry(i) && hasCone(u, '20019') ? 10 + u.rank * 2 : 0)),
  )
  team.forEach((u, i) => {
    if (!atEntry(i)) return
    if (initialSpeed > 0) buff(i, 'opening', { turns: 1, spd: initialSpeed })
    if (hasCone(u, '20000')) buff(i, 'arrows', { turns: 3, crit: 9 + 3 * u.rank })
  })
  let naturalOrder = 0
  const usesEnhanced = (id: string) => id === '1213' || id === '1201'
  const enhancement = team.some((x) => usesEnhanced(x.id))
    ? new Enhanced(cfg.seed, sample, team, trial?.events.has('qingqueAutarky'))
    : null
  const qingque = team.findIndex((x) => x.id === '1201')
  const fight = cfg.encounter ? new EncounterState(cfg, team, sample) : null
  const tactic =
    fight && cfg.tactic && tacticMatches(cfg.tactic, cfg)
      ? new TacticBattle(cfg.tactic, fight, decisions)
      : undefined
  const life = fight?.life
  if (life && warehouse(cfg)) life.watchMoon(cfg, carried?.moon)
  if (meter && life && inDamageWindow(offsetAV)) life.roleMeter = meter
  const pf = pfStage(fight?.stage?.id)
  const axiom = fight?.axiom
  const efficiencyBonus =
    axiom?.elationTeamEfficiency && team.some((u) => u.c.path === '欢愉')
      ? axiom.elationTeamEfficiency
      : 0
  let enemyRoll = 0
  let royalShift: number[] | undefined
  if (fight && pf) {
    fight.fiction = new PureFiction(
      pf,
      {
        damage: (index, amount, label) => manageDamage(index, amount, label, 'turbulence'),
        adjacent: (j) => {
          const living = fight.livingEnemies().filter((k) => k !== j)
          return [living.filter((k) => k < j).at(-1), living.find((k) => k > j)].filter(
            (k): k is number => k != null,
          )
        },
        random: () => roll(cfg.seed, sample, 74321, enemyRoll++, 515),
        av: () => av,
        surge: (points, factor) => {
          note?.('战意汹涌', '战意达到 100，持续 100 行动值')
          district?.pfSurge(points, factor)
        },
        punch: (n) => district?.punch(n),
        press: (i, elation, turns) => district?.pfPress(i, elation, turns),
        advanceEnemy: (j, n) => {
          const x = fight.foes[j]
          if (x?.hp) x.gap = shift(x.gap, n)
        },
        healWeakest: (fraction, pct) => {
          const j = fight.life.lowest()
          if (j >= 0) {
            fight.life.restore(j, fight.life.max[j] * fraction, j, false)
            initiative.advance(j, pct)
          }
        },
        wind: (j, n) => {
          if (!fight.foes[j]?.hp) return
          const prior = fight.index
          focus(j)
          const value = direct({
            raw: n,
            level: 80,
            enemy: cfg.enemyLevel,
            bonus: 0,
            critExtra: 0,
            shred: cfg.shred + (fight.passives.shred() ?? 0) + load.shred + (special?.shred ?? 0),
            resistance: fight.fiction?.resistance(j, '风') ?? fight.foe.profile?.elemental.风 ?? 0,
            vulnerability: vuln('风', 'dot') + fight.dotVulnerability,
            broken: broken(),
          })
          const dealt = fight.deal('dot', value, av)
          total = fight.dealt
          log(4, '虚构叙事', '谣诼 · 风化', fight.name, dealt)
          if (fight.targetGone) defeat(-1, 'chain')
          focus(prior)
        },
      },
      cfg.encounter?.challengeChoice,
    )
  }
  function enterPack() {
    if (fight?.fiction)
      fight.foes.forEach((x, j) =>
        fight.fiction!.enter(j, x.target as import('./model').EnemySpec, fight.wave),
      )
  }
  enterPack()
  if (life && carried)
    carried.hp.forEach((hp, i) => {
      life.hp[i] = Math.min(hp, life.max[i])
    })
  if (carried?.survivalDebt && life?.survivalDebt)
    Object.assign(life.survivalDebt, carried.survivalDebt)
  const climate = fight?.weather,
    legacy = cfg.encounter?.moc && climate?.enabled ? climate.legacy : undefined
  const barrier = new Set<number>()
  const engaged = (i: number) => !!(conditions?.blocked(i) || fight?.boss.blocked(i))
  const rules = cfg.encounter?.rules
  if (life && rules) life.rules = rules
  const alive = (i: number) => !life || life.alive(i)
  let contextSlot = -1,
    actionContext: ActionKind | undefined
  // 特邀嘉宾仍能让自己前移。仅阻止其出手带给其他单位的正向拉条。
  const guestCasting = () =>
    actionContext !== undefined && contextSlot >= 0 && district?.guest === contextSlot
  const initiative = new ActionOrder(
    states,
    speed,
    alive,
    (i, advance) => fight?.boss.lockRelease3(i, 0, advance),
    (i) => i === contextSlot || !guestCasting(),
  )
  const dest = team.some((x) => usesDestruction(x.id))
    ? new Destruction(team, life, (slot, pct) => {
        initiative.advance(slot, pct)
        clock?.add('转魄提前', team[slot].c.name + ' · 行动提前 ' + pct + '%')
      })
    : null
  if (dest) dest.xueyiPerHit = !!rules?.xueyiPerHit
  const yukong = team.findIndex((u) => u.id === '1207')
  let observeEnergy = false
  const fullTriggers = new Set<number>()
  const broken = () => (fight ? fight.gauge.broken : cfg.broken)
  team.forEach((u, i) => {
    if (!alive(i)) return
    if (u.id === '1213' || (fight && (u.id === '1204' || u.id === '1103'))) {
      charge(i, 15)
      clock?.add('入场回能', u.c.name + ' · 15 点，受能量上限约束')
    }
    if (fight && u.id === '1210') {
      initiative.advance(i, 25)
      clock?.add('入场提前', '桂乃芬 · 行动提前 25%')
    }
  })

  const pela = team.findIndex((x) => x.id === '1106')
  const asta = team.findIndex((x) => x.id === '1009')
  const fu = team.findIndex((x) => x.id === '1208')
  const mei = team.findIndex((u) => u.id === '1303')
  const bronya = team.findIndex((u) => u.id === '1101')
  const ting = team.findIndex((u) => u.id === '1202')
  const kafka = team.findIndex((u) => u.id === '1005')
  let tiradeUsed = false,
    bronyaReady = 0,
    bronyaFollow = true,
    bronyaSpeed = -1
  if (has(team[yukong], 1) && alive(yukong))
    team.forEach((x, j) => buff(j, 'yukongEntry', { turns: 2, spd: x.c.spd * 0.1 }))
  function bonusRes(j: number) {
    return team[j].res + (life?.starRes(j) ?? 0)
  }
  function boneAura() {
    return team.reduce(
      (n, v, j) =>
        n + (alive(j) && v.mode === 'gear' && v.planar === '310' && bonusRes(j) >= 30 ? 10 : 0),
      0,
    )
  }
  function tide() {
    return mei >= 0 && alive(mei) && has(team[mei], 4) ? (states[mei].buffs.meiBreak ? 100 : 0) : 0
  }
  function brokenByAttack() {
    if (mei >= 0 && alive(mei) && has(team[mei], 4)) buff(mei, 'meiBreak', { turns: 3 })
  }
  function turnStart() {
    district?.actionStart()
    tiradeUsed = false
    special?.resetTurn()
  }
  function gainSong(n: number) {
    song = Math.min(2, song + n)
    const multiplier = val(team[yukong], 'skill', 1)
    team.forEach((u, j) => buff(j, 'yukong', { turns: 99, atk: u.baseAtk * multiplier }))
  }
  let chorus = Math.max(...team.map((u, i) => (alive(i) && hasCone(u, '20005') ? 7 + u.rank : 0)))
  const fleets = team.flatMap((u, i) => (u.mode === 'gear' && u.planar === '302' ? [i] : []))
  // resolve 已计入出战面板，命中或失去条件时只修正差值。308 仅入场生效。
  const dynamic = team.map((u) =>
    u.effects.filter((e) => !e.disabled && e.when && ['301', '306', '309', '311'].includes(e.from)),
  )
  let cdAura = team.reduce(
    (s, u) => s + Number(u.mode === 'gear' && u.planar === '310' && u.res >= 30) * 10,
    0,
  )
  const maxSP = fight?.boss.siege?.war ? 999 : pointLimit(team)
  const availableSP = () => Math.max(0, maxSP - load.spLoss4() - (fight?.boss.spLoss3?.() ?? 0))
  // 仅在将要跨出 300 AV 时读一次全队累计值。独立开战的后半组沿用前半组用时。
  // 不插入行动点，也不改动原有随机流、轮次、换波和队列。
  let damage300: number | undefined = inDamageWindow(offsetAV) ? undefined : 0
  let damageTags300: DamageTags | undefined =
    fight && !inDamageWindow(offsetAV) ? emptyDamageTags() : undefined
  let bossAtZero: BossProgress | undefined
  let av = 0,
    total = 0,
    sp = Math.min(maxSP, cfg.sp + team.filter((u, i) => alive(i) && four(u, '101')).length)
  let defense = new TurnCounter(),
    slow = new TurnCounter()
  let cursor: { gap: number } = fight?.foe ?? { gap: 10000 }
  let danReady = false,
    danCooldown = 0

  const note = clock ? (name: string, detail: string) => clock.add(name, detail) : undefined
  const cleanse = new Cleanse(team, cfg.seed, sample, cfg.encounter?.modifiers, note)
  let beforeAction = -1
  let lastSkillUser: number | undefined
  let casting:
    | { effect?: EnemyEffect; ordinal: number; source: string; atk: number; repeats: number[] }
    | undefined
  const conditions =
    fight?.detailed && life
      ? new Afflictions(team, life, cfg.seed, sample, {
          note,
          warehouseWall: warehouse(cfg)?.wall,
          wave: () => fight.wave,
          onControl: warehouse(cfg) ? () => markWarehouse(cfg, 'wall') : undefined,
          resistFirstControl: trial?.stage.includes('resistFirstControl'),
          guard: (i) => modern?.protected(i) || cleanse.resistPersonal(i),
          delay: (i, pct) => initiative.advance(i, -pct),
          res: (i) => bonusRes(i) + (dest?.transformed(i) ? 35 : 0) + (special?.yanRes(i) ?? 0),
        })
      : undefined
  if (conditions && fight) {
    fight.disabled = engaged
    if (trace)
      fight.observed = () =>
        conditions
          .snapshot()
          .map((a, i) =>
            a.concat(
              era?.actor(i) ?? [],
              district?.actor(i) ?? [],
              modern?.actorState(i) ?? [],
              fight.passives.ally(i),
              fight.boss.actorState(i),
              barrier.has(i) ? ['屏障'] : [],
            ),
          )
    cleanse.externalClean = (i) =>
      fight.boss.release(i) || conditions.clean(i) || fight.boss.clearSilverTaunt(i)
    cleanse.dispelEnemy = () => fight.dispel()
  }
  function focus(index: number) {
    if (!fight || !(fight.multiple || fight.detailed)) return
    fight.select(index)
    fight.life.enemyIndex = index
    cursor = fight.foe
    slow = fight.foe.slow
    defense = fight.foe.defense
    cleanse.focus(index)
  }
  focus(0)
  function rankSpend(n: number) {
    if (!fate || fate.dragon < 0 || !alive(fate.dragon) || n <= 0) return
    const ready = fate.spend(n)
    note?.(
      '奇缘耗点',
      '丹恒·饮月 · 计入 ' +
        n +
        ' 点，余 ' +
        fate.remainder +
        ' / 5' +
        (ready ? '，待追击 +' + ready : ''),
    )
  }
  function enemyPoint(n: number) {
    const before = sp
    point(n)
    if (n < 0) rankSpend(before - sp)
  }
  function point(n: number) {
    if (n > 0 && contextSlot >= 0) load.spRecovered(contextSlot, n)
    const prev = sp
    sp = Math.min(availableSP(), Math.max(0, sp + n))
    if (sp > prev) district?.spent(contextSlot, sp - prev, true)
  }
  const damageStars = new DamageStars(team, {
    fight,
    alive,
    charge: scaled,
    advance: (i, pct) => initiative.advance(i, pct),
    note,
  })
  function tileCharge() {
    const n = enhancement?.drawEnergy() ?? 0
    if (n && qingque >= 0 && alive(qingque)) scaled(qingque, n)
  }
  const load: Loadout = new Loadout(team, cfg.seed, sample, {
    punchline: () => district?.punchCount ?? 0,
    addPunchline: (n) => district?.punch(n),
    punchAward: (i) => district?.awardCount(i) ?? 0,
    gearHeal: (i, n) => {
      if (life) for (let j = 0; j < team.length; j++) if (alive(j)) life.heal(i, j, n, 'talent')
    },
    fight,
    charge,
    advance: (i, n) => initiative.advance(i, n),
    slowed: () => !!slow.turns || !!special?.slowed,
    defDown: () =>
      !!era?.shred || !!district?.shred || !!defense.turns || !!special?.shred || !!modern?.shred(),
    defense: (i) => life?.defense(i) ?? team[i].def,
    summon: (i) =>
      !!district?.hasSummon(i) ||
      !!era?.hasSummon(i) ||
      (modern?.summon(i) ?? ['1204', '1112'].includes(team[i].id)),
    memoActive: (i) => era?.memo.active(i) ?? false,
    memoCount: () => era?.memo.count ?? 0,
    memoAdvance: (i, n) => {
      if (n <= 0 || !guestCasting()) era?.memo.advance(i, n)
    },
    memoSpeed: (i) => era?.memo.speed(i) ?? 0,
    memoHP: (i) => era?.memo.get(i)?.hp ?? 0,
    memoFraction: (i) => {
      const m = era?.memo.get(i)
      return m ? m.hp / m.max : 0
    },
    memoLose: (i, n) => era?.memo.lose(i, n) ?? 0,
    memoRestore: (i, n, s) => {
      era?.memo.restore(i, n, s)
    },
    memoShield: (i) => era?.memo.get(i)?.shield ?? 0,
    shieldFrom: (i, k) => life?.shieldSource(i, k) ?? false,
    memoShieldFrom: (i, k) => era?.memo.get(k)?.shieldSource === i && !!era?.memo.get(k)?.shield,
    maxSP: availableSP,
    weakCount: () =>
      era?.weakCount() ??
      ['火', '雷', '风', '物理', '冰', '量子', '虚数'].filter((x) => fight?.gauge.weak(x)).length,
    ownDebuffs: (i) => era?.ownDebuffs(i) ?? 0,
    opener: () => era?.opener() ?? -1,
    ownWeakness: (i) => !!era?.ownDebuffs(i) || !!(team[i].id === '1310' && modern?.weak('火')),
    debuff: () => modern?.inflict(),
    energy: (i) => states[i].energy,
    regenerate: regeneration,
    skillPoint: point,
    note,
    speed,
    atk: (i) => offensive(i).atk,
    enemyRes: () => cfg.enemyRes,
    breakEffect: impact,
  })
  const special: Specialists | null = fight
    ? new Specialists(fight, {
        note: (key, text) => clock?.add(key, text),
        energy: scaled,
        sp: point,
        advance: (i, pct) => initiative.advance(i, pct),
        delay: (pct) => {
          if (fight.boss.noDelay3()) return
          cursor.gap = shift(cursor.gap, -pct)
        },
        chance: (i, base, k) => landsFor(i, base, k, actionContext),
        speed,
        effectHit: (i) => effectiveEhr(i),
        impact,
        slow: () => slow.turns > 0,
        attacking: debuffs,
      })
    : null
  let bonusSerial = 0
  const modern: Penacony | undefined = team.some((u) => u.c.release.startsWith('2.'))
    ? new Penacony(
        team,
        fight,
        cfg.seed,
        sample,
        {
          point,
          energy: scaled,
          change: charge,
          impact,
          advance: (i, n) => initiative.advance(i, n),
          atk: (i) => offensive(i).atk,
          cd: (i) => offensive(i).transferCD,
          summon: (i) => !!district?.hasSummon(i) || !!era?.hasSummon(i),
          releaseControls: (i) => {
            fight?.boss.release(i)
            conditions?.releaseControls(i)
          },
          ehr: effectiveEhr,
          clean: (i, j) => cleanse.clean(i, j),
          focus,
          inflict: (i) => load.inflict(i),
          advanceAll: (n, exclude) => {
            initiative.advanceAll(n, exclude)
            if (!guestCasting()) for (const m of era?.memo.all() ?? []) era?.memo.advance(m.owner, n)
          },
          sp: () => sp,
          note,
          ripple: (i, n) => {
            if (
              !fight ||
              fight.boss.locked() ||
              !fight.passives.canReduce() ||
              (fight.gauge.broken && !fight.gauge.exo)
            )
              return
            const p = offensive(i)
            const x = fight.gauge.apply({
              slot: i,
              id: '1317',
              element: '虚数',
              action: 'basic',
              baseLoss: n * (fight.boss.resonance() ? 3 : 1),
              efficiency: 0,
              ignoreWeakness: true,
              exoRatio: Math.max(modern?.exo ?? 0, climate?.rule?.effect === 'exoVolley' ? 0.25 : 0),
              breakEffect: impact(i),
              shred: shred(i) + load.breakIgnore(i) + p.ignore,
              resistance: effectiveRes(i) - p.pen,
              vulnerability: vuln() + load.breakVulnerability(i),
            })
            if (x.broke) {
              const reaction = shatter(i, !!x.virtual)
              cursor.gap = shift(cursor.gap, -x.delay - reaction.delay)
              fight.passives.broken(i)
              fight.breakAV ??= av
              fight.onShatter()
              load.onBreak(i)
            }
            if (x.damage > 0) talentDamage(i, '忍具削韧', x.damage, true)
            else if (x.loss) log(i, '天赋削韧', '忍具额外削韧 ' + x.loss, '敌方')
          },
          bonus: (i, name, ratio, kind, add = 0, element = team[i].c.element, hitBroken) => {
            if (!fight?.hp) return
            const p = offensive(i),
              isBreak = kind === 'break',
              r = team[i]
            const raw = isBreak
              ? (3767.5533 *
                  (1 + impact(i) / 100) *
                  (0.5 +
                    (r.id === '1315'
                      ? Math.min(160, fight.gauge.layerSize || fight.gauge.max)
                      : fight.gauge.layerSize || fight.gauge.max) /
                      40) *
                  (r.c.element === '物理' ? 2 : 0.5) *
                  ratio) /
                100
              : (p.atk * ratio) / 100
            const critExtra = isBreak
              ? 0
              : kind === 'robin'
                ? 150 + add
                : roll(cfg.seed, sample, +r.id, bonusSerial++, 46750 + fight.index) < p.rate
                  ? p.cd
                  : 0
            talentDamage(
              i,
              name,
              direct({
                raw: raw * (isBreak ? 1 + load.breakBonusDamage(i) / 100 : 1),
                level: 80,
                enemy: cfg.enemyLevel,
                shred: shred(i) + p.ignore + (isBreak ? load.breakIgnore(i) : 0),
                resistance: effectiveRes(i, element) - p.pen,
                vulnerability: vuln() + (isBreak ? load.breakVulnerability(i) : 0),
                critExtra,
                bonus: isBreak ? 0 : p.bonus + r.bonus + allyBonus[i],
                weaken: isBreak ? 0 : conditions?.weak(i),
                broken: hitBroken ?? broken(),
                ignoreToughnessReduction: !isBreak && fight?.ignoreToughnessReduction,
              }),
              isBreak,
            )
          },
        },
        carry,
        states,
        cfg.encounter?.techniques ?? [],
      )
    : undefined
  const hasFourth =
    !!fight?.fiction?.hasAha ||
    fight?.peak?.choice === 43 ||
    !!axiom?.ultimatePunchline ||
    !!axiom?.armorPunch ||
    team.some((u) => u.c.release.startsWith('4.')) ||
    !!fight?.boss.fourthActive ||
    Number(cfg.encounter?.moc?.season) >= 1030
  if (hasFourth || team.some((u) => u.c.release.startsWith('3.'))) {
    era = new Amphoreus(
      team,
      fight,
      {
        supportTarget: (i) => inputs?.[fight?.wave ?? 1]?.[i]?.[states[i].ord]?.support,
        protocolCD: () => district?.protocolCD ?? 0,
        fillStacks: (i) => modern?.readyUlt(i),
        charge,
        scaled,
        regeneration,
        point,
        sp: () => sp,
        advance: (i, n) => initiative.advance(i, n),
        advanceAll: (n, i) => {
          initiative.advanceAll(n, i)
          if (!guestCasting()) for (const m of era?.memo.all() ?? []) era?.memo.advance(m.owner, n)
        },
        speed,
        atk: (i) => offensive(i).atk,
        cd: (i) => offensive(i).transferCD,
        impact,
        focus,
        clean: (i, j) => cleanse.clean(i, j),
        clear: (i) => {
          conditions?.releaseControls(i)
          fight?.boss.release(i)
        },
        note,
        inflict: (i) => {
          load.inflict(i)
          modern?.inflict()
        },
        trueDamage: (i, label, n) => talentDamage(i, label, n, false, 'true'),
        oceanEcho: (trigger) => zoneEcho('海洋之诗', trigger),
        direct: (i, label, raw, el = team[i].c.element, noCrit = false) => {
          if (!alive(i) || fight?.targetGone) return 0
          const x = offensive(i)
          const crit = !noCrit && roll(cfg.seed, sample, +team[i].id, bonusSerial++, 81454) < x.rate
          return talentDamage(
            i,
            label,
            direct({
              raw,
              bonus: x.bonus + team[i].bonus + allyBonus[i],
              weaken: conditions?.weak(i),
              critExtra: crit ? x.cd : 0,
              level: 80,
              enemy: cfg.enemyLevel,
              shred: shred(i) + x.ignore,
              resistance: effectiveRes(i, el) - x.pen,
              vulnerability: vuln(el),
              broken: broken(),
              ignoreToughnessReduction: fight?.ignoreToughnessReduction,
            }),
            false,
          )
        },
        dot: (i, n) => {
          if (fight && !fight.targetGone)
            tickAll(
              [
                ...fight.ticks(tickDamage, n),
                ...fight.gauge.detonate().ticks.map((x) => ({ ...x, damage: x.damage * n })),
              ],
              team[i].c.name + ' 引爆',
            )
        },
        fixed: (i, loss, el) => {
          if (
            !fight ||
            fight.targetGone ||
            fight.boss.locked() ||
            !fight.passives.canReduce() ||
            (fight.gauge.broken && !fight.gauge.exo)
          )
            return
          const q = offensive(i)
          const x = fight.gauge.apply({
            id: team[i].id,
            slot: i,
            action: 'skill',
            baseLoss: loss,
            element: el,
            ignoreWeakness: true,
            efficiency: 0,
            breakEffect: (100 + impact(i)) * (1 + load.breakBonusDamage(i) / 100) - 100,
            shred: shred(i) + q.ignore + load.breakIgnore(i),
            resistance: effectiveRes(i, el) - q.pen,
            vulnerability: vuln() + load.breakVulnerability(i),
            exoRatio: Math.max(modern?.exo ?? 0, climate?.rule?.effect === 'exoVolley' ? 0.25 : 0),
          })
          if (x.broke) {
            const reaction = shatter(i, !!x.virtual)
            cursor.gap = shift(cursor.gap, -x.delay - reaction.delay)
            fight.passives.broken(i)
            fight.breakAV ??= av
            fight.onShatter()
            load.onBreak(i)
          }
          if (x.damage > 0) talentDamage(i, '共舞 · 固定削韧', x.damage, true, 0, el === '物理')
          else if (x.loss) log(i, '天赋削韧', '共舞 · 固定削韧 ' + x.loss, '敌方')
        },
      },
      load,
      states,
      cfg.seed,
      sample,
      carry,
      cfg.encounter?.techniques ?? [],
      smart,
    )
  }
  if (hasFourth && era) {
    district = new Planarcadia(
      team,
      fight,
      {
        relay: tactic ? cfg.tactic?.relay : undefined,
        speed,
        atk: (i) => offensive(i).atk,
        cd: (i) => offensive(i).cd,
        sp: () => sp,
        point,
        pay: spend,
        inflict: () => modern?.inflict(),
        charge,
        scaled,
        focus,
        advance: (i, n) => initiative.advance(i, n),
        clear: (i) => {
          conditions?.releaseControls(i)
          fight?.boss.release(i)
        },
        clean: (i, j) => cleanse.clean(i, j),
        note,
        settled: (reason, natural) => {
          if (natural) tactic?.naturalShowSettled(states, av)
          log(4, '阿哈结算', reason, '全队')
        },
        punch: (n) => {
          climate?.punchline(n)
          fight?.fiction?.punchline(n, av)
          if (fight?.king) fight.boss.syncKing(bossHooks())
        },
        extend: (i) => {
          for (const [key, b] of Object.entries(states[i].buffs)) {
            if (b && b.turns > 0 && b.turns < 99 && !['mei', 'meiUlt'].includes(key)) b.turns++
          }
        },
        overtake:
          fight?.king?.stage.id === 'king-48-normal' && cfg.encounter?.rules?.kingThirdCredit
            ? (defer) => {
                if (!fight?.king || fight.bossPhase !== 3) return
                fight.king.deferOvertake = defer
                fight.boss.syncKing(bossHooks())
              }
            : undefined,
        finishShow: () => fight?.boss.aha4(bossHooks()),
        truth: (i, name, n, loss) => talentDamage(i, name, n, false, loss ? 0 : 'true'),
        direct: (i, name, n) => dealCard(i, name, n, false),
        add: (i, name, n, profile, loss, hitBroken) =>
          dealCard(i, name, n, true, profile, loss, hitBroken),
      },
      load,
      states,
      era.memo,
      cfg.seed,
      sample,
      carry,
      smart,
      cfg.encounter?.techniques ?? [],
    )
    if (fight && team.some((x) => x.id === '1511')) {
      fight.onDebt = (n) => district?.lost(n)
      if (fight.king) fight.kingDebt = (id, n) => district?.pendingDebt(id, n) ?? 0
    }
    if (trace && fight) {
      fight.elationFrame = () => district?.frame()
      fight.navigatorFrame = () => district?.navigatorFrame()
    }
  }
  function dealCard(
    i: number,
    name: string,
    n: number,
    joy: boolean,
    profile = i,
    loss = 0,
    hitBroken?: boolean,
  ) {
    if (!alive(i) || fight?.targetGone || fight?.done) return
    const x = offensive(i),
      borrowed = profile === i ? x : offensive(profile),
      g = joy ? district?.joyStats(i) : undefined
    const serial = bonusSerial++,
      previousJoy = fight?.boss.elation4 ?? false
    if (fight) fight.boss.elation4 = joy
    // 每次互动是一份独立的附加伤害，沿用当前目标，不能再次触发一次施放。
    if (loss > 0 && fight) {
      const element = team[i].c.element,
        effect = impact(i),
        q = modern?.breaking(i, 'basic', effect),
        p = era?.breaking(i, undefined)
      const result = resolveHits(
        {
          id: team[i].id,
          action: 'basic',
          damageMask: tag.additional | (joy ? tag.elation : 0),
          slot: i,
          element,
          seed: cfg.seed,
          sample,
          ordinal: serial,
          offset: 81504,
          trace,
          expectation,
          av,
          teamLevel: 80,
          enemyLevel: cfg.enemyLevel,
          fixedBroken: false,
          repeat: true,
          elationOnly: g,
          shred: shred(i) + x.ignore,
          resistance: effectiveRes(i) - borrowed.pen,
          vulnerability: vuln(element),
          raw: n,
          mult: 0,
          atk: 0,
          bonus: 0,
          rate: borrowed.rate,
          cd: borrowed.cd,
          weights: [1],
          toughness: loss,
          breakEffect: effect,
          breakAmpFactor: 1 + load.breakBonusDamage(i) / 100,
          breakAmp: q?.breakAmp,
          efficiency:
            efficiencyBonus +
            (states[i].buffs.mei ? 50 : 0) +
            (q?.efficiency ?? 0) +
            (p?.efficiency ?? 0),
          superRatio: (q?.superRatio ?? 0) + (p?.superRatio ?? 0),
          exoRatio: Math.max(modern?.exo ?? 0, climate?.rule?.effect === 'exoVolley' ? 0.25 : 0),
          canApplyStatus: landsFor(i, fight.breakChance(element), 585, 'basic'),
          onShatter: (v) => shatter(i, v),
          equipment: {
            onHit: () => ({ atkPct: 0, bonus: 0, crit: 0 }),
            onBreak: (j) => load.onBreak(j),
            breakIgnore: (j, s) => load.breakIgnore(j, s),
            breakDamage: (j) => load.breakDamage(j),
            breakVulnerability: (j) => load.breakVulnerability(j),
          },
        },
        fight,
      )
      if (result.delay) {
        cursor.gap = shift(cursor.gap, -result.delay)
        fight.passives.broken(i)
        fight.onShatter()
      }
      const actual = result.damage + result.instant
      states[i].damage += actual
      total = fight.dealt
      log(i, '附加伤害', name, '敌方', actual, { breakDamage: result.instant })
      if (trace)
        Object.assign(events.at(-1)!, {
          crits: result.crits,
          hits: result.count,
          segments: result.segments,
          split: result.split,
        })
      district?.addToShow(actual)
      defeat(i, 'bonus')
      fight.boss.elation4 = previousJoy
      return
    }
    const crit = roll(cfg.seed, sample, +team[i].id, serial, 81504) < borrowed.rate
    const amount =
      fight?.asId && fight.boss.immuneElement4(team[i].c.element)
        ? 0
        : direct({
            raw: n,
            bonus: joy ? 0 : x.bonus + team[i].bonus + allyBonus[i],
            weaken: joy ? 0 : conditions?.weak(i),
            critExtra: expectation ? borrowed.cd * borrowed.rate : crit ? borrowed.cd : 0,
            level: 80,
            enemy: cfg.enemyLevel,
            shred: shred(i) + x.ignore + (g?.ignore ?? 0),
            resistance: effectiveRes(i) - borrowed.pen - (joy ? (axiom?.elationPen ?? 0) : 0),
            vulnerability:
              vuln(team[i].c.element) +
              (g?.vulnerability ?? 0) +
              (fight?.asId && joy ? asDamageTaken(fight.asId, 'elation') : 0),
            broken: hitBroken ?? broken(),
            ignoreToughnessReduction: fight?.ignoreToughnessReduction,
          })
    const before = fight?.dealt ?? total
    talentDamage(i, name, amount, false, tag.additional | (joy ? tag.elation : 0))
    district?.addToShow((fight?.dealt ?? total) - before)
    if (fight) fight.boss.elation4 = previousJoy
  }
  if (fight && modern) {
    fight.effects = (j) => modern.statusFor(j)
    if (trace && !fight.observed) fight.observed = () => team.map((_, i) => modern.actorState(i))
  }
  if (fight && era) {
    fight.effects = (j) =>
      (modern?.statusFor(j) ?? []).concat(era!.status(j), district?.status(j) ?? [])
    if (trace && !conditions)
      fight.observed = () =>
        team.map((_, i) =>
          (modern?.actorState(i) ?? []).concat(era!.actor(i), district?.actor(i) ?? []),
        )
  }
  const observeDebuffs =
    !!era ||
    !!modern ||
    team.some(
      (u) =>
        u.mode === 'gear' &&
        (u.set1 === '117' || u.set2 === '117' || u.passive === '21041' || u.passive === '23047'),
    )
  const shareEquipment = team.some((x) => x.passive === '23035')
  function spend(i: number, n: number) {
    if (n > 0) {
      fight?.peak?.spend(n)
      fight?.boss.siege?.spend(i, n)
      rankSpend(n)
      district?.spent(i, n)
      load.spent(i, n)
      climate?.consume(n)
      modern?.spentPoints(i, n)
    }
  }
  function shatter(i: number, virtual: boolean) {
    if (!virtual && fight?.boss.siege?.war) fight.boss.siege.onBreak(i, bossHooks())
    if (!virtual && fight?.peak) fight.boss.peakBroken()
    if (!virtual && fight?.peak?.choice === 54)
      for (let j = 0; j < 4; j++) if (alive(j)) initiative.advance(j, 5)
    const execute = climate?.onBreak(fight!.index, virtual)
    const c = fight!.foe.pool?.controller
    if (c?.pool?.hidden) c.gap = shift(c.gap, c.target.enemyId === '3004020' ? -15 : -25)
    note?.(virtual ? '虚韧性击破' : '韧性耗尽', team[i].c.name + ' → ' + fight!.name)
    return {
      delay: (modern?.shatter(i) ?? 0) + (climate?.rule?.effect === 'exoVolley' ? 30 : 0),
      execute,
    }
  }
  function effectiveEhr(i: number, a?: ActionKind | 'dot') {
    return team[i].ehr + load.ehr(i, a) + (pela >= 0 && alive(pela) ? 10 : 0)
  }
  function landsFor(i: number, base: number, k: number, a?: ActionKind) {
    return (
      roll(cfg.seed, sample, +team[i].id, states[i].ord, k + 10000 * (fight?.index ?? 0)) <
      base * (1 + effectiveEhr(i, a) / 100) * (1 - (fight?.resistance ?? cfg.enemyRes) / 100)
    )
  }
  function debuffs(): number {
    return (
      Number(slow.turns > 0) +
      Number(defense.turns > 0) +
      (era?.negatives ?? 0) +
      (modern?.negatives ?? 0) +
      (district?.negatives ?? 0) +
      (fight?.statuses ?? 0) +
      (life?.starDebuffs ?? 0) +
      damageStars.extraDebuffs +
      (fight?.passives.extraDebuffs() ?? 0) +
      (climate?.count ?? 0) +
      (legacy?.count ?? 0) +
      load.statuses +
      (special?.count ?? 0)
    )
  }
  function impact(i: number): number {
    return (
      team[i].break +
      (fight?.peak?.choice === 32 ? 60 : 0) +
      (axiom?.breakEffect ?? 0) +
      (era?.impact(i) ?? 0) +
      (fight?.boss.break3(i) ?? 0) +
      (modern?.impact(i) ?? 0) +
      (climate?.breakBonus(i) ?? 0) +
      (i === mei ? tide() : 0) +
      (dest?.breakBonus(i) ?? 0) +
      (team[i].id === '1206' && star(team[i]) >= 4 ? 40 : 0) +
      load.breakBonus(i, team[i].planar === '307' ? speed(i) : 0) +
      (mei >= 0 && alive(mei) ? 20 : 0)
    )
  }
  function scaled(i: number, base: number) {
    if (alive(i)) charge(i, (base * regeneration(i)) / 100)
  }
  function effectiveRes(i: number, type = team[i].c.element) {
    return (
      (cfg.encounter?.elemental?.[
        type as keyof NonNullable<NonNullable<Config['encounter']>['elemental']>
      ] ??
        fight?.peak?.res(fight.foe, type) ??
        fight?.fiction?.resistance(fight.index, type) ??
        (fight?.asId && fight.target.enemyId
          ? asResistance(fight.asId, fight.target.enemyId, type)
          : undefined) ??
        fight?.target.resistance ??
        fight?.foe.profile?.elemental[type] ??
        cfg.resistance) +
      (axiom?.enemyRes?.[type] ?? 0) -
      (fight?.peak?.penetration(i) ?? 0) -
      value(i, 'pen') -
      (district?.res(type) ?? 0) +
      (fight?.boss.res4(type) ?? 0) -
      (era?.res(i) ?? 0) -
      (modern?.res(type) ?? 0) -
      (special?.res(type) ?? 0) -
      (legacy?.resPen() ?? 0) -
      (life?.starResistance ?? 0)
    )
  }
  function vuln(
    type = '',
    a: ActionKind | 'dot' | undefined = actionContext,
    elation = fight?.boss.elation4,
  ) {
    return (
      cfg.vulnerability +
      (fight?.peak?.vulnerability(fight.foe) ?? 0) +
      (fight?.fiction?.vulnerability(av, elation) ?? 0) +
      (elation ? (axiom?.elationVuln ?? 0) : 0) +
      (district?.vuln ?? 0) +
      (era?.vulnerability ?? 0) +
      (fight?.boss.vulnerability() ?? 0) +
      (modern?.vuln(contextSlot, a) ?? 0) +
      (fight?.vulnerable ?? 0) +
      (fight?.passives.vulnerability() ?? 0) +
      (fight?.foe.fragile.turns ? (fight.target.enemyId === '8015020' ? 50 : 10) : 0) +
      (legacy?.vuln(a) ?? 0) +
      (fight?.target.enemyId === '8015010' ? 900 : 0) +
      load.vulnerability +
      (special?.fireVulnerability(type) ?? 0)
    )
  }
  if (fight && life) {
    if (era && conditions && warehouse(cfg)) era.memo.onControl = () => conditions.controlLanded()
    fight.hasControl = (name) =>
      name === '禁锢' ? !!special?.imprisoned : name === '冻结' ? !!special?.frozen : false
    fight.bonusEhr = (i) => effectiveEhr(i, i === contextSlot ? actionContext : undefined) - team[i].ehr
    cleanse.resistOnce = (i) => life.resistOnce(i)
    life.hooks = {
      sprites: era?.memo,
      hpBonus: (i) =>
        (era?.hpBonus(i) ?? (team[i].baseHp * load.hpPct(i)) / 100) + fight.boss.rainbowHP3(i),
      zeroDefense: (i) => era?.penalize === i,
      divert: (i, n) => {
        const afterDragon = era?.divert(i, n) ?? n
        const remaining = district?.divert(afterDragon) ?? afterDragon
        if (life.roleMeter && remaining < afterDragon)
          life.roleMeter.add(
            team.findIndex((m) => m.id === '1503'),
            i,
            afterDragon - remaining,
          )
        return remaining
      },
      rescue: (i) => !!era?.rescue(i) || !!district?.rescue(i) || fight.boss.eclipse3(i),
      shieldBonus: (i) => load.shieldBonus(i),
      incomingHeal: (i) =>
        load.incomingHeal(i) +
        (district?.furnaceActive && team[i].id === '1507' ? 50 : 0) +
        (era?.incoming(i) ?? 0),
      taunt: () =>
        era?.ally.findIndex((x) => x.has('嘲讽')) !== undefined && era!.ally.some((x) => x.has('嘲讽'))
          ? era!.ally.findIndex((x) => x.has('嘲讽'))
          : (modern?.taunt() ?? -1),
      absent: (i) =>
        !!(era?.absent(i) || modern?.absent(i) || fight.boss.eclipsed3(i) || fight.boss.away4(i)),
      endStrike: () => modern?.endStrike(),
      blockControl: (i) => !!(district?.protected(i) || era?.protected(i) || modern?.controlWard(i)),
      resBonus: (i) =>
        (team.some((v, k) => v.id === '1503' && district?.awardCount(k)) ? 50 : 0) +
        (modern?.resistance(i) ?? 0) +
        (team[i].id === '1409' ? 50 : 0),
      healBonus: (i, j) =>
        load.healBonus(i) -
        (fight.peak?.has(92) ? 70 : 0) +
        (team[i].id === '1503' && district ? district.rating(i) * 0.2 : 0) +
        (era?.healBonus(i) ?? 0) +
        (team[i].id === '1409' && life.fraction(j) <= 0.5 ? 25 : 0) +
        (modern?.healBonus(i) ?? 0) -
        (i === j ? 0 : fight.boss.healPenalty()),
      onShield: (i, j, n) => {
        if (n > 0) fight.peak?.assist(i, j)
        load.shielded(i)
        if (n > 0) district?.shield(i, j)
        era?.shield(i, j, n)
      },
      skillPoints: () => sp,
      locked: (j) => fight.foes.some((x) => x.hp > 0 && x.lock === j && x.grip < 0),
      selectable: (j) => !fight.boss.gripped(j),
      halfHpReduction:
        rules?.pearlPerHit !== false && district && team.some((u) => u.id === '1503')
          ? () => district?.pearlReduction ?? 0
          : undefined,
      damageReduction: (i) =>
        (fight.peak?.mitigation(i) ?? 0) +
        (district?.reduce(i) ?? 0) +
        (era?.reduce(i) ?? 0) +
        (legacy?.mitigation(i) ?? 0) +
        (modern?.mitigate(i) ?? 0),
      barrier: (i) => barrier.delete(i),
      healCap: (i) => Math.max(0, (conditions?.capped(i) ?? 100) - fight.boss.healCap4(i)),
      enemies: () => fight.livingEnemies(),
      advance: (i, pct) => initiative.advance(i, pct),
      onCleanse: (source, target) => cleanse.clean(source, target),
      vulnerability: (i) =>
        (fight.peak?.shieldPenalty(fight, i) ?? 0) +
        (conditions?.vulnerable(i) ?? 0) +
        fight.boss.personalTaken3(i),
      canAct: (i) => !engaged(i),
      onStrike: (i, fortified) => {
        climate?.hurt(i, 'hit')
        era?.enemyHit(i)
        if (district?.hit(i)) modern?.enemyMarked()
        modern?.struck(i, fortified)
        if (team[i].id === '1404' && has(team[i], 4) && era?.penalize === i)
          life.heal(i, i, life.max[i] * 0.1, 'talent')

        legacy?.lost(i)
        if (casting) conditions?.struck(i, casting.ordinal)
        if (casting?.effect)
          for (let k = 0; k < casting.repeats[i]; k++)
            conditions?.apply(
              i,
              casting.effect,
              casting.source,
              casting.ordinal + k * 1000,
              casting.atk,
            )
        cleanse.struck(
          i,
          fight.enemyTurns,
          (dest?.transformed(i) ? 35 : 0) + (special?.yanRes(i) ?? 0) + life.starRes(i),
        )
      },
      ehr: (i) => effectiveEhr(i, 'skill'),
      atk: (i) => offensive(i).atk,
      charge: (i, base, scale) => (scale ? scaled(i, base) : charge(i, base)),
      defPct: (i) =>
        (modern?.status(i, 'def') ?? 0) +
        (dest?.defPct(i) ?? 0) +
        (i === asta ? fight.astaDefense : 0) +
        load.defPct(i) -
        (conditions?.defenseLoss(i) ?? 0),
      tauntPct: (i) => load.tauntPct(i) + (dest?.tauntPct(i) ?? 0) + (special?.lessAggro(i) ?? 0),
      enemyRes: () => fight.resistance,
      onLose: (i, n, kind) => {
        fight.boss.lose3(i, n, kind)
        era?.loss(i, n, kind)
        district?.loss(i, n, kind)
        if (n > 0 && kind === 'cost') climate?.hurt(i, 'cost')
        if (kind === 'cost') legacy?.lost(i)
        if (n > 0) modern?.loss(i)
        dest?.lost(i, n)
        load.loss(i, n, kind)
        if (n > 0) special?.lost(i, kind)
      },
      onHeal: (source, j, n, nominal) => {
        if (nominal > 0) fight.peak?.assist(source, j)
        fight.boss.heal3(j, n)
        era?.heal(source, j, n, nominal)
        if (nominal > 0) district?.shield(source, j)
        dest?.healed(j, n)
        load.healed(source, j, n, nominal)
      },
      note,
    }
  }
  function markDan(index: number) {
    if (team[index].id === '1002' && danCooldown === 0) danReady = true
  }
  function partyBonus(i: number, element: string) {
    return team.reduce((v, u, j) => {
      if (u.mode !== 'gear' || !alive(j)) return v
      return (
        v +
        (u.planar === '312' && i !== j && u.c.element === team[i].c.element ? 10 : 0) +
        (u.cone === '21011' && u.c.path === '同谐' && u.c.element === element ? 9 + u.rank * 3 : 0)
      )
    }, 0)
  }
  let allyBonus = team.map((x, i) => partyBonus(i, x.c.element))
  // 智能候选保持其预设受益者。自动策略在每次对友方施放前重新选择可用队友。
  function recipient(i: number, action: 'skill' | 'ult') {
    if (smart) return carry
    const sparkle = action === 'skill' ? district?.sparkleTarget(i) : undefined
    if (sparkle !== undefined && sparkle >= 0) return sparkle
    return autoCarry(
      team,
      i,
      (j) => alive(j) && !fight?.boss.gripped(j) && !modern?.absent(j),
      carry,
      action,
    )
  }
  function targetFor(action: ActionKind, unit: Unit) {
    if (!fight) return 0
    if (unit.id === '1308' && action === 'ult' && (fight.target.priority ?? 'auto') === 'auto') {
      const j = modern?.redTarget() ?? -1
      if (j >= 0) return j
    }
    const alternative =
      ((fight?.target.priority ?? 'auto') === 'auto' ? district?.aim(unit.id, action) : undefined) ??
      era?.aim(unit.id, action)
    if (alternative !== undefined) return alternative
    const fixed = modern?.locked(unit.id)
    if (fixed !== undefined) return fixed
    if (smart) return chooseTarget(fight, unit, action)
    if (modern && unit.c.release.startsWith('2.')) {
      const second = auto2Target(
        fight,
        unit,
        action,
        unit.id === '1225'
          ? modern.ally[fight.slots[unit.id]].has('炽灼')
          : !modern.canUlt(fight.slots[unit.id]),
        modern.pocketCount,
      )
      if (second !== undefined) return second
    }
    return chooseTarget(fight, unit, action, {
      debuffs: (j) => {
        const old = fight.index
        focus(j)
        const n = debuffs()
        focus(old)
        return n
      },
      enhancedBlast:
        (action === 'skill' && unit.id === '1212' && dest?.transformed(fight.slots[unit.id])) ||
        (action === 'basic' &&
          ((unit.id === '1213' && (enhancement?.dragonLevel ?? 0) >= 2) ||
            (unit.id === '1201' && enhancement?.tilesReady))),
    })
  }
  function needsPoint(j: number) {
    const unit = team[j]
    if (!unit || dest?.inHellscape(j) || dest?.transformed(j)) return false
    if (
      era &&
      (((unit.id === '1402' || unit.id === '1415') && era.memo.active(j)) ||
        (unit.id === '1014' && !era.canUlt(j)) ||
        (unit.id === '1404' && era.skill(j, 0, false)))
    )
      return false
    if (unit.id === '1213') return !enhancement?.canMaximize(0)
    if (unit.id === '1201' && enhancement?.tilesReady) return false
    if (unit.id === '1111' && special?.lukaEnhanced) return false
    return (unit.p.skillCost ?? 1) > 0
  }
  // 面板输入的增伤按本属性处理。非雷角色只继承明确的通用加成和雷伤。
  const lightningBase = team.map((owner) =>
    owner.c.element === '雷'
      ? owner.bonus
      : owner.effects.reduce(
          (sum, e) =>
            sum +
            (e.stat === 'bonus' && ((e.on && !e.element) || (e.element === 'Thunder' && !e.when))
              ? e.value
              : 0),
          0,
        ),
  )
  function buff(i: number, key: BuffKey, value: Buff) {
    if (clock && value.turns !== 99)
      clock.add(
        states[i].buffs[key] ? '刷新增益' : '获得增益',
        team[i].c.name + ' · ' + durationNames[key] + ' ' + value.turns + ' 回合',
      )
    // 单体增益不自动传递。群体效果只登记给施放时在场的忆灵。
    if (era && ['haste', 'messenger', 'bronya', 'huohuo'].includes(key))
      era.memo.get(i)?.buff.set(durationNames[key], value.turns, {
        spd: value.spd,
        atk: value.atk,
        cd: value.cd,
        bonus: value.bonus,
      })
    states[i].buffs[key] = value
    states[i].dirty = true
  }
  function all(key: BuffKey, value: Buff) {
    states.forEach((_, i) => buff(i, key, { ...value }))
  }
  function removeBuff(st: ReturnType<typeof state>, key: BuffKey) {
    if (st.buffs[key]) {
      delete st.buffs[key]
      st.dirty = true
    }
  }
  // 同一时点常需读取多种增益。只在增加、刷新或移除后按原插入顺序重算一次。
  // 不能用加减差值更新，以免边界速度因浮点舍入变化。
  function value(i: number, key: 'atk' | 'bonus' | 'cd' | 'pen' | 'crit' | 'spd') {
    const st = states[i],
      v = st.sums
    if (st.dirty) {
      v.atk = v.crit = v.cd = v.bonus = v.spd = v.pen = 0
      for (const k in st.buffs) {
        const x = st.buffs[k as BuffKey]!
        v.atk += x.atk ?? 0
        v.crit += x.crit ?? 0
        v.cd += x.cd ?? 0
        v.bonus += x.bonus ?? 0
        v.spd += x.spd ?? 0
        v.pen += x.pen ?? 0
      }
      st.dirty = false
    }
    return v[key]
  }
  const hasKeel = team.some((v) => v.planar === '310')
  function speed(i: number): number {
    return Math.max(
      1,
      team[i].spd +
        (fight?.peak?.choice === 45 && !fight.boss.peakSideHero(i) ? 0.4 * team[i].c.spd : 0) +
        ((royalShift?.[i] ?? 0) * team[i].c.spd) / 100 -
        (team[i].c.spd * (cleanse.slow(i) + (conditions?.slow(i) ?? 0))) / 100 +
        (district?.speed(i) ?? 0) +
        (era?.speed(i) ?? 0) +
        (team[i].c.spd * (fight?.boss.heroSpeed3(i) ?? 0)) / 100 +
        (modern?.speed(i) ?? 0) +
        damageStars.speed(i) +
        load.speed(i) +
        (special?.speed(i) ?? 0) +
        (life?.starSpeed(i) ?? 0) +
        (mei >= 0 && alive(mei) && i !== mei ? team[i].c.spd * val(team[mei], 'talent') : 0) +
        value(i, 'spd'),
    )
  }
  function offensive(i: number, action?: ActionKind | 'dot', extraCrit = 0) {
    const u = team[i]
    const negatives = debuffs()
    if (life && hasKeel) cdAura = boneAura()
    const gear = load.stats(i, action, negatives)
    if (fight?.peak) {
      gear.bonus += fight.peak.bonus(fight, i, action)
      gear.cd += fight.peak.cd()
      if (fight.peak.choice === 33) gear.atkPct += 40
    }
    const second = modern?.stats(i, action)
    if (second) {
      gear.crit += second.crit
      gear.cd += second.cd
      gear.bonus += second.bonus
      gear.atkPct += second.atkPct
      gear.ignore += second.ignore
    }
    const third = era?.stats(i, action)
    if (third) {
      gear.crit += third.crit
      gear.cd += third.cd
      gear.bonus += third.bonus
      gear.atkPct += third.atkPct
      gear.ignore += third.ignore
    }
    const fourth = district?.stats(i, action)
    if (fourth) {
      gear.crit += fourth.crit + (fight?.boss.crit4(i) ?? 0)
      gear.cd += fourth.cd + (fight?.boss.cd4(i) ?? 0)
      gear.bonus += fourth.bonus
      gear.atkPct += fourth.atkPct
      gear.ignore += fourth.ignore
    }
    const ranks = damageStars.stats(i, action)
    gear.crit += ranks.crit
    gear.cd += ranks.cd
    gear.bonus += ranks.bonus
    gear.atkPct += ranks.atkPct
    gear.ignore += ranks.ignore
    const role = special?.offense(i, action, negatives)
    const sustain = life?.starOffense(i)
    const cd =
      u.cd +
      (sustain?.cd ?? 0) +
      gear.cd +
      (role?.cd ?? 0) +
      cdAura +
      value(i, 'cd') +
      (fight?.cdBonus(i) ?? 0) +
      (fight?.boss.siege?.critDamage(i) ?? 0)
    const tier = hasCone(u, '23001')
      ? Math.min(6, Math.max(0, Math.floor((speed(i) - 100 + EPS) / 10)))
      : 0
    const crit =
      u.crit +
      (sustain?.crit ?? 0) +
      gear.crit +
      (role?.crit ?? 0) +
      extraCrit +
      (fight?.critBonus(i) ?? 0) +
      value(i, 'crit') +
      (u.mode === 'gear' && u.planar === '305' && u.cd + cdAura >= 120 && states[i].attacks === 0
        ? 60
        : 0)
    let atkPct =
      (mei >= 0 && alive(mei) && has(team[mei], 2) && broken() ? 40 : 0) +
      (legacy?.atkPct(i) ?? 0) +
      chorus +
      gear.atkPct +
      (role?.atkPct ?? 0) +
      (fight?.attackBonus(u) ?? 0)
    for (const j of fleets) if (alive(j) && speed(j) >= 120) atkPct += 8
    const affinity =
      (fight && asta >= 0 && alive(asta) && u.c.element === '火' ? 18 : 0) +
      (fight && yukong >= 0 && alive(yukong) && u.c.element === '虚数' ? 12 : 0)
    let bonus =
      (i === yukong && has(u, 4) && states[i].buffs.yukong ? 30 : 0) +
      affinity +
      (fight?.boss.bonus3(i) ?? 0) +
      memoTeamBonus() +
      (axiom?.physical && u.c.element === '物理' ? axiom.physical : 0) +
      (legacy?.bonus(i, action) ?? 0) +
      gear.bonus +
      (sustain?.bonus ?? 0) +
      (role?.bonus ?? 0) +
      (bronya >= 0 && alive(bronya) ? 10 : 0) +
      value(i, 'bonus')
    const debuffCount = negatives
    if (hasCone(u, '20011') && (slow.turns > 0 || special?.slowed || fight?.has('禁锢')))
      bonus += 18 + 6 * u.rank
    if (hasCone(u, '21001')) bonus += Math.min(3, debuffCount) * (9 + 3 * u.rank)
    if (hasCone(u, '23004') && debuffCount) bonus += 20 + 4 * u.rank
    let jointBonus = 0
    let basic = u.basicBonus,
      skill = u.skillBonus,
      ult = u.ultBonus,
      followBonus =
        u.followBonus +
        (action === 'follow' ? load.followBonus(i, cd - load.targetCD(i, negatives)) : 0)
    if (dynamic[i].length) {
      const snapshot = {
        spd: speed(i),
        crit: crit - load.targetCrit(i, negatives),
        ehr: effectiveEhr(i),
        res: u.res,
        def: u.def,
      }
      for (const e of dynamic[i]) {
        const diff = (Number(applies(e.when!, snapshot)) - Number(e.on)) * e.value
        switch (e.stat) {
          case 'followBonus':
            followBonus += diff
            // 萨尔索图的「终结技或追加攻击」为同一条效果，两个标签同时成立仅生效一次。
            if (e.from === '306') jointBonus = Number(e.on) * e.value + diff
            break
          case 'atkPct':
            atkPct += diff
            break
          case 'bonus':
            bonus += diff
            break
          case 'basicBonus':
            basic += diff
            break
          case 'skillBonus':
            skill += diff
            break
          case 'ultBonus':
            ult += diff
            break
        }
      }
    }
    return {
      affinity,
      transferCD: cd - (modern?.derivedCD(i) ?? 0) - load.targetCD(i, negatives),
      ignore: gear.ignore,
      pen:
        (fourth?.pen ?? 0) +
        (fight?.boss.pen4(i) ?? 0) +
        (third?.pen ?? 0) +
        (role?.pen ?? 0) +
        ranks.pen +
        (second?.pen ?? 0),
      jointBonus,
      followBonus,
      atk:
        u.atk +
        (fight?.boss.atk4(i) ?? 0) +
        (fourth?.atk ?? 0) +
        (third?.atk ?? 0) +
        (second?.atk ?? 0) +
        (life?.atkBonus(i) ?? 0) +
        (u.baseAtk * atkPct) / 100 +
        value(i, 'atk'),
      cd:
        cd +
        // 饮月「起蛰」按当前受击者分别取值，含开场秘技。目标独有暴伤不向队友传递。
        (u.id === '1213' && fight?.gauge.weak('虚数') ? 24 : 0) +
        (modern?.status(i, 'crit') && team.some((u) => u.id === '1313' && has(u, 6))
          ? Math.max(0, crit - 100) * 2
          : 0),
      // 试算只影响暴击判定，不能触发装备门槛、溢出暴击转暴伤或绕过禁止暴击。
      rate: fight && !fight.boss.canCrit3(i) ? 0 : Math.min(1, (crit + (trial?.crit[i] ?? 0)) / 100),
      bonus,
      tier,
      basic: basic + tier * (5 + u.rank),
      skill: skill + tier * (5 + u.rank),
      ult,
    }
  }
  function memoTeamBonus() {
    return axiom?.memoTeamBonus && (era?.memo.count ?? 0) >= 3 ? axiom.memoTeamBonus : 0
  }
  function memoStats(i: number, m: import('./memosprite').Spirit, basic: boolean) {
    const panel = era!.memoPanel(m, basic)
    panel.bonus += memoTeamBonus() + (district?.flagBonus ?? 0)
    if (fight?.peak) {
      panel.bonus += fight.peak.bonus(fight, i, basic ? 'basic' : 'skill')
      panel.cd += fight.peak.cd(true)
    }
    const shared = modern?.memoAura(i)
    panel.bonus +=
      (states[i].buffs.mei?.bonus ?? 0) + (shared?.bonus ?? 0) + (bronya >= 0 && alive(bronya) ? 10 : 0)
    panel.cd += shared?.cd ?? 0
    panel.atk +=
      (shared?.atk ?? 0) +
      (team[i].baseAtk * ((fight?.attackBonus(team[i]) ?? 0) + (shared?.atkPct ?? 0))) / 100
    panel.pen += shared?.pen ?? 0
    if (!fight?.boss.canCrit3(i) && fight) panel.rate = 0
    else if (trial) panel.rate = Math.min(1, panel.rate + trial.crit[i] / 100)
    return { ...panel, jointBonus: 0 }
  }
  function regeneration(i: number): number {
    const s = states[i],
      u = team[i]
    const layers = Number(!!s.buffs.roar0) + Number(!!s.buffs.roar1)
    return (
      u.err -
      (fight?.peak?.regen(i) ?? 0) +
      (u.id === '1509' && has(u, 4) ? 20 : 0) +
      (modern?.status(i, 'err') ?? 0) +
      (u.id === '1009' && has(u, 4) && (fight?.charging ?? 0) >= 2 ? 15 : 0) +
      (u.id === '1209' && star(u) >= 2 && special?.soulActive(i) ? 10 : 0) +
      (fight?.boss.regen3(i) ?? 0) +
      load.regen(i) +
      layers * (5 + u.rank)
    )
  }
  function charge(i: number, n: number) {
    if (!alive(i)) return
    if (specialResource(team[i].id)) return
    const before = states[i].energy
    states[i].energy = Math.max(
      before,
      Math.min(district?.cap(i) ?? era?.energyCap(i) ?? team[i].cap, before + n),
    )
    if (states[i].energy > before) fight?.boss.lockRelease3?.(i, states[i].energy - before)
    era?.energy(i, states[i].energy - before)
    district?.energy(i, states[i].energy - before, before)
    if (team[i].id === '1310' && before < team[i].cap && states[i].energy >= team[i].cap) {
      for (let r = 0; r < 16 && cleanse.clean(i, i); r++) {}
    }
    if (
      observeEnergy &&
      yukong >= 0 &&
      alive(yukong) &&
      has(team[yukong], 2) &&
      before < team[i].cap - EPS &&
      states[i].energy >= team[i].cap - EPS &&
      !fullTriggers.has(i)
    ) {
      fullTriggers.add(i)
      if (i !== yukong) {
        scaled(yukong, 5)
        clock?.add('气冲斗牛', team[i].c.name + ' 满能，驭空回能')
      }
    }
  }
  function shred(i: number) {
    return (
      cfg.shred +
      (district?.shred ?? 0) +
      (era?.shred ?? 0) +
      (modern?.shred() ?? 0) +
      (fight?.boss.defenseLoss() ?? 0) +
      (fight?.passives.shred() ?? 0) +
      (fight?.target.enemyId === '8002050' ? -50 : fight?.foe.rooted ? -200 : 0) +
      (climate?.loss(1) ?? 0) +
      (legacy?.shred() ?? 0) +
      (states[i].buffs.meiUlt && has(team[mei], 1) ? 20 : 0) -
      cleanse.defense +
      load.shred +
      (special?.shred ?? 0) +
      team[i].ignore +
      (defense.turns > 0 && pela >= 0 ? pct(team[pela], 'ult', 1) : 0) +
      (fight && four(team[i], '116') ? Math.min(3, fight.activeDots) * 6 : 0)
    )
  }
  function tickDamage(
    i: number,
    ratio: number,
    limit: number,
    byDef = false,
    effect = '',
    hitBroken?: boolean,
  ) {
    const u = team[i],
      p = offensive(i, 'dot')
    const elem =
      u.id === '1410' ? era!.dotType(effect) : byDef ? '火' : effect === '游丝' ? '雷' : u.c.element
    if (fight?.asId && fight.boss.immuneElement4(elem)) return 0
    const elementBonus =
      elem === u.c.element
        ? u.bonus + allyBonus[i]
        : partyBonus(i, elem) +
          (elem === '火' && asta >= 0 && alive(asta) ? 18 : 0) -
          p.affinity +
          u.effects.reduce(
            (n, e) =>
              n +
              (e.stat === 'bonus' &&
              ((e.on && !e.element) || (e.element === (elem === '火' ? 'Fire' : 'Thunder') && !e.when))
                ? e.value
                : 0),
            0,
          )
    return direct({
      weaken: conditions?.weak(i),
      raw: Math.min(limit, ((byDef ? (life?.defense(i) ?? u.def) : p.atk) * ratio) / 100),
      bonus:
        elementBonus +
        p.bonus +
        (u.id === '1210' && fight!.has('灼烧') ? 20 : 0) +
        (kafka >= 0 && alive(kafka) && has(team[kafka], 2) ? 33 : 0) +
        (hasCone(u, '21008') ? 18 + 6 * u.rank : 0),
      level: 80,
      enemy: cfg.enemyLevel,
      shred: shred(i) + p.ignore + (effect === '奥迹' ? 20 : 0),
      critExtra: 0,
      resistance: effectiveRes(i, elem) - p.pen - (fight?.peak?.choice === 22 ? 40 : 0),
      vulnerability: vuln(elem, 'dot') + fight!.dotVulnerability + load.dotVulnerability(i),
      broken: hitBroken ?? broken(),
    })
  }
  function log(
    slot: number,
    action: string,
    reason: string,
    target: string,
    damage: number = 0,
    frame: Partial<Frame> = {},
  ) {
    if (!trace) return
    if (action !== '敌方攻击')
      clock?.add(
        action,
        (slot < 4 ? team[slot].c.name : action === '阿哈结算' ? '阿哈时刻' : '敌方') + ' · ' + reason,
        events.length,
      )
    events.push({
      av,
      slot,
      name:
        slot < 4
          ? team[slot].c.name
          : action === '虚构叙事'
            ? '虚构叙事'
            : action === '阿哈结算'
              ? '阿哈时刻'
              : action === '记忆紊流'
                ? '记忆紊流'
                : (fight?.name ?? '敌方'),
      action,
      reason,
      target: target === '敌方' && fight?.multiple ? '敌方 ' + fight.targetNumber : target,
      sp,
      energy: states[slot]?.energy ?? 0,
      damage,
      extra: 0,
      extraOwner: null,
      crits: 0,
      hits: 0,
      total,
      speed: slot < 4 ? speed(slot) : action === '阿哈结算' ? (district?.ahaSpeed ?? 80) : enemySpeed(),
      energyTeam: states.map((st) => st.energy),
      ...(!fight && district?.up && { fixedElationUp: true }),
      frame: fight?.snapshot(frame),
    })
  }
  let extraTurns = 0,
    insideExtra = false
  let lastDefeated = 0
  // 只在实际死亡时结算击杀收益。阶段耗尽、复起、休眠和撤退各有独立的收尾流程。
  function lethal(j: number) {
    const f = fight?.foes[j]
    if (
      !fight ||
      !f ||
      f.hp > 0 ||
      f.retired ||
      f.rebirth ||
      fight.hasMoreBars(j) ||
      fight.passives.willRebirth(j)
    )
      return false
    if (
      f.target.enemyId === '8012210' &&
      fight.foes[fight.boss.linked(j)]?.target.enemyId === '8015020'
    )
      return false
    return true
  }
  function defeat(i: number, action: ActionKind | 'dot' | 'bonus' | 'chain') {
    const shared = fight?.boss.mirroredKill3?.() ?? -1
    if (fight && shared >= 0 && shared !== fight.index) {
      const prev = fight.index
      focus(shared)
      defeat(i, action)
      focus(prev)
    }
    if (
      !fight ||
      fight.foe.retired ||
      fight.hp > 0 ||
      (fight.multiple ? fight.foe.killed : lastDefeated === fight.targetNumber)
    )
      return
    if (fight.hasMoreBars()) return
    if (fight.passives.deerRebirth()) {
      log(
        4,
        '回生',
        '剧情实验 · 第 ' + fight.passives.rebirthCount() + ' 次回复，未触发击杀收益',
        '自身',
        0,
        { enemyHeal: fight.hp },
      )
      return
    }
    if (fight.boss.sleep()) {
      fight.clearAV = null
      fight.foe.killAV = null
      log(4, '玄莲休眠', '保留 1 点生命，暂停两次行动', '自身')
      return
    }
    if (fight.revive()) {
      clock?.add('濒死判定', fight.name + ' · 消耗复起，取消本次击杀')
      log(4, '复起', '回复最大生命的 50%', '自身', 0, { enemyHeal: fight.hp })
      return
    }
    if (!fight.hasNext && fight.aliveCount === 0 && !fight.foes.some((x) => x.rebirth))
      fight.clearAV ??= av
    fight.foe.killed = true
    fight.fiction?.defeat(fight.index, av, i)
    if (fight.foe.pool) {
      const index = fight.index,
        link = fight.foe.pool
      for (const [j, other] of fight.foes.entries())
        if (other.pool === link && !other.killed && !other.retired && other.hp <= 0) {
          focus(j)
          defeat(i, action)
        }
      focus(index)
    }
    if (fight.peak) {
      const restored = fight.peak.kill(i)
      if (restored && i >= 0 && team[i]) charge(i, restored)
      if (
        fight.peak.has(4) &&
        !fight.hasReserve &&
        !fight.foes.some((x) => x.hp > 0 && x.target.rank === 'elite')
      )
        for (let j = 0; j < fight.foes.length; j++) fight.withdraw(j)
    }
    era?.kill()
    district?.kill(i, actionContext === 'follow')
    modern?.kill()
    if (fight.boss.active) fight.boss.defeated(fight.index, bossHooks(), i, action)
    fight.settleClear(av)
    lastDefeated = fight.targetNumber
    const granted = fight.passives.defeated(i, action)
    if (legacy) {
      const back = fight.index
      legacy.kill(i, weatherHooks)
      focus(back)
    }
    if (granted)
      team.forEach((_, j) => {
        if (alive(j)) charge(j, granted)
      })
    if (action === 'chain') {
      const e = trace ? events.at(-1) : undefined
      if (e?.frame) e.frame = fight.snapshot(e.frame)
      clock?.add('敌方连锁', fight.name + ' 生命归零，不计入队员击杀')
      if (fight.index === fight.debtIndex) {
        damageStars.moveDebt()
        fight.debtIndex = -1
      }
      return
    }
    clock?.add('击杀判定', '目标 ' + lastDefeated + ' 生命归零 · ' + team[i].c.name + ' 收尾')
    const healBefore = fight.life.healed
    scaled(i, fight.stage?.mode === 'pf' ? 5 : 10)
    if (axiom?.killAdvance) initiative.advance(i, axiom.killAdvance)
    if (!tiradeUsed && has(team[ting], 2) && states[i].buffs.benediction) {
      tiradeUsed = true
      scaled(i, 5)
    }
    load.onKill(i, action === 'dot')
    const butterflyKill = damageStars.killed(i, action)
    if (special?.killed(i, action, insideExtra)) extraTurns++
    if (butterflyKill && fight.hasNext && !insideExtra) {
      const seele = fight.slots['1102']
      if (special?.resurgence(seele, 'skill', false)) {
        extraTurns++
        clock?.add('乱蝶 · 再现', '标记目标被消灭，触发一次再现')
      }
    }
    if (trace) {
      const e = events.at(-1)
      if (e && e.frame) {
        e.energyTeam = states.map((st) => st.energy)
        if (e.slot < 4) e.energy = states[e.slot].energy
        e.sp = sp
        e.frame = fight.snapshot({
          ...e.frame,
          hp: [...fight.life.hp],
          maxHP: [...fight.life.max],
          shield: [...fight.life.shield],
          healing: e.frame.healing + fight.life.healed - healBefore,
        })
      }
    }
    if (fight.multiple && fight.index === fight.debtIndex) {
      damageStars.moveDebt()
      fight.debtIndex = -1
    }
    if (fight.replace()) {
      cursor.gap = 10000
      slow.set(0)
      defense.set(0)
      special?.newTarget()
      era?.spawn()
      modern?.spawn()
      load.newTarget()
      cleanse.newTarget()
      damageStars.newTarget()
      life?.clearEnemy()
      clock?.add('新目标补位', '目标 ' + fight.targetNumber + ' · 新目标行动路程 10000，队伍时钟不重置')
    }
  }
  // 结界的额外物理持续伤害共用单次攻击上限。海洋之诗的特殊触发不遍历目标身上的持续状态。
  function zoneEcho(effect: string, trigger: string, hits = 1, afterHitBroken?: readonly boolean[]) {
    if (!fight || !era) return
    const target = fight.foe.instance
    for (let j = 0; j < hits; j++) {
      if (fight.done || fight.targetGone || fight.foe.instance !== target) break
      const echo = era.dotEcho(effect)
      if (!echo) break
      const name = '海瑟音 · 结界'
      tickAll(
        [
          {
            slot: echo.slot,
            damage: tickDamage(echo.slot, echo.ratio, Infinity, false, name, afterHitBroken?.[j]),
            effect: name,
          },
        ],
        trigger,
      )
    }
  }
  function tickAll(ticks: Tick[], trigger: string) {
    if (!fight) return
    for (const tick of ticks) {
      if (fight.done) break
      const ice = tick.effect === '冻结' || tick.effect === '纠缠'
      if (fight.targetGone) break
      const value = tick.damage * (ice ? 1 : (era?.dotFactor ?? 1))
      const dmg = fight.deal(
        ice ? 'breakDamage' : tick.fromBreak && tick.effect === '裂伤' ? 'breakBleed' : 'dot',
        value,
        av,
        false,
        tick.fromBreak ? tag.break : 0,
      )
      era?.record(tick.slot, dmg)
      states[tick.slot].damage += dmg
      total = fight.dealt
      if (!ice && fight.fiction)
        fight.fiction.dot(fight.index, value * (1 + fight.fiction.dotVulnerability() / 100))
      fight.burnTrigger(tick)
      if (!ice) modern?.dot(tick.effect, trigger === '回合开始')
      const src = team[tick.slot]
      if (
        has(src, 4) &&
        ((src.id === '1210' && tick.effect === '灼烧') ||
          (src.id === '1005' && (tick.effect === '触电' || tick.effect === '游丝')))
      )
        scaled(tick.slot, 2)
      log(tick.slot, ice ? '击破结算' : '持续伤害', tick.effect + ' · ' + trigger, '敌方', dmg, {
        breakDamage: ice ? dmg : 0,
      })
      if (legacy) {
        const back = fight.index
        legacy.transfer(dmg, weatherHooks)
        focus(back)
      }
      if (era && !ice && !fight.targetGone) zoneEcho(tick.effect, '持续伤害联动')
      if (tick.effect === '奥迹' && trigger === '回合开始' && fight.multiple) {
        const center = fight.index,
          live = fight.foes.map((x, j) => (x.hp > 0 || j === center ? j : -1)).filter((j) => j >= 0)
        const pos = live.indexOf(center)
        for (const j of [live[pos - 1], live[pos + 1]])
          if (j !== undefined) {
            focus(j)
            tickAll(
              [
                {
                  ...tick,
                  effect: '奥迹扩散',
                  damage: tickDamage(tick.slot, pct(src, 'talent', 4), Infinity, false, '奥迹'),
                },
              ],
              '相邻目标',
            )
          }
        focus(center)
      }
      if (!fight.hp) {
        defeat(tick.slot, ice ? 'bonus' : 'dot')
        break
      }
    }
  }
  let continuedTurn = -1
  // 连喷会多次施放技能，但焰息与主动尾爆只提交一次攻击。记录实际命中实例，
  // 包括没有被收尾弹射选中的敌人，避免补位或换阶段继承上一条血的命中。
  let breathTargets: Map<number, number> | undefined
  function cast(
    i: number,
    a: Action,
    reason: string,
    follow?: Follow,
    care = -1,
    shortUlt = false,
    resurgence = false,
    forcedIndex?: number,
  ) {
    if (!alive(i) || fight?.done) return
    // 决策快照仅记录可自主选择的动作。被动追击与受控强制行动不计作自动判断。
    const observed = inputs?.[fight?.wave ?? 1]?.[i]?.[states[i].ord]
    const armorEpoch = fight?.king?.beforeAttack()
    const decision =
      trace && !follow && !/^(怒噪|嘲讽|支配|言灵)/.test(reason)
        ? {
            kind: a,
            beforeSP: sp,
            beforeEnergy: states[i].energy,
            method: smart ? ('smart' as const) : ('auto' as const),
          }
        : undefined
    const extra3 = (follow as Extra3 | undefined)?.third as FourthMove | undefined
    if (extra3?.stageElation && fight) {
      // 关卡自身的欢愉技不能借用队员的暴击、光锥、追击被动或击杀回能。
      const prior = fight.index,
        old = fight.boss.elation4
      const count = pureFictionElation.hits
      const ordinal = enemyRoll++
      const raw =
        elationBase(
          fight.peak?.choice === 43 ? 450 : pureFictionElation.percentPerHit,
          0,
          extra3.joy ?? 0,
        ) * (extra3.factor ?? 1)
      fight.boss.elation4 = true
      for (let k = 0; k < count; k++) {
        const pool = fight.selectable()
        if (!pool.length) break
        const j = pool[Math.floor(roll(cfg.seed, sample, 74323, ordinal, k) * pool.length)]
        focus(j)
        const value = direct({
          raw,
          level: 80,
          enemy: cfg.enemyLevel,
          bonus: 0,
          critExtra: 0,
          shred:
            cfg.shred +
            (fight.passives.shred() ?? 0) +
            (modern?.shred() ?? 0) +
            (era?.shred ?? 0) +
            load.shred +
            (special?.shred ?? 0) +
            (defense.turns > 0 && pela >= 0 ? pct(team[pela], 'ult', 1) : 0),
          resistance:
            (fight.peak?.res(fight.foe, '虚数') ??
              fight.fiction?.resistance(j, '虚数') ??
              fight.foe.profile?.elemental.虚数 ??
              0) -
            (modern?.res('虚数') ?? 0) -
            (special?.res('虚数') ?? 0),
          vulnerability: vuln('虚数'),
          broken: broken(),
        })
        const before = fight.dealt
        manageDamage(
          j,
          value,
          (fight.peak ? '欢愉瞬间' : '战熄潮平') + ' · 虚数欢愉伤害 ' + (k + 1) + ' / ' + count,
          'turbulence',
          false,
          tag.elation,
        )
        district?.addToShow(fight.dealt - before)
      }
      fight.boss.elation4 = old
      focus(prior)
      return
    }
    const sprite = extra3?.memo
    if (fight?.boss.active) {
      fight.boss.elation4 = extra3?.joy !== undefined
      fight.boss.actor3(i)
      fight.boss.beginAttack()
      fight.boss.sprite4 = !!sprite
    }
    const continuing =
      (extra3?.tag === '焰息' && !extra3.turn) || (extra3?.tag === '龙息终结' && !!breathTargets)
    if (!continuing) fight?.boss.siege?.beginAttack()
    if (!continuing && extra3?.kind !== 'joint') {
      climate?.actionStart()
      era?.actionStart()
    }
    era?.beforeDamage()
    district?.beforeAttack()
    modern?.begin()
    legacy?.before(i)
    const liveShow = !follow && team[i].id === '1501' && a === 'skill'
    const attack: ActionKind = liveShow
      ? 'basic'
      : (extra3?.actual ?? (follow?.asSkill ? 'skill' : follow ? 'follow' : a))
    if (fight?.multiple) {
      fight.ensureDebt()
      const taunt =
        !follow && fight.asId && selectForTaunt(team[i].id, attack) ? fight.boss.silverTaunt(i) : -1
      if (taunt >= 0) note?.('盾像嘲讽', team[i].c.name + ' · 主目标指向第 ' + (taunt + 1) + ' 位')
      const locked =
        taunt >= 0
          ? taunt
          : follow?.summoned && team[i].id === '1112'
            ? fight.debtIndex
            : follow?.targetIndex
      let target =
        locked !== undefined && fight.foes[locked]?.hp > 0
          ? locked
          : (forcedIndex ?? targetFor(attack, team[i]))
      if (
        tactic &&
        !follow &&
        locked === undefined &&
        forcedIndex === undefined &&
        !(modern && modern.locked(team[i].id) !== undefined) &&
        !/^(怒噪|嘲讽|支配|言灵)/.test(reason)
      ) {
        const selected = tactic.target(i, attack, target)
        if (selected !== target && trace) reason += ' · 操作优化选敌'
        target = selected
      }
      if (
        trace &&
        !smart &&
        team[i].id === '1212' &&
        (attack === 'ult' || (attack === 'skill' && dest?.transformed(i))) &&
        (fight.target.priority ?? 'auto') === 'auto'
      ) {
        const live = fight.livingEnemies(),
          k = live.indexOf(target)
        const covered = [live[k - 1], target, live[k + 1]].filter(
          (j) => j !== undefined && !fight.boss.immune(j),
        ).length
        reason += ' · 扩散覆盖 ' + covered + ' 名'
      }
      if (observed?.target !== undefined && forcedIndex === undefined) {
        if (!fight.selectable().includes(observed.target)) throw new Error('录像指定目标已离场')
        target = observed.target
      }
      focus(target)
      if (team[i].id === '1112' && attack === 'skill' && target !== fight.debtIndex) {
        damageStars.moveDebt()
        fight.debtIndex = target
      }
    }
    const marksBefore = fate?.canMark && i !== fate.acheron ? modern?.markedInstances() : undefined
    const oldNeg = observeDebuffs ? debuffs() - load.statuses : 0
    if (attack === 'skill' && !follow) lastSkillUser = i
    contextSlot = i
    actionContext = attack
    // 仅供回放和配装对照，记录选定主目标在出手前的失重，避免把本招施加的状态计入。
    const weightAtStart = trace && special?.weightActive
    const hadSlow = !!slow.turns || !!special?.slowed
    const prevGauge = fight?.gauge.value ?? 0
    const targetID = fight?.targetNumber
    const previousHP = fight?.hp ?? Infinity
    const previousHeal = life?.healed ?? 0
    // 只有真理医生在这里按负面数结算。不能跨命中缓存，首段可能刚施加了新负面。
    if (fight)
      fight.before(
        i,
        attack,
        states[i].ord,
        team[i].id === '1305' && attack === 'skill' ? debuffs() : 0,
      )

    const u = team[i],
      s = states[i],
      p = u.p,
      id = u.id,
      now = trace ? speed(i) : 0

    const dragonRank = follow?.exRank === 'dragon'
    const crimsonRank = follow?.exRank === 'crimson'
    if (dragonRank) buff(i, 'exRank', { turns: 3, bonus: 240 })
    const ult = !follow && a === 'ult',
      skill = !!follow?.asSkill || (!follow && a === 'skill' && !liveShow),
      basic = liveShow || (!follow && a === 'basic')
    let target = '单体靶',
      damage = 0,
      crits = 0,
      count = 0
    const supportIndex =
      (skill && (id === '1101' || id === '1202')) || (ult && (id === '1215' || id === '1202'))
        ? recipient(i, ult ? 'ult' : 'skill')
        : carry
    const fireBasic = basic && life?.fireEnhanced(i)
    // 无敌玩家启动先付 60 隐藏分。关卡笑点、行迹和专锥都在扣费后返还，退出时另行清算。
    if (u.id === '1506' && ult) s.energy = Math.max(0, s.energy - u.cap)
    damageStars.before(i, attack)
    if (ult && fight?.peak) {
      const punch = fight.peak.firstUltimate(i)
      if (punch) district?.punch(punch)
    }
    if (ult) enhancement?.allyUltimate(id)
    if (id === '1008' && star(u) >= 2 && (skill || ult)) cleanse.clean(i, i)
    if (!follow && !ult) beforeAction = -1
    const friend =
      !smart && (skill || ult) && ['1306', '1313', '1224', '1314', '1225'].includes(id)
        ? recipient(i, ult ? 'ult' : 'skill')
        : !smart && skill && id === '1301' && era
          ? auto3Care(fight, i)
          : undefined
    // 锁定施放前的门槛，先扣资源，再让本次召唤或回复生效。
    const ultCost = ult
      ? shortUlt
        ? 90
        : id === '1220'
          ? 6
          : id === '1221'
            ? 120
            : id === '1505'
              ? 240
              : (era?.ultSpend(i) ?? u.cap)
      : 0
    if (ult && axiom?.onUltEfficiency) buff(i, 'axiomUlt', { turns: 3, cd: axiom.onUltCD })
    if (ult && axiom?.ultSkillCD) buff(i, 'axiomSkill', { turns: 2 })
    if (ult && axiom?.ultimatePunchline) district?.punch(axiom.ultimatePunchline)
    if (ult) fight?.boss.useUlt3(i)
    const earlyCost = ult && /^[34]\./.test(u.c.release)
    if (earlyCost) {
      load.ultCost(i, ultCost)
      if (id !== '1506') s.energy = Math.max(0, s.energy - ultCost) // 银狼已在开大触发效果前支付
    }
    const prior = era?.before(i, attack, sp, extra3 ? (follow as Extra3) : undefined)
    if (prior && u.c.release.startsWith('3.')) segments3(id, attack, prior, fight?.aliveCount ?? 1)
    const third: FourthMove | undefined =
      (district && (!follow || extra3)
        ? district.move(i, liveShow ? 'skill' : attack, extra3)
        : undefined) ?? prior
    if (third) segments4(id, attack, third, fight?.aliveCount ?? 1)
    district?.before(i, attack, third)
    if (third && district) third.factor = district.damageFactor(i, attack, third)
    const hitElement = third?.element ?? u.c.element
    const joy = third?.joy !== undefined
    const joyEffects = joy ? district?.joyStats(i) : undefined
    if (fight) fight.boss.elation4 = joy
    if (fight?.peak) fight.peak.elationSkill = !!third?.show
    const mod =
      third ?? (u.c.release.startsWith('2.') ? modern?.move(i, attack, sp, follow, friend) : undefined)
    if (
      era &&
      id === '1313' &&
      skill &&
      mod?.buffTo !== undefined &&
      team[mod.buffTo]?.c.path !== '同谐'
    ) {
      if (!guestCasting()) era.pushSummon(mod.buffTo)
      if (!guestCasting()) district?.pull(mod.buffTo)
    }
    if (era && id === '1313' && mod?.buffTo !== undefined) {
      const m = era.memo.get(mod.buffTo)
      if (m && skill)
        m.buff.set('星期日', 2, {
          bonus: pct(u, 'skill', 1) + pct(u, 'skill', 3),
          crit: pct(u, 'talent'),
          ignore: has(u, 1) ? 40 : 0,
        })
      if (m && ult)
        m.buff.set('蒙福者', 3, {
          cd: offensive(i).transferCD * val(u, 'ult', 1) + pct(u, 'ult', 3),
          bonus: has(u, 2) ? 30 : 0,
        })
    }
    const style: Choice =
      mod ??
      special?.before(
        i,
        attack,
        s.ord,
        !!(follow || p[a] || (p.basicHp && basic) || (p.skillHp && skill) || (p.ultHp && ult)),
        shortUlt,
      ) ??
      {}
    const ultTagged =
      crimsonRank ||
      (!ult &&
        has(u, 6) &&
        ((id === '1308' && (basic || skill)) || (id === '1220' && attack === 'follow')))
    const isFua =
      attack === 'follow' ||
      !!style.follow ||
      (attack === 'ult' && team.some((x) => x.id === '1507' && has(x, 2)))
    const gearAction: ActionKind = isFua ? 'follow' : third?.traps !== undefined ? 'basic' : attack
    const destructive = dest?.before(
      i,
      attack,
      sp,
      prevGauge,
      fight?.gauge.max ?? 0,
      s.buffs.mei ? 50 : 0,
      id === '1214' ? impact(i) : u.break,
    )
    if (destructive && fight?.multiple && id === '8001' && ult && fight.aliveCount >= (smart ? 2 : 3)) {
      destructive.label = '终结技·扩散'
      destructive.mult = pct(u, 'ult', 1)
      destructive.toughness = 20
      destructive.bonus += 25
    }
    if (trace && destructive) reason += ' · ' + dest!.describe(i)
    const copied = (follow as (Follow & { copy?: import('./enhanced').EnhancedAttack }) | undefined)
      ?.copy
    const dragonCost = basic && id === '1213' ? enhancement?.dragonLevel : undefined
    const empowered = dragonRank
      ? enhancement!.dragonFollow(sp)
      : (copied ??
        (enhancement && !follow && usesEnhanced(id) && !skill
          ? enhancement.attack(id, ult ? 'ult' : 'basic', sp, false, fight)
          : undefined))
    if (trace && empowered) reason += ' · ' + enhancement!.describe(id)
    const beforeSP = sp
    if (ult) {
      if (!earlyCost) {
        load.ultCost(i, ultCost)
        s.energy = Math.max(0, s.energy - ultCost)
      }
      s.ults++
    } else if (!follow) {
      if (!resurgence && continuedTurn !== i) {
        if (s.firstOrder < 0) s.firstOrder = naturalOrder
        naturalOrder++
        s.turns++
        s.gap = 10000
      }
      sp = mod
        ? Math.min(availableSP(), sp - (mod.cost ?? 0))
        : destructive
          ? destructive.sp
          : empowered
            ? empowered.sp
            : skill
              ? sp - (p.skillCost ?? 1)
              : Math.min(availableSP(), sp + 1)
    }
    sp = Math.min(sp, availableSP())
    const paid = Math.max(0, beforeSP - sp)
    // 逆鳞替代实付点数，但视作消耗战技点，不再二次扣除共享池。
    spend(i, dragonCost ?? paid)
    if (sp > beforeSP) district?.spent(i, sp - beforeSP, true)
    if (sp > beforeSP || (basic && !follow && !mod?.boosted && !destructive && !empowered))
      load.spRecovered(i, Math.max(1, sp - beforeSP))
    if (mod?.buffTo !== undefined && (skill || ult))
      load.buffTarget(i, ult ? 'ult' : 'skill', mod.buffTo)
    if (!mod && (skill || ult) && !follow && !p[a])
      load.buffTarget(
        i,
        ult ? 'ult' : 'skill',
        care >= 0
          ? care
          : (id === '1101' && skill) || id === '1202' || (id === '1215' && ult)
            ? supportIndex
            : -1,
      )
    const label = follow?.exRank
      ? follow.name
      : (extra3?.label ??
        (follow?.asSkill
          ? '自动战技'
          : follow
            ? '追加攻击'
            : (destructive?.label ??
              style.label ??
              (fireBasic ? '强化普攻' : undefined) ??
              empowered?.label ??
              actName[a])))
    clock?.add(
      sprite
        ? third?.kind === 'joint'
          ? '连携攻击'
          : '忆灵技能'
        : resurgence
          ? id === '1102'
            ? '再现行动'
            : '回合内行动'
          : follow?.asSkill
            ? '自动战技'
            : follow
              ? '追加攻击'
              : ult
                ? '插入终结技'
                : '普通出手',
      u.c.name + ' · ' + (follow ? follow.name : label),
      events.length,
    )
    if (basic && hasCone(u, '23015')) {
      const st = s.buffs
      const key = !st.roar0
        ? 'roar0'
        : !st.roar1
          ? 'roar1'
          : st.roar0.turns <= st.roar1.turns
            ? 'roar0'
            : 'roar1'
      buff(i, key, { turns: 2, atk: (u.baseAtk * (15 + u.rank * 3)) / 100 })
    }
    const attackExpected = !!(
      follow ||
      empowered ||
      p[a] ||
      (basic && p.basicHp) ||
      (skill && p.skillHp) ||
      (ult && p.ultHp) ||
      destructive ||
      (id === '8003' && ult)
    )
    if (skill && id === '1102') {
      if (rules?.separateSeele !== false && has(u, 2)) {
        const b = s.buffs,
          k = !b.self
            ? 'self'
            : !b.selfSecond
              ? 'selfSecond'
              : b.self.turns <= b.selfSecond.turns
                ? 'self'
                : 'selfSecond'
        buff(i, k, { turns: 3, spd: u.c.spd * 0.25 })
      } else buff(i, 'self', { turns: 3, spd: u.c.spd * damageStars.seeleBonus(i) })
    }
    if (id === '1207' && ult) {
      fullTriggers.clear()
      if (has(u, 6)) gainSong(1)
    }
    if (id === '1207' && ult && song > 0)
      for (const ally of states)
        if (ally.buffs.yukong) {
          ally.dirty = true
          ally.buffs.yukong.crit = pct(u, 'ult', 1)
          ally.buffs.yukong.cd = pct(u, 'ult', 2)
        }
    if (axiom?.superSpeed && attackExpected && !sprite) removeBuff(s, 'axiomSpeed')
    const priorSpeed = axiom?.superSpeed ? speed(i) : 0
    let hadSuper = false
    life?.before(i, attack)
    if (attackExpected && cleanse.before(i, attack)) special?.dispelled(i)
    if (inputs) load.observedTrap = observed?.trap
    if (!sprite)
      load.before(i, gearAction, attackExpected, third?.traps !== undefined ? 'basic' : attack)
    if (id === '1321' && ult) load.weakness(i)
    const current = sprite
      ? memoStats(i, sprite, !!third?.basic)
      : offensive(i, gearAction, destructive?.crit ?? 0)
    const atk =
      id === '1304'
        ? (life?.defense(i) ?? u.def)
        : current.atk +
          ((destructive?.atkPct ?? 0) * u.baseAtk) / 100 +
          ((empowered?.atkPct ?? 0) * u.baseAtk) / 100 +
          (skill && hasCone(u, '23004') ? (u.baseAtk * (20 + 4 * u.rank)) / 100 : 0)
    const cd =
      current.cd +
      (!joy && !sprite && gearAction === 'skill' && s.buffs.axiomSkill ? (axiom?.ultSkillCD ?? 0) : 0) +
      (climate?.critBonus(attack) ?? 0) +
      (destructive?.cd ?? 0) +
      (style.cd ?? 0) +
      (follow?.cd ?? 0) +
      (ult ? current.tier * (10 + 2 * u.rank) : 0)
    const rate = third?.forceCrit || (id === '1101' && basic) ? 1 : current.rate
    const hpMult = third?.hpScale
      ? third.mult
      : (destructive?.hpMult ?? (follow ? 0 : basic ? p.basicHp : skill ? p.skillHp : p.ultHp))
    let mult = destructive
      ? destructive.mult
      : (style.mult ??
        (fireBasic ? ((u.eidolon ?? 0) >= 5 ? 146.25 : 135) : undefined) ??
        (empowered
          ? empowered.hits.reduce((sum, h) => sum + h.mult, 0)
          : (follow?.mult ??
            p[a] +
              (id === '1002' && ult && hadSlow ? pct(u, 'ult', 1) : 0) +
              (id === '8003' && ult ? ((u.eidolon ?? 0) >= 5 ? 110 : 100) : 0) +
              (id === '1107' && skill && fight?.marked ? pct(u, 'skill', 1) : 0))))
    const bouncePlus = skill && has(u, 1) && (id === '1009' || id === '1108')
    if (bouncePlus) mult = (mult * 6) / 5
    const raw =
      third?.flat !== undefined
        ? third.flat * (third.factor ?? 1)
        : (destructive?.flat ?? 0) +
          (id === '1001' && follow && (u.eidolon ?? 0) >= 4 ? (life?.defense(i) ?? u.def) * 0.3 : 0) +
          (id === '1208' && ult ? (life?.fuUltFlat ?? 0) : 0) +
          ((third?.hpScale ? 0 : atk) * mult * (mod?.factor ?? 1) +
            (life?.max[i] ?? u.hp) * (hpMult ?? 0) * (mod?.factor ?? 1) +
            (id === '8003' && ult
              ? ((u.eidolon ?? 0) >= 5 ? 165 : 150) * (life?.defense(i) ?? u.def)
              : 0)) /
            100
    const pen =
      (third?.pen ?? 0) +
      (id === '1002' && danReady ? pct(u, 'talent') : 0) +
      (empowered?.pen ?? 0) +
      (destructive?.pen ?? 0) +
      (id === '1112' && star(u) >= 6 && style.numbyBoosted ? 10 : 0)
    if (id === '1002' && danReady) {
      danReady = false
      danCooldown = star(u) >= 2 ? 1 : 2
    }
    if (id === '1002' && !ult && danCooldown > 0) danCooldown--
    const bonus = joy
      ? 0
      : u.bonus +
        (climate?.attackBonus(i, attack, isFua) ?? 0) +
        (sprite ? (climate?.summonBonus(i, true) ?? 0) : 0) +
        cleanse.attackBonus(i) +
        (fight?.passives.bonus(i) ?? 0) +
        (sprite ? 0 : allyBonus[i]) +
        (id === '1202' && basic ? 40 : 0) +
        (id === '1002' && basic && hadSlow ? 40 : 0) +
        (destructive?.bonus ?? 0) +
        (style.bonus ?? 0) +
        current.bonus +
        (follow && !follow.asSkill ? follow.bonus : current[attack === 'follow' ? a : attack]) +
        (isFua ? current.followBonus - (ultTagged || ult ? current.jointBonus : 0) : 0) +
        (ultTagged ? current.ult : 0) +
        (dragonRank ? current.basic : 0) +
        (fight?.damageBonus(id, attack, id === '1305' ? debuffs() : 0) ?? 0)
    let spins = 0
    const weightBonus = sprite?.buff.bonusOf('惩戒') ?? 0
    // 迷迷自然回合的弹射与收尾共用起手面板，结算后仍正常叠层。
    const snapshotWeight = sprite?.id === '8007' && third?.pattern?.firstBounce
    const weight =
      special && fight?.slots['1004'] !== undefined
        ? {
            triggered: false,
            gain:
              snapshotWeight || (sprite ? weightBonus >= 100 : special.weightStacks(i) >= 10) ? 0 : 10,
            active: () => special.weightActive,
          }
        : undefined
    const stageHits =
      skill && fight && (id === '1108' || id === '1004')
        ? new Map<number, { n: number; slowHits: number[]; wind: number; killer?: number }>()
        : undefined
    const windBySlot = trace && id === '1108' && skill ? [0, 0, 0, 0] : undefined
    let windTotal = 0
    function onSegment(trapDelta: number) {
      if (!stageHits || !fight || !special) return 0
      const rec = stageHits.get(fight.index) ?? { n: 0, slowHits: [], wind: 0 }
      stageHits.set(fight.index, rec)
      const k = rec.n++
      if (id === '1004') {
        if (special.slowed || slow.turns > 0) rec.slowHits.push(trapDelta)
        if (!fight.targetGone) special.applyWeltSlow(i, k)
        return 0
      }
      if (fight.targetGone || !fight.windSegment(i, s.ord, k)) return 0
      const ticks = [...fight.ticks(tickDamage), ...fight.gauge.detonate().ticks]
      let sum = 0
      for (const tick of ticks) {
        if (fight.targetGone || tick.effect !== '风化') continue
        const amount = fight.deal('dot', tick.damage * 0.08, av, false, tick.fromBreak ? tag.break : 0)
        if (fight.targetGone) rec.killer = tick.slot
        states[tick.slot].damage += amount
        if (windBySlot) windBySlot[tick.slot] += amount
        sum += amount
      }
      windTotal += sum
      rec.wind += sum
      clock?.add(
        '桑博 · 四魂引爆',
        '敌方 ' + fight.targetNumber + ' · 本目标第 ' + (k + 1) + ' 段，风化 ' + Number(sum.toFixed(2)),
      )
      return sum
    }
    let area: TargetHit[] | undefined
    const mainIndex = fight?.index ?? 0
    let lastHitTarget = mainIndex
    let immediate: ReturnType<typeof resolveHits> | undefined
    const variant = !!(
      (destructive && (id === '1205' || id === '1212')) ||
      fireBasic ||
      (id === '1107' && skill && fight?.marked)
    )
    const fixedWeights = sprite
      ? third?.hits
      : bouncePlus
        ? Array<number>(6).fill(1 / 6)
        : empowered
          ? undefined
          : (style.hits ?? (variant ? destructive?.hits : (weights[id]?.[attack] ?? destructive?.hits)))
    const nKnown = sprite
      ? undefined
      : fireBasic
        ? 2
        : id === '1107' && skill && fight?.marked
          ? 4
          : knownCounts[id]?.[attack]
    const approx =
      !empowered &&
      !style.hits &&
      !!(
        (variant && destructive?.hits && destructive.hits.length > 1) ||
        (!fixedWeights && nKnown && nKnown > 1)
      )
    if (raw > 0) {
      s.attacks++
      const perHit = third && era?.perHit(i, attack, third, true)
      // 银狼没有好活当赏时，弹射和末击按普攻算，穿插的盲盒仍用零点欢愉公式。
      // 有好活时共用整招的欢愉快照，只需在分段时区分统计来源。
      const box =
        !joy && id === '1506' && third?.boosted && district
          ? {
              rawPerPct: district.joy(i, 1, 0, 0, true) * (third.factor ?? 1),
              ...district.joyStats(i),
            }
          : undefined
      const boxSnapshot = () =>
        box && {
          ...box,
          vulnerability: vuln(hitElement, actionContext, true) + box.vulnerability,
        }
      const input: Parameters<typeof resolveHits>[0] = {
        id,
        action: attack,
        damageMask: hitTags(
          attack,
          third,
          isFua,
          ultTagged || !!style.ultimateDamage,
          dragonRank || third?.traps !== undefined,
          !!follow?.summoned,
        ),
        slot: i,
        element: hitElement,
        seed: cfg.seed,
        sample,
        ordinal: s.ord,
        trace,
        expectation,
        observeCrit,
        av,
        teamLevel: 80,
        enemyLevel: cfg.enemyLevel,
        fixedBroken: cfg.broken,
        elationOnly: joyEffects,
        shred:
          shred(i) +
          (sprite ? (axiom?.memospriteIgnore ?? 0) : 0) +
          (third?.ignore4 ?? 0) +
          current.ignore +
          (destructive?.ignore ?? 0),
        resistance: effectiveRes(i, hitElement) - pen - current.pen,
        vulnerability:
          vuln(hitElement) +
          (joy ? 0 : (district?.basicVuln(gearAction) ?? 0)) +
          (isFua ? (climate?.loss(4) ?? 0) : 0) +
          (isFua && fight?.activeDebt ? pct(team[fight.slots['1112']], 'skill', 1) : 0),
        prepare3: perHit?.prepare3,
        silverBox: boxSnapshot(),
        staticBoxes: third?.staticBoxes,
        afterHit3: perHit?.afterHit3,
        cash3: perHit?.cash3,
        superRatio: undefined,
        breakAmp: undefined,
        refreshBreak: undefined,
        prepare: modern?.prepare(i, attack),
        afterHitBroken: mod?.afterHitBroken,
        weight,
        observed,
        supportRatio: third?.pattern?.orbit ? era?.supportRatio(i) : undefined,
        onSegment: stageHits ? onSegment : undefined,
        weltAtStart: hadSlow,
        weltSlowed:
          id === '1004' && has(u, 6) && (skill || ult)
            ? () => !!special?.slowed || slow.turns > 0
            : undefined,
        meiBonus: mei >= 0 && alive(mei) && has(team[mei], 2),
        brokenAtSnapshot: broken(),
        baseAtk: u.baseAtk,
        equipment: !sprite && (u.mode === 'gear' || shareEquipment) ? load : undefined,
        breakAmpFactor: 1 + load.breakBonusDamage(i) / 100,
        castorice: id === '1407' && has(u, 1) && !!(sprite || third?.boosted),
        superBeforeBreak: era?.unbroken,
        exoRatio: Math.max(modern?.exo ?? 0, climate?.rule?.effect === 'exoVolley' ? 0.25 : 0),
        universal: Math.max(mod?.universal ?? 0, modern?.universal(i) ?? 0),
        ignoreWeakness: !!district?.weak() || !!era?.weak(hitElement) || modern?.weak(hitElement),
        pattern: dragonRank ? { all: true, splash: 1, loss: 10 } : mod?.pattern,
        lossSplit: dragonRank ? [0.16, 0.16, 0.16, 0.16, 0.16, 0.2] : mod?.lossSplit,
        onShatter:
          fight && (modern || fight.foe.pool || cfg.encounter?.moc || fight.boss.siege?.war)
            ? (virtual) => shatter(i, virtual)
            : undefined,
        damageTag: dragonRank ? 'basic' : crimsonRank ? 'ult' : undefined,
        gearAction,
        countAsFollow: isFua,
        weaken: joy || sprite ? 0 : conditions?.weak(i),
        raw,
        mult,
        atk,
        bonus:
          bonus +
          (!joy ? (fight?.fiction?.bonus(ultTagged ? 'ult' : gearAction, av, !!sprite) ?? 0) : 0) +
          (!joy && !sprite && (gearAction === 'skill' || gearAction === 'ult' || crimsonRank)
            ? (axiom?.skillUltimate ?? 0) + (i === 0 ? (axiom?.leadSkillUltimate ?? 0) : 0)
            : 0) +
          (!joy && !sprite && (gearAction === 'basic' || dragonRank || gearAction === 'skill')
            ? (axiom?.basicSkill ?? 0)
            : 0) +
          (!joy && !sprite && (gearAction === 'ult' || ultTagged) ? (axiom?.ultBonus ?? 0) : 0) +
          (!joy && !sprite && gearAction === 'skill' ? (axiom?.skill ?? 0) : 0) +
          (!joy && !sprite && (gearAction === 'basic' || dragonRank) ? (axiom?.basic ?? 0) : 0),
        onSuperBreak:
          axiom?.superSpeed && !sprite
            ? () => {
                hadSuper = true
              }
            : undefined,
        rate,
        cd,
        breakEffect: impact(i),
        efficiency:
          (s.buffs.mei ? 50 : 0) +
          efficiencyBonus +
          (!sprite && s.buffs.axiomUlt ? (axiom?.onUltEfficiency ?? 0) : 0),
        canApplyStatus: !fight || landsFor(i, fight.breakChance(hitElement), 585, attack),
        enhanced: empowered?.hits,
        toughness:
          id === '1101' && follow && has(u, 4)
            ? 10
            : bouncePlus
              ? 35
              : (destructive?.toughness ??
                style.toughness ??
                (fireBasic ? 20 : undefined) ??
                empowered?.toughness),
        weights: fixedWeights,
        summonHits: !fixedWeights && !empowered ? (nKnown ?? follow?.hits) : undefined,
      }
      if (modern) {
        const q = modern.breaking(i, attack, input.breakEffect)
        input.efficiency += q.efficiency
        input.superRatio = q.superRatio
        input.breakAmp = q.breakAmp
      }
      if (era) {
        const x = era.breaking(i, third)
        input.efficiency += x.efficiency
        input.superRatio = (input.superRatio ?? 0) + x.superRatio
      }
      if (modern && fight) {
        // 同一招的后续命中重新取击破后生效的增益。直伤仍沿用本次攻击的面板。
        input.refreshBreak = () => {
          const effect = impact(i),
            q = modern.breaking(i, attack, effect)
          return {
            effect,
            amp: q.breakAmp,
            ratio: q.superRatio + (era?.breaking(i, third).superRatio ?? 0),
            ignore: 0,
          }
        }
      }
      if (id === '1220' && ult) {
        const initialToughness = fight
          ? fight.boss.locked() || !fight.passives.canReduce()
            ? Infinity
            : fight.gauge.value
          : cfg.broken
            ? 0
            : Infinity
        const plan = segments2(id, attack, {
          training: u.training,
          eidolon: u.eidolon,
          initialToughness,
          efficiency: (100 + input.efficiency) * (fight?.boss.resonance() ? 3 : 1) - 100,
        })
        input.summonHits = undefined
        input.weights = plan.hits
        input.lossSplit = plan.lossSplit
        input.toughness = plan.toughness
        if (mod) mod.approximate = plan.approximate
      }
      if (
        fight &&
        (fight.multiple ||
          third?.pattern?.orbit ||
          third?.pattern?.silver ||
          (mod && 'slashes' in mod && mod.slashes))
      ) {
        const baseBoost = fight.damageBonus(id, attack, id === '1305' ? debuffs() : 0)
        const batch = resolveGroup(input, fight, label, reason, {
          focus,
          slashes: mod && 'slashes' in mod ? mod.slashes : undefined,
          slow: () => !!slow.turns || !!special?.slowed,
          before: (root, j) => {
            if (!sprite) load.targetStart(i, gearAction)
            if (id === '1006' && ult) special?.before(i, attack, s.ord, true)
            if (id === '1203' && ult) cleanse.before(i, attack)
            const stats = sprite
              ? memoStats(i, sprite, !!third?.basic)
              : offensive(
                  i,
                  gearAction,
                  id === '8001' && has(u, 4) ? (fight.gauge.broken ? 25 : 0) : (destructive?.crit ?? 0),
                )
            // 每个目标可能有不同的菇菇易伤层数。选中该目标后读取，与普通易伤保持一致。
            const targetJoy = joy ? district?.joyStats(i) : undefined
            const diff =
              third?.flat !== undefined || third?.hpScale || id === '1304' ? 0 : stats.atk - current.atk
            return {
              ...root,
              ...(third && era?.perHit(i, attack, third, false)),
              universal: modern ? Math.max(mod?.universal ?? 0, modern.universal(i)) : root.universal,
              breakAmp: modern ? modern.breaking(i, attack, root.breakEffect).breakAmp : root.breakAmp,
              ignoreWeakness:
                !!district?.weak() || !!era?.weak(hitElement) || !!modern?.weak(hitElement),
              weltAtStart: !!special?.slowed || slow.turns > 0,
              brokenAtSnapshot: broken(),
              raw: root.raw + (root.mult * diff) / 100,
              atk: root.atk + diff,
              rate: third?.forceCrit ? 1 : stats.rate,
              cd: cd + stats.cd - current.cd,
              bonus: joy
                ? 0
                : root.bonus +
                  stats.bonus -
                  current.bonus +
                  fight.damageBonus(id, attack, id === '1305' ? debuffs() : 0) -
                  baseBoost,
              elationOnly: targetJoy,
              shred:
                shred(i) +
                (sprite ? (axiom?.memospriteIgnore ?? 0) : 0) +
                (third?.ignore4 ?? 0) +
                stats.ignore +
                (destructive?.ignore ?? 0),
              resistance: effectiveRes(i, hitElement) - pen - stats.pen,
              vulnerability:
                vuln(hitElement) +
                (joy ? 0 : (district?.basicVuln(gearAction) ?? 0)) +
                (isFua ? (climate?.loss(4) ?? 0) : 0) +
                (isFua && fight.activeDebt ? pct(team[fight.slots['1112']], 'skill', 1) : 0),
              silverBox: boxSnapshot(),
              canApplyStatus: landsFor(i, fight.breakChance(hitElement), 585, attack),
            }
          },
        })
        lastHitTarget = batch.lastHitTarget
        area = batch.targets
        if (windTotal) for (const t of area) t.bonus += stageHits?.get(t.index)?.wind ?? 0
        spins = batch.spins
        if (spins) reason += ' · 连续旋转 ' + spins + ' 圈'
        immediate = batch
        for (const dst of area)
          if (dst.delay) {
            const f = fight.foes[dst.index]
            f.gap = shift(f.gap, -dst.delay)
            clock?.add(
              '弱点击破',
              u.c.name + ' → 敌方 ' + (dst.index + 1) + ' · 延后 ' + Number(dst.delay.toFixed(2)) + '%',
            )
          }
      } else immediate = resolveHits(input, fight)
      damage = immediate.damage
      count = immediate.count
      crits = immediate.crits
    }
    if (hadSuper && axiom?.superSpeed)
      buff(i, 'axiomSpeed', { turns: 99, spd: (priorSpeed * axiom.superSpeed) / 100 })
    if (immediate?.delay) {
      brokenByAttack()
      if (fight?.detailed) {
        for (const j of area?.filter((t) => t.delay).map((t) => t.index) ?? [mainIndex]) {
          focus(j)
          if (fight.interrupt()) clock?.add('打断蓄力', fight.name + ' · 弱点击破')
        }
        focus(mainIndex)
      }
    }
    const freshAttack = (j: number, wasBroken: boolean) =>
      mei >= 0 && alive(mei) && has(team[mei], 2)
        ? team[j].baseAtk * 0.4 * (Number(broken()) - Number(wasBroken))
        : 0
    const instantBreak = immediate?.instant ?? 0,
      broke = !!immediate?.delay
    if (immediate && broke && !area) {
      cursor.gap = shift(cursor.gap, -immediate.delay)
      if (fight && !immediate.statusApplied) clock?.add('抵抗击破状态', '击破伤害和基础延后仍然生效')
      if (trace)
        reason += ' · ' + u.c.element + '击破，延后 ' + Number(immediate.delay.toFixed(2)) + '%'
      clock?.add(
        '弱点击破',
        u.c.name +
          ' · 第 ' +
          (1 + (immediate.segments?.findIndex((r) => r.breakDamage > 0) ?? 0)) +
          ' 段，敌方行动延后 ' +
          Number(immediate.delay.toFixed(2)) +
          '%',
      )
    }
    // 赐福每次攻击只触发一次，附伤按受福者双暴独立结算，不触发新的攻击。
    // 以行动者为随机流来源，900/901 与直伤、减速及加速判定互不复用。
    let extra = 0
    // 赐福的归属不随终结技的充能目标变化。队友阵亡后也不能把旧赐福转给新目标。
    const blessed = smart
      ? carry
      : ting < 0
        ? -1
        : states.findIndex((st, j) => alive(j) && !!st.buffs.benediction)
    const owner = team[blessed]
    const extraStatic = lightningBase[blessed]
    if (
      raw > 0 &&
      blessed >= 0 &&
      alive(blessed) &&
      states[blessed].buffs.benediction &&
      (i === blessed || id === '1202')
    ) {
      const source = i === blessed ? current : offensive(blessed)
      const inherit = enhancement?.inherited(owner.id, i === blessed ? empowered : undefined)
      const lightCD = source.cd + (inherit?.cd ?? 0)
      const lightning = (mult: number, key: number) => {
        const crit = roll(cfg.seed, sample, +id, s.ord, key) < source.rate
        const dealt = direct({
          raw:
            (source.atk +
              (i === blessed ? freshAttack(i, prevGauge === 0) : 0) +
              (owner.baseAtk * (inherit?.atkPct ?? 0)) / 100) *
            mult,
          weaken: conditions?.weak(blessed),
          bonus:
            source.bonus -
            source.affinity +
            extraStatic +
            partyBonus(blessed, '雷') +
            (inherit?.bonus ?? 0),
          critExtra: expectation ? lightCD * source.rate : crit ? lightCD : 0,
          level: 80,
          enemy: cfg.enemyLevel,
          shred: shred(blessed) + source.ignore,
          resistance: effectiveRes(blessed, '雷'),
          vulnerability: vuln(),
          broken: broken(),
          ignoreToughnessReduction: fight?.ignoreToughnessReduction,
        })
        observeCrit?.(blessed, dealt, source.rate, lightCD, crit, false, av)
        return dealt
      }
      if (i === blessed && ting >= 0)
        extra += lightning(val(team[ting], 'skill') + (has(team[ting], 4) ? 0.2 : 0), 900)
      if (id === '1202') extra += lightning(val(u, 'talent'), 901)
    }
    let targetsAlly = false
    const support = () => {
      targetsAlly = true
      target = team[supportIndex].c.name
      markDan(supportIndex)
    }
    const lands = (base: number, k: number) => landsFor(i, base, k, attack)
    if (id === '1002' && skill)
      for (let n = 0; n < crits; n++)
        if (lands(1, 800 + n)) {
          slow.set(2)
          break
        }
    const group = () => {
      targetsAlly = true
      target = '全队'
      team.forEach((_, j) => markDan(j))
    }
    if (raw === 0) target = '自身'
    if (mod?.buffTo !== undefined) {
      if (mod.buffTo < 0) {
        if (!raw) group()
        else team.forEach((_, j) => markDan(j))
      } else {
        target = team[mod.buffTo].c.name
        targetsAlly = true
        markDan(mod.buffTo)
      }
    }
    if (fight && target === '单体靶')
      target = fight.targetCount > 1 ? '敌方 ' + fight.targetNumber : '敌方'
    if (area?.length) target = '敌方 ' + area.map((t) => t.index + 1).join('、')
    if (fight && care >= 0) {
      fight.life.cast(i, ult ? 'ult' : 'skill', care)
      if (ult) {
        if (!['1203', '1208', '8003', '1217'].includes(id)) group()
      } else if (id === '1104') target = '敌方'
      else if (!['8003', '1208'].includes(id)) {
        target = team[care].c.name
        markDan(care)
      }
    }
    if (fight && id === '1107' && ult) fight.life.cast(i, 'ult', i)
    if (fight && id === '1204' && skill) buff(i, 'talent', { turns: 2, crit: 10 })
    if (fight && extra) extra = fight.deal('direct', extra, av, false, tag.additional)
    if (skill) {
      if (id === '1101') {
        support()
        cleanse.clean(i, supportIndex)
        initiative.pull(supportIndex)
        if (!guestCasting())
          clock?.add('拉条至零', team[supportIndex].c.name + ' 等待当前回合及插入事件结算')
        else clock?.add('特邀嘉宾', '本次战技不使队友行动提前')
        buff(supportIndex, 'redeploy', { turns: has(u, 6) ? 2 : 1, bonus: pct(u, 'skill') })
        if (
          has(u, 1) &&
          s.turns >= bronyaReady &&
          favorableProc(cfg, 'bronyaRefund', 0.5, roll(cfg.seed, sample, +id, s.ord, 2701))
        ) {
          point(1)
          bronyaReady = s.turns + 2
          clock?.add('星魂返还', '布洛妮娅 · 战技点 +1，下一回合冷却')
        }
        if (has(u, 2)) bronyaSpeed = supportIndex
      }
      if (id === '1202') {
        support()
        if (!smart)
          for (const [j, st] of states.entries()) {
            if (j !== supportIndex) removeBuff(st, 'benediction')
          }
        buff(supportIndex, 'benediction', {
          turns: 3,
          atk: Math.min(team[supportIndex].baseAtk * val(u, 'skill', 1), atk * val(u, 'skill', 3)),
        })
      }

      if (id === '1303') {
        group()
        const amp =
          pct(u, 'skill') + Math.min(36, Math.max(0, Math.floor((impact(i) - 120 + EPS) / 10) * 6))
        all('mei', { turns: 99, bonus: amp })
        buff(i, 'mei', { turns: 3, bonus: amp })
      }
      if (id === '1208') {
        group()
        all('fu', { turns: 99, crit: 12 })
        buff(i, 'fu', { turns: 3, crit: 12 })
      }
      if (id === '1207') {
        target = '自身'
        gainSong(2)
      }
    }
    if (skill && (hasCone(u, '21025') || hasCone(u, '23003'))) {
      const j = initiative.currentNext(i)
      if (j >= 0) {
        const amount = hasCone(u, '23003') ? 25 + 5 * u.rank : 12 + 4 * u.rank
        const key = ('pass' + i) as BuffKey
        states.forEach((st) => removeBuff(st, key))
        clock?.add(
          '锁定光锥目标',
          u.c.name + ' → ' + team[j].c.name + ' · 下一位友方增伤 ' + amount + '%',
        )
        buff(j, key, { turns: 1, bonus: amount })
      }
    }
    if (ult) {
      if (id === '1215' && alive(supportIndex)) support()
      if (id === '1101') {
        group()
        team.forEach((x, j) =>
          buff(j, 'bronya', {
            turns: 2,
            cd:
              pct(u, 'ult', 2) +
              val(u, 'ult', 1) * (cd - load.targetCD(i, debuffs()) - (modern?.derivedCD(i) ?? 0)),
            atk: x.baseAtk * val(u, 'ult'),
          }),
        )
      }
      if (id === '1202') {
        support()
        charge(supportIndex, has(u, 6) ? 60 : 50)
        buff(supportIndex, 'tingyun', { turns: 2, bonus: pct(u, 'ult', 2) })
      }
      if (id === '1009') {
        group()
        all('haste', { turns: 2, spd: val(u, 'ult') })
      }
      if (id === '1106' && lands(val(u, 'ult', 3), 800)) defense.set(2)
      if (id === '1206') {
        initiative.pull(i)
      }
      if (id === '1303') {
        group()
        all('meiUlt', { turns: 99, pen: pct(u, 'ult') })
        buff(i, 'meiUlt', { turns: has(u, 6) ? 3 : 2, pen: pct(u, 'ult') })
      }
      if (id === '1217') {
        group()
        team.forEach((x, j) => {
          if (j === i || !alive(j)) return
          const up = (u.eidolon ?? 0) >= 3
          charge(j, (up ? 0.21 : 0.2) * x.cap)
          buff(j, 'huohuo', {
            turns: 2,
            atk: ((up ? 0.432 : 0.4) + (x.cap >= 160 ? 0.24 : 0)) * x.baseAtk,
          })
        })
      }
      if (s.buffs.benediction && has(team[ting], 1))
        buff(i, 'tingyunSpeed', { turns: 1, spd: u.c.spd * 0.2 })
      if (four(u, '110')) initiative.advance(i, 25)
      if (four(u, '114') && targetsAlly)
        team.forEach((x, j) => buff(j, 'messenger', { turns: 1, spd: x.c.spd * 0.12 }))
      if (id === '1215' && alive(supportIndex)) special?.hanyaUlt(i, supportIndex)
      if (hasCone(u, '21018')) {
        const pct = 14 + 2 * u.rank
        const ready = initiative.advanceAll(pct)
        if (!guestCasting()) for (const m of era?.memo.all() ?? []) era?.memo.advance(m.owner, pct)
        clock?.add(
          '群体提前',
          '舞！舞！舞！ · ' +
            pct +
            '%' +
            (ready.length
              ? '，新归零顺序 ' + ready.map((j) => team[j].c.name).join(' → ')
              : '，无人新归零'),
        )
      }
      if (hasCone(u, '23003') && targetsAlly && ++s.alliedUltimates % 2 === 1) {
        const old = sp
        point(1)
        clock?.add('光锥回点', '但战斗还未结束 · 战技点 ' + old + ' → ' + sp)
      }
    }
    if (raw > 0 && hasCone(u, '23006'))
      buff(i, 'coneSpeed', {
        turns: 99,
        spd: (u.c.spd * Math.min(s.attacks, 3) * (4 + u.rank * 0.8)) / 100,
      })
    if (basic && id === '1101') initiative.advance(i, pct(u, 'talent'))
    if (!follow && !ult && i === bronyaSpeed) {
      bronyaSpeed = -1
      buff(i, 'bronyaSpeed', { turns: 1, spd: u.c.spd * 0.3 })
    }
    if (
      basic &&
      i !== bronya &&
      bronya >= 0 &&
      alive(bronya) &&
      has(team[bronya], 4) &&
      bronyaFollow &&
      fight?.gauge.weak('风') &&
      !fight.targetGone
    ) {
      bronyaFollow = false
      fight.enqueue('1101', '布洛妮娅 · 普攻协同', team[bronya].p.basic * 0.8, 5)
    }
    if (basic && hasCone(u, '20015')) initiative.advance(i, 10 + 2 * u.rank)
    if (
      raw > 0 &&
      id === '1002' &&
      favorableProc(cfg, 'danSpeed', 0.5, roll(cfg.seed, sample, +id, s.ord, 700))
    )
      buff(i, 'self', { turns: 2, spd: 0.2 * u.c.spd })
    if (skill && id === '1202') buff(i, 'self', { turns: 1, spd: 0.2 * u.c.spd })
    if (empowered?.speedPct) buff(i, 'self', { turns: 1, spd: (u.c.spd * empowered.speedPct) / 100 })
    let energy = follow?.asSkill
      ? 0
      : (destructive?.energy ??
        style.energy ??
        (fireBasic ? 30 : undefined) ??
        (empowered
          ? empowered.energy
          : follow
            ? follow.energy
            : basic
              ? (p.basicEnergy ?? 20)
              : skill
                ? (p.skillEnergy ?? 30)
                : (p.ultEnergy ?? 5)))
    if (fight && id === '1112' && (skill || attack === 'follow')) charge(i, fight.numbyBoost())
    if (fight && id === '1108' && ult) energy += 10
    if (attack === 'follow') {
      if (id === '1013' && spins > 0) energy = spins * 5
      if (id === '1204' && star(u) >= 4)
        energy += 2 * (area ? area.reduce((sum, h) => sum + h.directHits, 0) : count)
      if (id === '1112' && star(u) >= 2) energy += 5
      if (id === '1305' && star(u) >= 4) energy += 15
    }
    if (id === '1206' && skill && star(u) >= 1 && fight && prevGauge === 0) point(1)
    if (fight && broke && four(u, '111')) energy += 3 * (area?.filter((x) => x.delay).length ?? 1)
    if (raw > 0 && hasCone(u, '22000') && (defense.turns > 0 || load.shred > 0 || special?.shred))
      energy += 3 + u.rank
    if (skill && hasCone(u, '21007')) team.forEach((_, j) => charge(j, 1.5 + u.rank * 0.5))

    if (skill && hasCone(u, '20013')) energy += 7 + u.rank
    const results: {
      index: number
      triggered: ReturnType<Specialists['after']> | undefined
      detonation: number
    }[] = []
    if (weight?.triggered) {
      if (sprite) sprite.buff.set('惩戒', 2, { bonus: Math.min(100, weightBonus + 10) })
      else special?.gainWeight(i)
    }
    const affected = area ?? [
      {
        index: mainIndex,
        count,
        crits,
        wasSlow: hadSlow,
        delay: Number(broke),
        before: previousHP,
        gauge: prevGauge,
        damage: immediate?.damage ?? 0,
        instant: instantBreak,
        bonus: 0,
      },
    ]
    // 3.7 起的实测联动。按造成伤害的角色区分，德谬歌的花与箭、全队真伤均不算昔涟本人出手。
    // 在结算击杀前记录命中实例，防止换阶段或新补位继承上一条血的触发。
    const oceanExtra = extra > 0 && owner?.id === '1415' && !sprite && era?.oceanActive
    const ocean =
      fight && (third?.oceanBasic || oceanExtra)
        ? affected.map((t) => ({
            index: t.index,
            instance: fight.foes[t.index].instance,
            afterHitBroken: third?.afterHitBroken?.[t.index],
            hits: third?.oceanBasic && t.damage > 0 ? (rules?.oceanPerHit ? t.count : 1) : 0,
            extra: oceanExtra && t.index === mainIndex,
          }))
        : undefined
    for (const [order, t] of affected.entries()) {
      focus(t.index)
      if (order && id === '1106' && ult && lands(val(u, 'ult', 3), 800)) defense.set(2)
      const detonation =
        fight?.after(
          i,
          attack,
          s.ord,
          t.count,
          !!t.delay,
          t.before > fight.target.hp / 2 && fight.hp <= fight.target.hp / 2,
          Number(slow.turns > 0) + Number(defense.turns > 0) + load.statuses + (special?.count ?? 0),
          !!order,
          !!s.buffs.exRank,
        ) ?? 0
      const triggered = special?.after(
        i,
        attack,
        s.ord,
        t.count,
        t.crits,
        !!t.delay,
        t.wasSlow,
        !!follow?.asSkill,
        !!order,
        id === '1004' ? stageHits?.get(t.index)?.slowHits : undefined,
      )
      energy += triggered?.plus ?? 0
      results.push({
        index: t.index,
        triggered,
        detonation,
      })
    }
    focus(mainIndex)
    const indirect: TargetHit[] = []
    if (id === '1103' && area && fight && count) {
      // 希露瓦天赋也命中这次普通攻击没有直接覆盖的触电敌人。
      for (const j of fight.livingEnemies()) {
        if (area.some((x) => x.index === j)) continue
        focus(j)
        if (!fight.has('触电')) continue
        if (has(u, 2)) energy += 4
        indirect.push({
          index: j,
          wasSlow: false,
          before: fight.hp,
          gauge: fight.gauge.value,
          damage: 0,
          instant: 0,
          count: 0,
          crits: 0,
          delay: 0,
          bonus: 0,
          directHits: 0,
        })
      }
      focus(mainIndex)
    }
    if (dragonRank) {
      enhancement!.addScale()
      note?.('奇缘逆鳞', '追击结束获得 1 片 · ' + enhancement!.describe('1213'))
    }
    if (attack === 'follow' && id === '1204' && u.exRank) buff(i, 'exRank', { turns: 4, bonus: 240 })
    if (fight && id === '1204' && u.exRank && (skill || ult))
      note?.(
        '神君叠段',
        fight.lordHits +
          ' / 30 段' +
          (fight.lordHits === 30 ? ' · 立即行动' : ' · 速度 ' + fight.summonSpeed),
      )
    if (song > 0 && yukong >= 0 && alive(yukong)) scaled(yukong, 2)
    if (!follow?.asSkill) scaled(i, energy)
    if (dest) {
      const delta = dest.after(
        i,
        attack,
        area && fight
          ? area.reduce((v, t) => v + Math.max(0, t.gauge - fight.foes[t.index].gauge.value), 0)
          : Math.max(0, prevGauge - (fight?.gauge.value ?? 0)),
        id === '8001' && area ? area.filter((t) => t.delay > 0).length : broke,
        id === '8001' && area && fight
          ? area.filter((t) => t.before > 0 && lethal(t.index)).length
          : !!fight && lethal(fight.index),
        count,
      )
      if (delta) initiative.advance(i, delta)
    }
    const butterfly = damageStars.after(i, attack, {
      hits: area ? (area.find((x) => x.index === mainIndex)?.count ?? 0) : count,
      actual: area ? (area.find((x) => x.index === mainIndex)?.damage ?? 0) : (immediate?.damage ?? 0),
      atk,
      follow: isFua,
      broken: prevGauge === 0,
      summoned: follow?.summoned,
    })
    const butterflies = [{ index: mainIndex, value: butterfly }]
    if (area)
      for (const t of area)
        if (t.index !== mainIndex) {
          focus(t.index)
          const bonus = damageStars.enemyHit(i, attack, t.damage, isFua)
          if (bonus) butterflies.push({ index: t.index, value: bonus })
        }
    focus(mainIndex)
    const additions: NonNullable<Event['additions']> = []
    let ordinal = 2000
    function append(
      source: string,
      base: number,
      boost = 0,
      extraCD = 0,
      mask = tag.additional,
      trapDelta = 0,
    ) {
      if (base <= 0 || fight?.done || fight?.targetGone) return
      // 瓦尔特的独立附伤不继承歼破的战技专属暴伤，读取它对应的命中段减防。
      const extraStats =
        id === '1004'
          ? offensive(i)
          : (id === '1103' && source === '触电附伤') || (fight?.multiple && fight.index !== mainIndex)
            ? offensive(i, gearAction)
            : current
      const shared =
        (id === '1212' && source === '镜流 · 星魂 1' && rules?.jingliuSharedCrit) ||
        (id === '1105' && source === '医者仁心' && rules?.natashaSharedCrit)
      const choice = ordinal++
      const independent =
        observed?.additionalCrits?.[choice - 2000] ??
        roll(cfg.seed, sample, +id, s.ord, choice) < extraStats.rate
      const crit = shared ? !!immediate?.firstCrit : independent
      const n = direct({
        raw: base,
        bonus: u.bonus + allyBonus[i] + extraStats.bonus + boost,
        weaken: conditions?.weak(i),
        critExtra: (extraStats.cd + extraCD) * (expectation ? extraStats.rate : crit ? 1 : 0),
        level: 80,
        enemy: cfg.enemyLevel,
        shred: shred(i) + extraStats.ignore - (id === '1004' ? load.trapDelta(i) - trapDelta : 0),
        resistance: effectiveRes(i) - pen - extraStats.pen,
        vulnerability: vuln(u.c.element),
        broken: broken(),
        ignoreToughnessReduction: fight?.ignoreToughnessReduction,
      })
      const crosses = !!fight && fight.hp > fight.target.hp / 2
      const actual = fight
        ? fight.deal('direct', n * (life?.polluxStruggling(i) ? 0.1 : 1), av, false, mask)
        : n
      observeCrit?.(i, actual, extraStats.rate, extraStats.cd + extraCD, crit, !!shared, av)
      if (source === '姬子 · 星魂 6' && crosses && fight && fight.hp <= fight.target.hp / 2)
        fight.crossHalf()
      damage += actual
      const entry =
        area?.find((t) => t.index === fight?.index) ?? indirect.find((t) => t.index === fight?.index)
      if (entry) entry.bonus += actual
      if (trace)
        additions.push({
          slot: i,
          name: source + (fight?.multiple ? ' · 敌方 ' + fight.targetNumber : ''),
          damage: actual,
          crit,
          raw: base,
        })
    }
    if (count) {
      if (destructive?.extraHp)
        append('镜流 · 星魂 1', ((life?.max[i] ?? u.hp) * destructive.extraHp) / 100, 0, destructive.cd)
      if (id === '1013' && basic && star(u) >= 1 && fight && previousHP <= fight.target.hp * 0.5)
        append('黑塔 · 星魂 1', atk * 0.4)
      if (id === '1305' && attack === 'follow' && star(u) >= 2) {
        const copies = Math.min(4, debuffs())
        for (let n = 0; n < copies; n++) append('真理医生 · 星魂 2', atk * 0.2)
      }
      if (id === '1003' && ult && star(u) >= 6) {
        for (let n = 0; n < 2; n++) {
          if (fight?.multiple) {
            const choices = fight.livingEnemies()
            if (!choices.length) break
            focus(choices[Math.floor(roll(cfg.seed, sample, +id, s.ord, 6240 + n) * choices.length)])
          }
          const below = fight && fight.hp <= fight.target.hp * 0.5
          append(
            '姬子 · 星魂 6',
            (atk + freshAttack(i, prevGauge === 0)) * pct(u, 'ult') * 0.004,
            current.ult + (below ? 15 : 0),
            0,
            tag.ult | (isFua ? tag.follow : 0),
          )
        }
        focus(mainIndex)
      }
      for (const hit of results) {
        focus(hit.index)
        for (const part of hit.triggered?.extra ?? [])
          append(
            part.name,
            ((atk + freshAttack(i, prevGauge === 0)) * part.mult) / 100,
            part.bonus,
            0,
            tag.additional,
            part.trapDelta,
          )
      }
      focus(mainIndex)
      for (const entry of indirect) {
        focus(entry.index)
        append('触电附伤', (atk + freshAttack(i, prevGauge === 0)) * val(u, 'talent'))
      }
      focus(mainIndex)
      if (basic && id === '8003' && (u.eidolon ?? 0) >= 1) {
        append('大地芯髓的鸣动', (life?.defense(i) ?? u.def) * (fireBasic ? 0.5 : 0.25))
        if (rules?.fireSplash && fireBasic && area)
          for (const t of area) {
            if (t.index === mainIndex) continue
            focus(t.index)
            append('大地芯髓的鸣动 · 邻位', (life?.defense(i) ?? u.def) * 0.5)
          }
        focus(mainIndex)
      }
      if (basic && id === '1105' && (u.eidolon ?? 0) >= 6)
        append('医者仁心', (life?.max[i] ?? u.hp) * 0.4)
      const other = load.extra(i, attack)
      if (other.name)
        append(
          other.name,
          ((atk + freshAttack(i, prevGauge === 0)) * other.atkPct +
            (life?.defense(i) ?? u.def) * other.defPct) /
            100,
        )
    }
    life?.after(i, attack, !!count, broke, !!fight?.done)
    if (count) cleanse.after(i, attack, crits)
    if (area?.length) focus(area[0].index)
    if (!sprite) load.after(i, gearAction, { hits: count, crits, broke, targets: area?.length })
    if (third?.tag === '焰息') third.deferAttack = era!.continuesBreath()
    const extraMemo = sprite && !third?.deferAttack ? load.memoAfter(i, count > 0) : 0
    if (area)
      for (const t of area.slice(1)) {
        focus(t.index)
        load.onOtherEnemy(i, gearAction)
      }
    focus(mainIndex)
    if (observeDebuffs && debuffs() - load.statuses > oldNeg) {
      modern?.inflict()
      load.inflict(i)
    }
    if (
      fight &&
      marksBefore?.length &&
      fate &&
      alive(fate.acheron) &&
      fate.contact(
        i,
        affected.some((t) => t.count > 0 && marksBefore.includes(fight.foes[t.index]?.instance)),
      )
    )
      note?.('奇缘触发', '队友命中已有集真赤的目标，黄泉追加攻击入队')
    if (modern) {
      modern.after(i, attack, affected, mod, isFua, raw > 0, follow, true)
    }
    era?.after(
      i,
      attack,
      affected,
      third,
      raw > 0,
      follow,
      mod?.buffTo ?? (targetsAlly ? (target === '全队' ? -1 : supportIndex) : -2),
    )

    district?.after(i, attack, third, affected, damage + instantBreak, paid, !!follow, ultCost)
    modern?.finishDream(
      i,
      attack,
      affected.some((t) => !!t.delay),
    )
    if (climate?.register(attack, affected, isFua, i, !!sprite, u.c.element, !!ult))
      note?.('紊流叠层', '当前 ' + climate.stacks + ' / ' + climate.maxStacks)
    fight?.passives.command(
      i,
      attack,
      affected.filter((t) => t.count > 0).map((t) => t.index),
    )
    for (const t of affected) {
      focus(t.index)
      if (t.delay) fight?.passives.broken(i)
      if (
        fight?.foe.brain &&
        t.count &&
        fight.hp > 0 &&
        !fight.gauge.broken &&
        !fight.has('冻结') &&
        (fight.target.enemyId !== '1003010' || singleTarget(u, attack, label, reason))
      ) {
        const reply = fight.foe.brain.attacked() as EnemyMove | undefined
        if (reply)
          counterActions.push({
            index: t.index,
            instance: fight.foe.instance,
            move: { ...reply, target: i },
          })
      }
      special?.afterDamage(
        i,
        t.count,
        ult,
        isFua,
        !!follow?.asSkill,
        !!s.buffs.meiUlt,
        attack !== 'follow',
        style.numbyBoosted,
      )
    }
    focus(mainIndex)
    actionContext = undefined
    s.ord++
    damage += instantBreak
    s.damage += damage
    if (extra > 0) states[blessed].damage += extra
    damage += extra + windTotal
    total = fight ? fight.dealt : total + damage
    // 清账中穿插的真伤是独立显示段，不增加命中触发次数。只在报告中展开，不改原动作的目标快照。
    const cashRows =
      trace && id === '1406' && ult && immediate?.segments ? immediate.segments.length - count : 0
    const recordedArea = cashRows
      ? area?.map((x) => (x.index === mainIndex ? { ...x, count: x.count + cashRows } : x))
      : area
    if (trace)
      events.push({
        av,
        slot: i,
        name: sprite?.name ?? u.c.name,
        action: label,
        ...(weightAtStart ? { weightAtStart } : {}),
        ...(dragonCost !== undefined ? { dragonLevel: dragonCost } : {}),
        ...(decision ? { decision } : {}),
        ...(follow?.exRank
          ? { exRank: follow.exRank }
          : u.exRank && id === '1204' && attack === 'follow'
            ? { exRank: 'lord' as const }
            : {}),
        ...(fate && fate.dragon >= 0 ? { rankProgress: fate.remainder } : {}),
        ...(ult && id === '1302' ? { argentiCost: shortUlt ? 90 : 180 } : {}),
        reason,
        target,
        energy: s.energy,
        sp,
        damage,
        extra,
        extraOwner: extra ? blessed : null,
        ...(windTotal ? { windBySlot } : {}),
        additions: additions.length ? additions : undefined,
        approximateHits:
          approx ||
          mod?.approximate ||
          (id === '1203' && basic) ||
          (id === '1003' && skill && !!area?.some((t) => t.index !== mainIndex)) ||
          (id === '1107' && skill && !!area?.some((t) => t.count > 1)) ||
          undefined,
        targets: indirect.length ? recordedArea?.concat(indirect) : recordedArea,
        ...(era?.supportRatio(i) && !sprite ? { supportRatio: era.supportRatio(i) } : {}),
        segments: immediate?.segments,
        split: immediate?.split,
        crits,
        hits: count + cashRows,
        total,
        speed: sprite ? era!.memo.speed(i) : now,
        energyTeam: states.map((x) => x.energy),
        ...(!fight && district?.up && { fixedElationUp: true }),
        frame: fight?.snapshot({
          breakDamage: instantBreak,
          healing: fight.life.healed - previousHeal,
        }),
      })
    if (!fight) {
      era?.overlays(i, attack, affected, third, damage, extraMemo)
      return
    }
    let completed: number[] | undefined
    if (third?.tag === '焰息' || third?.tag === '龙息终结') {
      if (!breathTargets || third.turn) breathTargets = new Map()
      for (const t of affected) {
        if (!t.count) continue
        breathTargets.set(fight.foes[t.index].instance, t.index)
      }
      completed = []
      if (!third.deferAttack) {
        for (const [instance, slot] of breathTargets) {
          const x = fight.foes[slot]
          if (x?.instance === instance && x.hp > 0) completed.push(slot)
        }
        breathTargets = undefined
      }
    }
    if (!third?.deferAttack && (fight.king || fight.fiction || fight.peak)) {
      const contact = completed ?? affected.filter((t) => t.count > 0).map((t) => t.index)
      if (ult) fight.fiction?.ultimate(contact)
      if (fight.peak) {
        if (contact.length) fight.boss.peakAttack(i)
        const { lost, lock } = fight.peak.after(fight, i, contact, ult, skill, !!follow)
        if (lost && !specialResource(team[i].id) && states[i].energy < team[i].cap - EPS)
          states[i].energy = Math.max(0, states[i].energy - lost)
        if (lock) {
          if (!specialResource(team[i].id))
            states[i].energy = Math.max(0, states[i].energy - 0.3 * team[i].cap)
          conditions?.apply(
            i,
            { type: 'imprison', chance: 100000, turns: 1, value: 20 },
            '闭锁',
            enemyRoll++,
            0,
          )
        }
      }
      if (fight.fiction && !third?.stageElation) {
        const targets = contact.map((slot) => {
          focus(slot)
          return { slot, dotted: fight.activeDots > 0 }
        })
        focus(mainIndex)
        fight.fiction.afterAttack(attack, targets, av, !!sprite, !follow || !!sprite)
      }
      fight.king?.afterAttack(
        contact.map((j) => ({ instance: fight.foes[j].instance, phase: fight.bossPhase })),
        armorEpoch,
      )
    }
    if (fight.boss.active && !third?.deferAttack) {
      const contact = completed ?? affected.filter((t) => t.count).map((t) => t.index)
      fight.boss.command(
        i,
        attack,
        contact,
        paid,
        bossHooks(),
        area ?? [{ index: mainIndex, damage: immediate?.damage ?? 0, instant: instantBreak }],
        dragonCost ?? paid,
      )
      focus(mainIndex)
      for (const j of contact) {
        focus(j)
        fight.boss.struck(i, bossHooks())
      }
      focus(mainIndex)
    }
    if (legacy) {
      legacy.after(
        i,
        attack,
        area ?? [{ index: mainIndex, damage: immediate?.damage ?? 0, count }],
        atk,
        weatherHooks,
      )
      focus(mainIndex)
    }
    for (const t of indirect) {
      focus(t.index)
      if (fight.targetGone) defeat(i, 'bonus')
    }
    for (const t of affected) {
      focus(t.index)
      if (fight.hp <= 0) {
        const viaExtra = t.index === mainIndex && extra > 0
        const byWind = stageHits?.get(t.index)?.killer
        defeat(
          byWind ?? (viaExtra ? blessed : i),
          byWind !== undefined ? 'dot' : viaExtra ? 'bonus' : attack,
        )
        if (!fight.multiple) {
          fight.boss.elation4 = false
          fight.boss.sprite4 = false
          era?.overlays(i, attack, [], third, damage, extraMemo)
          return
        }
      }
    }
    focus(mainIndex)
    fight.boss.elation4 = false
    fight.boss.sprite4 = false
    era?.overlays(i, attack, affected, third, damage, extraMemo)
    if (ocean) {
      for (const hit of ocean) {
        if (fight.foes[hit.index]?.instance !== hit.instance) continue
        focus(hit.index)
        if (hit.hits) zoneEcho('海洋之诗', '昔涟强化普攻', hit.hits, hit.afterHitBroken)
        if (hit.extra && fight.foe.instance === hit.instance) zoneEcho('海洋之诗', '昔涟 · 停云赐福')
      }
      focus(mainIndex)
    }
    if (count) modern?.overlays(i, attack, affected, mod, lastHitTarget)
    for (const t of butterflies) {
      if (!t.value) continue
      focus(t.index)
      if (fight.done || fight.targetGone) continue
      talentDamage(damageStars.butterflyOwner, '希儿 · 乱蝶', t.value, false, 'true')
      if (fight.done || (!fight.multiple && fight.targetNumber !== targetID)) return
    }
    for (const t of affected) {
      focus(t.index)
      if (t.delay && !fight.targetGone && special?.meiActive && !fight.done)
        talentDamage(
          mei,
          '阮·梅 · 天赋击破',
          special.extraBreak(meiFactor(), shred(mei), effectiveRes(mei), vuln()),
          true,
        )
    }
    focus(mainIndex)
    if (!fight.multiple && fight.targetNumber !== targetID) return
    if (count && !fight.targetGone)
      for (const echo of load.echo()) {
        talentDamage(echo.slot, echo.name, echo.damage, false)
        if (fight.targetNumber !== targetID) return
      }
    for (const hit of results) {
      focus(hit.index)
      const ratio = hit.triggered?.detonateBleed
        ? val(u, 'talent', 1) + (has(u, 6) ? Math.max(0, count - 1) * 0.08 : 0)
        : hit.detonation
      if (!ratio || fight.targetGone || fight.done) continue
      const fireOnly = id === '1210'
      legacy?.environmentDots(
        ratio,
        fireOnly ? '火' : hit.triggered?.detonateBleed ? '物理' : undefined,
      )
      const match = (x: Tick) =>
        fireOnly
          ? ['灼烧', '奥迹', '烬煨'].includes(x.effect)
          : hit.triggered?.detonateBleed
            ? x.effect === '裂伤'
            : true
      const ticks = fight.ticks(tickDamage, ratio, fireOnly).filter(match)
      const extraTicks = fight.gauge.detonate().ticks.filter(match)
      tickAll(
        [...ticks, ...extraTicks.map((x) => ({ ...x, damage: x.damage * ratio }))],
        u.c.name + '引爆',
      )
    }
    focus(mainIndex)
  }
  function meiFactor() {
    return mei < 0 ? 0 : val(team[mei], 'talent', 1) + (has(team[mei], 6) ? 2 : 0)
  }
  function talentDamage(
    i: number,
    name: string,
    amount: number,
    isBreak: boolean,
    mask: number | 'true' = isBreak ? 0 : tag.additional,
    physicalBreak = false,
  ) {
    if (fight?.done || fight?.targetGone || amount <= 0 || !alive(i)) return 0
    if (!isBreak && mask !== 'true' && life?.polluxStruggling(i)) amount *= 0.1
    const actual = !fight
      ? amount
      : mask === 'true'
        ? fight.dealTrue(amount, av)
        : fight.deal(
            physicalBreak ? 'physicalBreak' : isBreak ? 'breakDamage' : 'direct',
            amount,
            av,
            false,
            mask,
          )
    if (isBreak && actual > 0) load.breakDamage(i)
    states[i].damage += actual
    total = fight ? fight.dealt : total + actual
    log(i, isBreak ? '击破结算' : '附加伤害', name, '敌方', actual, {
      breakDamage: isBreak ? actual : 0,
    })
    defeat(i, 'bonus')
    return actual
  }
  const counterActions: { index: number; instance: number; move: EnemyMove }[] = []
  function guardReward() {
    if (!fight?.pendingGuard || !fight.asId) return
    fight.pendingGuard = false
    const b = asBreakEffects(fight.asId),
      prev = fight.index
    focus(fight.bossSlot)
    if (b.bossActionValue != null) {
      const minimum = b.bossActionValue * enemySpeed()
      fight.foe.gap = fight.boss.siege ? Math.max(fight.foe.gap, minimum) : minimum
    }
    for (let i = 0; i < team.length; i++)
      if (alive(i)) {
        if (b.cleanseControl) conditions?.releaseControls(i)
        if (b.readyUltimates) bossHooks().readyUlt?.(i)
      }
    if (b.advanceAll) {
      initiative.advanceAll(b.advanceAll)
      if (!guestCasting())
        for (const m of era?.memo.all() ?? []) era?.memo.advance(m.owner, b.advanceAll)
    }
    if (b.restoreSkillPoints) point(availableSP() - sp)
    const stored = fight.guardStored
    fight.guardStored = 0
    if (stored > 0 && fight.hp > 0) {
      for (let packet = 1; packet <= 3 && fight.hp > 0; packet++) {
        manageDamage(
          fight.bossSlot,
          stored / 3,
          (axiom?.dotStored ? '持续腐化' : '末日追击') + ' · 物理附加 ' + packet + '/3',
          'chain',
          true,
          tag.additional,
        )
      }
    }
    log(
      4,
      '坚防守备击破',
      b.advanceAll
        ? '解除控制并全队行动提前'
        : b.restoreSkillPoints
          ? '激活终结技并恢复战技点'
          : '解除控制并激活终结技',
      '我方全体',
    )
    focus(prev)
  }
  function refill() {
    if (!fight?.stage || !fight.life.anyAlive()) return
    if (fight.asId && fight.foes[fight.bossSlot]?.killed) {
      fight.finishPack()
      fight.settleClear(av)
      return
    }
    if (fight.boss.siege?.hasReserves) fight.boss.siege.refill(bossHooks())
    if (fight.fiction?.waveCleared(fight.wave)) {
      fight.finishPack()
      fight.settleClear(av)
      return
    }
    if (!fight.hasReserve) return
    const prior = fight.index
    for (let j = 0; j < fight.foes.length; j++)
      if (fight.admit(j)) {
        fight.fiction?.enter(j, fight.foes[j].target as import('./model').EnemySpec, fight.wave)
        resetEnemy(j, true)
        lastDefeated = 0
        log(
          4,
          '增援入场',
          fight.name + ' · 第 ' + fight.wave + ' 波补位，保留队伍行动进度',
          '敌方 ' + (j + 1),
        )
      }
    focus(prior)
  }
  function followUps() {
    for (let depth = 0; depth < 64; depth++) {
      if (fight?.passives.pending) {
        const job = fight.passives.next()
        if (job) {
          const prior = fight.index
          focus(job.index)
          if (job.chain && !fight.targetGone) {
            const amount = fight.passives.chain(job.chain, av)
            total = fight.dealt
            log(4, '敌方连锁', job.chain.source + ' · ' + job.chain.name, fight.name, amount, {
              chain: amount,
            })
            if (fight.targetGone) defeat(-1, 'chain')
          } else if (
            job.move &&
            (job.move.posthumous || (!fight.done && !fight.gauge.broken && !fight.has('冻结')))
          ) {
            clock?.add('敌方联动', fight.name + ' · ' + job.move.name)
            useBrain(job.move)
          }
          focus(prior)
          continue
        }
      }
      guardReward()
      refill()
      if (fight?.pendingPhase && life!.anyAlive()) {
        transition()
        continue
      }
      if (fight?.boss.active && life!.anyAlive()) {
        const waiting = fight.readySplit
        if (waiting >= 0 && splitSting(waiting)) continue
      }
      if (fight?.boss.active) {
        const action = fight.boss.next()
        if (action) {
          focus(action.j)
          useBrain(action.move)
          continue
        }
      }
      if (fight?.done) return
      if (fight && counterActions.length) {
        const { index, instance, move } = counterActions.shift()!
        if (fight.foes[index]?.instance !== instance || !fight.foes[index]?.hp) continue
        focus(index)
        if (
          fight.has('冻结') ||
          fight.gauge.broken ||
          move.target == null ||
          !alive(move.target) ||
          life?.hooks.absent?.(move.target)
        )
          continue
        clock?.add('敌方反击', fight.name + ' → ' + team[move.target].c.name)
        useBrain(move)
        continue
      }
      const job =
        fate?.next((j) => alive(j) && !engaged(j) && !era?.absent(j)) ??
        // 记忆主开大时，先完成技能本身的迷迷伤害，再释放由此触发的裁决。
        (district?.queuedAssist && era?.queuedMemoUltimate ? era.next() : undefined) ??
        district?.next() ??
        era?.next() ??
        dest?.next() ??
        enhancement?.next(fight) ??
        fight?.next() ??
        modern?.next()
      // 取队列时可能已在回调中用附伤击空血条。插大前的自然回合尚未出手，
      // 先完成转阶段，避免提前扣除回合效果并让同一个人再次入场。
      if (!job && beforeAction >= 0 && fight?.pendingPhase && life!.anyAlive()) continue
      if (!job) return
      if (
        (era?.absent(job.slot) || engaged(job.slot)) &&
        !(job as Extra3).third?.memo &&
        !(job as Extra3).third?.offField
      )
        continue
      cast(job.slot, 'basic', job.name, job)
    }
    throw new Error('追加攻击队列未收敛')
  }
  let song = 0
  const order = autoUltOrder(team, smart)
  const cyrene = !smart && era ? team.findIndex((u) => u.id === '1415') : -1
  const afterOde = cyrene >= 0 ? autoUltOrder(team, false, true) : order
  const blade4 = !smart && district && team.some((u) => u.id === '1507')
  const inFurnace = blade4 ? autoUltOrder(team, false, false, true) : order
  const afterOdeInFurnace = blade4 && cyrene >= 0 ? autoUltOrder(team, false, true, true) : inFurnace
  const archer = !smart && era ? team.findIndex((u) => u.id === '1015') : -1
  let afterTiles = false
  function ults() {
    // 同一可操作窗口内沿用入窗时的优先级，昔涟首大刚充满的队友可先结算。
    const second = cyrene >= 0 && era?.memo.active(cyrene)
    const orderAtWindow =
      blade4 && district?.furnaceActive
        ? second
          ? afterOdeInFurnace
          : inFurnace
        : second
          ? afterOde
          : order
    // 消耗能量后如被其他事件再次充满，仍可在同一可操作窗口内继续插入。
    // 单独的环路保护只用于检测实现错误，不把未处理事件悄悄移到下一回合。
    for (let pass = 0; pass < 64; pass++) {
      let used = false
      for (const i of tactic?.order(orderAtWindow, states) ?? orderAtWindow) {
        // 火花二魂追加回合优先于时刻内新满的终结技，清场时仍由波次流程处理。
        if (district?.sparkFirst) return
        const u = team[i]
        if (fight?.done) return
        if (!alive(i) || engaged(i)) continue
        let shortUlt = false
        if (u.id === '1302' && states[i].energy >= 90 - EPS && states[i].energy < 180 - EPS) {
          const lethal = !!fight && fight.hp <= offensive(i, 'ult').atk * 0.6
          if (smart) shortUlt = !!policy.shortUlt || lethal
          else if (fight) {
            const enemies = fight.livingEnemies().map((j) => fight.foes[j].target)
            shortUlt = autoShortUlt(
              enemies.length,
              enemies.filter((x) => x.rank === 'normal').length,
              enemies.some((x) => x.rank === 'elite'),
              lethal,
            )
          }
        }
        if (district && (!district.canUlt(i) || fight?.boss.noUlt4(i))) continue
        if (district && !district.fieldAllows(u.id)) continue
        if (era && !era.canUlt(i)) continue
        if (modern && !modern.canUlt(i)) continue
        const need =
          u.id === '1505'
            ? 240
            : u.id === '1220'
              ? 6
              : u.id === '1221'
                ? 120
                : (era?.ultCost(i) ?? u.cap)
        if (!shortUlt && (u.cap <= 0 || states[i].energy < need - EPS)) continue
        if (!smart && modern && u.c.release.startsWith('2.')) {
          const target = recipient(i, 'ult')
          if (
            !auto2Ult(team, i, sp, {
              fight,
              energy: states[i].energy,
              superBreak: modern.breakTeam,
              support: target,
              beforeOwnAction: beforeAction === i,
              fullTarget: target >= 0 && states[target].energy >= team[target].cap - EPS,
            })
          )
            continue
        }
        const care = life?.ultTarget(i, smart) ?? -1
        if (
          u.p.role === '生存' &&
          !u.p.ult &&
          !u.p.ultHp &&
          !['1217', '8003', '1409', '1503'].includes(u.id) &&
          care < 0
        )
          continue
        if (u.id === '1202' || u.id === '1215') {
          const j = recipient(i, 'ult')
          if (j < 0 || !alive(j)) continue
          // 充能目标本身已满，先让对方消耗能量，外层循环会在同一可插入窗口复查。
          if (!smart && u.id === '1202' && states[j].energy >= team[j].cap - EPS) continue
        }
        // 预留的终结技只能在本人的强化准备窗口释放，不在推进 AV 时生成动作。
        if (smart && policy.holdForDraw && i === carry && !afterTiles) continue
        if (
          smart &&
          u.id === '1202' &&
          states[carry].energy >= team[carry].cap - EPS &&
          i !== carry &&
          team[carry].p.role !== '生存'
        )
          continue
        const planned = inputs?.[fight?.wave ?? 1]?.[i]?.[states[i].ord]
        if (inputs && (planned?.action !== 'ult' || av < (planned.notBefore ?? 0))) continue
        if (planned?.afterCast && states[planned.afterCast[0]].ord < planned.afterCast[1]) continue
        if (tactic?.hold(i, states, av, beforeAction)) continue
        if (decisions && fight) decisions.cast(i, av, fight, states, team)
        used = true
        cast(
          i,
          'ult',
          care >= 0
            ? '生命或护盾条件满足，插入终结技'
            : afterTiles && i === qingque
              ? '摸牌结束，在普通出手前插入终结技'
              : shortUlt
                ? '银枝使用 90 能量档（拟合）'
                : !smart && u.id === '1202'
                  ? '为未满能量的输出队友充能（拟合）'
                  : u.id === '1308'
                    ? '残梦达到 9 点，按集真赤层数选敌'
                    : u.id === '1220'
                      ? '飞黄达到 6 点，连续出招'
                      : u.id === '1221'
                        ? '消耗 120 点能量，进入格挡'
                        : u.id === '1301' && !smart
                          ? '全队状态或击破队条件满足，施放终结技（拟合）'
                          : '满足资源和形态条件，按当前优先级插入',
          undefined,
          care,
          shortUlt,
        )
        if (u.id === '1505') district?.finishFoxWindow()
        followUps()
        district?.applyNavigatorTechnique()
        if (tactic?.aidAfterUlt(i)) fight?.boss.tryKingAid(bossHooks())
      }
      if (!used) {
        district?.applyNavigatorTechnique()
        if (!district?.finishFoxWindow()) return
        followUps()
      }
    }
    throw new Error('终结技结算异常循环')
  }
  function enemySpeed() {
    if (fight?.foe.profileBoss?.idle) return 0
    return (
      (fight?.boss.speed() ?? 0) +
      (fight?.foe.overdrive ? 100 : 0) +
      ((fight?.target.spd ?? cfg.enemySpd) + (fight?.passives.speed() ?? 0)) *
        Math.max(
          0.1,
          (fight?.peak?.angry(fight.foe) ?? 0) +
            (fight?.gauge.speedFactor ?? 1) +
            (fight?.foe.spdTimer.turns ? fight.foe.selfSpeed / 100 : 0) -
            (slow.turns > 0
              ? star(team[team.findIndex((x) => x.id === '1002')]) >= 6
                ? 0.2
                : 0.12
              : 0) -
            (special?.enemySpeedReduction ?? 0) / 100 -
            load.enemySlow / 100 -
            (climate?.loss(2) ?? 0) / 100,
        )
    )
  }
  function finalizeLethal(lethalSlots: number[], pendingEnd: boolean) {
    if (!fight) return
    if (lethalSlots.length) fight.life.resolveMoon(lethalSlots)
    for (const k of lethalSlots) {
      if (!alive(k)) {
        fight.boss.ko3(k)
        initiative.remove(k)
        damageStars.removed(k)
        cleanse.clear(k)
        conditions?.clear(k)
      }
      clock?.add(
        alive(k) ? '复活生效' : '确认倒下',
        team[k].c.name + ' · 剩余生命 ' + Number(fight.life.hp[k].toFixed(2)),
      )

      if (!alive(k)) {
        chorus = Math.max(...team.map((v, j) => (alive(j) && hasCone(v, '20005') ? 7 + v.rank : 0)))
        cdAura = team.reduce(
          (n, v, j) =>
            n + (alive(j) && v.mode === 'gear' && v.planar === '310' && v.res >= 30 ? 10 : 0),
          0,
        )
        allyBonus = team.map((x, j) => partyBonus(j, x.c.element))
        if (k === fu) for (const st of states) removeBuff(st, 'fu')
        if (k === mei)
          for (const st of states) {
            removeBuff(st, 'mei')
            removeBuff(st, 'meiUlt')
          }
        if (k === yukong) {
          song = 0
          for (const st of states) removeBuff(st, 'yukong')
        }
      }
    }

    if (lethalSlots.length) sp = Math.min(sp, availableSP())
    if (pendingEnd && lethalSlots.some((k) => alive(k)))
      clock?.add('取消结束', '复活成功，保留队列并继续结算')
  }
  const lethalTargets: number[] = []
  let checkEnd = false
  function onLethal(i: number) {
    lethalTargets.push(i)
    const pending = !checkEnd && life?.lowest() === -1
    if (pending) checkEnd = true
    clock?.add('濒死判定', team[i].c.name + ' · 生命归零')
    if (pending) clock?.add('结束前检查', '检查免死、复活和未结算伤害')
  }
  function finalize() {
    finalizeLethal(lethalTargets, checkEnd)
    lethalTargets.length = 0
    checkEnd = false
  }
  // 用同一套伤害与死亡入口处理技能链、紊流和阶段机制，避免合并为队员输出。
  function manageDamage(
    j: number,
    n: number,
    name: string,
    kind: 'chain' | 'turbulence',
    fixedLoss = false,
    mask: number | 'true' = 0,
  ) {
    if (!fight || !fight.foes[j]?.hp || !fight.life.anyAlive()) return
    const old = fight.index
    focus(j)
    const dealt =
      mask === 'true' ? fight.dealTrue(n, av, kind) : fight.deal(kind, n, av, fixedLoss, mask)
    total = fight.dealt
    log(
      4,
      kind === 'chain' ? '机制结算' : fight.fiction ? '虚构叙事' : '记忆紊流',
      name,
      fight.name,
      dealt,
      kind === 'chain' ? { chain: dealt } : { turbulence: dealt },
    )
    if (fight.targetGone) defeat(-1, 'chain')
    focus(old)
  }
  function resetEnemy(j: number, newUnit: boolean) {
    if (!fight) return
    focus(j)
    load.resetFoe()
    special?.newTarget(newUnit)
    damageStars.newTarget()
    cleanse.newTarget()
    fight.life.clearEnemy()
    if (newUnit && era?.active) era.spawn()
    if (newUnit && modern?.initialized) modern.spawn()
    if (newUnit) note?.('召唤入场', fight.name + ' · ' + (j + 1) + ' 号位')
  }
  function spawn(id: string, owner?: number) {
    if (!fight || (fight.asId && !asCanSummon(fight.asId, id))) return -1
    const old = fight.index
    const m = cfg.encounter?.moc
    const spec = m ? mocEnemy(id, cfg.enemyLevel, true, m.season, m.side) : fight.spawnSpec(id)
    const j = fight.summonEnemy(spec, owner)
    if (j >= 0) {
      resetEnemy(j, true)
      log(4, '召唤入场', fight.name + ' · 新单位进入战斗', '自身')
    }
    focus(old)
    return j
  }
  let helpers: ReturnType<typeof makeBossHooks> | undefined
  function bossHooks() {
    helpers ??= makeBossHooks()
    helpers.av = av
    return helpers
  }
  function makeBossHooks() {
    return {
      av,
      afflictions: conditions!,
      punch: (n: number) => district?.punch(n, false, true),
      punchTotal: () =>
        (fight?.king?.deferOvertake ? district?.punchCount : district?.clock.punch) ?? 0,
      extraAha: (n: number) => district?.clock.extra(n, '首领机制'),
      sp: () => sp,
      barrier4: (i: number, consume: boolean) => (consume ? barrier.delete(i) : barrier.has(i)),
      tickDots4: (j: number) => {
        if (!fight?.foes[j]?.hp) return
        const old = fight.index
        focus(j)
        tickAll([...fight.ticks(tickDamage), ...fight.gauge.detonate().ticks], '首领引爆')
        focus(old)
      },
      bossSpawn: spawn,
      decay: (i: number, n: number, name: string, nonlethal: boolean) => {
        if (!life || !alive(i)) return
        const actual = life.decay(i, n, nonlethal)
        note?.('衰亡', name + ' · ' + team[i].c.name + ' 扣除生命 ' + Math.round(actual))
      },
      delay: (i: number, n: number) => initiative.advance(i, -n),
      energy: (i: number, n: number) => {
        if (n >= 0) scaled(i, n)
        else if (!specialResource(team[i].id)) states[i].energy = Math.max(0, states[i].energy + n)
      },
      heroAttack: (i: number, n: number, turns: number) =>
        buff(i, 'bossAttack', { turns, atk: (team[i].baseAtk * n) / 100 }),
      lose: (i: number, n: number, name: string) => {
        life?.lose(i, n)
        note?.(name, '扣除生命，保留至少 1 点')
      },
      clearControl: (j: number) => {
        special?.clearControl(j)
        if (!fight || !legacy) return
        const old = fight.index
        focus(j)
        try {
          legacy.cleanseFreeze()
        } finally {
          focus(old)
        }
      },
      point: enemyPoint,
      spawn,
      note: (key: string, message: string) => clock?.add(key, message),
      advance: (i: number, pct: number) => initiative.advance(i, pct),
      advanceAll: (pct: number) => initiative.advanceAll(pct),
      heroBarrier: (i: number) => barrier.add(i),
      heroBonus: (i: number, value: number, turns: number) =>
        buff(i, 'sculpture', { turns, bonus: value }),
      shieldedLoss: (i: number, raw: number, label: string) => {
        if (!life || !alive(i)) return
        const before = life.healed
        const r = life.shieldedLoss(i, raw, onLethal)
        finalize()
        log(4, '轮盘炸膛', label, team[i].c.name, 0, {
          incoming: r.damage,
          absorbed: r.absorbed,
          healing: life.healed - before,
        })
      },
      kingAid: (j: number, hpFraction: number, toughness: number, hits: number, label: string) => {
        if (!fight?.king || !fight.foes[j]?.hp || !life?.anyAlive()) return
        const prior = fight.index
        focus(j)
        const enemy = fight.foe
        const raw = (enemy.target.hp * hpFraction) / hits
        let damage = 0,
          instant = 0,
          done = 0
        const segments: HitRecord[] = []
        for (let k = 0; k < hits && fight.hp > 0; k++) {
          const before = fight.gauge.value
          const amount = fight.deal('chain', raw, av)
          let extra = 0
          if (
            fight.hp > 0 &&
            !fight.gauge.broken &&
            fight.gauge.weak('量子') &&
            !fight.boss.locked() &&
            fight.passives.canReduce()
          ) {
            const loss = fight.gauge.apply({
              id: '60051',
              action: 'ult',
              slot: 0,
              element: '量子',
              baseLoss: toughness / hits,
              breakEffect: 0,
              efficiency: 0,
              shred: 0,
              resistance: enemy.profile?.elemental.量子 ?? 0,
              vulnerability: vuln('量子'),
              repeat: k > 0,
              statusApplied: false,
            })
            if (loss.broke) {
              extra = fight.deal('breakDamage', loss.damage, av)
              fight.breakAV ??= av
              enemy.gap = shift(enemy.gap, -loss.delay)
              fight.onShatter()
            }
          }
          if (trace)
            segments.push({
              step: '量子支援',
              mult: (hpFraction * 100) / hits,
              raw,
              crit: false,
              critBonus: 0,
              bonus: 0,
              damage: amount,
              before,
              after: fight.gauge.value,
              breakDamage: extra,
            })
          done++
          damage += amount
          instant += extra
        }
        fight.king.afterAttack([{ phase: fight.bossPhase, instance: enemy.instance }])
        total = fight.dealt
        log(4, '王棋支援', label + ' · 量子 ' + done + ' 段', fight.name, damage + instant, {
          chain: damage,
          breakDamage: instant,
        })
        if (trace)
          Object.assign(events.at(-1)!, {
            hits: done,
            segments,
            split: 'verified',
            name: '超银河欢愉魔术秀',
          })
        if (fight.targetGone) defeat(-1, 'chain')
        focus(prior)
      },
      heroHit: (i: number, raw: number, label: string, ignoreDefense = false) => {
        if (!life || !alive(i)) return
        const hp = life.healed
        const base = ignoreDefense ? raw * (1 + life.defense(i) / (10 * (cfg.enemyLevel + 20))) : raw
        const r = life.dot(i, base, cfg.enemyLevel, onLethal)
        if (r.fullEnergy != null) charge(r.fullEnergy, Infinity)
        finalize()
        log(4, '首领机制', label, team[i].c.name, 0, {
          incoming: r.damage + (r.shared?.damage ?? 0),
          absorbed: r.absorbed + (r.shared?.absorbed ?? 0),
          healing: life.healed - hp,
        })
      },
      cleanse: (j: number) => {
        if (!fight) return
        const old = fight.index
        resetEnemy(j, false)
        fight.clearEffects()
        focus(old)
      },
      readEnergy: (i: number) => {
        modern?.readEnergy(i)
        return states[i].energy
      },
      restoreEnergy: (i: number, n: number) => {
        if (team[i].id === '1308') modern?.restoreEnergy(i, n)
        else if (team[i].id === '1408') era?.restoreEnergy(i, n)
        else states[i].energy = n
      },
      pullCompanion: (i: number) => {
        era?.pushSummon(i)
        fight?.pullSummon(team[i].id)
        modern?.pullRabbit(i)
      },
      readyUlt: (i: number) => {
        if (!alive(i)) return
        const u = team[i]
        if (u.id === '1308' || u.id === '1220') modern?.readyUlt(i)
        else if (u.id === '1506' || u.id === '1511') district?.readyUlt(i)
        else if (specialResource(u.id)) era?.readyUlt(i)
        else charge(i, Math.max(0, (u.id === '1221' ? 120 : u.cap) - states[i].energy))
      },
      support: (j: number, n: number, label: string, kind: 'ice' | 'true') =>
        manageDamage(
          j,
          n,
          label + (kind === 'ice' ? ' · 冰属性支援' : ' · 真实伤害支援'),
          'chain',
          false,
          kind === 'true' ? 'true' : 0,
        ),
      collateral: (j: number, n: number, name: string, fixedLoss = false, trueDamage = false) =>
        manageDamage(j, n, name, 'chain', fixedLoss, trueDamage ? 'true' : 0),
    }
  }
  function openBoss() {
    if (!fight?.boss.active) return
    const old = fight.index
    for (const [j, x] of [...fight.foes].entries())
      if (x.brain instanceof BossBrain) {
        focus(j)
        if (!x.profileBoss?.boss) fight.boss.spawned(j)
        for (const move of fight.boss.siege?.opening(j) ?? x.brain.opening()) useBrain(move)
      }
    focus(old)
  }
  function splitSting(j: number) {
    if (!fight) return
    const index = fight.splitSting(j)
    if (index < 0) return false
    resetEnemy(index, true)
    const detail = '第 ' + (j + 1) + ' 位分裂出第 ' + (index + 1) + ' 位 · 满生命、满韧性，独立行动'
    note?.('真蛰虫分裂', detail)
    log(4, '真蛰虫分裂', detail, '敌方 ' + (index + 1))
    focus(fight.foes[j].hp > 0 ? j : index)
    return true
  }
  function transition() {
    if (!fight?.pendingPhase) return
    const prior = fight.index
    for (const [j, x] of fight.foes.entries()) {
      if (x.retired || x.hp > 0 || !fight.hasMoreBars(j)) continue
      const moves = fight.advancePhase(j, av)
      if (x.pool?.hidden) {
        for (const [k, y] of fight.foes.entries())
          if (y.pool === x.pool) {
            resetEnemy(k, false)
            era?.spawn()
            modern?.spawn()
          }
        focus(j)
      } else {
        resetEnemy(j, false)
        era?.spawn()
        modern?.spawn()
      }
      if (j === fight.debtIndex) {
        damageStars.moveDebt()
        fight.debtIndex = -1
      }
      const boss = (fight.foe.pool?.controller ?? fight.foe).brain as BossBrain
      fight.peak?.phase()
      fight.king?.phaseStart(boss.phase)
      const carryMarks =
        fight.king?.stage.id === 'king-48-normal' &&
        boss.phase === 3 &&
        cfg.encounter?.rules?.kingThirdMarks
      if (carryMarks) fight.king!.carryMarks(x.instance, fight.foe.instance)
      district?.limitHP(true, fight.king ? x : undefined)
      note?.('首领转阶段', fight.name + ' · 第 ' + boss.phase + ' 阶段，累计行动值不重置')
      log(
        4,
        '首领转阶段',
        '第 ' +
          boss.phase +
          ' / ' +
          boss.maxPhase +
          ' 阶段 · 恢复生命与韧性，' +
          (carryMarks ? '保留欢愉标记的原有回合' : '清除旧阶段负面'),
        '自身',
      )
      if (fight.foe.splitPending) {
        splitSting(j)
        if (fight.foe.splitPending) note?.('分裂等待', '场上无空位，等待空位后再召唤')
      }
      for (const m of fight.boss.siege?.opening(j) ?? moves) useBrain(m)
    }
    focus(fight.foes[prior]?.hp ? prior : (fight.livingEnemies()[0] ?? 0))
  }
  let nextCycle = Infinity
  const weatherHooks: LegacyHooks & { energy: (i: number, n: number) => void } = {
    punchline: (n) => district?.punch(n, true),
    extraAha: (n, vortex) => district?.clock.extra(n, '记忆紊流', vortex),
    note: (key, value) => clock?.add(key, value),
    repeatMemos: () => {
      for (const m of era?.memo.all() ?? []) m.repeat = true
    },
    elementWeak: (j, el) => !!(fight?.foes[j]?.gauge.weak(el) || era?.weak(el, j)),
    summonCount: (i) =>
      (era?.summonCount(i) ?? 0) +
      Number(modern?.legacySummon(i) ?? ['1204', '1112'].includes(team[i].id)),
    focus,
    sp: point,
    advance: (i) => initiative.pull(i),
    summon: spawn,
    energy: (i, n) => {
      if (!specialResource(team[i].id)) states[i].energy += n
    },
    debuffs,
    strike: (raw, k, n) => {
      if (!fight) return
      let amount = raw
      if (['skill', 'break'].includes(climate?.rule?.effect ?? '')) {
        const armor =
          (defense.turns > 0 && pela >= 0 ? pct(team[pela], 'ult', 1) : 0) +
          (special?.shred ?? 0) +
          load.shred +
          fight.passives.shred() +
          cfg.shred -
          cleanse.defense
        amount *= ((broken() ? 1 : 0.9) * (1 + vuln() / 100) * 2) / (1 + Math.max(0, 1 - armor / 100))
      }
      manageDamage(
        fight.index,
        amount,
        '第 ' + k + ' / ' + n + ' 段',
        'turbulence',
        false,
        climate?.rule?.effect === 'pointSurge' || climate?.rule?.effect === 'hitSurge' ? 'true' : 0,
      )
    },
    dots: (ratio) => {
      if (!fight) return
      const list = [
        ...fight.ticks(tickDamage, ratio),
        ...fight.gauge.detonate().ticks.map((t) => ({ ...t, damage: t.damage * ratio })),
      ]
      tickAll(list, '记忆紊流引爆')
    },
    randomDamage: (i, mult, el) => {
      const p = offensive(i)
      return direct({
        raw: (p.atk * mult) / 100,
        level: 80,
        enemy: cfg.enemyLevel,
        critExtra: 0,
        bonus: p.bonus + partyBonus(i, el),
        weaken: conditions?.weak(i),
        shred: shred(i) + p.ignore,
        resistance: effectiveRes(i, el) - p.pen,
        vulnerability: vuln(el),
        broken: broken(),
      })
    },
  }
  function beginCycle(wave: boolean) {
    if (!fight || !climate?.enabled) return
    nextCycle = av + (wave ? 150 : 100)
    const n = wave ? spentCycles : climate.cycle + 1
    const old = fight.index
    clock?.add('轮开始', '第 ' + fight.wave + ' 波 · 已用 ' + n + ' 轮')
    climate.begin(n, wave, weatherHooks)
    focus(fight.foes[old]?.hp ? old : (fight.livingEnemies()[0] ?? 0))
  }

  function useBrain(forced?: EnemyMove) {
    if (!fight || !conditions) return
    executeEnemy(
      fight,
      {
        av,
        trace,
        lastSkillUser,
        attack:
          (special?.enemyAttack ?? 1) *
          (era?.enemyAttack ?? 1) *
          (modern?.enemyAttack ?? 1) *
          Math.max(0, 1 - ((climate?.loss(0) ?? 0) + (legacy?.enemyReduction() ?? 0)) / 100) *
          (1 + fight.foe.power / 100),
        beforeMove: (m, target) => {
          modern?.enemyMove()
          climate?.actionStart()
          era?.actionStart()
          era?.enemyAction()
          fight.boss.before(m, target, bossHooks())
        },
        afterMove: (m, target, frame) => {
          fight.boss.after(m, bossHooks(), frame)
          if (fight.fiction && fight.target.enemyId === '8002050') {
            if (m.name === '跑…跑啊') fight.foe.rooted = true
            if (m.name === '呼…逃走了') {
              fight.fiction.escape(fight.index)
              fight.withdraw(fight.index)
              fight.settleClear(av)
              note?.('逃离战斗', '序列扑满退场并留出增援位置，不计击杀')
            }
          }
          if (!forced) modern?.enemySkill()
        },
        note,
        log,
        lethal: onLethal,
        finalize,
        hit: (i, n) => {
          load.struck(i, n)
          const delay = fight.peak?.received(fight, i)
          if (delay) initiative.advance(i, -delay)
        },
        gain: scaled,
        bonus: (r) => {
          r.bonusEnergy.forEach((n, j) => {
            if (n && alive(j)) charge(j, (n * regeneration(j)) / team[j].err)
          })
          for (const j of r.fullEnergy) if (alive(j)) charge(j, Infinity)
        },
        start: (effect, ordinal, source, atk, repeats) => {
          casting = { effect, ordinal, source, atk, repeats }
        },
        end: () => {
          casting = undefined
        },
        focus,
        drain,
        state: conditions,
        summon: (j) => resetEnemy(j, true),
      },
      forced,
    )
  }
  function enemyAction() {
    cursor.gap = 10000
    damageStars.enemyEnter()
    defense.enter()
    slow.enter()
    life?.beginEnemy()
    fight?.beginEnemyTurn()
    if (fight?.fiction) {
      fight.fiction.enemyTurn(fight.index)
      if (fight.targetGone || fight.done) return
    }
    era?.enemyEnter()
    district?.enemyEnter()
    modern?.enemyEnter()
    load.enemyEnter()
    special?.startEnemy()
    clock?.add('进入行动', '敌方回合开始，登记已有负面状态')
    if (fight?.boss.skipSleep(fight.index)) {
      log(4, '玄莲休眠', '休眠期间不行动', '自身')
      return
    }
    if (fight) {
      // 持续伤害先按敌人回合开始时的面板结算，再进行韧性恢复和攻击。
      const original = fight.targetNumber
      tickAll(fight.ticks(tickDamage), '回合开始')
      if (fight.done || fight.targetGone || fight.targetNumber !== original) return
      const misha = modern?.frozenSource ?? -1
      if (misha >= 0) {
        const p = offensive(misha)
        talentDamage(
          misha,
          '米沙 · 冻结',
          direct({
            raw: p.atk * val(team[misha], 'ult', 3),
            bonus: team[misha].bonus + p.bonus,
            weaken: conditions?.weak(misha),
            level: 80,
            enemy: cfg.enemyLevel,
            critExtra: 0,
            shred: shred(misha) + p.ignore,
            resistance: effectiveRes(misha) - p.pen,
            vulnerability: vuln(),
            broken: broken(),
            ignoreToughnessReduction: fight?.ignoreToughnessReduction,
          }),
          false,
        )
        if (fight.done || fight.targetGone || fight.targetNumber !== original) return
      }
      const frozen = special?.freezeDamage
      if (frozen) {
        const a = frozen.slot,
          p = offensive(a)
        talentDamage(
          a,
          '冻结解除',
          direct({
            raw: ((frozen.byHp ? fight.life.max[a] : p.atk) * frozen.mult) / 100,
            bonus: p.bonus + team[a].bonus + allyBonus[a],
            weaken: conditions?.weak(a),
            critExtra: 0,
            level: 80,
            enemy: cfg.enemyLevel,
            shred: shred(a) + p.ignore,
            resistance: effectiveRes(a),
            vulnerability: vuln(),
            broken: broken(),
            ignoreToughnessReduction: fight?.ignoreToughnessReduction,
          }),
          false,
        )
        if (fight.done) return
      }
      if (fight.targetGone || fight.targetNumber !== original) return
      const hold = !!special?.canDelay()
      const opening = fight.gauge.turn(!!frozen || !!modern?.frozen || hold || !!legacy?.frozen())
      tickAll(opening.ticks, '击破状态')
      if (fight.done || fight.targetGone || fight.targetNumber !== original) return
      if (opening.recovered) {
        if (fight.resetHistoricalGuard()) note?.('坚防守备', '历史末日首领恢复韧性，重新积累守备期伤害')
        special?.recovered()
        fight.boss.recovered()
        if (fight.target.enemyId === '8013141') {
          const detail =
            fight.boss.status(fight.index).find((s) => s.startsWith('引擎狭缝')) ?? '实际恢复韧性'
          note?.('引擎狭缝', detail)
          log(4, '引擎狭缝', detail, '自身')
        }
      }
      const skip = opening.skip || frozen || modern?.frozen || legacy?.frozen()
      if (fight.target.enemyId === moon && (opening.recovered || (!skip && !hold))) {
        // 神颅被动 OnAllowAction / OnEndBreak 只处理本体召唤物。未击破的手保留残韧。
        const hooks = bossHooks()
        for (const [j, child] of fight.foes.entries()) {
          if (child.owner !== fight.foe.instance || child.hp <= 0) continue
          const wasBroken = child.gauge.broken
          child.gauge.clearControlAndBreak()
          hooks.clearControl(j)
          if (wasBroken) note?.('神颅行动', child.profile?.name + ' 解除击破并恢复韧性')
        }
      }
      if (skip) {
        if (fight.interrupt()) clock?.add('打断蓄力', fight.name + ' · 冻结')
        cursor.gap = shift(10000, 50)
        log(4, '跳过行动', '冻结解除 · 下次行动提前 50%', '自身')
      } else if (hold && special) {
        const delay = special.extend()
        cursor.gap = 100 * delay
        log(4, '延后恢复', '残梅绽 · 保持击破并延后 ' + Number(delay.toFixed(3)) + '%', '自身')
        talentDamage(
          mei,
          '阮·梅 · 残梅绽',
          special.extraBreak(val(team[mei], 'ult', 4), shred(mei), effectiveRes(mei), vuln()),
          true,
        )
      } else if (fight.foe.brain && conditions) {
        observe?.commit()
        modern?.enemyAct()
        fight.foe.turns++
        useBrain()
        return
      } else {
        observe?.commit()
        modern?.enemyAct()
        const before = [...fight.life.shield]
        const oldHeal = fight.life.healed
        const lethalSlots: number[] = []
        let lethal = false,
          pendingEnd = false
        clock?.add(
          '敌方攻击',
          opening.recovered ? '恢复韧性 · 按仇恨选取目标' : '按仇恨选取单体目标',
          events.length,
        )
        fight.foe.turns++
        climate?.actionStart()
        era?.actionStart()
        era?.enemyAction()
        const hit = fight.life.strike(
          fight.enemyTurns++,
          fight.target.rawDamage * (special?.enemyAttack ?? 1) * (era?.enemyAttack ?? 1),
          cfg.enemyLevel,
          (k) => {
            lethal = true
            lethalSlots.push(k)
            pendingEnd = !fight.life.anyAlive()
            clock?.add('濒死判定', team[k].c.name + ' 生命归零，先检查复活与免死')
            if (pendingEnd) clock?.add('结束前检查', '场上无存活成员，检查复活效果后再确认胜负')
          },
        )
        const j = hit.target
        if (j < 0 && hit.memoHits?.length)
          log(4, '敌方攻击', '目标为忆灵', hit.memoHits[0].name, 0, {
            memoHits: hit.memoHits,
            incoming: hit.memoHits[0].damage,
            absorbed: hit.memoHits[0].absorbed,
          })
        if (j >= 0 && !fight.target.rawDamage)
          cleanse.struck(
            j,
            fight.enemyTurns,
            (dest?.transformed(j) ? 35 : 0) + (special?.yanRes(j) ?? 0) + (life?.starRes(j) ?? 0),
          )
        if (j >= 0) {
          finalizeLethal(lethalSlots, pendingEnd)
          load.struck(j, hit.damage)
          if (hit.shared)
            clock?.add(
              '伤害分摊',
              team[hit.shared.target].c.name +
                ' · 损失 ' +
                Number(hit.shared.damage.toFixed(2)) +
                ' 生命',
            )
          if (alive(j)) charge(j, (fight.target.hitEnergy * regeneration(j)) / 100)
          hit.bonusEnergy?.forEach((val, k) => {
            if (alive(k)) charge(k, (val * regeneration(k)) / team[k].err)
          })
          if (hit.fullEnergy !== undefined && hit.fullEnergy >= 0) charge(hit.fullEnergy, Infinity)
          log(
            4,
            '敌方攻击',
            opening.recovered ? '恢复韧性 · 按仇恨选取目标' : '按仇恨选取单体目标',
            team[j].c.name,
            0,
            {
              incoming: hit.damage + (hit.shared?.damage ?? 0),
              absorbed: hit.absorbed + (hit.shared?.absorbed ?? 0),
              healing: fight.life.healed - oldHeal,
            },
          )
          fight.struck(j, before[j] > 0)
        }
      }
      drain()
    }
  }
  function drain() {
    // 追击可改变能量和后续技能条件。所有已触发事件都在当前时点处理，不推进 AV。
    followUps()
    if (tactic?.takeAidWindow(states)) fight?.boss.tryKingAid(bossHooks())
    ults()
    if (modern)
      for (let guard = 0; guard < 8; guard++) {
        if (fight?.done) break
        const i = modern.takeExtra()
        if (i < 0) break
        if (!alive(i) || engaged(i)) continue
        cast(i, modern.skill(i, sp) ? 'skill' : 'basic', '额外行动', undefined, -1, false, true)
        followUps()
        ults()
      }
    if (district)
      for (let k = 0; k < 32; k++) {
        if (fight?.done || fight?.pendingWave) break
        const x = district.takeExtra()
        if (!x) break
        if (alive(x.i) && !engaged(x.i) && !era?.absent(x.i)) {
          const i = x.i,
            u = team[i]
          const skill = u.c.release.startsWith('4.')
            ? district.decision(i, sp).skill
            : u.c.release.startsWith('3.')
              ? !!era?.skill(i, sp, smart)
              : sp > 0 && u.p.skill > 0
          cast(i, skill ? 'skill' : 'basic', x.label + ' · 额外回合', undefined, -1, false, true)
          if (!fight?.king?.deferOvertake) followUps()
          district.endExtra()
          if (x.pearl) followUps()
          ults()
        } else district.endExtra()
      }
    // 再现不重置本人自然回合，也不打断为可插入终结技的新窗口。
    while (extraTurns > 0 && fight && !fight.done) {
      extraTurns--
      const i = fight.slots['1102']
      if (!alive(i) || engaged(i)) continue
      insideExtra = true
      cast(
        i,
        sp > 0 ? 'skill' : 'basic',
        '再现 · 不消耗普通回合，不连锁再现',
        undefined,
        -1,
        false,
        true,
      )
      followUps()
      insideExtra = false
      ults()
    }
  }
  function actorTurn(i: number) {
    if (life?.moonState && life.moonTurn(i, onLethal)) {
      finalize()
      if (!alive(i)) return
    }
    if (fight?.peak && life) {
      if (fight.peak.enter(i)) team.forEach((u, j) => charge(j, 0.25 * u.cap))
      if (fight.peak.choice === 53) district?.punch(6)
      const loss = fight.peak.has(58) ? 500 : fight.peak.has(59) ? 1000 : 0
      if (loss) {
        life.decay(i, loss, false)
        log(i, '血嗜', '回合开始流失 ' + loss + ' 点生命', team[i].c.name)
        if (!alive(i)) {
          fight.peak.leave(i)
          return
        }
      }
    }
    if (fate?.acheron === i) {
      fate.enter(i)
      note?.('奇缘重置', '黄泉进入回合，重置一次追击资格')
    }
    if (axiom?.lowHpTurnHeal && life && life.hp[i] <= life.max[i] * 0.01 && alive(i)) {
      life.restore(i, (life.max[i] * axiom.lowHpTurnHeal) / 100, i, false)
      note?.('生机焕发', team[i].c.name + ' 回合开始恢复生命')
    }
    const u = team[i],
      s = states[i]
    if (i === mei) {
      for (const key of ['mei', 'meiUlt'] as const) {
        const x = s.buffs[key]
        if (x && --x.turns <= 0) {
          for (const st of states) removeBuff(st, key)
          clock?.add('回合初到期', durationNames[key])
        }
      }
    }
    const ledger = new TurnDurations<BuffKey, Buff>(s.buffs, ['bronya', 'tingyun'])
    if (i === bronya) bronyaFollow = true
    const inheritedSong = song
    clock?.add('进入行动', u.c.name + ' · 登记本次已有的回合型效果')
    fight?.ensureDebt()
    beforeAction = i
    era?.enter(i)
    district?.enter(i)
    modern?.enter(i)
    if (fight?.boss.active) fight.boss.heroTurn(i, bossHooks())
    legacy?.allyEnter(i)
    damageStars.enter(i)
    dest?.enter(i)
    cleanse.enter(i)
    load.enter(i)
    special?.enter(i)
    const hand = enhancement?.enter(u.id, qingque >= 0 && alive(qingque))
    tileCharge()
    if (hand) clock?.add('回合初摸牌', hand)
    if (fight) {
      const heal = fight.start(i, s.turns)
      if (heal > 0) log(i, '持续治疗', '回合开始触发', u.c.name, 0, { healing: heal })
    }
    if (conditions && fight) {
      for (const tick of conditions.enter(i)) {
        if (!alive(i)) break
        const oldHeal = fight.life.healed
        const x = fight.life.dot(i, tick.raw, cfg.enemyLevel, onLethal)
        if (x.fullEnergy !== undefined && x.fullEnergy >= 0 && alive(x.fullEnergy))
          charge(x.fullEnergy, Infinity)
        finalize()
        log(4, '我方持续伤害', tick.name + ' · 回合开始', u.c.name, 0, {
          incoming: x.damage + (x.shared?.damage ?? 0),
          absorbed: x.absorbed + (x.shared?.absorbed ?? 0),
          healing: fight.life.healed - oldHeal,
        })
      }
      conditions.releaseDelay(i)
    }
    if (u.id === '1202' || u.id === '1303') {
      scaled(i, 5)
      clock?.add('回合初回能', u.c.name + ' · 当前能量 ' + Number(s.energy.toFixed(2)))
    }
    // 进入行动与真正出手之间只有已登记的准备阶段，AV 不变化。
    if (u.id === '1202' || u.id === '1303' || fight || u.passive === '21021') drain()
    if (era && !era.openTurn(i)) {
      // 准备阶段若已进入时墟铁墓，本次自然出手被替代。
      s.gap = 10000
      note?.('时墟铁墓', '变身已接管行动')
    } else if (fight && !fight.done && alive(i) && fight.boss.skip4(i)) {
      s.gap = 10000
      log(i, '被动行动', fight.boss.skip4(i), '自身')
      drain()
    } else if (fight && !fight.done && alive(i) && fight.boss.release(i)) {
      const allies = team.flatMap((_, j) => (j !== i && alive(j) ? [j] : []))
      const victim = fight.life.drawVictim(allies, roll(cfg.seed, sample, 2004010, s.ord, 8273))
      s.gap = 10000
      if (victim != null) {
        bossHooks().heroHit(victim, offensive(i, 'basic').atk, '言灵 · ' + u.c.name + ' 攻击队友')
        fight.boss.dominatedHit(victim, bossHooks())
        drain()
      } else log(i, '跳过行动', '支配 · 无可攻击的队友', '自身')
    } else if (!fight?.done && alive(i) && conditions?.blocked(i)) {
      s.gap = conditions.freeze(i) ? 5000 : 10000
      log(
        i,
        '跳过行动',
        conditions.freeze(i)
          ? '冻结 · 解冻后下一回合提前 50%'
          : conditions.stunned(i)
            ? '强烈震荡 · 无法行动'
            : '纠缠 · 无法行动',
        '自身',
      )
    } else if (!fight?.done && alive(i)) {
      observe?.commit()
      ledger.beforeAction()
      // 使用者先交出本回合的出手机会。拓星者归入姬子名下，额外回合不重置路程，不重跑进入行动。
      const beforeAssist = trace ? s.energy : 0,
        spBefore = sp
      const scheduled = inputs?.[fight?.wave ?? 1]?.[i]?.[states[i].ord]
      const request =
        conditions?.forced(i) === undefined &&
        district?.askAssist(i, inputs ? !!scheduled?.assist : undefined)
      if (request) {
        if (s.firstOrder < 0) s.firstOrder = naturalOrder
        naturalOrder++
        s.turns++
        s.gap = 10000
        beforeAction = -1
        log(i, '使用助战技', request.reason, '拓星者')
        if (trace)
          events.at(-1)!.decision = {
            kind: 'assist',
            beforeSP: spBefore,
            beforeEnergy: beforeAssist,
            method: smart ? 'smart' : 'auto',
          }
        drain()
        if (request.again) {
          if (fight?.done && (fight.pendingWave || fight.pendingPhase)) district?.carryTurn(i)
          else if (!fight?.done && alive(i) && !engaged(i)) {
            continuedTurn = i
            note?.('助战额外回合', u.c.name + ' · 同一行动值，可先插入终结技')
          }
        }
      }
      if (!request || continuedTurn === i) {
        const assisted =
          u.id === '1202' || u.id === '1101' || (!smart && u.c.release.startsWith('2.'))
            ? recipient(i, 'skill')
            : carry
        const active =
          u.id === '1202'
            ? !!states[assisted]?.buffs.benediction
            : u.id === '1207'
              ? song > 0
              : !!(s.buffs.mei || s.buffs.fu)
        const reserveHeal =
          !smart &&
          !!life &&
          sp > 0 &&
          autoReserve(
            team,
            (j) => i !== j && alive(j) && !engaged(j),
            (j) =>
              life.autoReserve(j) ||
              auto2Reserve(team, j, fight, modern?.fuyuan) ||
              auto4Reserve(fight, j),
          )
        if (!smart && fight?.multiple && (u.id === '1006' || u.id === '1305'))
          focus(targetFor('skill', u))
        const d = decide(
          team,
          i,
          sp,
          policy,
          smart,
          active,
          states[carry].gap / speed(carry),
          smart
            ? undefined
            : {
                turns: s.turns,
                enemies: fight?.aliveCount,
                support: assisted,
                supportNeedsPoint: needsPoint(assisted),
                reserveHeal,
                wolfNeedsImplant: u.id === '1006' && fight ? needsSilverWolf(fight) : undefined,
                debuffs: u.id === '1305' ? debuffs() : undefined,
                lukaEnhanced: special?.lukaEnhanced,
              },
        )
        if (smart && special && sp > 0) {
          if (
            (cleanse.defense > 0 ||
              fight?.foe.rebirth ||
              fight?.foe.atkTimer.turns ||
              fight?.foe.spdTimer.turns) &&
            u.id === '1106'
          ) {
            d.skill = true
            d.reason = '战技驱散敌方增益'
          }
          if (u.id === '1215' && special.needsBurden) {
            d.skill = true
            d.reason = '施加或刷新承负'
          }
          if (u.id === '1006' && special.needsImplant) {
            d.skill = true
            d.reason = '植入首位队友弱点并降低抗性'
          }
          if (u.id === '1111') {
            d.skill = !special.lukaEnhanced
            d.reason = d.skill ? '施加裂伤并累积斗志' : '消耗斗志引爆裂伤'
          }
        }
        if (modern && u.c.release.startsWith('2.')) {
          d.skill = modern.skill(i, sp)
          const save =
            smart &&
            i !== carry &&
            d.skill &&
            !modern.priority(i) &&
            u.p.role !== '生存' &&
            modern.cost(i) > 0 &&
            (sp - modern.cost(i) < policy.reserve || (!policy.secondary && u.p.role === '输出'))
          if (save) d.skill = false
          d.reason = save
            ? '按策略保留主输出战技点'
            : d.skill
              ? '按队伍资源和当前状态施放战技'
              : '普攻分支或保留战技点'
        }
        if (!smart && modern && u.c.release.startsWith('2.')) {
          const ai = auto2Skill(team, i, sp, d.skill, {
            fight,
            reserveHeal,
            turns: s.turns,
            cost: modern.cost(i),
            active: modern.ally[i].has(u.id === '1301' ? '强化普攻' : '伴舞'),
            transformed: !modern.canUlt(i),
            blessed: modern.ally[assisted]?.has('蒙福者'),
            support: assisted,
            supportNeedsPoint: needsPoint(assisted),
            rabbitCount: modern.fuyuan,
            superBreak: modern.breakTeam,
          })
          d.skill = ai.skill
          d.reason = ai.reason
        }
        if (district && u.c.release.startsWith('4.'))
          Object.assign(d, district.decision(i, sp, reserveHeal))
        if (era && u.c.release.startsWith('3.')) {
          if (smart) {
            d.skill = era.skill(i, sp, true, policy.reserve)
            d.reason = d.skill ? '按智能方案施放战技' : '按形态普攻或为队伍回点'
          } else Object.assign(d, era.autoDecision(i, sp, reserveHeal, availableSP()))
        }
        if (
          archer >= 0 &&
          alive(archer) &&
          d.skill &&
          auto3Bank(u.id, sp, availableSP(), modern?.cost(i) ?? 1) &&
          !(u.id === '1409' && life && life.fraction(life.lowest()) <= 0.5)
        ) {
          d.skill = false
          d.reason = '为 Archer 储备回路连接的战技点（拟合）'
        }
        const healCast = !smart && era && sp > 0 ? auto3Care(fight, i) : -1
        if (healCast >= 0 && u.id === '1301' && !modern?.ally[i].has('强化普攻')) {
          d.skill = true
          d.reason = '为遐蝶积累新蕊（拟合）'
        }
        const care =
          sp > 0 && life
            ? healCast >= 0 && u.id !== '1301'
              ? healCast
              : life.skillTarget(i, smart)
            : -1
        if (scheduled?.action === 'basic' || scheduled?.action === 'skill') {
          d.skill = scheduled.action === 'skill' && (u.p.skillCost ?? 1) <= sp
          d.reason = '实战记录'
        }
        const forced = conditions?.forced(i)
        const options = fight?.livingEnemies() ?? []
        const forcedIndex =
          forced === -1
            ? options[Math.floor(roll(cfg.seed, sample, +u.id, s.ord, 9471) * options.length)]
            : options.find((j) => fight?.foes[j].instance === forced)
        if (forced !== undefined && forcedIndex !== undefined)
          cast(
            i,
            'basic',
            forced === -1 ? '怒噪 · 随机普攻' : '嘲讽 · 指定普攻',
            undefined,
            -1,
            false,
            false,
            forcedIndex,
          )
        else if (u.id === '1315' && d.skill) {
          cast(i, 'skill', '进入绝命对峙，本回合继续')
          drain()
          if (alive(i) && !fight?.done && !engaged(i))
            cast(i, 'basic', '对峙后的强化普攻', undefined, -1, false, true)
        } else if (u.id === '1205' && reserveHeal && sp === 1 && !dest?.inHellscape(i))
          cast(i, 'basic', d.reason)
        else if (dest && usesDestruction(u.id)) {
          const oldHealing = life?.healed ?? 0
          if (u.id === '1205' && !dest.inHellscape(i) && sp > 0)
            clock?.add('战技开始', '刃 · 进入地狱变')
          const prep = dest.prepare(i, d.skill, sp)
          if (fight?.boss.active && sp > prep.sp)
            fight.boss.command(i, 'skill', [], sp - prep.sp, bossHooks())
          spend(i, sp - prep.sp)
          sp = prep.sp
          if (prep.note) {
            lastSkillUser = i
            fight?.passives.command(i, 'skill', [])
            clock?.add('回合内战技', prep.note)
            life?.before(i, 'skill')
            load.before(i, 'skill', false)
            life?.after(i, 'skill', false)
            load.after(i, 'skill', { hits: 0, crits: 0, broke: false })
            if (life && life.healed > oldHealing)
              log(i, '回合内治疗', '耗血后触发治疗', u.c.name, 0, { healing: life.healed - oldHealing })
            drain()
          }
          cast(i, prep.skill ? 'skill' : 'basic', prep.note || d.reason)
        } else if (enhancement && usesEnhanced(u.id)) {
          const reserve =
            smart && i !== carry
              ? policy.secondary
                ? policy.reserve
                : sp
              : Number(reserveHeal && u.id === '1213')
          let reason = '按当前资源结算'
          if (u.id === '1213') {
            if (smart && policy.bankForThree && i === carry && !enhancement.canMaximize(sp, reserve)) {
              reason = '当前资源不足三阶，选择普攻留点'
            } else {
              const selection = enhancement.prepare(u.id, sp, reserve)
              for (const e of selection.steps)
                clock?.add('强化选择', e.label + ' · 战技点 ' + sp + ' · ' + e.state)
              if (selection.steps.length) reason = '完成本回合强化选择'
            }
          } else {
            // 摸牌有即时消耗和返还。一次只执行一个战技，结算回能后再决定是否继续。
            for (let k = 0; k < 6 && !fight?.done; k++) {
              const e = enhancement.prepare(u.id, sp, reserve, 1).steps[0]
              tileCharge()
              if (!e) break
              climate?.actionStart()
              era?.actionStart()
              spend(i, 1)
              if (e.sp === sp) load.spRecovered(i, 1)
              sp = e.sp
              if (fight?.boss.active) fight.boss.command(i, 'skill', [], 1, bossHooks())
              lastSkillUser = i
              fight?.passives.command(i, 'skill', [])
              life?.before(i, 'skill')
              load.before(i, 'skill', false)
              life?.after(i, 'skill', false)
              load.after(i, 'skill', { hits: 0, crits: 0, broke: false })
              reason = '战技摸牌后结算'
              clock?.add('回合内战技', e.label + ' · 战技点 ' + sp + ' · ' + e.state)
              if (k === 0 && hasCone(u, '20013')) {
                scaled(i, 7 + u.rank)
                clock?.add('光锥回能', '灵钥 · 当前能量 ' + Number(s.energy.toFixed(3)))
                drain()
              } else if (
                (has(u, 2) && s.energy >= u.cap - EPS) ||
                fight?.passives.pending ||
                fate?.waiting
              )
                drain()
              if (!alive(i)) break
            }
            if (smart && policy.holdForDraw && i === carry && !fight?.done) {
              afterTiles = true
              drain()
              afterTiles = false
            }
          }
          if (!fight?.done) cast(i, 'basic', reason)
        } else if (care >= 0)
          cast(
            i,
            'skill',
            healCast >= 0 ? '为遐蝶积累新蕊（拟合）' : life!.careReason(i, care, smart),
            undefined,
            care,
          )
        else if (smart && !alive(carry) && ['1202', '1101'].includes(u.id))
          cast(i, 'basic', '预设辅助目标已倒下')
        else
          cast(
            i,
            d.skill ? 'skill' : 'basic',
            life ? d.reason.replace('静态单靶无受伤事件', '未达到治疗或护盾阈值') : d.reason,
          )
        drain()
        if (era && u.id === '1015' && d.skill)
          for (let n = 1; n < 5 && alive(i) && !fight?.done && era.repeatArcher(i, sp); n++) {
            cast(i, 'skill', '回路连接 · 第 ' + (n + 1) + ' 次战技', undefined, -1, false, true)
            drain()
          }
      }
      continuedTurn = -1
    }
    // 同 AV 的下一名角色也要等本次离场，不允许通过新一轮 cast 替换回合所有权。
    beforeAction = -1
    if (modern?.endGuard()) drain()
    clock?.add('结算离场', '处理完插入动作后，扣除本次登记且未被替换的效果')
    if (i === mei) {
      ledger.ignore('mei')
      ledger.ignore('meiUlt')
    }
    ledger.leave(
      (key) => {
        if (key === 'mei' || key === 'meiUlt' || key === 'fu')
          states.forEach((st) => removeBuff(st, key))
        else removeBuff(s, key)
      },
      clock
        ? (key, before, after) =>
            clock.add(
              '增益计时',
              durationNames[key] + '　' + before + ' → ' + after + (after === 0 ? ' · 移除' : ''),
            )
        : undefined,
    )
    if (inheritedSong > 0 && song === inheritedSong && --song === 0)
      states.forEach((st) => removeBuff(st, 'yukong'))
    enhancement?.leave(u.id)
    legacy?.allyLeave(i)
    damageStars.leave(i)
    conditions?.leave(i)
    cleanse.leave(i)
    if (fight?.boss.active) fight.boss.onHeroEnd(i, bossHooks())
    era?.leave(i)
    district?.leave(i)
    if (district) drain()
    modern?.leave(i)
    life?.end(i)
    load.leave(i)
    special?.exit(i)
    dest?.end(i)
    fight?.end(i)
    fight?.peak?.leave(i)
    clock?.add('离开行动', u.c.name + ' · 本回合结束')
  }
  function openTechniques(nextWave = false) {
    if (!fight || !special || !cfg.encounter) return
    const { initiator, techniques: active = [] } = cfg.encounter
    if (!active.length && !initiator) return
    const plans = openingPlans(team, active)
    const battle = fight
    function openingLoss(i: number, toughness: number, ignore: number, ignoreWeakness = false) {
      const u = team[i],
        id = u.id
      let instant = 0
      if (
        toughness > 0 &&
        !battle.done &&
        !battle.targetGone &&
        !battle.boss.locked() &&
        battle.passives.canReduce()
      ) {
        const brokenHit = battle.gauge.apply({
          id,
          slot: i,
          element: u.c.element,
          action: 'basic',
          baseLoss: toughness * (battle.boss.resonance() ? 3 : 1),
          efficiency: efficiencyBonus + (modern?.breaking(i, 'basic', impact(i)).efficiency ?? 0),
          exoRatio: Math.max(modern?.exo ?? 0, climate?.rule?.effect === 'exoVolley' ? 0.25 : 0),
          ignoreWeakness: ignoreWeakness || modern?.weak(u.c.element),
          breakEffect: impact(i),
          shred: shred(i) + ignore + load.breakIgnore(i),
          resistance: effectiveRes(i),
          vulnerability: vuln(u.c.element) + load.breakVulnerability(i),
          statusApplied: landsFor(i, battle.breakChance(u.c.element), 3899),
        })
        if (brokenHit.partial) {
          instant += battle.deal('breakDamage', brokenHit.damage, av, false, tag.technique)
          load.breakDamage(i)
        } else if (brokenHit.broke) {
          battle.passives.broken(i)
          battle.breakAV ??= 0
          cursor.gap = shift(cursor.gap, -brokenHit.delay - shatter(i, !!brokenHit.virtual).delay)
          instant += battle.deal('breakDamage', brokenHit.damage, av, false, tag.technique)
          load.onBreak(i)
          battle.onShatter()
          brokenByAttack()
        }
        dest?.after(i, 'basic', brokenHit.loss, brokenHit.broke, lethal(battle.index))
      }
      return instant
    }
    // 普通开怪只结算一次基础削韧，不借用角色的秘技效果或自然行动。
    function basicEntry() {
      if (nextWave || !initiator || battle.done || plans.some((p) => p.kind === 'attack')) return
      const i = team.findIndex((m) => m.id === initiator)
      if (i >= 0 && alive(i) && battle.livingEnemies().length) {
        focus(battle.livingEnemies()[0])
        const dmg = openingLoss(i, 10, offensive(i).ignore)
        states[i].damage += dmg
        total = battle.dealt
        log(i, '普攻开怪', team[i].c.name + ' · 开场先攻不占自然行动', '敌方', dmg, {
          breakDamage: dmg,
        })
        if (battle.hp === 0) defeat(i, 'bonus')
      }
    }
    for (const plan of plans) {
      // 阮·梅入场战技在先攻之后。
      if (plan.id === '1303') basicEntry()
      if (fight.done) break
      const i = plan.slot,
        u = team[i],
        id = u.id
      if (!alive(i)) continue
      if (nextWave && !['1310', '1308', '1220', '1408'].includes(id)) continue
      clock?.add(
        '秘技准备',
        plan.energy
          ? u.c.name +
              ' · 回能 ' +
              Number(Math.min(plan.energy, Math.max(0, u.cap - states[i].energy)).toFixed(2)) +
              '，上限 ' +
              u.cap
          : u.c.name +
              ' · ' +
              (plan.special === 'penacony' ||
              plan.special === 'amphoreus' ||
              plan.special === 'planarcadia'
                ? '秘技效果'
                : (plan.special ?? plan.debuff?.name ?? (plan.buff ? '攻击力提升' : '先攻'))),
      )
      if (id === '1407' && era?.memo.active(i))
        log(i, '秘技召唤', '以半血召唤死龙，队友耗血转为死龙生命', '死龙')
      if (plan.energy) charge(i, plan.energy)
      if (plan.buff) {
        team.forEach((x, j) => {
          if (plan.buff && (j === i || plan.buff.team))
            buff(j, ('pre' + i) as BuffKey, {
              turns: plan.buff.turns,
              atk: (x.baseAtk * plan.buff.atkPct) / 100,
            })
        })
      }
      if (['1104', '1107', '1110', '1203', '1208', '1211', '8003'].includes(id)) fight.life.technique(i)
      if (id === '1208') {
        all('fu', { turns: 99, crit: 12 })
        buff(i, 'fu', { turns: 2, crit: 12 })
      }
      if (id === '1207') {
        gainSong(2)
      }
      if (id === '1303') {
        // 开场免费施放战技，不制造自然行动或改写行动路程。
        const before = fight.life.healed
        fight.life.before(i, 'skill')
        load.before(i, 'skill', false)
        const amp =
          pct(u, 'skill') + Math.min(36, Math.max(0, Math.floor((impact(i) - 120 + EPS) / 10) * 6))
        all('mei', { turns: 99, bonus: amp })
        buff(i, 'mei', { turns: 3, bonus: amp })
        team.forEach((_, j) => markDan(j))
        scaled(i, 30)
        load.after(i, 'skill', { hits: 0, crits: 0, broke: false })
        fight.life.after(i, 'skill', false)
        log(i, '秘技战技', '不消耗战技点和常规行动', '全队', 0, { healing: fight.life.healed - before })
        continue
      }
      enhancement?.opening(id)
      tileCharge()
      if (usesDestruction(id)) {
        const detail = dest?.technique(i)
        if (detail) clock?.add('秘技效果', detail)
      }
      const a = plan.attack
      if (!a) {
        const group = !!plan.debuff
        for (const j of group ? fight.livingEnemies() : fight.livingEnemies().slice(0, 1)) {
          focus(j)
          special.technique(plan)
          fight.opening(i)
        }
        continue
      }
      const hitsAll = [
        '1505',
        '1509',
        '1301',
        '1402',
        '1404',
        '8007',
        '1406',
        '1408',
        '1015',
        '1308',
        '1314',
        '1218',
        '1310',
        '1317',
        '1220',
        '1005',
        '1006',
        '1008',
        '1009',
        '1205',
        '1206',
        '1213',
        '1214',
        '1302',
      ].includes(id)
      const allStatus = ['1103', '1105', '1106', '1109'].includes(id)
      const pool = fight.livingEnemies()
      const count = hitsAll ? pool.length : id === '1210' && fight.multiple ? 4 : 1
      // 有伤害的秘技在首段前叠一层。多目标和弹射均只触发一次，单纯削韧不触发。
      if (count > 0 && !fight.done && (a.atk > 0 || a.hp > 0)) load.aeonStack(i)
      let gained = false
      const attacked = new Set<number>()
      for (let r = 0; r < count && !fight.done; r++) {
        const candidates = fight.livingEnemies()
        const targetIndex = hitsAll
          ? pool[r]
          : candidates[Math.floor(roll(cfg.seed, sample, +id, 0, 9600 + r) * candidates.length)]
        focus(targetIndex)
        if (fight.targetGone) continue
        const scatter = id === '1210' && fight.multiple
        if (id === '1102') special.technique(plan)
        const offense = offensive(i),
          raw =
            (offense.atk *
              (id === '1102'
                ? u.p.skill
                : id === '1220'
                  ? Math.min(1000, 200 + 100 * (pool.length - 1))
                  : a.atk) +
              fight.life.max[i] * a.hp) /
            100
        const forceCrit = id === '1102' || id === '1220'
        let dmg = 0,
          crits = 0,
          landed = 0
        for (
          let k = 0;
          k < (scatter ? 1 : a.hits) && !fight.targetGone && !fight.done && raw > 0;
          k++
        ) {
          const crit = forceCrit || roll(cfg.seed, sample, +id, 0, 3900 + k + r * 10) < offense.rate
          if (crit) crits++
          landed++
          dmg += fight.deal(
            'direct',
            direct({
              raw: raw / a.hits,
              bonus: u.bonus + allyBonus[i] + offense.bonus,
              weaken: conditions?.weak(i),
              level: 80,
              enemy: cfg.enemyLevel,
              shred: shred(i) + offense.ignore,
              resistance: effectiveRes(i) - offense.pen,
              vulnerability: vuln(u.c.element),
              critExtra: crit ? offense.cd : 0,
              broken: broken(),
            }),
            av,
            false,
            tag.technique,
          )
        }
        let instant = 0
        if (id === '1317') {
          const neighbors = Number(r > 0) + Number(r + 1 < count)
          const raw =
            3767.5533 *
            0.5 *
            (0.5 + fight.gauge.max / 40) *
            (2 + 1.8 * neighbors) *
            (1 + impact(i) / 100)
          const amount = direct({
            raw,
            bonus: 0,
            level: 80,
            enemy: cfg.enemyLevel,
            critExtra: 0,
            broken: broken(),
            shred: shred(i) + offense.ignore + load.breakIgnore(i),
            resistance: effectiveRes(i) - offense.pen,
            vulnerability: vuln() + load.breakVulnerability(i),
          })
          instant += fight.deal('breakDamage', amount, av, false, tag.technique)
        }
        instant += openingLoss(
          i,
          scatter ? a.toughness / 4 : a.toughness,
          offense.ignore,
          a.ignoreWeakness,
        )
        if (!fight.targetGone) {
          if (id !== '1102' && !allStatus)
            special.technique(plan, instant > 0, scatter ? 1 : undefined, r)
          else if (instant) special.openingBreak()
          if (allStatus)
            for (const j of fight.livingEnemies()) {
              focus(j)
              special.technique(plan)
              if (id === '1106' && debuffs() > 0 && !gained) {
                scaled(i, val(u, 'talent'))
                gained = true
              }
            }
          focus(targetIndex)
          fight.opening(i)
        } else if (allStatus) {
          for (const j of fight.livingEnemies()) {
            focus(j)
            special.technique(plan)
          }
          focus(targetIndex)
        }
        if (landed > 0) attacked.add(targetIndex)
        states[i].damage += dmg + instant
        total = fight.dealt
        log(i, '秘技先攻', u.c.name + ' · 开场攻击不占自然行动', '敌方', dmg + instant, {
          breakDamage: instant,
        })
        if (trace) Object.assign(events.at(-1)!, { crits, hits: landed })
        if (fight.hp === 0) defeat(i, id === '1102' ? 'skill' : 'bonus')
        else if (instant && special.meiActive)
          talentDamage(
            mei,
            '阮·梅 · 天赋击破',
            special.extraBreak(meiFactor(), shred(mei), effectiveRes(mei), vuln()),
            true,
          )
      }
      if (attacked.size) {
        // 同一次秘技的多段、群攻和弹射只触发一次攻击，缇宝另按命中的不同敌人计数。
        load.boxerStack(i, '秘技')
        district?.openingAttack(i)
        era?.tribbieEnergy(i, attacked.size)
      }
    }
    if (plans.at(-1)?.id !== '1303') basicEntry()
    if (!fight.done) focus(fight.livingEnemies()[0])
  }
  if (fate && fate.lord >= 0 && alive(fate.lord)) buff(fate.lord, 'exRank', { turns: 4, bonus: 240 })
  observeEnergy = true
  load.open()
  life?.open()
  era?.open()
  modern?.open()
  special?.open()
  district?.open()
  if (fight?.peak && life) {
    const peak = fight.peak
    peak.memo = () => era?.memo.count ?? 0
    royalShift = peakSpeed(
      peak.peak,
      team.map((_, i) => speed(i)),
    )
    for (let i = 0; i < 4; i++) {
      if (peak.openingLoss) life.hp[i] = Math.max(1, life.hp[i] - life.max[i] * peak.openingLoss)
      if (peak.exhaustion && !specialResource(team[i].id))
        states[i].energy = Math.max(0, states[i].energy - (team[i].cap * peak.exhaustion) / 100)
    }
    if (trace) log(4, '异相仲裁', displayTerms(fight.stage!.note), '全场')
  }
  if (fight?.king && life) {
    const entry = fight.king.start(team.map((_, i) => speed(i)))
    royalShift = entry.speedPercent
    for (let i = 0; i < 4; i++)
      if (alive(i)) life.hp[i] = Math.max(1, life.hp[i] - life.max[i] * entry.hpLoss)
    log(
      4,
      '王棋入场',
      '生命降低 ' + 100 * entry.hpLoss + '% · 各位置速度增幅 ' + royalShift.join('% / ') + '%',
      '我方全体',
    )
  }
  if (!district) team.forEach((u, i) => load.elationGate(i, u.elation ?? 0))
  if (dest)
    team.forEach((_, i) => {
      if (alive(i)) charge(i, dest.opening(i))
    })
  team.forEach((u, i) => {
    if (!alive(i) || u.mode !== 'gear' || u.planar !== '308') return
    const actual = speed(i),
      pct = entryAdvance(u, actual)
    if (pct) initiative.advance(i, pct)
    clock?.add(
      '翁瓦克入场',
      u.c.name +
        ' · 面板 ' +
        Number(u.spd.toFixed(5)) +
        ' → 入场 ' +
        Number(actual.toFixed(5)) +
        (pct ? '，提前 40%' : '，未达 120'),
    )
  })
  openBoss()
  era?.wave()
  modern?.wave()
  district?.wave(true)
  openTechniques()
  beginCycle(true)
  drain()
  closePoint()
  const speeds = team.map(() => 0),
    dts = team.map(() => 0)
  let endAV = end
  for (let step = 0; step < 3000; step++) {
    // 限时任务在行动点检查截止，未完场连同所在尾块整体舍弃。固定样本不读取时钟。
    guard?.()
    if (fight?.pendingWave) {
      const memory = cfg.encounter?.waveRule !== 'continuous'
      if (memory) {
        // 本波已走完的整轮消耗预算。未用完的轮不计，下一波重新从 150 AV 开始。
        spentCycles += Math.max(0, Math.floor((av - fight.waveStart - 50 + EPS) / 100))
        endAV = end = av + windowAV(cfg.cycles - spentCycles)
        states.forEach((x, i) => {
          x.gap = 10000
          initiative.remove(i)
        })
      }
      fight.nextWave(av)
      enterPack()
      clock?.open('wave', '第 ' + fight.wave + ' 波', av)
      clock?.add(
        '新波开始',
        fight.foes.length +
          ' 名敌人 · ' +
          (memory ? '重排行动条，已用 ' + spentCycles + ' 整轮' : '保留我方剩余路程') +
          ' · 总计 ' +
          Number(av.toFixed(3)) +
          ' 行动值',
      )
      lastDefeated = 0
      lastSkillUser = undefined
      counterActions.length = 0
      fight.life.newWave()
      cleanse.newWave()
      damageStars.newWave()
      load.newWave()
      focus(0)
      special?.newWave()
      openBoss()
      era?.wave()
      modern?.wave()
      district?.wave()
      district?.resumeOrbit()
      openTechniques(true)
      beginCycle(true)
      if (extraTurns) clock?.add('跨波再现', '保留 ' + extraTurns + ' 次，不重置希儿自然行动')
      drain()
      closePoint()
      continue
    }
    if (fight?.pendingPhase && life!.anyAlive()) {
      clock?.open('cycle', '首领转阶段', av)
      transition()
      district?.resumeOrbit()
      drain()
      closePoint()
      continue
    }
    // 自建的特殊满场阵容不能覆盖已有单位。在下一个合法时点补入分裂体。
    if (fight?.boss.active && life!.anyAlive()) {
      const waiting = fight.readySplit
      if (waiting >= 0) {
        clock?.open('cycle', '真蛰虫分裂', av)
        splitSting(waiting)
        closePoint()
      }
    }
    if (fight?.done) break
    for (let i = 0; i < states.length; i++) {
      speeds[i] = speed(i)
      dts[i] =
        alive(i) &&
        !district?.blocked(i) &&
        !era?.blocked(i) &&
        !modern?.blocked(i) &&
        !fight?.boss.gripped(i)
          ? states[i].gap / speeds[i]
          : Infinity
    }
    let nextFoe = 0
    let wait = Infinity
    if (fight?.multiple) {
      for (let j = 0; j < fight.foes.length; j++) {
        if (fight.foes[j].hp <= 0) continue
        focus(j)
        const foe = fight.foe,
          rate = enemySpeed()
        foe.rate = rate
        if (foe.gap / rate < wait) {
          wait = foe.gap / rate
          nextFoe = j
        }
      }
      focus(nextFoe)
    }
    const rate = fight?.multiple ? fight.foe.rate : enemySpeed()
    const controller = fight?.controller()
    const groupTime = controller ? controller.gap / controller.rate : Infinity
    const modernTime = era?.frozenClock ? Infinity : (modern?.time ?? Infinity)
    const bossTime = fight?.boss.timer ?? Infinity
    const thirdTime = era?.time ?? Infinity
    // 同一行动点只计算一次阿哈速度，复用刚读取的角色速度。下个点重新取存活与加速状态。
    const ahaRate =
      district && !era?.frozenClock && district.clock.punch > 0 ? district.clockSpeed(speeds) : 0
    const fourthTime = era?.frozenClock ? Infinity : (district?.nextTime(ahaRate) ?? Infinity)
    const extraTime = Math.min(modernTime, groupTime, bossTime, thirdTime, fourthTime)
    const summonTime = era?.frozenClock ? Infinity : (fight?.summonTime ?? Infinity)
    const next = initiative.next(
      dts,
      fight?.multiple ? wait : cursor.gap / rate,
      Math.min(summonTime, extraTime),
    )
    const surgeEnd = fight?.fiction?.surgeUntil() ?? Infinity
    const expire = surgeEnd < end - EPS && surgeEnd <= nextCycle && av + next.delta >= surgeEnd - EPS
    const crossing = !expire && nextCycle < end - EPS && av + next.delta >= nextCycle - EPS
    const dt = expire ? Math.max(0, surgeEnd - av) : crossing ? Math.max(0, nextCycle - av) : next.delta
    if (av + dt >= end - EPS) break
    if (damage300 === undefined && !inDamageWindow(offsetAV + av + dt)) {
      damage300 = total
      meter?.capture300(states)
      if (meter?.ratingWindow && fight)
        meter.ratingWindow.at300 = {
          intact: fight.aliveRate,
          wipe: fight.boss.partyGone(),
          kills: fight.kills,
        }
      if (life?.roleMeter) life.roleMeter = undefined
      if (fight) damageTags300 = { ...fight.damageTags }
      // 与前 300 AV 输出共用边界，先取血量快照再处理恰好 300 的技能或轮次效果。
      if (fight?.stage?.peak) bossAtZero = bossState(fight).bossProgress
    }
    if (observe && !crossing && !expire)
      observe.prepare(
        offsetAV + av,
        offsetAV + (av + dt),
        carried ? 2 : (fight?.wave ?? 1),
        next,
        dts,
        speeds,
        fight,
        fight?.multiple ? wait : cursor.gap / rate,
        controller,
        groupTime,
      )
    av += dt
    for (let j = 0; j < states.length; j++)
      if (!district?.blocked(j) && !era?.blocked(j) && !modern?.blocked(j) && !fight?.boss.gripped(j))
        states[j].gap = remaining(states[j].gap, speeds[j], dt)
    if (fight?.multiple) {
      for (const foe of fight.foes) if (foe.hp > 0) foe.gap = remaining(foe.gap, foe.rate, dt)
    } else cursor.gap = remaining(cursor.gap, rate, dt)
    if (!era?.frozenClock) fight?.step(dt)
    fight?.boss.step(dt)
    // 虚构的战意加速由当前 AV 判断，推进时间后可能刚到结束点，要重读此刻的速度。
    if (!era?.frozenClock) district?.step(dt, fight?.fiction ? undefined : ahaRate)
    era?.step(dt)
    if (!era?.frozenClock) modern?.step(dt)
    if (controller) controller.gap = remaining(controller.gap, controller.rate, dt)
    if (expire) {
      fight?.fiction?.advanceClock(av)
      clock?.open('cycle', '战意汹涌结束', av)
      clock?.add('战意结算', '恢复常规速度和战意积累')
      closePoint()
      continue
    }
    if (crossing) {
      clock?.open('cycle', '轮开始', av)
      beginCycle(false)
      drain()
      closePoint()
      continue
    }
    turnStart()
    if (next.kind === 'turn') {
      if (fight?.multiple) focus(targetFor('skill', team[next.slot]))
      clock?.open('turn', team[next.slot].c.name, av)
      actorTurn(next.slot)
    } else if (
      next.kind === 'summon' &&
      district &&
      fourthTime === extraTime &&
      fourthTime <= summonTime
    ) {
      clock?.open('summon', district.name, av)
      note?.('独立行动', district.name + ' · 按自身剩余路程抵达')
      district.fire()
      drain()
    } else if (next.kind === 'summon' && era && thirdTime === extraTime && thirdTime <= summonTime) {
      clock?.open('summon', era.clockName, av)
      note?.('独立行动', era.clockName + ' · 不消耗队员普通回合')
      era.fire(district ? (m) => district!.bandMove(m) : undefined)
      drain()
    } else if (next.kind === 'summon' && fight && bossTime === extraTime && extraTime <= summonTime) {
      clock?.open('summon', '首领独立行动', av)
      const label = fight.boss.fire(bossHooks())
      note?.('独立行动', label)
      drain()
    } else if (
      next.kind === 'summon' &&
      extraTime <= summonTime &&
      controller &&
      fight &&
      groupTime <= modernTime
    ) {
      const j = fight.foes.findIndex((x) => x.pool?.controller === controller)
      const member = fight.foes[j]
      observe?.commit()
      clock?.open('enemy', controller.profile!.name, av)
      for (const [k, x] of fight.foes.entries())
        if (
          x.pool === member.pool &&
          (controller.target.enemyId !== '4014020' || controller.turns % 2 === 1)
        ) {
          x.gauge.clearControlAndBreak()
          bossHooks().clearControl(k)
        }
      controller.turns++
      controller.gap = 10000
      fight.foes[j] = controller
      focus(j)
      try {
        useBrain()
      } finally {
        fight.foes[j] = member
        focus(j)
      }
      drain()
    } else if (next.kind === 'summon' && modern && extraTime <= summonTime) {
      const label = modern.fire()
      clock?.open('summon', label, av)
      note?.('独立行动', label)
      if (label === '浮元') load.summonEnter()
      drain()
    } else if (next.kind === 'summon' && fight) {
      clock?.open('summon', fight.summonName, av)
      clock?.add('独立行动', '不消耗召唤者的普通回合')
      load.summonEnter()
      fight.summon()
      drain()
      fight.summonDone()
    } else {
      clock?.open('enemy', fight?.name ?? '敌方', av)
      const originalActor = fight?.foe.instance
      enemyAction()
      focus(nextFoe)
      if (fight && fight.foe.instance !== originalActor) {
        clock?.add('离开行动', '原阶段已退场')
        closePoint()
        continue
      }
      if (modern?.endGuard()) drain()
      focus(nextFoe)
      era?.enemyLeave()
      district?.enemyLeave()
      modern?.enemyLeave()
      fight?.endEnemyTurn()
      life?.endEnemy()
      load.enemyLeave()
      special?.endEnemy()
      slow.leave()
      defense.leave()
      damageStars.enemyLeave()
      clock?.add('离开行动', '敌方回合结束')
    }
    closePoint()
    if (step === 2999 && !fight?.done) throw new Error('单场事件数量超出上限')
  }
  if (fight?.done) endAV = av
  clock?.open('beforeEnd', '战斗', endAV)
  const reason =
    clock && fight?.boss.partyGone()
      ? fight.life.anyAlive()
        ? '机制判负'
        : '我方全员倒下'
      : fight?.clearAV != null
        ? '目标已击杀'
        : '统计窗口结束'
  clock?.add('战斗即将结束', reason + ' · 已检查濒死和复活结果')
  closePoint()
  clock?.open('end', '战斗', endAV)
  clock?.add('战斗结束', reason + ' · 确认最终统计')
  closePoint()
  const settled = fight?.result()
  if (fight?.stage?.peak && damage300 === undefined) bossAtZero = settled?.bossProgress
  return {
    total,
    damage300: damage300 ?? total,
    carry:
      cfg.encounter?.moc?.separate && life
        ? {
            hp: [...life.hp],
            energy: states.map((t) => t.energy),
            ...(life.moonState ? { moon: { ...life.moonState } } : {}),
            ...(life.survivalDebt ? { survivalDebt: { ...life.survivalDebt } } : {}),
          }
        : undefined,
    timeline: clock?.records ?? [],
    combat:
      fight && settled
        ? {
            ...settled,
            damageTags300: damageTags300 ?? { ...settled.damageTags },
            endAV,
            ...(bossAtZero ? { bossAtZero } : {}),
            spentCycles: fight.stage?.peak
              ? kingRounds(fight.clearAV ?? Math.min(fight.stage.limit - 1e-6, endAV))
              : cfg.encounter?.waveRule === 'continuous'
                ? Math.max(0, Math.floor((endAV - 50 + EPS) / 100))
                : spentCycles + Math.max(0, Math.floor((endAV - fight.waveStart - 50 + EPS) / 100)),
          }
        : null,
    events,
    units: states.map((s) => ({
      damage: s.damage,
      turns: s.turns,
      ults: s.ults,
      firstOrder: s.firstOrder,
    })),
    sp,
  }
}
export function trainingPlan(cfg: Config, team: Unit[]) {
  const smart = cfg.strategy === 'smart'
  const options = candidates(team, smart)
  // 拟合自动在战技点偏低、能量溢出等场景下可能优于候选规则。相同样本选出基线后，
  // 正式推演也必须保留整套自动规则，包括终结技插入时机。
  const autoDiffers =
    team.some((u) => u.c.release !== '2+' && !u.c.release.startsWith('1.')) ||
    options.length > 1 ||
    team.some((u) => u.id === '1002' || u.id === '1202' || u.id === '1009' || u.p.role === '削弱')
  if (smart && autoDiffers) options.push({ ...candidates(team, false)[0], autoBase: true })
  // 只对不改变后续状态的直伤取暴击期望。战技暴击判减速、加速和减防仍逐样本执行。
  const trials = cfg.encounter
    ? 12
    : team.some((u) => u.id === '1002' || u.id === '1201' || (u.id === '1106' && cfg.enemyRes > 0))
      ? 8
      : 1
  const waves = cfg.encounter?.waves
  const health =
    options.length > 1 && cfg.encounter
      ? (waves?.flat().reduce((n, x) => n + totalHealth(x), 0) ??
        cfg.encounter.enemies?.reduce((n, x) => n + x.hp, 0) ??
        cfg.encounter.hp * (cfg.encounter.targets ?? 1))
      : 1
  return {
    options: trainingCandidates(team, options, !!cfg.encounter),
    count: options.length,
    trials,
    health,
  }
}

// 每个候选在同一线程内按原样本顺序求和，返回一个数。并行化不改变浮点累加和同分规则。
export function trainOption(
  cfg: Config,
  team: Unit[],
  option: Policy,
  trials: number,
  health: number,
  guard?: () => void,
  offset = 0,
) {
  let sum = 0
  // 训练样本与报告样本分离，按暴击期望评估，禁止查询未来的测试样本。
  for (let j = 0; j < trials; j++) {
    guard?.()
    const r = run(cfg, team, option, 100000 + offset + j, false, !cfg.encounter, undefined, guard)
    // 先比较击杀次数，再比较全员存活次数、有效输出和完成时间。仅训练集用于选择。
    sum +=
      r.combat && cfg.encounter
        ? Number(r.combat.clearAV !== null) * 1024 +
          Number(r.combat.alive) * 32 +
          r.total / health +
          (r.combat.clearAV === null ? 0 : 1 - r.combat.clearAV / battleLimit(cfg))
        : r.total
  }
  return sum
}
export function bestPolicy(plan: ReturnType<typeof trainingPlan>, scores: readonly number[]) {
  let best = plan.options[0],
    score = -1
  for (let i = 0; i < scores.length; i++) {
    if (scores[i] > score) {
      best = plan.options[i]
      score = scores[i]
    }
  }
  return { ...best, count: plan.count, autoBase: !!best.autoBase }
}
export function optimize(cfg: Config, team: Unit[], guard?: () => void) {
  const plan = trainingPlan(cfg, team)
  const scores =
    plan.options.length === 1
      ? []
      : plan.options.map((option) => trainOption(cfg, team, option, plan.trials, plan.health, guard))
  return bestPolicy(plan, scores)
}
