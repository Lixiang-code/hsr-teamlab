import assert from 'node:assert/strict'
import test from 'node:test'
import {
  baseStages,
  benchPair,
  benchRow,
  isolatedShot,
  shot,
  specs,
  type Spec,
} from '../scripts/boardRound'
import { teamOutfits } from '../src/engine/benchKits'
import { EncounterState } from '../src/engine/encounter'
import { lineups } from '../src/engine/lineups'
import { resolve } from '../src/engine/model'
import { RoleMeter } from '../src/engine/roleMeter'
import { benchGrades, benchModes, buildParty, sprintModes } from '../src/engine/teamBench'

const wolf = lineups.find((l) => l.id === 'wolf-aha')!

test('按需生成分金候选，跨档位、重读名册都保留原配前缀和全局编号', () => {
  const a = specs()
  assert.equal(a.length, lineups.length * benchGrades.length)
  for (const i of [0, 1, 2, 3, a.length - 1]) {
    const s = a[i]
    assert.equal(s.index, i)
    assert.equal(s.line, lineups[Math.floor(i / benchGrades.length)])
    assert.equal(s.g, i % benchGrades.length)
    assert.deepEqual(s.options, teamOutfits(s.line, benchGrades[s.g]))
    assert.equal(s.options, s.options)
  }
  const b = specs()
  assert.notEqual(a[0].options, b[0].options)
  assert.deepEqual(a[0].options, b[0].options)
})

test('速通仅旁观最后敌人锁血分歧，前波击杀或剩 1 点不会触发，剩余小数也必须回退', () => {
  const cfg = buildParty(wolf, 'sprint-moc', '低')
  const meter = new RoleMeter()
  const stamp = (meter.ratingWindow = { diverged: false })
  const f = new EncounterState(cfg, cfg.team.map(resolve), 0)
  f.life.roleMeter = meter
  const wipeOthers = () => {
    for (const x of f.foes.slice(1)) x.hp = 0
  }
  wipeOthers()
  assert.ok(f.moreWaves)
  f.deal('direct', f.hp + 5000, 50, true)
  assert.equal(stamp.diverged, false)
  f.nextWave(50)
  assert.ok(!f.moreWaves)
  wipeOthers()
  f.deal('direct', f.hp - 1, 200, true)
  assert.equal(stamp.diverged, false)
  f.deal('direct', 0.25, 201, true)
  assert.equal(stamp.diverged, true)
  assert.equal(f.hp, 0.75)
})

test('低配速通跨过 300，顶配提前清场。合跑与回退均逐列匹配独立的角色、伤害和生存记录', () => {
  for (const [g, i, reused] of [
    [0, 1, true],
    [2, 0, false],
  ] as const) {
    const pair = benchPair(wolf, g, {}, i, 0)
    assert.equal(pair.reused, reused)
    assert.deepEqual(pair.rating, isolatedShot(wolf, g, {}, benchModes[i], 0))
    assert.deepEqual(pair.sprint, isolatedShot(wolf, g, {}, sprintModes[i], 0))
    assert.notEqual(pair.rating.role, pair.sprint.role)
    assert.equal(pair.rating.role?.[9], null)
    assert.equal(pair.sprint.role?.[9], pair.sprint.bestAV)
  }
})
test('部分续算只补指定列，缺失两列时才合跑，不覆盖旧列', () => {
  const spec: Spec = { line: wolf, g: 0, options: [{}], index: 0 }
  const old = baseStages.map((_, i) => ({
    sample: 0,
    bestAV: null,
    bestTurn: null,
    damage300: i,
    score: null,
    intact: true,
    wipe: false,
    kills: 0,
  }))
  const refresh = new Set<string>([benchModes[0], sprintModes[1], benchModes[2], sprintModes[2]])
  const result = benchRow(spec, 0, 0, old, refresh)
  assert.equal(result.runs, refresh.size)
  baseStages.forEach((stage, j) => {
    if (!refresh.has(stage)) assert.equal(result.rows[j], old[j])
    else assert.deepEqual(result.rows[j], isolatedShot(wolf, 0, {}, stage, 0))
  })
})
test('同一正式输入在切样本、改场地增益、开启乐观和主属性试探后保持独立', () => {
  const stage = 'king-48-plight'
  const boost = wolf.team.map(() => ({ atkPct: 10, spd: 25, err: 15 }))
  for (const tail of [
    [0, 'chortle'],
    [1, 'cleanup'],
    [0, 'chortle', true],
    [0, 'chortle', true, undefined, boost],
    [0, 'chortle'],
    [1, 'chortle'],
  ] as const) {
    const args: Parameters<typeof shot> = [wolf, 1, {}, stage, ...tail]
    assert.deepEqual(shot(...args), isolatedShot(...args))
  }
})
