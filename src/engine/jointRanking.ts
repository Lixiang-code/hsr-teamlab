import type { GoldPath } from './goldCandidates'
import type { GoldSpend } from './goldTypes'
import type { Config, Member } from './model'
import type { RunBudget } from './budget'
import type { JointRequest } from './poolInvestment'
import { difference, type Numbers, type TeamGoal } from './teamRanking'

export const previewInterval = 350

export type JointStats = Numbers & { flawless: number; zeroAlive: number }
export type JointState = {
  team: Member[]
  stats: JointStats
  units: { turns: number; ults: number; damage: number }[]
}
export type JointTeam = {
  input: Config
  positions: number[]
  paths: GoldPath[]
  free: number[]
  states: JointState[]
  complete: boolean
}
export type JointReport = {
  version: string
  budget: RunBudget
  request: JointRequest
  teams: JointTeam[]
  samples: number
  configurations: number
  simulations: number
  allocations: number
  elapsedMs: number
  warnings: string[]
}
export type JointPreview = {
  percent: number
  stage: string
  completed: number
  total: number
  samples: number
  leading?: {
    ids: string[]
    spend: GoldSpend[]
    stats: JointStats
  }
}
export type Placement = {
  roster: number
  cost: number
  state: number
  sameGear: number
  raw: number
  path: number
}
export function stateOf(report: JointReport, placement: Placement) {
  return report.teams[placement.roster].states[placement.state]
}
export function jointConfig(report: JointReport, entry: Placement, state = entry.state): Config {
  const group = report.teams[entry.roster]
  return { ...group.input, team: group.states[state].team, samples: report.samples }
}
export const spendCost = (path: GoldPath) => path.spend.reduce((n, x) => n + x.count, 0)

// 输入为 jointRanks 按当前目标排好的同队方案，逐类取第一项。新购后再升叠视为混合投入。
export function jointWays(group: JointTeam, placements: Placement[], cost: number) {
  const best = new Map<string, Placement>()
  for (const entry of placements) {
    if (entry.cost !== cost || entry.path < 0) continue
    const { spend } = group.paths[entry.path]
    const kind = spend.every((s) => s.item.kind === 'eidolon')
      ? '只补星魂'
      : spend.every((s) => s.item.kind === 'cone' && s.item.original > 0)
        ? '只升叠影'
        : spend.every((s) => s.item.kind === 'cone' && !s.item.original && s.count === 1)
          ? '只买新光锥'
          : '混合投入'
    if (!best.has(kind)) best.set(kind, entry)
  }
  return best
}

// 排名从已有数据直接读取。精确费用榜与“预算内”区分，持平优先省金、少换装。
export function jointRanks(report: JointReport, goal: TeamGoal) {
  const stats = (x: Placement) => stateOf(report, x).stats
  const sort = (a: Placement, b: Placement) =>
    difference(stats(b), stats(a), goal).delta ||
    a.cost - b.cost ||
    Number(a.state !== a.raw) - Number(b.state !== b.raw) ||
    a.roster - b.roster
  const original: Placement[] = []
  const perTeam = report.teams.map((group, roster) => {
    const none: Placement = { roster, cost: 0, state: 0, sameGear: 0, raw: 0, path: -1 }
    original.push(none)
    const free = group.free.map((state) => ({ ...none, state, sameGear: state })).sort(sort)[0]
    const paths = group.paths.map((path, index) => {
      const cost = spendCost(path)
      const raw = path.pairs[0].paid
      return path.pairs
        .map(({ free, paid }): Placement => ({
          roster,
          cost,
          state: paid,
          sameGear: free,
          raw,
          path: index,
        }))
        .sort(sort)[0]
    })
    return [free, ...paths].sort(sort)
  })
  const boards = Array.from({ length: report.request.investment.coins + 1 }, (_, cost) =>
    perTeam
      .flatMap((entries) => {
        const top = entries.find((x) => x.cost === cost)
        return top ? [top] : []
      })
      .sort(sort),
  )
  const best = perTeam.map((list) => list[0]).sort(sort)
  const winner = best[0]
  const start = original.sort(sort)[0]
  const zero = boards[0][0]
  const paid = boards[report.request.investment.coins][0] as Placement | undefined
  const pinned = perTeam[start.roster][0]
  const tied = best.filter((x) => difference(stats(x), stats(winner), goal).delta === 0).length
  return { winner, start, zero, paid, pinned, tied, perTeam, best, boards }
}
