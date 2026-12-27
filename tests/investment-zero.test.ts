import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultConfig, template } from '../src/engine/model'
import { stageSetup } from '../src/engine/stageSetup'
import { studyBlock, type StudySample } from '../src/engine/studyBudget'
import { JointTotals } from '../src/engine/jointTotals'
import { preparePool } from '../src/engine/poolTeams'
import { poolReport } from '../src/engine/poolSearch'
import { prepareGold } from '../src/engine/goldCandidates'
import { goldReport } from '../src/engine/gold'

const input = stageSetup(
  {
    ...defaultConfig(),
    strategy: 'auto',
    team: ['1213', '1306', '1202', '1105'].map((id) => template(id)),
  },
  'hall-1037-upper',
)

function sample(clear: number | null, spentCycles?: number, alive = 1): StudySample {
  return {
    clear,
    spentCycles,
    alive,
    damage300: 200,
    total: 200,
    score: null,
    sp: 3,
    turns: 1,
    ults: 0,
    personal: 0,
    kills: 1,
    breakAV: null,
  }
}

test('组队和加金的工作线程传回混沌耗轮，保留其他关卡的 300 AV 判定', () => {
  const part = { config: input, start: 0, count: 1, focus: 0, until: Infinity, collectTeam: true }
  const hall = studyBlock(part).rows[0]
  assert.equal(typeof hall.spentCycles, 'number')
  assert.equal(hall.remainingHP, undefined)
  const other = studyBlock({ ...part, config: stageSetup(input, 'king-48-normal') }).rows[0]
  assert.equal(other.spentCycles, undefined)
})

test('六选四与四人加金同时按耗轮排序和配对，180 AV 的 1T 不压过 260 AV 的 0T', () => {
  const prepared = preparePool({
    input,
    members: [...input.team, template('1003'), template('1013')],
    opening: 'none',
    required: [],
    goal: 'zero',
  })
  const rows = new Map<number, StudySample[]>()
  // 两波分别用 160、20 AV 已耗一轮。两波各用 130 AV 仍是零轮。
  prepared.configs.forEach((_, i) => rows.set(i, [i === 2 ? sample(260, 0) : sample(180, 1)]))
  const pool = poolReport(prepared, rows, 'zero')
  const ranking = pool.rankings.find((r) => r.goal === 'zero')!
  assert.equal(ranking.order[0], 2)
  assert.equal(ranking.versusBase[2].metric, 'zero')
  assert.equal(ranking.versusBase[2].wins, 1)
  assert.equal(pool.teams[0].stats.zeroAlive, 0)
  assert.equal(pool.teams[2].stats.zeroAlive, 1)

  const matrix = prepareGold({
    input,
    coins: 1,
    goal: 'zero',
    enabled: ['0-e', '1-e'],
    allowRanks: false,
    refit: false,
  })
  const report = goldReport(matrix, rows, 'zero')
  assert.equal(report.ranked[0].paid, 2)
  assert.equal(report.ranked[0].investmentOnly.mean, 1)
  assert.equal(report.ranked[0].investmentOnly.wins, 1)
})

test('联合求解分块归并区分减员和 0T，失败不计，普通关卡恰好 300 AV 不计', () => {
  const hall = new JointTotals()
  hall.add([sample(180, 1), sample(null, 0)])
  hall.add([sample(260, 0), sample(299, 0, 0)])
  assert.equal(hall.stats().zero, 0.5)
  assert.equal(hall.stats().zeroAlive, 0.25)
  assert.equal(hall.stats().win, 0.75)
  assert.equal(hall.stats().damage300, 200)
  const other = new JointTotals()
  other.add([sample(299.9), sample(300), sample(null)])
  assert.equal(other.stats().zero, 1 / 3)
})
