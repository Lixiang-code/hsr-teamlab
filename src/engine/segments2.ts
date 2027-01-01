// 同一次出手内的分段，保留技能模块负责的倍率和选敌。详见 docs/segments2.md。
import { skillParams, type Training } from './eidolonData'
import type { Action } from './encounter'

type Options = {
  training?: Training
  eidolon?: number
  boosted?: boolean
  count?: number
  label?: string
  group?: boolean
  secondary?: boolean
  initialToughness?: number
  efficiency?: number
}
export type SegmentPlan = {
  hits?: number[]
  lossSplit?: number[]
  toughness?: number
  energy?: number
  approximate?: boolean
}
const equal = (n: number) => Array<number>(n).fill(1 / n)
function share(parts: number[]) {
  const sum = parts.reduce((n, x) => n + x, 0)
  return parts.map((x) => x / sum)
}
function split(damage: number[], loss: number[], energy: number, approximate = false): SegmentPlan {
  return {
    hits: share(damage),
    lossSplit: share(loss),
    toughness: loss.reduce((n, x) => n + x, 0),
    energy,
    approximate,
  }
}

// 前三次只含指定目标攻击。消去印记后的每次全体追加伤害是单独的一段，各扣 5。
// 返渡另有六次雷心，各自独立判暴、无削韧，本函数不添加这些弹射。
export function acheronCut(index: 0 | 1 | 2 | 3) {
  const hits = [[0.5, 0.5], [0.3, 0.3, 0.4], [1], [0.1, 0.9]][index]
  const count = hits.length
  return {
    hits,
    lossSplit: equal(count),
    toughness: index === 3 ? 10 : 5,
    approximate: count > 1,
  }
}

export const boothillBreakWeights = [0.2, 0.2, 0.6] as const

export function segments2(id: string, action: Action, opts: Options = {}): SegmentPlan {
  const { eidolon: e = 0, boosted = false, group = false, secondary = false, label = '' } = opts
  switch (id) {
    case '1312':
      if (action === 'ult') {
        const n = opts.count ?? 3
        return split(Array(n).fill(1), [10, ...Array(n - 1).fill(5)], 5)
      }
      break
    case '1301':
      if (action === 'basic' && boosted)
        return {
          hits: [0.25, 0.15, 0.6],
          lossSplit: equal(3),
          toughness: 30,
          energy: 20,
          approximate: true,
        }
      break
    case '1304':
      if (action === 'follow') {
        const n = opts.count ?? (e >= 4 ? 10 : 7)
        return { hits: equal(n), lossSplit: equal(n), toughness: (10 * n) / 3, energy: n }
      }
      break
    case '8005':
      if (action === 'skill') {
        const n = e >= 6 ? 7 : 5
        return split(Array(n).fill(1), [20, ...Array(n - 1).fill(5)], 6 * n)
      }
      break
    case '1315':
      if (action === 'basic' && boosted)
        return { hits: equal(6), lossSplit: equal(6), toughness: 20, energy: 30, approximate: true }
      break
    case '1310':
      if (action === 'ult') return { energy: 5 }
      if (boosted && (action === 'basic' || action === 'skill')) {
        const hits = [0.15, 0.15, 0.15, 0.15, 0.4]
        // 2.x 的伤害表和强化战技削韧实测吻合。4.2 的段内比例仍缺独立复测。
        return {
          hits,
          lossSplit: action === 'skill' ? [0.15, 0.15, 0.15, 0.15, 0.4] : equal(5),
          toughness: action === 'skill' && !secondary ? 30 : 15,
          energy: 0,
          approximate: true,
        }
      }
      break
    case '1314':
      if (action === 'follow') {
        if (boosted || label.includes('强化')) return { hits: [0.1, 0.1, 0.1, 0.1, 0.6], energy: 10 }
        return { energy: 10 }
      }
      break
    case '1221':
      if (action === 'follow') {
        if (!label.includes('灭')) return { energy: label.includes('勘破') ? 10 : 5 }
        const base = [...Array(7).fill(0.12), 0.16]
        if (group || secondary)
          return {
            hits: base,
            lossSplit: equal(8),
            toughness: 10,
            energy: 10,
            approximate: true,
          }
        const n = e >= 1 ? 9 : 6,
          p = skillParams(id, e, 'ult', false, opts.training)
        return split(
          [...base.map((x) => x * p[0]), ...Array(n).fill(p[6])],
          [...Array(8).fill(10 / 8), ...Array(n).fill(2.5)],
          10,
          true,
        )
      }
      break
    case '1224':
      if (action === 'basic' && boosted) {
        const n = opts.count ?? 3
        return { hits: equal(n), lossSplit: equal(n), toughness: n * 5, energy: 30 }
      }
      break
    case '1220':
      if (action === 'ult' && opts.initialToughness !== undefined) {
        // 先选六次动作，每次重新查看韧性。未击破用钺贯天冲，已击破用闪裂刃舞。
        // E1 按六次动作而非刀内小段叠层。最后一击不削韧。
        let remaining = opts.initialToughness
        const efficiency = opts.efficiency ?? (remaining > 0 ? 100 : 0)
        const damage: number[] = [],
          loss: number[] = []
        const ax = skillParams(id, e, '09', false, opts.training),
          blade = skillParams(id, e, '08', false, opts.training)
        for (let j = 0; j < 6; j++) {
          const factor = e >= 1 ? 1 + j * 0.1 : 1
          if (remaining > 1e-8) {
            damage.push((ax[0] + ax[1]) * factor)
            loss.push(5)
            remaining -= 5 * (1 + efficiency / 100)
          } else {
            const strike = (blade[0] + blade[1]) * factor
            damage.push(strike * 0.1, strike * 0.9)
            loss.push(0.5, 4.5)
          }
        }
        damage.push(skillParams(id, e, 'ult', false, opts.training)[0] * (e >= 1 ? 1.5 : 1))
        loss.push(0)
        return split(damage, loss, 0, damage.length > 7)
      }
      break
    case '1222':
      if (action === 'follow') {
        const v = skillParams(id, e, 'talent', false, opts.training)[1],
          n = e >= 6 ? 4 : 0
        return split([v, v, ...Array(n).fill(0.5)], [10, 10, ...Array(n).fill(5)], 0)
      }
      break
    case '1223':
      if (action === 'follow') return { energy: 10 }
      break
    case '1317':
      if (action === 'basic' && boosted) {
        if (secondary) return split([0.5, 0.5, 1], [5, 5, 5], 20)
        const loss = e >= 2 ? 15 : 10
        return split([1, 1, 1], [loss, loss, 5], 20)
      }
      break
    case '1225':
      if (action === 'basic' && (boosted || label.includes('强化')))
        return { hits: [1], lossSplit: [1], toughness: secondary ? 5 : 10, energy: 20 }
      break
  }
  return {}
}
