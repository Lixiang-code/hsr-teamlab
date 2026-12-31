// 离线对照。只用预设原配和同号样本，不写入榜单、名册和个人 BOX。
import { builtInLineups } from '../src/engine/lineups'
import { prepareParty, benchSamples, benchGrades } from '../src/engine/teamBench'
import { seasonChoices, seasonTargets } from '../src/engine/seasonTargets'
import { character, resolve } from '../src/engine/model'
import { optimize, run } from '../src/engine/rotation'
import { oceanTeams } from './oceanTeams'
import { propose } from './scoutGroups'
import { seasonOrder } from '../src/engine/seasonRanking'

const trials = oceanTeams.map(propose)
const lines = [...trials, ...builtInLineups.filter((l) => l.team.includes('1410'))]
const [tier = '中', mode, variant = 'base', check = '0', ...ids] = process.argv.slice(2)
const grade = benchGrades.find((g) => g === tier)
const holdout = Number(check)
if (
  !grade ||
  !Number.isSafeInteger(holdout) ||
  holdout < 0 ||
  ids.some((k) => !lines.some((l) => l.id === k)) ||
  (mode && !seasonTargets.some((t) => t.mode === mode)) ||
  !['base', 'energy', 'perHit'].includes(variant)
)
  throw Error('用法：档位 [moc|as|pf|king] [base|energy|perHit] [复测场数] [队伍编号…]')
for (const line of lines) {
  if (ids.length && !ids.includes(line.id)) continue
  const trial = trials.includes(line)
  if (!trial && variant === 'perHit') continue
  const enter = prepareParty(
    variant === 'energy' ? { ...line, roles: { ...line.roles, 1410: 'energy' } } : line,
    grade,
  )
  for (const target of seasonTargets.filter((t) => !mode || t.mode === mode)) {
    const choices = seasonChoices(target, line)
    function simulate(choice: string | undefined, from: number, count: number) {
      const c = enter(target.id, choice)
      if (variant === 'perHit') c.encounter!.rules = { ...c.encounter!.rules, oceanPerHit: true }
      const units = c.team.map(resolve)
      const policy = optimize(c, units)
      const shots = Array.from({ length: count }, (_, j) => {
        const sample = from + j
        const r = run(c, units, policy, sample)
        const f = r.combat!
        return {
          sample,
          bestAV: f.clearAV,
          bestTurn: f.clearAV === null ? null : f.spentCycles,
          score: f.stageScore ?? null,
          damage300: r.damage300,
        }
      })
      const best = [...shots].sort((a, b) => seasonOrder(target, a, b))[0]
      return { choice, best, shots, clear: shots.filter((s) => s.bestAV !== null).length }
    }
    const rows = choices.map((choice) => simulate(choice, 0, benchSamples))
    const selected = [...rows].sort((a, b) => seasonOrder(target, a.best, b.best))[0]
    const checkShots = holdout ? simulate(selected.choice, benchSamples, holdout).shots : undefined
    console.log(
      JSON.stringify({
        grade,
        trial,
        variant,
        id: line.id,
        team: line.team.map((id) => character(id).name),
        node: target.id,
        choices: choices.length,
        ...selected,
        checkShots,
      }),
    )
  }
}
