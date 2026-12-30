import { warehouseConfig, warehouse } from '../src/engine/warehouse'
import { tacticMatches } from '../src/engine/tactic'
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { lineups, type Lineup } from '../src/engine/lineups'
import {
  benchGrades,
  benchSamples,
  benchModes,
  sprintModes,
  pressureStages,
  buildParty,
  prepareParty,
} from '../src/engine/teamBench'
import { invested, teamOutfits, type Outfit } from '../src/engine/benchKits'
import type { KitResult } from '../src/engine/benchWinners'
import {
  publishedTargets,
  seasonChoices,
  seasonTargets,
  type SeasonTarget,
} from '../src/engine/seasonTargets'
import { seasonOrder, type SeasonRow, type StageRecord } from '../src/engine/seasonRanking'
import { optimisticConfig } from '../src/engine/optimistic'
import { version, resolve } from '../src/engine/model'
import { kingRounds } from '../src/engine/challengeKing'
import { stageSetup } from '../src/engine/stageSetup'
import { getStage, sprintHealth } from '../src/engine/stages'
import { optimize, run } from '../src/engine/rotation'
import { damageWindowAV, inDamageWindow } from '../src/engine/math'
import { RoleMeter, type RoleSample, type RatingWindow } from '../src/engine/roleMeter'
import type { OrderTrace } from '../src/engine/orderTrace'
import { benchRecords, finishScreen, type ScreenLog } from './boardScreen'

export type Shot = StageRecord & {
  role?: RoleSample
  limit?: number
  progress?: number
  intact: boolean
  wipe: boolean
  kills: number
  bossLeft?: number
  survivalDebt?: { peak: number; remaining: number; limit: number; exceeded: boolean }
}
export type NodeLog = { sets: Shot[][]; extras: Shot[][]; complete?: SeasonRow; supplement?: number }
export type Log = {
  id: string
  tier: number
  core: Shot[][][]
  ready: Record<string, KitResult>
  nodes: Record<string, NodeLog>
  screen?: Record<string, ScreenLog>
}
const roleStages = new Set<string>([...benchModes, ...sprintModes])
export function sprintMetrics(stage: string, total: number, clearAV: number | null) {
  const target = getStage(stage)
  if (!target?.sprintTarget || !Number.isFinite(total) || total < 0)
    throw Error('无效速通记录 ' + stage)
  return {
    limit: target.limit,
    progress: clearAV === null ? Math.min(1, total / sprintHealth(stage)) : 1,
  }
}
export const baseStages: readonly string[] = [...benchModes, ...sprintModes, ...pressureStages]
export const real = seasonTargets.filter((t) => !pressureStages.some((id) => t.id === id))
export const pilotCount = 2
import { readRegistry, inactive } from './boardRoster'
export function specs() {
  const paused = inactive(readRegistry(process.env.BOARD_CACHE).history)
  // 先固定名册、停用节点和编号。增量任务及分金子进程只生成自己拿到的候选。
  return lineups.flatMap((line, i) =>
    benchGrades.map((grade, g) => {
      let options: Outfit[] | undefined
      return {
        line,
        g,
        index: i * benchGrades.length + g,
        get options() {
          return (options ??= teamOutfits(line, grade))
        },
        paused: paused(line.id, g),
      }
    }),
  )
}
export type Spec = Omit<ReturnType<typeof specs>[number], 'paused'> & { paused?: string[] }
export function loadLog(dir: string, s: Spec): Log {
  const path = join(dir, s.line.id + '-' + s.g + '.json')
  if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf8'))
  return { id: s.line.id, tier: s.g, core: [], ready: {}, nodes: {} }
}
export function storeLog(dir: string, log: Log) {
  mkdirSync(dir, { recursive: true })
  const path = join(dir, log.id + '-' + log.tier + '.json')
  const temp = path + '.' + process.pid + '.tmp'
  writeFileSync(temp, JSON.stringify(log))
  renameSync(temp, path)
}

// 仅缓存不可变的正式输入。一个分金小批次至多 12 套，限制进程内驻留数量；
// 战斗状态、试探属性、欠血、概率、样本和角色贡献计数都不跨场保留。
function prepare(line: Lineup, g: number, roles: Outfit) {
  const enter = prepareParty({ ...line, roles }, benchGrades[g])
  const stages = new Map<
    string,
    { base: ReturnType<typeof enter>; units: ReturnType<typeof resolve>[] }
  >()
  return (stage: string, choice?: string) => {
    const key = stage + '/' + (choice ?? '')
    let entry = stages.get(key)
    if (!entry) {
      const base = enter(stage, choice)
      entry = { base, units: base.team.map(resolve) }
      if (stages.size >= 32) stages.delete(stages.keys().next().value!)
      stages.set(key, entry)
    }
    return entry
  }
}
const prepared = new Map<string, ReturnType<typeof prepare>>()
function setup(l: Lineup, g: number, roles: Outfit, stage: string, choice?: string) {
  const key = JSON.stringify([l.team, l.ex, g, roles])
  let enter = prepared.get(key)
  if (!enter) {
    enter = prepare(l, g, roles)
    if (prepared.size >= 16) prepared.delete(prepared.keys().next().value!)
    prepared.set(key, enter)
  }
  return enter(stage, choice)
}

export type PassiveTrial = {
  choice: Partial<import('../src/engine/warehouse').WarehouseChoice>
  seen: Set<keyof import('../src/engine/warehouse').WarehouseChoice>
  tactic?: import('../src/engine/tactic').Tactic
}
type Inputs = [
  l: Lineup,
  g: number,
  roles: Outfit,
  stage: string,
  sample: number,
  choice?: string,
  optimistic?: boolean,
  rescue?: { carry: string; limit: number },
  boost?: { atkPct: number; spd: number; err: number }[],
  observe?: OrderTrace,
  passive?: PassiveTrial,
]
export function shot(...args: Inputs) {
  return evaluate(undefined, ...args)
}
// 独立复核不走合跑或装配缓存，保留先生成关卡再选择增益的两次配置流程。
export function isolatedShot(...args: Inputs) {
  return evaluate('isolated', ...args)
}
function evaluate(
  prefix: RatingWindow | 'isolated' | undefined,
  ...[l, g, roles, stage, sample, choice, optimistic, rescue, boost, observe, passive]: Inputs
): Shot {
  const entry = prefix === 'isolated' ? undefined : setup(l, g, roles, stage, choice)
  let base = entry?.base ?? buildParty({ ...l, roles }, stage, benchGrades[g])
  if (!entry && choice) base = stageSetup(base, stage, choice)
  // 互斥的装备主属性仅用于预筛，不能同时套用受击引导、概率与欠血补偿。
  if (boost) {
    if (!optimistic || rescue || boost.length !== base.team.length)
      throw Error('主属性试探不得作为真实样本或叠加其他优待')
    base = {
      ...base,
      team: base.team.map((m, i) => ({
        ...m,
        atkPct: m.atkPct + boost[i].atkPct,
        spd: m.spd + boost[i].spd,
        err: m.err + boost[i].err,
      })),
    }
  }
  if (passive) {
    if (boost || rescue || (passive.tactic && !tacticMatches(passive.tactic, base)))
      throw Error('仓库技不能混用额外属性、欠血或不匹配的操作')
    base = warehouseConfig(passive.tactic ? { ...base, tactic: passive.tactic } : base, passive.choice)
  }
  const c = optimistic && !boost ? optimisticConfig(base, rescue) : base
  const units = !entry || boost ? c.team.map(resolve) : entry.units
  const meter = roleStages.has(stage) ? new RoleMeter() : undefined
  if (meter && prefix && prefix !== 'isolated') {
    if (c.strategy !== 'auto' || c.encounter?.waveRule !== 'continuous') prefix.diverged = true
    else meter.ratingWindow = prefix
  }
  const r = run(
    c,
    units,
    optimize(c, units),
    sample,
    false,
    false,
    undefined,
    undefined,
    meter,
    observe,
  )
  if (passive) for (const key of warehouse(c)!.seen) passive.seen.add(key)
  const f = r.combat!
  const time = f.clearAV
  if (!Number.isFinite(r.damage300)) throw Error(l.id + ' ' + stage + ' 伤害异常')
  return {
    sample,
    bestAV: time,
    bestTurn:
      time === null
        ? null
        : c.encounter?.moc
          ? f.spentCycles
          : stage.startsWith('king-') || stage.startsWith('peak-')
            ? kingRounds(time)
            : null,
    damage300: r.damage300,
    score: f.stageScore ?? null,
    intact: f.alive,
    wipe: f.defeat,
    kills: f.kills,
    ...(getStage(stage)?.sprintTarget ? sprintMetrics(stage, r.total, time) : {}),
    ...(meter ? { role: meter.sample(r) } : {}),
    ...(boost && f.bossProgress && f.bossProgress.total > 0
      ? { bossLeft: f.bossProgress.remaining / f.bossProgress.total }
      : {}),
    ...(optimistic && rescue && f.survivalDebt ? { survivalDebt: f.survivalDebt } : {}),
  }
}
// 两靶必须共用相同的校准面板、波次和后备。新增独立场地机制时保守退回逐靶运行。
function sameWindow(a: string, b: string) {
  const left = getStage(a),
    right = getStage(b)
  return (
    left?.ratingTarget &&
    right?.sprintTarget &&
    left.limit === damageWindowAV &&
    right.limit > left.limit &&
    left.neutral &&
    right.neutral &&
    left.calibrated &&
    right.calibrated &&
    left.mode === right.mode &&
    left.level === right.level &&
    left.waves === right.waves &&
    left.reserves === right.reserves &&
    ![left, right].some((s) => s.choices || s.peak || s.season || s.hard || s.bossSlot != null)
  )
}
export function benchPair(l: Lineup, g: number, roles: Outfit, i: number, sample: number) {
  const a = benchModes[i],
    b = sprintModes[i]
  const window: RatingWindow = { diverged: !sameWindow(a, b) }
  const sprint = evaluate(window, l, g, roles, b, sample)
  if (window.diverged || !sprint.role || (sprint.bestAV !== null && inDamageWindow(sprint.bestAV))) {
    return { rating: shot(l, g, roles, a, sample), sprint, reused: false }
  }
  // 未跨过窗口就停机（如团灭）时，速通的末状态正是评分靶的末状态。
  const { intact, wipe, kills } = window.at300 ?? sprint
  const role: RoleSample = [...sprint.role]
  role[9] = null
  const rating: Shot = {
    sample,
    bestAV: null,
    bestTurn: null,
    damage300: sprint.damage300,
    score: null,
    intact,
    wipe,
    kills,
    role,
  }
  return { rating, sprint, reused: true }
}

export function benchRow(s: Spec, k: number, sample: number, previous?: Shot[], refresh?: Set<string>) {
  const roles = s.options[k]
  // 续算只合并本轮都要测的列。runs 继续统计交付的成绩条数，保留原有预算和进度。
  let runs = 0
  const rows: Shot[] = []
  for (const [j, stage] of baseStages.entries()) {
    if (previous?.[j] && !refresh?.has(stage)) {
      rows[j] = previous[j]
      continue
    }
    runs++
    if (rows[j]) continue
    const peer = j + benchModes.length
    if (j < benchModes.length && (!previous?.[peer] || refresh?.has(baseStages[peer]))) {
      const pair = benchPair(s.line, s.g, roles, j, sample)
      rows[j] = pair.rating
      rows[peer] = pair.sprint
    } else rows[j] = shot(s.line, s.g, roles, stage, sample)
  }
  return { rows, runs }
}

function best(target: SeasonTarget, records: Shot[], limit = records.length) {
  if (!records.length) throw Error('本期节点没有可比较的成绩 ' + target.id)
  let winner = records[0]
  for (let i = 1; i < Math.min(limit, records.length); i++)
    if (seasonOrder(target, winner, records[i]) > 0) winner = records[i]
  return winner
}
function pick(target: SeasonTarget, sets: Shot[][]) {
  let index = 0
  let lead: Shot | undefined
  for (let i = 0; i < sets.length; i++) {
    if (!sets[i]?.length) continue
    const row = best(target, sets[i], pilotCount)
    if (!lead || seasonOrder(target, row, lead) < 0) {
      index = i
      lead = row
    }
  }
  return index
}

// 选装和增益固定只看 0、1 号，不让后来补的样本改变初筛入围者。
export function chooseNode(target: SeasonTarget, log: NodeLog) {
  const k = pick(target, log.sets)
  const sets = [log.sets[k], ...log.extras]
  const option = pick(target, sets)
  const records = sets[option]
  return { k, option, records, record: best(target, records) }
}
export function runRound(
  s: Spec,
  log: Log,
  round: number,
  k: number,
  include: Set<string> | undefined = undefined,
  onProbe?: () => void,
) {
  const { line, options, g } = s
  const roles = options[k]
  if (!roles || round >= benchSamples) return 0
  let work = 0
  if (!log.ready[k] && (!include || include.has('bench'))) {
    const records = onProbe ? benchRecords(s, log, round, k) : (log.core[k] ??= [])
    if (records?.length === round) {
      const row = benchRow(s, k, round)
      records.push(row.rows)
      work += row.runs
    }
    if (onProbe && round === pilotCount - 1 && k === options.length - 1) {
      finishScreen(s, log, baseStages, pilotCount, (stage, kit, sample) => {
        work++
        onProbe()
        return shot(line, g, options[kit], stage, sample, undefined, true)
      })
    }
  }
  if ((round >= pilotCount && k !== 0) || (include?.size === 1 && include.has('bench'))) return work
  const now = round === 0 && k === 0 ? publishedTargets() : seasonTargets
  for (const target of real) {
    if ((include && !include.has(target.id)) || s.paused?.includes(target.id)) continue
    // 跨期全量运行时只给即将结束的一期铺一次原配。其余资源留给刚上线的赛期。
    if (target.mode === 'as' && now !== seasonTargets && round === 0 && k === 0) {
      const old = now[seasonTargets.indexOf(target)]
      const previous = (log.nodes[old.id] ??= { sets: [], extras: [] })
      if (!previous.complete && !previous.sets[0]?.length) {
        previous.sets[0] = [shot(line, g, roles, old.id, 0, seasonChoices(old, line)[0])]
        work++
      }
    }
    const node = (log.nodes[target.id] ??= { sets: [], extras: [] })
    if (node.complete) continue
    const choices = seasonChoices(target, line)
    if (round < pilotCount) {
      const records = (node.sets[k] ??= [])
      if (records.length === round) {
        records.push(shot(line, g, roles, target.id, round, choices[0]))
        work++
      }
      if (k === options.length - 1 && round === pilotCount - 1 && choices.length > 1) {
        const winner = pick(target, node.sets)
        for (let c = 1; c < choices.length; c++) {
          const trials = (node.extras[c - 1] ??= [])
          while (trials.length < pilotCount) {
            trials.push(shot(line, g, options[winner], target.id, trials.length, choices[c]))
            work++
          }
        }
      }
    } else if (k === 0) {
      const { k: selected, option, records } = chooseNode(target, node)
      if (records.length === round) {
        records.push(shot(line, g, options[selected], target.id, round, choices[option]))
        work++
      }
      // 分金胜出时原配也会进入配速和操作比较。用同一组首两场确定原配，
      // 仅补齐这套原配的后四场，不借用分金胜者的增益试验。
      if (invested(options[selected])) {
        const base = node.sets.map((set, i) => (invested(options[i]) ? [] : set))
        if (base.some((set) => set?.length)) {
          const index = pick(target, base)
          if (base[index].length === round) {
            base[index].push(shot(line, g, options[index], target.id, round, choices[0]))
            work++
          }
        }
      }
    }
  }
  return work
}
export const roster = lineups.map((l) => l.id)
// 旧速通只统计了前 300 行动值，不能在同一目录混入完整时限的成绩。
// 独立实关和输出靶的战斗版本未变。新版常规榜另含完整时限的速通列。
export const battleSchema = 'board-2-' + version
export const rollSchema = 'board-3-' + version
