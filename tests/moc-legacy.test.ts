import test from 'node:test'
import assert from 'node:assert/strict'
import { mocSeasons, mocEnemy, type MocSeasonId } from '../src/engine/moc'
import { defaultConfig, defaultEncounter, resolve, template, type Config } from '../src/engine/model'
import { EncounterState } from '../src/engine/encounter'
import { type LegacyHooks } from '../src/engine/legacyTurbulence'

function setup(id: MocSeasonId, fixed = 0, enabled = true) {
  const season = mocSeasons.find((x) => x.id === id)!
  const roster = ['1002', '1105', '1110', '1203'].map((x) => ({ ...template(x), hp: 4000, cone: '' }))
  const rows = [mocEnemy('1013010', 90, false, id), mocEnemy('1002030', 90, false, id)]
  const config: Config = {
    ...defaultConfig(),
    team: roster,
    seed: 11,
    enemyLevel: 90,
    encounter: {
      ...defaultEncounter(),
      waves: [rows, rows],
      moc: { season: id, effect: season.turbulence, floor: 10, side: 'upper', enabled, fixed },
    },
  }
  const f = new EncounterState(config, roster.map(resolve), 0)
  const m = f.weather.legacy
  const advance: number[] = [],
    damage: number[][] = [],
    dots: number[][] = [],
    notes: string[] = [],
    draws: string[] = []
  let sp = 0
  const h: LegacyHooks = {
    focus: (j) => f.select(j),
    advance: (i) => advance.push(i),
    debuffs: () => (f.index === 0 ? 9 : 1),
    strike: (n, k, total) => damage.push([f.index, n, k, total]),
    note: (key) => notes.push(key),
    dots: (k) => dots.push([f.index, k]),
    summon: (key) => {
      f.summonEnemy(mocEnemy(key, 90, true, id))
    },
    sp: (n) => {
      sp += n
    },
    randomDamage: (_i, mult, el) => {
      draws.push(el)
      return mult * 10
    },
  }
  return { f, m, h, advance, damage, dots, draws, notes, sp: () => sp }
}
const hits = [
  { index: 0, count: 4, damage: 1200 },
  { index: 1, count: 1, damage: 400 },
]
test('琥珀恩赐只拉条符合命途者，重复换波不重触同一轮的事件，增伤到完整离场才消失', () => {
  const { m, h, advance } = setup('117')
  m.begin(0, true, h)
  m.begin(0, true, h)
  assert.deepEqual(advance, [0])
  m.allyEnter(0)
  assert.equal(m.bonus(0), 50)
  assert.equal(m.bonus(1), 0)
  m.allyLeave(0)
  assert.equal(m.bonus(0), 0)
  m.begin(1, false, h)
  assert.deepEqual(advance, [0, 0])
})
test('寒铁砥砺和蹈冰寻火只按每名目标的其他负面数加一，最高五层，下轮重算', () => {
  for (const id of ['110', '111'] as const) {
    const { m, h, f } = setup(id)
    m.begin(0, true, h)
    assert.equal(m.count, 1)
    assert.equal(m.shred(), id === '111' ? 30 : 0)
    assert.equal(m.enemyReduction(), id === '110' ? 20 : 0)
    f.select(1)
    assert.equal(m.shred(), id === '111' ? 12 : 0)
    assert.equal(m.enemyReduction(), id === '110' ? 8 : 0)
    h.debuffs = () => 0
    m.begin(1, false, h)
    assert.equal(f.index, 1)
    assert.equal(m.shred(), id === '111' ? 6 : 0)
    assert.equal(m.enemyReduction(), id === '110' ? 4 : 0)
  }
})
test('风暴止息的 80% 门槛不含恰好 80%，进入后损血不会提前移除', () => {
  const { m, h, f } = setup('112')
  f.life.hp[0] = 3200
  f.life.hp[1] = 3201
  m.begin(0, true, h)
  assert.equal(m.atkPct(0), 0)
  m.allyEnter(1)
  f.life.hp[1] = 2500
  assert.equal(m.atkPct(1), 50)
  m.allyLeave(1)
  assert.equal(m.atkPct(1), 0)
})
test('孤航天海以最高层数而非全队总和计算；缺少校准值时只保留减伤与清层', () => {
  for (const value of [0, 125]) {
    const { m, h, damage, notes } = setup('113', value)
    m.begin(0, true, h)
    for (const slot of [0, 0, 0, 0, 1, 1, 2]) m.lost(slot)
    assert.deepEqual(
      [0, 1, 2, 3].map((i) => m.mitigation(i)),
      [36, 24, 12, 0],
    )
    m.begin(1, false, h)
    assert.deepEqual(
      damage,
      value
        ? [
            [0, 375, 1, 1],
            [1, 375, 1, 1],
          ]
        : [],
    )
    assert.equal(notes.includes('固定伤害待核'), !value)
    assert.equal(m.mitigation(0), 0)
  }
})
test('泪雨长战每个追击目标分别计两回合，刷新时不误扣本次离场', () => {
  const { m, h, f } = setup('114')
  m.begin(0, true, h)
  m.after(0, 'skill', hits, 1000, h)
  assert.equal(m.resPen(), 0)
  m.after(0, 'follow', hits, 1000, h)
  assert.equal(m.resPen(), 30)
  m.enter()
  m.after(0, 'follow', [hits[0]], 1000, h)
  m.leave()
  m.enter()
  m.leave()
  assert.equal(m.resPen(), 30)
  m.enter()
  m.leave()
  assert.equal(m.resPen(), 0)
  f.select(1)
  assert.equal(m.resPen(), 30)
})
test('药王垂迹逐目标触发双倍持续伤害，不重复结算波次与轮边界', () => {
  const { m, h, dots } = setup('115')
  m.begin(0, true, h)
  m.begin(0, true, h)
  m.begin(1, false, h)
  assert.deepEqual(dots, [
    [0, 2],
    [1, 2],
    [0, 2],
    [1, 2],
  ])
})
test('三期扑满各自增伤类型、击杀结算、易伤持续与叠层上限', () => {
  for (const id of ['1001', '1002', '1003'] as const) {
    const { m, h, f, sp, damage } = setup(id, 125)
    m.begin(0, true, h)
    assert.equal(f.aliveCount, 3)
    assert.equal(m.vuln('skill'), 0)
    f.select(2)
    assert.equal(f.target.enemyId, '8002050')
    assert.equal(m.vuln('basic'), id === '1003' ? 0 : 200)
    assert.equal(m.vuln('skill'), id === '1003' ? 200 : 0)
    assert.equal(m.vuln('ult'), id === '1001' ? 0 : 200)
    assert.equal(m.vuln('dot'), id === '1001' ? 200 : 0)
    f.hp = 0
    m.kill(0, h)
    m.kill(0, h)
    assert.equal(sp(), id === '1001' ? 2 : 0)
    assert.deepEqual(
      damage,
      id === '1002'
        ? [
            [0, 125, 1, 1],
            [1, 125, 1, 1],
          ]
        : [],
    )
    f.select(0)
    assert.equal(m.vuln(), id === '1003' ? 30 : 0)
    if (id === '1003') {
      for (let k = 1; k <= 2; k++) {
        m.begin(k, false, h)
        f.select(f.foes.length - 1)
        f.hp = 0
        m.kill(0, h)
        f.select(0)
      }
      assert.equal(m.vuln(), 60)
      m.enter()
      m.leave()
      assert.equal(m.vuln(), 60)
      m.enter()
      m.leave()
      assert.equal(m.vuln(), 0)
    }
  }
})
test('生劫火劫同人连续行动时的增伤不叠层，离神生效一个敌方回合，结束时只结算一次', () => {
  const { m, h, damage, f } = setup('1004')
  m.begin(0, true, h)
  m.before(0)
  assert.equal(m.bonus(0), 0)
  for (let k = 0; k < 20 && !m.frozen(); k++) {
    m.before(0)
    assert.equal(m.bonus(0), 40)
    m.after(0, 'basic', [hits[0]], 1000, h)
  }
  assert.equal(m.frozen(), true)
  m.enter()
  assert.equal(m.bonus(0), 0)
  m.leave()
  m.enter()
  m.leave()
  assert.equal(m.frozen(), false)
  assert.deepEqual(damage, [[0, f.target.hp * 0.15, 1, 1]])
  m.before(0)
  m.before(1)
  assert.equal(m.bonus(1), 0)
})
test('建木降临只从精英传递，不漏算同一攻击内的击破和附加伤害，不递归传递', () => {
  const { m, h, damage, f } = setup('1005')
  m.begin(0, true, h)
  assert.equal(m.count, 1)
  m.after(0, 'skill', [{ ...hits[0], bonus: 100, instant: 200 }, hits[1]], 1000, h)
  m.transfer(200, h)
  f.select(1)
  m.transfer(300, h)
  assert.deepEqual(damage, [
    [1, 450, 1, 1],
    [1, 60, 1, 1],
  ])
})
test('镇伏玄根每个受击目标各四次 60% 附伤，随机流可复现，单招多段不重复计数', () => {
  const trial = () => {
    const { m, h, damage, draws } = setup('1006')
    m.begin(0, true, h)
    m.after(0, 'basic', hits, 1000, h)
    assert.equal(damage.length, 0)
    m.after(0, 'ult', [...hits, hits[0]], 1000, h)
    assert.equal(damage.length, 8)
    assert.ok(
      damage.every(
        (d, i) => d[0] === Math.floor(i / 4) && d[1] === 600 && d[2] === (i % 4) + 1 && d[3] === 4,
      ),
    )
    m.after(0, 'follow', [hits[1]], 1000, h)
    assert.equal(draws.length, 12)
    return draws
  }
  assert.deepEqual(trial(), trial())
})
test('关闭紊流时不施加负面、不拉条、不召唤、不附伤、不减伤', () => {
  for (const row of mocSeasons.filter((s) => s.number < 16)) {
    const { m, h, f, damage, dots, advance } = setup(row.id, 100, false)
    m.begin(0, true, h)
    m.before(0)
    m.before(0)
    m.after(0, 'ult', hits, 1000, h)
    m.lost(0)
    m.begin(1, false, h)
    assert.deepEqual(
      [damage.length, dots.length, advance.length, f.aliveCount, m.count, m.mitigation(0), m.bonus(0)],
      [0, 0, 0, 2, 0, 0, 0],
    )
  }
})

test('同一轮战斗回放中核对立即行动、最高层固定伤害、双倍持续伤害、追击降抗和四次随机附伤', async () => {
  const { run } = await import('../src/engine/rotation')
  const { candidates } = await import('../src/engine/strategy')
  const trial = (id: MocSeasonId, hero: string, spd = 1, start = 0, enemyId?: string, enemySpd = 1) => {
    const season = mocSeasons.find((s) => s.id === id)!
    const roster = [hero, '1105', '1110', '1211'].map((code, i) => ({
      ...template(code, i === 0 ? spd : 1),
      atk: 1000,
      hp: 20000,
      def: 1000,
      crit: 0,
      cd: 0,
      res: 0,
      start: i === 0 ? start : 0,
      bonus: 0,
      cone: '',
      err: 100,
    }))
    const c: Config = {
      ...defaultConfig(),
      strategy: 'auto',
      enemyLevel: 80,
      enemyRes: 0,
      samples: 1,
      seed: 1,
      team: roster,
      cycles: 2,
      encounter: {
        ...defaultEncounter(),
        waves: [
          [
            {
              enemyId,
              hp: 1e6,
              spd: enemySpd,
              weaknesses: [],
              rawDamage: 100,
              toughness: 100,
              rank: 'elite',
            },
          ],
        ],
        moc: { season: id, floor: 6, side: 'upper', effect: season.turbulence, fixed: 5000 },
      },
    }
    const allies = roster.map(resolve)
    const policy = candidates(allies, false)[0]
    const replay = run(c, allies, policy, 0, true)
    const quiet = run(c, allies, policy, 0, false)
    assert.equal(replay.total, quiet.total)
    assert.ok(Math.abs(replay.events.reduce((n, x) => n + x.damage, 0) - quiet.total) < 1e-6)
    return replay
  }
  const hunt = trial('117', '1002')
  assert.deepEqual(
    hunt.events.map((x) => x.av),
    [0, 150],
  )
  assert.ok(Math.abs(hunt.events[0].damage - 1000 * 2.6 * 0.45 * 1.5) < 1e-7)
  const guard = trial('113', '1109', 1, 0, '1002020', 160)
  const attacked = guard.events
    .filter((e) => e.av < 150 && e.frame?.victims?.length)
    .flatMap((e) => e.frame!.victims!.map((t) => t.target))
  const max = Math.max(...attacked.map((i) => attacked.filter((j) => j === i).length))
  assert.equal(guard.combat!.turbulence, max * 5000)
  const burn = trial('115', '1210', 80)
  const tick = burn.events.find((e) => e.action === '持续伤害' && e.av === 150)
  assert.ok(tick && Math.abs(tick.damage - 1000 * 2.182 * 1.2 * 0.45 * 2) < 1e-7)
  const counters = trial('114', '1107', 1, 0, '2012010', 145).events.filter((e) => e.reason === '反击')
  assert.ok(Math.abs(counters[1].damage - 1.3 * counters[0].damage) < 1e-7)
  const rainbow = trial('1006', '1002', 1, 100)
  assert.equal(rainbow.events.filter((e) => e.action === '记忆紊流').length, 4)
  assert.equal(rainbow.combat!.turbulence, 4 * 600 * 0.45)
})

test('提前解除离神只结算一次，同目标下次离开回合不再追加', () => {
  const { m, h, damage, f } = setup('1004')
  m.begin(0, true, h)
  m.before(0)
  for (let k = 0; k < 20 && !m.frozen(); k++) {
    m.before(0)
    m.after(0, 'basic', [hits[0]], 1000, h)
  }
  assert.ok(m.cleanseFreeze())
  assert.ok(!m.cleanseFreeze())
  m.enter()
  m.leave()
  assert.deepEqual(damage, [[0, f.target.hp * 0.15, 1, 1]])
})
