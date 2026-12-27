import assert from 'node:assert/strict'
import test from 'node:test'
import { enemyCatalog, enemyIds } from '../src/engine/enemyCatalog'
import { enemyCoverage, enemyReactions } from '../src/engine/enemyCoverage'
import { EnemyBrain, type EnemyMove } from '../src/engine/enemyActions'
import { EncounterState } from '../src/engine/encounter'
import { Afflictions } from '../src/engine/afflictions'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  template,
  resolve,
  type Config,
  type EnemySpec,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { executeEnemy } from '../src/engine/enemyTurn'

function enemy(enemyId: string, custom: Partial<EnemySpec> = {}): EnemySpec {
  return {
    enemyId,
    hp: 200000,
    toughness: 100,
    weaknesses: [],
    rawDamage: 100,
    spd: 1,
    effectRes: 0,
    resistance: 0,
    ...custom,
  }
}
function scene(foes: EnemySpec[], hero = '1002'): Config {
  return configSchema.parse({
    ...defaultConfig(),
    strategy: 'auto',
    samples: 1,
    sp: 5,
    cycles: 1,
    enemyLevel: 80,
    team: [hero, '1105', '1211', '1110'].map((id, i) => ({
      ...template(id, i ? 1 : 100),
      atk: 3000,
      hp: 20000,
      def: 1200,
      crit: 0,
      cd: 0,
      bonus: 0,
      err: 100,
      start: 0,
      res: 0,
      cone: '',
    })),
    encounter: { ...defaultEncounter(), hitEnergy: 0, priority: 'center', waves: [foes] },
  })
}
function near(v: number, expected: number) {
  assert.ok(Math.abs(v - expected) < 1e-5, v + ' / ' + expected)
}
function runScene(c: Config) {
  const t = c.team.map(resolve),
    p = candidates(t, false)[0]
  const r = run(c, t, p, 0, true)
  assert.deepEqual({ ...r, events: [], timeline: [] }, run(c, t, p, 0, false))
  near(
    r.total,
    r.events.reduce((s, x) => s + x.damage, 0),
  )
  near(r.total, r.units.reduce((s, x) => s + x.damage, 0) + r.combat!.chain)
  return r
}
function setup(...ids: string[]) {
  const c = scene(ids.map((x) => enemy(x)))
  const f = new EncounterState(c, c.team.map(resolve), 0)
  const state = new Afflictions(f.team, f.life, 3, 0, { delay: () => {}, res: () => 0 })
  let cast:
    | { effect: EnemyMove['effect']; atk: number; ordinal: number; source: string; repeats: number[] }
    | undefined
  f.life.hooks = {
    onStrike(i) {
      if (cast?.effect)
        for (let k = 0; k < cast.repeats[i]; k++)
          state.apply(i, cast.effect, cast.source, cast.ordinal + k * 1000, cast.atk)
    },
  }
  const logs: { action: string; subject: string }[] = []
  function play(j = 0, forced?: EnemyMove) {
    f.select(j)
    if (!forced) f.beginEnemyTurn()
    executeEnemy(
      f,
      {
        av: 12,
        attack: 1,
        log: (_, action, _reason, subject) => logs.push({ action, subject }),
        lethal: () => {},
        finalize: () => {},
        hit: () => {},
        gain: () => {},
        bonus: () => {},
        start: (effect, ordinal, source, atk, repeats) => {
          cast = { effect, ordinal, source, atk, repeats }
        },
        end: () => {
          cast = undefined
        },
        focus: (j) => f.select(j),
        drain: () => {},
        summon: () => {},
        state,
      },
      forced,
    )
    if (!forced) f.endEnemyTurn()
    return logs.at(-1)!
  }
  return { f, logs, play, state, p: f.passives }
}

test('55 份敌人说明逐一存在，所有新增出招均在该模板的图鉴中', () => {
  assert.equal(Object.keys(enemyCoverage).length, 55)
  for (const id of enemyIds) {
    assert.ok(enemyCatalog[id].note.length >= 10)
    assert.equal(enemyCatalog[id].note, enemyCoverage[id as keyof typeof enemyCoverage])
    const brain = new EnemyBrain(id, 33)
    for (let k = 0; k < 12; k++) {
      const moves = brain.next({
        allies: 2,
        hpRatio: k < 3 ? 1 : 0.3,
        sanction: k % 2,
        angry: k % 2 === 0,
      })
      for (const m of moves) assert.ok(enemyCatalog[id].skills.includes(m.name), id + ' ' + m.name)
    }
  }
})

test('蜘蛛死亡造成两侧火伤，归入独立连锁，不重复增加角色伤害、击杀回能和战技点', () => {
  const c = scene([enemy('8001010'), enemy('1012020', { hp: 1000 }), enemy('8001020')])
  const r = runScene(c)
  assert.equal(r.events[0].damage, 1000)
  const chain = r.events.filter((x) => x.action === '敌方连锁')
  assert.equal(chain.length, 2)
  for (const e of chain) {
    near(e.damage, 1000 * 1.2 * 0.5 * 0.9)
    near(e.energyTeam[0], 40)
    near(e.sp, 4)
    near(e.av, r.events[0].av)
  }
  near(r.combat!.chain, 1080)
  near(r.units[0].damage, 1000)
})

test('同一时点可连续引爆多个敌人，波末生命与独立击杀数守恒', () => {
  const cfg = scene([
    enemy('1012020', { hp: 350 }),
    enemy('1012021', { hp: 900 }),
    enemy('1012020', { hp: 350 }),
  ])
  const r = runScene(cfg)
  near(r.total, 1600)
  near(r.combat!.chain, 700)
  near(r.combat!.kills, 3)
  near(r.combat!.clearAV!, 100)
  near(r.events.at(-1)!.energyTeam[0], 40)
  assert.equal(r.events.filter((x) => x.action === '敌方连锁').length, 2)
})

test('龙鱼烛花可削韧与击破，叠加的减防与虫群易伤各有独立剩余回合', () => {
  const cfg = scene([
    enemy('8001020', { weaknesses: ['火'], toughness: 10 }),
    enemy('2012010', { hp: 1000 }),
    enemy('8001010'),
  ])
  const r = runScene(cfg)
  const event = r.events.find((x) => x.action === '敌方连锁' && x.frame?.targetNumber === 1)!
  assert.ok(event.damage > 180)
  assert.equal(event.frame!.toughness, 0)
  assert.equal(event.frame!.enemies![0].broken, true)
  const { f, p } = setup('2012010', '8022010', '8001010')
  for (const j of [0, 1]) {
    f.select(j)
    f.hp = 0
    p.defeated(0, 'skill')
    for (let q = p.next(); q; q = p.next()) {
      f.select(q.index)
      p.chain(q.chain!, 0)
    }
  }
  f.select(2)
  near(p.shred(), 30)
  near(p.vulnerability(), 10)
  for (let k = 0; k < 2; k++) {
    p.enter()
    p.leave()
  }
  near(p.shred(), 0)
  near(p.vulnerability(), 10)
  p.enter()
  p.leave()
  near(p.vulnerability(), 0)
})

test('无想面具死亡向所有存活角色恢复固定能量，娄金只使相邻同伴提前', () => {
  const r = runScene(scene([enemy('8001030', { hp: 200 })]))
  assert.deepEqual(r.events[0].energyTeam, [55, 15, 15, 15])
  const { f, p } = setup('8001010', '8001010', '2022040', '8001020', '8001020')
  f.select(2)
  f.hp = 0
  p.defeated(0, 'skill')
  assert.deepEqual(
    f.foes.map((x) => x.gap),
    [10000, 0, 10000, 0, 10000],
  )
})

test('金人仅对攻击性战技和终结技累计惩戒，满值排一次召唤，罚恶两次后恢复韧性可削', () => {
  const { f, p, play } = setup('2013010')
  p.command(0, 'skill', [])
  p.command(0, 'basic', [0])
  p.command(0, 'follow', [0])
  assert.equal(p.pending, false)
  play()
  assert.match(p.status(0).join('/'), /33%/)
  p.command(0, 'skill', [0])
  assert.match(p.status(0).join('/'), /67%/)
  p.command(0, 'ult', [0])
  const job = p.next()!
  assert.equal(job.move?.name, '奉辞罚罪')
  assert.equal(p.canReduce(), false)
  near(p.speed(), 30)
  play(0, job.move)
  assert.equal(f.foes.filter((x) => x.target.enemyId === '2012010').length, 2)
  p.command(0, 'skill', [0])
  assert.equal(p.pending, false)
  assert.equal(play().action, '缚束')
  assert.equal(p.canReduce(), false)
  assert.equal(play().action, '缚束')
  assert.equal(p.canReduce(), true)
  near(p.speed(), 0)
})

test('禁令判定按整招且逐人追责，攻击禁令只匹配命中本体，打断清空', () => {
  const { p, play } = setup('8003030', '8001010')
  assert.equal(play().action, '宁静禁令')
  p.command(1, 'skill', [1])
  assert.equal(p.pending, false)
  p.command(2, 'follow', [0])
  assert.equal(p.next()!.move?.target, 2)
  assert.equal(play().action, '缴械禁令')
  p.command(2, 'skill', [0])
  assert.equal(p.pending, false)
  p.command(1, 'basic', [1])
  assert.equal(p.next()!.move?.name, '不可违逆之责罚')
  assert.equal(play().action, '缄默禁令')
  p.command(3, 'skill', [])
  assert.equal(p.next()!.move?.target, 3)
  p.interrupt()
  p.command(3, 'skill', [])
  assert.equal(p.pending, false)
})

test('绩效点从员工转给击破者，下一次攻击消耗，考核夺取所有未消费点数', () => {
  const { f, p, play } = setup('8033010')
  play()
  near(p.pointsOf(0), 1)
  near(p.pointsOf(1), 1)
  near(p.pointsOf(2), 1)
  f.select(1)
  p.broken(2)
  near(p.pointsOf(1), 0)
  near(p.bonus(2), 50)
  p.command(2, 'skill', [])
  near(p.bonus(2), 50)
  p.command(2, 'basic', [1])
  near(p.bonus(2), 0)
  f.select(0)
  p.before({ kind: 'prepare', name: '720度考核', mult: 0, element: '' }, 0)
  near(p.pointsOf(0), 2)
  near(p.pointsOf(2), 0)
  near(p.enemyBonus(), 2)
  f.select(0)
  f.hp = 0
  p.defeated(0, 'basic')
  near(p.bonus(0), 100)
})

test('流浪者鼓舞指定同伴，炮手在受援者攻击后跟进且不递归援射', () => {
  const { f, p, play } = setup('1002020', '1002030', '8001010')
  f.foes[2].target.rank = 'elite'
  assert.equal(play(0).action, '鼓舞')
  near(f.foes[2].gap, 0)
  near(f.foes[2].selfAtk, 30)
  assert.equal(play(1).action, '掩护支援')
  play(2)
  const job = p.next()!
  assert.equal(job.index, 1)
  assert.equal(job.move!.kind, 'blast')
  assert.equal(play(1, job.move).action, '掩护支援')
  assert.equal(p.pending, false)
})

test('深寒最多三层可净化；吞噬成功移除一个衍生物，失败降低防御', () => {
  const { f, play, p, state } = setup('1023020')
  play()
  assert.equal(f.aliveCount, 3)
  play()
  assert.equal(f.aliveCount, 2)
  near(p.enemyAttack(), 1.5)
  for (let k = 0; k < 5; k++)
    state.apply(0, { type: 'cold', value: 12, chance: 1000, turns: 3, maxStacks: 3 }, 'a', k, 100)
  near(state.cold(0), 3)
  near(state.slow(0), 36)
  assert.ok(state.clean(0))
  near(state.slow(0), 0)
  f.foes[2].hp = 0
  play(0, { name: '吞噬衍生物', kind: 'prepare', mult: 0, element: '' })
  near(p.enemyAttack(), 1)
  near(p.shred(), 50)
})

test('甲虫的屏障不阻拦持续伤害，失效后不再抵挡下一击，嗔恚受驱散后切换攻击', () => {
  const { f, play, p } = setup('1012030', '2022110')
  near(f.deal('direct', 200, 0), 0)
  near(f.deal('dot', 100, 0), 100)
  p.command(0, 'basic', [0])
  near(f.deal('direct', 200, 10), 200)
  play()
  assert.equal(p.shielded(), true)
  assert.equal(play(1).action, '锯恶·斩')
  assert.equal(f.dispel(), '嗔恚')
  assert.equal(play(1).action, '锯恶·斫')
})

test('种丹按施放者存储，未净化的丹毁只命中原受体一次', () => {
  const { f, play, p, state, logs } = setup('2022020', '8001010')
  const m: EnemyMove = {
    name: '种丹',
    kind: 'prepare',
    mult: 0,
    element: '',
    target: 0,
    effect: { type: 'seed', turns: 2, chance: 1000, value: 0 },
  }
  play(0, m)
  f.foes[0].hp = 0
  p.defeated(0, 'ult')
  const job = p.next()!
  assert.equal(job.move?.target, 0)
  play(0, job.move)
  play(0, job.move)
  assert.equal(logs.filter((e) => e.action === '丹毁').length, 1)
  assert.equal(state.seeded(0, f.foe.instance), false)
  assert.ok(f.life.hp[0] < 20000)
})

test('151 项图鉴逐一核对，区分主动出招、被动联动和召唤个体未出招的冲撞', () => {
  const absent: string[] = []
  let moves = 0,
    reactions = 0
  for (const id of enemyIds) {
    const seen = new Set<string>()
    for (let k = 0; k < 4; k++) {
      const brain = new EnemyBrain(id)
      for (let round = 0; round < 16; round++) {
        for (const m of brain.next({
          allies: k + 1,
          hpRatio: k % 2 ? 0.2 : 1,
          sanction: k === 2 ? 1 : 0,
          angry: k !== 3,
        }))
          seen.add(m.name)
        const response = brain.attacked()
        if (response) seen.add(response.name)
      }
    }
    for (const name of enemyCatalog[id].skills) {
      if (seen.has(name)) moves++
      else if (enemyReactions[id]?.[name]) reactions++
      else absent.push(id + ' ' + name)
    }
  }
  assert.deepEqual(absent, ['1012021 冲撞'])
  assert.equal(moves, 128)
  assert.equal(reactions, 22)
})

test('甲虫入场屏障使首个攻击事件伤害归零，弱点击破时钟仍保留', () => {
  const r = runScene(scene([enemy('1012030', { weaknesses: ['风'], toughness: 10 })]))
  near(r.events[0].damage, 0)
  near(r.events[0].frame!.toughness, 0)
  near(r.combat!.waves![0].enemies[0].breakAV!, r.events[0].av)
  assert.equal(r.events[0].frame!.enemies![0].status!.includes('屏障'), false)
})

test('炼形者召遣支付生命，采气依赖魔阴身复起，驱散后不再回血', () => {
  const { f, p, play } = setup('2023010')
  play()
  near(f.hp, 185000)
  assert.equal(p.draining(), true)
  assert.equal(f.dispel(), '采气')
  const old = f.hp
  play()
  near(f.hp, old)
  f.foes.slice(1).forEach((x) => {
    x.rebirth = false
  })
  assert.equal(p.draining(), false)
})

test('狈影复制当前生命，幼蛰虫分裂物满血入场，间隔两回合才能再次分裂', () => {
  const { f, play } = setup('2022050')
  f.hp = 7000
  play()
  near(f.foes[1].hp, 7000)
  const bug = setup('8022010')
  bug.f.hp = 3600
  const names = Array.from({ length: 5 }, () => bug.play().action)
  assert.deepEqual(names, ['振翅', '次分裂', '振翅', '振翅', '次分裂'])
  near(bug.f.foes[1].hp, 200000)
  near(bug.f.foes[0].hp, 3600)
  near(bug.f.foes[1].target.hp, 200000)
})

test('真蛰虫的蛰亡语只在最后阶段死亡时作用于其他仍在场的敌人', () => {
  for (const id of ['8024010', '8024011']) {
    const { f, p } = setup(id, '8001010')
    f.hp = 0
    for (let k = 1; f.hasMoreBars(); k++) {
      p.defeated(0, 'skill')
      assert.equal(p.next(), undefined)
      f.advancePhase(0, k * 20)
      f.hp = 0
    }
    p.defeated(0, 'skill')
    const victim = p.next()!
    assert.equal(victim.index, 1)
    assert.equal(victim.chain!.name, '蛰亡语')
    assert.equal(victim.chain!.raw, f.target.hp * 0.4)
    f.select(1)
    assert.ok(p.chain(victim.chain!, 45) > 0)
    assert.equal(p.vulnerability(), 10)
    assert.equal(p.next(), undefined)
  }
})
