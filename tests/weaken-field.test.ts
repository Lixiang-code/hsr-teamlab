import assert from 'node:assert/strict'
import test from 'node:test'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
  type EnemySpec,
} from '../src/engine/model'
import { candidates } from '../src/engine/strategy'
import { enemyPreset } from '../src/engine/enemyCatalog'
import { run } from '../src/engine/rotation'
import { direct } from '../src/engine/math'

const near = (a: number, b: number, e = 1e-7) =>
  assert.ok(Math.abs(a - b) < e, a + ' 与 ' + b + ' 不一致')

// 公开截图有 70 级娜塔莎、停云大招 35% 增伤与狮子吼的配对伤害，敌人等级未知。
// https://news.17173.com/z/xqtd/content/06202023/113836470.shtml 「基础乘区」及「虚弱乘区」。
// 只用相对变化作验证。以下满级对照场景固定增伤并压低陪测者速度，以隔离虚弱。
function scene(id = '1105', seed = 4, rank = 0, target: Partial<EnemySpec> = {}) {
  const team = [id, '1202', '1211', '1110'].map((key, i) => ({
    ...template(key, i === 0 ? 102 : 1),
    hp: 3814,
    def: 884,
    atk: 868,
    crit: i === 0 && id === '1105' && rank === 0 ? 11.7 : 0,
    cd: 63.9,
    bonus: 35,
    start: 0,
    err: 100,
    cone: '',
    res: 0,
    eidolon: i === 0 ? rank : 0,
  }))
  const foe = { ...enemyPreset('2011010', 80), hp: 1e6, spd: 60, rawDamage: 10, ...target }
  const c = configSchema.parse({
    ...defaultConfig(),
    team,
    seed,
    samples: 1,
    cycles: 4,
    enemyLevel: 80,
    enemyRes: 0,
    enemySpd: 60,
    strategy: 'auto',
    sp: 5,
    encounter: { ...defaultEncounter(), waves: [[foe]], techniques: [] },
  })
  const t = c.team.map(resolve),
    p = candidates(t, false)[0]
  const r = run(c, t, p, 0, true)
  assert.deepEqual({ ...r, events: [], timeline: [] }, run(c, t, p, 0, false))
  return r.events
}

test('狮子吼在 35% 增伤下独立降低娜塔莎普攻 30%，两次完整行动后到期', () => {
  const events = scene()
  assert.equal(events[1].action, '狮子吼')
  assert.equal(events[1].target, '娜塔莎')
  const e = events.filter((x) => x.slot === 0)
  assert.equal(e.length, 4)
  assert.ok(e.every((x) => x.action === '普攻' && x.crits === 0))
  assert.deepEqual(
    e.map((x) => x.segments![0].bonus),
    [35, 35, 35, 35],
  )
  assert.deepEqual(
    e.map((x) => x.segments![0].modifiers?.includes('虚弱 30%') ?? false),
    [false, true, true, false],
  )
  near(e[0].damage, 868 * 1.35 * 0.5 * 0.8 * 0.9)
  near(e[1].damage / e[0].damage, 0.7)
  near(e[1].damage, e[2].damage)
  near(e[0].damage, e[3].damage)
  near((266 * e[1].damage) / e[0].damage, 186, 1)
})

test('狮子吼减伤按每段结算，多段普攻和同一攻击的独立附伤都不漏算', () => {
  const normal = scene('1203', 1, 0, { weaknesses: [], toughness: 300, spd: 95 }).filter(
    (x) => x.action === '普攻',
  )
  assert.equal(normal[0].hits, 3)
  for (let i = 0; i < 3; i++) near(normal[1].segments![i].damage / normal[0].segments![i].damage, 0.7)
  const extra = scene('1105', 1, 6).filter((x) => x.action === '普攻')
  const rider = (x: (typeof extra)[number]) => x.damage - x.segments![0].damage
  assert.ok(rider(extra[0]) > 0)
  near(rider(extra[1]) / rider(extra[0]), 0.7)
})

test('常规触电在受击目标行动时读施加者的虚弱，效果到期即恢复', () => {
  const ticks = scene('1103', 1, 0, { spd: 95 }).filter((x) => x.action === '持续伤害')
  assert.ok(ticks.length >= 3)
  near(ticks[1].damage / ticks[0].damage, 0.7)
  near(ticks[2].damage, ticks[0].damage)
})

test('同段击破时仅普攻受虚弱，击破与裂伤不随之减少', () => {
  const enemy = { toughness: 20, weaknesses: ['物理'] as EnemySpec['weaknesses'] }
  const weak = scene('1105', 4, 0, enemy),
    clear = scene('1105', 7, 0, enemy)
  assert.equal(weak[1].target, '娜塔莎')
  assert.notEqual(clear[1].target, '娜塔莎')
  const split = (e: typeof weak) => e.find((x) => x.frame?.breakDamage)!
  const bleed = (e: typeof weak) => e.find((x) => x.action === '持续伤害')!.damage
  const w = split(weak),
    s = split(clear)
  assert.ok(w.frame!.breakDamage > 0)
  near(w.frame!.breakDamage, s.frame!.breakDamage)
  near(w.segments![0].damage / s.segments![0].damage, 0.7)
  near(bleed(weak), bleed(clear))
})

// 以下三个瓦尔特对照来自同一篇公开文章，图的位置见 docs/field-weakness.md。
// 只看变动前后的比率。设两张图分别显示 a、b，检查乘过系数的 [a,a+1) 与 [b,b+1) 是否重叠。
for (const [name, a, b, change] of [
  ['暴击乘区 · 暴击伤害 55.8%', 657, 1025, { critExtra: 55.8 }],
  // 这里依第二张战斗截图录入 557。正文按显示的首击整数粗算，写成了 556。
  ['抗性乘区 · 银狼战技减抗 9.3%', 509, 557, { resistance: -9.3 }],
  ['减伤乘区 · 韧性耗尽前后', 419, 466, { broken: true }],
] as const) {
  test('社区截图独立对照 · 瓦尔特 · ' + name, () => {
    const h = {
      raw: 1000,
      level: 80,
      enemy: 80,
      critExtra: 0,
      bonus: 0,
      shred: 0,
      resistance: 0,
      vulnerability: 0,
      broken: false,
    }
    const ratio = direct({ ...h, ...change }) / direct(h)
    assert.ok((a + 1) * ratio > b && a * ratio < b + 1)
  })
}
