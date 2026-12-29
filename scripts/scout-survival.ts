// 三种乐观假设使用同号样本，换装判断另取一对独立、同号的真实样本。
import { renameSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'
import { builtInLineups } from '../src/engine/lineups'
import { seasonChoices } from '../src/engine/seasonTargets'
import { meets } from '../src/engine/seasonLife'
import { version } from '../src/engine/model'
import { teamOutfits } from '../src/engine/benchKits'
import { benchGrades, benchSeed } from '../src/engine/teamBench'
import { survivalLabel } from '../src/engine/survivalGear'
import { getTarget, initialVariants, pilotSample, realSample } from './scoutSearch'
import { checkSurvival } from './scoutRescue'

const teams = [
  'rush-voyage-double',
  'rush-luna-astra',
  'rush-phainon-sunday',
  'rush-voyage-mem',
  'rush-luna-welt',
  'rush-phainon-spark',
]
const nodes = ['as-3023-4-2', 'hall-1037-upper', 'king-48-normal', 'hall-1037-lower', 'pf-2028-4-upper']

export function survivalStudy(
  budget: number,
  seed: number,
  tier: number,
  selected: string[],
  scenes: string[],
) {
  if (
    !Number.isSafeInteger(budget) ||
    budget < 3 ||
    budget > 2000 ||
    !Number.isSafeInteger(seed) ||
    seed < 0 ||
    seed > 499 ||
    !benchGrades[tier]
  )
    throw Error('诊断场次 3 至 2000，起点 0 至 499，需指定有效档位')
  const lines = selected.map((id) => {
    const l = builtInLineups.find((x) => x.id === id && x.style === 'rush')
    if (!l) throw Error('需要指定已登记的三拐一阵容 ' + id)
    return { line: l, options: initialVariants(l, tier, teamOutfits(l, benchGrades[tier])) }
  })
  const stats = {
    runs: 0,
    optimistic: 0,
    real: 0,
    checked: 0,
    exceeded: 0,
    confirmed: 0,
    swaps: 0,
    ordinaryPass: 0,
    guidedPass: 0,
    debtPass: 0,
    gaps: 0,
    pending: 0,
  }
  const rows = []
  const survival = []
  const start = performance.now()
  const targets = scenes.map(getTarget)
  outer: for (let i = 0; i < Math.max(...lines.map((x) => x.options.length)); i++) {
    for (const target of targets)
      for (const { line, options } of lines) {
        if (!options[i]) continue
        if (stats.runs + 3 > budget) break outer
        const choice = seasonChoices(target, line)[0]
        const result = checkSurvival([{ line, roles: options[i], choice }], {
          target,
          tier,
          budget: budget - stats.runs,
          pilot: pilotSample + seed,
          real: realSample,
          top: 1,
          diagnostic: true,
        })
        const row = result.cases[0]
        const s = result.stats
        for (const k of [
          'runs',
          'optimistic',
          'real',
          'checked',
          'exceeded',
          'confirmed',
          'swaps',
          'pending',
        ] as const)
          stats[k] += s[k]
        const ordinary = meets(target, row.ordinary)
        const guided = meets(target, row.guided!)
        const debt = meets(target, row.debt!) && !row.debt!.survivalDebt?.exceeded
        stats.ordinaryPass += Number(ordinary)
        stats.guidedPass += Number(guided)
        stats.debtPass += Number(debt)
        stats.gaps += Number((row.debt?.survivalDebt?.peak ?? 0) > 0)
        rows.push({
          node: target.id,
          id: line.id,
          roles: row.roles,
          choice,
          ordinary: row.ordinary,
          guided: row.guided,
          debt: row.debt,
          decision: row.decision,
          baseline: row.baseline,
          kits: row.kits.map((k) => ({
            label: survivalLabel(k.roles.$survival),
            gain: k.gain,
            attackLoss: k.attackLoss,
            pieces: k.pieces,
            trials: k.trials,
          })),
        })
        for (const verified of result.survival) survival.push({ node: target.id, tier, ...verified })
        if (s.pending) break outer
      }
  }
  return {
    version,
    battleSeed: benchSeed,
    pilot: pilotSample + seed,
    realSamples: [realSample, realSample + 1],
    tier,
    budget,
    selected,
    scenes,
    stats,
    ms: Math.round(performance.now() - start),
    rows,
    survival,
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { values: v } = parseArgs({
    options: {
      budget: { type: 'string' },
      seed: { type: 'string' },
      tier: { type: 'string' },
      teams: { type: 'string' },
      nodes: { type: 'string' },
      out: { type: 'string' },
    },
  })
  const report = survivalStudy(
    Number(v.budget ?? 180),
    Number(v.seed ?? 0),
    Number(v.tier ?? 1),
    v.teams?.split(',') ?? teams,
    v.nodes?.split(',') ?? nodes,
  )
  const payload = JSON.stringify(report, null, 2) + '\n'
  if (v.out) {
    mkdirSync(dirname(v.out), { recursive: true })
    const temp = v.out + '.' + process.pid + '.tmp'
    writeFileSync(temp, payload)
    renameSync(temp, v.out)
  } else process.stdout.write(payload)
}
