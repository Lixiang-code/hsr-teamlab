import { matchBoxLoadout } from './boxMatch'
import { type BoxConeTable } from './boxConeScores'
import { type BoxPart } from './boxJoint'
import { guideEvidence, type GuideEvidence } from './boxGuideEvidence'
import { boxOutfits } from './boxOutfits'
import { originalId, seasonEntries } from './boardVariants'
import { seasonLife } from './benchWinners'
import { isRetired } from './seasonLife'
import { lineupById, lineups, type Lineup } from './lineups'
import { defaultConfig, defaultEncounter, identity, type Config } from './model'
import type { PersonalBox } from './personalBox'
import { newMember } from './relics'
import { seasonOrder, type SeasonSnapshot, type StageRecord } from './seasonRanking'
import { seasonChoices, type SeasonTarget } from './seasonTargets'
import { linkedEntry, setEntry } from './opening'
import { stageSetup } from './stageSetup'
import { benchGrades, benchSeed, boardTiers, startingSkills } from './teamBench'
import { outfitStars } from './teamBudget'

export type GuideGrade = (typeof benchGrades)[number]
export const scopes = {
  quick: { name: '快速试算', teams: 8, builds: 1, samples: 2, finalists: 3 },
  // 仅供旧版中途退出的任务按原预算续跑。
  deep: { name: '深入探索', teams: 24, builds: 3, samples: 6 },
  wide: { name: '智能广搜', teams: Infinity, builds: 6, samples: 6 },
  full: { name: '全量硬算', teams: Infinity, builds: 6, samples: 6 },
}
// 初筛只用前两场，入围后补剩余编号。按实际可选的队伍数计算上限。
export function quickBudget(teams: number) {
  const { samples, finalists } = scopes.quick
  return teams * samples + Math.min(teams, finalists) * (scopes.full.samples - samples)
}
export type Depth = keyof typeof scopes
export type Source = {
  line: Lineup
  target: SeasonTarget
  choice?: string
  evidence?: GuideEvidence
  reference?: StageRecord & { tier: number; gap: number }
}
export type TestRow = BoxPart & { line: string; name: string; stage: string; damage: number[] }
export type Input = {
  box: PersonalBox
  grade: GuideGrade
  depth: Depth
  lists: Source[][]
  scores?: BoxConeTable
  solo?: boolean
  known: Record<string, number>
}
export type Draft = Omit<TestRow, 'trials' | 'damage'>
// 四人的星魂余量合计最多 24。只要有一人缺星魂或奇缘，就与整队都能满足的参考分开。
const missingRank = 32
const shortfall = (s: Source) => Math.floor((s.reference?.gap ?? 0) / missingRank)
export function compareSources(x: Source, y: Source) {
  const a = x.reference,
    b = y.reference
  if (!a || !b) return Number(!!b) - Number(!!a)
  return shortfall(x) - shortfall(y) || seasonOrder(x.target, a, b) || a.gap - b.gap
}

// 同一阵容优先选取星魂接近且能覆盖的正式榜记录。只借站位、定位与首选增益。
export function guideSources(box: PersonalBox, target: SeasonTarget, data?: SeasonSnapshot): Source[] {
  const result = new Map<string, Source>()
  function eligible(line: Lineup) {
    return line.team.every((id) => box.heroes[id]) && new Set(line.team.map(identity)).size === 4
  }
  function offer(line: Lineup, roles = line.roles, reference?: Source['reference'], choice?: string) {
    const stored = result.get(line.id)
    const next: Source = {
      line: { id: line.id, team: line.team, name: line.name, why: line.why, roles, style: line.style },
      target,
      choice,
      reference,
    }
    if (
      stored?.reference &&
      (!reference ||
        stored.reference.gap < reference.gap ||
        (stored.reference.gap === reference.gap && compareSources(stored, next) <= 0))
    )
      return
    result.set(line.id, next)
    return next
  }
  if (data?.id === target.id) {
    const hints = guideEvidence(target, data)
    const retired = new Set(
      (seasonLife() ?? [])
        .filter((e) => e.mode === target.mode && isRetired(e))
        .map((e) => e.tier + '/' + e.id),
    )
    for (const tier of boardTiers) {
      for (const row of seasonEntries(data.rows[tier] ?? [], tier, target.mode)) {
        const line = lineupById.get(originalId(row.id))
        if (
          !line ||
          !eligible(line) ||
          retired.has(tier + '/' + line.id) ||
          row.optimisticSample != null ||
          row.pending ||
          !(row.tested ?? row.candidates)
        )
          continue
        let gap = 0
        for (const id of line.team) {
          const diff = outfitStars(id, benchGrades[tier], row.roles) - box.heroes[id].eidolon
          gap += diff > 0 ? missingRank + diff : -diff
          if (line.ex?.includes(id) && !box.heroes[id].exRank) gap += missingRank
        }
        const { score, bestTurn, bestAV, damage300, sample } = row
        const picked = offer(
          line,
          row.roles,
          { score, bestTurn, bestAV, damage300, sample, tier, gap },
          row.choice,
        )
        hints?.collect(line, tier, row, !!picked)
      }
    }
    if (hints)
      for (const source of result.values()) {
        const hint = hints.get(source.line)
        if (hint) source.evidence = hint
      }
  }
  // 未出分、已暂缓或断网时仍有本地预设可试，但不能伪造对应的参考成绩。
  for (const line of lineups) if (!result.has(line.id) && eligible(line)) offer(line)
  return [...result.values()].sort(compareSources)
}

export function preferDiversity(pool: Source[], limit: number) {
  const leads = new Set<string>(),
    first: Source[] = [],
    rest: Source[] = []
  for (const s of pool) {
    const lead = s.line.team[0]
    if (leads.has(lead)) rest.push(s)
    else {
      first.push(s)
      leads.add(lead)
    }
  }
  return first.concat(rest).slice(0, limit)
}

function buffs(s: Source) {
  const all = seasonChoices(s.target, s.line)
  const first = s.choice
  return first && all.includes(first) ? [first, ...all.filter((x) => x !== first)] : all
}
export function guideBuilds(
  s: Source,
  box: PersonalBox,
  grade: GuideGrade,
  scores: BoxConeTable | undefined,
  limit: number,
) {
  const first = sourceConfig(s, box, grade)
  return boxOutfits(first, box, scores, limit)
}
export function sourceConfig(s: Source, box: PersonalBox, grade: GuideGrade) {
  const { line, target } = s
  const team = line.team.map((id) => {
    const m = newMember(id, grade, line.roles?.[id], box.heroes[id].eidolon)
    return { ...m, ...box.heroes[id] }
  })
  return guideConfig(team, target.id, buffs(s)[0])
}
// 备份按相同的关卡、增益与队伍还原试算，沿用正式试算的秘技、样本数和种子。
export function guideConfig(team: Config['team'], stage: string, choice?: string) {
  const raw: Config = {
    ...defaultConfig(),
    team,
    seed: benchSeed,
    strategy: 'auto',
    samples: 6,
    encounter: { ...defaultEncounter(), techniques: startingSkills(team.map((m) => m.id)) },
  }
  return stageSetup(raw, stage, choice)
}
export function guideKey(stage: string, config: Config) {
  return JSON.stringify([
    stage,
    config.encounter?.challengeChoice,
    config.team.map((m) => [m.id, m.relicRole, m.cone, m.rank]),
    ...(config.encounter?.initiator ? [[config.encounter.initiator, config.encounter.techniques]] : []),
  ])
}
function draft(source: Source, config: Config): Draft {
  const stage = source.target.id
  return { key: guideKey(stage, config), line: source.line.id, name: source.line.name, stage, config }
}

// 各路单独选前排会反复争用同一名辅助。先按榜单顺序留一套角色不撞车的起点，
// 此处的位集只判断能否同时上场，最终选择仍比较实测的同号成绩。
function opening(lists: Source[][]) {
  if (lists.length < 2) return []
  const bits = new Map<string, bigint>()
  function mask(s: Source) {
    return s.line.team.reduce((a, id) => {
      const k = identity(id)
      if (!bits.has(k)) bits.set(k, 1n << BigInt(bits.size))
      return a | bits.get(k)!
    }, 0n)
  }
  const masks = lists.map((list) => list.map(mask))
  const used: number[] = []
  let best: number[] = [],
    cost = Infinity
  function visit(i: number, occupied: bigint, rank: number) {
    if (i === lists.length) {
      cost = rank
      best = used.slice()
      return
    }
    for (let j = 0; j < masks[i].length && j + rank < cost; j++) {
      const next = masks[i][j]
      if (occupied & next) continue
      used[i] = j
      visit(i + 1, occupied | next, rank + j)
    }
  }
  visit(0, 0n, 0)
  return best.map((j, i) => lists[i][j])
}

// 先轮流覆盖各路、不同主力，再试同阵容换锥，最后补齐所有关卡增益。不同深度复用同号样本。
export function makeQueue(input: Input, onPlan?: (done: number, total: number) => void) {
  const { box, scores, grade, depth, lists } = input
  const cap = input.solo ? { teams: 1, builds: 1 } : scopes[depth]
  // 数量受限时，一个候选若失手可能让整套都不可用。快算每次换一批主力找能同时上场的组合。
  const starters: Source[][] = []
  let remaining = lists
  for (let k = 0; k < (depth === 'quick' ? scopes.quick.finalists : 1); k++) {
    const group = opening(remaining)
    if (!group.length) break
    starters.push(group)
    remaining = remaining.map((lane, i) => lane.filter((s) => s.line.team[0] !== group[i].line.team[0]))
  }
  const reserved = starters.map((): Config['team'] => [])
  const picks = lists.map((pool, i) => {
    const first = starters.map((group) => group[i])
    const ordered = preferDiversity(pool, Infinity).filter((s) => !first.includes(s))
    if (depth === 'quick') ordered.sort((a, b) => shortfall(a) - shortfall(b))
    return first.concat(ordered).slice(0, cap.teams)
  })
  const total = picks.reduce((n, p) => n + p.length, 0)
  const seen = new Set<string>(),
    phases: Draft[][] = [[], [], []]
  let done = 0
  for (let i = 0; i < Math.max(...picks.map((list) => list.length)); i++)
    for (const list of picks) {
      const s = list[i]
      if (!s) continue
      const choices = buffs(s)
      const reserve = reserved[i]
      const builds = guideBuilds(s, box, grade, scores, reserve ? Math.max(3, cap.builds) : cap.builds)
      if (reserve) {
        // 首选有占用冲突时尝试防护或低争用方案；只调换先后，不替换实测中的装备。
        const k = builds.findIndex(
          (c) =>
            matchBoxLoadout(
              box,
              [...reserve, ...c.team].map((m) => ({ ...m, eidolon: m.eidolon ?? 0 })),
            ).exact,
        )
        if (k >= 0) {
          builds.unshift(...builds.splice(k, 1))
          reserve.push(...builds[0].team)
        }
        builds.splice(cap.builds)
      }
      for (const [j, c] of builds.entries()) {
        for (const [k, choice] of choices.entries()) {
          if (k && (input.solo || (depth !== 'full' && depth !== 'wide'))) break
          // 关卡、站位和战技点已在首选增益中校验。其他正式选项只变更同一关的增益。
          const task = draft(
            s,
            k ? { ...c, encounter: { ...c.encounter!, challengeChoice: choice } } : c,
          )
          if (seen.has(task.key)) continue
          seen.add(task.key)
          phases[k ? 2 : j ? 1 : 0].push(task)
          if (!j && !input.solo && (depth === 'full' || depth === 'wide')) {
            const entry = linkedEntry(task.config)
            if (entry) {
              const alternate = draft(s, setEntry(task.config, entry))
              if (!seen.has(alternate.key)) {
                seen.add(alternate.key)
                phases[k ? 2 : 1].push(alternate)
              }
            }
          }
        }
      }
      onPlan?.(++done, total)
    }
  return phases
}
export function bestRecord(row: TestRow, target: SeasonTarget): StageRecord {
  let best: StageRecord | undefined
  for (const [i, [score, bestTurn, bestAV]] of row.trials.entries()) {
    const sample = { score, bestTurn, bestAV, damage300: row.damage[i], sample: i }
    if (!best || seasonOrder(target, sample, best) < 0) best = sample
  }
  return best!
}
export function cleared(row: TestRow) {
  return row.trials.filter((t) => t[2] !== null).length
}
export function compareLocal(target: SeasonTarget, x: TestRow, y: TestRow) {
  return (
    seasonOrder(target, bestRecord(x, target), bestRecord(y, target)) ||
    cleared(y) / y.trials.length - cleared(x) / x.trials.length ||
    y.trials.length - x.trials.length
  )
}
