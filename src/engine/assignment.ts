import { stats } from './analysis'
import { assignmentGroups, type AssignmentGroup, type AssignmentNode } from './assignmentGroups'
import { hallSeed } from './hall'
import { configSchema, defaultEncounter, identity, resolve, type Config } from './model'
import { optimize, run } from './rotation'
import { stageSetup } from './stageSetup'
import { softTargets, type RunBudget } from './budget'
import { studyTrials, type StudyClock, type StudySample } from './studyBudget'

export { assignmentGroups, type AssignmentGroup, type AssignmentNode } from './assignmentGroups'

export type AssignmentRequest = {
  group: string
  teams: Config[]
  choices?: (string | null)[]
  seed?: number
}
export type AssignmentCell = { meanScore: number; damage300: number }
type AssignedTeam = AssignmentCell & {
  nodeId: string
  teamIndex: number
  choice?: string
  config: Config
  pilotMeanScore: number
  reason: string
}
type TotalDistribution = Pick<
  ReturnType<typeof stats>,
  'mean' | 'min' | 'max' | 'p05' | 'median' | 'p95'
> & {
  samples: number[]
}
export type AssignmentResult = {
  group: AssignmentGroup
  seed: number
  pilotSamples: number
  verificationSamples: number
  pilotStart?: number
  budget?: RunBudget
  elapsedMs?: number
  simulations?: number
  matrix: AssignmentCell[][]
  assignment: AssignedTeam[]
  totals: TotalDistribution
  stars: { stars: number; threshold: number; rate: number }[]
  prismatic: { threshold: number; rate: number } | null
  reason: string
}

const pilotSamples = 3
const verificationSamples = 8
// 正式复核使用标准推演入口也会读取的 0–7 样本。先导只参加筛选。
const pilotStart = 320000

function conflictMasks(teams: Config[]) {
  const rosters = teams.map((config) => new Set(config.team.map((member) => identity(member.id))))
  return rosters.map((roster) =>
    rosters.reduce(
      (mask, other, index) => ([...other].some((id) => roster.has(id)) ? mask | (1 << index) : mask),
      0,
    ),
  )
}

// 节点依次推进。已选队伍集合相同的两条路径对后续节点具有相同的可用队伍。
function select(scores: number[][], conflicts: number[]) {
  type State = { teams: number[]; total: number; order: number }
  const better = (a: State, b: State) => a.total > b.total || (a.total === b.total && a.order < b.order)
  let states = new Map<number, State>([[0, { teams: [], total: 0, order: 0 }]])
  for (let node = 0; node < scores[0].length; node++) {
    const next = new Map<number, State>()
    for (const [mask, state] of states)
      for (const [team, row] of scores.entries()) {
        if (mask & conflicts[team]) continue
        const used = mask | (1 << team)
        const candidate = {
          teams: [...state.teams, team],
          total: state.total + row[node],
          order: state.order * scores.length + team,
        }
        const old = next.get(used)
        if (!old || better(candidate, old)) next.set(used, candidate)
      }
    states = next
  }
  let best: State | undefined
  for (const state of states.values()) if (!best || better(state, best)) best = state
  return best
}

function nodeConfig(node: AssignmentNode, candidate: Config, seed: number, choice?: string) {
  // 只携带队伍与秘技，从正式关卡读取其余环境；所有候选队均从 3 点基础战技点开场。
  const techniques = candidate.encounter?.techniques
  return stageSetup(
    {
      ...candidate,
      sp: 3,
      strategy: 'auto',
      seed: hallSeed(seed, node.side),
      samples: verificationSamples,
      encounter: techniques?.length ? { ...defaultEncounter(), techniques } : undefined,
    },
    node.id,
    choice,
  )
}

function simulate(config: Config, start: number, samples: number) {
  const team = config.team.map(resolve)
  const policy = optimize(config, team)
  const scores: number[] = []
  let damage = 0
  for (let j = 0; j < samples; j++) {
    const result = run(config, team, policy, start + j)
    const score = result.combat?.stageScore
    if (score == null || !Number.isFinite(score) || !Number.isFinite(result.damage300))
      throw Error('阶段推演未生成可用的积分与前 300 AV 伤害')
    scores.push(score)
    damage += result.damage300
  }
  const scoreSum = scores.reduce((total, score) => total + score, 0)
  return { scores, scoreSum, cell: { meanScore: scoreSum / samples, damage300: damage / samples } }
}

function prepareAssignment({ group: groupId, teams: candidates, choices, seed }: AssignmentRequest) {
  const group = assignmentGroups.find((entry) => entry.id === groupId)
  if (!group) throw RangeError('没有对应的同赛期分队关卡')
  if (!Array.isArray(candidates) || candidates.length > 5 || candidates.length < group.nodes.length)
    throw RangeError('请提供 ' + group.nodes.length + ' 至 5 支候选队伍')
  if (choices && (!Array.isArray(choices) || choices.length !== group.nodes.length))
    throw RangeError('请为每个节点指定增益或使用默认增益')
  const appliedChoices = group.nodes.map((node, index) => {
    const choice = choices?.[index] ?? node.choices?.[0]?.key
    if (choice !== undefined && !node.choices?.some((entry) => entry.key === choice))
      throw RangeError('该节点不支持此增益：' + node.name)
    return choice
  })
  const teams = candidates.map((config) => configSchema.parse(config))
  const assignmentSeed = seed ?? teams[0].seed
  if (!Number.isInteger(assignmentSeed) || assignmentSeed < 0 || assignmentSeed > 0xffffffff)
    throw RangeError('请使用 0 至 4294967295 的整数种子')

  const conflicts = conflictMasks(teams)
  if (
    !select(
      teams.map(() => group.nodes.map(() => 0)),
      conflicts,
    )
  )
    throw Error('候选队伍之间的角色重复，无法组成该关卡所需的互斥队伍')

  const configs = teams.map((team) =>
    group.nodes.map((node, j) => nodeConfig(node, team, assignmentSeed, appliedChoices[j])),
  )
  return { group, configs, conflicts, appliedChoices, assignmentSeed }
}

type Prepared = ReturnType<typeof prepareAssignment>
type SampleSet = ReturnType<typeof simulate>
function choose(sets: SampleSet[][], conflicts: number[]) {
  return select(
    sets.map((row) => row.map((x) => x.scoreSum)),
    conflicts,
  )!.teams
}
function assignmentResult(
  { group, configs, appliedChoices, assignmentSeed }: Prepared,
  pilot: SampleSet[][],
  chosen: number[],
  measured: SampleSet[],
  pilotSamples: number,
  verificationSamples: number,
  reason: string,
): AssignmentResult {
  const n = verificationSamples || pilotSamples
  const totals = Array<number>(n).fill(0)
  const assignment = chosen.map((teamIndex, nodeIndex): AssignedTeam => {
    const config = { ...configs[teamIndex][nodeIndex], samples: n }
    const node = group.nodes[nodeIndex]
    const choice = appliedChoices[nodeIndex]
    const { scores, cell } = measured[nodeIndex]
    scores.forEach((score, sample) => (totals[sample] += score))
    const pilotMeanScore = pilot[teamIndex][nodeIndex].cell.meanScore
    const standalone = Math.max(...pilot.map((team) => team[nodeIndex].cell.meanScore))
    return {
      ...cell,
      nodeId: node.id,
      teamIndex,
      choice,
      config,
      pilotMeanScore,
      reason:
        group.mode === 'king'
          ? pilotMeanScore === standalone
            ? '本队在此关的预估星数最高，三队角色不重复。'
            : '为其他两关保留关键角色，使三关预估总星数最高。'
          : pilotMeanScore === standalone
            ? '该队在这个节点取得最高先导均分，并能加入合法的总分最优分配。'
            : '为保留其他节点的得分和角色互斥，选择了使全节点先导总分最高的分配。',
    }
  })
  const { mean, min, max, p05, median, p95 } = stats(totals)
  const rateAt = (threshold: number) =>
    totals.filter((score) => score >= threshold).length / totals.length
  const prism = group.prismaticThreshold
  return {
    group,
    seed: assignmentSeed,
    pilotSamples,
    verificationSamples,
    matrix: pilot.map((row) => row.map(({ cell }) => cell)),
    assignment,
    totals: { samples: totals, mean, min, max, p05, median, p95 },
    stars: group.starThresholds.map((threshold, index) => ({
      stars: index + 1,
      threshold,
      rate: rateAt(threshold),
    })),
    prismatic: prism === undefined ? null : { threshold: prism, rate: rateAt(prism) },
    reason:
      group.mode === 'king'
        ? reason.replaceAll('总分', '总星数').replaceAll('均分', '平均星数')
        : reason,
  }
}

// 固定案例走独立同步路径，保留原三场筛选、八场复核与编号。
export function solveAssignment(request: AssignmentRequest): AssignmentResult {
  const context = prepareAssignment(request)
  const { configs, conflicts } = context
  const pilot = configs.map((row) => row.map((c) => simulate(c, pilotStart, pilotSamples)))
  const chosen = choose(pilot, conflicts)
  const measured = chosen.map((i, j) => simulate(configs[i][j], 0, verificationSamples))
  return assignmentResult(
    context,
    pilot,
    chosen,
    measured,
    pilotSamples,
    verificationSamples,
    '使用每队每节点的 3 条先导样本选最高合法总分，角色跨队互斥。同分按候选队顺序。正式均分和达成率仅由选中分配的 8 条独立样本计算。',
  )
}

function scoresOf(rows: StudySample[]): SampleSet {
  const scores = rows.map((s) => {
    if (s.score == null || !Number.isFinite(s.score) || !Number.isFinite(s.damage300))
      throw Error('阶段推演未生成可用的积分与前 300 AV 伤害')
    return s.score
  })
  const scoreSum = scores.reduce((v, x) => v + x, 0)
  return {
    scores,
    scoreSum,
    cell: {
      meanScore: scoreSum / rows.length,
      damage300: rows.reduce((s, v) => s + v.damage300, 0) / rows.length,
    },
  }
}

export async function solveAssignmentWithBudget(
  request: AssignmentRequest,
  budget: RunBudget,
  clock: StudyClock = {},
): Promise<AssignmentResult> {
  const { now = () => performance.now() } = clock,
    startTime = clock.startTime ?? now()
  const context = prepareAssignment(request)
  const { configs, conflicts, group } = context
  const tasks = configs.flat().map((config) => ({ config, focus: 0 }))
  const cell = (team: number, node: number) => team * group.nodes.length + node
  const matrix = (at: (k: number) => StudySample[]) =>
    configs.map((row, i) => row.map((_, j) => scoresOf(at(cell(i, j)))))
  const measured = await studyTrials(budget, tasks, { ...clock, startTime }, softTargets.assignment, {
    offset: pilotStart,
    select: (pilots) =>
      choose(
        matrix((i) => pilots[i]),
        conflicts,
      ).map(cell),
  })
  const pilot = matrix((i) => measured.pilots?.[i] ?? measured.rows.get(i)!)
  const chosen = choose(pilot, conflicts)
  const verified = chosen.map((i, j) => scoresOf(measured.rows.get(cell(i, j))!))
  const initial = pilot[0][0].scores.length
  const check = measured.pilots ? measured.samples : 0
  const reason =
    '每队每节点先比较 ' +
    initial +
    ' 场，按角色互斥选取最高合法总分。同分按候选队顺序。' +
    (check
      ? '入选组合按 ' + check + ' 组独立样本计算均分和达成率，首两场试跑计入复核。'
      : '时间不足以另做独立复核，以下均分和达成率仅供初筛。')
  return {
    ...assignmentResult(context, pilot, chosen, verified, initial, check, reason),
    budget,
    elapsedMs: now() - startTime,
    pilotStart: measured.pilots ? pilotStart : 0,
    simulations: measured.calls.reduce((x, y) => x + y, 0),
  }
}
