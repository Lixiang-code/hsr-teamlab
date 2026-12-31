import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { BossField } from '../src/engine/bossField'
import { kingHealth, kingStage, kingSummon } from '../src/engine/challengeKing'
import { EncounterState } from '../src/engine/encounter'
import { stageConfig } from '../src/engine/hall'
import {
  defaultConfig,
  defaultEncounter,
  querySchema,
  resolve,
  template,
  type Config,
  type EnemySpec,
} from '../src/engine/model'
import { optimize, run } from '../src/engine/rotation'
import { sampleBlock, unpack, width } from '../src/engine/samples'
import { stageSetup } from '../src/engine/stageSetup'
import { healthBars } from '../src/engine/stages'

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-5, a + ' / ' + b)
const field = (cfg: Config) => new EncounterState(cfg, cfg.team.map(resolve), 0)
const foe = (hp: number, enemyId?: string): EnemySpec => ({
  hp,
  spd: 1,
  toughness: 90,
  rawDamage: 0,
  weaknesses: [],
  ...(enemyId ? { enemyId } : {}),
})
function scene(): Config {
  return {
    ...defaultConfig(),
    team: ['1109', '1105', '1110', '1211'].map((id, i) => ({
      ...template(id, i === 0 ? 100 : 1),
      hp: 30000,
      start: 0,
      cone: '',
    })),
    strategy: 'auto',
    samples: 1,
    cycles: 1,
    encounter: defaultEncounter(),
  }
}
function check(cfg: Config, count = 1) {
  const team = cfg.team.map(resolve)
  const policy = optimize(cfg, team)
  const rows = sampleBlock(cfg, policy, 0, count, { speed: true })
  assert.equal(rows.length, (width(cfg) + 4) * count)
  const samples = Array.from({ length: count }, (_, i) => {
    const trace = run(cfg, team, policy, i, true)
    const silent = run(cfg, team, policy, i)
    const packed = unpack(cfg, rows, i)
    const f = trace.combat!
    assert.equal(f.endAV, trace.timeline.at(-1)!.av)
    assert.equal(silent.events.length, 0)
    assert.equal(silent.timeline.length, 0)
    for (const other of [silent.combat!, packed.combat!]) {
      for (const key of [
        'endAV',
        'remainingHP',
        'clearAV',
        'defeat',
        'mechanicLoss',
        'bossProgress',
        'bossAtZero',
        'spentCycles',
        'kingBalance',
      ] as const)
        assert.deepEqual(other[key], f[key], key)
      assert.deepEqual(
        other.waves?.map((w) => w.end),
        f.waves?.map((w) => w.end),
      )
    }
    for (let j = 0; j < 4; j++)
      assert.equal(rows[count * width(cfg) + 4 * i + j], silent.units[j].firstOrder)
    return trace
  })
  return samples[0]
}

test('绝境首领只累计实际回复，不把独立手计入主血条；首轮通关沿用最终值', () => {
  const cfg = querySchema.parse(
    JSON.parse(readFileSync(new URL('../examples/king-silver-e2.json', import.meta.url), 'utf8')),
  ).config
  const stage = kingStage('king-48-plight')!
  const initial = kingHealth(stage).initial
  const f = field(cfg)
  f.summonEnemy(kingSummon(stage, '5032023')!, 0)
  const start = f.result()
  assert.deepEqual(start.bossProgress, { remaining: initial, total: initial, phase: 1, phases: 3 })
  assert.ok(start.remainingHP > initial)
  // 扣除隐藏分后的二魂样例跨过 300 行动值，六魂样例保留首轮通关的边界。
  const late = check(cfg, 2).combat!
  assert.ok(late.endAV > 300 && late.clearAV === late.endAV)
  assert.ok(late.bossAtZero!.remaining > 0)
  assert.equal(late.bossProgress!.remaining, 0)
  assert.equal(cfg.team[0].id, '1506')
  cfg.team[0].eidolon = 6
  const result = check(cfg, 2).combat!
  const balance = result.kingBalance!
  assert.ok(result.endAV < 300)
  assert.equal(result.endAV, result.clearAV)
  assert.ok(balance.firstHeal > 0 && balance.hands > 0)
  assert.deepEqual(result.bossProgress, {
    remaining: 0,
    total: initial + balance.firstHeal + balance.laterHeal,
    phase: 3,
    phases: 3,
  })
  assert.deepEqual(result.bossAtZero, result.bossProgress)
})

test('历史王棋恰好 300 AV 的伤害不进入首轮快照，超时使用实际截止点', () => {
  // 保留王棋时钟，以单个无召唤、无转段目标隔离恰好 300 AV 的出手。
  const cfg = stageSetup({ ...defaultConfig(), strategy: 'auto' }, 'peak-10-normal')
  cfg.team = scene().team
  cfg.encounter!.waves = [[foe(10000000, '2004010')]]
  const r = check(cfg)
  const f = r.combat!
  assert.ok(r.events.some((e) => Math.abs(e.av - 300) < 1e-6 && e.damage > 0))
  assert.equal(f.endAV, 900)
  assert.equal(f.clearAV, null)
  near(f.bossAtZero!.remaining, f.bossAtZero!.total - r.damage300)
  near(f.bossProgress!.remaining, f.bossProgress!.total - r.total)
  assert.ok(f.bossAtZero!.remaining > f.bossProgress!.remaining)
})

test('末日读取主位和后续阶段，不把召唤物计入主血条，也不记录王棋快照', () => {
  const cfg = stageSetup(defaultConfig(), 'as-3023-4-1')
  const f = field(cfg)
  const bars = healthBars(cfg.encounter!.waves![0][f.bossSlot])
  const total = bars.reduce((v, hp) => v + hp, 0)
  f.foes[f.bossSlot].hp -= 123
  f.summonEnemy(foe(5000), f.bossSlot)
  const result = f.result()
  assert.deepEqual(result.bossProgress, {
    remaining: total - 123,
    total,
    phase: 1,
    phases: bars.length,
  })
  assert.ok(result.remainingHP > total)
  assert.equal(check(cfg).combat!.bossAtZero, undefined)
})

test('分组开战累加两组时间；第一组未过时，第二组首领候场，未到达的阶段全额保留', () => {
  const cfg = stageConfig(scene(), 'upper', { season: '117', floor: 1, separate: true, enabled: false })
  cfg.team = scene().team
  cfg.cycles = 1
  const second = { ...foe(10000000, '2024010'), phases: 2, phaseHP: [10000000, 13000000] }
  cfg.encounter!.waves = [[foe(1)], [second]]
  const reached = check(cfg).combat!
  assert.equal(reached.waves!.length, 2)
  assert.equal(reached.endAV, reached.waves![0].end! + 150)
  assert.equal(reached.clearAV, null)
  assert.equal(reached.bossProgress!.phase, 1)
  assert.equal(reached.bossProgress!.total, 23000000)
  assert.equal(reached.bossAtZero, undefined)
  cfg.encounter!.waves[0] = [foe(10000000)]
  const pending = check(cfg).combat!
  assert.equal(pending.endAV, 150)
  assert.ok(pending.remainingHP > 23000000)
  assert.deepEqual(pending.bossProgress, {
    remaining: 23000000,
    total: 23000000,
    phase: 0,
    phases: 2,
  })
})

test('多主位、独立分裂和通用靶均不猜测主首领，保留全场余血', () => {
  const cfg = scene()
  cfg.encounter!.waves = [[foe(1000000, '2004010'), foe(1000000, '2004020')]]
  const multi = check(cfg).combat!
  assert.equal(multi.bossProgress, undefined)
  assert.ok(multi.remainingHP > 0)
  cfg.encounter!.waves = [[foe(1000000, '8024010')]]
  assert.equal(field(cfg).result().bossProgress, undefined)
  assert.equal(field(stageSetup(defaultConfig(), 'rating-king')).result().bossProgress, undefined)
})

test('生命归零与机制离场在静默、详细及跨线程后仍可区分', (t) => {
  const cfg = scene()
  cfg.enemySpd = 500
  cfg.encounter!.rawDamage = 100000
  cfg.team = ['1104', '1003', '1202', '1002'].map((id) => ({ ...template(id, 1), start: 0 }))
  const wipe = check(cfg).combat!
  assert.equal(wipe.endAV, 100)
  assert.equal(wipe.defeat, true)
  assert.equal(wipe.mechanicLoss, undefined)
  t.mock.method(BossField.prototype, 'partyGone', () => true)
  const left = check(cfg).combat!
  assert.equal(left.endAV, 0)
  assert.equal(left.defeat, true)
  assert.equal(left.mechanicLoss, true)
  assert.equal(left.alive, true)
  assert.equal(left.clearAV, null)
})
