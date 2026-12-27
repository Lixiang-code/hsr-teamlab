import assert from 'node:assert/strict'
import test from 'node:test'
import {
  configSchema,
  defaultConfig,
  resolve,
  template,
  type Config,
  type Encounter,
  type Member,
} from '../src/engine/model'
import { run, type Event } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

// 首轮仅放一名常规攻击者，其余队友速度为 1。无暴伤，无敌方出手，便于独立验算。
// 80 级同级敌人，防御乘区为 1/2。破韧前每段伤害和真韧性即时击破乘 0.9，后续攻击解除减伤。
const L = 3767.5533
const flame = 1.18 // 艾丝妲在场时的火伤增益。击破伤害和赐福雷伤不受影响。
const member = (id: string, spd = 1, extra: Partial<Member> = {}): Member => ({
  ...template(id, spd),
  cone: '',
  atk: 1000,
  crit: 0,
  cd: 0,
  start: 0,
  err: 100,
  bonus: 0,
  ...extra,
})
function scenario(
  id: string,
  weaknesses: Encounter['weaknesses'],
  extra: Partial<Member> = {},
  enemy: Partial<Encounter> = {},
): Config {
  return configSchema.parse({
    ...defaultConfig(),
    strategy: 'auto',
    enemyLevel: 80,
    enemySpd: 1,
    sp: 5,
    cycles: 1,
    samples: 1,
    team: [member(id, 100, extra), member('1105'), member('1211'), member('1110')],
    encounter: { hp: 100000, toughness: 20, rawDamage: 0, hitEnergy: 0, weaknesses, ...enemy },
  })
}
function execute(cfg: Config, sample = 0, trace = true) {
  const team = cfg.team.map(resolve)
  return run(cfg, team, candidates(team, false)[0], sample, trace)
}
function near(value: number, expected: number) {
  assert.ok(Math.abs(value - expected) < 1e-6, `实算 ${value}，预期 ${expected}`)
}
function checkAttack(event: Event) {
  const rows = event.segments
  assert.ok(rows)
  assert.equal(rows.length, event.hits)
  assert.equal(rows.filter((r) => r.crit).length, event.crits)
  near(rows.reduce((s, r) => s + r.damage + r.breakDamage, 0) + event.extra, event.damage)
  near(
    rows.reduce((s, r) => s + r.breakDamage, 0),
    event.frame?.breakDamage ?? 0,
  )
  for (let i = 1; i < rows.length; i++) assert.equal(rows[i - 1].after, rows[i].before)
  return rows
}

for (const [id, name, element, mult, coefficient] of [
  ['1009', '艾丝妲', '火', 50, 2],
  ['1108', '桑博', '风', 56, 1.5],
] as const) {
  test(name + '五次弹射按 10、5、5、5、5 削韧，第三段击破后仅后两段解除减伤', () => {
    const result = execute(scenario(id, [element]))
    const [event] = result.events
    assert.equal(result.events.length, 1)
    assert.equal(event.name, name)
    assert.equal(event.action, '战技')
    assert.equal(event.split, 'verified')
    const rows = checkAttack(event)
    assert.deepEqual(
      rows.map((r) => r.before),
      [20, 10, 5, 0, 0],
    )
    assert.deepEqual(
      rows.map((r) => r.after),
      [10, 5, 0, 0, 0],
    )
    const instant = L * (0.5 + 20 / 40) * coefficient * 0.5 * 0.9
    const elementBonus = element === '火' ? flame : 1
    assert.equal(rows.length, 5)
    for (const [i, row] of rows.entries()) {
      near(row.mult, mult)
      near(row.damage, ((1000 * mult) / 100) * elementBonus * (i < 3 ? 0.45 : 0.5))
      near(row.breakDamage, i === 2 ? instant : 0)
    }
    near(result.combat!.direct, ((1000 * mult) / 100) * elementBonus * (3 * 0.45 + 2 * 0.5))
    near(result.combat!.breakDamage, instant)
    near(result.combat!.breakAV!, 100)
    const turn = result.timeline.find((t) => t.kind === 'turn')!
    const breaks = turn.stages.filter((s) => s.label === '弱点击破')
    assert.equal(breaks.length, 1)
    assert.match(breaks[0].note, /第\s*3\s*段/)
    assert.equal(turn.end - turn.start, 1)
  })
}

test('神君五段每段削韧 5，第二段击破，击破与追击分别归类，时钟仅推进一次', () => {
  const cfg = scenario('1204', ['雷'])
  cfg.cycles = 2
  const result = execute(cfg)
  const summon = result.timeline.find((t) => t.kind === 'summon')!
  near(summon.av, 100 + (10000 - 60 * 100) / 80)
  assert.equal(summon.end - summon.start, 1)
  const event = result.events[summon.start]
  assert.equal(event.action, '追加攻击')
  const rows = checkAttack(event)
  assert.equal(event.split, 'verified')
  assert.deepEqual(
    rows.map((r) => r.before),
    [10, 5, 0, 0, 0],
  )
  assert.deepEqual(
    rows.map((r) => r.after),
    [5, 0, 0, 0, 0],
  )
  for (const [i, row] of rows.entries()) {
    near(row.mult, 66)
    near(row.damage, 660 * (i < 2 ? 0.45 : 0.5))
    near(row.breakDamage, i === 1 ? L * 0.5 * 0.9 : 0)
  }
  near(result.combat!.breakAV!, 150)
  near(result.combat!.follow, 660 * (2 * 0.45 + 3 * 0.5))
  near(result.combat!.breakDamage, L * 0.5 * 0.9)
  near(result.total, result.combat!.follow + result.combat!.direct + L * 0.5 * 0.9)
})

test('一次五段攻击只给已存在的量子纠缠加一层，不能重复触发量子击破', () => {
  const cfg = scenario('1009', ['量子'])
  cfg.team[1] = member('1214', 1, { start: 100 })
  cfg.enemySpd = 100
  const result = execute(cfg)
  // 雪衣开局击破。量子延后 25%+20%，敌方 145 AV 时结算两层纠缠。
  const [opening, bounce, quantum] = result.events
  assert.deepEqual([opening.name, opening.action, opening.av], ['雪衣', '终结技', 0])
  near(opening.frame!.breakDamage, L * 0.5 * 0.5 * 0.9)
  const rows = checkAttack(bounce)
  assert.equal(rows.length, 5)
  for (const r of rows) assert.deepEqual([r.before, r.after, r.breakDamage], [0, 0, 0])
  near(bounce.damage, 5 * 500 * flame * 0.5)
  assert.equal(quantum.action, '击破结算')
  near(quantum.av, 145)
  near(quantum.damage, L * 0.6 * 2 * 0.5)
  near(result.combat!.breakDamage, L * 0.5 * 0.5 * 0.9 + L * 0.6 * 2 * 0.5)
  assert.equal(result.combat!.enemyTurns, 1)
})

test('多段中途击杀截断后续段，主伤害先击杀时当段不再重复扣韧和记击破', () => {
  const cfg = scenario('1009', ['火'], { atk: 4000 }, { hp: 1162, toughness: 15 })
  const result = execute(cfg)
  assert.equal(result.events.length, 1)
  const rows = checkAttack(result.events[0])
  assert.equal(rows.length, 2)
  near(rows[0].damage, 4000 * 0.5 * flame * 0.45)
  near(rows[1].damage, 100)
  assert.deepEqual(
    rows.map((r) => r.after),
    [5, 5],
  )
  assert.equal(result.combat!.breakAV, null)
  assert.equal(result.combat!.breakDamage, 0)
  near(result.total, 1162)
  near(result.combat!.clearAV!, 100)
})

test('首段击破伤害击杀时只记录第一段的有效伤害，多余伤害不计入分类', () => {
  const cfg = scenario('1009', ['火'], {}, { hp: 1000, toughness: 10 })
  const result = execute(cfg)
  const rows = checkAttack(result.events[0])
  assert.equal(rows.length, 1)
  near(rows[0].damage, 225 * flame)
  near(rows[0].breakDamage, 1000 - 225 * flame)
  near(result.combat!.direct, 225 * flame)
  near(result.combat!.breakDamage, 1000 - 225 * flame)
  near(result.combat!.remainingHP, 0)
  near(result.combat!.clearAV!, result.combat!.breakAV!)
})

test('丹恒战技四段权重不代表削韧分配，尚未核实的分段只在最后一段扣韧', () => {
  const cfg = scenario('1002', ['风'], {}, { toughness: 10 })
  const event = execute(cfg).events[0]
  const rows = checkAttack(event)
  assert.equal(event.split, 'last')
  assert.deepEqual(
    rows.map((r) => r.after),
    [10, 10, 10, 0],
  )
  for (const [i, w] of [0.3, 0.15, 0.15, 0.4].entries()) near(rows[i].damage, 1000 * 2.6 * w * 0.45)
  near(rows[3].breakDamage, L * 0.75 * 1.5 * 0.5 * 0.9)
})

test('饮月强化普攻保留独立逐段增伤，末段一次扣除强化削韧总值', () => {
  const cfg = scenario('1213', ['虚数'], {}, { toughness: 40 })
  const event = execute(cfg).events[0]
  const rows = checkAttack(event)
  assert.equal(event.split, 'last')
  assert.equal(rows.length, 7)
  assert.deepEqual(
    rows.map((r) => r.after),
    [40, 40, 40, 40, 40, 40, 0],
  )
  assert.ok(rows[6].bonus > rows[0].bonus)
  near(rows[6].breakDamage, L * 1.5 * 0.5 * 0.5 * 0.9)
})

test('赐福雷附伤在全部主攻击段和即时击破后结算一次，并按剩余生命截断', () => {
  const main = 1100 * 0.5 * flame * (3 * 0.45 + 2 * 0.5)
  const instant = L * 0.9 // 火击破倍率 2 抵消同级防御乘区 0.5，即时击破仍需乘 0.9。
  for (const hp of [100000, 5000, 4200]) {
    const cfg = scenario('1009', ['火'], {}, { hp })
    cfg.team[1] = member('1202', 120, { atk: 400 })
    const result = execute(cfg)
    const [support, event] = result.events
    assert.equal(support.action, '战技')
    assert.equal(event.name, '艾丝妲')
    const rows = checkAttack(event)
    // 停云 400 攻使赐福加攻上限为 100。第三段触发击破，此时前三段均已扣血。
    near(rows[2].breakDamage, Math.min(instant, hp - 1100 * 0.5 * flame * 0.45 * 3))
    assert.equal(rows.length, hp === 4200 ? 3 : 5)
    near(event.extra, Math.min(1100 * 0.4 * 0.5, Math.max(0, hp - main - instant)))
    assert.equal(event.extraOwner, hp === 4200 ? null : 0)
    near(event.damage, Math.min(hp, main + instant + 1100 * 0.4 * 0.5))
    near(result.combat!.direct + result.combat!.breakDamage, event.damage)
    near(result.units[0].damage, event.damage)
  }
})

test('固定靶与完整战斗未破韧时共享逐段判定，记录与静默样本均守恒', () => {
  const cfg = scenario('1108', [], { crit: 47, cd: 135, bonus: 35 })
  const fixed = { ...cfg, encounter: undefined }
  for (let sample = 0; sample < 24; sample++) {
    const live = execute(cfg, sample)
    const silent = execute(cfg, sample, false)
    const unbroken = execute(fixed, sample)
    const broken = execute({ ...fixed, broken: true }, sample)
    const rows = checkAttack(live.events[0])
    const fixedRows = checkAttack(unbroken.events[0])
    const brokenRows = checkAttack(broken.events[0])
    for (const [i, row] of rows.entries()) {
      assert.equal(row.crit, fixedRows[i].crit)
      assert.deepEqual([fixedRows[i].before, fixedRows[i].after], [null, null])
      near(row.damage, 560 * 1.35 * (row.crit ? 2.35 : 1) * 0.45)
      near(row.damage, fixedRows[i].damage)
      near(row.damage, brokenRows[i].damage * 0.9)
    }
    near(live.total, unbroken.total)
    near(live.total, live.combat!.direct)
    near(
      live.total,
      live.units.reduce((s, x) => s + x.damage, 0),
    )
    near(
      live.total,
      live.events.reduce((s, x) => s + x.damage, 0),
    )
    near(live.total, cfg.encounter!.hp - live.combat!.remainingHP)
    near(live.total, silent.total)
    assert.deepEqual(silent.units, live.units)
    assert.deepEqual(silent.combat, live.combat)
    assert.equal(silent.events.length, 0)
  }
})
