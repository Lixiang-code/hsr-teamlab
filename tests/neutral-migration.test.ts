import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import snapshot from '../src/engine/legacyNeutral.json'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  querySchema,
  type Config,
  type EnemySpec,
} from '../src/engine/model'
import { challengeCycles, getStage } from '../src/engine/stages'

const modes = ['moc', 'pf', 'as', 'king'] as const
const types = ['avg', 'rating', 'sprint'] as const

function saved(mode: (typeof modes)[number], type: (typeof types)[number]): Config {
  const old = snapshot[mode]
  return {
    ...defaultConfig(),
    enemyLevel: old.level,
    cycles: challengeCycles(type === 'avg' ? old.limit : 300),
    seed: 8271,
    encounter: {
      ...defaultEncounter(),
      challenge: type + '-' + mode,
      waveRule: 'continuous',
      waves: structuredClone(old.waves) as EnemySpec[][],
      priority: 'low',
    },
  }
}

function checkTarget(input: Config) {
  const target = getStage(input.encounter!.challenge)!
  assert.equal(input.enemyLevel, target.level)
  assert.equal(input.cycles, challengeCycles(target.limit))
  assert.deepEqual(input.encounter!.waves, target.waves)
  assert.notEqual(input.encounter!.waves, target.waves)
  assert.deepEqual(configSchema.parse(input), input)
}

test('四类旧面板能迁移为对应的通用、锁血和速通靶，保留手动队伍与设置', () => {
  for (const mode of modes)
    for (const type of types) {
      const original = saved(mode, type)
      const before = structuredClone(original)
      const migrated = configSchema.parse(original)
      checkTarget(migrated)
      assert.equal(migrated.encounter!.challenge, type + '-' + mode)
      assert.equal(migrated.encounter!.priority, 'low')
      assert.equal(migrated.seed, before.seed)
      assert.deepEqual(migrated.team, before.team)
      assert.deepEqual(original, before)

      for (const unit of original.encounter!.waves!.flat()) delete unit.enemyId
      if (type === 'sprint') assert.equal(configSchema.safeParse(original).success, false)
      else checkTarget(configSchema.parse(original))
    }
})

test('旧靶只接受完整匹配，不吞掉手改面板、缺失敌人或冒用的实关编号', () => {
  for (const change of [
    (c: Config) => c.enemyLevel++,
    (c: Config) => c.cycles++,
    (c: Config) => c.encounter!.waves![1][1].hp++,
    (c: Config) => c.encounter!.waves![0][1].weaknesses.pop(),
    (c: Config) => delete c.encounter!.waves![0][2].enemyId,
    (c: Config) => c.encounter!.waves!.at(-1)!.pop(),
    (c: Config) => (c.encounter!.challenge = 'rating-moc'),
    (c: Config) => (c.encounter!.challenge = 'pf-2028-4-upper'),
    (c: Config) => (c.encounter!.waveRule = 'memory' as const),
  ]) {
    const old = saved('pf', 'rating')
    change(old)
    assert.equal(configSchema.safeParse(old).success, false)
  }
  const custom = saved('moc', 'rating')
  delete custom.encounter!.challenge
  custom.encounter!.waves![1][0].hp++
  assert.deepEqual(configSchema.parse(custom), custom)
})

test('旧示例的主方案、对照和联合选人输入都能读取当前靶', () => {
  const example = (id: string) =>
    JSON.parse(readFileSync(new URL('../examples/' + id + '.json', import.meta.url), 'utf8'))
  for (const id of [
    'ratings-0',
    'ratings-1',
    'ratings-2',
    'rush-acheron',
    'rush-fire',
    'speed-duo',
    'speed-silver',
    'study-neutral',
    'study-ex-acheron',
    'study-ex-luna',
    'study-ex-yuan',
  ]) {
    const q = querySchema.parse(example(id))
    checkTarget(q.config)
    if (q.baseline) checkTarget(q.baseline)
  }
  checkTarget(configSchema.parse(example('joint-e1').input))
})
