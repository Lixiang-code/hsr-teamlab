// 仅手工生成校验材料，使用各档榜单相同的分配与配装入口。
import { coneConflicts, coneOptions } from '../src/engine/coneAllocation'
import { lineupById } from '../src/engine/lineups'
import { character, cones, resolve, version } from '../src/engine/model'
import { newMember } from '../src/engine/relics'
import { optimize, run } from '../src/engine/rotation'
import { benchSeed, buildParty } from '../src/engine/teamBench'

const samples = 20
const modes = ['rating-moc', 'rating-pf']
const labels = new Map(cones.map((c) => [c.id, c.name]))
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length
const round = (x: number) => Math.round(x * 100) / 100
let calls = 0
const teams = ['wolf-aha', 'evan-mc', 'sparxie-spark'].map((key) => {
  const line = lineupById.get(key)!
  const base = line.team.map((id) => newMember(id, '中', line.roles?.[id]))
  const variants = coneOptions(base).map((option) => ({
    grade: '中' as const,
    roles: {
      ...line.roles,
      ...Object.fromEntries(Object.entries(option).map(([id, cone]) => ['@' + id, cone])),
    },
  }))
  const configs = [...variants, { grade: '低' as const, roles: line.roles }]
  return {
    id: key,
    name: line.name,
    party: line.team.map((id) => character(id).name),
    roles: line.roles ?? {},
    results: modes.map((stage) => {
      const trials = configs.map(({ grade, roles }) => {
        const config = buildParty({ ...line, roles }, stage, grade)
        const issues = coneConflicts(config.team)
        if (issues.length) throw Error(issues.join('。'))
        const team = config.team.map(resolve)
        const policy = optimize(config, team)
        const values = Array.from({ length: samples }, (_, i) => run(config, team, policy, i).damage300)
        calls += values.length
        return { grade, cones: team.map(({ cone, rank }) => labels.get(cone) + ' S' + rank), values }
      })
      const baseline = trials[0].values
      return {
        stage,
        choices: trials.map(({ grade, cones, values }) => {
          const diff = values.map((v, i) => v - baseline[i])
          const delta = mean(diff)
          const error = Math.sqrt(
            diff.reduce((s, v) => s + (v - delta) ** 2, 0) / (samples * (samples - 1)),
          )
          const pct = 100 / mean(baseline)
          return {
            grade,
            cones,
            damage300: Math.round(mean(values)),
            changePct: round(pct * delta),
            pairedStdErrorPct: round(pct * error),
          }
        }),
      }
    }),
  }
})
console.log(JSON.stringify({ version, seed: benchSeed, samples, calls, teams }, null, 2))
