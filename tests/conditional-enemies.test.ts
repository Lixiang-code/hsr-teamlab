import assert from 'node:assert/strict'
import test from 'node:test'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  enemySchema,
  resolve,
  template,
  type Config,
  type EnemySpec,
} from '../src/engine/model'
import { EnemyBrain } from '../src/engine/enemyActions'
import { BossBrain } from '../src/engine/bossActions'
import { mocSeasons } from '../src/engine/moc'
import { EncounterState } from '../src/engine/encounter'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
const enemy = (
  enemyId: string,
  variant?: EnemySpec['variant'],
  extra: Partial<EnemySpec> = {},
): EnemySpec => ({
  enemyId,
  variant,
  hp: 100000,
  toughness: 100,
  spd: 200,
  rawDamage: 100,
  resistance: 0,
  effectRes: 0,
  weaknesses: [],
  ...extra,
})
function config(...spec: EnemySpec[]): Config {
  const team = ['1002', '1105', '1211', '1110'].map((id) => ({
    ...template(id, 1),
    atk: 2000,
    crit: 0,
    cd: 0,
    bonus: 0,
    hp: 20000,
    def: 1000,
    err: 100,
    cone: '',
    start: 0,
  }))
  return configSchema.parse({
    ...defaultConfig(),
    sp: 5,
    cycles: 4,
    enemyLevel: 80,
    team,
    strategy: 'auto',
    samples: 1,
    encounter: { ...defaultEncounter(), hitEnergy: 0, waves: [spec] },
  })
}
function play(cfg: Config) {
  const team = cfg.team.map(resolve),
    policy = candidates(team, false)[0]
  const result = run(cfg, team, policy, 0, true)
  assert.deepEqual({ ...result, events: [], timeline: [] }, run(cfg, team, policy, 0, false))
  return result
}

test('三个实验开关仅允许匹配的敌人，回生限单阶段，历史混沌的全部初始位置默认不带实验', () => {
  const matches: Record<NonNullable<EnemySpec['variant']>, string[]> = {
    spiderRam: ['1013010', '1012021'],
    armWait: ['1014010', '1012040'],
    deerRebirth: ['2024010'],
  }
  const ids = [...Object.values(matches).flat(), '1012020', '8001010']
  for (const [variant, allowed] of Object.entries(matches))
    for (const id of ids) {
      const spec = enemy(id, variant as EnemySpec['variant'], id === '2024010' ? { phases: 1 } : {})
      assert.equal(enemySchema.safeParse(spec).success, allowed.includes(id), id + ' ' + variant)
    }
  assert.ok(!enemySchema.safeParse(enemy('2024010', 'deerRebirth')).success)
  assert.ok(!enemySchema.safeParse(enemy('2024010', 'deerRebirth', { phases: 2 })).success)
  assert.ok(enemySchema.safeParse(enemy('2024010', 'deerRebirth', { phaseHP: [10000] })).success)
  for (const season of mocSeasons)
    for (const floor of season.floors)
      for (const enemy of [...floor.upper, ...floor.lower].flat()) assert.equal(enemy.variant, undefined)
})

test('召唤蜘蛛默认定时后自爆，实验首动单攻后再进入原循环，普通蜘蛛照常首动冲撞', () => {
  const ordinary = new EnemyBrain('1012020')
  assert.equal(ordinary.next()[0].name, '冲撞')
  const baseline = play(config(enemy('1012021')))
  const sample = play(config(enemy('1012021', 'spiderRam')))
  assert.deepEqual(
    baseline.events.map((x) => [x.action, x.av]),
    [
      ['定时模块', 50],
      ['自爆模块', 100],
    ],
  )
  assert.deepEqual(
    sample.events.map((x) => [x.action, x.av]),
    [
      ['冲撞', 50],
      ['定时模块', 100],
      ['自爆模块', 150],
    ],
  )
  const first = sample.events[0]
  assert.equal(first.frame!.incoming, 100 * 2 * 0.5)
  assert.equal(first.frame!.victims!.length, 1)
  assert.equal(first.frame!.victims![0].energy, 15)
  assert.equal(sample.combat!.enemyTurns, baseline.combat!.enemyTurns + 1)
  assert.equal(sample.combat!.chain, 0)
  assert.equal(sample.combat!.clearAV, 150)
  const spider = new EnemyBrain('1012021')
  const context = { variant: 'spiderRam' } as const
  spider.next(context)
  spider.next(context)
  assert.equal(spider.interrupt(), true)
  assert.equal(spider.next(context)[0].name, '定时模块')
})

test('灰熊实际召唤的两只蜘蛛各自取得变体，不改变灰熊的初始爆裂指令', () => {
  for (const variant of [undefined, 'spiderRam'] as const) {
    const r = play(config(enemy('1013010', variant)))
    assert.equal(r.events[0].action, '爆裂指令')
    const children = r.events.filter((x) => x.frame?.enemyId === '1012021')
    for (const slot of [2, 3]) {
      const timeline = children.filter((x) => x.frame?.targetNumber === slot).map((x) => x.action)
      assert.deepEqual(timeline, variant ? ['冲撞', '定时模块', '自爆模块'] : ['定时模块', '自爆模块'])
    }
  }
})

test('机械臂等待只占一次自然行动，不造成伤害、回能或拘束，过载起爆整体顺延一动', () => {
  const baseline = play(config(enemy('1012040')))
  const sample = play(config(enemy('1012040', 'armWait')))
  const waiting = sample.events[0]
  assert.equal(waiting.action, '等待指令')
  assert.equal(waiting.frame!.incoming, 0)
  assert.equal(waiting.frame!.victims, undefined)
  assert.deepEqual(waiting.energyTeam, [0, 0, 0, 0])
  assert.ok(!waiting.frame!.enemies![0].status?.some((x) => x.includes('拘束')))
  assert.deepEqual(
    sample.events.slice(1).map((x) => [x.action, x.av]),
    baseline.events.map((x) => [x.action, x.av + 50]),
  )
  assert.equal(sample.combat!.enemyTurns, baseline.combat!.enemyTurns)
  assert.equal(sample.combat!.clearAV, 250)
  const brain = new BossBrain('1012040')
  const context = { variant: 'armWait' } as const
  assert.equal(brain.next(context)[0].name, '等待指令')
  assert.equal(brain.charging, false)
  assert.equal(brain.next(context)[0].name, '巨掌之间')
})

test('史瓦罗只把等待实验传给新机械臂，本体首回合仍正常出手', () => {
  for (const variant of [undefined, 'armWait'] as const) {
    const r = play(config(enemy('1014010', variant)))
    assert.equal(r.events[0].action, '驱逐拳击')
    const arm = r.events.filter((e) => e.frame?.enemyId === '1012040')
    assert.equal(arm[0].action, variant ? '等待指令' : '巨掌之间')
    assert.equal(arm.filter((e) => e.action === '等待指令').length, Number(!!variant))
    assert.ok(!r.events.some((e) => e.frame?.enemyId === '1014010' && e.action === '等待指令'))
  }
})

test('玄鹿回生试算按同一敌人两次回复，上限不改变，前两次清零不误判通关与回能', () => {
  for (const variant of [undefined, 'deerRebirth'] as const) {
    const c = config(enemy('2024010', variant, { spd: 1, hp: 100, phases: 1 }))
    c.team[0].spd = 125
    const r = play(c)
    const hits = r.events.filter((x) => x.slot === 0)
    assert.deepEqual(
      hits.map((x) => x.energy),
      variant ? [30, 60, 100] : [40],
    )
    assert.equal(r.total, variant ? 300 : 100)
    assert.equal(r.combat!.kills, 1)
    assert.equal(r.combat!.clearAV, variant ? 240 : 80)
    assert.equal(r.combat!.waves![0].enemies[0].killAV, r.combat!.clearAV)
    const heals = r.events.filter((x) => x.action === '回生')
    assert.equal(heals.length, variant ? 2 : 0)
    for (const [i, h] of heals.entries()) {
      assert.equal(h.av, hits[i].av)
      assert.equal(h.damage, 0)
      assert.equal(h.frame!.enemyHeal, 100)
      assert.equal(h.frame!.enemies![0].maxHP, 100)
      assert.equal(h.frame!.enemyHP, 100)
      assert.ok(h.frame!.enemies![0].status?.includes('回生实验 ' + (i + 1) + '/2'))
    }
  }
})

test('玄鹿回生只按实际实例扣除，群体目标预检查不能借用当前焦点，两波重新计数', () => {
  const deer = enemy('2024010', 'deerRebirth', { phases: 1, hp: 100 })
  const c = config(enemy('8001010'), deer)
  const f = new EncounterState(c, c.team.map(resolve), 0)
  assert.equal(f.passives.willRebirth(1), true)
  assert.equal(f.passives.willRebirth(0), false)
  assert.equal(f.passives.willRebirth(-1), false)
  f.select(1)
  assert.equal(f.passives.deerRebirth(), false)
  for (let i = 1; i <= 3; i++) {
    f.deal('direct', 100, 10 * i)
    assert.equal(f.passives.deerRebirth(), i < 3)
    assert.equal(f.passives.rebirthCount(), Math.min(i, 2))
    assert.equal(f.passives.deerRebirth(), false)
  }
  const cfg = config({ ...deer, spd: 1 })
  cfg.team[0].spd = 125
  cfg.encounter!.waves!.push([{ ...deer, spd: 1 }])
  const r = play(cfg)
  assert.deepEqual(
    r.events.filter((x) => x.action === '回生').map((x) => x.frame!.wave),
    [1, 1, 2, 2],
  )
  assert.deepEqual(
    r.combat!.waves!.map((w) => [w.kills, w.damage]),
    [
      [1, 300],
      [1, 300],
    ],
  )
})

test('即使手动向历史混沌位置注入实验值，敌方状态机也不会开启剧情回生、等待或冲撞', () => {
  for (const spec of [
    enemy('2024010', 'deerRebirth', { phases: 1 }),
    enemy('1012040', 'armWait'),
    enemy('1012021', 'spiderRam'),
  ]) {
    const cfg = config(spec)
    cfg.encounter!.moc = { season: '1009', floor: 12, side: 'upper', effect: 'break', enabled: false }
    const f = new EncounterState(cfg, cfg.team.map(resolve), 0)
    assert.equal(f.passives.context().variant, undefined)
    assert.equal(f.passives.willRebirth(), false)
    const action = f.foe.brain!.next(f.passives.context())[0]
    assert.ok(!['回生', '等待指令', '冲撞'].includes(action.name))
  }
})
