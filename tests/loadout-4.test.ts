import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  chars,
  sets,
  cones,
  template,
  resolve,
  configSchema,
  defaultConfig,
  defaultEncounter,
  type Member,
  type EnemySpec,
} from '../src/engine/model'
import { Loadout, loadoutNotes, type LoadoutHooks } from '../src/engine/loadout'
import { EncounterState, type Action } from '../src/engine/encounter'
import { isTrailCompanion, planarcadiaParams } from '../src/engine/planarcadiaItems'
import { entryPanel } from '../src/engine/entry'
import { pointLimit } from '../src/engine/capacity'
import { equipmentEffects, baseSpeedBonus } from '../src/engine/equipment'

function near(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-7, '结果 ' + a + ' 应为 ' + b)
}
function wear(id: string, cone = '', set = '', planar = '', rank = 1): Member {
  return {
    ...template(id),
    mode: 'gear',
    cone,
    rank,
    set1: set,
    set2: set,
    planar,
    atk: 0,
    hp: 0,
    def: 0,
    crit: 0,
    cd: 0,
    err: 0,
    break: 0,
    heal: 0,
    bonus: 0,
    spd: 0,
    elation: 0,
  }
}
function board(inputs: Member[], extra: Partial<LoadoutHooks> = {}) {
  const team = inputs.map(resolve),
    cfg = defaultConfig()
  cfg.team = inputs
  const e: EnemySpec = { hp: 1e6, toughness: 200, spd: 90, weaknesses: ['量子'], rawDamage: 0 }
  cfg.encounter = { ...defaultEncounter(), enemies: [e, { ...e }] }
  const f = new EncounterState(cfg, team, 0),
    energy = team.map(() => 0),
    advances = team.map(() => 0)
  let points = 0,
    punch = 0,
    heal = 0
  const b: Loadout = new Loadout(team, 17, 0, {
    fight: f,
    charge: (i, n) => {
      energy[i] += n
    },
    energy: (i) => energy[i],
    regenerate: () => 120,
    advance: (i, n) => {
      advances[i] += n
    },
    skillPoint: (n) => {
      points += n
    },
    punchline: () => punch,
    addPunchline: (n) => {
      punch += n
      b.gainPunch(n)
    },
    gearHeal: (_, n) => {
      heal += n
    },
    speed: (i) => team[i].spd + b.speed(i),
    ...extra,
  })
  function cast(i: number, a: Action, hits = 1, target?: number) {
    if (target !== undefined && (a === 'skill' || a === 'ult')) b.buffTarget(i, a, target)
    b.before(i, a, hits > 0)
    b.after(i, a, { hits, broke: false, crits: 0 })
  }
  function turns(i: number, n: number) {
    while (n-- > 0) {
      b.enter(i)
      b.leave(i)
    }
  }
  function wait(j: number, n: number) {
    f.select(j)
    while (n-- > 0) {
      b.enemyEnter()
      b.enemyLeave()
    }
  }
  function joy(i: number, name = '欢愉技', group = false) {
    b.elationSkill(i, name, group)
    b.endElationSkill(i)
  }
  b.open()
  return {
    b,
    f,
    team,
    energy,
    advances,
    cast,
    turns,
    wait,
    joy,
    get sp() {
      return points
    },
    get punch() {
      return punch
    },
    get heal() {
      return heal
    },
  }
}

test('4.0 至 4.8 分期覆盖、逐级面板、光锥叠影与套装部件', () => {
  const counts = [
    [2, 6, 2],
    [1, 2, 2],
    [3, 3, 0],
    [1, 1, 2],
    [3, 3, 2],
    [2, 4, 0],
    [1, 1, 2],
    [1, 2, 2],
    [2, 2, 0],
  ]
  assert.deepEqual(
    counts.map((_, n) =>
      [chars, cones, sets].map((rows) => rows.filter((x) => x.release === '4.' + n).length),
    ),
    counts,
  )
  for (const item of [...chars, ...cones].filter((x) => x.release.startsWith('4.'))) {
    for (const key of ['hp', 'atk', 'def'] as const) {
      const v = item.growth![key]
      near(item[key], v[6] + v[7] * 79)
    }
    if (item.id.length !== 5) continue
    assert.ok(loadoutNotes[item.id]?.length > 8)
    for (const invalid of [0, 6, -1, 1.5]) assert.deepEqual(equipmentEffects(item.id, invalid, 0), [])
    for (let rank = 1; rank <= 5; rank++) {
      const values = planarcadiaParams(item.id, rank),
        effects = equipmentEffects(item.id, rank, 0)
      assert.ok(values.length > 0 && values.every(Number.isFinite), item.id)
      assert.ok(effects.length > 0 && effects.every((e) => Number.isFinite(e.value)), item.id)
    }
  }
  for (const x of sets.filter((x) => x.release.startsWith('4.'))) {
    assert.ok(loadoutNotes[x.id]?.length > 8)
    assert.equal(equipmentEffects(x.id, 1, 1).length, 0)
    const n = equipmentEffects(x.id, 1, 2).length
    assert.ok(n > 0)
    if (x.kind === 'cavern') assert.ok(equipmentEffects(x.id, 1, 4).length > n)
  }
  near(planarcadiaParams('23066', 4)[2], 29)
  near(planarcadiaParams('23067', 4)[2], 70)
})
test('花花世界上限包含远坂凛和花火，不叠加同名，也不计错命途或直录面板', () => {
  const team = [wear('1501', '23053'), wear('1502', '23053'), wear('1508'), wear('1306')]
  assert.equal(pointLimit(team), 11)
  assert.equal(pointLimit(team.map(resolve)), 11)
  team[0].mode = 'panel'
  team[1] = { ...template('1502'), mode: 'panel', cone: '23053' }
  assert.equal(pointLimit(team), 9)
  team[3].cone = '23053'
  assert.equal(pointLimit(team), 9)
  const cfg = { ...defaultConfig(), team, sp: 10 }
  assert.equal(configSchema.safeParse(cfg).success, false)
  team[0].mode = 'gear'
  assert.equal(configSchema.safeParse(cfg).success, true)
})
test('火花穿防按累计花费，推流与闪耀王冠要求本人的同一回合合计四点', () => {
  const f = board([wear('1501', '23053'), wear('1508', '23061'), wear('1503'), wear('1504')])
  const b = f.b
  b.enter(0)
  b.spent(0, 3)
  b.leave(0)
  b.enter(2)
  b.spent(2, 1)
  b.leave(2)
  assert.equal(b.elationStats(0).ignore, 15)
  assert.equal(b.elationStats(0).elation, 0)
  b.enter(0)
  b.spent(0, 1)
  assert.equal(b.elationStats(0).ignore, 20)
  assert.equal(b.stats(2).ignore, 0)
  b.spent(0, 3)
  assert.equal(b.elationStats(1).elation, 20)
  assert.equal(b.stats(2).ignore, 20)
  assert.equal(b.stats(1, 'skill').bonus, 72)
  assert.equal(b.stats(1, 'ult').bonus, 0)
  f.turns(1, 3)
  assert.equal(b.stats(1).ignore, 0)
  b.newWave()
  assert.equal(b.elationStats(0).elation, 20)
})
test('星神光锥先加基础速度再乘百分比。伶人以发招者的好活当赏为门槛', () => {
  const m = { ...wear('1511', '23065', '133', '329', 5), spdPct: 10 },
    u = resolve(m),
    plain = resolve({ ...m, cone: '' })
  near(baseSpeedBonus('23065', 5), 20)
  near(u.c.spd - plain.c.spd, 20)
  near(u.spd - plain.spd, 20 * 1.22)
  assert.equal(resolve(wear('1512', '23065')).passive, '')
  const f = board([m, wear('1501'), wear('1502'), wear('1503')], { punchAward: (i) => (i ? 0 : 10) })
  const b = f.b
  b.elationGate(0, 40)
  b.elationGate(0, 80)
  assert.equal(f.advances[0], 40)
  b.enter(0)
  b.buffTarget(0, 'skill', 0)
  near(f.punch, 0)
  b.buffTarget(0, 'skill', 1)
  b.buffTarget(0, 'skill', 2)
  near(f.punch, 18)
  near(b.elationStats(1).elation, 16)
  near(b.stats(1).cd, 12)
  near(b.stats(1).ignore, 24)
  b.leave(0)
  b.enter(0)
  b.buffTarget(0, 'skill', 1)
  b.leave(0)
  near(f.punch, 18)
  b.enter(0)
  b.buffTarget(0, 'skill', 1)
  b.leave(0)
  near(f.punch, 36)
  f.turns(1, 3)
  near(b.elationStats(1).elation, 0)
})
test('双伶人按装备者分别叠加，刷新或过期只改变该来源，低好活时不刷新全队暴伤', () => {
  let award = 10
  const f = board([wear('1505'), wear('1503', '', '133'), wear('1511', '', '133'), wear('8009')], {
    punchAward: () => award,
  })
  const b = f.b
  b.buffTarget(1, 'ult', 0)
  f.turns(0, 1)
  b.buffTarget(2, 'skill', 0)
  b.buffTarget(2, 'skill', 0)
  near(b.elationStats(0).elation, 32)
  near(b.elationStats(3).elation, 0)
  near(b.stats(0).cd, 24)
  near(b.stats(3).cd, 24)
  f.turns(0, 2)
  near(b.elationStats(0).elation, 16)
  near(b.stats(0).cd, 12)
  award = 9
  b.buffTarget(2, 'skill', 0)
  f.turns(0, 1)
  near(b.elationStats(0).elation, 16)
  near(b.stats(0).cd, 0)
  f.turns(0, 2)
  near(b.elationStats(0).elation, 0)
})
test('魔法少女只计累计笑点，残泪看当前笑点，嗤笑只在阿哈时刻持续', () => {
  let count = 9
  const f = board(
    [wear('1501', '20023', '129'), wear('1502', '20024'), wear('8009', '22009'), wear('1511')],
    { punchline: () => count },
  )
  const b = f.b
  b.gainPunch(4)
  near(b.elationStats(0).ignore, 10)
  near(b.stats(1).cd, 0)
  count = 10
  b.gainPunch(6)
  near(b.elationStats(0).ignore, 12)
  near(b.stats(1).cd, 20)
  count = 0
  near(b.stats(1).cd, 0)
  near(b.elationStats(0).ignore, 12)
  b.gainPunch(80)
  near(b.elationStats(0).ignore, 20)
  b.aha(true)
  near(b.elationStats(0).elation, 16)
  b.aha(false)
  near(b.elationStats(0).elation, 0)
  near(b.stats(2).cd, 36)
})
test('菇菇嘎嘎历险记按敌人与装备者独立叠加和计时，同一人重复施放只刷新自己的效果', () => {
  const f = board([
    wear('1501', '21064', '', '', 5),
    wear('1502', '21064', '', '', 5),
    wear('1506', '21064', '', '', 5),
    wear('8009', '21064'),
  ])
  f.joy(0)
  f.joy(1)
  f.joy(2)
  near(f.b.elationStats(0).vulnerability, 30)
  near(f.b.vulnerability, 0)
  f.wait(0, 1)
  f.joy(1)
  f.joy(3)
  near(f.b.elationStats(0).vulnerability, 36)
  f.wait(0, 1)
  near(f.b.elationStats(0).vulnerability, 16)
  f.wait(1, 1)
  near(f.b.elationStats(0).vulnerability, 36)
  f.wait(0, 1)
  near(f.b.elationStats(0).vulnerability, 0)
  f.f.select(1)
  f.b.newWave()
  near(f.b.elationStats(0).vulnerability, 0)
})
test('四星欢愉光锥区分常驻、施放期间、攻击结束和单体受益者', () => {
  const f = board([
    wear('1501', '21064'),
    wear('1502', '21065'),
    wear('1506', '21066'),
    wear('8009', '24006'),
  ])
  const b = f.b
  near((f.team[0].elation ?? 0) - (resolve(wear('1501')).elation ?? 0), 12)
  near((f.team[2].elation ?? 0) - (resolve(wear('1506')).elation ?? 0), 20)
  f.joy(0)
  near(b.elationStats(0).vulnerability, 6)
  f.wait(0, 2)
  near(b.elationStats(0).vulnerability, 0)
  f.wait(1, 1)
  near(b.elationStats(0).vulnerability, 6)
  f.joy(1)
  f.joy(1)
  f.joy(1)
  near(b.elationStats(1).elation, 24)
  b.elationSkill(2, '敌人')
  near(b.elationStats(2).ignore, 8)
  b.endElationSkill(2)
  near(b.elationStats(2).ignore, 0)
  f.cast(3, 'ult', 0, 1)
  near(b.elationStats(1).elation, 36)
  near(b.elationStats(2).elation, 0)
  f.turns(1, 2)
  near(b.elationStats(1).elation, 24)
})
test('上上签三回合与固定回能独立，真珠群体欢愉技才回复，花季充能按上限', () => {
  const f = board(
    [wear('1502', '23054'), wear('1503', '23055'), wear('1505', '23058'), wear('1501', '22007')],
    { defense: () => 3000 },
  )
  const b = f.b
  near(f.energy[0], 15)
  near(b.regen(0), 12)
  near(b.regen(2), 10.8)
  near(b.stats(2).crit, 10)
  near(b.stats(1).cd, 30)
  f.turns(0, 3)
  near(b.regen(0), 0)
  b.newWave()
  near(f.energy[0], 30)
  near(b.regen(0), 0)
  f.cast(0, 'ult', 0, -1)
  near(b.regen(0), 12)
  f.joy(1, '普通', false)
  near(f.energy[1], 0)
  f.joy(1, '全体', true)
  near(f.energy[1], 10)
  near(f.heal, 300)
  f.joy(2)
  near(b.vulnerability, 37)
  f.wait(1, 2)
  near(b.vulnerability, 22)
  b.newWave()
  near(b.vulnerability, 0)
  b.enter(3)
  f.cast(3, 'ult')
  b.leave(3)
  near(b.elationStats(3).elation, 8)
  f.turns(3, 1)
  near(b.elationStats(3).elation, 0)
})
test('银狼自身终结技需等三次普攻，砂金欢愉技交替才获得潮流，波初单独返还', () => {
  const f = board([wear('1506', '23057'), wear('1513', '23064'), wear('8009'), wear('1511')]),
    b = f.b
  f.cast(0, 'ult', 0, 0)
  f.cast(0, 'ult', 0, 0)
  near(f.punch, 20)
  f.cast(0, 'basic')
  f.cast(0, 'basic')
  f.cast(0, 'ult', 0, 0)
  near(f.punch, 20)
  f.cast(0, 'basic')
  f.cast(0, 'ult', 0, 0)
  near(f.punch, 40)
  near(b.elationStats(0).ignore, 20)
  near(f.sp, 1)
  f.joy(1, 'A')
  f.joy(1, 'A')
  near(b.speed(1), f.team[1].c.spd * 0.24)
  near(b.elationStats(1).elation, 0)
  f.joy(1, 'B')
  near(b.elationStats(1).elation, 40)
  near(f.sp, 2)
  b.newWave()
  near(f.sp, 3)
  near(b.elationStats(1).elation, 40)
})
test('同名影噬不叠加，追击后刷新影噬、地平线和千星荟萃之城', () => {
  const f = board([
      wear('1504', '23056', '', '326'),
      wear('1002', '22008'),
      wear('1102', '23056', '', '326', 5),
      wear('1105'),
    ]),
    b = f.b
  near(b.vulnerability, 30)
  f.turns(0, 3)
  f.turns(2, 3)
  near(b.vulnerability, 0)
  for (let n = 0; n < 4; n++) f.cast(0, 'follow')
  near(b.vulnerability, 20)
  near(b.stats(0).atkPct, 64)
  near(b.stats(1).cd, 0)
  f.cast(1, 'follow')
  near(b.stats(1).cd, 3)
  b.onKill(0)
  near(b.stats(1).cd, 15)
  b.newWave()
  near(b.stats(2).cd, 12)
})
test('炼狱按受击敌方独立计时，名冶攻击减防目标不会把暴伤用于转化', () => {
  let def = false
  const f = board([wear('1507', '23059', '132'), wear('1002'), wear('1105'), wear('1104')], {
      defDown: () => def,
    }),
    b = f.b
  b.enter(0)
  near(f.energy[0], 20)
  near(b.stats(0).cd, 0)
  f.cast(0, 'skill')
  near(b.targetCD(0), 60)
  near(b.targetCD(1), 30)
  f.f.select(1)
  near(b.targetCD(0), 0)
  b.onOtherEnemy(0, 'skill')
  near(b.targetCD(0), 60)
  def = true
  b.defenseDown(0)
  near(b.stats(1).bonus, 15)
  near(b.targetCD(0), 88)
  b.leave(0)
  f.turns(0, 1)
  near(f.energy[0], 20)
  f.wait(1, 2)
  near(b.targetCD(0), 28)
  f.f.select(0)
  near(b.targetCD(0), 88)
  b.newWave()
  f.turns(0, 1)
  near(f.energy[0], 40)
})
test('领航员先减层再叠层，启航按助战技单列，开拓同行需要本人和队友均满足', () => {
  const f = board([
      wear('1510', '23060', '131', '327'),
      wear('1002', '', '', '327'),
      wear('1105', '', '', '327'),
      wear('1104'),
    ]),
    b = f.b
  near(b.stats(0, 'skill').bonus, 18)
  b.enter(0)
  near(b.stats(0, 'skill').bonus, 0)
  f.cast(0, 'skill')
  near(b.stats(0, 'skill').bonus, 18)
  for (let k = 1; k <= 3; k++) {
    b.assistSkill(0)
    near(b.stats(0, 'skill').bonus, 20 * k + Math.min(3, 1 + k) * 18)
    b.endAssistSkill(0)
  }
  near(f.energy[0], 21.6)
  near(b.stats(0, 'ult').bonus, 114)
  f.cast(0, 'ult')
  near(b.stats(0, 'ult').bonus, 96)
  near(b.stats(0).cd, 32)
  near(b.stats(1).cd, 32)
  near(b.stats(2).cd, 0)
  assert.ok(isTrailCompanion('8009') && isTrailCompanion('1413') && isTrailCompanion('1313'))
})
test('终结技耗能系数只作用于本次终结技，生研院按能量上限判定，暴伤光环同名取高', () => {
  const f = board([
      wear('1509', '23062', '', '328'),
      wear('1514', '23062', '', '328', 5),
      wear('1002'),
      wear('1105'),
    ]),
    b = f.b
  near(b.stats(2).cd, 48)
  near(b.stats(0, 'basic').bonus, 32)
  b.ultCost(0, 100)
  near(b.stats(0, 'ult').bonus, 52)
  b.ultCost(0, 600)
  near(b.stats(0, 'ult').bonus, 104)
  near(b.stats(1, 'basic').bonus, 8)
  f.turns(1, 3)
  near(b.stats(2).cd, 24)
  f.turns(0, 3)
  near(b.stats(2).cd, 0)
})
test('新声的本人提前和全队两回合加速，亚空与瞬息使用不同门槛且只入场查一次', () => {
  const f = board(
    [
      wear('1512', '23063'),
      wear('1501', '', '', '329'),
      wear('1002', '', '', '330'),
      wear('1105', '', '', '330'),
    ],
    { speed: (i) => (i === 2 ? 145 : 150) },
  )
  const b = f.b
  near(f.advances[0], 30)
  near(b.speed(1), f.team[1].c.spd * 0.2)
  b.elationGate(1, 39.99)
  b.elationGate(1, 40)
  near(f.advances[1], 0)
  b.elationGate(2, 0)
  b.elationGate(3, 0)
  near(b.breakBonus(2, 100), 18)
  f.turns(0, 2)
  near(b.speed(1), 0)
  f.cast(0, 'ult')
  near(f.sp, 1)
  const e = entryPanel(f.team, 0, true, ['1512'])
  near(e.innate, 20)
  near(e.advance, 30)
})
test('卜者只按战前速度取暴击率，朋克洛德达到高门槛后不会随欢愉度下降退档', () => {
  const m = wear('1501', '', '130', '325')
  const x = resolve(m)
  const cmp = (spd: number) => resolve({ ...m, spd: spd - x.spd })
  near(cmp(159.99).crit - cmp(119.99).crit, 10)
  near(cmp(160).crit - cmp(119.99).crit, 18)
  const f = board([m, wear('1502', '', '130'), wear('1511'), wear('1513')]),
    b = f.b
  b.elationGate(0, 40)
  near(b.stats(0).cd, 20)
  b.elationGate(0, 80)
  b.elationGate(0, 12)
  near(b.stats(0).cd, 32)
  f.joy(0)
  f.joy(1)
  near(b.elationStats(2).elation, 10)
})
test('雨天按施放顺序获得双穿防，旋律提前角色和独立忆灵，不影响直录模式', () => {
  const f = board([
      wear('1514', '23066', '134', '', 4),
      wear('1515', '23067'),
      wear('1402'),
      { ...wear('1514', '23066', '134'), id: '1404', mode: 'panel' },
    ]),
    b = f.b
  near(b.stats(0, 'basic').ignore, 18)
  b.before(0, 'basic', true)
  near(b.stats(0, 'basic').ignore, 36)
  near(b.stats(0, 'skill').ignore, 0)
  near(b.stats(0, 'basic').atkPct, 49)
  b.after(0, 'basic', { hits: 1, broke: false, crits: 0 })
  f.cast(1, 'ult')
  near(b.stats(2).cd, 40)
  near(f.advances[2], 24)
  f.turns(1, 4)
  near(b.stats(2).cd, 0)
  near(b.stats(3, 'basic').ignore, 0)
  near(b.stats(3, 'basic').atkPct, 0)
})

test('远坂凛与同名推流上限分开扣回，任一持有者存活就保留光锥额度', () => {
  const { team, f, b } = board([
    wear('1508'),
    wear('1502', '23053'),
    wear('1501', '23053'),
    wear('1511'),
  ])
  assert.equal(pointLimit(team), 10)
  assert.equal(b.spLoss4(), 0)
  f.life.hp[1] = 0
  assert.equal(b.spLoss4(), 0)
  f.life.hp[0] = 0
  assert.equal(b.spLoss4(), 2)
  f.life.hp[2] = 0
  assert.equal(b.spLoss4(), 5)
  f.life.hp[1] = 1
  assert.equal(b.spLoss4(), 2)
  f.life.hp[0] = 1
  assert.equal(b.spLoss4(), 0)
})
test('爻光速度转欢愉与 329 的入场门槛一致，1508入场加速与星神开场拉条落实在预览', () => {
  const caster = wear('1502', '', '', '329')
  const unscaled = resolve(caster)
  const team = [caster, wear('1508'), wear('1511'), wear('1003')]
  const panel = (n: number) =>
    entryPanel(
      team.map((m, i) => resolve(!i ? { ...m, spd: n - unscaled.spd } : m)),
      0,
    )
  near(panel(119.999).advance, 0)
  near(panel(120).advance, 40)
  const units = team.map(resolve)
  near(entryPanel(units, 1).initial, units[1].spd + units[1].c.spd * 0.2)
  near(entryPanel(units, 2).innate, 30)
})
