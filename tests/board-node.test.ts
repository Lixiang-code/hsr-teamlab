import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { replaceNode } from '../scripts/nodeReplacement'
import { rebuildNode } from '../scripts/board-node'
import { real, battleSchema, type Spec, type shot } from '../scripts/boardRound'
import { lineupById } from '../src/engine/lineups'
import { highBudgetRule } from '../src/engine/liveBoard'
import { seasonChoices } from '../src/engine/seasonTargets'
import { benchSamples, benchSeed } from '../src/engine/teamBench'
import type { SeasonSnapshot } from '../src/engine/seasonRanking'

const target = real.find((t) => t.id === 'as-3023-4-1')!
function spec(id: string, g = 1, variants = 4): Spec {
  const line = lineupById.get(id)!
  return {
    line,
    g,
    index: g,
    options: [
      {},
      ...Array.from({ length: variants }, (_, i) => ({
        ['#' + line.team[0]]: '6',
        $survival: String(i + 1),
      })),
    ],
  }
}
type Snapshot = SeasonSnapshot & {
  engine: string
  budgetRule: string
  seed: number
  done: number
  total: number
  complete: boolean
}
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'node-only-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const view = (base = false): Snapshot =>
    JSON.parse(readFileSync(join(dir, (base ? 'base-' : '') + target.id + '.json'), 'utf8'))
  return { dir, view }
}
function fake(
  callback: (id: string, g: number, kit: number, sample: number, optimistic: boolean) => void,
  tie = false,
): typeof shot {
  return (line, g, roles, stage, sample, choice, optimistic = false) => {
    assert.equal(stage, target.id)
    const kit = Number(roles.$survival ?? 0)
    callback(line.id, g, kit, sample, optimistic)
    const option = seasonChoices(target, line).indexOf(choice)
    assert.ok(option >= 0)
    const score = 3200 + (tie ? 0 : kit * 10) + option + sample - Number(optimistic)
    return {
      sample,
      score,
      bestAV: 4000 - score - (tie ? kit : 0),
      bestTurn: null,
      damage300: 1234,
      intact: true,
      wipe: false,
      kills: 1,
    }
  }
}
test('只重算目标。原配与每个分金组分别选增益、补齐六场，再合并严格更优的配装', async (t) => {
  const { dir, view } = fixture(t)
  const plan = spec('cast-mem', 1, 16)
  const options = seasonChoices(target, plan.line)
  const measured: number[] = []
  await rebuildNode(
    dir,
    target,
    [plan],
    fake((_, g, k, i, optimistic) => {
      if (!optimistic) measured.push(k)
    }),
  )
  const base = view(true),
    online = view()
  assert.ok(base.complete && online.complete)
  assert.equal(online.total, measured.length)
  assert.equal(online.done, online.total)
  assert.equal(online.runs, online.total)
  assert.equal(online.engine, battleSchema)
  assert.equal(online.seed, benchSeed)
  assert.equal(online.budgetRule, highBudgetRule)
  const normal = base.rows[1][0],
    best = online.rows[1][0]
  assert.equal(base.done, 2 * options.length + 4)
  assert.equal(normal.candidates, 1)
  assert.deepEqual(normal.roles, {})
  assert.equal(normal.trials?.length, benchSamples)
  assert.equal(best.roles.$survival, '16')
  assert.equal(best.candidates, 17)
  assert.equal(best.budgetPending, undefined)
  assert.equal(best.choice, options.at(-1))
  assert.equal(best.sample, 5)
  assert.equal(best.paired?.score, normal.score)
  assert.equal(best.paired?.trials?.length, benchSamples)
  assert.equal(best.paired?.optimistic, undefined)
  assert.equal(best.optimistic?.optimisticSample, 5)
  assert.equal(best.optimistic?.optimisticBelow, true)
  assert.equal(best.optimistic?.samples, 1)
  assert.equal(best.optimistic?.sample, 0)
  assert.deepEqual(best.optimistic?.roles, best.roles)
  for (const k of [0, 3, 15, 16]) assert.equal(measured.filter((i) => i === k).length, base.done)
  assert.equal(measured.filter((i) => i === 2).length, 2)
})

test('先验证死龙，剩余队伍先各跑一套一场，断点续算不复跑首场，同分不带入分金变体', async (t) => {
  const { dir, view } = fixture(t)
  const plans = [spec('wolf-aha', 3), spec('cast-mem', 0), spec('wolf-aha', 1)]
  const formal: string[] = []
  let stop = false
  const sample = fake((id, g, k, n, optimistic) => {
    if (optimistic) return
    const key = id + '/' + g
    formal.push(key)
    if (key === 'wolf-aha/1' && formal.filter((v) => v === key).length === 1) stop = true
  }, true)
  await rebuildNode(dir, target, plans, sample, () => stop)
  assert.equal(formal[0], 'cast-mem/0')
  assert.deepEqual(formal.slice(-2), ['wolf-aha/3', 'wolf-aha/1'])
  const part = view()
  assert.equal(part.done, formal.length)
  assert.equal(part.complete, false)
  assert.equal(part.rows[0][0].tested, undefined)
  assert.equal(part.rows[3][0].tested, 1)
  assert.equal(part.rows[3][0].samples, 1)
  assert.equal(part.rows[3][0].budgetPending, true)
  assert.equal(part.rows[3][0].optimistic?.optimisticSample, 0)
  await rebuildNode(dir, target, plans, sample)
  const result = view()
  assert.equal(result.complete, true)
  assert.equal(formal.length, result.total)
  assert.equal(result.rows[3][0].paired, undefined)
  assert.deepEqual(result.rows[3][0].roles, {})
  assert.equal(result.rows[3][0].score, view(true).rows[3][0].score)
  assert.equal(result.rows[3][0].optimistic?.optimisticBelow, true)
  await rebuildNode(dir, target, plans, () => assert.fail('完成后不能重复试算'))
  assert.deepEqual(view(), result)
  await assert.rejects(rebuildNode(dir, target, plans.slice(1), sample), /不能续算/)
})

test('拒绝复用真实榜单或其他任务的目录', async (t) => {
  const { dir } = fixture(t)
  writeFileSync(join(dir, 'status.json'), '{}')
  await assert.rejects(
    rebuildNode(dir, target, [spec('cast-mem')], () => assert.fail('不应运行')),
    /独立/,
  )
})

test('替换整个节点时拒绝旧版引擎、缺队、进度倒退和错误的乐观样本', async (t) => {
  const { dir, view } = fixture(t)
  const list = [0, 1, 2, 3].map((g) => spec('cast-mem', g, 0))
  await rebuildNode(
    dir,
    target,
    list,
    fake(() => {}),
  )
  const data = view()
  const mark = replaceNode(target, data, list)
  assert.equal(mark.complete, true)
  assert.throws(() => replaceNode(target, { ...data, engine: 'board-1-0.30.0' }, list), /版本/)
  assert.throws(
    () => replaceNode(target, { ...data, done: data.done - 1, complete: false }, list, mark),
    /回退/,
  )
  const missing = view()
  missing.rows[1] = []
  assert.throws(() => replaceNode(target, missing, list), /覆盖/)
  const prior = data.rows.map((rows) => new Map(rows.map((r) => [r.id, r])))
  const grown = [...list, spec('wolf-aha', 1)]
  assert.throws(() => replaceNode(target, data, grown), /覆盖/)
  assert.deepEqual(replaceNode(target, data, grown, mark, prior), mark)
  assert.throws(() => replaceNode(target, missing, grown, mark, prior), /覆盖/)
  const stale = view()
  stale.rows[3][0].optimistic!.optimisticSample = 0
  assert.throws(() => replaceNode(target, stale, list), /实装或样本/)
})
