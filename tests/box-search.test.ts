import assert from 'node:assert/strict'
import test from 'node:test'
import { guideSources, makeQueue, type Draft, type Input, type TestRow } from '../src/engine/boxGuide'
import { guidePlan, runGuide, type GuideHint, type SearchInput } from '../src/engine/boxSearch'
import { lineupById } from '../src/engine/lineups'
import { outlook } from '../src/engine/optimistic'
import { createBox, setConeCount, setHero } from '../src/engine/personalBox'
import type { SeasonTrial } from '../src/engine/seasonRanking'
import { seasonTargets } from '../src/engine/seasonTargets'
import { currentGuideRows } from '../src/ui/boxGuideCache'
import { newMember } from '../src/engine/relics'
import { resolve } from '../src/engine/model'

const nodes = seasonTargets.filter((t) => t.mode === 'as')
const lines = ['wolf-aha', 'cast-mem', 'luna-shield'].map((id) => lineupById.get(id)!)
let box = createBox(false)
for (const line of lines) for (const id of line.team) box = setHero(box, id, 2, true)
box = setConeCount(box, '23015', 1, 1)
const input: Input = {
  box,
  grade: '中',
  depth: 'deep',
  known: {},
  lists: nodes.map((t) => guideSources(box, t)),
}
const sample = (points: number): SeasonTrial => [
  points,
  null,
  points >= 2000 ? 4000 - points : null,
  points >= 2000 ? 1 : 0,
]

function trial(input: SearchInput) {
  const rows = new Map<string, TestRow>()
  const hints: GuideHint[] = []
  const calls = new Set<string>()
  let previous = 0
  const p = runGuide(
    input,
    (p, r, h) => {
      if (!p.planning) {
        assert(p.done >= previous && p.done <= p.total)
        previous = p.done
      }
      if (h) hints.push(h)
      if (!r) return
      assert(!outlook(r.config))
      assert(!r.trials.some((x) => x[0] === 4000))
      const old = rows.get(r.key)
      rows.set(
        r.key,
        old ? { ...r, damage: old.damage.concat(r.damage), trials: old.trials.concat(r.trials) } : r,
      )
    },
    (d, start, count) => {
      const optim = !!outlook(d.config)
      if (optim) assert.deepEqual([start, count], [0, 1])
      const trials = Array.from({ length: count }, (_, i) => {
        const no = i + start
        const key = [d.key, no, optim].join('/')
        assert(!calls.has(key))
        calls.add(key)
        // 所有首场失利，乐观必中。必须回到真实配置跑第二场，不能把乐观的满分拼进结果。
        return sample(optim ? 4000 : no === 0 ? 1300 : 3400 + no)
      })
      return { trials, damage: trials.map((t) => t[0]!) }
    },
  )
  assert.equal(p.total, p.done)
  assert.equal(calls.size, p.done - p.reused)
  return { rows, hints, p }
}

test('分轮只送出正式增量，同号乐观复核单独缓存，续算不会追加随机抽查', () => {
  for (const depth of ['deep', 'wide'] as const) {
    const cfg = { ...input, depth }
    const { rows, hints, p } = trial(cfg)
    assert(hints.length > 0 && hints.every((h) => h.retry))
    assert.equal(p.optimistic, hints.length)
    const pilot = makeQueue(cfg)[0]
    assert(pilot.every((t) => rows.has(t.key)))
    const count = makeQueue(cfg).flat().length * 6
    assert.equal(count - p.done, p.skipped - p.optimistic)
    assert(p.skipped > p.optimistic)
    const plan = guidePlan(
      nodes,
      nodes.map((t) => [...rows.values()].filter((r) => r.stage === t.id)),
      box,
    )
    assert.equal(plan?.summary.count, 6)
    assert.equal(plan?.summary.wins, 5)
    const history = Object.fromEntries(rows)
    const retry = runGuide(
      { ...cfg, history, hints: Object.fromEntries(hints.map((h) => [h.key, h.retry])) },
      () => {},
      () => assert.fail('重复试算'),
    )
    assert.equal(retry.done, retry.reused)
    assert.equal(retry.done, p.done)
    const full = trial({
      ...cfg,
      depth: 'full',
      known: Object.fromEntries([...rows].map(([k, v]) => [k, v.trials.length])),
    })
    assert.equal(full.p.done, makeQueue({ ...cfg, depth: 'full' }).flat().length * 6)
    assert.equal(full.p.reused, p.done - p.optimistic)
    assert.equal(full.p.optimistic, 0)
    assert.equal(full.p.skipped, 0)
    for (const r of full.rows.values())
      assert.equal((rows.get(r.key)?.trials.length ?? 0) + r.trials.length, 6)
  }
})

test('分队优先比较六场。没有整套时同取前两场，不能用单场挤掉多场', () => {
  const drafts = makeQueue(input)[0].slice(0, 3)
  const result = (d: Draft, count: number, score: number) => ({
    ...d,
    trials: Array.from({ length: count }, () => sample(score)),
  })
  const lanes = drafts.map((d) => [result(d, 6, 3400)])
  const top = result({ ...drafts[1], key: 'top' }, 2, 3900)
  lanes[1].push(top)
  assert.equal(guidePlan(nodes, lanes, box)?.summary.best.score, 10200)
  lanes[1].shift()
  assert.equal(guidePlan(nodes, lanes, box)?.summary.count, 2)
  top.trials.pop()
  assert.equal(guidePlan(nodes, lanes, box), undefined)
})
test('广搜和全量的配装及增益集合相同，选定试算始终补完指定配装', () => {
  const wide = makeQueue({ ...input, depth: 'wide' }).flat()
  assert.deepEqual(
    wide.map((d) => d.key),
    makeQueue({ ...input, depth: 'full' })
      .flat()
      .map((d) => d.key),
  )
  const verify = wide.at(-1)!
  const { p, rows } = trial({ ...input, verify, known: { [verify.key]: 2 } })
  assert.equal(rows.size, 1)
  assert.deepEqual(rows.get(verify.key)?.config, verify.config)
  assert.equal(rows.get(verify.key)?.trials.length, 4)
  assert.equal(p.done, 6)
  assert.equal(p.reused, 2)
})
test('旧版缓存只淘汰换衣或换锥后需要重分暴击的配置，公开榜仍能还原原装备', () => {
  const draft = makeQueue(input)[0][0]
  const row = (member: ReturnType<typeof newMember>): TestRow => ({
    ...draft,
    config: { ...draft.config, team: [member] },
    trials: [sample(3000)],
    damage: [1],
  })
  const cast = newMember('1407', '中', undefined, 2)
  const before = row(cast)
  const previous = row({ ...cast, cone: '21052', rank: 5 })
  const seele = newMember('1102', '中')
  assert.equal(seele.relicFit?.mains[0], 'crit')
  assert(resolve(seele).crit > 100 && resolve(seele).crit <= 100.8)
  const board = newMember('1102', '中', undefined, seele.eidolon, { relicGrade: '中' })
  assert.equal(board.relicFit?.mains[0], 'cd')
  assert.deepEqual(currentGuideRows([before, previous, row(board)], '中'), [before])
})

test('快速试算给整套及单路入围成员补到六场，严格按剩余编号续算', () => {
  const cfg: SearchInput = { ...input, depth: 'quick' }
  const initial = trial(cfg)
  const rows = [...initial.rows.values()]
  assert.equal(initial.p.optimistic, 0)
  assert.equal(initial.p.total, rows.length * 2 + nodes.length * 12)
  assert(initial.p.total <= 84)
  const lists = nodes.map((t) => rows.filter((r) => r.stage === t.id))
  for (const lane of lists) {
    assert.equal(lane.filter((r) => r.trials.length === 6).length, 3)
    assert(lane.every((r) => [2, 6].includes(r.trials.length)))
  }
  const plan = guidePlan(nodes, lists, box)
  assert.equal(plan?.summary.count, 6)
  assert.equal(plan?.summary.wins, 5)
  const history = Object.fromEntries(
    rows.map((r) => [r.key, { trials: r.trials.slice(0, 2), damage: r.damage.slice(0, 2) }]),
  )
  const resumed = trial({ ...cfg, history })
  assert.equal(resumed.p.reused, rows.length * 2)
  assert.equal(resumed.p.total, initial.p.total)
  for (const r of rows) assert.equal(resumed.rows.get(r.key)?.trials.length ?? 0, r.trials.length - 2)
  const cached = trial({ ...cfg, history: Object.fromEntries(initial.rows) })
  assert.equal(cached.p.reused, initial.p.total)
  assert.equal(cached.rows.size, 0)
})
