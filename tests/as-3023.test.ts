import assert from 'node:assert/strict'
import test from 'node:test'
import { Afflictions } from '../src/engine/afflictions'
import type { Hooks } from '../src/engine/bossField'
import { EncounterState } from '../src/engine/encounter'
import { configSchema, defaultConfig, resolve, template } from '../src/engine/model'
import {
  asAxiomEffects,
  asBreakEffects,
  asDamageTaken,
  asResistance,
  asStages,
  asSummon,
  assistanceAs,
  scoreAs,
} from '../src/engine/challengeAS'
import { seasonTargets, seasonChoices } from '../src/engine/seasonTargets'
import { getStage, neutralSources } from '../src/engine/stages'
import { stageSetup } from '../src/engine/stageSetup'
import { optimize, run } from '../src/engine/rotation'
import { lineups } from '../src/engine/lineups'
import { assignmentGroups } from '../src/engine/assignmentGroups'

const nextAsTargets = seasonTargets.filter((t) => t.mode === 'as')
const general = 'as-3023-4-1'
const deer = 'as-3023-4-2'
const idol = 'as-3023-4-3'
const config = (stage: string, key?: string) =>
  stageSetup(
    {
      ...defaultConfig(),
      strategy: 'auto',
      samples: 1,
      team: ['1002', '1003', '1104', '1105'].map((id, i) => ({
        ...template(id, 195 - i * 12),
        hp: 30000,
        def: 3500,
        crit: 0,
        atk: 2400,
        start: 0,
        res: 100,
        cone: '',
      })),
    },
    stage,
    key,
  )
function field(stage: string, choice?: string) {
  const cfg = config(stage, choice)
  const f = new EncounterState(cfg, cfg.team.map(resolve), 0)
  const hooks = {
    av: 30,
    point: () => {},
    advance: () => {},
    note: () => {},
    afflictions: { forced: () => undefined },
    bossSpawn: (name: string, j: number) => f.summonEnemy(f.spawnSpec(name), j),
    collateral: (j: number, n: number, _name: string, fixed: boolean) => {
      const old = f.index
      f.select(j)
      f.deal('chain', n, 30, fixed)
      f.select(old)
    },
  } as unknown as Hooks
  const siege = f.boss.siege!
  function open() {
    f.select(0)
    for (const move of siege.opening(0) ?? []) {
      f.boss.before(move, 0, hooks)
      for (const id of move.summon ?? []) hooks.bossSpawn!(id, 0)
      f.boss.after(move, hooks)
    }
  }
  return { f, siege, hooks, open }
}

test('兵锋仙客九节点按赛期本身配置，旧通用末日靶不随名单改变', () => {
  const list = asStages.filter((x) => x.season === '3023')
  assert.equal(list.length, 9)
  assert.deepEqual(
    nextAsTargets.map((t) => t.id),
    [general, deer, idol],
  )
  assert.deepEqual(
    assignmentGroups.find((g) => g.id === 'as-3023-4-starward')?.nodes.map((n) => n.id),
    [general, deer, idol],
  )
  assert.deepEqual(
    neutralSources('as').map((s) => s.id),
    [general, deer, idol],
  )
  for (const s of list) {
    for (const choice of s.choices!) {
      const c = config(s.id, choice.key)
      assert.ok(configSchema.safeParse(c).success)
      assert.equal(c.encounter?.challengeChoice, choice.key)
    }
    assert.equal(s.choices?.length, 4)
    assert.deepEqual(asAxiomEffects(s.id, 'none'), {})
  }
  assert.deepEqual(
    nextAsTargets.map((t) => getStage(t.id)?.waves[0][0].phaseHP),
    [
      [18478092, 18478092],
      [14782473, 14782473],
      [42587601, 42587601],
    ],
  )
  assert.equal(asSummon(general, '4012060')?.hp, 1055891)
  assert.equal(asSummon(deer, '202301204')?.hp, 2639728)
  assert.equal(asSummon(idol, '5012070')?.hp, 42587601)
  assert.equal(asSummon(idol, '5013010')?.hp, 4645919)
  assert.equal(asResistance(idol, '5014010', '雷'), 40)
  assert.equal(assistanceAs(idol), true)
  assert.equal(scoreAs(general, { clearAV: 621.25, bossHp: 0, bossPhase: 2 }), 3378)
  assert.equal(scoreAs(deer, { clearAV: null, bossHp: 14782473, bossPhase: 2 }), 1000)
})

test('3023 末法余烬与九项公理按节点隔离，站位影响首选但不丢掉其余选项', () => {
  assert.equal(asDamageTaken(general, 'basic'), 25)
  assert.equal(asDamageTaken(general, 'skill'), 0)
  assert.equal(asDamageTaken(deer, 'elation'), 15)
  assert.equal(asDamageTaken('as-3022-4-1', 'basic'), 0)
  assert.deepEqual(asBreakEffects(general), {
    readyUltimates: false,
    cleanseControl: true,
    advanceAll: 100,
    restoreSkillPoints: false,
    bossActionValue: 150,
  })
  assert.deepEqual(asAxiomEffects(general, '3111083'), { elationPen: 15, armorPunch: 3 })
  assert.deepEqual(asAxiomEffects(general, '3111084'), { ultSkillCD: 50 })
  assert.deepEqual(asAxiomEffects(general, '3111080'), { memoTeamBonus: 60 })
  assert.deepEqual(asAxiomEffects(deer, '3111041'), { basic: 50, killAdvance: 10 })
  assert.deepEqual(asAxiomEffects(deer, '3111019'), { breakPerKill: 5 })
  assert.deepEqual(asAxiomEffects(idol, '3111068'), { physical: 50, enemyRes: { 物理: -20 } })
  assert.deepEqual(asAxiomEffects(idol, '3111083'), {})
  for (const t of nextAsTargets) {
    const expected = getStage(t.id)!
      .choices!.filter((c) => c.key !== 'none')
      .map((c) => c.key)
      .sort()
    for (const l of lineups) assert.deepEqual(seasonChoices(t, l).sort(), expected)
  }
  const first = (n: number, id: string) =>
    seasonChoices(
      nextAsTargets[n - 1],
      lineups.find((l) => l.id === id)!,
    )[0]
  assert.equal(first(1, 'wolf-aha'), '3111083')
  assert.equal(first(1, 'cast-poem'), '3111080')
  assert.equal(first(2, 'ellen-concert'), '3111041')
  assert.equal(first(2, 'fire-dahlia'), '3111019')
  assert.equal(first(3, 'wolf-aha'), '3111089')
})

test('兵锋按消耗者累计荣耀，破甲返还战技点与笑点，转阶段清空旧层数', () => {
  const { f, siege, hooks, open } = field(general, '3111083')
  let sp = 0,
    punch = 0
  hooks.point = (n) => {
    sp += n
  }
  hooks.punch = (n) => {
    punch += n
  }
  open()
  assert.equal(f.aliveCount, 5)
  assert.equal(siege.armor(0), 12)
  assert.equal(siege.armor(1), 9)
  siege.spend(0, 3)
  assert.equal(siege.critDamage(0), 8)
  assert.equal(siege.critDamage(1), 2)
  f.boss.struck(0, hooks)
  assert.equal(siege.armor(0), 8)
  f.boss.struck(0, hooks)
  f.boss.struck(0, hooks)
  assert.equal(siege.armor(0), 0)
  assert.equal(sp, 1)
  assert.equal(punch, 3)
  assert.equal(f.gauge.value, 400)
  f.hp = 0
  f.advancePhase(0, 40)
  open()
  assert.equal(siege.armor(0), 99)
  assert.equal(siege.critDamage(0), 2)
  assert.equal(f.boss.locked(), true)
  siege.spend(0, 98)
  f.boss.struck(0, hooks)
  assert.equal(f.gauge.value, 160)
  assert.equal(f.boss.locked(), false)
  assert.equal(sp, 2)
  assert.equal(punch, 6)
  const previous = field('as-3023-2-1')
  previous.f.hp = 0
  previous.f.advancePhase(0, 30)
  previous.open()
  assert.equal(previous.siege.armor(0), 49)
})

test('常胜军两阶段被征服者阵亡的削韧可以清空余甲，同一招的攻击结束不重复领奖', () => {
  for (const phase of [1, 2]) {
    const { f, hooks, siege, open } = field(general)
    if (phase === 2) {
      f.hp = 0
      f.advancePhase(0, 1)
    }
    open()
    const hp = f.hp
    let sp = 0
    hooks.point = (n) => {
      sp += n
    }
    assert.equal(f.boss.locked(), phase === 2)
    f.gauge.value = 40
    f.select(1)
    f.hp = 0
    siege.defeated(1, hooks, 0)
    assert.equal(f.index, 1)
    f.select(0)
    assert.equal(f.gauge.broken, true)
    assert.equal(siege.armor(0), 0)
    assert.equal(f.boss.locked(), false)
    assert.equal(sp, 2)
    assert.ok(Math.abs(f.hp - hp * 0.95) < 0.001)
    const left = f.hp
    siege.struck(0, hooks)
    assert.equal(sp, 2)
    assert.equal(f.hp, left)
    siege.beginAttack()
    siege.struck(0, hooks)
    assert.ok(f.hp < left)
  }
})

test('常胜军首段击破直接清甲，后续段立刻适用破甲后的倍率', () => {
  const { f, siege, hooks, open } = field(general)
  open()
  const armored = siege.defense(0, 100)
  assert.equal(siege.armor(0), 12)
  f.gauge.value = 0
  siege.onBreak(0, hooks)
  assert.equal(siege.armor(0), 0)
  assert.ok(siege.defense(0, 100) > armored)
  const hp = f.hp
  siege.onBreak(0, hooks)
  siege.struck(0, hooks)
  assert.equal(f.hp, hp)
})

test('不老仙三层韧性、得力干将的弱点交接、叠加击破易伤和补位分开结算', () => {
  const { f, siege, hooks, open } = field(deer, '3111019')
  open()
  assert.equal(f.aliveCount, 5)
  assert.equal(f.gauge.max, 720)
  assert.equal(f.gauge.layerSize, 240)
  f.hp = 0
  f.advancePhase(0, 20)
  open()
  assert.equal(f.gauge.natural('火'), false)
  const boy = f.foes.findIndex((x) => x.target.enemyId === '2023010')
  const lady = f.foes.findIndex((x) => x.target.enemyId === '2023030')
  assert.ok(boy > 0 && lady > 0)
  const hp = f.hp
  f.foes[boy].hp = 0
  f.boss.defeated(boy, hooks, 0, 'skill')
  assert.equal(f.gauge.natural('火'), true)
  assert.equal(f.gauge.natural('冰'), false)
  assert.equal(f.foes[lady].gauge.natural('火'), true)
  assert.equal(f.gauge.value, 560)
  assert.equal(f.hp, hp - hp * 0.08)
  assert.equal(siege.breakBonus, 5)
  assert.equal(siege.hasReserves, true)
  siege.refill(hooks)
  assert.equal(f.aliveCount, 5)
  assert.equal(siege.hasReserves, false)
  f.foes[lady].hp = 0
  f.boss.defeated(lady, hooks, 0, 'skill')
  assert.equal(f.gauge.natural('冰'), true)
  assert.equal(f.gauge.natural('量子'), true)
  assert.equal(siege.breakBonus, 10)
})

test('星启副战场独立生命，人气到极限削血，清空后本体解除锁韧并损失生命', () => {
  const { f, hooks } = field(idol)
  let punch = 0
  hooks.punch = (n) => {
    punch += n
  }
  for (const id of ['5012070', '5012080']) hooks.bossSpawn!(id, 0)
  assert.equal(f.boss.locked(0), true)
  f.boss.after({ name: '抬你上麦！', kind: 'prepare', mult: 0, element: '' }, hooks)
  assert.equal(f.aliveCount, 6)
  const side = f.livingEnemies().filter((j) => f.boss.peakSideFoe(j))
  assert.equal(side.length, 3)
  assert.equal(f.foes[1].pool, f.foes[0].pool)
  const child = f.foes[side[0]],
    hp = child.hp
  f.select(1)
  for (let n = 0; n < 4; n++) f.boss.struck(0, hooks)
  assert.equal(punch, 5)
  assert.equal(child.hp, hp - hp * 0.15)
  f.boss.struck(0, hooks)
  assert.equal(punch, 5)
  const old = f.foes[0].hp
  for (const j of side) {
    f.foes[j].hp = 0
    f.boss.defeated(j, hooks, 0, 'skill')
  }
  f.select(0)
  assert.equal(f.boss.locked(0), false)
  assert.equal(f.gauge.value, 240)
  assert.equal(f.hp, old - old * 0.1)
})

test('兵锋仙客三个终局节点的正式入口均能完成有界推演，开关战报不影响积分', () => {
  for (const t of nextAsTargets) {
    const cfg = config(t.id, seasonChoices(t, lineups[0])[0])
    const team = cfg.team.map(resolve),
      policy = optimize(cfg, team)
    const replay = run(cfg, team, policy, 0, true),
      pure = run(cfg, team, policy, 0, false)
    assert.equal(replay.damage300, pure.damage300)
    assert.equal(replay.total, pure.total)
    assert.equal(replay.combat!.stageScore, pure.combat!.stageScore)
    assert.ok(replay.combat!.stageScore! >= 0 && replay.combat!.stageScore! <= 4000)
    assert.ok(
      replay.events.some(
        (e) =>
          e.av === 0 &&
          e.action ===
            (t.id === general ? '或被征服，或死' : t.id === deer ? '鸡犬升天' : '好感度调整'),
      ),
    )
  }
})

test('兵锋按场上站位算扩散，矛回收旧部不计击杀，第二阶段改用百炼战甲', () => {
  const { f, siege, hooks, open } = field(general)
  open()
  assert.deepEqual(f.livingEnemies(), [1, 2, 0, 3, 4])
  assert.deepEqual(f.selectable(), [1, 2, 0, 3, 4])
  assert.deepEqual(
    siege.turn(0)?.map((m) => m.name),
    ['劈断冥河的湍流', '那战火漫无边际'],
  )
  assert.deepEqual(
    siege.turn(0)?.map((m) => m.name),
    ['那矛尖刺入天帷', '不磨不灭的灾厄', '或被征服，或死'],
  )
  const hp = f.hp
  f.boss.before({ name: '或被征服，或死', kind: 'prepare', mult: 0, element: '' }, 0, hooks)
  assert.equal(f.aliveCount, 1)
  assert.equal(f.hp, hp)
  assert.equal(f.gauge.value, 480)
  f.hp = 0
  f.advancePhase(0, 40)
  open()
  assert.equal(f.foes[1].target.hp, 1319864)
  assert.equal(siege.armor(1), 15)
  const moves = siege.turn(0)!
  assert.deepEqual(
    moves.slice(0, 4).map((m) => m.hits ?? 1),
    [1, 2, 5, 10],
  )
  assert.deepEqual(
    moves.slice(4).map((m) => m.name),
    ['畏怖溃军皆成铠仗', '或被征服，或死'],
  )
  assert.deepEqual(moves[1].weights, [0.4, 0.6])
  f.select(1)
  siege.spend(2, 14)
  f.boss.struck(2, hooks)
  assert.equal(siege.armor(1), 0)
  assert.equal(f.gauge.broken, true)
  assert.equal(siege.critDamage(2), 32)
  assert.equal(siege.turn(0)?.[0].name, '曾为苍穹的雷枪')
  assert.equal(siege.turn(0)?.[0].mult, 9)
})

test('末日易伤按阶段累计，鹿群同步守备倍率，补位保留原邻位', () => {
  const { f, siege, hooks, open } = field(deer)
  open()
  assert.deepEqual(f.livingEnemies(), [4, 1, 0, 2, 3])
  assert.deepEqual(
    f.foes.slice(1).map((x) => x.gap),
    [0, 5000, 7500, 2500],
  )
  assert.equal(siege.sharesGuard(1), true)
  f.boss.step(399.9)
  assert.equal(siege.fatigue, 0)
  f.boss.step(0.1)
  assert.equal(siege.fatigue, 10)
  f.boss.step(200)
  assert.equal(siege.fatigue, 20)
  f.boss.step(500)
  assert.equal(siege.fatigue, 40)
  f.select(1)
  const before = f.deal('direct', 100, 10)
  f.foes[0].gauge.value = 0
  const after = f.deal('direct', 100, 20)
  assert.equal(after, 4 * before)
  assert.equal(f.pendingGuard, false)
  f.hp = 0
  f.boss.defeated(1, hooks, 0, 'skill')
  siege.refill(hooks)
  assert.equal(f.foes[1].gap, 2500)
  assert.deepEqual(f.livingEnemies(), [4, 1, 0, 2, 3])
  f.select(0)
  f.hp = 0
  f.advancePhase(0, 40)
  open()
  assert.equal(siege.fatigue, 0)
  assert.deepEqual(f.livingEnemies(), [3, 1, 0, 2, 4])
  assert.deepEqual(
    f.foes.slice(1).map((x) => x.gap),
    [2500, 5000, 0, 7500],
  )
  for (let n = 0; n < 3; n++) {
    f.select(n % 2 ? 4 : 3)
    f.boss.after({ name: n < 2 ? '初实' : '重实', kind: 'prepare', element: '', mult: 0 }, hooks)
  }
  assert.equal(f.foes[0].gap, 0)
  const burst = siege.turn(0)!
  assert.equal(burst.length, 1)
  assert.equal(burst[0].name, '斑龙触')
  assert.equal(burst[0].mult, 5.6)
  assert.equal(burst[0].hits, 6)
  assert.equal(siege.turn(0)?.[0].name, '呦鸣')
})

test('不老仙二阶段噬命按实际掉血比例累加，刷新两回合，净化后不会补挂', () => {
  const { f, hooks, open } = field(deer)
  f.hp = 0
  f.advancePhase(0, 40)
  open()
  const effects = new Afflictions(f.team, f.life, 1, 0, { res: () => 0, delay: () => {} })
  hooks.afflictions = effects
  effects.apply(0, { type: 'doom', chance: 100, turns: 2, value: 20 }, '玄气噬身', 1, 0)
  assert.equal(effects.capped(0), 80)
  effects.enter(0)
  effects.leave(0)
  const hit = () => {
    const m = { name: '呦鸣', element: '雷', mult: 3.5, kind: 'single' as const }
    f.boss.before(m, 0, hooks)
    const damage = f.life.max[0] / 4
    f.life.hp[0] -= damage
    f.boss.after(m, hooks, { victims: [{ target: 0, damage, absorbed: 0, energy: 20 }] })
  }
  hit()
  effects.enter(0)
  effects.leave(0)
  assert.equal(effects.capped(0), 55)
  effects.extendDoom(0, 1)
  assert.equal(effects.capped(0), 1)
  effects.clean(0)
  hit()
  assert.equal(effects.capped(0), 100)
})

test('超偶像二阶段按五次人气结算，副场中位是助手，输出端与本体同步破韧', () => {
  const { f, hooks, siege } = field(idol)
  f.hp = 0
  f.advancePhase(0, 30)
  siege.opening(0)
  for (const id of ['5012070', '5012080']) hooks.bossSpawn!(id, 0)
  f.foes[1].gauge.value = 0
  let punch = 0
  hooks.punch = (n) => {
    punch += n
  }
  f.boss.after({ name: '抬你上麦！', kind: 'prepare', mult: 0, element: '' }, hooks)
  assert.equal(f.foes[1].gauge.value, f.foes[1].gauge.max)
  assert.deepEqual(f.livingEnemies(), [1, 0, 2, 4, 3, 5])
  assert.deepEqual(
    f.foes.slice(3).map((x) => x.target.enemyId),
    ['5014011', '5013010', '5013010'],
  )
  assert.deepEqual(
    f.foes.slice(3).map((x) => x.target.pollution),
    [undefined, 3, undefined],
  )
  assert.ok(Math.abs(f.boss.timer - 10000 / 52.8) < 1e-6)
  f.select(2)
  for (let k = 0; k < 4; k++) f.boss.struck(1, hooks)
  assert.equal(punch, 0)
  f.boss.struck(1, hooks)
  assert.equal(punch, 5)
  f.select(0)
  f.boss.turn3()
  f.select(2)
  for (let k = 0; k < 5; k++) f.boss.struck(1, hooks)
  assert.equal(punch, 10)
  for (const j of [3, 4, 5]) {
    f.foes[j].hp = 0
    f.boss.defeated(j, hooks, 0, 'skill')
  }
  f.select(0)
  assert.equal(f.boss.timer, Infinity)
  assert.equal(f.gauge.value, 240)
  f.gauge.value = 0
  f.deal('direct', 100, 50)
  assert.equal(f.pendingGuard, true)
  assert.ok(f.foes.slice(1, 3).every((x) => x.gauge.broken))
  f.pendingGuard = false
  f.deal('direct', 100, 51)
  assert.equal(f.pendingGuard, false)
  f.gauge.value = f.gauge.max
  f.boss.recovered()
  assert.ok(f.foes.slice(1, 3).every((x) => !x.gauge.broken))
  f.gauge.value = 0
  f.deal('direct', 100, 300)
  assert.equal(f.pendingGuard, true)
})
