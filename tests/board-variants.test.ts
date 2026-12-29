import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lineupById } from '../src/engine/lineups'
import { benchSamples, outputMark } from '../src/engine/teamBench'
import { seasonTargets, seasonChoices } from '../src/engine/seasonTargets'
import type { SeasonRow } from '../src/engine/seasonRanking'
import { teamOutfits, invested } from '../src/engine/benchKits'
import { pairSeason, originalSource, splitKits, variantMarks } from '../scripts/boardVariants'
import { mergeBudgetResults } from '../scripts/board-budget'
import { baseStages, rollSchema, storeLog, type Spec, type Log, type Shot } from '../scripts/boardRound'
import { coreResult } from '../scripts/boardAggregate'

const line = lineupById.get('wolf-aha')!
const all = teamOutfits(line, '高')
const gold = all.filter(invested)
const s: Spec = { line, g: 1, index: 1, options: [all[0], all[1], gold[0], gold[1]] }
const target = seasonTargets.find((t) => t.mode === 'as')!
const shot = (sample: number, score: number): Shot => ({
  sample,
  score,
  bestAV: 4000 - score,
  bestTurn: null,
  damage300: score,
  intact: true,
  kills: 1,
  wipe: false,
})
const row = (k: number, score: number): SeasonRow => ({
  id: line.id,
  roles: s.options[k],
  candidates: s.options.length,
  clear: benchSamples,
  zero: 0,
  flawless: benchSamples,
  ...shot(0, score),
  choice: seasonChoices(target, line)[0],
})
const empty = (): Log => ({ id: line.id, tier: 1, core: [], ready: {}, nodes: {} })

test('两类十靶成绩各自取胜，跳过未测的配装仍可按全局编号回载，沿用固定标尺', () => {
  const log = empty()
  const indices = [0, 2, 3]
  for (const k of indices) {
    log.core[k] = [
      baseStages.map((_, j) => ({
        ...shot(0, 3700 + k),
        damage300: j === 0 && k === 2 ? 900 : 500 + k,
        bestTurn: j >= 8 ? 0 : null,
      })),
    ]
  }
  const records = indices.map((k) => coreResult(s, log, k)!)
  for (const g of [0, 1, 3]) {
    const grouped = splitKits({ ...s, g }, records, indices)!
    assert.deepEqual(grouped.base.picks, Array(10).fill(0))
    assert.deepEqual(grouped.gold.picks, [2, 3, 3, 3, 3, 3, 3, 3, 3, 3])
    const marks = variantMarks(grouped, [550, 550, 550, 550], true)
    assert.equal(marks.base.mark.candidates, 2)
    assert.equal(marks.base.mark.tested, 1)
    assert.equal(marks.base.mark.marks[0], Math.round(outputMark(500, 550)))
    assert.equal(marks.gold.mark.marks[0], Math.round(outputMark(900, 550)))
    assert.equal(marks.gold.mark.modes[0].sprint.bestAV, 297)
    const pair = pairSeason({ ...s, g }, log, grouped)(seasonTargets[0], row(3, 3703), 0)
    assert.equal(pair.paired?.roles, s.options[0])
    assert.equal(pair.paired?.bestAV, 300)
    assert.equal(pair.paired?.trials?.length, 1)
  }
  assert.equal(splitKits({ ...s, g: 2 }, records, indices), undefined)
  assert.equal(splitKits(s, [records[0]], [0]), undefined)
})
test('分金连续两批换冠军仍保留第一次的原配，不能把库存替补、乐观预测或上个分金冠军当作原配', () => {
  const base = { ...row(0, 3500), optimistic: row(0, 3800), alternatives: [row(1, 3400)] }
  const first = mergeBudgetResults(target, s, base, row(2, 3600))
  const winner = mergeBudgetResults(target, s, first, row(3, 3700))
  assert.equal(winner.variant, 'gold')
  assert.equal(winner.score, 3700)
  assert.equal(winner.paired?.score, 3500)
  assert.equal(winner.paired?.variant, 'base')
  assert.equal(winner.paired?.alternatives, undefined)
  assert.equal(winner.paired?.paired, undefined)
  assert.equal(winner.paired?.optimistic, undefined)
  assert.equal(mergeBudgetResults(target, s, base, row(3, 3500)).paired, undefined)
  assert.equal(mergeBudgetResults(target, s, base, row(3, 3450)).roles, s.options[0])
})
test('未压缩的全量日志只取原配自己的实测，不能借用分金变体的增益或补齐样本', () => {
  const log = empty()
  log.nodes[target.id] = {
    sets: [3500, 3600, 3700, 3750].map((score) => [shot(0, score), shot(1, score - 1)]),
    extras: [[shot(0, 3999), shot(1, 3998)]],
  }
  const pair = pairSeason(s, log)(target, row(3, 3999), -1)
  assert.equal(pair.paired?.score, 3600)
  assert.equal(pair.paired?.roles, s.options[1])
  assert.equal(pair.paired?.samples, 2)
  assert.equal(pair.paired?.choice, seasonChoices(target, line)[0])
})
test('旧分金日志只接受同版本同批次的已完成基线，跨版本和离线数据不可投放', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'board-base-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dir = join(root, 'live'),
    source = join(root, 'source')
  mkdirSync(dir)
  mkdirSync(source)
  const write = (schema: string) =>
    writeFileSync(join(source, 'status.json'), JSON.stringify({ schema, jobId: 'a', state: 'done' }))
  write('old')
  assert.throws(() => originalSource(dir, 'a', source))
  write(rollSchema)
  assert.throws(() => originalSource(dir, 'b', source))
  const archive = empty()
  archive.core = [[], []]
  archive.nodes[target.id] = { complete: row(1, 3620), sets: [], extras: [] }
  storeLog(source, archive)
  const log = empty()
  log.nodes[target.id] = { complete: row(2, 3650), sets: [], extras: [] }
  const pair = pairSeason(s, log, undefined, originalSource(dir, 'a', source))(target, row(2, 3650), -1)
  assert.equal(pair.paired?.score, 3620)
  assert.equal(pair.paired?.roles['#1506'], undefined)
  writeFileSync(join(source, 'offline.json'), '{}')
  assert.throws(() => originalSource(dir, 'a', source))
})
