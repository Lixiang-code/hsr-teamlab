import { tag } from './damageTags'
import { silverSequence } from './elation'
// 一次动作可以包含多段。分段只更新损伤与韧性，不创建新的行动时点。
import { asDamageTaken } from './challengeAS'
import { damageHitStar, star } from './damageStars'
import { lossWeights } from './weights'
import { toughnessLoss } from './break'
import type { Action, EncounterState } from './encounter'
import type { EnhancedHit } from './enhanced'
import { direct, roll } from './math'

import type { ObservedCast } from './replayInputs'
export type HitRecord = {
  beforeCap?: number
  step?: string
  modifiers?: string[]
  superDamage?: number
  exoBefore?: number
  exoAfter?: number
  virtualBreak?: boolean
  weltCrit?: boolean
  windDamage?: number
  meiAttack?: boolean
  target?: number
  mult: number
  raw: number
  crit: boolean
  critBonus: number
  bonus: number
  damage: number
  before: number | null
  after: number | null
  breakDamage: number
}
export type ObserveCrit = (
  slot: number,
  damage: number,
  rate: number,
  cd: number,
  crit: boolean,
  feedback: boolean,
  av: number,
) => void
export type HitInput = {
  observed?: ObservedCast
  supportRatio?: number
  damageMask?: number
  elationOnly?: { ignore: number; vulnerability: number }
  silverBox?: { rawPerPct: number; ignore: number; vulnerability: number }
  staticBoxes?: number[]
  weaken?: number
  exoRatio?: number
  breakAmp?: number
  refreshBreak?: () => { effect: number; amp: number; ratio: number; ignore: number }
  superRatio?: number
  universal?: number
  lossSplit?: number[]
  onShatter?: (virtual: boolean) => { delay: number; execute?: boolean }
  superBeforeBreak?: boolean
  breakAmpFactor?: number
  cash3?: number
  castorice?: boolean
  pattern?: {
    secondarySplit?: { hits: number[]; lossSplit?: number[] }
    front?: number
    firstBounce?: boolean
    unique?: boolean
    herta?: { stage: number; last: number }
    splash?: number
    loss?: number
    all?: boolean
    bounce?: number
    extra?: number
    random?: boolean
    extraLoss?: number
    orbit?: import('./starblazer').OrbitPlan
    silver?: {
      from: number
      spread: number
      end: number
      box: number
      roll: () => number
      reward: (kind: number, damage: number) => void
      progress: (n: number) => void
    }
    bands?: number[]
    rabbit?: boolean
  }
  observeCrit?: ObserveCrit
  weltAtStart?: boolean
  weltSlowed?: () => boolean
  step?: string
  prepare?: (ordinal: number) => { shred: number; cd: number; labels: string[] }
  prepare3?: () => {
    shred: number
    bonus: number
    vulnerability: number
    weak: boolean
    labels: string[]
  }
  afterHit3?: (segment: number) => void
  // 逐段联动延后结算时，以目标槽位和该目标的实际命中序号取回削韧后的状态。
  afterHitBroken?: boolean[][]
  // 同招所有目标共用一次失重增伤。目标自己的攻陷状态独立读取。
  weight?: { triggered: boolean; gain: number; active: () => boolean }
  onSegment?: (trapDelta: number) => number
  meiBonus?: boolean
  brokenAtSnapshot?: boolean
  offset?: number
  hitOffset?: number
  repeat?: boolean
  ignoreWeakness?: boolean
  id: string
  action: Action
  slot: number
  element: string
  seed: number
  sample: number
  ordinal: number
  trace: boolean
  expectation: boolean
  av: number
  teamLevel: number
  enemyLevel: number
  fixedBroken: boolean
  shred: number
  resistance: number
  vulnerability: number
  raw: number
  mult: number
  atk: number
  bonus: number
  rate: number
  cd: number
  breakEffect: number
  efficiency: number
  enhanced?: EnhancedHit[]
  weights?: readonly number[]
  summonHits?: number
  toughness?: number
  canApplyStatus?: boolean
  baseAtk?: number
  equipment?: {
    hitLanded?: (i: number, a: Action, k: number) => void
    hitCrit?: (i: number) => number
    onHit: (
      i: number,
      a: Action,
      k: number,
      crit: boolean,
    ) => {
      atkPct: number
      bonus: number
      crit: number
      shred?: number
      cd?: number
      vulnerability?: number
      breakBonus?: number
    }
    onBreak: (i: number) => void
    breakDamage?: (i: number) => void
    directIgnore?: (i: number, a: Action) => number
    critFeedback?: (i: number) => boolean
    breakIgnore?: (i: number, superBreak?: boolean) => number
    breakVulnerability?: (i: number) => number
  }
  damageTag?: Action
  onSuperBreak?: () => void
  gearAction?: Action
  countAsFollow?: boolean
}

// 每次攻击只解析一次段数与削韧表。判定所用的生命、韧性、减速和装备状态仍随命中更新。
export function resolveHits(a: HitInput, fight: EncounterState | null, supply = false) {
  const n = a.enhanced?.length ?? a.summonHits ?? a.weights?.length ?? 1
  const { id, action, slot } = a
  const rank = star(fight?.team[slot])
  const struggling = !!fight?.asId && fight.life.polluxStruggling(slot) && !fight.boss.sprite4
  const output = struggling ? 0.1 : 1
  const bounce = n === 6 && action === 'skill' && (id === '1009' || id === '1108')
  const summon = action === 'follow' && (id === '1204' || id === '1214')
  const losses = a.lossSplit ?? (n > 1 ? lossWeights[id]?.[action] : undefined)
  const weighted = losses?.length === n
  const split = n === 1 || bounce || summon || weighted
  const singleLord = action === 'follow' && (fight?.foes?.length ?? 1) <= 1
  const hasRider =
    rank > 0 && (id === '1002' || id === '1102' || id === '1003' || (id === '1204' && singleLord))
  const critFeedback = (id === '1002' && action === 'skill') || !!a.equipment?.critFeedback?.(slot)
  const gearAction = a.gearAction ?? action
  const damageType = action === 'follow' || a.countAsFollow ? 'follow' : 'direct'
  const mask = supply ? tag.elation : (a.damageMask ?? tag[action])
  const uniform = 1 / n
  const unknown = n === 1 && !a.weights && !a.enhanced
  const rows: HitRecord[] | undefined = a.trace ? [] : undefined
  const initiallyBroken = fight?.gauge.broken
  let damage = 0,
    instant = 0,
    delay = 0,
    crits = 0,
    count = 0
  let firstCrit = false
  let extraCrit = 0
  for (let k = 0; k < n; k++) {
    if (fight?.targetGone || fight?.done) break
    if (!k && !a.repeat && fight?.peak) fight.peak.beforeHit(fight.foe)
    const change = a.prepare?.((a.hitOffset ?? 0) + k)
    const phase = a.prepare3?.()
    const h = a.enhanced?.[k]
    const rider =
      hasRider && fight ? damageHitStar(id, rank, fight.hp / fight.target.hp, singleLord, k) : undefined
    const weltCrit = !!a.weltSlowed?.()
    const newSlow = weltCrit && !a.weltAtStart
    const rate =
      fight?.peak?.choice === 44 && fight.boss.peakSideFoe()
        ? 0
        : Math.min(
            1,
            a.rate +
              (newSlow ? 0.3 : 0) +
              ((rider?.crit ?? 0) + extraCrit + (a.equipment?.hitCrit?.(a.slot) ?? 0)) / 100,
          )
    const crit =
      a.observed?.crits?.[k + (a.hitOffset ?? 0)] ??
      roll(a.seed, a.sample, +a.id, a.ordinal, k + (a.offset ?? 0)) < rate
    const gear = a.equipment?.onHit(slot, gearAction, k + (a.hitOffset ?? 0), crit)
    extraCrit = gear?.crit ?? 0
    const before = rows ? (fight?.gauge.value ?? null) : null
    const weight = a.weights?.[k] ?? uniform
    const staticBox = a.staticBoxes && silverSequence[k] === 'box'
    const box = supply || staticBox ? a.silverBox : undefined
    const weaken = box ? 0 : a.weaken
    const bonus = box
      ? 0
      : a.bonus +
        (a.weight?.triggered ? a.weight.gain : 0) +
        (phase?.bonus ?? 0) +
        (a.id === '1302' && fight && fight.hp <= fight.target.hp * 0.5 ? 15 : 0) +
        (rider?.bonus ?? 0) +
        (h?.bonus ?? 0) +
        (gear?.bonus ?? 0)
    const baseCD = a.cd + (change?.cd ?? 0) + (h?.cd ?? 0) + (newSlow ? 60 : 0) + (gear?.cd ?? 0)
    const cd = fight?.peak ? Math.max(0, baseCD - fight.peak.cdLoss(fight.foe)) : baseCD
    // 阮·梅二魂按本段伤害前的目标状态重新判定。已破韧开打时基础快照已含加攻。
    const meiAttack = !!a.meiBonus && !!fight?.gauge.broken
    const attackDelta = meiAttack && !a.brokenAtSnapshot ? 40 : 0
    const raw = box
      ? box.rawPerPct * a.mult * weight
      : (h ? (a.atk * h.mult) / 100 : a.raw * weight) +
        (((gear?.atkPct ?? 0) + attackDelta) * (a.baseAtk ?? 0) * (h?.mult ?? a.mult * weight)) / 10000
    if (!count) firstCrit = crit
    count++
    if (crit) crits++
    // 魔法少女、菇菇等只影响本段欢愉伤害。同段击破和超击破沿用通用乘区。
    const shred =
      a.shred + (change?.shred ?? 0) + (phase?.shred ?? 0) + (rider?.ignore ?? 0) + (gear?.shred ?? 0)
    const hitVulnerability =
      (phase?.vulnerability ?? 0) + (rider?.vulnerability ?? 0) + (gear?.vulnerability ?? 0)
    const vulnerability = a.vulnerability + hitVulnerability
    const guard = fight?.asId
    const specialAmp = guard
      ? fight!.boss.elation4
        ? asDamageTaken(guard, 'elation')
        : !fight!.boss.sprite4 && gearAction === 'skill'
          ? asDamageTaken(guard, 'skill')
          : !fight!.boss.sprite4 && (a.damageTag ?? gearAction) === 'basic'
            ? asDamageTaken(guard, 'basic')
            : 0
      : 0
    // 普攻指令可能转成纯欢愉伤害。王棋穿透和饕噬使用本次实际伤害类型。
    const kingKind =
      (fight?.king || fight?.peak) && fight.boss.elation4 ? 'elation' : (a.damageTag ?? gearAction)
    const calc =
      guard && fight!.boss.immuneElement4(a.element)
        ? 0
        : direct({
            raw:
              raw *
              (a.castorice && fight
                ? fight.hp <= fight.target.hp * 0.5
                  ? 1.4
                  : fight.hp <= fight.target.hp * 0.8
                    ? 1.2
                    : 1
                : 1) *
              (fight?.passives?.damageScale(a.element) ?? 1),
            bonus,
            weaken,
            critExtra: a.expectation ? cd * rate : crit ? cd : 0,
            level: a.teamLevel,
            enemy: a.enemyLevel,
            shred:
              shred +
              (box?.ignore ?? a.elationOnly?.ignore ?? 0) +
              (fight?.peak?.ignore(slot, kingKind) ?? 0),
            resistance:
              a.resistance -
              (fight?.boss?.elation4 ? (fight.axiom?.elationPen ?? 0) : 0) -
              (fight?.king?.penetration(slot, kingKind) ?? 0) -
              (fight?.peak ? fight.peak.penetration(slot, kingKind) - fight.peak.penetration(slot) : 0),
            vulnerability:
              (box
                ? box.vulnerability + hitVulnerability
                : vulnerability + (a.elationOnly?.vulnerability ?? 0)) + specialAmp,
            broken: fight ? fight.gauge.broken : a.fixedBroken,
            ignoreToughnessReduction: fight?.ignoreToughnessReduction,
          })
    if (fight?.king) fight.kingBasic = fight.king.countsBasicAsElation && kingKind === 'basic'
    const dealt = fight ? fight.deal(damageType, calc * output, a.av, false, mask) : calc
    if (staticBox) a.staticBoxes!.push(dealt)
    if (fight?.king) fight.kingBasic = false
    const beforeCap = rows && fight ? fight.beforeCap : 0
    damage += dealt
    const exoBefore = rows ? (fight?.gauge.exo ?? 0) : 0
    let breakDamage = 0,
      superDamage = 0,
      virtualBreak = false
    // 纠缠按每个动作叠一层，击破后本动作的剩余段不能再叠层。
    if (
      fight &&
      !fight.targetGone &&
      (!fight.gauge.broken ||
        fight.gauge.exo ||
        a.superRatio ||
        (!a.repeat && initiallyBroken && k === 0)) &&
      !fight.done
    ) {
      // 没有可靠分段表时只在末段扣韧。先前已击破的目标沿用整招是否可削韧的判断。
      let amount = 0
      if (initiallyBroken && !a.superRatio && !fight.gauge.exo) amount = toughnessLoss(id, action)
      else if (a.toughness !== 0) {
        if (bounce) amount = k === 0 ? 10 : 5
        else if (summon) amount = 5
        else if (weighted) amount = (a.toughness ?? toughnessLoss(id, action)) * losses[k]
        else if (k === n - 1) amount = a.toughness ?? toughnessLoss(id, action)
      }
      // 零削韧段和已击破且无额外结算的段无需再查锁韧被动。
      const guarded =
        amount > 0 &&
        (fight.gauge.locked || !(fight.passives?.canReduce() ?? true) || !!fight.boss?.locked())
      if (amount > 0 && (!guarded || (a.superBeforeBreak && a.superRatio))) {
        const update = fight.gauge.broken ? a.refreshBreak?.() : undefined
        const breakShred =
          shred + (update?.ignore ?? 0) - (a.equipment?.directIgnore?.(slot, gearAction) ?? 0)
        const shattered = fight.gauge.broken
        const bonusBE = (update?.effect ?? a.breakEffect) + (gear?.breakBonus ?? 0)
        const can =
          a.ignoreWeakness ||
          phase?.weak ||
          (a.id === '1214' && a.action === 'follow' && rank >= 2) ||
          (a.id === '1214' && a.action === 'ult') ||
          fight.gauge.weak(a.element)
        const actual = amount * (can ? 1 : (a.universal ?? 0))
        const amp =
          (update?.amp ?? a.breakAmp ?? 0) +
          (a.equipment?.breakVulnerability?.(slot) ?? 0) +
          (fight.boss?.siege?.breakBonus ?? 0)
        const efficiency =
          a.efficiency -
          (struggling ? 50 : 0) -
          (shattered && !initiallyBroken && a.id === '1220' && action === 'ult' ? 100 : 0)
        // 大丽花结界允许以理论削韧计算超击破。锁韧时不向实际韧性条写入任何值。
        const hit = guarded
          ? { partial: false, broke: false, damage: 0, delay: 0, virtual: false }
          : fight.gauge.apply({
              exoRatio: a.exoRatio,
              repeat: !!a.repeat || k > 0,
              id: a.id,
              action: a.action,
              slot: a.slot,
              element: a.element,
              breakEffect: ((1 + bonusBE / 100) * (a.breakAmpFactor ?? 1) - 1) * 100,
              efficiency,
              shred: breakShred + (a.equipment?.breakIgnore?.(slot) ?? 0),
              resistance: a.resistance,
              vulnerability: vulnerability + amp + (guard ? asDamageTaken(guard, 'break') : 0),
              statusApplied: a.canApplyStatus,
              baseLoss:
                actual * (fight.boss?.resonance?.() ? 3 : 1) ||
                (!fight.gauge.exo && shattered ? amount : 0),
              ignoreWeakness: actual > 0,
            })
        if (fight.peak && (hit.partial || hit.broke)) {
          const layer = fight.gauge.layerSize
          const crossed =
            layer && 'loss' in hit
              ? Math.ceil((fight.gauge.value + hit.loss - 1e-8) / layer) -
                Math.ceil((fight.gauge.value - 1e-8) / layer)
              : 1
          fight.peak.broken(fight.foe, Math.max(1, crossed))
        }
        if (hit.partial) {
          breakDamage = fight.deal(
            a.element === '物理' ? 'physicalBreak' : 'breakDamage',
            hit.damage,
            a.av,
          )
          a.equipment?.breakDamage?.(slot)
        } else if (hit.broke) {
          a.equipment?.onBreak(a.slot)
          fight.breakAV ??= a.av
          breakDamage = fight.deal(
            a.element === '物理' ? 'physicalBreak' : 'breakDamage',
            hit.damage,
            a.av,
          )
          const reaction = a.onShatter?.(!!hit.virtual)
          if (reaction?.execute && fight.hp > 0)
            breakDamage += fight.deal('breakDamage', fight.hp, a.av)
          delay += hit.delay + (reaction?.delay ?? 0)
          virtualBreak = !!hit.virtual
        }
        // 超击破只取本段开始时已经处于击破状态的削韧量，可与虚韧性同时结算。
        const superRatio = update?.ratio ?? a.superRatio
        if ((shattered || a.superBeforeBreak) && actual && superRatio && fight.hp > 0) {
          superDamage = fight.deal(
            'breakDamage',
            direct({
              raw:
                (a.breakAmpFactor ?? 1) *
                ((3767.5533 * actual) / 10) *
                (1 + efficiency / 100) *
                (1 + bonusBE / 100) *
                superRatio,
              level: 80,
              enemy: a.enemyLevel,
              shred: breakShred + (a.equipment?.breakIgnore?.(slot, true) ?? 0),
              resistance: a.resistance,
              vulnerability: vulnerability + amp + (guard ? asDamageTaken(guard, 'superBreak') : 0),
              broken: fight.gauge.broken,
              critExtra: 0,
              bonus: 0,
            }),
            a.av,
            false,
            tag.superBreak,
          )
          if (superDamage > 0) a.onSuperBreak?.()
          if (superDamage > 0 && !hit.broke) a.equipment?.breakDamage?.(slot)
          breakDamage += superDamage
        }
        instant += breakDamage
      }
    }
    if (fight && a.afterHitBroken) (a.afterHitBroken[fight.index] ??= []).push(fight.gauge.broken)
    if (a.weight && !a.weight.triggered && a.weight.active()) a.weight.triggered = true
    a.equipment?.hitLanded?.(slot, gearAction, k + (a.hitOffset ?? 0))
    const windDamage = a.onSegment?.(gear?.shred ?? 0) ?? 0
    a.observeCrit?.(slot, dealt, rate, cd, crit, critFeedback, a.av)
    rows?.push({
      ...(a.step ? { step: a.step } : {}),
      ...(phase?.labels.length || change?.labels.length || weaken
        ? {
            modifiers: [
              ...(change?.labels ?? []),
              ...(phase?.labels ?? []),
              ...(weaken ? ['虚弱 ' + weaken + '%'] : []),
            ],
          }
        : {}),
      ...(superDamage ? { superDamage } : {}),
      ...(exoBefore || fight?.gauge.exo ? { exoBefore, exoAfter: fight?.gauge.exo } : {}),
      ...(virtualBreak ? { virtualBreak } : {}),
      ...(windDamage > 0 ? { windDamage } : {}),
      ...(weltCrit ? { weltCrit: true } : {}),
      ...(meiAttack && (h?.mult ?? a.mult) > 0 ? { meiAttack: true } : {}),
      ...(fight && (fight.multiple || a.step) ? { target: fight.index + 1 } : {}),
      raw,
      mult: h?.mult ?? a.mult * weight,
      crit,
      critBonus: cd,
      bonus,
      ...(beforeCap > dealt ? { beforeCap } : {}),
      damage: dealt,
      before,
      after: fight?.gauge.value ?? null,
      breakDamage,
    })
    // 赛飞儿先对主目标结算账本的四分之一。真实伤害不触发暴击、削韧、命中或新的攻击点。
    if (a.cash3 && fight && k === 0) {
      for (let t = 0; t < 5 && !fight.done && !fight.targetGone; t++) {
        const part = fight.dealTrue(a.cash3 / 5, a.av)
        damage += part
        rows?.push({
          step: '清账 · ' + (t + 1) + '/5',
          modifiers: ['真实伤害'],
          target: fight.index + 1,
          raw: a.cash3 / 5,
          mult: 0,
          crit: false,
          critBonus: 0,
          bonus: 0,
          damage: part,
          before: fight.gauge.value,
          after: fight.gauge.value,
          breakDamage: 0,
        })
      }
    }
    a.afterHit3?.(k)
  }
  return {
    damage,
    instant,
    statusApplied: a.canApplyStatus !== false,
    delay,
    crits,
    count,
    firstCrit,
    segments: rows,
    split: unknown ? ('unknown' as const) : split ? ('verified' as const) : ('last' as const),
  }
}
