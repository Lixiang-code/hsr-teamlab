import assert from 'node:assert/strict'
import test from 'node:test'
import {
  configSchema,
  defaultConfig,
  template,
  resolve,
  type Member,
  type Config,
  type Encounter,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

function unit(id: string, spd = 1, patch: Partial<Member> = {}): Member {
  return {
    ...template(id, spd),
    hp: 10000,
    atk: 1000,
    crit: 0,
    cd: 0,
    err: 100,
    bonus: 0,
    start: 0,
    cone: '',
    ...patch,
  }
}
const solo = (u: Member) => [u, unit('1105'), unit('1211'), unit('1110')]
function scene(team: Member[], params: Partial<Config> = {}, enemy: Partial<Encounter> = {}) {
  return configSchema.parse({
    ...defaultConfig(),
    team,
    cycles: 1,
    sp: 5,
    strategy: 'auto',
    enemyLevel: 80,
    enemySpd: 1,
    encounter: { hp: 1e6, weaknesses: [], toughness: 100, hitEnergy: 0, rawDamage: 0, ...enemy },
    ...params,
  })
}
function near(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-6, `实算 ${a}，预期 ${b}`)
}

function trial(cfg: Config) {
  const team = cfg.team.map(resolve)
  const p = candidates(team, false)[0]
  const traced = run(cfg, team, p, 0, true)
  const silent = run(cfg, team, p, 0, false)
  near(traced.total, silent.total)
  assert.deepEqual(traced.units, silent.units)
  assert.deepEqual(traced.combat, silent.combat)
  near(
    traced.events.reduce((s, e) => s + e.damage, 0),
    traced.total,
  )
  near(
    traced.units.reduce((s, u) => s + u.damage, 0),
    traced.total,
  )
  return traced
}

test('刃战技不额外占回合，第四次强化普攻后先追击再开大，固定靶与无攻击敌人结果一致', () => {
  const cfg = scene(solo(unit('1205', 100)), { cycles: 4, sp: 1 })
  const live = trial(cfg)
  const fixed = trial({ ...cfg, encounter: undefined })
  const group = live.timeline.filter((t) => t.kind === 'turn')
  assert.equal(group.length, 4)
  assert.equal(group[0].stages.filter((s) => s.label === '回合内战技').length, 1)
  assert.deepEqual(
    group.map((t) => t.av),
    [100, 200, 300, 400],
  )
  assert.deepEqual(
    live.events.map((e) => e.action),
    [...Array(4).fill('强化普攻'), '追加攻击', '终结技'],
  )
  assert.deepEqual(
    live.events.map((e) => e.frame!.hp[0]),
    [6000, 5000, 4000, 3000, 6000, 5000],
  )
  assert.deepEqual(
    live.events.map((e) => e.energy),
    [30, 60, 90, 120, 130, 5],
  )
  assert.ok(live.events.every((e) => e.sp === 0))
  const main = 4 * 10000 * 1.3 * 1.4 * 0.45
  const follow = 10000 * 1.3 * 1.6 * 0.45
  // 7 千点耗血 + 3000 有效治疗的 25% + 大招压到半血时的 1000 点。
  const ult = (10000 * 1.5 + (7000 + 750 + 1000) * 1.2) * 1.4 * 0.45
  near(live.combat!.follow, follow)
  near(live.events.at(-1)!.damage, ult)
  near(live.total, main + follow + ult)
  near(live.total, fixed.total)
  near(live.combat!.healed, 3000)
})

test('镜流第二动转魄，在同一 AV 开启新回合，扣血让刃完成第五次充能并插入追击', () => {
  const cfg = scene(
    [
      unit('1212', 100, { hp: 8000, crit: 100 }),
      unit('1205', 180),
      unit('1008', 1, { hp: 6000 }),
      unit('1214', 1, { hp: 4000 }),
    ],
    { cycles: 2, sp: 3 },
  )
  const result = trial(cfg)
  const turns = result.timeline.filter((t) => t.owner === '镜流')
  assert.equal(turns.length, 3)
  near(turns[0].av, 100)
  near(turns[1].av, 200)
  near(turns[2].av, 200)
  assert.equal(turns[1].end, turns[2].start)
  assert.equal(turns[1].stages.filter((t) => t.label === '转魄提前').length, 1)
  const at200 = result.events.slice(turns[1].start, turns[2].end)
  assert.deepEqual(
    at200.map((e) => [e.name, e.action, e.energy]),
    [
      ['镜流', '战技', 70],
      ['镜流', '强化战技', 108],
      ['刃', '追加攻击', 115],
    ],
  )
  assert.ok(at200.every((e) => e.sp === 0))
  const [normal, enhanced, follow] = at200
  assert.deepEqual(normal.frame!.hp, [8000, 4000, 6000, 4000])
  assert.deepEqual(enhanced.frame!.hp, [8000, 3500, 5700, 3800])
  assert.deepEqual(follow.frame!.hp, [8000, 6500, 5700, 3800])
  near(normal.damage, 8000 * 1.5 * 0.45)
  near(enhanced.damage, 8000 * 1.5 * (1 + 0.44 * 3) * 0.45)
  assert.equal(enhanced.hits, 5)
  for (const [k, w] of [0.1, 0.1, 0.1, 0.2, 0.5].entries())
    near(enhanced.segments![k].damage, enhanced.damage * w)
  near(follow.damage, 10000 * 1.3 * 1.6 * 0.45)
  assert.equal(follow.hits, 3)
})

test('阿兰零点持续耗血输出，低血击杀后仅结算实得伤害和一次自疗', () => {
  // 锁定极低回能，隔离普通战技和终结技的影响。
  const cfg = scene(solo(unit('1008', 100, { err: 1 })), { sp: 0, cycles: 5 }, { hp: 6000 })
  const result = trial(cfg)
  assert.equal(result.events.length, 5)
  let remaining = 6000
  for (const [n, e] of result.events.entries()) {
    assert.equal(e.action, '战技')
    assert.equal(e.sp, 0)
    const damage = Math.min(remaining, 1000 * 2.4 * (1 + 0.72 * 0.15 * (n + 1)) * 0.45)
    near(e.damage, damage)
    remaining -= damage
    near(e.frame!.hp[0], 10000 - 1500 * (n + 1) + (n === 4 ? 2000 : 0))
  }
  near(result.combat!.healed, 2000)
  near(result.combat!.clearAV!, 500)
  near(result.total, 6000)
})

test('毁灭开拓者先手回能，二次击破后攻击叠满，已破韧目标无 10% 减伤', () => {
  const cfg = scene(
    solo(unit('8001', 125)),
    { cycles: 2, enemySpd: 80 },
    { toughness: 20, weaknesses: ['物理'] },
  )
  const result = trial(cfg)
  const skills = result.events.filter((e) => e.action === '战技')
  assert.deepEqual(
    skills.map((e) => e.energy),
    [45, 75, 105],
  )
  const base = resolve(cfg.team[0]).baseAtk
  for (const [n, e] of skills.entries()) {
    near(e.av, (n + 1) * 80)
    const direct = (1000 + 0.2 * n * base) * 1.25 * 1.25 * (n === 2 ? 0.5 : 0.45)
    near(e.damage - e.frame!.breakDamage, direct)
    near(e.frame!.breakDamage, n === 2 ? 0 : 3767.5533 * 0.9)
  }
  near(result.events.find((e) => e.action === '敌方攻击')!.av, (10000 * 1.25) / 80)
})

test('雪衣终结技、两名队友与战技叠八层，三段追击在第二段击破并按实得削韧结算', () => {
  const cfg = scene(
    [unit('1214', 100, { break: 100, start: 100 }), unit('1105', 125), unit('1211', 120), unit('1110')],
    {},
    { toughness: 90, weaknesses: ['量子', '物理', '雷'] },
  )
  const result = trial(cfg)
  assert.deepEqual(
    result.events.map((e) => e.frame!.toughness),
    [50, 40, 30, 10, 0],
  )
  const [ult, , , skill, follow] = result.events
  near(ult.damage, 1000 * 2.5 * (1 + 1 + 0.6 + 0.1) * 0.45)
  near(skill.damage, 1000 * 1.4 * (1 + 1) * 0.45)
  assert.equal(follow.action, '追加攻击')
  assert.equal(follow.av, skill.av)
  assert.equal(follow.energy, 41)
  assert.equal(follow.sp, skill.sp)
  assert.deepEqual(
    follow.segments!.map((r) => r.after),
    [5, 0, 0],
  )
  const instance = 3767.5533 * (0.5 + 90 / 40) * 0.5 * 2 * 0.5 * 0.9
  near(follow.frame!.breakDamage, instance)
  near(result.combat!.follow, 1000 * 0.9 * 2 * (0.45 + 0.45 + 0.5))
  near(follow.damage, result.combat!.follow + instance)
})

test('雪衣未命中弱点时不积攒恶报，终结技可以穿透属性限制但只按实扣韧性给层', () => {
  const cfg = scene(
    solo(unit('1214', 100, { start: 100 })),
    { cycles: 3 },
    { toughness: 20, weaknesses: [] },
  )
  const result = trial(cfg)
  const first = result.events[0]
  near(first.damage - first.frame!.breakDamage, 1000 * 2.5 * (1 + 0.3 + 0.1) * 0.45)
  assert.equal(first.frame!.toughness, 0)
  assert.equal(result.events.filter((e) => e.action === '追加攻击').length, 0)
})
