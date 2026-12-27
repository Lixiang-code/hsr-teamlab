/** 供离线制表及用户主动请求的自选预算计算。无战斗、随机种子或重复抽样。 */
import {
  fourLineRate,
  subKeys,
  subRules,
  type SubKey,
  type MainKey,
  type RelicPlan,
} from './relicTypes'

type Weights = RelicPlan['weights']
export type Point = { score: number; mass: number; moments: Float64Array; four: number }
type Quad = { keys: SubKey[]; mass: number }
const poolCache = new Map<string, Quad[]>()
// 枚举四项的无序集合。一次抽取的分母须剔除主属性和此前已出现的属性。
export function lines(main: MainKey, forced: readonly SubKey[] = []) {
  const pool = subKeys.filter((k) => k !== main)
  if (
    forced.length > 2 ||
    new Set(forced).size !== forced.length ||
    forced.some((k) => !pool.includes(k))
  )
    throw Error('副属性定向无效')
  const id = pool.join(',') + '|' + forced.join(',')
  const cached = poolCache.get(id)
  if (cached) return cached
  const total = pool.reduce((s, k) => s + subRules[k][0], 0)
  let sets = new Map<number, number>([[forced.reduce((v, k) => v | (1 << pool.indexOf(k)), 0), 1]])
  for (let size = forced.length; size < 4; size++) {
    const next = new Map<number, number>()
    for (const [mask, mass] of sets) {
      let left = total
      for (let j = 0; j < pool.length; j++) if (mask & (1 << j)) left -= subRules[pool[j]][0]
      for (let j = 0; j < pool.length; j++) {
        if (mask & (1 << j)) continue
        const key = mask | (1 << j)
        next.set(key, (next.get(key) ?? 0) + (mass * subRules[pool[j]][0]) / left)
      }
    }
    sets = next
  }
  const out = Array.from(sets, ([mask, mass]) => ({
    keys: pool.filter((_, j) => !!(mask & (1 << j))),
    mass,
  }))
  poolCache.set(id, out)
  return out
}

// 一次满档记 130 单位。常规三档为 8:9:10，速度按 2:2.3:2.6，整数网格避免浮点拆开同分。
// 词条实际面板由次数和档位的一阶矩恢复，不用近似的评分单位替代原始属性小数。
type Grid = Map<number, Float64Array>
const rawCache = new Map<string, Grid[]>()
const shapeCache = new Map<string, Grid>()
// 标准权重最高 10，四条初始值加五次强化。两份工作区共约 1.65 MiB，按需建一次。
const maxRollScore = 130 * 10
function workspace() {
  const size = 9 * maxRollScore + 1
  return { scores: new Uint16Array(size), rows: new Float64Array(size * 9) }
}
let buffers: ReturnType<typeof workspace>[] | undefined
function code(weights: Weights, keys: SubKey[]) {
  return keys.map((k) => (k === 'spd' && weights[k] ? 's' : '') + (weights[k] ?? 0)).join(',')
}
export function clearMathCache() {
  rawCache.clear()
  shapeCache.clear()
  buffers = undefined
}
function raw(weights: Weights, keys: SubKey[], block: boolean) {
  const codes = code(weights, keys) + '|' + Number(block)
  const known = rawCache.get(codes)
  if (known) return known
  const points = keys.map((k) =>
    (k === 'spd' ? [100, 115, 130] : [104, 117, 130]).map((n) => n * (weights[k] ?? 0)),
  )
  const dense = points.every((r) => r.every((v) => Number.isInteger(v) && v >= 0 && v <= maxRollScore))
  const result = dense ? denseGrid(points, block) : sparseGrid(points, block)
  rawCache.set(codes, result)
  return result
}

// 前四次分别生成四条数值。初始三词条的 +3 只补齐，后面共四次强化。初始四词条有五次强化。
// 每格存概率、四个累计次数矩、四个累计档位矩。初始四词条的概率质量在 shape 合并时补入。
function denseGrid(points: number[][], block: boolean) {
  const pair = (buffers ??= [workspace(), workspace()])
  const scaled = new Float64Array(9)
  const result: Grid[] = []
  pair[0].scores[0] = 0
  pair[0].rows[0] = 1
  let count = 1
  for (let t = 0; t < 9; t++) {
    const src = pair[t % 2],
      dest = pair[1 - (t % 2)]
    const scale = t < 4 ? 1 / 3 : block ? 1 / 9 : 1 / 12
    const first = t < 4 ? t : block ? 1 : 0
    const end = t < 4 ? t + 1 : 4
    let size = 0
    for (let i = 0; i < count; i++) {
      const score = src.scores[i]
      for (let k = 0; k < 9; k++) {
        scaled[k] = src.rows[9 * score + k] * scale
        src.rows[9 * score + k] = 0
      }
      for (let j = first; j < end; j++) {
        for (let rank = 0; rank < 3; rank++) {
          const z = score + points[j][rank],
            offset = 9 * z
          // 所有转移的概率都为正。按首次到达的顺序写入，保持与 Map 相同的浮点累加顺序。
          if (dest.rows[offset] === 0) dest.scores[size++] = z
          for (let k = 0; k < 9; k++) dest.rows[offset + k] += scaled[k]
          dest.rows[offset + j + 1] += scaled[0]
          dest.rows[offset + j + 5] += scaled[0] * rank
        }
      }
    }
    count = size
    if (t < 7) continue
    // 只排序快照，不能改变第九次转移的输入次序。末轮没有下一步读取，随复制清空。
    const grid: Grid = new Map()
    const packed = new Float64Array(size * 9)
    let at = 0
    for (const score of dest.scores.slice(0, size).sort().reverse()) {
      const pos = score * 9
      for (let k = 0; k < 9; k++) {
        packed[at + k] = dest.rows[pos + k]
        if (t === 8) dest.rows[pos + k] = 0
      }
      grid.set(score, packed.subarray(at, at + 9))
      at += 9
    }
    result.push(grid)
  }
  return result
}

// 保留非整数分数及标准范围外的精确键，避免截断或按外部输入分配超大数组。
function sparseGrid(points: number[][], block: boolean) {
  const first = new Float64Array(10)
  first[0] = 1
  let state = new Map<number, Float64Array>([[0, first]])
  const result: Grid[] = []
  for (let t = 0; t < 9; t++) {
    const next = new Map<number, Float64Array>()
    const scale = t < 4 ? 1 / 3 : block ? 1 / 9 : 1 / 12
    for (const [score, src] of state) {
      for (let j = t < 4 ? t : block ? 1 : 0; j < (t < 4 ? t + 1 : 4); j++) {
        for (let rank = 0; rank < 3; rank++) {
          const z = score + points[j][rank]
          let dest = next.get(z)
          if (!dest) next.set(z, (dest = new Float64Array(10)))
          for (let k = 0; k < 9; k++) dest[k] += src[k] * scale
          dest[j + 1] += src[0] * scale
          dest[j + 5] += src[0] * scale * rank
        }
      }
    }
    state = next
    if (t < 7) continue
    result.push(new Map([...state.entries()].sort((x, y) => y[0] - x[0])))
  }
  return result
}

// 按已知四种类型和初始条数保留原件。骰子重新分配数值档和强化，密钥只屏蔽权重最低项的强化。
// 对于每个原始分数 s，返回该格原概率及择优后的次数、档位矩。重掷只给整个部位的优胜件。
function reroll(base: Grid, locked: Grid | undefined, dice: number, keys: number) {
  if (!dice) return base
  const plain = dice - keys
  const result: Grid = new Map()
  const better = new Float64Array(9)
  let sum = 0,
    restricted = 0
  for (const [score, row] of base) {
    const keyRow = locked?.get(score)
    const cdf = Math.max(0, 1 - sum) ** plain,
      fixed = Math.max(0, 1 - restricted) ** keys
    const after = Math.max(0, 1 - (sum += row[0])) ** plain
    const blocked = Math.max(0, 1 - (restricted += keyRow?.[0] ?? 0)) ** keys
    const copy = new Float64Array(10)
    copy[0] = row[0]
    const a = ((cdf - after) * fixed) / row[0]
    const b = keyRow ? (after * (fixed - blocked)) / keyRow[0] : 0
    for (let i = 1; i <= 8; i++) {
      copy[i] = row[i] * cdf * fixed + row[0] * better[i]
      better[i] += a * row[i] + b * (keyRow?.[i] ?? 0)
    }
    result.set(score, copy)
  }
  return result
}
function shape(weights: Weights, keys: SubKey[], dice: number, locked: number) {
  const key = code(weights, keys) + '|' + dice + '|' + locked
  const cached = shapeCache.get(key)
  if (cached) return cached
  const parts = raw(weights, keys, false)
  const blocked = locked ? raw(weights, keys, true) : undefined
  const result: Grid = new Map()
  for (const i of [0, 1]) {
    const share = i ? fourLineRate : 1 - fourLineRate
    for (const [score, row] of reroll(parts[i], blocked?.[i], dice, locked)) {
      let dest = result.get(score)
      if (!dest) result.set(score, (dest = new Float64Array(10)))
      for (let k = 0; k < 9; k++) dest[k] += row[k] * share
      if (i) dest[9] += row[0] * share
    }
  }
  shapeCache.set(key, result)
  return result
}
export function distribution(
  main: MainKey,
  weights: Weights,
  forced: SubKey[] = [],
  dice = 0,
  locked = 0,
) {
  if (!Number.isInteger(dice) || !Number.isInteger(locked) || dice < locked || locked < 0)
    throw Error('重掷次数无效')
  const merged = new Map<number, Point>()
  const code = (k: SubKey) => (weights[k] ?? 0) * 2 + Number(k === 'spd' && !!weights[k])
  for (const { keys: input, mass } of lines(main, forced)) {
    const keys = [...input].sort((a, b) => code(a) - code(b))
    const positions = keys.map((k) => subKeys.indexOf(k)),
      rules = keys.map((k) => subRules[k])
    for (const [score, row] of shape(weights, keys, dice, locked)) {
      let cell = merged.get(score)
      if (!cell)
        merged.set(
          score,
          (cell = { score, mass: 0, moments: new Float64Array(subKeys.length), four: 0 }),
        )
      cell.mass += mass * row[0]
      cell.four += mass * row[9]
      for (let j = 0; j < 4; j++) {
        cell.moments[positions[j]] += mass * (row[1 + j] * rules[j][1] + row[5 + j] * rules[j][2])
      }
    }
  }
  const result = Array.from(merged.values()).sort((a, b) => b.score - a.score)
  const normal = result.reduce((a, x) => a + x.mass, 0)
  if (Math.abs(normal - 1) > 1e-9) throw Error('副属性分布异常')
  return result
}

// X 是主属性已匹配条件下的单件评分。上尾从高往低累加，按至少有一件合格归一化。
// 并列时随机取一件与按原概率取条件均值等价，无须生成任何实物样本。
export function bestOf(dist: readonly Point[], p: number, n: number) {
  if (!(p > 0 && p <= 1 && Number.isSafeInteger(n) && n >= 1)) throw RangeError('主属性概率或预算无效')
  const success = -Math.expm1(n * Math.log1p(-p))
  let above = 0,
    score = 0,
    four = 0,
    total = 0
  const values = new Float64Array(subKeys.length)
  for (const x of dist) {
    const room = 1 - p * above
    if (room <= 0) break
    // (1-p*above)^n - (1-p*(above+mass))^n，稀有分支用 expm1 避免相减消失。
    const selected =
      (Math.exp(n * Math.log1p(-p * above)) *
        -Math.expm1(n * Math.log1p(-Math.min(1, (p * x.mass) / room)))) /
      success
    above += x.mass
    const scale = selected / x.mass
    score += x.score * selected
    four += x.four * scale
    total += selected
    for (let j = 0; j < values.length; j++) values[j] += scale * x.moments[j]
  }
  if (Math.abs(total - 1) > 1e-9) throw Error('最优件分布归一化失败')
  return { values, score: score / 130, four, success }
}
