import { matchingWarpRows, recoverWarp } from '../src/ui/boxWarpSync'
import { reportKey } from '../src/ui/boxWarpReports'
import type { WarpHistory } from '../src/engine/warpSearch'
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createBox,
  setHero,
  setConeCount,
  boxConeCount,
  coneCategory,
  type PersonalBox,
} from '../src/engine/personalBox'
import { guideBuilds, guideKey, guideSources, type TestRow, type Draft } from '../src/engine/boxGuide'
import { virtualBox, featuredWarp, type WarpPick } from '../src/engine/boxWarp'
import { compareWarp, warpKey, type WarpInputs } from '../src/engine/warpSearch'
import { farmPlan, planAV, pairedResults } from '../src/engine/boxPlan'
import { character, cones } from '../src/engine/model'
import { seasonTargets } from '../src/engine/seasonTargets'
import { runGuide, reviewGuideCones, simulateGuide } from '../src/engine/boxSearch'
import { lineupById } from '../src/engine/lineups'
import type { SeasonTrial } from '../src/engine/seasonRanking'
const as = seasonTargets.filter((t) => t.mode === 'as')
const ice = lineupById.get('ellen-concert')!
const wolf = lineupById.get('wolf-aha')!
const held = [...ice.team, ...wolf.team].reduce((b, id) => setHero(b, id, 0), createBox(false))
const hero: WarpPick = { kind: 'hero', id: '1514', to: 1 }
const light: WarpPick = { kind: 'cone', id: '23066', from: 0, to: 1, copies: 1 }
function inputs(box: PersonalBox, picks: WarpPick[], n = 1): WarpInputs {
  const after = virtualBox(box, picks).after
  const nodes = as.slice(0, n)
  const lists = (b: PersonalBox) =>
    nodes.map((t) => guideSources(b, t).filter((s) => s.line.id === ice.id || s.line.id === wolf.id))
  return { box, grade: '中', nodes, picks, beforeLists: lists(box), afterLists: lists(after) }
}
const sample = (n: number): SeasonTrial => [n, null, 4000 - n, 1]
function row(box: PersonalBox, line: typeof ice, node = 0, score = 3200, n = 6): TestRow {
  const [config] = guideBuilds({ line, target: as[node] }, box, '中', undefined, 1)
  const stage = as[node].id
  return {
    config,
    key: guideKey(stage, config),
    line: line.id,
    name: line.name,
    stage,
    trials: Array.from({ length: n }, () => sample(score)),
    damage: Array(n).fill(123),
  }
}
function fake(d: Draft, _: number, n: number) {
  const power = d.config.team.some((m) => m.id === '1514' && m.eidolon === 1) ? 3800 : 3300
  return { trials: Array.from({ length: n }, () => sample(power)), damage: Array(n).fill(234) }
}
test('国服时区切换复刻，联动期结束后不把旧卡池标为本期', () => {
  assert.deepEqual(featuredWarp(Date.parse('2026-12-31T10:00:00+08:00'))?.ids, ['1514', '1515', '1512'])
  assert.equal(featuredWarp(Date.parse('2027-01-13T12:00:00+08:00'))?.ids[2], '1513')
  assert.equal(featuredWarp(Date.parse('2027-02-01T04:00:00+08:00')), undefined)
})
test('新增、升魂、光锥另抽或升叠的数量独立，不修改真实 BOX', () => {
  const b = setConeCount(held, light.id, 1, 2)
  const prev = structuredClone(b)
  const picks: WarpPick[] = [hero, { ...light, from: 1, to: 3 }, { kind: 'hero', id: '1409', to: 0 }]
  const { after, copies } = virtualBox(b, picks)
  assert.equal(copies, 4)
  assert.equal(boxConeCount(after, light.id, 1), 1)
  assert.equal(boxConeCount(after, light.id, 3), 1)
  assert.equal(after.heroes['1409'].eidolon, 0)
  assert.equal(virtualBox(b, [light]).after.cones[light.id][1], 3)
  assert.throws(() => virtualBox(b, [{ ...light, from: 2, to: 3 }]))
  assert.throws(() => virtualBox(b, [{ ...hero, to: 0 }]))
  assert.throws(() => virtualBox(b, [hero, hero]))
  assert.deepEqual(b, prev)
})
test('两侧分别广搜并交叉复用相同战斗。历史只补未测场次，不改写本机攻略', () => {
  const history = [row(held, ice), row(held, wolf, 1, 3500)]
  const input = inputs(held, [hero], 2),
    old = structuredClone(history),
    cache = new Map()
  const seen = new Set<string>(),
    phases = new Set<string>()
  const r = compareWarp(
    input,
    history,
    cache,
    (p) => phases.add(p.phase.slice(0, 6)),
    (d, s, n) => {
      const key = warpKey(d, '中')
      for (let i = s; i < s + n; i++) {
        const id = key + '/' + i
        assert.ok(!seen.has(id), '重复计算 ' + id)
        seen.add(id)
      }
      return fake(d, s, n)
    },
  )
  assert.deepEqual([...phases], ['抽前智能广搜', '抽后智能广搜'])
  assert.equal(r.stats.guide, 12)
  assert.ok(r.stats.baseline > 0 && r.stats.changed > 0 && r.stats.cached > 0)
  assert.equal(r.before?.score, 6800)
  assert.equal(r.after?.score, 7300)
  assert.equal(pairedResults(input.nodes, r.before!, r.after!).better, 6)
  assert.deepEqual(history, old)
  assert.notEqual(warpKey(history[0], '中'), warpKey(r.after!.rows[0], '中'))
  const again = compareWarp(
    input,
    history,
    cache,
    () => {},
    () => assert.fail('重复计算'),
  )
  assert.equal(again.stats.changed + again.stats.baseline, 0)
  assert.deepEqual(r.after, again.after)
})
test('补入新角色可解锁此前缺人的队伍，未凑齐时不伪造成绩', () => {
  const box = setHero(held, '1514', null)
  const r = compareWarp(inputs(box, [hero]), [row(box, wolf)], new Map(), () => {}, fake)
  assert.equal(r.before?.rows[0].line, wolf.id)
  assert.equal(r.after?.rows[0].line, ice.id)
  const empty = compareWarp(
    inputs(createBox(false), [hero]),
    [],
    new Map(),
    () => {},
    () => assert.fail('无队可跑'),
  )
  assert.equal(empty.before, undefined)
  assert.equal(empty.after, undefined)
})
test('升叠后不能使用已消耗的原光锥，允许广搜选出没有装备新锥的阵容', () => {
  const b = setConeCount(held, light.id, 1, 1)
  const old = row(b, ice, 0, 3980)
  const m = old.config.team.find((m) => m.id === hero.id)!
  m.cone = light.id
  m.rank = 1
  old.key = guideKey(old.stage, old.config)
  const input = inputs(b, [{ ...light, from: 1, to: 2 }])
  let tried = false
  const r = compareWarp(
    input,
    [old, row(b, wolf, 0, 3600)],
    new Map(),
    () => {},
    (d, s, n) => {
      if (d.config.team.some((m) => m.cone === light.id && m.rank === 2)) tried = true
      return fake(d, s, n)
    },
  )
  assert.equal(r.before?.score, 3980)
  assert.equal(r.after?.score, 3600)
  assert.equal(r.after?.rows[0].line, wolf.id)
  assert.ok(tried)
})
test('无关抽取也把两场快算补成完整广搜，第二轮由相同配置复用，不再开战', () => {
  const input = inputs(held, [{ kind: 'hero', id: '1003', to: 0 }])
  const partial = row(held, ice, 0, 3200, 2)
  const r = compareWarp(input, [partial], new Map(), () => {}, fake)
  assert.ok(r.stats.baseline > 0)
  assert.equal(r.stats.changed, 0)
  assert.equal(r.before?.count, 6)
  assert.deepEqual(r.before, r.after)
  assert.equal(partial.trials.length, 2)
})
test('真实首轮补齐基线，第二轮不再打相同样本。战斗种子、增益与实装可复现', () => {
  const input = inputs(held, [hero, light])
  const cache = new Map()
  const r = compareWarp(input, [], cache, () => {})
  assert.ok(r.before && r.after && r.stats.baseline > 0 && r.stats.changed > 0)
  const best = r.after.rows[0]
  assert.deepEqual(simulateGuide(best, 0, best.trials.length).trials, best.trials)
  const again = compareWarp(
    input,
    [],
    cache,
    () => {},
    () => assert.fail('重复计算'),
  )
  assert.deepEqual(again.after, r.after)
})
test('多一份相同光锥可解除跨路冲突，旧战斗全部复用', () => {
  const memory = lineupById.get('cast-poem')!
  const b = setConeCount(
    memory.team.reduce((box, id) => setHero(box, id, 0), held),
    '23063',
    1,
    1,
  )
  const input = inputs(b, [{ kind: 'cone', id: '23063', from: 0, to: 1, copies: 1 }], 2)
  input.beforeLists = input.afterLists = [[], []]
  const history = [
    row(b, ice, 0, 3900),
    row(b, memory, 1, 3800),
    row(b, ice, 0, 3000),
    row(b, memory, 1, 3000),
  ]
  for (const [i, r] of history.entries()) {
    for (const m of r.config.team) {
      const path = character(m.id).path
      m.cone = cones.find((c) => c.path === path && coneCategory(c.id) === '普通四星')!.id
      m.rank = 5
    }
    if (i < 2) {
      const wearer = r.config.team.find((m) => character(m.id).path === '记忆')!
      wearer.cone = '23063'
      wearer.rank = 1
    }
    r.key = guideKey(r.stage, r.config)
  }
  const result = compareWarp(
    input,
    history,
    new Map(),
    () => {},
    () => assert.fail('只需重新分队'),
  )
  assert.equal(result.before?.score, 6900)
  assert.equal(result.after?.score, 7700)
  assert.equal(result.stats.guide, 24)
})

test('同队换装本来就能拿到的虚构满分必须补回抽前，固定阵容另算升魂速度', () => {
  const input = inputs(held, [hero])
  const pf = seasonTargets.filter((t) => t.mode === 'pf')[0]
  input.nodes = [pf]
  const src = { line: ice, target: pf }
  input.beforeLists = input.afterLists = [[src]]
  const [config] = guideBuilds(src, held, '中', undefined, 1)
  const old = row(held, ice)
  old.config = config
  old.stage = pf.id
  old.key = guideKey(pf.id, config)
  old.trials = Array.from({ length: 6 }, () => [38000, null, null, 1])
  const cache = new Map(),
    checkpoints = new Map()
  const play = (d: Draft, _: number, n: number) => {
    const upgraded = d.config.team.some((m) => m.id === hero.id && m.eidolon === 1)
    const original = d.key === old.key
    const trials: SeasonTrial[] = Array.from({ length: n }, () =>
      original ? [38000, null, null, 1] : [40000, null, upgraded ? 230 : 280, 1],
    )
    return { trials, damage: trials.map(() => 1) }
  }
  const r = compareWarp(
    input,
    [old],
    cache,
    () => {},
    play,
    (key, samples) => checkpoints.set(key, samples),
  )
  assert.equal(r.fromGuide, true)
  assert.equal(r.before?.score, 40000)
  assert.equal(r.after?.score, 40000)
  assert.equal(r.fixed?.score, 40000)
  assert.equal(r.before!.rows[0].trials[0][2], 280)
  assert.equal(r.after!.rows[0].trials[0][2], 230)
  assert.deepEqual(pairedResults(input.nodes, r.before!, r.after!), {
    better: 6,
    worse: 0,
    same: 0,
    count: 6,
  })
  assert.equal(old.trials[0][0], 38000)
  assert.deepEqual(checkpoints, r.updates)
  const reload = compareWarp(
    input,
    [old],
    checkpoints,
    () => {},
    () => assert.fail('已复测的旧装备应使用同号缓存'),
  )
  assert.deepEqual(reload.before, r.before)
  assert.deepEqual(reload.after, r.after)
})

test('虚构整套用同一个样本的行动值和，同分优先更快清场，缺一路不能折成零耗时', () => {
  const nodes = seasonTargets.filter((t) => t.mode === 'pf').slice(0, 2)
  const a = row(held, ice),
    b = row(held, wolf, 1)
  for (const [i, r] of [a, b].entries()) {
    r.stage = nodes[i].id
    r.key = guideKey(r.stage, r.config)
    r.trials = (i ? [250, 350, 310, 320, 350, 305] : [370, 255, 280, 300, 325, 300]).map((av) => [
      40000,
      null,
      av,
      1,
    ])
  }
  const best = farmPlan(held, nodes, [a, b])!
  assert.equal(best.score, 80000)
  assert.equal(best.sample, 2)
  assert.equal(planAV(best), 590)
  assert.equal(planAV(best, 0), 620)
  const partial = structuredClone(best)
  partial.rows[1].trials[2] = [39960, null, null, 1]
  assert.equal(planAV(partial), null)
  assert.equal(pairedResults(nodes, best, partial).worse, 1)
})

test('虚空抽卡两份最优解等于各自独立运行攻略广搜及整套换锥，不锁定原来分路', () => {
  const input = inputs(held, [hero], 2)
  const after = virtualBox(held, [hero]).after
  function play(d: Draft, start: number, n: number) {
    const isIce = d.line === ice.id
    const up = d.config.team.some((m) => m.id === hero.id && m.eidolon === 1)
    const score = d.stage === as[0].id ? (isIce ? (up ? 3950 : 3100) : 3500) : isIce ? 3700 : 3600
    return {
      trials: Array.from({ length: n }, (_, i) => sample(score + start + i)),
      damage: Array(n).fill(5),
    }
  }
  function separate(
    box: PersonalBox,
    lists: WarpInputs['beforeLists'],
    depth: 'quick' | 'wide' = 'wide',
  ) {
    const rows = new Map<string, TestRow>()
    const update = (_: unknown, row?: TestRow) => {
      if (!row) return
      const prev = rows.get(row.key)
      rows.set(
        row.key,
        prev
          ? { ...row, trials: prev.trials.concat(row.trials), damage: prev.damage.concat(row.damage) }
          : row,
      )
    }
    runGuide({ box, lists, grade: '中', depth, known: {} }, update, play)
    if (depth === 'wide')
      reviewGuideCones(
        {
          box,
          grade: '中',
          targets: input.nodes,
          lists: input.nodes.map((t) => [...rows.values()].filter((r) => r.stage === t.id)),
          known: Object.fromEntries([...rows].map(([k, r]) => [k, r.trials.length])),
        },
        update,
        play,
      )
    return farmPlan(box, input.nodes, [...rows.values()])
  }
  const r = compareWarp(input, [], new Map(), () => {}, play)
  assert.deepEqual(r.before, separate(held, input.beforeLists))
  assert.deepEqual(r.after, separate(after, input.afterLists))
  const phases: string[] = []
  const quick = compareWarp(
    { ...input, depth: 'quick' },
    [],
    new Map(),
    (p) => phases.push(p.phase),
    play,
  )
  assert.deepEqual(quick.before, separate(held, input.beforeLists, 'quick'))
  assert.deepEqual(quick.after, separate(after, input.afterLists, 'quick'))
  assert.equal(quick.baselineDepth, undefined)
  assert.ok(phases.some((v) => v.startsWith('抽前快速试算')))
  assert.ok(phases.some((v) => v.startsWith('抽后快速试算')))
  assert.ok(!phases.some((v) => v.includes('整套光锥复核') || v.includes('乐观复核')))
  assert.deepEqual(
    r.before?.rows.map((r) => r.line),
    [wolf.id, ice.id],
  )
  assert.deepEqual(
    r.after?.rows.map((r) => r.line),
    [ice.id, wolf.id],
  )
})

test('仅算抽后 BOX 只对绝境生效，不给未测试的抽前状态记零分', () => {
  const input = inputs(held, [hero])
  const node = seasonTargets.find((t) => t.id === 'king-48-plight')!
  const stages: string[] = []
  const only = compareWarp(
    {
      ...input,
      nodes: [node],
      plightAfterOnly: true,
      beforeLists: [],
      afterLists: [[{ line: ice, target: node }]],
    },
    [],
    new Map(),
    (p) => stages.push(p.phase),
    (d, s, n) => {
      assert.ok(d.config.team.some((m) => m.id === hero.id && m.eidolon === 1))
      return {
        trials: Array.from({ length: n }, (): SeasonTrial => [0, null, null, 1]),
        damage: Array(n).fill(99),
      }
    },
  )
  assert.ok(only.afterOnly)
  assert.equal(only.before, undefined)
  assert.equal(only.fixed, undefined)
  assert.equal(only.stats.baseline, 0)
  assert.equal(only.after?.wins, 0)
  assert.ok(only.stats.changed > 0)
  assert.ok(stages.every((s) => s.startsWith('抽后')))
  const normal = compareWarp({ ...input, plightAfterOnly: true }, [], new Map(), () => {}, fake)
  assert.ok(normal.before && normal.after && !normal.afterOnly)
  assert.ok(normal.stats.baseline > 0)
})

test('同一抽卡方案不受勾选先后影响，不同星魂、叠影、档位、库存和绝境选项不串报告', () => {
  const key = (picks: WarpPick[]) => reportKey(held, picks, 'king-48-plight', '中', false)
  const orig = key([hero, light])
  assert.equal(orig, reportKey(held, [hero, light], 'king-48-plight', '中', false, 'wide'))
  assert.notEqual(orig, reportKey(held, [hero, light], 'king-48-plight', '中', false, 'quick'))
  assert.equal(orig, key([light, hero]))
  assert.notEqual(orig, key([{ ...hero, to: 2 }, light]))
  assert.notEqual(orig, key([hero, { ...light, copies: 2 }]))
  assert.notEqual(orig, key([hero, { ...light, to: 2 }]))
  assert.notEqual(orig, reportKey(held, [hero, light], 'king-48-normal', '中', false))
  assert.notEqual(orig, reportKey(held, [hero, light], 'king-48-plight', '中', true))
  assert.notEqual(orig, reportKey(held, [hero, light], 'king-48-plight', '高', false))
  assert.notEqual(
    orig,
    reportKey(setHero(held, '1003', 1), [hero, light], 'king-48-plight', '中', false),
  )
})

test('抽卡历史只回填当前库存能复现的配置，玩家补到目标星魂之后再复用抽后样本', () => {
  const input = inputs(held, [hero])
  const base = row(held, ice)
  const upgraded = virtualBox(held, [hero]).after
  const next = row(upgraded, ice, 0, 3800)
  const wrongCone = row(setConeCount(held, light.id, 1, 1), ice)
  const wearer = wrongCone.config.team.find((m) => m.id === hero.id)!
  wearer.cone = light.id
  wearer.rank = 1
  wrongCone.key = guideKey(wrongCone.stage, wrongCone.config)
  const wrongSeed = structuredClone(base)
  wrongSeed.config.seed++
  const cache: WarpHistory = new Map()
  for (const r of [base, next, wrongCone, wrongSeed])
    cache.set(warpKey(r, '中'), { trials: r.trials, damage: r.damage })
  cache.set(warpKey(base, '高'), { trials: base.trials, damage: base.damage })
  cache.set(warpKey(base, '中', false), { trials: [], damage: [], retry: false })
  cache.set('bad', { trials: [sample(0)], damage: [1] })
  const history = { rows: [], hints: {} }
  const read = (box: PersonalBox) => [...matchingWarpRows({ ...input, box }, history, cache)]
  assert.equal(read(held).length, 1)
  assert.equal(read(held)[0].added, 6)
  assert.deepEqual(read(held)[0].row.config, base.config)
  assert.equal(read(upgraded).length, 1)
  assert.deepEqual(read(upgraded)[0].row.config, next.config)
  assert.deepEqual(read(upgraded)[0].row.trials, next.trials)
  const recovered = recoverWarp(input, { rows: [base], hints: {} }, cache)
  assert.equal(recovered?.before?.score, 3200)
  assert.equal(recovered?.after?.score, 3800)
  assert.equal(recovered?.stats.changed, 0)
  assert.equal(
    recoverWarp({ ...input, picks: [{ ...hero, to: 2 }] }, { rows: [base], hints: {} }, cache),
    undefined,
  )
  const partial = row(held, ice, 0, 3200, 2)
  const extended = [...matchingWarpRows(input, { rows: [partial], hints: {} }, cache)]
  assert.equal(extended[0].added, 4)
  assert.equal(partial.trials.length, 2)
  cache.set(warpKey(base, '中'), { trials: partial.trials, damage: partial.damage })
  assert.ok([...matchingWarpRows(input, { rows: [base], hints: {} }, cache)].every((v) => !v.extend))
})

test('王棋与三骑士同星比较清场行动值，星数优先于速度，缺失清场时间不作零', () => {
  const king = seasonTargets.filter((t) => t.mode === 'king')
  for (const nodes of [king.slice(0, 3), king.slice(3, 4)]) {
    const rows = nodes.map((_, i) => ({
      ...row(held, ice),
      trials: [
        [3, null, 410 + i, 1],
        [3, null, 415 + i, 1],
      ] as SeasonTrial[],
    }))
    const plan = {
      rows,
      score: 3 * rows.length,
      turns: 0,
      won: true,
      sample: 0,
      count: 2,
      hits: 2,
      wins: 2,
    }
    const updated = structuredClone(plan)
    updated.rows[0].trials[0][2] = 390
    updated.rows[0].trials[1][2] = 390
    updated.rows[0].trials[1][0] = 2
    assert.deepEqual(pairedResults(nodes, plan, updated), { better: 1, same: 0, worse: 1, count: 2 })
    assert.equal(planAV(plan)! - planAV(updated)!, 20)
    updated.rows[0].trials[0][2] = null
    assert.equal(planAV(updated), null)
    assert.equal(pairedResults(nodes, plan, updated).better, 0)
  }
})

test('快速模式仅在同组已有已完成的广搜或全量成绩时跳过抽前，不给抽后扩大候选', () => {
  const actual = inputs(held, [hero])
  const input: WarpInputs = { ...actual, depth: 'quick' }
  const historical = row(held, ice, 0, 3990)
  for (const completed of ['wide', 'full'] as const) {
    const steps: string[] = []
    const r = compareWarp(
      input,
      [historical],
      new Map(),
      (p) => steps.push(p.phase),
      (d, s, n) => {
        assert.ok(!d.config.team.some((m) => m.id === hero.id && m.eidolon === 0))
        return fake(d, s, n)
      },
      undefined,
      {},
      completed,
    )
    assert.equal(r.before?.score, 3990)
    assert.equal(r.after?.score, 3800)
    assert.equal(r.stats.baseline, 0)
    assert.equal(r.baselineDepth, completed)
    assert.equal(r.depth, 'quick')
    assert.ok(!steps.some((s) => s.startsWith('抽前快速试算')))
    assert.ok(steps.some((s) => s.startsWith('抽后快速试算')))
  }
  const unrelated = compareWarp(
    input,
    [row(held, ice, 1)],
    new Map(),
    () => {},
    fake,
    undefined,
    {},
    'wide',
  )
  assert.equal(unrelated.baselineDepth, undefined)
  assert.ok(unrelated.stats.baseline > 0)
  const strict = compareWarp(
    { ...input, depth: 'wide' },
    [historical],
    new Map(),
    () => {},
    fake,
    undefined,
    {},
    'wide',
  )
  assert.equal(strict.baselineDepth, undefined)
  assert.ok(strict.stats.baseline > 0)
})
test('从快算升级到广搜会沿用实际编号，既有广搜再切快算也只取快算请求的前缀', () => {
  const input = inputs(held, [hero], 2)
  const cache: WarpHistory = new Map()
  const q = compareWarp({ ...input, depth: 'quick' }, [], cache, () => {}, fake)
  const w = compareWarp(input, [], cache, () => {}, fake)
  assert.ok(w.stats.cached > 0)
  const again = compareWarp(
    { ...input, depth: 'quick' },
    [],
    cache,
    () => {},
    () => assert.fail('已测编号不应重算'),
  )
  assert.deepEqual(again.before, q.before)
  assert.deepEqual(again.after, q.after)
})
