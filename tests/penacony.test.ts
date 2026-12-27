import test from 'node:test'
import assert from 'node:assert/strict'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  template,
  resolve,
  chars,
  cones,
  sets,
  identity,
  type Config,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { enemyPreset } from '../src/engine/enemyCatalog'
import { EncounterState, totalHealth } from '../src/engine/encounter'
import { scenarios } from '../src/engine/presets'
import { Toughness } from '../src/engine/break'
import { entryPanel } from '../src/engine/entry'

const party = (...ids: string[]): Config => {
  const active = [...ids, ...['1105', '1110', '1211', '1104'].filter((id) => !ids.includes(id))].slice(
    0,
    4,
  )
  return {
    ...defaultConfig(),
    strategy: 'auto',
    enemyLevel: 80,
    enemySpd: 1,
    samples: 1,
    cycles: 1,
    sp: 3,
    team: active.map((id, i) => ({
      ...template(id, i === 0 ? 110 : 1),
      start: 0,
      cone: '',
      crit: 0,
      cd: 0,
      err: 100,
      bonus: 0,
      atk: 2000,
      hp: 5000,
    })),
    encounter: {
      ...defaultEncounter(),
      toughness: 300,
      weaknesses: ['火', '风', '雷', '冰', '量子', '物理', '虚数'],
      rawDamage: 0,
      hp: 1e7,
    },
  }
}
function play(c: Config, trace = true, key = 0) {
  const units = c.team.map(resolve)
  return run(c, units, candidates(units, false)[0], key, trace)
}
function near(x: number, y: number) {
  assert.ok(Math.abs(x - y) < 1e-5, '实算 ' + x + '，预期 ' + y)
}
test('第二批收录和可选范围一致，同一人不同命途互斥', () => {
  assert.deepEqual(
    [chars, cones, sets].map((a) => a.filter((x) => x.release.startsWith('2.')).length),
    [20, 32, 12],
  )
  for (const [a, b] of [
    ['8005', '8001'],
    ['8003', '8005'],
    ['1224', '1001'],
  ]) {
    assert.equal(identity(a), identity(b))
    assert.equal(configSchema.safeParse(party(a, b)).success, false)
  }
  assert.ok(configSchema.safeParse(party('8005', '1224')).success)
})
test('真韧性击破不结转本段溢出，后续段可立即削虚韧性，恢复时清除', () => {
  const gauge = new Toughness(20, ['火'], 80, 1e6, true)
  const input = {
    slot: 0,
    action: 'skill' as const,
    id: '1310',
    element: '火',
    baseLoss: 50,
    breakEffect: 0,
    efficiency: 0,
    shred: 0,
    vulnerability: 0,
    resistance: 0,
    exoRatio: 0.4,
  }
  const first = gauge.apply(input)
  assert.ok(first.broke && !first.virtual)
  near(gauge.exo, 8)
  assert.equal(gauge.apply({ ...input, baseLoss: 3 }).broke, false)
  near(gauge.exo, 5)
  const second = gauge.apply(input)
  assert.ok(second.broke && second.virtual)
  near(first.damage, second.damage * 0.9)
  near(second.damage, 3767.5533)
  assert.equal(gauge.apply(input).broke, false)
  gauge.turn()
  near(gauge.value, 20)
  near(gauge.exo, 0)
})
test('同谐主五段与七段的总削韧和技能能量按段数结算，多目标随机弹射不重复扣整招', () => {
  for (const e of [0, 6])
    for (const count of [1, 3]) {
      const c = party('8005')
      c.team[0].eidolon = e
      if (count > 1)
        c.encounter!.enemies = Array.from({ length: count }, () => ({
          hp: 1000000,
          weaknesses: ['虚数'],
          toughness: 300,
          spd: 1,
          rawDamage: 0,
        }))
      const first = play(c).events.find((x) => x.slot === 0)!
      assert.equal(first.hits, e === 0 ? 5 : 7)
      near(
        first.segments!.reduce((v, h) => v + h.before! - h.after!, 0),
        e === 0 ? 40 : 50,
      )
      near(first.energy, e === 0 ? 30 : 52.5)
    }
})
test('流萤强化战技五段内先破真韧性，再破虚韧性，超击破单列且不重复记总伤', () => {
  const c = party('1310', '1225')
  c.team[0].start = 100
  c.team[0].break = 210
  c.encounter!.toughness = 10
  const r = play(c),
    e = r.events.find((x) => x.action === '强化战技')!,
    hits = e.segments!
  assert.equal(hits.length, 5)
  near(hits[0].after!, 3.25)
  near(hits[1].after!, 0)
  near(hits[1].exoAfter!, 4)
  assert.equal(hits[1].superDamage, undefined)
  assert.equal(hits[2].virtualBreak, true)
  assert.ok(hits.slice(2).every((x) => x.superDamage! > 0))
  near(
    e.damage,
    hits.reduce((n, x) => n + x.damage + x.breakDamage, 0),
  )
  near(r.total, play(c, false).total)
})
test('流萤强化战技对邻位也植入火弱点，不能植入未命中的远位', () => {
  const c = party('1310')
  c.team[0].start = 100
  c.encounter!.priority = 'center'
  c.encounter!.enemies = Array.from({ length: 5 }, () => ({
    hp: 1000000,
    toughness: 150,
    spd: 1,
    weaknesses: ['雷'],
    rawDamage: 0,
  }))
  const hits = play(c).events.find((x) => x.action === '强化战技')!.frame!.enemies!
  assert.deepEqual(
    hits.map((x) => x.toughness),
    [150, 127.5, 105, 127.5, 150],
  )
})
test('剧目三成员独立削韧，共享血池每阶段只计一次；换阶段重建成员', () => {
  const c = party('1308'),
    spec = { ...enemyPreset('3004010', 80), phaseHP: [1000, 2200] }
  c.encounter!.waves = [[spec]]
  const f = new EncounterState(c, c.team.map(resolve), 0)
  assert.equal(f.foes.length, 3)
  near(f.result().remainingHP, totalHealth(spec))
  const g = f.foes[1].gauge.value
  f.foes[2].gauge.value = 1
  f.deal('direct', 700, 2)
  f.select(1)
  near(f.hp, 300)
  near(f.gauge.value, g)
  f.deal('direct', 700, 3)
  near(f.dealt, 1000)
  assert.ok(f.pendingPhase)
  const old = f.foes.map((x) => x.instance)
  f.advancePhase(1, 3)
  assert.ok(
    f.foes.every((x) => x.hp === 2200 && x.gauge.value === x.gauge.max && !old.includes(x.instance)),
  )
  near(f.result().remainingHP, 2200)
  assert.equal(f.snapshot().phase, 2)
  f.deal('direct', 3000, 5)
  assert.equal(f.result().kills, 3)
  near(f.result().remainingHP, 0)
  near(f.dealt, 3200)
})
test('剧目收尾按三次击杀回能，第一阶段不给击杀奖励', () => {
  const c = party('1106')
  c.encounter!.waves = [[{ ...enemyPreset('3004010', 80), phases: 1, phaseHP: [1] }]]
  const r = play(c)
  assert.equal(r.combat!.kills, 3)
  assert.equal(r.timeline.flatMap((t) => t.stages).filter((s) => s.label === '击杀判定').length, 3)
  near(r.events.at(-1)!.energyTeam[0], 50)
})
test('波提欧对峙后强化普攻不另起回合，未开终结技时也可同点结算', () => {
  const c = party('1315')
  const r = play(c),
    actions = r.events.filter((e) => e.slot === 0)
  assert.deepEqual(
    actions.slice(0, 2).map((x) => x.action),
    ['战技', '强化普攻'],
  )
  near(actions[0].av, actions[1].av)
  assert.equal(r.units[0].turns, 1)
  assert.equal(actions[1].sp, c.sp - 1)
})
test('花火扩大战技点上限，暴击辅助、入场行动提前与配速预览一致', () => {
  for (const id of ['1306', '1314', '1224', '1309', '1223']) {
    const c = party(id)
    c.team[0].eidolon = 4
    const first = play(c).events.find((e) => e.slot === 0 && e.decision)!
    near(first.av, entryPanel(c.team.map(resolve), 0, true).first)
  }
  const c = party('1306')
  c.sp = 8
  assert.equal(configSchema.safeParse(c).success, false)
  c.team[0].eidolon = 4
  assert.equal(configSchema.safeParse(c).success, true)
})
test('飞霄的终结技消耗 6 点，末段不削韧；同一招不产生新的飞黄', () => {
  const c = party('1220', '1309', '1223', '1304')
  c.team.forEach((m, k) => {
    m.spd = 150 - k * 8
    m.start = 90
  })
  c.cycles = 4
  const r = play(c),
    ult = r.events.find((x) => x.slot === 0 && x.action === '终结技')!
  assert.ok(ult)
  const seg = ult.segments!
  assert.equal(seg.length, 7)
  near(seg.at(-1)!.before!, seg.at(-1)!.after!)
  near(ult.decision!.beforeEnergy - ult.energy, 6)
})
test('新示例只读输入，带轨迹和无轨迹按同一样本复算', () => {
  for (const key of ['exo-break', 'shared-stage', 'flying']) {
    const c = configSchema.parse(scenarios.find((x) => x.key === key)!.config)
    const before = JSON.stringify(c),
      r = play(c)
    near(r.total, play(c, false).total)
    near(
      r.total,
      r.events.reduce((s, e) => s + e.damage, 0),
    )
    assert.equal(JSON.stringify(c), before)
  }
})

test('知更鸟协奏在 90 速倒计时结束后恢复行动，拉条时按原行动顺序排列队友', () => {
  const c = party('1309', '1105', '1110', '1211')
  c.team[0].start = 100
  c.team[1].spd = 118
  c.team[2].spd = 135
  c.team[3].spd = 106
  const r = play(c)
  assert.deepEqual(
    r.events.filter((x) => x.av === 0 && x.decision && x.slot !== 0).map((x) => x.slot),
    [2, 1, 3],
  )
  const next = r.events.find((e) => e.slot === 0 && e.decision && e.action !== '终结技')
  near(next!.av, 10000 / 90)
})
test('黄泉、飞霄忽略外部常规充能，星期日不会把特殊资源直接充满', () => {
  for (const id of ['1308', '1220']) {
    const c = party('1313', id)
    c.team[0].start = 100
    c.team[1].start = 100
    const e = play(c).events.find((x) => x.slot === 0 && x.action === '终结技')!
    near(e.energyTeam[1], id === '1308' ? 5 : 3)
  }
})
test('五个成员共享生命的蕉研组只结算一个生命总额，普通精英各自结算', () => {
  const c = party('1106')
  const s = enemyPreset('3004020', 80)
  c.encounter!.waves = [[s]]
  const f = new EncounterState(c, c.team.map(resolve), 0)
  assert.equal(f.foes.length, 5)
  f.deal('direct', 100, 0)
  assert.ok(f.foes.every((x) => x.hp === s.hp - 100))
  near(f.result().remainingHP, totalHealth(s) - 100)
  c.encounter!.waves = [['3003030', '3003040', '3003050'].map((id) => enemyPreset(id, 80))]
  const g = new EncounterState(c, c.team.map(resolve), 0)
  const before = g.foes[1].hp
  g.deal('direct', 5000, 0)
  near(g.foes[1].hp, before)
  assert.equal(g.foes[1].pool, undefined)
})
test('全部第二批角色按七个星魂档位独立推演，在三目标同时存活时保持伤害归属和随机流', () => {
  for (const ch of chars.filter((c) => c.release.startsWith('2.')))
    for (let e = 0; e <= 6; e++) {
      const c = party(ch.id, '1009', '1105', '1101')
      c.team[0].eidolon = e
      c.team[0].start = 100
      c.team.slice(1).forEach((x, j) => (x.spd = 110 + j * 7))
      c.enemySpd = 160
      c.cycles = 3
      c.encounter!.techniques = [ch.id]
      c.encounter!.enemies = Array.from({ length: 3 }, () => ({
        hp: 1e6,
        toughness: 25,
        spd: 160,
        rawDamage: 1300,
        weaknesses: ['物理', '冰', '风', '火', '虚数', '量子', '雷'],
      }))
      configSchema.parse(c)
      const r = play(c, true, e)
      assert.deepEqual({ ...r, timeline: [], events: [] }, play(c, false, e), ch.name + ' E' + e)
      near(
        r.total,
        r.units.reduce((n, x) => n + x.damage, 0),
      )
      near(
        r.total,
        r.events.reduce((n, x) => n + x.damage, 0),
      )
    }
})
