import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  defaultEncounter,
  defaultConfig,
  configSchema,
  resolve,
  enemySchema,
  type EnemySpec,
} from '../src/engine/model'
import { enemyPreset } from '../src/engine/enemyCatalog'
import { EncounterState } from '../src/engine/encounter'
import { BossBrain, type BossMove } from '../src/engine/bossActions'
import type { Hooks } from '../src/engine/bossField'
import { Afflictions } from '../src/engine/afflictions'
import { candidates } from '../src/engine/strategy'
import { run } from '../src/engine/rotation'

const eye = '4015011',
  tomb = '4035010'
const partial = (id: string, v: Partial<EnemySpec> = {}) => ({ ...enemyPreset(id, 90), hp: 2e6, ...v })
function create(id: string, phase: number, v: Partial<EnemySpec> = {}) {
  const c = configSchema.parse({
    ...defaultConfig(),
    cycles: 7,
    enemyLevel: 90,
    strategy: 'auto',
    samples: 1,
    encounter: { ...defaultEncounter(), waves: [[partial(id, v)]] },
  })
  const team = c.team.map(resolve),
    f = new EncounterState(c, team, 0),
    life = f.life
  const b = f.foe.brain as BossBrain
  const notes: string[] = [],
    hits: { j: number; n: number; kind: string }[] = [],
    full: number[] = []
  const afflictions = new Afflictions(team, life, 42, 0, { res: () => 0, delay: () => {} })
  const hooks: Hooks = {
    av: 0,
    afflictions,
    point: () => {},
    heroBonus: () => {},
    heroBarrier: () => {},
    cleanse: () => {},
    heroHit: () => {},
    advance: () => {},
    spawn: (s) => {
      f.summonEnemy(enemyPreset(s, 90))
    },
    collateral: () => {},
    note: (k, msg) => notes.push(k + ' ' + msg),
    readyUlt: (i) => full.push(i),
    support: (j, n, name, kind) => {
      const prev = f.index
      f.select(j)
      hits.push({ j, n: f.deal('chain', n, hooks.av), kind })
      f.select(prev)
    },
  }
  life.hooks = {
    absent: (i) => f.boss.eclipsed3(i),
    rescue: (i) => f.boss.eclipse3(i),
    hpBonus: (i) => f.boss.rainbowHP3(i),
    healCap: (i) => afflictions.capped(i),
    onLose: (i, n, k) => f.boss.lose3(i, n, k),
  }
  const act = (m: BossMove) => {
    f.boss.before(m, 0, hooks)
    for (const key of m.summon ?? []) hooks.spawn(key)
    f.boss.after(m, hooks)
  }
  b.opening().forEach(act)
  for (let j = 1; j < phase; j++) {
    f.foe.hp = 0
    f.advancePhase(0, 10 * j).forEach(act)
  }
  return { c, f, life, b, hooks, hits, full, notes, act }
}
const close = (x: number, y: number) => assert.ok(Math.abs(x - y) < 1e-5, x + ' 与 ' + y + ' 不一致')
test('周本校准只接受对应的模板，声援等待可为零但间隔不可为零', () => {
  assert.ok(!enemySchema.safeParse(partial(eye, { ironAid: { first: 2 } })).success)
  assert.ok(!enemySchema.safeParse(partial(tomb, { rainbow: { loss: 10 } })).success)
  assert.ok(!enemySchema.safeParse(partial(tomb, { ironAid: { interval: 0 } })).success)
  assert.ok(enemySchema.safeParse(partial(tomb, { ironAid: { first: 0 } })).success)
  assert.ok(!enemySchema.safeParse(partial(eye, { rainbow: { initial: 201 } })).success)
})
test('晨昏之眼第三阶段才替换致命结果，未校准的虹彩不产生额外治疗', () => {
  const early = create(eye, 2),
    late = create(eye, 3)
  early.life.hp[0] = 0
  assert.equal(early.f.boss.eclipse3(0), false)
  late.life.strikeBatch(1, { target: 0, kind: 'single', raw: 1e7, fixedTarget: true }, 90)
  assert.equal(late.life.hp[0], 1)
  assert.ok(late.f.boss.blocked(0) && late.f.boss.gripped(0) && late.f.boss.eclipsed3(0))
  assert.equal(late.hooks.afflictions.capped(0), 0)
  assert.equal(late.life.heal(1, 0, 100000, 'skill'), 0)
  late.f.boss.after({ kind: 'prepare', name: '张怖寂魔眼', element: '', mult: 0 }, late.hooks)
  assert.ok(late.f.boss.actorState(0).includes('黑蚀'))
  assert.equal(late.life.healed, 0)
})
test('整次群攻结算完才能释放虹彩。全员黑蚀仍失败，不能在两次受击之间救人', () => {
  const { f, b, life, hooks, notes } = create(eye, 3, { rainbow: { initial: 200, heal: 10000 } })
  life.strikeBatch(2, { kind: 'aoe', raw: 1e7 }, 90)
  f.boss.after(b.next()[0], hooks)
  assert.ok(f.boss.lostAll())
  assert.equal(f.result().defeat, true)
  assert.equal(f.result().clearAV, null)
  assert.equal(life.healed, 0)
  assert.ok(!notes.some((t) => t.includes('解除 4 名黑蚀')))
})
test('虹彩一次消耗100，解除黑蚀、固定抬上限和治疗，奋起只覆盖两个完整普通回合', () => {
  const { f, life, hooks } = create(eye, 3, {
    rainbow: { initial: 80, action: 20, maxHP: 100, heal: 250, regen: 30 },
  })
  const before = life.max[0]
  life.strikeBatch(2, { kind: 'single', raw: 1e6, target: 0, fixedTarget: true }, 90)
  assert.ok(f.boss.eclipsed3(0))
  f.boss.heroTurn(1, hooks)
  f.boss.command(1, 'skill', [], 1, hooks)
  f.boss.onHeroEnd(1, hooks)
  assert.ok(!f.boss.eclipsed3(0))
  close(life.max[0], before + 100)
  close(life.hp[0], 251)
  assert.equal(f.boss.bonus3(0), 50)
  assert.equal(f.boss.bonus3(1), 50)
  for (let n = 1; n <= 2; n++) {
    f.boss.heroTurn(0, hooks)
    close(life.hp[0], 251 + n * 30)
    f.boss.onHeroEnd(0, hooks)
    assert.equal(f.boss.bonus3(0), n === 2 ? 0 : 50)
  }
  assert.equal(f.boss.bonus3(1), 50)
  f.boss.newWave()
  assert.equal(f.boss.bonus3(1), 0)
  close(life.max[0], before)
})
test('虹彩按实际扣血占个人最大生命的比例充能，不将护盾吸收与同段溢出重复计入', () => {
  const { f, life, hooks } = create(eye, 3, { rainbow: { initial: 60, loss: 100, heal: 123 } })
  life.lose(0, life.max[0] * 0.5)
  f.boss.command(0, 'basic', [0], 0, hooks)
  close(life.hp[0], life.max[0] * 0.5 + 123)
  assert.ok(f.boss.status(0).some((x) => x.includes('虹彩 10 / 200')))
})
test('铁墓声援独立首发和间隔，在行动锁存在时先给锁定者充能', () => {
  const { f, hooks, full } = create(tomb, 1, { ironAid: { first: 30, interval: 42 } })
  f.boss.after({ kind: 'single', name: '莫要困毙洞中', element: '虚数', mult: 5 }, hooks, {
    victims: [{ target: 0, damage: 1, absorbed: 0, energy: 0 }],
  })
  assert.equal(f.boss.timer, 30)
  assert.ok(f.boss.gripped(0))
  f.boss.step(30)
  assert.equal(f.boss.fire(hooks), '昔涟的声援')
  assert.deepEqual(full, [0])
  assert.equal(f.boss.timer, 42)
  assert.equal(f.boss.gripped(0), false)
})
test('铁墓支援四次真实施放才触发，早期冰伤受本体减伤，末期真伤逐敌结算并同步', () => {
  for (const p of [1, 2, 3]) {
    const { f, hits, hooks } = create(tomb, p, { ironAid: { single: 1000, all: 2000 } })
    for (let i = 0; i < 3; i++) f.boss.command(i, 'ult', [], 0, hooks)
    assert.equal(hits.length, 0)
    f.boss.command(3, 'ult', [], 0, hooks)
    assert.equal(hits.length, p === 3 ? 3 : 1)
    assert.equal(hits[0].kind, p === 3 ? 'true' : 'ice')
    close(f.dealt, p === 3 ? 6000 : 500)
    close(f.foes[0].hp, 2e6 - f.dealt)
  }
})
test('周本整场加入校准后逐事件分账及有无轨迹输出一致', () => {
  for (const id of [eye, tomb]) {
    const { c } = create(
      id,
      1,
      id === eye
        ? {
            phaseHP: [100, 100, 2500000],
            rainbow: { initial: 90, loss: 50, action: 20, heal: 2000, maxHP: 300, regen: 150 },
          }
        : {
            phaseHP: [500000, 1000000, 1000000],
            ironAid: { first: 20, interval: 65, single: 60000, all: 15000 },
          },
    )
    c.team.forEach((m, i) =>
      Object.assign(m, { start: 100, spd: 120 + i * 8, atk: 4000, hp: 9300, crit: 65, cd: 150 }),
    )
    const team = c.team.map(resolve),
      p = candidates(team, false)[0]
    const r = run(c, team, p, 0, true)
    assert.deepEqual({ ...r, events: [], timeline: [] }, run(c, team, p, 0, false))
    close(
      r.total,
      r.events.reduce((n, e) => n + e.damage, 0),
    )
    if (id === tomb) assert.ok(r.events.some((e) => e.reason.includes('铁墓支援')))
    else assert.ok(r.timeline.some((t) => t.stages.some((s) => s.label === '治愈的虹彩')))
  }
})
