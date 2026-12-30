import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { guideBuilds, guideKey, type TestRow } from '../src/engine/boxGuide'
import { matchBoxLoadout } from '../src/engine/boxMatch'
import { guidePlan, reviewGuideCones } from '../src/engine/boxSearch'
import { lineupById } from '../src/engine/lineups'
import { configSchema, type Config } from '../src/engine/model'
import { boxConeCount, createBox, setConeCount, setHero } from '../src/engine/personalBox'
import type { SeasonTrial } from '../src/engine/seasonRanking'
import { seasonTargets } from '../src/engine/seasonTargets'

const targets = seasonTargets.filter((t) => t.mode === 'as')
const sources = ['cast-mem', 'voyage-song', 'wolf-aha'].map((id, i) => ({
  line: lineupById.get(id)!,
  target: targets[i],
  choice: ['3111080', '3111041', '3111089'][i],
}))
const scores = JSON.parse(readFileSync('public/box-cone-scores.json', 'utf8'))
const grade = '中'
let box = createBox(false)
for (const { line } of sources)
  for (const id of line.team) box = setHero(box, id, id === '8007' ? 6 : 1)
for (const id of ['23049', '23042', '23063', '23037', '23057', '23065', '23015'])
  box = setConeCount(box, id, 1, 1)
for (const id of ['21052', '24005']) box = setConeCount(box, id, 5, 1)

const cones = (c: Config) => c.team.map((m) => m.cone).join('/')
const desired = '21052/23049/24005/23042'
function samples(score: number, count: number) {
  return {
    trials: Array.from({ length: count }, (): SeasonTrial => [score, null, 4000 - score, 1]),
    damage: Array(count).fill(1000000),
  }
}

// 节点一有六套候选，其余两路各一套。五套高分死龙假数据都占用晴歌的光锥。
const lists = sources.map((s, i) =>
  guideBuilds(s, box, grade, scores, i ? 1 : 6).map((config): TestRow => {
    const competing = config.team.some((m) => m.cone === '23063')
    return {
      key: guideKey(s.target.id, config),
      config,
      line: s.line.id,
      name: s.line.name,
      stage: s.target.id,
      ...samples([competing ? 3750 : 3637, 3677, 3868][i], 6),
    }
  }),
)
const known = Object.fromEntries(lists.flat().map((r) => [r.key, r.trials.length]))
const input = { box, grade, targets, lists, known, scores } as const

test('预留他路库存后，六套内找回长夜月和风堇各用本人专锥的死龙队', () => {
  const plan = guidePlan(targets, lists, box)!
  const original = plan.keys.map((key, i) => lists[i].find((r) => r.key === key)!)
  assert.equal(lists[0].filter((r) => r.config.team.some((m) => m.cone === '23063')).length, 5)
  assert(original[0].config.team.every((m) => boxConeCount(box, m.cone, m.rank) === Infinity))
  assert.equal(original[1].config.team.find((m) => m.id === '1512')?.cone, '23063')
  const extra: TestRow[][] = targets.map(() => [])
  const progress = reviewGuideCones(
    input,
    (_, row) => {
      if (row) extra[targets.findIndex((t) => t.id === row.stage)].push(row)
    },
    (task, start, count) => {
      assert.equal(known[task.key], undefined)
      assert.deepEqual([start, count], [0, 6])
      const index = targets.findIndex((t) => t.id === task.stage)
      assert.equal(task.config.encounter?.challengeChoice, sources[index].choice)
      assert.equal(task.key, guideKey(task.stage, task.config))
      assert(configSchema.safeParse(task.config).success)
      const members = original.flatMap((r, i) => (index === i ? task : r).config.team)
      assert(
        matchBoxLoadout(
          box,
          members.map((m) => ({ ...m, eidolon: m.eidolon! })),
        ).exact,
      )
      return samples(cones(task.config) === desired ? 3800 : 2500, count)
    },
  )
  assert(extra.every((rows) => rows.length <= 6))
  assert.equal(progress.done, progress.total)
  assert.equal(progress.done, extra.flat().length * 6)
  const winner = extra[0].find((r) => cones(r.config) === desired)!
  assert(winner)
  const improved = guidePlan(
    targets,
    lists.map((list, i) => list.concat(extra[i])),
    box,
  )!
  assert.deepEqual(improved.keys, [winner.key, original[1].key, original[2].key])
  assert.equal(improved.summary.best.score, 3800 + 3677 + 3868)
})

test('固定整套只补未完成的编号，已补满后不再启动战斗，初测不能触发整套复核', () => {
  const done = { ...known }
  let key: string | undefined
  reviewGuideCones(
    input,
    () => {},
    (task, start, count) => {
      assert.equal(done[task.key], undefined)
      done[task.key] = start + count
      if (cones(task.config) === desired) key = task.key
      return samples(3300, count)
    },
  )
  assert(key)
  const previous = { phase: '试算', done: 50, total: 50, reused: 2 }
  const partial = { ...input, known: { ...done, [key]: 2 }, previous }
  const p = reviewGuideCones(
    partial,
    () => {},
    (task, start, count) => {
      assert.deepEqual([task.key, start, count], [key, 2, 4])
      return samples(3300, count)
    },
  )
  assert.deepEqual([p.done, p.total], [54, 54])
  const noRun = () => assert.fail('不应重复试算已完成的编号或复核初测组合')
  reviewGuideCones({ ...input, known: done }, () => {}, noRun)
  const quick = lists.map((list) => list.map((r) => ({ ...r, ...samples(3400, 2) })))
  reviewGuideCones({ ...input, lists: quick }, () => {}, noRun)
})
