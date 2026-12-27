import assert from 'node:assert/strict'
import test from 'node:test'
import {
  catalog,
  chars,
  cones,
  sets,
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
  type Member,
  type EnemySpec,
} from '../src/engine/model'
import { Loadout, loadoutNotes, type LoadoutHooks } from '../src/engine/loadout'
import { baseSpeedBonus, equipmentEffects, applies } from '../src/engine/equipment'
import { amphoreusParams } from '../src/engine/amphoreusItems'
import { EncounterState, type Action } from '../src/engine/encounter'

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, `实际 ${a}，预期 ${b}`)
function unit(id: string, cone = '', set = '', planar = '', rank = 1): Member {
  return {
    ...template(id),
    mode: 'gear',
    cone,
    rank,
    set1: set,
    set2: set,
    planar,
    spd: 10,
    atk: 500,
    hp: 900,
    def: 200,
    crit: 12,
    cd: 35,
    bonus: 0,
    err: 0,
    break: 0,
    heal: 0,
  }
}

function trial(members: Member[], extra: Partial<LoadoutHooks> = {}) {
  const cfg = defaultConfig(),
    team = members.map(resolve)
  const enemy: EnemySpec = {
    weaknesses: ['火', '风', '冰'],
    effectRes: 0,
    hp: 500000,
    toughness: 100,
    spd: 100,
    rawDamage: 0,
  }
  cfg.team = members
  cfg.encounter = { ...defaultEncounter(), enemies: [enemy, { ...enemy, weaknesses: ['物理'] }] }
  const fight = new EncounterState(cfg, team, 0),
    life = fight.life
  const energy = team.map(() => 0),
    advance = team.map(() => 0),
    details: string[] = []
  const pets = team.map(() => 0),
    barrier = team.map(() => 0)
  let sp = 0
  const load: Loadout = new Loadout(team, 99, 0, {
    fight,
    energy: (i) => energy[i],
    charge: (i, n) => {
      energy[i] += n
    },
    regenerate: () => 120,
    skillPoint: (n) => {
      sp += n
    },
    advance: (i, pct) => {
      advance[i] += pct
    },
    note: (name, detail) => details.push(name + detail),
    memoActive: (i) => pets[i] > 0,
    memoCount: () => pets.filter((n) => n > 0).length,
    memoHP: (i) => pets[i],
    memoFraction: (i) => pets[i] / 1000,
    memoShield: (i) => barrier[i],
    memoRestore: (i, n) => {
      pets[i] = Math.min(1000, pets[i] + n)
    },
    memoLose: (i, n) => {
      const before = pets[i]
      pets[i] = Math.max(1, before - n)
      load.memoLoss(i, before - pets[i])
      return before - pets[i]
    },
    speed: (i) => team[i].spd + load.speed(i),
    atk: (i) => team[i].atk + (team[i].baseAtk * load.stats(i).atkPct) / 100,
    ...extra,
  })
  life.hooks = {
    onHeal: (i, j, n, base) => load.healed(i, j, n, base),
    onLose: (i, n, k) => load.loss(i, n, k),
  }
  function cast(i: number, a: Action, attacks = true) {
    load.before(i, a, attacks)
    if (attacks) load.onHit(i, a, 0, false)
    load.after(i, a, { hits: Number(attacks), crits: 0, broke: false })
  }
  function spawn(i = 0, n = 1000) {
    const refresh = pets[i] > 0
    pets[i] = n
    load.memoSpawn(i, refresh)
  }
  function exit(i = 0) {
    pets[i] = 0
    load.memoExit(i)
  }
  function turns(i: number, n = 1) {
    while (n-- > 0) {
      load.enter(i)
      load.leave(i)
    }
  }
  function petTurns(i: number, n = 1) {
    while (n-- > 0) {
      load.memoEnter(i)
      load.memoLeave(i)
    }
  }
  function wait(n = 1) {
    while (n-- > 0) {
      load.enemyEnter()
      load.enemyLeave()
    }
  }
  function petAct(i = 0, attack = true, friend?: number, kind: 'skill' | 'joint' | 'talent' = 'skill') {
    load.memoAttack(i, kind, attack ? 1 : 0, friend, kind === 'joint')
    return load.memoAfter(i, attack)
  }
  load.open()
  return {
    load,
    fight,
    life,
    team,
    pets,
    barrier,
    advance,
    energy,
    details,
    cast,
    turns,
    petTurns,
    wait,
    spawn,
    exit,
    petAct,
    get sp() {
      return sp
    },
  }
}

test('3.0 至 3.8 的 18 个形态、35 张光锥和 12 套遗器保留准确上线次序及成长数值', () => {
  assert.deepEqual(
    [chars, cones, sets].map((rows) => rows.filter((x) => /^[123]\./.test(x.release)).length),
    [80, 150, 52],
  )
  assert.deepEqual(
    Array.from({ length: 9 }, (_, k) =>
      [chars, cones, sets].map((rows) => rows.filter((x) => x.release === '3.' + k).length),
    ),
    [
      [3, 7, 2],
      [2, 3, 2],
      [2, 3, 0],
      [2, 2, 2],
      [3, 12, 2],
      [2, 3, 0],
      [2, 2, 2],
      [1, 2, 2],
      [1, 1, 0],
    ],
  )
  assert.deepEqual(
    chars.filter((v) => v.release.startsWith('3.')).map((v) => v.id),
    [
      '1401',
      '1402',
      '8007',
      '1403',
      '1404',
      '1405',
      '1407',
      '1406',
      '1409',
      '1014',
      '1015',
      '1408',
      '1410',
      '1412',
      '1413',
      '1414',
      '1415',
      '1321',
    ],
  )
  assert.equal(chars.find((x) => x.id === '1407')?.maxEnergy, null)
  assert.equal(catalog.characters.find((x) => x.id === '8009')?.release, '4.2')
  let count = 0
  for (const row of [...chars, ...cones].filter((x) => x.release.startsWith('3.'))) {
    for (const k of ['hp', 'atk', 'def'] as const) {
      const g = row.growth![k]
      near(row[k], g[6] + 79 * g[7])
    }
    if (row.id.length !== 5) continue
    assert.ok(loadoutNotes[row.id].length > 8)
    assert.deepEqual(equipmentEffects(row.id, 0, 0), [])
    assert.deepEqual(equipmentEffects(row.id, 6, 0), [])
    for (let r = 1; r <= 5; r++) {
      const effects = equipmentEffects(row.id, r, 0)
      count += amphoreusParams(row.id, r).length
      assert.ok(effects.length && effects.every((e) => Number.isFinite(e.value)), row.name)
    }
  }
  assert.equal(count, 645)
  for (const item of sets.filter((x) => x.release.startsWith('3.'))) {
    const n = equipmentEffects(item.id, 1, 2).length
    assert.ok(n > 0 && loadoutNotes[item.id].length > 8)
    assert.equal(equipmentEffects(item.id, 1, 1).length, 0)
    if (item.kind === 'cavern') assert.ok(equipmentEffects(item.id, 1, 4).length > n)
  }
})

test('基础速度按叠影增加，诗人档位严格取战前速度，不因实战加速切档', () => {
  assert.equal(baseSpeedBonus('23036', 1), 12)
  assert.equal(baseSpeedBonus('23044', 5), 20)
  assert.equal(baseSpeedBonus('23042', 1), 0)
  assert.equal(baseSpeedBonus('23036', 0), 0)
  const c = chars.find((x) => x.id === '1402')!
  const hero = resolve({ ...unit('1402', '23036'), spdPct: 20 })
  const bare = resolve({ ...unit('1402', ''), spdPct: 20 })
  near(hero.spd - bare.spd, 12 * 1.2)
  near(hero.c.spd, c.spd + 12)
  assert.equal(resolve(unit('1402', '23044')).passive, '')
  for (const spd of [94.999, 95, 109.999, 110]) {
    const s = { spd, crit: 0, ehr: 0, res: 0, def: 0 }
    const on = equipmentEffects('124', 1, 4).filter((e) => e.stat === 'crit' && applies(e.when!, s))
    assert.equal(
      on.reduce((sum, e) => sum + e.value, 0),
      spd < 95 ? 32 : spd < 110 ? 20 : 0,
    )
  }
  const f = trial([{ ...unit('1407', '', '124'), spd: 0 }])
  f.spawn()
  assert.equal(f.load.memoStats(0).crit, 0)
})

test('焚影只登记首次召唤。溯忆按忆灵回合开始叠层，离场同时清除双方', () => {
  const f = trial([unit('8007', '20021'), unit('1402', '20022')])
  f.spawn(0)
  f.spawn(0)
  f.exit(0)
  f.spawn(0)
  f.load.newWave()
  near(f.energy[0], 14.4)
  assert.equal(f.sp, 1)
  f.spawn(1)
  f.turns(1, 3)
  assert.equal(f.load.stats(1).bonus, 0)
  for (let k = 1; k <= 5; k++) {
    f.petTurns(1)
    assert.equal(f.load.stats(1).bonus, 8 * Math.min(4, k))
    assert.equal(f.load.memoStats(1).bonus, 8 * Math.min(4, k))
  }
  f.exit(1)
  assert.equal(f.load.stats(1).bonus, 0)
  f.spawn(1)
  assert.equal(f.load.memoStats(1).bonus, 0)
})

test('凯歌与织锦分别按命中动作和回合计时，联合攻击的本体与忆灵各触发一次', () => {
  const f = trial([unit('1402', '23036', '123')])
  f.spawn()
  near(f.load.speed(0), f.team[0].c.spd * 0.06)
  assert.equal(f.load.memoStats(0).spdPct, 0)
  f.load.memoAttack(0, 'joint', 4, undefined, true)
  assert.equal(f.load.memoStats(0, true).cd, 30)
  f.load.memoAfter(0, true)
  f.cast(0, 'basic')
  assert.equal(f.load.stats(0).cd, 48)
  f.turns(0, 2)
  assert.equal(f.load.stats(0).cd, 18)
  assert.equal(f.load.memoStats(0).cd, 48)
  f.petTurns(0, 2)
  assert.equal(f.load.memoStats(0).cd, 18)
  for (let k = 0; k < 5; k++) f.cast(0, 'basic')
  assert.equal(f.load.stats(0).cd, 54)
  assert.equal(f.load.stats(0, 'basic').bonus, 54)
  assert.equal(f.load.memoStats(0, true).bonus, 54)
  assert.equal(f.load.memoStats(0, false).bonus, 0)
  f.exit()
  assert.equal(f.load.stats(0).cd, 54)
  assert.equal(f.load.speed(0), 0)
})

test('忆灵专属暴伤不回流，召唤物蕉乐园只给本人，翁法罗斯全体速度不叠加', () => {
  const f = trial(
    [
      unit('1402', '21057', '', '318'),
      unit('1409', '21052', '', '323'),
      unit('1413', '', '', '323'),
      unit('1404'),
    ],
    { summon: (i) => i === 0 },
  )
  f.spawn(0)
  f.spawn(1)
  f.spawn(2)
  assert.equal(f.load.stats(0).cd, 32)
  assert.equal(f.load.memoStats(0).cd, 24)
  assert.equal(f.load.stats(1).bonus, 24)
  assert.equal(f.load.memoStats(1).bonus, 24)
  assert.equal(f.load.stats(3).bonus, 0)
  near(f.load.speed(3), f.team[3].c.spd * 0.08)
  assert.equal(f.load.memoStats(0).spdPct, 8)
  f.exit(1)
  assert.equal(f.load.stats(1).bonus, 0)
  assert.equal(f.load.memoStats(0).spdPct, 8)
  f.exit(2)
  assert.equal(f.load.speed(3), 0)
})

test('友方忆灵技、主人战技和终结技彼此区分，全体加成不补发给后来进场的忆灵', () => {
  const f = trial([unit('8007', '21050'), unit('1402', '21051'), unit('1407', '24005'), unit('1403')])
  f.spawn(0)
  f.spawn(1)
  f.petAct(0, true)
  assert.equal(f.load.stats(3).bonus, 0)
  f.petAct(0, false, 2)
  assert.equal(f.load.stats(3).bonus, 8)
  f.spawn(2)
  assert.equal(f.load.memoStats(2).bonus, 0)
  f.cast(2, 'skill')
  assert.equal(f.load.memoStats(2).bonus, 8)
  f.cast(1, 'ult', false)
  assert.equal(f.load.memoStats(1, true).bonus, 36)
  assert.equal(f.load.memoStats(1, false).bonus, 16)
  assert.equal(f.load.stats(1, 'basic').bonus, 36)
  f.petTurns(1, 3)
  assert.equal(f.load.memoStats(1, true).bonus, 0)
  assert.equal(f.load.stats(1, 'basic').bonus, 36)
  f.turns(1, 3)
  assert.equal(f.load.stats(1, 'basic').bonus, 0)
})

test('虹光按实际生命消耗积累，附伤只能清算一次，易伤按敌人各自回合结束', () => {
  const f = trial([unit('1409', '23042'), unit('8007'), unit('1306')])
  f.spawn(0)
  f.spawn(1, 600)
  f.life.hp[0] = 3000
  f.life.hp[1] = 2000
  f.life.hp[2] = 1
  f.cast(0, 'skill')
  near(f.life.hp[0], 2970)
  near(f.life.hp[1], 1980)
  near(f.life.hp[2], 1)
  near(f.pets[0], 990)
  near(f.pets[1], 594)
  f.cast(0, 'follow')
  assert.equal(f.petAct(0, false, -1), 0)
  assert.equal(f.load.vulnerability, 18)
  near(f.petAct(0, true), 66 * 2.5)
  assert.equal(f.petAct(0, true), 0)
  f.wait(2)
  assert.equal(f.load.vulnerability, 0)
  f.fight.select(1)
  assert.equal(f.load.vulnerability, 18)
  f.load.resetFoe()
  assert.equal(f.load.vulnerability, 0)
})

test('冥花只接受自身行动中的生命损失，消失提前最多一次，终结技重置', () => {
  const f = trial([unit('1407', '23040')])
  f.spawn()
  f.load.loss(0, 200, 'hit')
  f.load.memoLoss(0, 50)
  assert.equal(f.load.stats(0).ignore, 0)
  f.load.memoEnter(0)
  f.load.memoLoss(0, 1)
  f.load.memoLeave(0)
  assert.equal(f.load.stats(0).ignore, 30)
  assert.equal(f.load.memoStats(0).ignore, 30)
  f.turns(0, 2)
  assert.equal(f.load.stats(0).ignore, 0)
  f.load.enter(0)
  f.load.loss(0, 25, 'cost')
  f.load.leave(0)
  assert.equal(f.load.memoStats(0).ignore, 30)
  f.exit()
  f.spawn()
  f.exit()
  assert.equal(f.advance[0], 12)
  f.cast(0, 'ult', false)
  f.spawn()
  f.exit()
  assert.equal(f.advance[0], 24)
})

test('空白和诗行要分开激活，夜色覆盖其他忆灵但不给其他主人', () => {
  const f = trial([unit('1415', '23052'), unit('1413', '23049'), unit('1407')])
  f.spawn(0)
  f.spawn(1)
  f.spawn(2)
  f.petAct(1, true)
  assert.equal(f.load.memoStats(2).ignore, 20)
  assert.equal(f.load.stats(2).ignore, 0)
  assert.equal(f.load.stats(1).bonus, 30)
  assert.equal(f.load.memoStats(1).bonus, 30)
  assert.equal(f.load.memoStats(2).bonus, 0)
  f.petAct(0, false, -1)
  assert.equal(f.load.vulnerability, 0)
  f.petAct(0, false, 2)
  assert.equal(f.load.vulnerability, 10)
  assert.equal(f.load.stats(1).cd, 0)
  f.petAct(0, true)
  near(f.load.vulnerability, 16)
  near(f.load.memoStats(1).cd, 25.6)
  near(f.load.stats(2).cd, 25.6)
  f.exit(0)
  assert.equal(f.load.vulnerability, 0)
  assert.equal(f.load.memoStats(2).cd, 0)
  f.exit(1)
  near(f.energy[1], 9.6)
})

test('战技点上限只改变入场判定，直播累计本回合实际耗点，战技叠层不把第一发算成已有层', () => {
  const f = trial([unit('1015', '23046', '', '324'), unit('1306'), unit('1412', '22005')])
  assert.equal(f.load.stats(0, 'skill').atkPct, 40)
  f.load.enter(0)
  f.load.spent(0, 2)
  f.cast(0, 'skill')
  assert.equal(f.load.stats(0).cd, 0)
  f.load.spent(0, 1)
  f.cast(0, 'skill')
  assert.equal(f.load.stats(0).cd, 32)
  assert.equal(f.load.stats(0).atkPct, 60)
  f.load.leave(0)
  f.turns(0, 3)
  assert.equal(f.load.stats(0).cd, 0)
  f.load.spent(0, 2)
  f.load.enemyEnter()
  f.load.spent(0, 1)
  f.load.enemyLeave()
  assert.equal(f.load.stats(0).cd, 0)
  for (let r = 0; r < 6; r++) {
    f.cast(0, 'skill')
    f.cast(2, 'skill', false)
  }
  assert.equal(f.load.stats(0).atkPct, 80)
  assert.equal(f.load.stats(2).atkPct, 24)
  const g = trial([unit('1002', '23046', '', '324')])
  const alone = trial([unit('1015', '23046')])
  assert.equal(alone.load.stats(0, 'skill').atkPct, 40)
  assert.equal(g.load.stats(0, 'skill').atkPct, 0)
})

test('开大时船长消耗两层助力并立即提高攻击，Saber 加冕按能量上限且固定回能不乘充能', () => {
  const f = trial([unit('1014', '23045', '126'), unit('1313'), unit('1107', '23045')])
  f.load.buffTarget(0, 'skill', 0)
  f.load.buffTarget(1, 'ult', 0)
  f.load.buffTarget(1, 'skill', -1)
  f.load.before(0, 'ult', true)
  assert.equal(f.load.stats(0, 'ult').atkPct, 128)
  assert.equal(f.energy[0], 36)
  f.load.after(0, 'ult', { hits: 1, crits: 0, broke: false })
  f.turns(0)
  assert.equal(f.load.stats(0).atkPct, 80)
  f.turns(0)
  assert.equal(f.load.stats(0).atkPct, 0)
  f.cast(0, 'ult')
  assert.equal(f.load.stats(0).atkPct, 80)
  f.cast(2, 'ult')
  assert.equal(f.load.stats(2).atkPct, 40)
  assert.equal(f.energy[2], 0)
})

test('万敌光锥只计自身实际扣血，500 不进第二档，最低生命 1，单次增伤不残留', () => {
  const f = trial([unit('1404', '23039')])
  f.life.max[0] = 10000
  f.life.hp[0] = 501
  assert.equal(f.load.incomingHeal(0), 20)
  f.load.before(0, 'skill', true)
  assert.equal(f.life.hp[0], 1)
  assert.equal(f.load.stats(0, 'skill').bonus, 30)
  f.load.after(0, 'skill', { hits: 1, crits: 1, broke: false })
  assert.equal(f.load.stats(0, 'skill').bonus, 0)
  f.life.hp[0] = 502
  f.load.before(0, 'ult', true)
  assert.equal(f.load.stats(0, 'ult').bonus, 60)
  assert.equal(f.load.stats(0, 'dot').bonus, 0)
  assert.equal(f.life.hp[0], 1)
})

test('遗器与光锥的全队加成读取真实人数、盾来源、生命比例和动态护盾量', () => {
  const f = trial(
    [unit('1414', '21053', '128'), unit('1409', '', '', '321'), unit('1105', '21055'), unit('1402')],
    {
      shieldFrom: (i, j) => i === 0 && j === 1,
      memoShieldFrom: (i, j) => i === 0 && j === 1,
    },
  )
  assert.equal(f.load.shieldBonus(0), 34)
  assert.equal(f.load.stats(1, 'skill').bonus, 12)
  f.spawn(1)
  f.spawn(3)
  f.life.shield[1] = 100
  f.life.shield[3] = 100
  f.barrier[1] = 100
  assert.equal(f.load.stats(1).cd, 15)
  assert.equal(f.load.memoStats(1).cd, 15)
  assert.equal(f.load.stats(3).cd, 0)
  assert.equal(f.load.stats(1).bonus, 18 + 12 + 12)
  assert.equal(f.load.memoStats(1).bonus, 18 + 12 + 12)
  f.life.hp[1] = f.life.max[1] / 2
  f.pets[1] = 499
  assert.equal(f.load.stats(1).bonus, 18 + 12 + 12)
  assert.equal(f.load.memoStats(1).bonus, 18 + 12)
  f.exit(1)
  f.exit(3)
  f.life.hp[3] = 0
  assert.equal(f.load.stats(1).bonus, 12 + 12 + 12)
})

test('救世主在普攻、战技后更新全队增伤与生命上限，拾骨地跟随主人当前上限', () => {
  const f = trial([unit('1413', '', '127', '319'), unit('1308')])
  f.life.max[0] = 4999
  f.spawn()
  assert.equal(f.load.hpPct(0), 0)
  assert.equal(f.load.memoStats(0).cd, 0)
  f.cast(0, 'skill')
  assert.equal(f.load.hpPct(0), 24)
  assert.equal(f.load.memoStats(0).hpPct, 24)
  assert.equal(f.load.stats(1).bonus, 15)
  f.life.max[0] = 5000
  assert.equal(f.load.stats(0).cd, 28)
  assert.equal(f.load.memoStats(0).cd, 28)
  f.exit()
  f.cast(0, 'basic')
  assert.equal(f.load.hpPct(0), 0)
  assert.equal(f.load.stats(1).bonus, 0)
})

test('风堇自身治疗不触发甘霖，忆灵治疗其他人可以触发，巨树速度门槛不叠加', () => {
  const f = trial([unit('1409', '21054', '125', '320'), unit('1301'), unit('1105', '', '125')])
  f.spawn()
  f.team[0].spd = 134.99
  assert.equal(f.load.healBonus(0), 0)
  f.team[0].spd = 135
  assert.equal(f.load.healBonus(0), 12)
  f.load.healed(0, 0, 200)
  f.load.memoHeal(0, 0, 200)
  assert.equal(f.load.stats(1).cd, 0)
  f.load.memoHeal(0, 1, 200)
  near(f.load.speed(0), f.team[0].c.spd * 0.06)
  assert.equal(f.load.stats(1).cd, 15)
  f.load.healed(2, 1, 500)
  assert.equal(f.load.stats(1).cd, 15)
  f.team[0].spd = 180
  assert.equal(f.load.healBonus(0), 20)
  f.petAct()
  assert.equal(f.load.healBonus(0), 32)
  assert.equal(f.load.memoStats(0).heal, 32)
  f.petTurns(0)
  assert.equal(f.load.healBonus(0), 32)
  assert.equal(f.load.memoStats(0).heal, 20)
  f.turns(0, 2)
  f.turns(2, 2)
  assert.equal(f.load.stats(1).cd, 0)
})

test('记忆开拓者专属光锥要求正确角色，强化普攻仅限指定动作，普通增伤全员获益', () => {
  const f = trial([unit('8007', '22006'), unit('1402', '22006'), unit('1306')])
  f.spawn(0)
  f.spawn(1)
  assert.equal(f.load.boundBasic(0), 60)
  assert.equal(f.load.boundBasic(1), 0)
  assert.equal(f.load.stats(2, 'basic').bonus, 8)
  assert.equal(f.load.stats(0, 'basic').bonus, 8)
  assert.equal(f.load.memoStats(1).bonus, 8)
  const g = trial([unit('1402', '22006')])
  assert.equal(g.load.stats(0).bonus, 0)
})

test('大黑塔光锥按本次实付能量判断，缇宝入场与追击回能、同谐单体战技加成各有时点', () => {
  const f = trial([unit('1302', '23037'), unit('1403', '23038'), unit('1412', '23048'), unit('8007')])
  near(f.energy[1], 21 * 1.2)
  f.spawn(3)
  assert.equal(f.load.memoStats(3).cd, 48)
  f.load.ultCost(0, 90)
  f.cast(0, 'ult')
  assert.equal(f.sp, 0)
  assert.equal(f.load.stats(0, 'ult').bonus, 60)
  f.load.ultCost(0, 140)
  f.cast(0, 'ult')
  assert.equal(f.sp, 1)
  f.load.buffTarget(2, 'skill', 0)
  assert.equal(f.load.stats(0, 'skill').bonus, 114)
  assert.equal(f.load.stats(0, 'basic').bonus, 0)
  f.cast(2, 'ult', false)
  assert.equal(f.sp, 1)
  f.cast(2, 'ult')
  assert.equal(f.sp, 2)
  f.turns(1, 2)
  assert.equal(f.load.stats(2).cd, 0)
  f.cast(1, 'follow')
  near(f.energy[1], (21 + 12) * 1.2)
  assert.equal(f.load.stats(2).cd, 48)
  f.turns(0, 3)
  assert.equal(f.load.stats(0, 'skill').bonus, 0)
})

test('击破增伤独立于直伤，开战队友优先；植入弱点每次终结技重置一次回点', () => {
  const members = [
    unit('1321', '23050'),
    unit('8005', '21056'),
    unit('1303', '21056', '', '', 5),
    { ...unit('1310'), break: 400 },
  ]
  const f = trial(members, { opener: () => 1 })
  assert.deepEqual(
    f.team.map((_, i) => f.load.breakBonusDamage(i)),
    [56, 56, 24, 24],
  )
  assert.equal(f.load.stats(3).bonus, 0)
  f.load.weakness(0)
  f.load.weakness(0)
  assert.equal(f.sp, 1)
  f.cast(0, 'ult')
  f.load.weakness(0)
  assert.equal(f.sp, 2)
  const g = trial(members)
  assert.deepEqual(
    g.team.map((_, i) => g.load.breakBonusDamage(i)),
    [56, 24, 24, 56],
  )
})

test('目标弱点与减防独立，失窃速度临界为 170，状态分别推进且新波清除', () => {
  const f = trial([
    unit('1406', '23043'),
    unit('1405', '23041'),
    unit('1401', '22004'),
    unit('1106', '21061'),
  ])
  f.team[0].spd = 169.99
  f.cast(0, 'basic')
  assert.equal(f.load.shred, 16)
  f.fight.select(1)
  assert.equal(f.load.shred, 16)
  f.wait(2)
  assert.equal(f.load.shred, 0)
  f.fight.select(0)
  f.team[0].spd = 170
  f.cast(0, 'basic')
  assert.equal(f.load.shred, 24)
  f.load.enter(1)
  near(f.energy[1], 12)
  f.load.weakness(1)
  f.load.before(1, 'skill', true)
  assert.equal(f.load.shred, 36)
  assert.equal(f.load.stats(1, 'skill').bonus, 60)
  assert.equal(f.load.stats(2, 'skill').bonus, 12)
  f.cast(3, 'basic')
  assert.equal(f.load.vulnerability, 10)
  f.fight.select(1)
  assert.equal(f.load.stats(1, 'skill').bonus, 0)
  assert.equal(f.load.stats(2, 'skill').bonus, 4)
  assert.equal(f.load.shred, 24)
  assert.equal(f.load.vulnerability, 0)
  f.load.newWave()
  assert.equal(f.load.shred, 0)
  assert.equal(f.load.statuses, 0)
})

test('魂迷读取穿戴者的负面数，攻击者加速、持续伤害易伤和海隅攻击门槛独立', () => {
  let statuses = 2,
    atk = 2400
  const f = trial([unit('1410', '23047', '', '322'), unit('1005')], {
    ownDebuffs: () => statuses,
    atk: () => atk,
  })
  f.team[0].ehr = 100
  f.load.inflict(0)
  assert.equal(f.load.vulnerability, 0)
  assert.equal(f.load.dotVulnerability(1), 15)
  statuses = 9
  assert.equal(f.load.dotVulnerability(0), 30)
  f.cast(1, 'skill')
  near(f.load.speed(1), f.team[1].c.spd * 0.1)
  atk = 2400
  assert.equal(f.load.stats(0, 'dot').bonus, 12)
  atk = 3600
  assert.equal(f.load.stats(0, 'dot').bonus, 24)
  assert.equal(f.load.stats(0, 'skill').bonus, 0)
  f.life.hp[0] = 0
  assert.equal(f.load.dotVulnerability(1), 0)
  f.turns(1, 3)
  assert.equal(f.load.speed(1), 0)
})

test('卫戍给当前最低生命者两笔治疗，召唤物档单独判定', () => {
  const f = trial([unit('1414', '23051'), unit('1409'), unit('1204'), unit('1105')], {
    atk: () => 2000,
    summon: (i) => i === 2,
  })
  f.spawn(1)
  f.life.hp[0] = 500
  f.life.hp[1] = 800
  f.life.hp[2] = 900
  f.life.hp[3] = 120
  f.cast(0, 'ult')
  near(f.life.hp[0], 700)
  near(f.life.hp[3], 520)
  assert.equal(f.load.stats(0).bonus, 24)
  assert.equal(f.load.stats(1).bonus, 36)
  assert.equal(f.load.stats(2).bonus, 36)
  f.turns(2, 3)
  assert.equal(f.load.stats(2).bonus, 0)
  assert.equal(f.load.stats(0).bonus, 24)
})

test('黎明加成自开大结束到回合初，三张常驻双类型光锥只加指定类型', () => {
  const f = trial([unit('1408', '23044')])
  assert.equal(f.team[0].ignore, 18)
  f.load.before(0, 'ult', true)
  assert.equal(f.load.stats(0, 'ult').bonus, 0)
  f.load.after(0, 'ult', { hits: 1, broke: false, crits: 1 })
  assert.equal(f.load.stats(0, 'skill').bonus, 60)
  f.load.enter(0)
  assert.equal(f.load.stats(0, 'skill').bonus, 0)
  const a = resolve(unit('1107', '21058')),
    b = resolve(unit('1204', '21060')),
    c = resolve(unit('1002', '21062'))
  assert.deepEqual([a.skillBonus, a.ultBonus, a.followBonus], [24, 24, 0])
  assert.deepEqual([b.skillBonus, b.ultBonus, b.followBonus], [0, 24, 24])
  assert.deepEqual([c.skillBonus, c.ultBonus, c.followBonus], [24, 0, 24])
})
