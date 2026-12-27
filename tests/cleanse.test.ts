import test from 'node:test'
import assert from 'node:assert/strict'
import { Cleanse, type Modifiers } from '../src/engine/cleanse'
import {
  configSchema,
  defaultConfig,
  resolve,
  template,
  type Config,
  type Encounter,
  type Member,
  type Unit,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { Survival } from '../src/engine/survival'
import { direct } from '../src/engine/math'

const example: Modifiers = { enemyDef: 50, slow: 25, slowChance: 100 }
function units(ids: string[], res = 0): Unit[] {
  return ids.map((id) =>
    resolve({
      ...template(id),
      hp: 10000,
      def: 1000,
      atk: 1000,
      res,
      cone: '',
      start: 0,
      crit: 0,
      cd: 0,
      bonus: 0,
    }),
  )
}
function scenario(ids: string[]) {
  const team = units(ids)
  const log: string[] = []
  const c = new Cleanse(team, 928, 0, example, (label) => log.push(label))
  const life = new Survival(team, 928, 0)
  life.hooks.onCleanse = (i, j) => c.clean(i, j)
  life.hooks.onStrike = (i) => {
    c.struck(i, 0)
  }
  life.open()
  return { team, c, life, log }
}

test('未启用或全部为零时不附加增益和减速，不产生无效日志', () => {
  const team = units(['1106', '1111', '1203', '1101'])
  for (const config of [undefined, { enemyDef: 0, slow: 0, slowChance: 0 }]) {
    const log: string[] = []
    const c = new Cleanse(team, 1, 0, config, (label) => log.push(label))
    for (const i of [0, 1, 2, 3]) {
      assert.equal(c.defense, 0)
      assert.equal(c.before(i, 'skill'), false)
      assert.equal(c.after(i, 'skill', 4), false)
      assert.equal(c.struck(i, 0), false)
      assert.equal(c.clean(3, i), false)
      assert.equal(c.attackBonus(i), 0)
    }
    assert.deepEqual(log, [])
  }
})

test('佩拉战技、卢卡战技和罗刹终结技在命中前移除防御增益，各自其他动作不触发', () => {
  for (const [id, action] of [
    ['1106', 'skill'],
    ['1111', 'skill'],
    ['1203', 'ult'],
  ] as const) {
    const team = units([id])
    const c = new Cleanse(team, 1, 0, example)
    const hit = () =>
      direct({
        level: 80,
        enemy: 80,
        raw: 1000,
        resistance: 0,
        vulnerability: 0,
        broken: true,
        shred: -c.defense,
        bonus: 0,
        critExtra: 0,
      })
    assert.equal(hit(), 400)
    assert.equal(c.before(0, 'basic'), false)
    assert.equal(c.before(0, action === 'skill' ? 'ult' : 'skill'), false)
    assert.equal(c.defense, 50)
    assert.equal(c.before(0, action), true)
    assert.equal(hit(), 500)
    assert.equal(c.before(0, action), false)
  }
})

test('佩拉驱散当次不吃追歼，下一次攻击只生效一次，换敌重建防御增益并保留我方状态', () => {
  const { c } = scenario(['1106', '1009', '1105', '1002'])
  c.struck(3, 0)
  c.before(0, 'skill')
  assert.equal(c.attackBonus(0), 0)
  c.after(0, 'skill', 0)
  c.newTarget()
  assert.equal(c.defense, 50)
  assert.equal(c.count(3), 2)
  c.before(1, 'skill')
  assert.equal(c.attackBonus(1), 0)
  c.after(1, 'skill', 0)
  c.before(0, 'ult')
  assert.equal(c.attackBonus(0), 20)
  c.after(0, 'ult', 0)
  assert.equal(c.attackBonus(0), 0)
  c.before(0, 'basic')
  assert.equal(c.attackBonus(0), 0)
})

test('重返幽冥按暴击次数尝试，每次攻击最多驱散一次，命途不符与未暴击均不触发', () => {
  const team = ['1002', '1106'].map((id) =>
    resolve({ ...template(id), mode: 'gear', cone: '21031', rank: 5, ehr: 200 }),
  )
  assert.equal(team[0].passive, '21031')
  assert.equal(team[1].passive, '')
  const size = 4096
  let one = 0,
    four = 0
  for (let k = 0; k < size; k++) {
    const c = new Cleanse(team, 17, k, example)
    assert.equal(c.after(1, 'skill', 4), false)
    assert.equal(c.after(0, 'basic', 0), false)
    assert.equal(c.defense, 50)
    const d = new Cleanse(team, 17, k, example)
    const log: string[] = []
    const e = new Cleanse(team, 17, k, example, (label) => log.push(label))
    const p = d.after(0, 'skill', 1)
    const q = e.after(0, 'skill', 4)
    if (p) one++
    if (q) four++
    if (p) assert.ok(q)
    assert.equal(e.defense, q ? 0 : 50)
    assert.equal(log.filter((s) => s === '驱散增益').length, Number(q))
  }
  assert.ok(Math.abs(one / size - 0.32) < 0.035)
  assert.ok(Math.abs(four / size - (1 - 0.68 ** 4)) < 0.035)
})

test('减速只在目标两个自然回合离场时递减，刷新后不误扣，可被及时净化', () => {
  const { c } = scenario(['1002', '1101', '1105', '1211'])
  assert.ok(c.struck(0, 0))
  assert.equal(c.slow(0), 25)
  c.enter(1)
  c.leave(1)
  assert.equal(c.count(0), 2)
  c.enter(0)
  c.leave(0)
  assert.equal(c.count(0), 1)
  c.enter(0)
  c.struck(0, 1)
  c.leave(0)
  assert.equal(c.count(0), 2)
  c.enter(0)
  c.leave(0)
  c.enter(0)
  c.leave(0)
  assert.equal(c.slow(0), 0)
  c.struck(0, 2)
  c.enter(0)
  assert.equal(c.clean(3, 0), false)
  assert.equal(c.clean(1, 0), true)
  assert.equal(c.clean(1, 0), false)
  c.leave(0)
  assert.equal(c.count(0), 0)
  c.struck(0, 3)
  c.clear(0)
  assert.equal(c.slow(0), 0)
})

test('普通减速按效果抵抗计算，不占用符玄抗控，也不套用罗刹的控制抵抗或阿兰的持续伤害抵抗', () => {
  const ids = ['1208', '1203', '1008', '1212']
  const base = units(ids)
  const c = new Cleanse(base, 12, 0, example)
  for (const i of [0, 1, 2, 3]) assert.ok(c.struck(i, i))
  const high = new Cleanse(units(ids, 65), 12, 0, example)
  assert.equal(high.struck(3, 0, 35), false)
  const blocked = new Cleanse(units(ids, 120), 12, 0, example)
  assert.equal(blocked.struck(0, 0), false)
  const team = units(ids, 50)
  const hits = Array.from({ length: 4096 }, (_, sample) => {
    const x = new Cleanse(team, 12, sample, { ...example, slowChance: 80 })
    return Number(x.struck(0, 0))
  })
  assert.ok(Math.abs(hits.reduce((a, b) => a + b, 0) / hits.length - 0.4) < 0.03)
})

test('三月七、娜塔莎及罗刹战技净化单体，玲可仅终结技净化全体', () => {
  const { c, life } = scenario(['1001', '1105', '1203', '1110'])
  for (let i = 0; i < 4; i++) c.struck(i, i)
  life.cast(3, 'skill', 0)
  assert.equal(c.slow(0), 25)
  life.cast(1, 'ult', 0)
  assert.equal(c.slow(0), 25)
  for (let i = 0; i < 3; i++) {
    life.cast(i, 'skill', i)
    assert.equal(c.count(i), 0)
    assert.equal(c.count(3), 2)
  }
  for (let i = 0; i < 3; i++) c.struck(i, i + 4)
  life.cast(3, 'ult', 0)
  for (let i = 0; i < 4; i++) assert.equal(c.count(i), 0)
})

test('敌方直接命中先施加减速，罗刹应急战技随后净化并治疗，冷却期间保留减速', () => {
  const { c, life, log } = scenario(['1203', '1009', '1002', '1108'])
  const first = life.strike(0, 12000, 80)
  assert.equal(first.damage, 6000)
  assert.equal(c.slow(first.target), 0)
  assert.equal(life.hp[first.target], 5400)
  assert.ok(log.indexOf('施加减速') >= 0)
  assert.ok(log.indexOf('施加减速') < log.indexOf('净化减速'))
  const second = life.strike(1, 1000, 80)
  assert.equal(c.slow(second.target), 25)
})

test('藿藿禳命只消耗成功解除的次数，六次用尽后从新一次终结技恢复', () => {
  const { c, life } = scenario(['1217', '1002', '1009', '1105'])
  // 空治疗和重复照顾同一目标都不能消耗额外次数。
  for (let i = 0; i < 8; i++) life.before(1, 'ult')
  for (let n = 0; n < 6; n++) {
    c.struck(1, n)
    life.before(1, 'ult')
    assert.equal(c.slow(1), 0)
  }
  c.struck(1, 6)
  life.before(1, 'ult')
  assert.equal(c.slow(1), 25)
  life.cast(0, 'ult', 0)
  life.start(1)
  assert.equal(c.slow(1), 0)
})

test('护盾完全吸收的直接攻击仍可附加普通减速，分摊扣血不重复施加', () => {
  const { life, c } = scenario(['1104', '1208', '1002', '1101'])
  life.cast(0, 'ult', 0)
  life.cast(1, 'skill', 1)
  const hit = life.strike(0, 200, 80)
  assert.equal(hit.damage, 0)
  assert.ok(hit.absorbed > 0)
  assert.equal(c.slow(hit.target), 25)
  for (let j = 0; j < 4; j++) if (j !== hit.target) assert.equal(c.slow(j), 0)
})

const panel = (id: string, spd = 1, patch: Partial<Member> = {}): Member => ({
  ...template(id, spd),
  hp: 10000,
  def: 1000,
  atk: 1000,
  crit: 0,
  cd: 0,
  err: 100,
  bonus: 0,
  start: 0,
  cone: '',
  ...patch,
})
function scene(team: Member[], params: Partial<Config> = {}, target: Partial<Encounter> = {}): Config {
  return configSchema.parse({
    ...defaultConfig(),
    team,
    cycles: 1,
    sp: 5,
    strategy: 'auto',
    enemyLevel: 80,
    enemySpd: 1,
    encounter: {
      hp: 1e6,
      weaknesses: [],
      toughness: 100,
      hitEnergy: 0,
      rawDamage: 500,
      modifiers: example,
      ...target,
    },
    ...params,
  })
}
function trace(cfg: Config, sample = 0) {
  const team = cfg.team.map(resolve)
  const policy = candidates(team, false)[0]
  const r = run(cfg, team, policy, sample, true)
  const quiet = run(cfg, team, policy, sample, false)
  assert.equal(r.total, quiet.total)
  assert.deepEqual(r.combat, quiet.combat)
  return r
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `实算 ${a}，期望 ${b}`)

test('佩拉战技驱散先于本次伤害，追歼只增强第二击，移除正面状态不直接触发负面回能', () => {
  const team = [panel('1106', 125), panel('1105'), panel('1211'), panel('1110')]
  // 固定佩拉为主输出，隔离自动模式按点数改用普攻的决策。
  const r = trace(scene(team, { cycles: 2, strategy: 'smart' }))
  assert.deepEqual(
    r.events.map((e) => e.energy),
    [30, 60, 90],
  )
  for (const [k, e] of r.events.entries()) near(e.damage, 1000 * 2.1 * (k === 1 ? 1.2 : 1) * 0.45)
  assert.equal(r.timeline.flatMap((t) => t.stages).filter((s) => s.label === '驱散增益').length, 1)
})

test('罗刹起手终结技解除第一名敌人的增益，换敌后新目标重新拥有防御提升', () => {
  const cfg = scene(
    [panel('1203', 1, { start: 100 }), panel('1105', 150), panel('1211'), panel('1110')],
    {},
    { hp: 1000, targets: 2 },
  )
  const [ult, kill, hit] = trace(cfg).events
  near(ult.damage, 2000 * 0.45)
  near(kill.damage, 100)
  near(hit.damage, 1000 * (100 / (100 + 100 * 1.5)) * 0.9)
  assert.equal(hit.frame!.targetNumber, 2)
})

test('减速保留原路程，按基础速度扣除，改变实际到达时刻', () => {
  const cfg = scene([panel('1106', 100), panel('1105'), panel('1211'), panel('1110')], {
    enemySpd: 125,
  })
  let checked = 0
  for (let sample = 0; sample < 32; sample++) {
    const { events } = trace(cfg, sample)
    const [enemy, pela] = events
    near(enemy.av, 80)
    const targeted = enemy.target === '佩拉'
    const speed = targeted ? 100 - 105 * 0.25 : 100
    if (targeted) checked++
    near(pela.speed, speed)
    near(pela.av, 80 + (10000 - 100 * 80) / speed)
  }
  assert.ok(checked > 0 && checked < 32)
})

test('布洛妮娅净化同一目标后立刻拉至零，目标进入新回合时恢复原速', () => {
  const cfg = scene([panel('1003', 100), panel('1101', 125), panel('1105'), panel('1110')], {
    enemySpd: 200,
  })
  let count = 0
  for (let k = 0; k < 32; k++) {
    const r = trace(cfg, k)
    if (r.events[0].target !== '姬子') continue
    count++
    const [, bronya, himeko] = r.events
    near(bronya.av, 80)
    near(himeko.av, 80)
    near(himeko.speed, 100)
    const owner = r.timeline.find((t) => t.owner === '布洛妮娅')!
    const clean = owner.stages.findIndex((s) => s.label === '净化减速')
    assert.ok(clean >= 0 && clean < owner.stages.findIndex((s) => s.label === '拉条至零'))
  }
  assert.ok(count > 0)
})

test('重返幽冥按攻击完成后驱散的口径结算，后手队友能感知结果', () => {
  const cfg = scene([
    panel('1002', 15, { mode: 'gear', cone: '21031', rank: 5, err: 0, crit: 100 }),
    panel('1105', 100),
    panel('1211'),
    panel('1110'),
  ])
  const seen = new Set<boolean>()
  for (let k = 0; k < 48; k++) {
    const result = trace(cfg, k)
    const dispelled = result.timeline[1].stages.some((s) => s.label === '驱散增益')
    seen.add(dispelled)
    const [first, second] = result.events
    assert.equal(first.crits, 4)
    // 目标在同一招内暂不重算防御乘区，四段均受初始 50% 防御提升影响。
    for (const [i, w] of [0.3, 0.15, 0.15, 0.4].entries())
      near(first.segments![i].damage, first.damage * w)
    near(second.damage, 1000 * (dispelled ? 0.5 : 0.4) * 0.9)
  }
  assert.equal(seen.size, 2)
})

test('不传实验参数与明确关闭所有实验完全一致', () => {
  const team = [
    panel('1106', 110),
    panel('1203', 125, { start: 100 }),
    panel('1002', 105),
    panel('1101', 100),
  ]
  const off = scene(
    team,
    { enemySpd: 145, cycles: 3 },
    { modifiers: { enemyDef: 0, slow: 0, slowChance: 0 } },
  )
  const omitted = scene(team, { enemySpd: 145, cycles: 3 }, { modifiers: undefined })
  assert.deepEqual(trace(off), trace(omitted))
})

test('驭空襄尺抵抗一次本应命中的减速，只有本人的两个常规回合可以重置冷却', () => {
  const { c, log } = scenario(['1207', '1101', '1105', '1203'])
  assert.equal(c.struck(0, 0, 100), false) // 效果抵抗已满，保留第一次襄尺。
  assert.equal(c.struck(0, 1), false)
  assert.equal(c.slow(0), 0)
  for (const slot of [1, 2, 3]) {
    c.enter(slot)
    c.leave(slot)
  }
  assert.equal(c.struck(0, 2), true)
  c.enter(0)
  c.leave(0)
  assert.equal(c.count(0), 1)
  c.newTarget()
  assert.equal(c.struck(0, 3), true)
  c.enter(0)
  c.leave(0)
  assert.equal(c.struck(0, 4), false)
  assert.equal(c.count(0), 1)
  assert.equal(log.filter((x) => x === '襄尺抵抗').length, 2)
})
