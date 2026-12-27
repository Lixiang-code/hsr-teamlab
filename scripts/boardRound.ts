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
} from '../src/engine/teamBench'
import { teamOutfits, type Outfit } from '../src/engine/benchKits'
import type { KitResult } from '../src/engine/benchWinners'
import {
  publishedTargets,
  seasonChoices,
  seasonTargets,
  type SeasonTarget,
} from '../src/engine/seasonTargets'
import { seasonOrder, type SeasonRow, type StageRecord } from '../src/engine/seasonRanking'
import { version, resolve } from '../src/engine/model'
import { kingRounds } from '../src/engine/challengeKing'
import { stageSetup } from '../src/engine/stageSetup'
import { optimize, run } from '../src/engine/rotation'

export type Shot = StageRecord & { intact: boolean; wipe: boolean; kills: number }
export type NodeLog = { sets: Shot[][]; extras: Shot[][]; complete?: SeasonRow }
export type Log = {
  id: string
  tier: number
  core: Shot[][][]
  ready: Record<string, KitResult>
  nodes: Record<string, NodeLog>
}
export const baseStages: readonly string[] = [...benchModes, ...sprintModes, ...pressureStages]
export const real = seasonTargets.filter((t) => !pressureStages.some((id) => t.id === id))
export const pilotCount = 2
export function specs() {
  return benchGrades
    .flatMap((grade, g) =>
      lineups.map((line, i) => ({
        line,
        g,
        index: i * benchGrades.length + g,
        options: teamOutfits(line, grade),
      })),
    )
    .sort((a, b) => a.index - b.index)
}
export type Spec = ReturnType<typeof specs>[number]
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

export function shot(
  l: Lineup,
  g: number,
  roles: Outfit,
  stage: string,
  sample: number,
  choice?: string,
): Shot {
  const raw = buildParty({ ...l, roles }, stage, benchGrades[g])
  const c = choice ? stageSetup(raw, stage, choice) : raw
  const units = c.team.map(resolve)
  const r = run(c, units, optimize(c, units), sample, false)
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
  }
}
function best(target: SeasonTarget, records: Shot[]) {
  return records.reduce((a, b) => (seasonOrder(target, a, b) <= 0 ? a : b))
}
function pick(target: SeasonTarget, sets: Shot[][]) {
  let index = 0
  for (let i = 1; i < sets.length; i++) {
    if (sets[i]?.length && seasonOrder(target, best(target, sets[i]), best(target, sets[index])) < 0)
      index = i
  }
  return index
}

// 选装和增益固定只看 0、1 号，不让后来补的样本改变初筛入围者。
export function chooseNode(target: SeasonTarget, log: NodeLog) {
  const k = pick(
    target,
    log.sets.map((s) => s?.slice(0, pilotCount)),
  )
  const sets = [log.sets[k], ...log.extras]
  const option = pick(
    target,
    sets.map((s) => s?.slice(0, pilotCount)),
  )
  const records = sets[option]
  return { k, option, records, record: best(target, records) }
}
export function runRound(
  s: Spec,
  log: Log,
  round: number,
  k: number,
  include: Set<string> | undefined = undefined,
) {
  const { line, options, g } = s
  const roles = options[k]
  if (!roles || round >= benchSamples) return 0
  let work = 0
  if (!log.ready[k] && (!include || include.has('bench'))) {
    const records = (log.core[k] ??= [])
    if (records.length === round) {
      records.push(baseStages.map((stage) => shot(line, g, roles, stage, round)))
      work += baseStages.length
    }
  }
  const now = publishedTargets()
  for (const target of real) {
    if (include && !include.has(target.id)) continue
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
        const winner = chooseNode(target, node).k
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
    }
  }
  return work
}
export const roster = lineups.map((l) => l.id)
export const rollSchema = 'board-1-' + version
