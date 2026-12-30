import test from 'node:test'
import assert from 'node:assert/strict'
import { boxJoint, type BoxPart } from '../src/engine/boxJoint'
import { matchBoxLoadout } from '../src/engine/boxMatch'
import { character, chars, cones, defaultConfig, template } from '../src/engine/model'
import { optimisticConfig } from '../src/engine/optimistic'
import { coneCategory, createBox, setConeCount, setHero } from '../src/engine/personalBox'
import { comparePriority } from '../src/engine/rush'
import { summarizePlan } from '../src/engine/seasonPlans'
import type { SeasonTrial } from '../src/engine/seasonRanking'
import { seasonTargets, type SeasonTarget } from '../src/engine/seasonTargets'
import { warehouseConfig } from '../src/engine/warehouse'

const teams = [
  ['1306', '1213', '8001', '1001'],
  ['1403', '1407', '1204', '1009'],
  ['1101', '1409', '1002', '1102'],
]
const stock = createBox(false)
for (const c of chars) stock.heroes[c.id] = { eidolon: 0, exRank: false }

function stages(mode: SeasonTarget['mode'], count = 2) {
  return seasonTargets.filter((t) => t.mode === mode).slice(0, count)
}

function part(key: string, ids: string[], trials: SeasonTrial[] = [[3500, null, 500, 1]]): BoxPart {
  const config = defaultConfig()
  config.team = ids.map((id) => {
    const cone = cones.find((c) => c.path === character(id).path && coneCategory(c.id) === '普通四星')!
    return { ...template(id), mode: 'gear', eidolon: 0, rank: 5, cone: cone.id }
  })
  return { key, config, trials }
}

test('先比较同号达标率，其次通关率，最后比较同号峰值', () => {
  const targets = stages('as')
  const a = part('上', teams[0], [
    [3800, null, 200, 1],
    [3000, null, 1000, 1],
  ])
  const b = part('高峰', teams[1], [
    [3900, null, 100, 1],
    [2500, null, 1500, 1],
  ])
  const c = part('稳定', teams[1], [
    [3000, null, 1000, 1],
    [3700, null, 300, 1],
  ])
  const d = part('一过', teams[1], [
    [3990, null, 10, 1],
    [800, null, null, 0],
  ])
  const e = part('较低', teams[1], [
    [3100, null, 900, 1],
    [3300, null, 700, 1],
  ])
  const plan = boxJoint(targets, [[a], [b, c, d, e]], stock)
  assert.deepEqual(plan?.keys, ['上', '稳定'])
  assert.deepEqual(plan?.summary, summarizePlan(targets, [a.trials, c.trials]))
  assert.equal(plan?.summary.best.score, 6800)
  assert.deepEqual(boxJoint(targets, [[a], [d, e, b]], stock)?.keys, ['上', '高峰'])
  assert.deepEqual(boxJoint(targets, [[a], [d, e]], stock)?.keys, ['上', '较低'])
})

test('同身份跨形态仍互斥，不能借用未持有、低星魂、不同奇缘或开了仓库技的成绩', () => {
  const targets = stages('as')
  const a = part('上', teams[0])
  const b = part('下', teams[1])
  assert(boxJoint(targets, [[a], [b]], stock))
  for (const id of ['8003', '1224', '1306']) {
    const repeat = part('冲突', [id, ...teams[1].slice(1)])
    assert.equal(boxJoint(targets, [[a], [repeat]], stock), undefined)
  }
  assert.equal(boxJoint(targets, [[a], [b]], setHero(stock, '1213', null)), undefined)
  const box = setHero(stock, '1213', 2, true)
  assert.equal(boxJoint(targets, [[a], [b]], box), undefined)
  a.config.team[1].eidolon = 2
  assert.equal(boxJoint(targets, [[a], [b]], box), undefined)
  a.config.team[1].exRank = true
  assert(boxJoint(targets, [[a], [b]], box))
  for (const config of [
    { ...a.config, warehouse: { moon: true, wall: false } },
    warehouseConfig(a.config, { aha: 0 }),
    optimisticConfig(a.config),
  ])
    assert.equal(boxJoint(targets, [[{ ...a, config }], [b]], box), undefined)
})

test('三队同时分配光锥，不能跨叠影挪用或重复使用旧档多填的限一光锥', () => {
  const targets = stages('king', 3)
  const slots = teams.map((ids, i) => part(String(i), ids, [[3, null, 200, 1]]))
  let box = setConeCount(setConeCount(stock, '21018', 5, 2), '21018', 2, 1)
  const solve = () =>
    boxJoint(
      targets,
      slots.map((p) => [p]),
      box,
    )
  for (const p of slots) p.config.team[0].cone = '21018'
  assert.equal(solve(), undefined)
  slots[2].config.team[0].rank = 1
  assert.equal(solve(), undefined)
  slots[2].config.team[0].rank = 2
  assert.equal(solve()?.summary.hits, 1)
  box = setConeCount(setConeCount(box, '24005', 5, 3), '24005', 1, 2)
  slots[1].config.team[1].cone = '24005'
  assert(solve())
  Object.assign(slots[2].config.team[1], { cone: '24005', rank: 1 })
  assert.equal(solve(), undefined)
})

test('不因单队分数低而截断后排唯一可用组合', () => {
  const blocked = Array.from({ length: 200 }, (_, i) =>
    part(String(i), teams[0], [[3999 - i, null, i + 1, 1]]),
  )
  const other = part('尾队', teams[1])
  const first = part('首队', teams[0])
  assert.deepEqual(boxJoint(stages('as'), [[first], [...blocked, other]], stock)?.keys, [
    '首队',
    '尾队',
  ])
  assert.equal(boxJoint(stages('as'), [[first], []], stock), undefined)
  assert.equal(boxJoint(stages('as'), [[first], [{ ...other, trials: [] }]], stock), undefined)
})

test('不能用占锥的高分队淘汰同阵容的让锥方案，跨队精确扣除同一队的两份用量', () => {
  const box = setConeCount(stock, '21018', 5, 2)
  const first = part('首队', teams[0])
  const higher = part('借两份', teams[1], [[3900, null, 100, 1]])
  const lower = part('只借一份', teams[1], [[3200, null, 800, 1]])
  first.config.team[0].cone = '21018'
  higher.config.team[0].cone = higher.config.team[3].cone = '21018'
  lower.config.team[0].cone = '21018'
  const lists = [[first], [higher, lower]]
  assert.deepEqual(boxJoint(stages('as'), lists, box)?.keys, ['首队', '只借一份'])
  assert.deepEqual(boxJoint(stages('as'), lists, setConeCount(box, '21018', 5, 3))?.keys, [
    '首队',
    '借两份',
  ])
})

test('四种玩法与三队穷举结果一致，覆盖不同样本长度、虚构未清场和混沌减员', () => {
  let seed = 1234
  const next = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 2 ** 32) * n)
  }
  const priority = (s: NonNullable<ReturnType<typeof summarizePlan>>) => [
    s.hits / s.count,
    s.wins / s.count,
    ...s.best.rank,
    s.count,
  ]
  for (const mode of ['as', 'moc', 'king', 'pf'] as const) {
    const targets = stages(mode, 3)
    const trial = (): SeasonTrial => {
      const av = next(5) === 0 ? null : next(500)
      const alive = next(3) === 0 ? 0 : 1
      if (mode === 'moc') return [null, av === null ? 15 : next(10), av, alive]
      if (mode === 'pf') return [20000 + next(20001), null, av, alive]
      if (mode === 'king') return [av === null ? 0 : 1 + next(3), null, av, alive]
      return [av === null ? 1200 : 4000 - av, null, av, alive]
    }
    for (let n = 0; n < 3; n++) {
      const lists = targets.map((_, i) =>
        Array.from({ length: 6 }, (_, j) => {
          const ids = teams[i].slice()
          ids[2] = ['1004', '1109', '1107'][(j + i) % 3]
          const p = part(i + '-' + j, ids, Array.from({ length: n ? 2 + next(4) : 4 }, trial))
          if (next(2)) p.config.team[0].cone = '21018'
          return p
        }),
      )
      const box = setConeCount(stock, '21018', 5, 2)
      let best: number[] | undefined
      for (const a of lists[0])
        for (const b of lists[1])
          for (const c of lists[2]) {
            const need = [a, b, c].flatMap((p) =>
              p.config.team.map((m) => ({ ...m, eidolon: m.eidolon ?? 0 })),
            )
            if (!matchBoxLoadout(box, need).exact) continue
            const rank = priority(summarizePlan(targets, [a.trials, b.trials, c.trials])!)
            if (!best || comparePriority(rank, best) < 0) best = rank
          }
      const plan = boxJoint(targets, lists, box)
      assert(plan)
      assert.deepEqual(priority(plan.summary), best)
      const rows = lists.map((list, i) => list.find((part) => part.key === plan.keys[i])!.trials)
      assert.deepEqual(plan.summary, summarizePlan(targets, rows))
    }
  }
})
