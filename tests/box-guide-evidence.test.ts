import assert from 'node:assert/strict'
import { test } from 'node:test'
import { guideSources } from '../src/engine/boxGuide'
import { guideEvidence, trialStatus } from '../src/engine/boxGuideEvidence'
import { lineupById } from '../src/engine/lineups'
import { version } from '../src/engine/model'
import { createBox, setHero } from '../src/engine/personalBox'
import type { SeasonRow, SeasonSnapshot } from '../src/engine/seasonRanking'
import { seasonTargets } from '../src/engine/seasonTargets'

const line = lineupById.get('wolf-aha')!
const target = seasonTargets.find((t) => t.mode === 'as')!
const box = line.team.reduce((b, id) => setHero(b, id, 1), createBox(false))
function row(score: number, patch: Partial<SeasonRow> = {}): SeasonRow {
  return {
    id: line.id,
    roles: {},
    candidates: 1,
    score,
    bestAV: score >= 2800 ? 4000 - score : null,
    bestTurn: null,
    damage300: 1,
    sample: 2,
    clear: score >= 2800 ? 1 : 0,
    flawless: 0,
    zero: 0,
    ...patch,
  }
}
function source(middle: SeasonRow, high?: SeasonRow, patch: Partial<SeasonSnapshot> = {}) {
  return guideSources(box, target, {
    version,
    id: target.id,
    rows: [[row(1600)], high ? [high] : [], [row(3900)], [middle]],
    samples: 6,
    runs: 24,
    ...patch,
  }).find((s) => s.line.id === line.id)!
}

test('最接近的星魂档只借紧邻上档的信号，缺测、待复核和临界分差都不改变原候选', () => {
  for (const high of [
    undefined,
    row(3699),
    row(3700, { budgetPending: true }),
    row(3700, { samples: 1 }),
    row(3700, { optimisticSample: 1 }),
    row(3700, { id: 'cast-mem' }),
  ]) {
    const s = source(row(1308), high)
    assert.equal(s.reference?.tier, 3)
    assert.equal(s.evidence, undefined)
  }
  const priority = (n: number) => source(row(n), row(3700)).evidence?.depth ?? 0
  assert.equal(priority(3500), 0)
  assert(priority(3499) >= 1 && priority(3300) > priority(3499))
  assert(priority(1308) > priority(3000))
  assert.equal(source(row(1000), row(3751), { version: 'old' }).evidence, undefined)
})

test('上档按四种形态匹配，允许换位，不能换人或换节点', () => {
  const hints = guideEvidence(target, { version, id: target.id, samples: 6, rows: [], runs: 0 })!
  hints.collect(line, 3, row(1200), true)
  hints.collect(lineupById.get('cast-mem')!, 1, row(3800), false)
  assert.equal(hints.get(line), undefined)
  const [a, b, c, d] = line.team
  hints.collect({ ...line, team: [a, c, b, d] }, 1, row(3751), false)
  assert(hints.get(line)?.depth)
  assert.equal(source(row(1200), row(3751), { id: 'other-stage' }).evidence, undefined)
})

test('乐观落后或仅乐观达标只保护匹配原配、同号、相同增益的复测', () => {
  const other = row(1100, { samples: 1, sample: 0, optimisticSample: 2 })
  const base = row(3150, { optimistic: other })
  const gold = row(3350, { roles: { '#1506': '2' }, paired: base })
  const original = source(gold)
  assert.equal(original.reference?.score, 3150)
  assert.deepEqual(original.evidence, { optimisticBelow: true })
  const rescued = source(row(1100, { optimistic: { ...other, bestAV: 300, score: 3700 } }))
  assert.deepEqual(rescued.evidence, { optimisticPass: true })
  assert.equal(rescued.reference?.score, 1100)
  for (const mismatch of [
    { optimisticSample: 1 },
    { choice: 'other' },
    { id: 'other-line' },
    { roles: { '#1506': '2' } },
  ])
    assert.equal(source({ ...base, optimistic: { ...other, ...mismatch } }).evidence, undefined)
})

test('预跑按单路实关目标保留临界项，虚构按得分，末日和仲裁要求通关', () => {
  const [moc, pf, king, plight] = ['moc', 'pf', 'king', 'king'].map((mode, i) =>
    seasonTargets.find((t) => t.mode === mode && (i !== 3 || t.maxScore === 1))!,
  )
  assert.equal(trialStatus(moc, [null, 5, 550, 1]), 'pass')
  assert.equal(trialStatus(moc, [null, 6, 630, 1]), 'near')
  assert.equal(trialStatus(moc, [null, 7, 720, 1]), 'miss')
  assert.equal(trialStatus(pf, [30000, null, null, 0]), 'pass')
  assert.equal(trialStatus(pf, [27000, null, null, 0]), 'near')
  assert.equal(trialStatus(pf, [26999, null, null, 0]), 'miss')
  assert.equal(trialStatus(target, [3300, null, 700, 1]), 'pass')
  assert.equal(trialStatus(target, [3000, null, 1000, 1]), 'near')
  assert.equal(trialStatus(target, [3300, null, null, 0]), 'miss')
  assert.equal(trialStatus(king, [2, 2, 300, 1]), 'near')
  assert.equal(trialStatus(king, [1, 2, 300, 1]), 'miss')
  assert.equal(trialStatus(plight, [1, 2, 300, 1]), 'pass')
  assert.equal(trialStatus(plight, [0, null, null, 1]), 'miss')
})
