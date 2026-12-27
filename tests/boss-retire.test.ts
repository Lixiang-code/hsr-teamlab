import test from 'node:test'
import assert from 'node:assert/strict'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
  type EnemySpec,
} from '../src/engine/model'
import { enemyPreset } from '../src/engine/enemyCatalog'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

function member(id: string, spd = 1) {
  return {
    ...template(id, spd),
    atk: 1000,
    hp: 10000,
    def: 1000,
    crit: 0,
    cd: 0,
    bonus: 0,
    start: 0,
    err: 100,
    cone: '',
  }
}

function trial(leader: string, waves: EnemySpec[][], cycles = 1, eidolon = 0) {
  const cfg = configSchema.parse({
    ...defaultConfig(),
    samples: 1,
    seed: 2026,
    cycles,
    sp: 5,
    enemyLevel: 90,
    strategy: 'auto',
    team: [{ ...member(leader, 100), eidolon }, member('1105'), member('1110'), member('1211')],
    // 直接选择 1 生命的首领，单独检验雕塑撤退和击杀收益。
    encounter: { ...defaultEncounter(), priority: 'low', waves },
  })
  const team = cfg.team.map(resolve)
  const policy = candidates(team, false)[0]
  const result = run(cfg, team, policy, 0, true)
  assert.deepEqual({ ...result, events: [], timeline: [] }, run(cfg, team, policy, 0, false))
  return result
}

const statues = () => ({ ...enemyPreset('3024010', 90), hp: 1, phases: 1 })
const slowKafka = () => ({ ...enemyPreset('2004010', 90), hp: 1000, spd: 1 })

test('扩散击杀银枝后，存活雕塑立即退场。末帧不保留雕塑残血，也不改写上一帧', () => {
  const r = trial('1003', [[statues()]])
  const prev = r.events.at(-2)!,
    end = r.events.at(-1)!
  assert.equal(end.action, '战技')
  assert.equal(end.frame?.enemyHP, 0)
  assert.ok(end.damage > 1, '姬子的扩散需实际命中一件雕塑')
  assert.equal(prev.frame?.enemies?.length, 3)
  assert.ok(prev.frame!.enemies!.slice(1).every((x) => x.hp > 0 && !x.retired))
  assert.deepEqual(
    end.frame?.enemies?.map((x) => [x.hp, !!x.retired]),
    [
      [0, false],
      [0, true],
      [0, true],
    ],
  )
  assert.equal(r.combat!.clearAV, end.av)
  assert.equal(r.combat!.kills, 1)
  assert.equal(r.combat!.remainingHP, 0)
  assert.deepEqual(
    r.combat!.waves![0].enemies.map((x) => x.killAV),
    [end.av, null, null],
  )
})

test('被攻击过的雕塑随首领离场不触发击杀回能，下一波保留正确的能量', () => {
  const r = trial('1003', [[statues()], [slowKafka()]])
  const actions = r.events.filter((e) => e.slot === 0)
  assert.equal(actions.length, 2)
  const [first, second] = actions
  const before = r.events[r.events.indexOf(first) - 1].energyTeam[0]
  assert.equal(before, 15)
  assert.equal(first.energy, before + 30 + 10, '战技回能 30，仅击杀银枝回能 10')
  assert.equal(second.energy, first.energy + 30)
  assert.deepEqual([first.frame?.wave, second.frame?.wave], [1, 2])
  assert.deepEqual(
    r.combat!.waves!.map((w) => w.kills),
    [1, 0],
  )
  assert.equal(r.timeline.flatMap((t) => t.stages).filter((x) => x.label === '击杀判定').length, 1)
  assert.deepEqual(
    first.frame!.enemies!.slice(1).map((x) => x.retired),
    [true, true],
  )
})

test('普通单攻击杀首领只领取一次击杀奖励，未命中的雕塑同样退场', () => {
  const r = trial('1109', [[statues()]])
  const end = r.events.at(-1)!
  assert.equal(end.damage, 1)
  assert.equal(end.energy, r.events.at(-2)!.energyTeam[0] + 30 + 10)
  assert.equal(end.frame!.enemies!.filter((x) => x.retired && x.hp === 0).length, 2)
  assert.equal(r.combat!.kills, 1)
})

test('毁灭开拓者六魂不把转阶段视为击杀，未击破时叠层与平行基线一致', () => {
  function phase(hp: number) {
    return trial('8001', [[{ ...enemyPreset('1005010', 90), phaseHP: [hp, 100000], spd: 1 }]], 3, 6)
  }
  const result = phase(1),
    baseline = phase(100000)
  const [first, second] = result.events.filter((x) => x.slot === 0)
  const [base1, base2] = baseline.events.filter((x) => x.slot === 0)
  assert.equal(result.combat!.phases?.length, 1)
  assert.equal(result.combat!.kills, 0)
  assert.equal(result.combat!.breakAV, null)
  assert.equal(first.energy, base1.energy)
  assert.equal(second.energy, base2.energy)
  assert.match(second.reason, /击破叠层 0\/2/)
  assert.equal(second.damage, base2.damage)
})
