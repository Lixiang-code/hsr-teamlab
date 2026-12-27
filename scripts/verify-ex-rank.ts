// 单独复核三种环境中的翔鹰与死水。保留全部同号样本，避免只比较通关的场次。
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import type { Evidence } from '../src/engine/evidence'
import { version, resolve, configSchema, type Config } from '../src/engine/model'
import { optimize, run } from '../src/engine/rotation'
import { stats } from '../src/engine/analysis'
const snapshot: Evidence = JSON.parse(
  readFileSync(new URL('../public/evidence.json', import.meta.url), 'utf8'),
)
assert.equal(snapshot.version, version)
const seed = 482027
const count = 16
function side(input: Config) {
  const c = configSchema.parse({ ...input, seed, samples: count })
  const units = c.team.map(resolve)
  const policy = optimize(c, units)
  const samples = Array.from({ length: count }, (_, i) => {
    const r = run(c, units, policy, i, true)
    return {
      i,
      damage300: r.damage300,
      score: r.combat!.stageScore ?? null,
      clearAV: r.combat!.clearAV,
      alive: !!r.combat!.alive,
      ultimates: r.units[0].ults,
      extra: r.events.filter((x) => x.exRank === 'crimson').length,
    }
  })
  const mean = (fn: (v: (typeof samples)[number]) => number) => stats(samples.map(fn)).mean
  return {
    damage300: mean((x) => x.damage300),
    score: samples[0].score === null ? null : mean((x) => x.score!),
    cleared: samples.filter((x) => x.clearAV !== null).length,
    alive: samples.filter((x) => x.alive).length,
    ults: mean((x) => x.ultimates),
    extra: mean((x) => x.extra),
    samples,
  }
}
const rows = snapshot.rows
  .filter((r) => r.decision === 'ex-eagle')
  .map((r) => {
    const a = side(r.config),
      b = side(r.baseline)
    const score =
      a.score === null ? null : stats(a.samples.map((v, i) => v.score! - b.samples[i].score!))
    const diffs = stats(a.samples.map((v, i) => v.damage300 - b.samples[i].damage300))
    return {
      key: r.key,
      stage: r.stage,
      delta300: (100 * diffs.mean) / b.damage300,
      margin300: (100 * 2.13145 * diffs.sd) / Math.sqrt(count) / b.damage300,
      scoreDiff: score?.mean ?? null,
      scoreMargin: score ? (2.13145 * score.sd) / Math.sqrt(count) : null,
      labels: [r.a.label, r.b.label],
      a,
      b,
    }
  })
assert.equal(rows.length, 3)
console.log(JSON.stringify({ version, seed, count, rows }, null, 2))
