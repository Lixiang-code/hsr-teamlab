import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import {
  currentFrontier,
  discoveryBatch,
  discoveryScope,
  frontierName,
  newFrontier,
  type Frontier,
} from '../scripts/board-discover'
import type { shot } from '../scripts/boardRound'
import { propose, rosterKey } from '../scripts/scoutGroups'
import { pilotSample, realSample } from '../scripts/scoutSearch'
import { lineupById } from '../src/engine/lineups'
import { version } from '../src/engine/model'
import type { SeasonSnapshot } from '../src/engine/seasonRanking'
import { seasonChoices, seasonTargets } from '../src/engine/seasonTargets'
import { benchGrades, benchSamples } from '../src/engine/teamBench'

const target = seasonTargets.find((t) => t.mode === 'as')!
const tier = benchGrades.indexOf('极高')
const scope = discoveryScope(target, tier)
const original = propose(['1104', '1106', '1105', '1108'])
const pool = [...original.team, '1110']
const source = [lineupById.get('wolf-aha')!]
const history: SeasonSnapshot = {
  id: target.id,
  version,
  runs: 6,
  samples: benchSamples,
  rows: benchGrades.map(() => []),
}
history.rows[tier].push({
  id: source[0].id,
  roles: {},
  candidates: 1,
  trials: Array.from({ length: benchSamples }, () => [3400, null, 600, 1]),
  score: 3400,
  sample: 0,
  bestAV: 600,
  bestTurn: null,
  clear: 6,
  zero: 0,
  flawless: 6,
  damage300: 100,
})
const batch = {
  target,
  tier,
  history,
  source,
  pool,
  required: pool.slice(0, 3),
  why: '首轮推荐',
  budget: 16,
  top: 2,
}

function restart(t: TestContext, state: Frontier) {
  const dir = mkdtempSync(join(tmpdir(), 'teamlab-resume-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, frontierName), JSON.stringify(state))
  return currentFrontier(dir, state.jobId)
}

// 初筛选末项增益。正式前两场首项领先，只有保留原建议并补足六场才会选回末项。
function recorder() {
  const calls: { id: string; sample: number; choice?: string }[] = []
  const simulate: typeof shot = (line, g, _roles, node, sample, choice, optimistic, rescue, boost) => {
    assert.equal(g, tier)
    assert.equal(node, target.id)
    assert.equal(optimistic, sample === pilotSample)
    assert.equal(rescue, undefined)
    assert.equal(boost, undefined)
    const formal = sample >= 0 && sample < benchSamples
    assert.ok(formal || [pilotSample, realSample, realSample + 1].includes(sample))
    calls.push({ id: line.id, sample, choice })
    const suggested = choice === seasonChoices(target, line).at(-1)
    let score = suggested ? 3999 : 3900
    if (formal) {
      score = (suggested ? 3700 : 3800) + sample
      if (suggested && sample === 5) score = 3915
    }
    return {
      sample,
      score,
      bestAV: 4000 - score,
      bestTurn: null,
      damage300: 100,
      intact: true,
      wipe: false,
      kills: 1,
    }
  }
  return { calls, simulate }
}

test('已触及旧日上限的提名仍从原配装和增益续跑，公开成绩只取正式六场', (t) => {
  const state = newFrontier('test')
  const { calls, simulate } = recorder()
  const first = discoveryBatch(
    {
      ...batch,
      state,
      pool: original.team,
      budget: 8,
      top: 1,
      shouldYield: () => calls.some((c) => c.sample === realSample),
    },
    simulate,
  )
  assert.equal(first.checked, 1)
  assert.equal(first.verified, 0)
  assert.equal(first.runs, calls.length)
  assert.equal(state.feed.items.length, 0)
  assert.equal(state.queues[scope].nominated[0].reason, 'pause')
  assert.deepEqual(state.queues[scope].nominated[0].team, original.team)
  assert.ok(calls.every((c) => c.sample >= pilotSample))
  const day = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
  Object.assign(state, { day, spent: 48000 })
  state.feed.runs = 70000
  Object.assign(state.queues[scope].nominated[0], { reason: 'daily' })
  const next = restart(t, state)
  assert.equal(next.queues[scope].nominated[0].reason, 'pause')
  assert.ok(!('spent' in next) && !('day' in next))
  const second = discoveryBatch(
    { ...batch, state: next, top: 1, why: '新推荐', shouldYield: () => true },
    simulate,
  )
  assert.equal(second.verified, 1)
  assert.equal(second.accepted.length, 1)
  assert.equal(calls[first.runs].id, original.id)
  assert.equal(calls[first.runs].sample, 0)
  const resumed = calls.slice(first.runs).filter((c) => c.id === original.id)
  assert.ok(resumed.every((c) => c.sample < benchSamples))
  assert.equal(new Set(resumed.map((c) => c.choice + '/' + c.sample)).size, resumed.length)
  assert.equal(second.totalRuns, 70000 + calls.length - first.runs)
  assert.equal(next.feed.runs, second.totalRuns)
  assert.equal(next.feed.verified, 1)
  const [item] = next.feed.items
  assert.equal(item.line.id, original.id)
  assert.equal(item.why, batch.why)
  assert.equal(item.row.choice, seasonChoices(target, original).at(-1))
  assert.equal(item.row.score, 3915)
  assert.equal(item.row.sample, 5)
  assert.deepEqual(
    item.row.trials,
    [3700, 3701, 3702, 3703, 3704, 3915].map((score) => [score, null, 4000 - score, 1]),
  )
})

test('首队复核后正式任务抢占，断点恢复只核余队，重复轮询零消耗', (t) => {
  const state = newFrontier('test')
  const { calls, simulate } = recorder()
  const first = discoveryBatch(
    {
      ...batch,
      state,
      idle: () => !calls.some((c) => c.sample < benchSamples),
    },
    simulate,
  )
  assert.equal(first.verified, 1)
  assert.equal(state.feed.items.length, 1)
  assert.equal(state.feed.runs, calls.length)
  const next = restart(t, state)
  const [waiting] = next.queues[scope].nominated
  assert.equal(waiting.reason, 'pause')
  assert.ok(!next.checked[scope].includes(rosterKey(waiting.team)))
  const second = discoveryBatch({ ...batch, state: next }, simulate)
  assert.equal(second.checked, 0)
  assert.equal(second.verified, 1)
  assert.equal(second.runs, calls.length - first.runs)
  const expected = propose(waiting.team).id
  assert.ok(calls.slice(first.runs).every((c) => c.id === expected && c.sample < benchSamples))
  assert.equal(next.feed.items.length, 2)
  assert.equal(next.queues[scope].nominated.length, 0)
  assert.equal(next.checked[scope].length, 2)
  const third = discoveryBatch({ ...batch, state: next, pool: [...pool].reverse() }, simulate)
  assert.equal(third.runs, 0)
  assert.equal(next.feed.runs, calls.length)
  assert.equal(next.feed.checked, 2)
  assert.equal(next.feed.verified, 2)
})

test('初筛后暂停，等待中已换位登记的提名不再复核', (t) => {
  const state = newFrontier('test')
  const { calls, simulate } = recorder()
  const request = { ...batch, pool: original.team }
  const first = discoveryBatch(
    { ...request, state, idle: () => !calls.some((c) => c.sample === realSample) },
    simulate,
  )
  assert.equal(first.verified, 0)
  assert.equal(first.runs, calls.length)
  assert.equal(state.queues[scope].nominated[0].reason, 'pause')
  const next = restart(t, state)
  const registered = propose(['1108', '1106', '1105', '1104'])
  const result = discoveryBatch({ ...request, state: next, source: [...source, registered] }, simulate)
  assert.equal(result.runs, 0)
  assert.equal(next.queues[scope].nominated.length, 0)
  assert.equal(next.feed.items.length, 0)
  assert.equal(next.feed.runs, calls.length)
})

test('极短窗口每轮推进一个完整单元，未复核的试装稍后只补两场，未试队不记为已测', (t) => {
  const state = newFrontier('short')
  const { calls, simulate } = recorder()
  const first = discoveryBatch({ ...batch, state, shouldYield: () => true }, simulate)
  assert.equal(first.checked, 1)
  assert.equal(first.pending, 1)
  assert.equal(first.verified, 0)
  assert.deepEqual(state.checked[scope], [])
  assert.ok(calls.length > 0 && calls.every((c) => c.sample === pilotSample))
  const saved = state.queues[scope].pending[0]
  const id = propose(saved.team).id
  const next = restart(t, state)
  const second = discoveryBatch({ ...batch, state: next, shouldYield: () => true }, simulate)
  assert.equal(second.retried, 1)
  assert.equal(second.checked, 0)
  assert.equal(second.nominated, 1)
  assert.deepEqual(
    calls.slice(first.runs),
    [realSample, realSample + 1].map((sample) => ({ id, sample, choice: saved.choice })),
  )
  const third = discoveryBatch({ ...batch, state: next, shouldYield: () => true }, simulate)
  assert.equal(third.verified, 1)
  assert.equal(next.feed.items[0].line.id, id)
  assert.equal(next.checked[scope].length, 1)
  const more = discoveryBatch({ ...batch, state: next }, (...args) => {
    assert.notEqual(args[0].id, id)
    return simulate(...args)
  })
  assert.ok(more.checked > 0)
  assert.equal(next.feed.runs, calls.length)
})
