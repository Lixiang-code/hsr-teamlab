// 分片只写逐套配装的原始统计，不在分片内部算分或合并档位。
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs'
import { createHash } from 'node:crypto'
import type { Lineup } from '../src/engine/lineups'
import { teamOutfits, type Outfit } from '../src/engine/benchKits'
import {
  benchSamples,
  benchSeed,
  sprintModes,
  pressureStages,
  type Trial,
  benchGrades,
  benchModes,
  buildParty,
} from '../src/engine/teamBench'
import { run, optimize } from '../src/engine/rotation'
import { version, resolve, type Config } from '../src/engine/model'
import assert from 'node:assert/strict'

import type { KitResult as OutfitResult } from '../src/engine/benchWinners'
import type { SeasonTrial } from '../src/engine/seasonRanking'
import { sprintMetrics, type Shot } from './boardRound'
import { sprintTrial } from './boardAggregate'
export function tasks(l: Lineup) {
  return benchGrades.flatMap((grade, g) =>
    teamOutfits(l, grade).map((roles, k) => ({ l, g, roles, k })),
  )
}
type Task = ReturnType<typeof tasks>[number]
export function inputs({ l, g, roles }: Task) {
  const lineup = { ...l, roles }
  const config = (stage: string) => buildParty(lineup, stage, benchGrades[g])
  return {
    damage: benchModes.map(config),
    sprint: sprintModes.map(config),
    pressure: pressureStages.map(config),
  }
}
export function race(c: Config, official = false): Trial & { trials?: SeasonTrial[] } {
  const t = c.team.map(resolve),
    p = optimize(c, t)
  if (!official) {
    const stage = c.encounter?.challenge
    assert.ok(stage)
    const records = Array.from({ length: benchSamples }, (_, sample): Shot => {
      const r = run(c, t, p, sample, false)
      const fight = r.combat!
      return {
        sample,
        bestAV: fight.clearAV,
        bestTurn: null,
        score: null,
        intact: fight.alive,
        wipe: fight.defeat,
        kills: fight.kills,
        damage300: r.damage300,
        ...sprintMetrics(stage, r.total, fight.clearAV),
      }
    })
    return sprintTrial(records)
  }
  const times: number[] = []
  const trials: SeasonTrial[] = []
  let bestTurn = Infinity,
    turnAV = Infinity,
    turnSample = -1,
    bestDamage = 0,
    damageSample = 0
  let damage300 = 0,
    cycles = 0,
    flawless = 0,
    wipe = 0,
    zero = 0
  for (let j = 0; j < benchSamples; j++) {
    const r = run(c, t, p, j, false),
      fight = r.combat!
    // 只有混沌上下半需要把逐场记录交给后续独立运行的赛期制表。
    trials.push([
      fight.stageScore ?? null,
      fight.clearAV === null ? null : fight.spentCycles,
      fight.clearAV,
      fight.alive ? 1 : 0,
    ])
    damage300 += r.damage300
    if (r.damage300 > bestDamage) {
      bestDamage = r.damage300
      damageSample = j
    }
    if (
      fight.clearAV !== null &&
      (fight.spentCycles < bestTurn || (fight.spentCycles === bestTurn && fight.clearAV < turnAV))
    ) {
      bestTurn = fight.spentCycles
      turnAV = fight.clearAV
      turnSample = j
    }
    if (fight.clearAV !== null) {
      cycles += fight.spentCycles ?? 0
      times.push(fight.clearAV)
      if (fight.spentCycles === 0) zero++
      if (fight.alive) flawless++
    } else if (fight.defeat) wipe++
  }
  return {
    bestTurn: times.length ? bestTurn : null,
    turnAV: times.length ? turnAV : null,
    sample: times.length ? turnSample : damageSample,
    bestDamage,
    damage300: damage300 / benchSamples,
    meanCycles: times.length ? cycles / times.length : null,
    trials,
    clear: times.length,
    flawless,
    wipe,
    zero,
    meanAV: times.length ? times.reduce((s, x) => s + x, 0) / times.length : null,
    bestAV: times.length ? Math.min(...times) : null,
  }
}
function runAll(
  { damage: groups, sprint, pressure }: ReturnType<typeof inputs>,
  roles: Outfit,
): OutfitResult {
  const modes = groups.map((c, i) => {
    const t = c.team.map(resolve),
      p = optimize(c, t)
    const damage: number[] = []
    let alive = 0,
      kills = 0
    for (let j = 0; j < benchSamples; j++) {
      const r = run(c, t, p, j, false)
      assert.ok(Number.isFinite(r.damage300))
      assert.equal(r.total, r.damage300)
      assert.equal(r.combat?.clearAV, null)
      kills += r.combat!.kills
      damage.push(r.damage300)
      alive += Number(r.combat?.alive)
    }
    return {
      front: damage.reduce((a, b) => a + b, 0) / benchSamples,
      low: Math.min(...damage),
      high: Math.max(...damage),
      kills: kills / benchSamples,
      alive,
      sprint: race(sprint[i]),
    }
  })
  return { roles, modes, pressure: pressure.map((c) => race(c, true)) }
}

const cache = process.env.TEAM_CACHE
if (cache) mkdirSync(cache, { recursive: true })
export function evaluate(task: Task) {
  const { l, g, k, roles } = task
  const configs = inputs(task)
  if (!cache) return runAll(configs, roles)
  const path = cache + '/' + l.id + '-' + g + '-' + k + '.json'
  const fingerprint = createHash('sha256')
    .update(JSON.stringify(['outfit-2', version, benchSamples, benchSeed, configs, roles]))
    .digest('hex')
  if (existsSync(path)) {
    const data = JSON.parse(readFileSync(path, 'utf8'))
    if (data.fingerprint === fingerprint) return data.result as OutfitResult
  }
  if (process.env.TEAM_REQUIRE_CACHE) throw Error('缺少本轮有效统计 ' + path)
  const result = runAll(configs, roles)
  const tmp = path + '.' + process.pid + '.tmp'
  writeFileSync(tmp, JSON.stringify({ fingerprint, result }))
  renameSync(tmp, path)
  return result
}
