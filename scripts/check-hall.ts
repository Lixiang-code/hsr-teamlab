// 基于真实敌方阵容运行的程序对账。两次运行使用同一决策与随机编号，不能据此推断游戏还原率。
import assert from 'node:assert/strict'
import { pointLimit } from '../src/engine/capacity'
import { mocSeasons, moc2Seasons, moc3Seasons, moc4Seasons } from '../src/engine/moc'
import { penaconyExample, amphoreusExample, planarcadiaExample } from '../src/engine/mocTeams'
import { hallExample, stageConfig } from '../src/engine/hall'
import { configSchema, resolve, type Config } from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { enemyPreset } from '../src/engine/enemyCatalog'
import { bossIds, bossCatalog } from '../src/engine/bossCatalog'
const teams = hallExample()
const penaconyTeams = penaconyExample()
const amphoreusTeams = amphoreusExample()
const planarcadiaTeams = planarcadiaExample()
const stat = {
  seasons: 0,
  floors: 0,
  sides: 0,
  extraGroupRuns: 0,
  waves: 0,
  positions: 0,
  events: 0,
  phases: 0,
  bosses: 0,
  clears: 0,
  penaconySides: 0,
  penaconyWaves: 0,
  penaconyPositions: 0,
  penaconyTeamChecks: 0,
  amphoreusSides: 0,
  amphoreusWaves: 0,
  amphoreusPositions: 0,
  amphoreusTeamChecks: 0,
  planarcadiaSides: 0,
  planarcadiaWaves: 0,
  planarcadiaPositions: 0,
  planarcadiaTeamChecks: 0,
  starwardSides: 0,
  starwardWaves: 0,
  starwardPositions: 0,
}
function near(a: number, b: number) {
  assert.ok(Number.isFinite(a) && Math.abs(a - b) < 1e-4, a + ' / ' + b)
}
function check(input: Config, sample: number) {
  const c = configSchema.parse(input),
    units = c.team.map(resolve)
  const p = candidates(units, false)[0]
  const a = run(c, units, p, sample, true),
    b = run(c, units, p, sample, false)
  assert.deepEqual({ ...a, events: [], timeline: [] }, b)
  const v = a.combat!
  near(v.direct + v.dot + v.follow + v.breakDamage + v.chain + v.turbulence, a.total)
  near(a.units.reduce((s, x) => s + x.damage, 0) + v.chain + v.turbulence, a.total)
  assert.ok(v.spentCycles >= 0 && v.spentCycles <= c.cycles)
  assert.equal(v.clearAV !== null, !v.defeat && v.remainingHP < 1e-6)
  near(
    a.total,
    v.waves!.reduce((n, x) => n + x.damage, 0),
  )
  assert.equal(a.timeline[0].kind, 'start')
  assert.equal(a.timeline.at(-1)?.kind, 'end')
  assert.deepEqual(
    a.timeline.flatMap((w) => w.stages.flatMap((t) => (t.event == null ? [] : [t.event]))),
    a.events.map((_, k) => k),
  )
  let sum = 0,
    last = 0
  for (const e of a.events) {
    assert.ok(e.av >= last - 1e-7)
    last = e.av
    assert.ok(Number.isFinite(e.damage) && e.damage >= 0 && e.sp >= 0 && e.sp <= pointLimit(c.team))
    near((sum += e.damage), e.total)
    assert.ok(e.frame!.hp.every((hp, i) => hp >= 0 && hp <= e.frame!.maxHP[i] + 1e-6))
    assert.ok(
      e.frame!.enemies!.every(
        (x) =>
          x.hp >= 0 &&
          x.hp <= x.maxHP + 0.000001 &&
          x.toughness >= 0 &&
          x.toughness <= x.maxToughness + 0.000001,
      ),
    )
    if (e.action === '首领转阶段') assert.ok(e.frame!.phase! >= 2 && e.frame!.enemyHP > 0)
  }
  near(sum, a.total)
  stat.events += a.events.length
  stat.phases += v.phases?.length ?? 0
  stat.clears += Number(v.clearAV != null)
  return v
}
for (const m of mocSeasons) {
  stat.seasons++
  for (const f of m.floors) {
    stat.floors++
    // 星启第三队独立计数，避免把普通双队重算一遍。
    if (f.third) {
      const cfg = stageConfig(teams.upper, 'third', { season: m.id, floor: f.floor })
      stat.starwardSides++
      stat.starwardWaves += f.third.length
      stat.starwardPositions += f.third.flat().length
      check(cfg, 2000 + stat.starwardSides)
      check(
        stageConfig(planarcadiaTeams.third, 'third', { season: m.id, floor: f.floor }),
        2000 + stat.starwardSides,
      )
      stat.planarcadiaTeamChecks++
    }
    for (const side of ['upper', 'lower'] as const) {
      const cfg = stageConfig(teams[side], side, { season: m.id, floor: f.floor })
      stat.sides++
      stat.waves += f[side].length
      stat.positions += f[side].flat().length
      try {
        check(cfg, stat.sides)
        if (moc4Seasons.includes(m)) {
          stat.planarcadiaSides++
          stat.planarcadiaWaves += f[side].length
          stat.planarcadiaPositions += f[side].flat().length
          if (f.floor === 12) {
            check(
              stageConfig(planarcadiaTeams[side], side, { season: m.id, floor: f.floor }),
              stat.sides,
            )
            stat.planarcadiaTeamChecks++
          }
        }
        if (moc3Seasons.includes(m)) {
          stat.amphoreusSides++
          stat.amphoreusWaves += f[side].length
          stat.amphoreusPositions += f[side].flat().length
          if (f.floor === 12) {
            check(stageConfig(amphoreusTeams[side], side, { season: m.id, floor: f.floor }), stat.sides)
            stat.amphoreusTeamChecks++
          }
        }
        if (moc2Seasons.includes(m)) {
          stat.penaconySides++
          stat.penaconyWaves += f[side].length
          stat.penaconyPositions += f[side].flat().length
          if (f.floor === 12) {
            check(stageConfig(penaconyTeams[side], side, { season: m.id, floor: f.floor }), stat.sides)
            stat.penaconyTeamChecks++
          }
        }
        if (f.groupStarts?.[0].length === 2) {
          cfg.encounter!.moc!.separate = true
          check(cfg, stat.sides)
          stat.extraGroupRuns++
        }
      } catch (e) {
        console.error('关卡失败', m.number, f.floor, side)
        throw e
      }
    }
  }
}
assert.deepEqual(
  [stat.penaconySides, stat.penaconyWaves, stat.penaconyPositions, stat.penaconyTeamChecks],
  [240, 480, 1198, 20],
)
assert.deepEqual(
  [stat.amphoreusSides, stat.amphoreusWaves, stat.amphoreusPositions, stat.amphoreusTeamChecks],
  [216, 430, 946, 18],
)
assert.deepEqual(
  [stat.planarcadiaSides, stat.planarcadiaWaves, stat.planarcadiaPositions, stat.planarcadiaTeamChecks],
  [192, 384, 843, 21],
)
assert.deepEqual([stat.starwardSides, stat.starwardWaves, stat.starwardPositions], [5, 10, 16])
for (const id of bossIds) {
  const c = structuredClone(teams.lower)
  c.cycles = 10
  c.enemyLevel = 80
  c.encounter!.waves = [[{ ...enemyPreset(id, 80), hp: 25000 }]]
  c.team.forEach((x) => {
    x.atk = 6500
    x.hp = 9000
    x.crit = 100
    x.cd = 250
    x.eidolon = 6
  })
  const r = check(c, 1000 + stat.bosses)
  assert.equal(r.phases?.length ?? 0, bossCatalog[id].phases - 1, id)
  stat.bosses++
}
console.log(JSON.stringify(stat, null, 2))
