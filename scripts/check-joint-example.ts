// 复现 README 的全 E1 示例。计时只约束搜索，后面的独立复核会显式再跑四组各 128 场。
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { stats } from '../src/engine/analysis'
import { searchJoint } from '../src/engine/joint'
import { jointRanks, jointConfig, stateOf } from '../src/engine/jointRanking'
import { type JointRequest } from '../src/engine/poolInvestment'
import { resolve } from '../src/engine/model'
import { optimize, run } from '../src/engine/rotation'

const request: JointRequest = JSON.parse(
  readFileSync(new URL('../examples/joint-e1.json', import.meta.url), 'utf8'),
)
assert.equal(request.members.length, 6)
assert.ok(request.members.every((m) => m.eidolon === 1 && m.rank === 1))
const report = await searchJoint(request, { seconds: 2 })
const ranked = jointRanks(report, request.goal)
const selected = [ranked.zero, ranked.boards[1][0], ranked.boards[2][0], ranked.boards[2][1]]
const start = Math.max(2, report.samples)
const checks = selected.map((p) => {
  const config = jointConfig(report, p)
  const team = config.team.map(resolve)
  const policy = optimize(config, team)
  const damage = (i: number) => run(config, team, policy, i).damage300
  const series = Array.from({ length: 128 }, (_, i) => damage(start + i))
  return {
    cost: p.cost,
    members: team.map((m) => ({ id: m.id, name: m.c.name, e: m.eidolon ?? 0, cone: m.cone, s: m.rank })),
    searchMean: stateOf(report,p).stats.damage300,
    confirmation: stats(series),
  }
})
console.log(JSON.stringify({
  version: report.version,
  seed: request.input.seed,
  target: request.input.encounter?.challenge,
  teams: report.teams.length,
  allocations: report.allocations,
  configurations: report.configurations,
  samplesEach: report.samples,
  confirmationStart: start,
  checks,
}, null, 2))
