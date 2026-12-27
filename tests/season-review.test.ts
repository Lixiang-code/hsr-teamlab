import assert from 'node:assert/strict'
import test from 'node:test'
import { shot } from '../scripts/boardRound'
import { BudgetTooShort } from '../src/engine/budget'
import { previewInterval } from '../src/engine/jointRanking'
import { lineups } from '../src/engine/lineups'
import { defaultConfig } from '../src/engine/model'
import { reviewSeason } from '../src/engine/seasonReview'
import { seasonChoices, seasonTargets } from '../src/engine/seasonTargets'
import { stageSetup } from '../src/engine/stageSetup'
import { studyBlock, type StudyPart } from '../src/engine/studyBudget'
import { benchGrades, buildParty } from '../src/engine/teamBench'

test('本期整套复核沿用原队的增益和种子，四种关卡从编号 30 开始与榜单逐场一致', async () => {
  const team = lineups.find((l) => l.id === 'wolf-aha')!
  const nodes = ['moc', 'pf', 'as', 'king'].map((mode) => {
    const target = seasonTargets.find((t) => t.mode === mode)!
    const choice = seasonChoices(target, team)[0]
    const base = buildParty(team, target.id, benchGrades[1])
    return {
      id: target.id,
      choice,
      config: choice ? stageSetup(base, target.id, choice) : base,
    }
  })
  let time = 0
  const result = await reviewSeason(
    nodes.map((n) => n.config),
    { seconds: 1 },
    {
      now: () => time,
      execute: async (part) => {
        const value = studyBlock(part, () => performance.timeOrigin + time)
        time += 700
        return value
      },
    },
  )
  assert.equal(result.start, 30)
  for (const [i, { id, choice }] of nodes.entries()) {
    const expected = [30, 31].map((sample) => {
      const r = shot(team, 1, team.roles ?? {}, id, sample, choice)
      return [r.score, r.bestTurn, r.bestAV, Number(r.intact)]
    })
    assert.deepEqual(result.trials[i], expected)
  }
})

// 用编号代替分数，单独检查调度和超时处理。
function clock(ms: number) {
  let time = 0
  const updates: number[] = []
  return {
    now: () => time,
    updates,
    progress: () => updates.push(time),
    execute: async ({ start, count }: StudyPart) => {
      time += count * ms
      return {
        policy: { count: 0, autoBase: true, carry: 0, reserve: 0, secondary: false, savePull: false },
        rows: Array.from({ length: count }, (_, i) => ({
          score: start + i,
          clear: i % 2 ? null : 0,
          alive: i % 2 ? 0 : 1,
          damage300: 0,
          total: 0,
          personal: 0,
          turns: 0,
          ults: 0,
          breakAV: null,
          kills: 0,
          sp: 0,
        })),
      }
    },
  }
}

test('整套复核只为前六组使用额外时间，进度限频，尾部未配齐的样本全部丢弃', async () => {
  const configs = [defaultConfig(), defaultConfig(), defaultConfig()]
  const slow = clock(100)
  const result = await reviewSeason(configs, { seconds: 1 }, slow)
  assert.equal(result.elapsedMs, 1800)
  assert.ok(slow.updates.length >= 2)
  assert.ok(slow.updates.every((t, i) => !i || t - slow.updates[i - 1] >= previewInterval))
  for (const row of result.trials)
    assert.deepEqual(
      row.map((r) => r[0]),
      [30, 31, 32, 33, 34, 35],
    )
  const fast = clock(1)
  const short = await reviewSeason(
    configs,
    { seconds: 1 },
    {
      ...fast,
      execute: async (part) => {
        if (part.start > 30 && part.config === configs[2]) throw new BudgetTooShort()
        return fast.execute(part)
      },
    },
  )
  for (const row of short.trials)
    assert.deepEqual(row, [
      [30, null, 0, 1],
      [31, null, null, 0],
    ])
})

test('整套复核限时最多 24 组，固定千场完整覆盖每一关，拒绝空方案及超额节点', async () => {
  const configs = Array.from({ length: 5 }, () => defaultConfig())
  const timed = await reviewSeason(configs, { seconds: 2 }, clock(1))
  assert.equal(timed.elapsedMs, 120)
  for (const row of timed.trials) assert.equal(row.length, 24)
  const fixed = await reviewSeason(configs, { samples: 1000 }, { ...clock(1), workers: 6 })
  for (const row of fixed.trials) {
    assert.equal(row.length, 1000)
    assert.ok(row.every(([score], index) => score === index + 30))
  }
  await assert.rejects(reviewSeason([], { seconds: 1 }), /节点/)
  await assert.rejects(reviewSeason([...configs, configs[0]], { seconds: 1 }), /节点/)
})
