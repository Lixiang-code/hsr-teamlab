import { frontWeights4 } from './segments4'
import { silverSequence, silverLast } from './elation'
// 一次攻击的空间分配。按实际命中者分开结算，动作成本、能量与回合仅由上层处理一次。
import type { Unit } from './model'
import type { Action, EncounterState } from './encounter'
import { roll } from './math'
import { resolveHits, type HitInput } from './hits'
import { acheronCut, segments2 } from './segments2'
import type { SlashOrder } from './crimson'
import { skillParams } from './eidolonData'
export type TargetHit = {
  index: number
  wasSlow: boolean
  before: number
  gauge: number
  damage: number
  instant: number
  count: number
  crits: number
  delay: number
  bonus: number
  directHits: number
}
type AutoAim = {
  debuffs: (j: number) => number
  enhancedBlast?: boolean
}
export function needsSilverWolf(f: EncounterState, j = f.index) {
  const lead = f.team.find((_, i) => f.life.alive(i))
  const foe = f.foes[j]
  return !!lead && !!foe?.hp && foe.target.rank !== 'normal' && !foe.gauge.weak(lead.c.element)
}
// 以下优先级是公开观察的排序拟合，未反推游戏内评分。只在自动模式、无显式优先级时使用。
function autoTarget(f: EncounterState, u: Unit, a: Action, ids: number[], aim: AutoAim) {
  const live = f.enemyPositions()
  const center = (live.length - 1) / 2
  const blast =
    aim.enhancedBlast || (u.id === '8001' && a === 'ult') || (u.id === '1003' && a === 'skill')
  const order = (j: number) => {
    const x = f.foes[j],
      position = live.indexOf(j),
      hp = x.hp / x.target.hp
    const preferred = [Number(!f.boss.locked(j))]
    // 按已确认的镜流选敌规则，按存活站位计算本次扩散实际能触及几名目标。
    // 被击杀的单位不占邻位，免伤敌人仍占位置但不贡献覆盖数。
    if (u.id === '1212' && (a === 'ult' || (a === 'skill' && aim.enhancedBlast))) {
      const coverage =
        1 + Number(ids.includes(live[position - 1])) + Number(ids.includes(live[position + 1]))
      preferred.unshift(coverage)
    }
    if (u.id === '1006' && a === 'skill') preferred.unshift(Number(needsSilverWolf(f, j)))
    if (u.id === '1305') {
      if (a === 'ult') preferred.push(x.hp)
      if (a === 'skill') preferred.push(aim.debuffs(j))
    }
    if (blast && live.length >= 3) preferred.push(Number(position > 0 && position < live.length - 1))
    if (u.id === '1102' || (u.id === '1202' && a === 'basic')) preferred.push(-x.hp)
    preferred.push(
      Number(x.target.rank === 'normal'),
      Number(x.gauge.weak(u.c.element)),
      -hp,
      -x.hp,
      -Math.abs(position - center),
    )
    return preferred
  }
  let best = ids[0],
    score = order(best)
  for (let n = 1; n < ids.length; n++) {
    const j = ids[n]
    const next = order(j)
    for (let k = 0; k < next.length; k++) {
      if (next[k] === score[k]) continue
      if (next[k] > score[k]) {
        best = j
        score = next
      }
      break
    }
  }
  return best
}
export function chooseTarget(f: EncounterState, u: Unit, a: Action, auto?: AutoAim) {
  const ids = f.selectable(),
    pref = f.target.priority ?? 'auto'
  if (ids.length < 2) return ids[0] ?? 0
  const positions = f.king ? f.enemyPositions() : undefined
  const center = ((positions ?? f.foes).length - 1) / 2
  if (u.id === '1112' && f.foes[f.debtIndex]?.hp > 0 && pref === 'auto' && ids.includes(f.debtIndex))
    return f.debtIndex
  if (auto && pref === 'auto') return autoTarget(f, u, a, ids, auto)
  function score(j: number) {
    const x = f.foes[j],
      weak = x.gauge.weak(u.c.element),
      elite = x.target.rank !== 'normal'
    if (pref === 'auto' && f.boss.locked(j)) return -1e8
    const origin = -Math.abs((positions ? positions.indexOf(j) : j) - center) * 0.0001
    if (pref === 'center') return origin
    if (pref === 'low') return origin - x.hp
    if (pref === 'high') return x.hp + origin
    if (pref === 'weak') return Number(weak) * 10 + origin
    if (u.id === '1102' || (a === 'basic' && u.id === '1202')) return -x.hp + origin
    return Number(elite) * 8 + Number(weak) * 2 + x.hp / x.target.hp + origin
  }
  let best = ids[0],
    value = score(best)
  for (let i = 1; i < ids.length; i++) {
    const candidate = score(ids[i])
    if (candidate > value) {
      best = ids[i]
      value = candidate
    }
  }
  return best
}
const wide: Record<string, string[]> = {
  skill: ['1013', '1107', '1204', '1302'],
  ult: [
    '1001',
    '1003',
    '1004',
    '1005',
    '1006',
    '1013',
    '1103',
    '1106',
    '1108',
    '1201',
    '1203',
    '1204',
    '1208',
    '1210',
    '1302',
    '8003',
  ],
  follow: ['1003', '1013', '1205'],
}
function spread(u: Unit, a: Action, label: string, reason: string) {
  const id = u.id,
    e = u.eidolon ?? 0
  const v = (key: string, idx: number) => skillParams(id, e, key, false, u.training)[idx]
  if (a === 'skill') {
    switch (id) {
      case '1003':
        return v('skill', 1) / v('skill', 0)
      case '1005':
        return v('skill', 2) / v('skill', 0)
      case '1103':
        return v('skill', 1) / v('skill', 0)
      case '1109':
        return label === '强化战技' ? v('09', 4) / v('09', 0) : 0
      case '1210':
        return v('skill', 1) / v('skill', 0)
      case '1212':
        return label === '强化战技' ? 0.5 : 0
      case '1214':
        return 0.5
      case '8001':
        return 1
    }
  }
  if (a === 'basic') {
    if (id === '1213')
      return label === '三阶强化普攻' ? 1.8 / 5 : label === '二阶强化普攻' ? 0.6 / 3.8 : 0
    if (id === '1103' && e >= 1) return 0.6
    if (label === '强化普攻') return id === '1205' || id === '8003' ? 0.4 : id === '1201' ? 1 / 2.4 : 0
  }
  if (a === 'ult') {
    if (['1008', '1212'].includes(id)) return 0.5
    if (id === '1213') return 1.4 / 3
    if (id === '1205') return 0.4
    if (id === '8001' && label.includes('扩散')) return 0.6
  }
  if (a === 'follow' && id === '1107' && reason.includes('强化反击')) return 0.5
  return 0
}
// 盾像的嘲讽只约束需要指定一名敌方主目标的指令，保留扩散的邻位，不改群攻和随机追击。
export function selectForTaunt(id: string, a: Action) {
  if (a === 'follow' || wide[a]?.includes(id)) return false
  if (a === 'skill' && ['1314', '1410', '1506'].includes(id)) return false
  if (
    a === 'ult' &&
    [
      '1308',
      '1307',
      '1301',
      '1309',
      '1306',
      '1313',
      '1314',
      '1401',
      '1403',
      '1405',
      '1410',
      '1225',
      '1218',
      '1222',
      '1409',
      '1415',
      '1501',
      '1506',
    ].includes(id)
  )
    return false
  return true
}
export function singleTarget(u: Unit, a: Action, label: string, reason: string) {
  if (wide[a]?.includes(u.id) || spread(u, a, label, reason) > 0) return false
  if (a === 'skill' && ['1004', '1009', '1108'].includes(u.id)) return false
  if (a === 'follow' && ['1204', '1214'].includes(u.id)) return false
  return true
}
type GroupHooks = {
  slashes?: SlashOrder
  focus: (j: number) => void
  slow: () => boolean
  before: (a: HitInput, j: number) => HitInput
}
const oneHit = [1]
const threeHits = [1 / 3, 1 / 3, 1 / 3]
const fourHits = [0.25, 0.25, 0.25, 0.25]
const cuts = ([0, 1, 2, 3] as const).map(acheronCut)
export function resolveGroup(
  a: HitInput,
  f: EncounterState,
  label: string,
  reason: string,
  h: GroupHooks,
) {
  const primary = f.index,
    u = f.team[a.slot],
    id = u.id,
    e = u.eidolon ?? 0
  const live = f.enemyPositions()
  let lastHitTarget = primary
  let firstCrit = false
  // 按槽位访问快照，另按首次命中的顺序记录结算列表。
  const targets: TargetHit[] = []
  const bySlot: (TargetHit | undefined)[] = []
  const main: (HitInput | undefined)[] = []
  const inputs: (HitInput | undefined)[] = []
  // 多目标面板只读取本次动作开始时的叠层。大公、银河铁道之夜等在 onHit 中逐段推进，不能在换目标时重复加入。
  if (a.equipment && (u.set1 === '115' || u.passive === '23000' || u.passive === '24000')) {
    for (const j of live)
      if (j !== primary) {
        h.focus(j)
        main[j] = h.before(a, j)
      }
    h.focus(primary)
  }
  const segments: NonNullable<ReturnType<typeof resolveHits>['segments']> | undefined = a.trace
    ? []
    : undefined
  let spins = 0,
    damage = 0,
    instant = 0,
    count = 0,
    crits = 0,
    delay = 0,
    split: ReturnType<typeof resolveHits>['split'] = 'verified'
  let statusApplied = true
  function hit(
    j: number,
    scale = 1,
    toughness?: number,
    one = false,
    splash = false,
    part = 0,
    phase?: { boost: number; step: string; cut?: ReturnType<typeof acheronCut>; front?: number[] },
    supply = false,
  ) {
    if (!f.foes[j] || f.foes[j].hp <= 0 || f.boss.immune(j)) return
    h.focus(j)
    let x = bySlot[j]
    if (!x) {
      x = {
        index: j,
        wasSlow: h.slow(),
        before: f.hp,
        gauge: f.gauge.value,
        damage: 0,
        instant: 0,
        count: 0,
        crits: 0,
        delay: 0,
        bonus: 0,
        directHits: 0,
      }
      targets.push(x)
      bySlot[j] = x
      main[j] ??= j === primary ? a : h.before(a, j)
    }
    const base = main[j]!
    // resolveHits 同步消费输入，返回值不持有它。百段弹射每个目标只复制一次面板。
    // main 是只读的原始快照，回弹时先还原所有可覆盖字段，避免上一段的强化或分段串入。
    let input = inputs[j]
    if (!input) {
      input = inputs[j] = { ...base, hitOffset: count, offset: 100 * j + part * 1000, repeat: false }
    } else {
      input.hitOffset = count
      input.offset = 100 * j + part * 1000
      input.repeat = x.count > 0
      input.weights = base.weights
      input.lossSplit = base.lossSplit
      input.summonHits = base.summonHits
      input.enhanced = base.enhanced
      input.step = base.step
      input.bonus = base.bonus
      input.vulnerability = base.vulnerability
      input.ignoreWeakness = base.ignoreWeakness
    }
    input.raw = base.raw * scale
    input.mult = base.mult * scale
    input.toughness = toughness ?? base.toughness
    if (!one && j !== primary && a.pattern?.secondarySplit) {
      input.weights = a.pattern.secondarySplit.hits
      input.lossSplit = a.pattern.secondarySplit.lossSplit
      input.summonHits = undefined
    }
    if (one) {
      input.weights = oneHit
      input.lossSplit = undefined
      input.summonHits = undefined
      input.enhanced = undefined
    } else if (scale !== 1 && base.enhanced) {
      const active = id === '1213' && a.action === 'basic' ? base.enhanced.slice(3) : base.enhanced
      const total = base.enhanced.reduce((v, t) => v + t.mult, 0)
      const sum = active.reduce((v, t) => v + t.mult, 0)
      input.enhanced = active.map((t) => ({ ...t, mult: (t.mult * scale * total) / sum }))
    }
    if (phase) {
      input.step = phase.step
      if (phase.front) input.weights = phase.front
      input.bonus += phase.boost
      if (phase.cut) {
        input.weights = phase.cut.hits
        input.lossSplit = phase.cut.lossSplit
        input.toughness = phase.cut.toughness
      }
    }
    if (id === '1221' && a.action === 'follow' && j !== primary && !one) {
      input.weights = oneHit
      input.lossSplit = oneHit
    }
    if (id === '1317' && a.action === 'basic' && j !== primary && !one) {
      const plan = segments2(id, 'basic', {
        eidolon: e,
        training: u.training,
        boosted: true,
        secondary: true,
      })
      input.weights = plan.hits
      input.lossSplit = plan.lossSplit
    }
    if (id === '1003' && a.action === 'skill' && j !== primary) input.weights = threeHits
    if (
      id === '1107' &&
      a.action === 'skill' &&
      j !== primary &&
      f.marked !== f.foes[primary].counterMark
    ) {
      const d = f.marked ? 1 : -1
      const value = skillParams(id, e, 'skill', false, u.training)[1] * 100
      input.mult += d * value
      input.raw += (d * base.atk * value) / 100
      input.weights = f.marked ? fourHits : oneHit
    }
    if (id === '1204' && a.action === 'follow' && e >= 6)
      input.vulnerability += Math.min(3, x.directHits) * 12
    if (id === '1214' && a.action === 'follow' && e >= 2) input.ignoreWeakness = true
    if (id === '1205' && j !== primary && a.action === 'ult') {
      const hp = f.life.max[a.slot],
        scaleMain = skillParams(id, e, 'ult', false, u.training)
      const tally = Math.max(0, (a.raw - hp * scaleMain[0]) / (scaleMain[4] + (e >= 1 ? 1.5 : 0)))
      input.raw = hp * scaleMain[2] + tally * scaleMain[5]
    }
    if (id === '1205' && j !== primary && a.action === 'basic')
      input.raw = f.life.max[a.slot] * skillParams(id, e, '08', false, u.training)[2]
    if (id === '8001' && j !== primary && a.action === 'ult')
      input.raw = a.atk * skillParams(id, e, 'ult', false, u.training)[2]
    // 先按原招式取各目标快照。盲盒结算期间才切换敌方机制，结束后还原下一段弹射。
    const wasJoy = f.boss.elation4
    if (supply) f.boss.elation4 = true
    const r = resolveHits(input, f, supply)
    if (supply) f.boss.elation4 = wasJoy
    if (r.count) lastHitTarget = j
    if (j === primary && !x.count) firstCrit = r.firstCrit
    if (!splash) x.directHits += r.count
    x.count += r.count
    x.crits += r.crits
    x.damage += r.damage
    x.instant += r.instant
    x.delay += r.delay
    instant += r.instant
    damage += r.damage
    count += r.count
    crits += r.crits
    if (r.delay) {
      delay = Math.max(delay, x.delay)
      statusApplied &&= r.statusApplied
    }
    if (r.split !== 'verified') split = r.split
    if (segments && r.segments) segments.push(...r.segments)
  }
  let bounceIndex = 0
  const pick = (n: number, pool = f.selectable()) => {
    const fixed = a.observed?.bounces?.[bounceIndex++]
    if (fixed !== undefined) {
      if (!pool.includes(fixed)) throw new Error('录像弹射目标已离场')
      return fixed
    }
    return pool[Math.floor(roll(a.seed, a.sample, +id, a.ordinal, 80000 + n) * pool.length)]
  }
  const around = (j: number, seq: number[]) => {
    const p = seq.indexOf(j)
    const result: number[] = []
    if (p > 0) result.push(seq[p - 1])
    if (p + 1 < seq.length) result.push(seq[p + 1])
    return result
  }
  if (h.slashes) {
    // 一次终结技只支付一次资源，三次消印分别检查存活、转移和实际消去的数量。
    const order = h.slashes,
      p = skillParams(id, e, 'ult', false, u.training)
    let boost = 0
    for (const k of [0, 1, 2] as const) {
      const j = k === 0 ? primary : order.next()
      if (j < 0 || f.done || !f.foes[j]?.hp) break
      boost = order.strike(j) - order.initial
      hit(j, (100 * p[0]) / a.mult, 5, false, false, 10 * k + 1, {
        boost,
        step: segments ? '啼泽 ' + (k + 1) : '',
        cut: cuts[k],
      })
      // 斩击直接击杀时，未消掉的印记先转移。没有消印就没有本刀的全体伤害。
      const n = f.foes[j].hp > 0 ? order.consume(j) : 0
      order.transfer()
      if (n) {
        const ratio = (100 * Math.min(p[4], p[1] * (1 + n))) / a.mult
        const phase = { boost, step: segments ? '消印 ' + n + ' 层' : '' }
        for (const z of f.selectable()) hit(z, ratio, 5, true, false, 10 * k + 2, phase)
        order.transfer()
      }
    }
    order.clear()
    const last = { boost, step: '返渡', cut: cuts[3] }
    for (const j of f.selectable()) hit(j, (100 * p[2]) / a.mult, 10, false, false, 32, last)
    for (let k = 0; k < 6 && !f.done; k++)
      hit(pick(k), 25 / a.mult, 0, true, false, 40 + k, {
        boost,
        step: segments ? '雷心 ' + (k + 1) : '',
      })
  } else if (a.pattern) {
    const { all, splash = 0, loss, bounce = 0, extra = 0, random = false } = a.pattern
    if (a.pattern.orbit) {
      const { steps, finish } = a.pattern.orbit
      let done = 0,
        serial = 0
      for (const step of steps) {
        if (f.done) break
        const first = f.selectable()
        if (!first.length) break
        for (let k = 0; k < step.parts; k++) {
          const pool = k ? f.selectable() : first
          const phase = segments
            ? {
                boost: 0,
                step: step.name + (step.parts > 1 ? ' · ' + (k + 1) + '/' + step.parts : ''),
              }
            : undefined
          if (step.all) {
            for (const j of pool)
              hit(
                j,
                step.mult / a.mult / step.parts,
                step.loss / step.parts,
                true,
                false,
                serial,
                phase,
              )
          } else hit(pick(serial, pool), step.mult / a.mult, step.loss, true, false, serial, phase)
          serial++
        }
        done++
        // 声援真伤在外层统一记账。若本组已足以清场，不提前消耗下一波的光束与源能。
        if (
          a.supportRatio &&
          f.livingEnemies().every((j) => {
            const row = bySlot[j]
            return row && f.foes[j].hp <= (row.damage + row.instant) * a.supportRatio!
          })
        )
          break
      }
      finish(done)
    } else if (a.pattern.silver) {
      const q = a.pattern.silver
      for (let step = q.from; step < silverLast && !f.done; step++) {
        const attack = silverSequence[step],
          ids = f.selectable()
        if (!ids.length) break
        if (attack === 'box') {
          const kind = q.roll(),
            prior = damage
          // 大剑一次开盒，分五段判定。分摊对象在开盒时确定，击倒者不再承受这一盒的剩余段。
          const parts = kind === 0 ? 5 : 1
          for (let part = 0; part < parts; part++) {
            const phase = segments
              ? {
                  step:
                    '补给 · ' +
                    ['大剑', '炸弹', '味豆'][kind] +
                    (kind === 0 ? ' ' + (part + 1) + '/5' : '') +
                    '（第 ' +
                    silverSequence[step - 1] +
                    ' 段后）',
                  boost: 0,
                }
              : undefined
            for (const j of ids)
              hit(
                j,
                q.box / ids.length / parts,
                part === parts - 1 ? 10 / ids.length : 0,
                true,
                false,
                110 + step * 5 + part,
                phase,
                true,
              )
          }
          if (kind === 0) {
            // 大剑的附带真伤在下一段开始前扣血，不另记一次命中或削韧。
            // 重新读取存活名单。同血量保留靠前者，与原稳定排序取首位一致。
            const remaining = f.selectable()
            let target = remaining[0]
            for (let t = 1; t < remaining.length; t++)
              if (f.foes[remaining[t]].hp > f.foes[target].hp) target = remaining[t]
            const row = bySlot[target]
            if (row && damage > prior) {
              h.focus(target)
              const paid = f.dealTrue((damage - prior) * 0.2, a.av)
              damage += paid
              row.damage += paid
              if (segments) {
                const begin = Math.max(0, segments.length - ids.length * parts)
                for (let k = segments.length - 1; k >= begin; k--) {
                  const seg = segments[k]
                  if (seg.target !== target + 1 || !seg.step?.startsWith('补给 · 大剑')) continue
                  seg.damage += paid
                  seg.modifiers = [...(seg.modifiers ?? []), '含大剑真伤 ' + Number(paid.toFixed(2))]
                  break
                }
              }
            }
          } else q.reward(kind, damage - prior)
        } else
          hit(
            pick(attack - 1, ids),
            q.spread,
            0.1,
            true,
            false,
            attack - 1,
            segments ? { step: '隐藏分 · 弹射 ' + attack, boost: 0 } : undefined,
          )
        q.progress(step + 1)
      }
      const ending = f.selectable()
      if (ending.length) {
        const phase = segments ? { step: '无敌玩家 · 最后一击', boost: 0 } : undefined
        for (const j of ending)
          hit(j, q.end / ending.length, 10 / ending.length, true, false, 714, phase)
        q.progress(silverLast + 1)
      }
    } else if (a.pattern.herta) {
      // 大黑塔三次外扩只命中上轮范围的并集，不能按相邻者数量重复叠伤。
      const { stage, last } = a.pattern.herta
      const center = live.indexOf(primary)
      for (let ring = 0; ring < 3; ring++) {
        hit(primary, stage / a.mult, 5, true, false, ring)
        for (let pos = Math.max(0, center - ring); pos <= center + ring && pos < live.length; pos++)
          if (pos !== center) hit(live[pos], stage / a.mult, 5, true, false, ring)
      }
      if (last)
        for (const j of live)
          hit(j, j === primary ? 1 - (3 * stage) / a.mult : last / a.mult, 5, true, false, 3)
    } else if (a.pattern.unique && bounce) {
      let seen = 0
      for (let k = 0; k < bounce && !f.done; k++) {
        let j = primary
        if (k) {
          const pool = f.selectable()
          // 槽位编号最多为 5。原地收拢未命中的槽位，全部命中过时沿用完整名单。
          let open = 0
          for (const slot of pool) if (!(seen & (1 << slot))) pool[open++] = slot
          if (open) pool.length = open
          j = pick(k, pool)
        }
        if (j === undefined) break
        seen |= 1 << j
        hit(j, 1 / bounce, k ? loss : 10, true, false, k)
      }
    } else if (a.pattern.firstBounce && bounce) {
      for (let k = 0; k < bounce && !f.done; k++)
        hit(pick(k), extra, a.pattern.extraLoss ?? 5, true, false, k)
      const survivors = f.livingEnemies()
      // 支柱先做十六次独立弹射，最后一段的总倍率由此时仍在场的目标均分。
      const share = id === '1408' ? live.length / Math.max(1, survivors.length) : 1
      for (const j of survivors)
        hit(
          j,
          (1 - extra * bounce) * share,
          loss ?? (a.toughness ?? 30) - 5 * bounce,
          true,
          false,
          bounce,
        )
    } else if (a.pattern.rabbit) {
      // 浮元的第一段命中全场，第二段优先选有火弱且仍可削韧的目标。
      const extraHits = e >= 6 ? 4 : 0
      const aoe = (skillParams(id, e, 'talent', false, u.training)[1] * 100) / a.mult
      for (const j of live) hit(j, aoe, 10, true)
      const ids = f.selectable(),
        priority = ids.filter(
          (j) =>
            !f.boss.locked(j) &&
            !f.foes[j].gauge.broken &&
            (f.foes[j].gauge.weak('火') || f.effects?.(f.foes[j].instance).includes('火弱点')),
        )
      const choices = priority.length ? priority : ids
      if (choices.length)
        hit(
          choices[Math.floor(roll(a.seed, a.sample, +id, a.ordinal, 81999) * choices.length)],
          aoe,
          10,
          true,
          false,
          1,
        )
      for (let r = 0; r < extraHits && !f.done; r++) hit(pick(r), 50 / a.mult, 5, true, false, r + 2)
    } else if (bounce && !extra) {
      for (let k = 0; k < bounce && !f.done; k++)
        hit(
          k || random ? pick(k) : primary,
          1 / bounce,
          k || random ? loss : (a.toughness ?? 0) * (a.lossSplit?.[0] ?? 1 / bounce),
          true,
          false,
          k,
        )
    } else {
      const base = 1 - (a.pattern.bands?.reduce((s, k) => s + k, 0) ?? extra * bounce)
      const front = frontWeights4(id, a.action, bounce)
      const phase = front
        ? { front, boost: 0, step: id === '1508' ? '第二魔法实验 · 群攻' : '冰海潜游式 · 扩散' }
        : undefined
      hit(primary, base, a.pattern.front, a.pattern.front !== undefined, false, 0, phase)
      const adjacent =
        (splash && !all) || ((id === '1317' || id === '1514') && a.action === 'basic')
          ? around(primary, live)
          : undefined
      if (splash)
        for (const j of all ? live : adjacent!)
          if (j !== primary) hit(j, splash * base, loss, a.pattern.front !== undefined, false, 0, phase)
      if (id === '1317' && a.action === 'basic')
        for (const j of live) if (j !== primary && !adjacent!.includes(j)) hit(j, 1 / 3, 5, true, true)
      const nearby = id === '1514' && a.action === 'basic' ? [primary, ...adjacent!] : undefined
      for (let k = 0; k < bounce && !f.done; k++) {
        // 冰海先在原主目标和邻位中选取。三者均不可选后才从全场重选。
        const close = nearby?.filter((j) => f.foes[j]?.hp > 0 && !f.boss.immune(j))
        const j = close?.length
          ? close[Math.floor(roll(a.seed, a.sample, +id, a.ordinal, 80000 + k) * close.length)]
          : pick(k)
        const hot = id === '1513' && !!a.pattern.bands && k >= 10
        hit(j, a.pattern.bands?.[k] ?? extra, hot ? 0 : (a.pattern.extraLoss ?? 5), true, false, k + 1)
      }
    }
  } else if (id === '1504' && a.action === 'follow' && a.weights && a.weights.length > 10) {
    // 婪酣部分仍属同一次追击，只有这部分可以在饲饵死亡时重新择敌。
    const opening = a.weights.slice(0, 10)
    const share = opening.reduce((n, v) => n + v, 0)
    hit(primary, share, 5, true, false, 0, {
      boost: 0,
      step: '饲饵 · 追击',
      front: opening.map((x) => x / share),
    })
    let chosen = primary
    for (let k = 10; k < a.weights.length && !f.done; k++) {
      const ids = f.selectable()
      if (!ids.length) break
      if (!ids.includes(chosen))
        chosen = ids.reduce((prev, j) => (f.foes[j].hp < f.foes[prev].hp ? j : prev))
      hit(
        chosen,
        a.weights[k],
        0,
        true,
        false,
        k,
        segments ? { boost: 0, step: '婪酣 · ' + (k - 9) } : undefined,
      )
    }
  } else if (id === '1013' && a.action === 'follow') {
    // 同一招使数名敌人过半时合并成一次追击，旋转中新增的过半也加入这次攻击。
    let pending = Math.max(1, f.pendingSpins)
    f.pendingSpins = 0
    while (pending > 0 && !f.done && spins < f.foes.length) {
      pending--
      for (const j of f.livingEnemies()) {
        const x = f.foes[j],
          above = x.hp > x.target.hp / 2
        hit(j, 1, 5, true, false, spins)
        if (above && x.hp <= x.target.hp / 2) pending++
      }
      spins++
    }
  } else if (a.action === 'skill' && ['1004', '1009', '1108'].includes(id)) {
    const n = a.weights?.length ?? 5
    for (let r = 0; r < n && !f.done; r++)
      hit(r === 0 ? primary : pick(r), 1 / n, r === 0 || id === '1004' ? 10 : 5, true, false, r)
  } else if (a.action === 'follow' && ['1204', '1214'].includes(id)) {
    const n = a.summonHits ?? a.weights?.length ?? 3
    for (let r = 0; r < n && !f.done; r++) {
      const seq = f.enemyPositions(),
        j = pick(r)
      hit(j, 1 / n, 5, true, false, r)
      if (id === '1204')
        for (const z of around(j, seq)) hit(z, (e >= 1 ? 0.5 : 0.25) / n, 0, true, true, r)
    }
  } else if (id === '1302' && a.action === 'ult' && !label.includes('90')) {
    const full = skillParams(id, e, '14', false, u.training),
      ratio = full[0] / (full[0] + 6 * full[2])
    hit(primary, ratio, 20, true)
    for (const j of live) if (j !== primary) hit(j, ratio, 20, true)
    for (let r = 1; r <= 6 && !f.done; r++) hit(pick(r), (1 - ratio) / 6, 5, true, false, r)
  } else if (wide[a.action]?.includes(id)) {
    hit(primary)
    for (const j of live) if (j !== primary) hit(j)
  } else {
    const scale =
      id === '1008' && e >= 6 && a.action === 'ult' && f.life.fraction(a.slot) <= 0.5
        ? 1
        : id === '1201' && a.action === 'follow' && a.toughness === 20
          ? skillParams(id, e, '08', false, u.training)[1] /
            skillParams(id, e, '08', false, u.training)[0]
          : spread(u, a.action, label, reason)
    hit(primary)
    if (scale > 0) {
      const near = around(primary, live)
      if (id === '1103' && a.action === 'basic' && near.length > 1)
        near.splice(roll(a.seed, a.sample, +id, a.ordinal, 81000) < 0.5 ? 0 : 1, 1)
      for (const j of near) hit(j, scale, id === '1213' && label === '三阶强化普攻' ? 20 : 10)
    }
  }
  h.focus(primary)
  return {
    spins,
    damage,
    instant,
    delay,
    statusApplied,
    firstCrit,
    crits,
    count,
    segments,
    split,
    lastHitTarget,
    targets,
  }
}
