import test from 'node:test'
import assert from 'node:assert/strict'
import { depth, planTactics, urgency } from '../scripts/boardTacticFeed'
import { tacticSchema, type TacticCache } from '../scripts/boardTactic'
import { type Spec, type Shot } from '../scripts/boardRound'
import type { SeasonRow } from '../src/engine/seasonRanking'
import { seasonTargets } from '../src/engine/seasonTargets'
import { type Tactic, tacticMatches } from '../src/engine/tactic'
import { lineupById } from '../src/engine/lineups'
import { buildParty } from '../src/engine/teamBench'
import { TacticTrace, TacticBattle } from '../src/engine/tacticBattle'
import { type EncounterState } from '../src/engine/encounter'
const line = lineupById.get('wolf-aha')!
const target = seasonTargets.find((t) => t.mode === 'as')!
function score(
  score: number,
  bestAV: number | null = 4000 - score,
  bestTurn: number | null = null,
): SeasonRow {
  return {
    id: line.id,
    roles: {},
    score,
    bestAV,
    bestTurn,
    sample: 0,
    damage300: 4,
    zero: 0,
    candidates: 1,
    clear: bestAV === null ? 0 : 1,
    flawless: 0,
  }
}
const row = (n: number): Shot => ({ ...score(n), intact: true, kills: 5, wipe: false })
const config: Tactic = {
  v: 1,
  stage: target.id,
  team: line.team,
  window: 'phase',
  at: 2,
  aim: 'auto',
  hold: [
    { slot: 1, cast: 1 },
    { slot: 0, cast: 2 },
  ],
}
function plan(cache: TacticCache = { schema: tacticSchema, records: {} }) {
  const rows = [[score(1000, null)], [score(3710)], [score(3790)], [score(1308, null)]]
  const list = rows.map((_, g): Spec => ({ line, g, index: g, options: [{}] }))
  const out = planTactics('fixture', list, [{ t: target, rows }], undefined, cache)
  return { ...out, rows }
}
test('只看相邻档，资格不要求连续传递，升档达标且差距严格大于阈值', () => {
  const result = plan()
  assert.deepEqual(
    result.plan.tasks.map((t) => t.tier),
    [2, 3],
  )
  assert.equal(result.progress.tacticDeep, 1)
  assert.equal(depth(target, 3, score(3500), score(3700)), 'close')
  assert.equal(depth(target, 3, score(3499), score(3700)), 'deep')
  assert.equal(depth(target, 0, score(3100), score(3599)), 'defer')
  assert.equal(depth(target, 0, score(2200), { ...score(3999), pending: true }), 'wait')
  assert.equal(depth(target, 0, score(2200), { ...score(3999), samples: 2 }), 'wait')
  assert.equal(depth(target, 0, score(2200)), 'wait')
  assert.equal(depth(target, 3, score(500, null), score(3800, null)), 'defer')
})
test('虚构按得分，混沌要求轮数和行动值，仲裁绝境按通关', () => {
  const t = (id: string) => seasonTargets.find((t) => t.id === id)!
  assert.equal(depth(t('pf-2028-4-third'), 1, score(37499, null), score(40000, null)), 'deep')
  assert.equal(depth(t('hall-1037-third'), 3, score(0, null), score(0, 245, 0)), 'deep')
  assert.equal(depth(t('hall-1037-third'), 3, score(0, null), score(0, 245, 1)), 'defer')
  assert.equal(depth(t('king-48-plight'), 1, score(0, null), score(1, 200, 0)), 'deep')
  assert.equal(depth(t('peak-12-1'), 1, score(0, null), score(1, 200, 0)), 'defer')
})
test('同配置旧基准修正后只增补一次，六场完整且严格优于原记录才发布，保留乐观对应场号', () => {
  const cache: TacticCache = { schema: tacticSchema, records: {} }
  const a = plan(cache).plan.tasks.find((t) => t.tier === 3)!
  cache.records[a.key] = { runs: 6, skipped: 'baseline', corrected: row(1350) }
  const b = plan(cache).plan.tasks.find((t) => t.tier === 3 && t.key !== a.key)!
  const shots = Array.from({ length: 6 }, (_, sample) => ({
    ...row(sample === 1 ? 3699 : 1500),
    sample,
  }))
  const winner = { tactic: config, shots, optimistic: shots[0] }
  cache.records[b.key] = { runs: 11, winner }
  assert.equal(plan(cache).rows[3][0].tactic, undefined)
  winner.optimistic = shots[1]
  const out = plan(cache)
  assert.equal(out.rows[3][0].beforeTactic?.score, 1350)
  assert.equal(out.rows[3][0].score, 3699)
  assert.equal(out.rows[3][0].optimistic?.optimisticSample, 1)
  assert.equal(out.rows[3][0].trials?.length, 6)
  assert.ok(out.plan.tasks.some((t) => t.tier === 0))
  assert.equal(out.plan.tasks.filter((t) => t.tier === 3).length, 2)
  shots.pop()
  assert.equal(plan(cache).rows[3][0].tactic, undefined)
})
test('改变顺序、增益或关卡时操作失效，只有两人都就绪时联动，同窗未到时有等待上限', () => {
  const c = buildParty(line, target.id, '高')
  const p = { ...config, choice: c.encounter!.challengeChoice }
  assert.equal(tacticMatches(p, c), true)
  assert.equal(tacticMatches({ ...p, team: [...p.team].reverse() }, c), false)
  assert.equal(tacticMatches({ ...p, choice: 'changed' }, c), false)
  assert.equal(tacticMatches({ ...p, stage: 'old' }, c), false)
  const f = {
    team: [{ cap: 10 }, { cap: 10 }],
    life: { alive: () => true },
    bossPhase: 1,
  } as unknown as EncounterState
  const state = [1, 0].map((ults) => ({ energy: 10, ults, turns: 1, gap: 5000 }))
  const trace = new TacticTrace()
  const rule = new TacticBattle(config, f, trace)
  assert.ok(rule.hold(0, state, 0))
  assert.equal(rule.hold(0, state, 80), false)
  Object.assign(f, { bossPhase: 2 })
  assert.deepEqual(rule.order([0, 1], state), [1, 0])
  state[0].energy = 0
  assert.deepEqual(rule.order([0, 1], state), [0, 1])
})

test('上档余量、差距与未通关影响顺序，每四个名额仍向普通队伍开放一个', () => {
  const list: Spec[] = [],
    rows: SeasonRow[][] = [[], [], [], []]
  for (let i = 0; i < 6; i++) {
    const l = { ...line, id: 'q' + i, team: [...line.team] as typeof line.team }
    for (const g of [1, 3]) {
      list.push({ line: l, index: i, g, options: [{}] })
      rows[g].push({ ...score(g === 1 ? 3751 : 3300 - i * 10), id: l.id })
    }
  }
  const out = planTactics('q', list, [{ t: target, rows }], undefined, {
    schema: tacticSchema,
    records: {},
  })
  assert.deepEqual(
    out.plan.tasks.filter((x) => x.tier === 3).map((x) => x.id),
    ['q5', 'q4', 'q3', 'q0', 'q2', 'q1'],
  )
  assert.ok(
    urgency(target, 3, score(1200, null), score(3751))[0] >
      urgency(target, 3, score(3300), score(3751))[0],
  )
})
