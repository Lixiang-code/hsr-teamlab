import { matchBoxLoadout } from './boxMatch'
import { singleCopy } from './coneTypes'
import { identity, type Config } from './model'
import { outlook } from './optimistic'
import { boxConeCount, type PersonalBox } from './personalBox'
import { comparePriority } from './rush'
import { summarizePlan } from './seasonPlans'
import type { SeasonTrial } from './seasonRanking'
import type { SeasonTarget } from './seasonTargets'
import { warehouse } from './warehouse'

export type BoxPart = { key: string; config: Config; trials: SeasonTrial[] }
type Summary = NonNullable<ReturnType<typeof summarizePlan>>
type Plan = { keys: string[]; summary: Summary }
type Node = {
  // 子树每个候选都要用的资源编号，排序并保留重复份数。
  required: number[]
  rows: SeasonTrial[]
  shortest: number
  maxWins: number
  maxHits: number
  size: number
  key?: string
  children?: [Node, Node]
}
type Leaf = Node & { order: number[] }

function common(a: number[], b: number[]) {
  const ids: number[] = []
  let i = 0,
    j = 0
  while (i < a.length && j < b.length) {
    if (a[i] < b[j]) i++
    else if (b[j] < a[i]) j++
    else {
      ids.push(a[i++])
      j++
    }
  }
  return ids
}

// 每个样本号分别放宽分数、轮数、清场和存活条件，只构造上界，不能当成正式成绩。
// 未通关的行动值在 summarizePlan 里加零，所以有的队能过、有的不能时，上界按零时清场。
function upper(a: SeasonTrial, b: SeasonTrial): SeasonTrial {
  return [
    Math.max(a[0] ?? 0, b[0] ?? 0),
    Math.min(a[1] ?? 0, b[1] ?? 0),
    a[2] === null && b[2] === null ? null : Math.min(a[2] ?? 0, b[2] ?? 0),
    a[3] || b[3],
  ]
}

function tree(leaves: Node[], first = 0, last = leaves.length): Node {
  if (last - first === 1) return leaves[first]
  const mid = (first + last) >>> 1
  const l = tree(leaves, first, mid)
  const r = tree(leaves, mid, last)
  const [long, short] = l.rows.length > r.rows.length ? [l.rows, r.rows] : [r.rows, l.rows]
  return {
    required: common(l.required, r.required),
    rows: long.map((a, k) => (k < short.length ? upper(a, short[k]) : a)),
    shortest: Math.min(l.shortest, r.shortest),
    maxWins: Math.max(l.maxWins, r.maxWins),
    maxHits: Math.max(l.maxHits, r.maxHits),
    size: l.size + r.size,
    children: [l, r],
  }
}

// 只有同样本数、不多占任何资源，且每个编号都不差，才能淘汰同阵容的另一个增益或配装。
function dominates(a: Leaf, b: Leaf, mode: SeasonTarget['mode']) {
  if (a.rows.length !== b.rows.length || a.required.length > b.required.length) return false
  if (common(a.required, b.required).length !== a.required.length) return false
  for (let i = 0; i < a.rows.length; i++) {
    const x = a.rows[i],
      y = b.rows[i]
    if (mode !== 'pf' && (x[2] === null) !== (y[2] === null)) {
      if (x[2] === null) return false
      // 这一个编号原本未通关，改成清场必不降低达标率，清场数也排在轮数和分数之前。
      continue
    }
    if (mode === 'moc' && x[3] < y[3]) return false
    const delta = mode === 'moc' ? (y[1] ?? 0) - (x[1] ?? 0) : (x[0] ?? 0) - (y[0] ?? 0)
    if (delta < 0 || (delta === 0 && (x[2] ?? Infinity) > (y[2] ?? Infinity))) return false
  }
  return true
}

// 只影响分支访问顺序。正式比较由同号整组的达标率、通关率、最佳场和共同样本数决定。
function preference(rows: SeasonTrial[], mode: SeasonTarget['mode']) {
  let clears = 0,
    points = 0,
    av = 0
  for (const [score, turns, clear] of rows) {
    if (clear !== null) clears++
    points += mode === 'moc' ? -(turns ?? 0) : (score ?? 0)
    av += clear ?? 0
  }
  return [mode === 'pf' ? 0 : clears / rows.length, points / rows.length, -av / rows.length]
}

// 每个列表来自对应关卡，trials 从同一编号起连续排列。上游负责配装命途、关卡等合法性。
export function boxJoint(
  targets: SeasonTarget[],
  lists: BoxPart[][],
  box: PersonalBox,
): Plan | undefined {
  if (
    lists.length !== targets.length ||
    lists.length < 2 ||
    lists.length > 3 ||
    targets.some((t) => t.mode !== targets[0].mode)
  )
    return
  const ids = new Map<string, number>()
  const limits: number[] = []
  const mode = targets[0].mode
  const wearers = new Map<number, Set<number>>()
  function resource(key: string, count: number) {
    const old = ids.get(key)
    if (old !== undefined) return old
    ids.set(key, limits.length)
    return limits.push(count) - 1
  }
  const stages: Map<string, Leaf[]>[] = []
  for (const list of lists) {
    const byTeam = new Map<string, Leaf[]>()
    for (const { key, config, trials } of list) {
      const w = warehouse(config) ?? config.warehouse
      if (!trials.length || w?.moon || w?.wall || w?.aha !== undefined || outlook(config)) continue
      const team = config.team.map(({ id, eidolon, exRank, cone, rank }) => ({
        id,
        eidolon: eidolon ?? 0,
        exRank,
        cone,
        rank,
      }))
      if (team.length !== 4 || !matchBoxLoadout(box, team).exact) continue
      const heroes = team.map(({ id }) => resource('hero/' + identity(id), 1))
      const required = [...heroes]
      for (const [i, { cone, rank }] of team.entries()) {
        const single = singleCopy(cone)
        const count = single ? 1 : boxConeCount(box, cone, rank)
        if (!Number.isFinite(count)) continue
        const rid = resource(single ? 'single/' + cone : cone + '/' + rank, count)
        required.push(rid)
        if (!wearers.has(rid)) wearers.set(rid, new Set())
        wearers.get(rid)!.add(heroes[i])
      }
      const lineup = heroes.sort((a, b) => a - b).join('/')
      const leaves = byTeam.get(lineup) ?? []
      const maxWins = mode === 'pf' ? trials.length : trials.filter((t) => t[2] !== null).length
      leaves.push({
        key,
        required,
        rows: trials,
        shortest: trials.length,
        maxWins,
        maxHits: mode === 'moc' ? trials.filter((t) => t[2] !== null && t[3]).length : maxWins,
        size: 1,
        order: preference(trials, mode),
      })
      byTeam.set(lineup, leaves)
    }
    if (!byTeam.size) return
    stages.push(byTeam)
  }
  // 同一身份最多上场一次。所有潜在佩戴者各拿一份都够的光锥，不再形成分支约束。
  const groups = stages.map((byTeam) => {
    const teams: Leaf[][] = []
    for (const leaves of byTeam.values()) {
      let keep: Leaf[] = []
      for (const leaf of leaves) {
        leaf.required = leaf.required
          .filter((id) => !wearers.has(id) || wearers.get(id)!.size > limits[id])
          .sort((a, b) => a - b)
        if (keep.some((old) => dominates(old, leaf, mode))) continue
        keep = keep.filter((old) => !dominates(leaf, old, mode))
        keep.push(leaf)
      }
      teams.push(keep.sort((a, b) => comparePriority(a.order, b.order)))
    }
    teams.sort((a, b) => comparePriority(a[0].order, b[0].order))
    // 先按阵容分支，一次角色冲突可以排除这个阵容的所有配装。
    return tree(teams.map((list) => tree(list)))
  })

  let winner: Plan | undefined
  let best: number[] | undefined
  const used = new Uint8Array(limits.length)
  function visit() {
    used.fill(0)
    let split = 0
    let min = Infinity
    let maxHits = Infinity,
      maxWins = Infinity
    for (let i = 0; i < groups.length; i++) {
      const group = groups[i]
      for (const id of group.required) if (++used[id] > limits[id]) return
      min = Math.min(min, group.shortest)
      maxHits = Math.min(maxHits, group.maxHits)
      maxWins = Math.min(maxWins, group.maxWins)
      if (group.size > groups[split].size) split = i
    }
    const node = groups[split]
    if (best || !node.children) {
      // 上界的每个编号可能来自不同配装。任何一套实装的通关数仍受单队上限约束。
      if (best && (maxHits / min < best[0] || (maxHits / min === best[0] && maxWins / min < best[1])))
        return
      const summary = summarizePlan(
        targets,
        groups.map((g) => g.rows),
      )!
      // 上界可涵盖比最短候选更多的样本号。分子用所有可能成功的编号，分母取最短共同前缀。
      const order = [
        Math.min(1, Math.min(maxHits, summary.hits) / min),
        Math.min(1, Math.min(maxWins, summary.wins) / min),
        ...summary.best.rank,
        summary.count,
      ]
      if (best && comparePriority(order, best) >= 0) return
      if (!node.children) {
        best = order
        winner = { keys: groups.map((g) => g.key!), summary }
        return
      }
    }
    for (const child of node.children!) {
      groups[split] = child
      visit()
    }
    groups[split] = node
  }
  visit()
  return winner
}
