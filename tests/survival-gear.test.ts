import test from 'node:test'
import assert from 'node:assert/strict'
import { sameOutfit } from '../src/engine/benchKits'
import { lineupById } from '../src/engine/lineups'
import { configSchema, defaultConfig, resolve } from '../src/engine/model'
import { optimisticConfig, outlook } from '../src/engine/optimistic'
import { newMember, savedKit } from '../src/engine/relics'
import { mainStats, presets, subKeys } from '../src/engine/relicTypes'
import { buildParty } from '../src/engine/teamBench'
import {
  maxSurvivalHP,
  restoreSurvivalGear,
  survivalGear,
  survivalLabel,
} from '../src/engine/survivalGear'

const line = lineupById.get('rush-seele-fox')!
const base = buildParty(line, 'rating-moc', '低')
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, a + ' 与 ' + b + ' 不一致')

test('欠血上限仅包含可以换掉的攻击主词条或属性球，排除速度鞋、充能绳和已有生存主词条', () => {
  assert.equal(maxSurvivalHP(defaultConfig(), 0), 0)
  const hp = (resolve(base.team[0]).baseHp * mainStats.hpPct) / 100
  close(maxSurvivalHP(base, 0, 1), hp)
  close(maxSurvivalHP(base, 0), 2 * hp)
  close(maxSurvivalHP(base, 0, 3), 2 * hp)
  assert.equal(maxSurvivalHP(base, 0, 0), 0)
  const ellen = buildParty(lineupById.get('ellen-spark')!, 'rating-pf', '中')
  close(maxSurvivalHP(ellen, 0), (resolve(ellen.team[0]).baseHp * mainStats.hpPct) / 100)
  const wolf = buildParty(lineupById.get('wolf-aha')!, 'rating-moc', '低')
  assert.equal(maxSurvivalHP(wolf, 0), 0)
  assert.deepEqual(survivalGear(wolf, 0, 100), [])
  assert.deepEqual(survivalGear(base, 0, 0), [])
  assert.deepEqual(survivalGear(base, 0, NaN), [])
  assert.deepEqual(survivalGear(base, -1, 100), [])
})

test('不足一件和接近两件的主C欠血，按相同预算重新分配副属性并保持队友、光锥和站位', () => {
  const initial = structuredClone(base)
  const before = resolve(base.team[0])
  const single = survivalGear(base, 0, 50)
  const pair = survivalGear(base, 0, maxSurvivalHP(base, 0, 1) * 1.7)
  assert.ok(single.length >= 1 && single.length <= 2)
  assert.ok(pair.length >= 1 && pair.length <= 2)
  assert.ok(single[0].gain > 50)
  assert.equal(single[0].pieces, 1)
  assert.equal(pair[0].pieces, 2)
  assert.ok(pair[0].gain > single[0].gain)
  for (const item of [...single, ...pair]) {
    const config = item.config
    assert.ok(configSchema.safeParse(config).success)
    const m = config.team[0]
    assert.equal(m.relicFit!.grade, '低')
    assert.deepEqual(config.team.slice(1), base.team.slice(1))
    assert.deepEqual(config.encounter, base.encounter)
    for (const field of [
      'id',
      'cone',
      'rank',
      'eidolon',
      'start',
      'set1',
      'set2',
      'planar',
      'relicRole',
    ] as const)
      assert.equal(m[field], base.team[0][field])
    const after = resolve(m)
    const lv = 200 + 10 * config.enemyLevel
    close(item.gain, (after.hp * (lv + after.def)) / (lv + before.def) - before.hp)
    assert.ok(item.attackLoss >= 0 && item.attackLoss <= 1)
    assert.ok(item.gain > 0)
    const kit = savedKit(m)!
    assert.deepEqual(kit.budget, presets[0])
    assert.equal(kit.pieces.length, 6)
    for (const piece of kit.pieces)
      for (const key of subKeys) if (piece.main === key) assert.equal(piece.subs[key], 0)
    assert.equal(
      kit.pieces.filter((p) => p.main === 'hpPct' || p.main === 'defPct').length,
      item.pieces,
    )
    assert.equal(survivalLabel(item.token).split(' / ').length, item.pieces)
    const roles = { $survival: JSON.parse(JSON.stringify(item.token)) as string }
    assert.ok(!sameOutfit(line.team, {}, roles))
    assert.ok(sameOutfit(line.team, roles, { ...roles }))
    assert.deepEqual(buildParty({ ...line, roles }, 'rating-moc', '低'), config)
    assert.deepEqual(restoreSurvivalGear(base, item.token), config)
  }
  assert.deepEqual(base, initial)
})

test('仅位面球可调整时比较同一档生命与防御，真实试装保留速度鞋和充能绳', () => {
  const cfg = buildParty(lineupById.get('ellen-spark')!, 'rating-pf', '中')
  const fits = survivalGear(cfg, 0, 10)
  assert.deepEqual(fits.map((f) => survivalLabel(f.token)).sort(), ['生命球', '防御球'].sort())
  assert.ok(fits[0].attackLoss <= fits[1].attackLoss)
  for (const { config } of fits) {
    const f = config.team[0].relicFit!
    assert.equal(f.mains[1], 'spd')
    assert.equal(f.mains[3], 'err')
    assert.equal(f.grade, '中')
    assert.deepEqual(savedKit(config.team[0])!.budget, presets[1])
  }
  const manual = structuredClone(cfg)
  manual.team[0].relicFit!.manualMains = true
  assert.equal(maxSurvivalHP(manual, 0), 0)
  assert.deepEqual(survivalGear(manual, 0, 10), [])
  delete manual.team[0].relicFit!.manualMains
  manual.team[0].manualFields = ['spd']
  assert.equal(maxSurvivalHP(manual, 0), 0)
  assert.deepEqual(survivalGear(manual, 0, 10), [])
})

test('序列化试装拒绝换人、换档、覆盖第三件或伪造副词条及道具花费', () => {
  const chosen = survivalGear(base, 0, 50)[0]
  const token = chosen.token
  const screened = optimisticConfig(base)
  assert.ok(outlook(screened))
  assert.equal(outlook(restoreSurvivalGear(screened, token)), undefined)
  assert.throws(() => restoreSurvivalGear(buildParty(line, 'rating-moc', '高'), token))
  assert.throws(() =>
    restoreSurvivalGear({ ...base, team: [newMember('1002'), ...base.team.slice(1)] }, token),
  )
  assert.throws(() => restoreSurvivalGear(base, 'x'.repeat(3000)))
  const patch = (changes: object) => JSON.stringify({ ...JSON.parse(token), ...changes })
  for (const changes of [
    { v: 42 },
    { code: 'hhh' },
    { code: '---' },
    { role: 'bogus' },
    { packed: null },
  ])
    assert.throws(() => restoreSurvivalGear(base, patch(changes)))
  const invalid = JSON.parse(token)
  invalid.packed.values[0] = 1
  assert.throws(() => restoreSurvivalGear(base, JSON.stringify(invalid)), /副属性/)
  const spent = JSON.parse(token)
  spent.packed.spend[4].crafts[0]++
  assert.throws(() => restoreSurvivalGear(base, JSON.stringify(spent)), /预算/)
})
