import {
  competitionRanks,
  compareTeams,
  groupRanked,
  newestFirst,
  type BoardTeam,
  type HeroEntry,
} from './leaderboard'
import { roleEligibility } from './roleEligibility'
import { bestRace } from './rush'
import { benchModes, benchSamples, type RoleStat } from './teamBench'

export const roleTitles = { damage: '输出榜', support: '辅助榜', sustain: '盾奶榜' } as const
export type Role = keyof typeof roleTitles
export type RoleHero = HeroEntry & {
  uses: number
  proof: RoleProof
  evidence: Map<string, RoleProof>
}
type Options = {
  tier: number
  mode: number
  kind: 'output' | 'sprint'
  role: Role
  member?: { id: string; star?: number }
}
type Observation = {
  i: number
  stat: RoleStat
  partial: boolean
  total: number
  lead: number
  guardLine: number
}
type RoleProof = {
  share: number
  amount: number
  protection: number
  reason?: string
  samples: number
  partial: boolean
  matches: number
  targets: number
}
const sum = (a: number[]) => a.reduce((v, k) => v + k, 0)
function middle(values: number[]) {
  if (!values.length) return 0
  values.sort((a, b) => a - b)
  const mid = Math.floor(values.length / 2)
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2
}

function observations(t: BoardTeam, { tier, kind, mode, role }: Options): Observation[] {
  const mark = t.row.tiers[tier]
  const sprint = kind === 'sprint'
  const indices = sprint
    ? [bestRace(mark, mode, kind).index]
    : mode < 0
      ? benchModes.map((_, i) => i)
      : [mode]
  const list: Observation[] = []
  for (const i of indices) {
    const stat = mark.roles?.[i + (sprint ? 4 : 0)]
    if (
      !stat ||
      (sprint && role === 'damage' && !stat.best) ||
      !Number.isSafeInteger(stat.samples) ||
      stat.samples < 1 ||
      stat.samples > benchSamples ||
      stat.kit?.length !== 4 ||
      stat.damage?.length !== 4 ||
      stat.protect?.length !== 4 ||
      !stat.kit.every((s) => typeof s === 'string' && /^[0-6]\/.+/.test(s)) ||
      ![...stat.damage, ...stat.protect].every((x) => Number.isFinite(x) && x >= 0)
    )
      return []
    const trial = sprint ? mark.modes[i].sprint : mark.modes[i]
    const partial =
      sprint && mark.modes[i].sprint.bestAV != null
        ? !stat.best
        : stat.samples < (trial.samples ?? benchSamples)
    list.push({
      i,
      stat,
      partial,
      total: sum(stat.damage),
      lead: Math.max(...stat.damage),
      guardLine: sum(stat.protect) * 0.25,
    })
  }
  return list
}

// 优先按同靶其他队的实际贡献设基线。速通靶的总生命较低，四靶分开定标。
function thresholds(entries: Observation[][]) {
  const observations = entries.flat()
  return benchModes.map((_, i) => {
    const readings = observations.filter((o) => o.i === i)
    const first = readings.map((o) => o.lead).filter(Boolean)
    const shields = readings.map((o) => Math.max(...o.stat.protect)).filter(Boolean)
    return {
      damage: middle(first) * 0.1,
      protect: Math.max(600, Math.min(1800, middle(shields) * 0.15)),
    }
  })
}

function classify(
  team: BoardTeam,
  slot: number,
  readings: Observation[],
  limits: ReturnType<typeof thresholds>,
  o: Options,
): RoleProof | undefined {
  const id = team.line.team[slot]
  let matches = 0,
    guards = 0,
    share = 0,
    amount = 0,
    protection = 0,
    reason: string | undefined
  for (const { i, stat, lead, total, guardLine } of readings) {
    const hit = stat.damage[slot]
    const fraction = hit / Math.max(1, total)
    const saved = stat.protect[slot]
    share += fraction
    amount += hit
    protection += saved
    const kit = stat.kit![slot]
    const stars = Number(kit[0])
    const excluded = o.member?.id === id && o.member.star != null && o.member.star !== stars
    // 输出单独判定，不必为每个位置计算辅助和生存资质。
    if (o.role === 'damage') {
      if (!excluded && hit >= limits[i].damage && fraction >= 0.25 && hit >= lead * 0.5) matches++
      continue
    }
    const capability = roleEligibility(
      id,
      stars,
      kit.split('/')[1],
      team.line.team,
      team.line.ex?.includes(id),
    )
    const sustain = capability.sustain && saved >= limits[i].protect && saved >= guardLine
    // 保护达标的靶子只投盾奶票。先定职责再筛星魂，搜索不会把同一队改投辅助。
    if (sustain) guards++
    if (excluded) continue
    if (o.role === 'sustain') {
      if (!sustain) continue
      reason ??= capability.sustainReason
    } else {
      if (
        sustain ||
        !capability.support ||
        !stat.damage.some(
          (n, j) => j !== slot && n > 0 && (capability.supportBuild || n >= total * 0.2),
        )
      )
        continue
      reason ??= capability.supportReason
    }
    matches++
  }
  const targets = readings.length
  const required = Math.ceil(targets / 2)
  if (!targets || matches < required) return
  // 四靶恰有两靶辅助、两靶盾奶时，整支队只算一次盾奶。输出独立判定。
  if (o.role === 'support' && guards >= required) return
  return {
    share: share / targets,
    amount: amount / targets,
    protection: protection / targets,
    reason,
    samples: sum(readings.map((v) => v.stat.samples)),
    partial: readings.some((v) => v.partial),
    matches,
    targets,
  }
}

export function roleRankings(ordered: BoardTeam[], o: Options, cutoff?: BoardTeam) {
  const usage = o.role !== 'damage'
  const sprintDamage = !usage && o.kind === 'sprint'
  const times = new Map<BoardTeam, number>()
  const fastestFirst = (a: BoardTeam, b: BoardTeam) => times.get(a)! - times.get(b)!
  // 未通关的队伍没有最快场。已通关但缺最快场个人记录的队伍仍计入待补测数量。
  const eligible = sprintDamage
    ? ordered.filter((t) => {
        const { trial } = bestRace(t.row.tiers[o.tier], o.mode, o.kind)
        const time = trial.bestAV
        if (!(trial.clear > 0) || time == null || !Number.isFinite(time) || time < 0) return false
        times.set(t, time)
        return true
      })
    : ordered
  // 先定前百，再按职责投票。角色筛选不改变分母，原配与变体不会重复计票。
  const distinct = new Map<string, BoardTeam>()
  for (const team of eligible) {
    const key = team.line.team.slice().sort().join('/')
    if (!distinct.has(key)) distinct.set(key, team)
    if (distinct.size === 100) break
  }
  const top = [...distinct.values()]
  const candidates = usage ? top : eligible
  const observed = new Map(candidates.map((t) => [t, observations(t, o)]))
  const limits = thresholds(top.map((t) => observed.get(t)!))
  const pools = new Map<string, { teams: BoardTeam[]; proof: Map<string, RoleProof> }>()
  let ready = 0,
    partial = 0
  for (const [t, readings] of observed) {
    if (!readings.length) continue
    ready++
    if (readings.some((r) => r.partial)) partial++
    t.line.team.forEach((id, i) => {
      const proof = classify(t, i, readings, limits, o)
      if (!proof) return
      const pool = pools.get(id) ?? { teams: [], proof: new Map<string, RoleProof>() }
      pool.teams.push(t)
      pool.proof.set(t.line.id, proof)
      pools.set(id, pool)
    })
  }
  const heroes: RoleHero[] = Array.from(pools, ([id, { teams, proof }]) => {
    // 每个角色单独排序后再聚类。同分沿用队伍榜先后，避免原班人马的分金变体盖过个人最佳。
    if (sprintDamage) teams.sort(fastestFirst)
    else if (!usage) teams.sort((a, b) => proof.get(b.line.id)!.amount - proof.get(a.line.id)!.amount)
    const groups = groupRanked(teams)
    const strong = groups.filter((g) => cutoff && compareTeams(g.lead, cutoff) <= 0).length
    return {
      id,
      groups,
      strong,
      uses: teams.length,
      evidence: proof,
      proof: proof.get(teams[0].line.id)!,
    }
  })
  const compare = (a: RoleHero, b: RoleHero) => {
    if (usage) return b.uses - a.uses
    if (sprintDamage) return fastestFirst(a.groups[0].lead, b.groups[0].lead)
    return b.proof.amount - a.proof.amount
  }
  heroes.sort((a, b) => compare(a, b) || newestFirst(a.id, b.id))
  const positions = competitionRanks(heroes, compare)
  return {
    rows: heroes.map((hero, i) => ({ hero, rank: positions[i] })),
    limits,
    ready,
    partial,
    expected: candidates.length,
  }
}
