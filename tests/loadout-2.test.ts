import test from 'node:test'
import assert from 'node:assert/strict'
import { Loadout, loadoutNotes, type LoadoutHooks } from '../src/engine/loadout'
import { equipmentEffects } from '../src/engine/equipment'
import { itemParams } from '../src/engine/itemData'
import {
  catalog,
  cones,
  sets,
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
  type Member,
  type EnemySpec,
} from '../src/engine/model'
import { EncounterState, type Action } from '../src/engine/encounter'
import { resolveHits, type HitInput } from '../src/engine/hits'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

function gear(id: string, cone = '', set = '', planar = '', rank = 1): Member {
  return {
    ...template(id),
    mode: 'gear',
    cone,
    set1: set,
    set2: set,
    planar,
    rank,
    spd: 18,
    atk: 300,
    hp: 900,
    def: 100,
    crit: 35,
    cd: 55,
    bonus: 0,
    err: 0,
    break: 0,
    start: 0,
    heal: 0,
  }
}
function near(v: number, w: number) {
  assert.ok(Math.abs(v - w) < 1e-7, `${v} 与 ${w} 不符`)
}
function fixture(m: Member[], extra: Partial<LoadoutHooks> = {}) {
  const cfg = defaultConfig()
  const enemy: EnemySpec = {
    hp: 500000,
    toughness: 10,
    rawDamage: 1000,
    weaknesses: ['火', '雷', '风', '冰', '物理', '虚数', '量子'],
    spd: 100,
    effectRes: 0,
  }
  cfg.encounter = {
    ...defaultEncounter(),
    enemies: [enemy, { ...enemy }, { ...enemy, weaknesses: [] }],
  }
  cfg.enemyLevel = 80
  cfg.team = m
  const team = m.map(resolve),
    fight = new EncounterState(cfg, team, 0)
  const energy = team.map(() => 0),
    adv = team.map(() => 0),
    debuff = team.map(() => 0)
  let sp = 0
  const load: Loadout = new Loadout(team, 7, 0, {
    fight,
    energy: (i) => energy[i],
    charge: (i, n) => {
      energy[i] += n
    },
    regenerate: () => 120,
    skillPoint: (n) => {
      sp += n
    },
    debuff: (i) => {
      debuff[i]++
    },
    advance: (i, p) => {
      adv[i] += p
    },
    breakEffect: (i) => team[i].break + load.breakBonus(i, team[i].spd + load.speed(i)),
    ...extra,
  })
  load.open()
  function cast(i: number, a: Action, hits = 1, targets = 1, original = a) {
    load.before(i, a, hits > 0, original)
    for (let j = 0; j < targets; j++) {
      if (j) {
        fight.select(j)
        load.targetStart(i, a)
      }
      for (let k = 0; k < hits; k++) load.onHit(i, a, j * hits + k, true)
    }
    fight.select(0)
    load.after(i, a, { hits: hits * targets, crits: hits * targets, broke: false, targets })
    for (let j = 1; j < targets; j++) {
      fight.select(j)
      load.onOtherEnemy(i, a)
    }
    fight.select(0)
  }
  function end(i = 0, n = 1) {
    while (n-- > 0) {
      load.enter(i)
      load.leave(i)
    }
  }
  function foeEnd(n = 1) {
    while (n-- > 0) {
      load.enemyEnter()
      load.enemyLeave()
    }
  }
  function hit(i: number, opts: Partial<HitInput> = {}) {
    const u = team[i],
      a = opts.action ?? 'basic'
    load.before(i, a, true)
    const gear = load.stats(i, a, load.statuses)
    return resolveHits(
      {
        id: u.id,
        action: a,
        slot: i,
        element: u.c.element,
        seed: 10,
        sample: 0,
        ordinal: 1,
        trace: true,
        expectation: false,
        av: 5,
        teamLevel: 80,
        enemyLevel: 80,
        fixedBroken: false,
        shred: gear.ignore,
        resistance: 0,
        vulnerability: load.vulnerability,
        raw: 1000,
        mult: 100,
        atk: 1000,
        bonus: gear.bonus,
        rate: 1,
        cd: gear.cd,
        breakEffect: u.break + load.breakBonus(i, u.spd),
        efficiency: 0,
        equipment: load,
        toughness: 10,
        ...opts,
      },
      fight,
    )
  }
  return {
    load,
    team,
    fight,
    energy,
    adv,
    debuff,
    cast,
    end,
    foeEnd,
    hit,
    get sp() {
      return sp
    },
  }
}

test('逐版首发批次、精确成长项与开放装备说明对应，2.x 光锥五档均可回读', () => {
  assert.deepEqual(Object.keys(loadoutNotes).sort(), [...cones, ...sets].map((x) => x.id).sort())
  assert.equal(Object.keys(loadoutNotes).length, 238)
  assert.deepEqual(
    Array.from({ length: 8 }, (_, i) =>
      [catalog.characters, cones, sets].map(
        (rows) => rows.filter((r) => r.release === '2.' + i).length,
      ),
    ),
    [
      [3, 10, 2],
      [3, 3, 2],
      [3, 4, 0],
      [2, 4, 4],
      [3, 3, 0],
      [3, 3, 2],
      [1, 3, 2],
      [2, 2, 0],
    ],
  )
  for (const c of [...catalog.characters, ...cones].filter((c) => c.release.startsWith('2.'))) {
    assert.ok(c.growth)
    for (const stat of ['hp', 'atk', 'def'] as const)
      near(c[stat], c.growth[stat][6] + 79 * c.growth[stat][7])
  }
  for (const c of cones.filter((c) => c.release.startsWith('2.'))) {
    for (const r of [1, 2, 3, 4, 5]) {
      const effects = equipmentEffects(c.id, r, 0)
      assert.ok(effects.length > 0 && effects.every((e) => Number.isFinite(e.value)), c.name)
      assert.ok(loadoutNotes[c.id].length > 8)
    }
    assert.deepEqual(equipmentEffects(c.id, 0, 0), [])
    assert.deepEqual(equipmentEffects(c.id, 6, 0), [])
  }
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((r) => itemParams('23034', r)[1]),
    [15, 17.25, 19.5, 21.75, 24],
  )
  assert.deepEqual(itemParams('23022', 4), [55, 8, 9.3, 4])
  for (const s of sets.filter((x) => x.release.startsWith('2.'))) {
    assert.deepEqual(equipmentEffects(s.id, 1, 1), [])
    const n = equipmentEffects(s.id, 1, 2).length
    assert.ok(n > 0 && loadoutNotes[s.id].length > 8)
    if (s.kind === 'cavern') assert.ok(equipmentEffects(s.id, 1, 4).length > n)
  }
})

test('装备模式常驻加成和异命途禁用分开，死水混搭只取两件套', () => {
  const u = gear('1002', '21037', '117', '314')
  const base = resolve({ ...u, set1: '', set2: '', planar: '' }),
    equipped = resolve(u)
  near(equipped.atk - base.atk, base.baseAtk * 0.12)
  near(equipped.crit - base.crit, 4)
  assert.equal(resolve(gear('1002', '23035')).passive, '')
  const { load } = fixture([{ ...u, set2: '118' }, gear('1102'), { ...u, id: '1003', mode: 'panel' }])
  load.inflict(0)
  assert.deepEqual(load.stats(0, 'skill', 3), { crit: 12, cd: 0, atkPct: 0, bonus: 12, ignore: 0 })
  assert.equal(load.stats(2, 'skill', 3).bonus, 0)
  assert.equal(load.stats(2, 'skill', 3).crit, 0)
})

test('最后的赢家从暴击后下一段叠到四层，非本人回合不清空', () => {
  const f = fixture([gear('1002', '21037'), gear('1105')])
  f.load.enter(0)
  const r = f.hit(0, { weights: [0.2, 0.2, 0.2, 0.2, 0.2], toughness: 0, cd: 50 })
  assert.deepEqual(
    r.segments?.map((x) => x.critBonus),
    [50, 58, 66, 74, 82],
  )
  near(r.damage, 200 * 0.45 * (1.5 + 1.58 + 1.66 + 1.74 + 1.82))
  assert.equal(f.load.stats(0).cd, 32)
  f.load.leave(0)
  assert.equal(f.load.stats(0).cd, 0)
  f.cast(0, 'follow', 2)
  f.end(1)
  assert.equal(f.load.stats(0).cd, 16)
})

test('梦应归于何处和焚灼按敌人、施加人区分，铁骑仅超击破享受第二档，铸炼宫命中当段可过门槛', () => {
  const f = fixture([gear('1107', '23025', '119', '316'), gear('1106', '23035')])
  f.team[0].break = 210
  assert.equal(f.load.breakIgnore(0, true), 10)
  const first = f.hit(0)
  assert.equal(f.load.breakBonus(0, 120), 40)
  assert.equal(f.load.breakIgnore(0, true), 25)
  assert.equal(f.load.breakIgnore(0, false), 10)
  assert.equal(f.load.enemySlow, 20)
  assert.equal(f.load.breakVulnerability(0), 42)
  assert.equal(f.load.breakVulnerability(1), 18)
  assert.equal(f.load.vulnerability, 0)
  assert.equal(f.load.statuses, 2)
  near(first.damage, 450)
  const second = f.hit(0, { superRatio: 1 })
  near(second.instant, ((3767.5533 * 3.5) / 1.75) * 1.42)
  near(second.damage, 500)
  f.load.onBreak(0)
  assert.equal(f.load.breakVulnerability(0), 60)
  f.fight.select(1)
  assert.equal(f.load.breakVulnerability(0), 0)
  f.foeEnd(2)
  f.fight.select(0)
  assert.equal(f.load.breakVulnerability(0), 60)
  f.foeEnd(2)
  assert.equal(f.load.enemySlow, 0)
  assert.equal(f.load.breakVulnerability(0), 0)
  f.end()
  assert.equal(f.load.breakBonus(0, 120), 0)
})

test('飞霄同次攻击兼有终结技和追击标签，流光先叠再取无视防御，逐回合掉一层', () => {
  const f = fixture([gear('1220', '23031', '120', '315')])
  f.cast(0, 'follow')
  assert.equal(f.load.stats(0, 'ult').ignore, 27)
  f.load.before(0, 'follow', true, 'ult')
  const both = f.load.stats(0, 'follow')
  assert.equal(both.ignore, 54)
  assert.equal(both.bonus, 36 + 10)
  f.load.after(0, 'follow', { hits: 7, crits: 4, broke: false })
  assert.equal(f.load.stats(0, 'follow').ignore, 0)
  f.end()
  assert.equal(f.load.stats(0, 'ult').ignore, 27)
  assert.equal(f.load.stats(0, 'ult').bonus, 0)
  f.end()
  assert.equal(f.load.stats(0, 'ult').ignore, 0)
})

test('司铎与回到大地的飞行限定友方单体，增益跟随目标计时，回能和返还战技点跟随施放者', () => {
  const f = fixture([gear('1101', '23034', '121', '317', 2), gear('1002')])
  f.load.buffTarget(0, 'ult', -1)
  assert.equal(f.energy[0], 0)
  f.load.buffTarget(0, 'skill', 1)
  f.load.buffTarget(0, 'ult', 1)
  near(f.energy[0], 2 * 6.5 * 1.2)
  assert.equal(f.sp, 1)
  assert.equal(f.load.stats(1).cd, 36)
  assert.equal(f.load.stats(1).bonus, 34.5)
  f.load.buffTarget(0, 'skill', 1)
  f.load.buffTarget(0, 'skill', 1)
  assert.equal(f.sp, 2)
  assert.equal(f.load.stats(1).bonus, 51.75)
  f.end(0, 3)
  assert.equal(f.load.stats(1).cd, 36)
  f.end(1, 2)
  assert.equal(f.load.stats(1).cd, 0)
  assert.equal(f.load.stats(1).bonus, 51.75)
  f.end(1)
  assert.equal(f.load.stats(1).bonus, 0)
  assert.equal(f.load.stats(0).atkPct, 0)
})

test('假面不加本人，累计含溢出；钟表匠只对指向友方的终结技生效，重复释放不叠', () => {
  const f = fixture([gear('1306', '23021', '118'), gear('1002', '', '', '317')])
  assert.equal(f.load.stats(0).crit, 0)
  assert.equal(f.load.stats(1).crit, 10)
  assert.equal(f.load.stats(1).cd, 28)
  assert.equal(f.load.stats(0).atkPct, 12)
  f.load.spRecovered(0, 3)
  f.end(0, 3)
  assert.equal(f.load.stats(1).crit, 0)
  f.load.spRecovered(0, 1)
  assert.equal(f.load.stats(1).crit, 10)
  f.load.buffTarget(0, 'skill', 1)
  assert.equal(f.load.breakBonus(1, 100), 0)
  f.load.buffTarget(0, 'ult', -1)
  f.load.buffTarget(0, 'ult', -1)
  assert.equal(f.load.breakBonus(1, 100), 30)
  f.end(0, 4)
  assert.equal(f.load.stats(1).crit, 0)
  assert.equal(f.load.breakBonus(1, 100), 30)
  f.end(1, 2)
  assert.equal(f.load.breakBonus(1, 100), 0)
})

test('泡影、死水与无边曼舞分别记录目标负面、本人增益和外部减防', () => {
  let slow = false,
    def = false
  const f = fixture([gear('1308', '23024', '117'), gear('1106', '21044')], {
    slowed: () => slow,
    defDown: () => def,
  })
  assert.equal(f.load.stats(0, 'ult', 0).bonus, 0)
  f.cast(0, 'ult', 4, 2)
  assert.equal(f.debuff[0], 2)
  assert.equal(f.load.statuses, 1)
  assert.equal(f.load.stats(0, 'skill', 1).bonus, 36)
  assert.equal(f.load.stats(0, 'ult', 1).bonus, 60)
  assert.equal(f.load.stats(0, 'ult', 2).cd, 16)
  assert.equal(f.load.stats(0, 'ult', 3).cd, 24)
  assert.equal(f.load.stats(0, 'ult', 3).crit, 4)
  f.fight.select(2)
  assert.equal(f.load.statuses, 0)
  f.fight.select(0)
  f.foeEnd()
  assert.equal(f.load.statuses, 0)
  f.end()
  assert.equal(f.load.stats(0, 'ult', 3).cd, 12)
  assert.equal(f.load.stats(1, 'skill', 1).cd, 0)
  slow = true
  assert.equal(f.load.stats(1, 'skill', 1).cd, 24)
  def = true
  assert.equal(f.load.stats(1, 'skill', 1).cd, 24)
})

test('好戏开演按真实负面事件叠三层，重塑时光之忆区分常规直伤和持续伤害', () => {
  const f = fixture([gear('1108', '21041'), gear('1005', '23022')])
  f.team[0].ehr = 79.999
  assert.equal(f.load.stats(0).atkPct, 0)
  f.team[0].ehr = 80
  assert.equal(f.load.stats(0).atkPct, 20)
  for (let i = 0; i < 5; i++) f.load.inflict(0)
  assert.equal(f.load.stats(0).bonus, 18)
  f.end()
  assert.equal(f.load.stats(0).bonus, 0)
  f.fight.equipmentDot(0, '灼烧', 10, 3)
  f.fight.equipmentDot(0, '游丝', 10, 3)
  f.cast(1, 'basic')
  f.cast(1, 'basic')
  assert.equal(f.load.stats(1, 'basic').atkPct, 10)
  assert.equal(f.load.stats(1, 'basic').ignore, 0)
  assert.equal(f.load.stats(1, 'dot').ignore, 14.4)
  f.load.newWave()
  assert.equal(f.load.stats(1, 'basic').atkPct, 10)
})

test('卸甲升级需要装备者的持续伤害，穷寇不刷新；忘忧读施加时击破特攻', () => {
  const f = fixture([gear('1108', '23029'), gear('1105', '23032')])
  f.team[0].ehr = 100
  f.team[1].break = 150
  f.fight.equipmentDot(1, '灼烧', 1, 4)
  f.cast(0, 'skill')
  assert.equal(f.load.vulnerability, 10)
  f.fight.equipmentDot(0, '游丝', 1, 4)
  f.cast(0, 'skill')
  assert.equal(f.load.vulnerability, 24)
  f.foeEnd()
  f.cast(0, 'basic')
  f.cast(1, 'ult', 0)
  assert.equal(f.load.vulnerability, 24)
  f.cast(1, 'ult', 1, 2)
  assert.equal(f.load.vulnerability, 42)
  f.team[1].break = 100
  f.foeEnd()
  assert.equal(f.load.vulnerability, 18)
  f.fight.select(1)
  assert.equal(f.load.vulnerability, 18)
  f.load.newWave()
  assert.equal(f.load.vulnerability, 0)
})

test('追击易伤按各敌人独立计时，两个人的演唱会只数有盾的角色，防御增伤到 4000 封顶', () => {
  const f = fixture([gear('1001', '23023'), gear('1104', '21043'), gear('8003', '21039')])
  f.load.shielded(0)
  assert.equal(f.load.stats(0).cd, 40)
  f.fight.life.shield[0] = 500
  f.fight.life.shield[1] = 100
  assert.equal(f.load.stats(1).bonus, 8)
  f.team[2].def = 3999
  near(f.load.stats(2).bonus, 31.2)
  f.team[2].def = 5000
  near(f.load.stats(2).bonus, 32)
  f.cast(0, 'follow', 4, 2)
  assert.equal(f.debuff[0], 2)
  assert.equal(f.load.vulnerability, 10)
  f.foeEnd(2)
  assert.equal(f.load.vulnerability, 0)
  f.fight.select(1)
  assert.equal(f.load.vulnerability, 10)
})

test('银河沦陷日按弱点敌人数，不息的演算按命中人数；茨冈尼亚跨波保留，满十层封顶', () => {
  const f = fixture([gear('1204', '21040', '', '313'), gear('1003', '24004')])
  f.cast(0, 'skill', 5)
  assert.equal(f.load.stats(0).cd, 0)
  f.cast(0, 'skill', 1, 2)
  assert.equal(f.load.stats(0).cd, 20)
  f.cast(1, 'skill', 1, 3)
  assert.equal(f.load.stats(1).atkPct, 12)
  near(f.load.speed(1), f.team[1].c.spd * 0.08)
  f.cast(1, 'basic')
  assert.equal(f.load.stats(1).atkPct, 4)
  f.end(1)
  assert.equal(f.load.speed(1), 0)
  f.end(0, 2)
  for (let j = 0; j < 11; j++) {
    f.load.onKill(1)
    f.load.onKill(1)
    assert.equal(f.load.stats(0).cd, Math.min(j + 1, 10) * 4)
    f.load.newWave()
  }
})

test('光锥治疗区分普攻、自耗、实际治疗、整招受击和冷却，分摊与满血治疗不能替代', () => {
  const f = fixture([gear('1105', '21035'), gear('1008', '21038'), gear('1107', '22003')])
  const life = f.fight.life
  life.hp[0] = 100
  f.cast(0, 'skill', 0)
  assert.equal(life.hp[0], 100)
  f.cast(0, 'basic')
  // 娜塔莎给生命不高于 30% 的目标施加治疗时另有 50% 治疗加成。
  near(life.hp[0], 100 + (life.max[0] * 0.02 + 800) * (1.5 + f.team[0].heal / 100))
  life.hp[1] = life.max[1] / 2
  f.load.loss(1, life.max[1] * 0.25, 'cost')
  f.load.loss(1, life.max[1] * 0.3, 'share')
  assert.equal(f.load.stats(1).bonus, 0)
  f.load.loss(1, life.max[1] * 0.26, 'cost')
  near(life.hp[1], life.max[1] * 0.65)
  assert.equal(f.load.stats(1).bonus, 25)
  f.end(1, 2)
  f.load.struck(1, life.max[1] * 0.3)
  assert.equal(f.load.stats(1).bonus, 0)
  f.end(1)
  f.load.struck(1, life.max[1] * 0.3)
  assert.equal(f.load.stats(1).bonus, 25)
  f.load.healed(0, 2, 0, 1200)
  assert.equal(f.load.stats(2).cd, 0)
  f.load.healed(0, 2, 1200, 1200)
  assert.equal(f.load.stats(2).cd, 18)
  f.end(2, 2)
  assert.equal(f.load.stats(2).cd, 0)
  f.load.loss(2, 1, 'hit')
  assert.equal(f.load.stats(2).cd, 18)
})

test('雷遁按终结技后普攻次数计，不把第二波视为重新入场；梦的蒙太奇按每回合两次封顶', () => {
  const f = fixture([gear('1204', '23033'), gear('1105', '21048')])
  f.load.open()
  f.load.newWave()
  assert.equal(f.energy[0], 30)
  f.cast(0, 'basic')
  f.cast(0, 'ult')
  f.cast(0, 'basic')
  f.cast(0, 'ult')
  f.cast(0, 'follow')
  f.cast(0, 'basic')
  assert.equal(f.adv[0], 0)
  f.cast(0, 'basic')
  f.cast(0, 'basic')
  assert.equal(f.adv[0], 50)
  f.cast(1, 'basic')
  assert.equal(f.energy[1], 0)
  f.fight.gauge.value = 0
  f.cast(1, 'basic', 3)
  f.cast(1, 'ult', 1, 2)
  f.cast(1, 'follow')
  near(f.energy[1], 2 * 3 * 1.2)
  f.end(0)
  f.cast(1, 'basic')
  near(f.energy[1], 3 * 3 * 1.2)
})

test('同命途判定按队伍分组且同名不重复，童心只保留最新类型', () => {
  const f = fixture([
    gear('1202', '21046'),
    gear('1101', '21046', '', '', 5),
    gear('1002', '', '', '314'),
    gear('1102', '', '', '314'),
  ])
  assert.equal(f.load.stats(0).cd, 32)
  assert.equal(f.load.stats(2).cd, 32)
  assert.equal(f.load.stats(2).crit, 12)
  const g = fixture([gear('1202', '21046'), gear('1002'), gear('1102'), gear('1105')])
  assert.equal(g.load.stats(0).cd, 0)
  assert.equal(g.load.stats(2).cd, 16)
  const h = fixture([gear('1009', '21036'), gear('1101', '21036', '', '', 5), gear('1102')])
  h.cast(0, 'basic')
  assert.equal(h.load.stats(2, 'basic').bonus, 12)
  h.cast(1, 'skill', 0)
  assert.equal(h.load.stats(2, 'basic').bonus, 0)
  assert.equal(h.load.stats(2, 'skill').bonus, 20)
  h.cast(2, 'follow')
  assert.equal(h.load.stats(0, 'skill').bonus, 20)
  assert.equal(h.load.stats(2, 'follow').bonus, 0)
})

test('夜色每次攻击只加一层，华彩按本人计时，旅途与铭记区分施放时和施放后', () => {
  const f = fixture([gear('1309', '23026'), gear('1009', '22002'), gear('1107', '21042')])
  f.cast(1, 'skill', 5, 3)
  assert.equal(f.load.regen(0), 3)
  for (let i = 0; i < 5; i++) f.cast(2, 'follow')
  assert.equal(f.load.regen(0), 15)
  f.cast(0, 'ult', 0)
  assert.equal(f.load.regen(0), 0)
  assert.equal(f.load.stats(0).atkPct, 48)
  assert.equal(f.load.stats(1).bonus, 24)
  f.end(1)
  assert.equal(f.load.stats(1).bonus, 24)
  f.end(0)
  assert.equal(f.load.stats(1).bonus, 0)
  f.load.before(1, 'ult', false)
  assert.equal(f.load.stats(1).bonus, 0)
  f.load.after(1, 'ult', { hits: 0, broke: false, crits: 0 })
  assert.equal(f.load.stats(1).bonus, 18)
  f.load.before(2, 'ult', true)
  assert.equal(f.load.stats(2).crit, 15)
  f.end(2, 2)
  assert.equal(f.load.stats(2).crit, 0)
})

test('驶向第二次生命不自举加速，黑夜和谐乐各自计时，击破专属减防不加给普通伤害', () => {
  const f = fixture([
    gear('1002', '23027', '', '307'),
    gear('1102', '21047'),
    gear('1204', '21045'),
    gear('1101', '', '118'),
  ])
  f.team[0].spd = 140
  f.team[0].break = 135
  assert.equal(f.load.speed(0), 0)
  f.load.buffTarget(3, 'ult', -1)
  near(f.load.speed(0), f.team[0].c.spd * 0.12)
  near(f.load.breakBonus(0, 140 + f.load.speed(0)), 30 + 20)
  f.end(0, 2)
  assert.equal(f.load.speed(0), 0)
  assert.equal(f.load.breakIgnore(0), 20)
  assert.equal(f.load.stats(0, 'basic').ignore, 0)
  near(f.load.speed(1), f.team[1].c.spd * 0.08)
  f.end(1, 2)
  assert.equal(f.load.speed(1), 0)
  f.load.breakDamage(1)
  near(f.load.speed(1), f.team[1].c.spd * 0.08)
  assert.equal(f.load.speed(2), 0)
  f.cast(2, 'ult')
  near(f.load.speed(2), f.team[2].c.spd * 0.08)
  f.end(2, 2)
  assert.equal(f.load.speed(2), 0)
})

test('希望无价的暴伤档、奇想召唤条件和学者下一次战技相互独立', () => {
  let summoned = false
  const f = fixture([gear('1204', '23028', '122', '318')], { summon: () => summoned })
  assert.equal(f.team[0].skillBonus, 20)
  assert.equal(f.team[0].ultBonus, 20)
  assert.equal(f.load.stats(0).cd, 0)
  summoned = true
  assert.equal(f.load.stats(0).cd, 32)
  assert.deepEqual(
    [120, 139.99, 140, 159.9, 160, 200, 1000].map((x) => f.load.followBonus(0, x)),
    [0, 0, 12, 12, 24, 48, 48],
  )
  assert.equal(f.load.stats(0, 'ult').ignore, 20)
  assert.equal(f.load.stats(0, 'skill').ignore, 0)
  f.end(0, 2)
  assert.equal(f.load.stats(0, 'follow').ignore, 0)
  f.cast(0, 'ult')
  f.cast(0, 'ult')
  f.cast(0, 'basic')
  assert.equal(f.load.stats(0, 'follow').ignore, 20)
  assert.equal(f.load.stats(0, 'skill').bonus, 25)
  f.cast(0, 'skill')
  assert.equal(f.load.stats(0, 'skill').bonus, 0)
})

test('落日提高受击权重，火舞与都蓝同时叠层且分开结算，消灭目标不重置层数', () => {
  const f = fixture([gear('1107', '23030', '', '315'), gear('1001')])
  assert.equal(f.load.tauntPct(0), 500)
  f.cast(0, 'ult', 0)
  f.cast(0, 'ult', 0)
  f.cast(0, 'ult', 0)
  for (let i = 0; i < 4; i++) f.cast(1, 'follow', 3)
  assert.equal(f.load.stats(0, 'follow').bonus, 72 + 20)
  assert.equal(f.load.stats(0, 'follow').cd, 0)
  f.cast(0, 'follow')
  assert.equal(f.load.stats(0, 'follow').cd, 25)
  assert.equal(f.load.stats(0, 'follow').bonus, 72 + 25)
  assert.equal(f.load.stats(0, 'skill').bonus, 0)
  f.load.onKill(0)
  f.load.newTarget()
  f.end(0, 2)
  assert.equal(f.load.stats(0, 'follow').bonus, 25)
})

test('纯推演与逐段日志对账，丹恒战技四段确定暴击可手算赢家层数', () => {
  const cfg = defaultConfig()
  cfg.team = [
    { ...gear('1002', '21037'), crit: 100, spd: 30 },
    ...['1105', '1104', '1110'].map((id) => ({ ...template(id, 1), start: 0 })),
  ]
  cfg.strategy = 'auto'
  cfg.cycles = 1
  cfg.enemyLevel = 80
  cfg.encounter = { ...defaultEncounter(), hp: 2e6, weaknesses: [], toughness: 100, rawDamage: 0 }
  cfg.enemySpd = 1
  const team = cfg.team.map(resolve),
    policy = candidates(team, false)[0]
  const log = run(cfg, team, policy, 0, true),
    pure = run(cfg, team, policy, 0, false)
  near(log.total, pure.total)
  const event = log.events.find((e) => e.slot === 0 && e.segments?.length === 4)!
  assert.ok(event)
  assert.deepEqual(
    event.segments?.map((x) => x.critBonus),
    [0, 8, 16, 24].map((n) => team[0].cd + n),
  )
  for (const hit of event.segments!)
    near(hit.damage, hit.raw * (1 + hit.bonus / 100) * (1 + hit.critBonus / 100) * 0.45)
})

function live(items: string[]) {
  const cfg = defaultConfig()
  cfg.team = items.map((item, k) => {
    const [id, cone = '', set = '', planar = ''] = item.split('/')
    return { ...gear(id, cone, set, planar), spd: 50 - k * 7, break: 150, start: 100 }
  })
  cfg.sp = 4
  cfg.strategy = 'auto'
  cfg.samples = 1
  cfg.cycles = 2
  cfg.enemySpd = 70
  cfg.encounter = {
    ...defaultEncounter(),
    hp: 8e6,
    weaknesses: ['风', '物理', '雷', '火', '冰', '量子', '虚数'],
    toughness: 90,
    rawDamage: 1000,
  }
  const team = cfg.team.map(resolve),
    policy = candidates(team, false)[0]
  const r = run(cfg, team, policy, 0, true),
    headless = run(cfg, team, policy, 0, false)
  near(r.total, headless.total)
  near(
    r.total,
    r.events.reduce((n, e) => n + e.damage, 0),
  )
  return { r, notes: r.timeline.flatMap((x) => x.stages.map((s) => s.note)).join('\n') }
}

test('实战队列中流萤、忘归人、同谐开拓者和灵砂的击破增益按来源区分', () => {
  const { r, notes } = live([
    '1310/23025/119/316',
    '1225/23035/118/316',
    '8005/23034/118/317',
    '1222/23032/119/318',
  ])
  assert.match(notes, /流萤 · 钟表匠击破特攻 30/)
  assert.match(notes, /流萤 · 铸炼宫击破特攻 40/)
  assert.match(notes, /流萤 · 溃败/)
  assert.match(notes, /忘归人 · 焚灼/)
  assert.match(notes, /灵砂 · 忘忧/)
  assert.doesNotMatch(notes, /圣咏增伤/)
  assert.ok(r.events.some((e) => e.segments?.some((s) => (s.superDamage ?? 0) > 0)))
})

test('实战队列中奥迹与揭露能登记四种先知，重复伤害不重复叠层', () => {
  const { notes } = live([
    '1308/23024/117/314',
    '1218/23029/117/317',
    '1307/23022/117/317',
    '1301/21048/118/317',
  ])
  assert.match(notes, /黄泉 · 泡影/)
  assert.match(notes, /黄泉 · 死水双暴/)
  for (const type of ['风化', '灼烧', '触电', '裂伤'])
    assert.equal(notes.split(type + ' · 先知').length, 2, type)
})

test('实战队列中星期日指向单体，神君追击触发勇烈，花火回点含溢出', () => {
  const { notes } = live([
    '1204/23028/120/318',
    '1313/23034/121/317',
    '1306/23021/121/317',
    '1304/23023/117/315',
  ])
  assert.match(notes, /星期日 · 基础回能 6/)
  assert.match(notes, /景元 · 圣咏增伤 15/)
  assert.match(notes, /景元 · 司铎暴伤 36/)
  assert.match(notes, /花火 · 假面 1，持续 4 回合/)
  assert.match(notes, /景元 · 勇烈终结技增伤 36/)
  assert.match(notes, /砂金 · 施盾暴伤 40/)
})

test('实战队列中布洛妮娅开场群体大招不能误给光锥单体增益，后续战技正常生效', () => {
  const { r, notes } = live([
    '1102/21037/122/313',
    '1101/23034/121/317',
    '1202/21036/118/317',
    '1105/21035/118/317',
  ])
  const first = r.timeline[0].stages.map((s) => s.note).join('\n')
  assert.match(first, /布洛妮娅 · 终结技/)
  assert.doesNotMatch(first, /圣咏增伤|司铎暴伤/)
  assert.match(notes, /希儿 · 圣咏增伤 15/)
})

test('实战队列中乱破开大后的第二次普攻触发一次雷遁', () => {
  const { r, notes } = live([
    '1317/23033/119/316',
    '1306/23021/121/317',
    '1218/23029/117/317',
    '1222/23032/119/318',
  ])
  assert.match(notes, /乱破 · 入场回能 30/)
  assert.match(notes, /乱破 · 行动提前 50%/)
  const acts = r.events.filter((x) => x.slot === 0).map((x) => x.action)
  assert.equal(acts[0], '终结技')
  assert.ok(acts.filter((a) => a.includes('普攻')).length >= 2)
})

test('铸炼宫认可流萤施加的临时火弱点，仅在命中该实例时刷新', () => {
  const f = fixture([gear('1310', '23025', '119', '316')])
  f.fight.select(2)
  const n = f.fight.foe.instance
  const turn = () => {
    f.load.before(0, 'skill', true)
    f.load.onHit(0, 'skill', 0, false)
    f.load.after(0, 'skill', { hits: 1, crits: 0, broke: false })
  }
  turn()
  assert.equal(f.load.breakBonus(0, 100), 0)
  f.fight.effects = (j) => (j === n ? ['火弱点'] : [])
  turn()
  assert.equal(f.load.breakBonus(0, 100), 40)
  f.end()
  f.fight.effects = () => []
  turn()
  assert.equal(f.load.breakBonus(0, 100), 0)
})
