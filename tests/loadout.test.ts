import test from 'node:test'
import assert from 'node:assert/strict'
import { Loadout, loadoutNotes } from '../src/engine/loadout'
import {
  resolve,
  template,
  defaultConfig,
  defaultEncounter,
  catalog,
  type Member,
} from '../src/engine/model'
import { EncounterState, type Action } from '../src/engine/encounter'
import { equipmentEffects } from '../src/engine/equipment'

function gear(id: string, cone = '', set = '', rank = 1, planar = ''): Member {
  return {
    ...template(id),
    mode: 'gear',
    cone,
    set1: set,
    set2: set,
    planar,
    rank,
    spd: 20,
    atk: 400,
    hp: 900,
    def: 230,
    crit: 25,
    cd: 60,
    err: 0,
    bonus: 0,
  }
}
function fixture(...people: Member[]) {
  const cfg = defaultConfig()
  cfg.encounter = defaultEncounter()
  const team = people.map(resolve)
  const fight = new EncounterState(cfg, team, 0)
  const energy = team.map(() => 0)
  let sp = 0
  const log: string[] = []
  const load = new Loadout(team, 2026, 0, {
    fight,
    energy: (i) => energy[i],
    charge: (i, n) => {
      energy[i] += n
    },
    regenerate: () => 100,
    skillPoint: (n) => {
      sp += n
    },
    note: (label, detail) => log.push(label + ' ' + detail),
  })
  function act(i: number, a: Action, hits = 1, broke = false) {
    load.before(i, a, hits > 0)
    for (let k = 0; k < hits; k++) {
      load.onHit(i, a, k, true)
      load.hitLanded(i, a, k)
    }
    load.after(i, a, { hits, broke, crits: hits })
  }
  return {
    load,
    fight,
    team,
    energy,
    act,
    log,
    get sp() {
      return sp
    },
  }
}

test('首批每项装备都有规则说明；光锥五档、遗器件数保留原目录口径', () => {
  const cones = catalog.cones.filter((c) => c.release.startsWith('1.'))
  const sets = catalog.sets.filter((s) => s.release.startsWith('1.'))
  assert.equal(cones.length, 83)
  assert.equal(sets.length, 28)
  for (const item of [...cones, ...sets]) assert.ok(loadoutNotes[item.id])
  for (const c of cones)
    for (const rank of [1, 2, 3, 4, 5]) {
      assert.ok(equipmentEffects(c.id, rank, 0).length > 0, c.name)
      assert.ok(loadoutNotes[c.id].length >= 6)
    }
  for (const s of sets) {
    const two = equipmentEffects(s.id, 1, 2)
    assert.ok(two.length > 0)
    if (s.kind === 'cavern') assert.ok(equipmentEffects(s.id, 1, 4).length > two.length, s.name)
  }
})

test('面板录入不加载额外动态规则，异命途仅提供基础值，2+2 不触发四件套', () => {
  const { load, act } = fixture(
    { ...gear('1002', '21010', '105'), mode: 'panel' },
    gear('1002', '23019'),
    { ...gear('1107', '', '105'), set2: '104' },
  )
  load.open()
  act(0, 'skill', 4)
  act(1, 'ult')
  act(2, 'basic')
  for (let i = 0; i < 3; i++)
    assert.deepEqual(load.stats(i, 'basic'), { bonus: 0, crit: 0, cd: 0, ignore: 0, atkPct: 0 })
})

test('镜中故我同款取最高叠影，开场只能结算一次，150% 击破特攻门槛返还战技点', () => {
  const f = fixture(
    { ...gear('1303', '23019'), break: 150 },
    gear('1202', '23019', '', 5),
    gear('1002'),
  )
  assert.deepEqual(f.energy, [0, 0, 0])
  f.load.open()
  f.load.open()
  assert.deepEqual(f.energy, [20, 20, 20])
  f.act(0, 'ult', 0)
  assert.equal(f.sp, 1)
  assert.equal(f.load.stats(2).bonus, 24)
  for (let k = 0; k < 3; k++) {
    f.load.enter(2)
    f.load.leave(2)
  }
  assert.equal(f.load.stats(2).bonus, 0)
})

test('等价交换排除自身、半能及已倒下的队友', () => {
  const { load, team, energy, fight } = fixture(
    gear('1105', '21021', '', 5),
    gear('1002'),
    gear('1107'),
    gear('1204'),
  )
  energy[1] = team[1].cap / 2
  fight.life.hp[2] = 0
  load.enter(0)
  assert.deepEqual(energy, [0, team[1].cap / 2, 0, 16])
})

test('轮契和记忆中的模样区分攻击/受击，并按归属回合限次', () => {
  const { load, energy, act } = fixture(gear('1202', '20012', '', 5), gear('1009', '21004'))
  load.enter(0)
  act(0, 'basic')
  act(0, 'ult')
  load.leave(0)
  assert.equal(energy[0], 8)
  load.enemyEnter()
  load.struck(0, 22)
  load.struck(0, 0)
  load.struck(1, 30)
  load.enemyLeave()
  assert.deepEqual(energy, [16, 0])
  load.enter(1)
  act(1, 'skill', 5)
  act(1, 'ult', 0)
  load.leave(1)
  assert.deepEqual(energy, [16, 4])
})

test('镂月裁云之意可复现且连续回合不会重复；提供者倒下停止生效', () => {
  const path = () => {
    const { load, fight } = fixture(gear('1101', '21032'), gear('1002'))
    const snapshot = () => [load.stats(1).atkPct, load.stats(1).cd, load.regen(1)]
    load.open()
    const states = [snapshot()]
    for (let n = 0; n < 8; n++) {
      load.enter(0)
      states.push(snapshot())
      load.leave(0)
      assert.notDeepEqual(states.at(-1), states.at(-2))
      assert.equal(states.at(-1)!.filter(Boolean).length, 1)
    }
    fight.life.hp[0] = 0
    assert.deepEqual(snapshot(), [0, 0, 0])
    return states
  }
  assert.deepEqual(path(), path())
})

test('猎人和乐队施放时生效，当回合新授予和刷新均不提前扣除', () => {
  const { load } = fixture(gear('1013', '20020', '104'), gear('1103', '', '109'))
  load.enter(0)
  load.before(0, 'ult', true)
  assert.equal(load.stats(0, 'ult').cd, 25)
  assert.equal(load.stats(0).atkPct, 24)
  load.leave(0)
  for (let k = 0; k < 2; k++) {
    load.enter(0)
    assert.equal(load.stats(0).cd, 25)
    load.leave(0)
  }
  assert.equal(load.stats(0).cd, 0)
  load.enter(1)
  load.before(1, 'skill', true)
  load.leave(1)
  assert.equal(load.stats(1).atkPct, 20)
  load.enter(1)
  load.before(1, 'skill', true)
  load.leave(1)
  assert.equal(load.stats(1).atkPct, 20)
  load.enter(1)
  load.leave(1)
  assert.equal(load.stats(1).atkPct, 0)
})

test('火匠只强化下次火属性攻击，拳王每次出手最多叠一层', () => {
  const { load, act } = fixture(gear('1003', '', '107'), gear('1107', '21005', '105'))
  act(0, 'ult')
  assert.equal(load.stats(0, 'basic').bonus, 12)
  act(0, 'skill')
  assert.equal(load.stats(0, 'skill').bonus, 0)
  act(1, 'skill', 4)
  act(1, 'skill', 4)
  assert.equal(load.stats(1).atkPct, 22)
  act(1, 'ult', 0)
  act(1, 'basic')
  load.struck(1, 0)
  load.struck(1, 10)
  load.struck(1, 100)
  assert.equal(load.stats(1).atkPct, 25 + 24)
})

test('大公逐段叠攻至八层，下一次追击前清空。拂晓之前只消费一次', () => {
  const { load, act } = fixture(gear('1204', '23010', '115'))
  act(0, 'skill')
  load.before(0, 'follow', true)
  assert.equal(load.stats(0, 'follow').bonus, 48)
  for (let i = 0; i < 10; i++)
    assert.equal(load.onHit(0, 'follow', i, true).atkPct, Math.min(i + 1, 8) * 6)
  load.after(0, 'follow', { hits: 10, crits: 10, broke: false })
  assert.equal(load.stats(0).atkPct, 48)
  assert.equal(load.stats(0, 'follow').bonus, 0)
  load.before(0, 'follow', true)
  assert.equal(load.stats(0).atkPct, 0)
  assert.equal(load.onHit(0, 'follow', 0, false).atkPct, 6)
})

test('论剑逐段只返回新增部分。如泥酣眠从下段起生效且有三回合冷却', () => {
  const { load } = fixture(gear('1002', '21010', '', 5), gear('1209', '23012'))
  load.before(0, 'skill', true)
  assert.deepEqual(
    [0, 1, 2, 3].map((i) => load.onHit(0, 'skill', i, true).bonus),
    [16, 32, 48, 64],
  )
  load.before(0, 'ult', true)
  assert.equal(load.stats(0).bonus, 64)
  assert.equal(load.onHit(0, 'ult', 0, true).bonus, 16)
  assert.equal(load.stats(0).bonus, 80)
  for (let turn = 0; turn < 4; turn++) {
    load.enter(1)
    load.before(1, 'skill', true)
    assert.equal(load.stats(1, 'skill').crit, turn === 1 ? 36 : 0)
    assert.equal(load.onHit(1, 'skill', 0, false).crit, turn % 3 === 0 ? 36 : 0)
    load.leave(1)
  }
})

test('受击不等于损血，区分护盾、主动耗血和伤害分摊', () => {
  const { load, act } = fixture(
    gear('1002', '21024'),
    gear('1205', '23009', '113'),
    gear('1212', '23014'),
    gear('1208', '23011'),
  )
  load.struck(0, 0)
  assert.equal(load.speed(0), 0)
  load.loss(0, 80, 'hit')
  assert.equal(load.speed(0), -8.8)
  assert.equal(load.stats(0).bonus, -12)
  load.enter(0)
  load.leave(0)
  assert.equal(load.speed(0), 0)
  load.loss(1, 10, 'hit')
  load.struck(1, 10)
  assert.equal(load.stats(1).crit, 8)
  load.loss(1, 80, 'cost')
  assert.equal(load.stats(1).crit, 16)
  assert.equal(load.stats(1).bonus, 24)
  assert.equal(load.stats(2).bonus, 42)
  assert.equal(load.stats(2).ignore, 12)
  act(1, 'basic')
  act(2, 'basic')
  assert.equal(load.stats(1).bonus, 0)
  assert.equal(load.stats(2).ignore, 0)
  load.loss(3, 50, 'share')
  assert.equal(load.stats(1).bonus, 9)
  assert.equal(load.stats(2).bonus, 9)
})

test('攻击和治疗型光锥的额外事件分开消费', () => {
  const { load, act } = fixture(
    gear('1004', '20018'),
    gear('1005', '21029'),
    gear('8003', '21030'),
    gear('1105', '23013'),
  )
  act(0, 'skill')
  assert.equal(load.extra(0, 'basic').atkPct, 60)
  assert.equal(load.extra(0, 'basic').atkPct, 0)
  assert.equal(load.extra(1, 'skill').atkPct, 48)
  assert.equal(load.extra(2, 'ult').defPct, 60)
  load.healed(3, 0, 600, 1000)
  load.healed(3, 2, 400, 500)
  assert.deepEqual(load.echo(), [{ slot: 3, damage: 540, name: '时节不居' }])
  load.healed(3, 1, 100, 100)
  assert.deepEqual(load.echo(), [])
  load.enter(1)
  assert.equal(load.echo()[0].damage, 36)
})

test('惊魂夜按受疗者分开叠层，棺的回响按受益者回合计时', () => {
  const { load, act, energy } = fixture(gear('1217', '23017'), gear('1203', '23008'), gear('1002'))
  for (let i = 0; i < 6; i++) load.healed(0, 2, 10)
  assert.equal(load.stats(2).atkPct, 12)
  assert.equal(load.stats(1).atkPct, 0)
  act(1, 'ult')
  assert.equal(energy[1], 3)
  assert.equal(load.speed(2), 12)
  load.enter(2)
  load.leave(2)
  assert.equal(load.speed(1), 12)
  assert.equal(load.speed(2), 0)
})

test('攻陷和编码不可重复刷新，负面计数与有效期按敌方回合变化', () => {
  const { load, act } = fixture(
    gear('1106', '21015', '', 5),
    gear('1006', '23007'),
    gear('1305', '23020'),
    gear('1112', '23016'),
  )
  act(0, 'skill')
  act(1, 'skill')
  act(3, 'follow')
  assert.equal(load.shred, 16)
  assert.equal(load.vulnerability, 12)
  assert.equal(load.statuses, 3)
  assert.equal(load.stats(1, 'skill', 3).crit, 12)
  act(2, 'ult')
  assert.equal(load.stats(2, 'follow', 3).cd, 12 + 24)
  assert.equal(load.stats(2, 'follow', 3).bonus, 36)
  assert.equal(load.stats(2, 'follow', 3).ignore, 24)
  load.enemyEnter()
  act(0, 'ult')
  load.enemyLeave()
  assert.equal(load.shred, 0)
  assert.equal(load.statuses, 1)
})

test('击破后只给后续分段附加增伤，已生效的效果不重复加入', () => {
  const { load } = fixture(gear('1008', '24000'), gear('1003', '23000'))
  load.before(0, 'basic', true)
  assert.equal(load.stats(0).atkPct, 8)
  load.onBreak(0)
  assert.equal(load.onHit(0, 'basic', 1, true).bonus, 12)
  assert.equal(load.stats(1).bonus, 30)
  load.before(0, 'basic', true)
  assert.equal(load.stats(0).bonus, 12)
  assert.equal(load.onHit(0, 'basic', 0, true).bonus, 0)
})

test('临时效果命中和临时速度只修正出战面板差值', () => {
  const { load, team } = fixture(
    gear('1106', '20004', '', 1, '303'),
    { ...gear('1004', '20004', '', 5, '304'), ehr: 15 },
    gear('1002', '', '', 1, '307'),
    gear('1005', '23004'),
  )
  assert.equal(load.ehr(0), 20)
  assert.equal(load.stats(0).atkPct, 7.5)
  assert.equal(load.defPct(1), 15)
  assert.equal(load.ehr(3, 'skill'), 18)
  assert.equal(load.ehr(3, 'basic'), 0)
  assert.equal(load.breakBonus(2, 145), team[2].spd >= 145 ? 0 : 20)
  for (let i = 0; i < 3; i++) {
    load.enter(0)
    load.leave(0)
  }
  assert.equal(load.stats(0).atkPct, 2.5)
})

test('跨半血、低血、等血和满能门槛，阈值只应用一次', () => {
  const { load, fight, team, energy } = fixture(
    gear('1002', '24001'),
    gear('1008', '20009'),
    gear('1107', '21012'),
    gear('1209', '21017'),
  )
  load.before(0, 'skill', true)
  load.before(1, 'skill', true)
  assert.equal(load.stats(1).bonus, 20)
  assert.equal(load.stats(2).bonus, 20)
  assert.equal(load.stats(3, 'skill').bonus, 0)
  fight.hp = fight.target.hp / 2
  assert.equal(load.hitCrit(0), 8)
  assert.equal(load.onHit(1, 'skill', 1, false).bonus, -20)
  assert.equal(load.stats(2).bonus, 0)
  load.before(0, 'skill', true)
  assert.equal(load.hitCrit(0), 0)
  assert.equal(load.stats(0).crit, 8)
  energy[3] = team[3].cap
  assert.equal(load.stats(3, 'basic').bonus, 24)
  assert.equal(load.stats(3, 'ult').bonus, 0)
})

test('植入和移除量子弱点时，仅修改量子套额外一档。虚数套区分一般负面和禁锢', () => {
  const { load, fight, team } = fixture(gear('1102', '', '108'), gear('1004', '', '112'))
  assert.equal(team[0].ignore, 10)
  assert.equal(load.stats(0).ignore, 0)
  fight.gauge.implant('量子')
  assert.equal(load.stats(0).ignore, 10)
  fight.gauge.implant('')
  assert.equal(load.stats(0).ignore, 0)
  assert.equal(load.stats(1, 'basic', 1).crit, 10)
  assert.equal(load.stats(1, 'basic', 1).cd, 0)
  fight.hasControl = (n) => n === '禁锢'
  assert.equal(load.stats(1, 'basic', 1).cd, 20)
})

test('装备灼烧与游丝分别使用防御、攻击倍率；刷新不堆叠，可联动持续伤害增益', () => {
  const { load, fight, act } = fixture(
    gear('1104', '21016'),
    gear('1005', '23006'),
    gear('1108', '21022'),
    gear('1109', '21026'),
  )
  fight.beginEnemyTurn()
  load.struck(0, 0)
  act(1, 'basic')
  act(1, 'basic')
  assert.equal(fight.activeDots, 2)
  assert.ok(fight.has('触电'))
  assert.equal(load.stats(2, 'dot').bonus, 16)
  assert.equal(load.stats(3, 'dot').bonus, 16)
  assert.deepEqual(
    fight.ticks((_i, n, _max, defense) => (defense ? n * 2 : n)).map((t) => t.damage),
    [80, 60],
  )
  fight.endEnemyTurn()
  assert.equal(fight.activeDots, 2)
  fight.beginEnemyTurn()
  fight.endEnemyTurn()
  assert.equal(fight.activeDots, 1)
  assert.equal(load.stats(2, 'dot').bonus, 0)
  fight.beginEnemyTurn()
  fight.endEnemyTurn()
  assert.equal(fight.activeDots, 0)
})

test('只对持续伤害、追击或低血角色生效的属性不能误加到其他分量', () => {
  const { load, act, fight } = fixture(
    gear('1108', '24003'),
    gear('1003', '21006'),
    gear('1008', '20016'),
    gear('1107', '23002'),
  )
  act(0, 'ult')
  assert.equal(load.stats(0, 'skill').bonus, 0)
  assert.equal(load.stats(0, 'dot').bonus, 24)
  fight.hp = fight.target.hp * 0.5
  assert.equal(load.stats(1, 'basic').bonus, 0)
  assert.equal(load.stats(1, 'follow').bonus, 24)
  fight.life.hp[2] = fight.life.max[2] * 0.8
  assert.equal(load.stats(2).crit, 0)
  fight.life.hp[2]--
  assert.equal(load.stats(2).crit, 12)
  fight.life.hp[3] = 100
  load.struck(3, 30)
  const after = fight.life.hp[3]
  assert.ok(after > 100)
  load.struck(3, 15)
  assert.equal(fight.life.hp[3], after)
  assert.equal(load.stats(3, 'follow').bonus, 24)
  load.enter(3)
  load.leave(3)
  assert.equal(load.stats(3, 'follow').bonus, 0)
})

test('攻陷首段未中时可重试，命中后不重复叠减防，满抵抗阻断触发', () => {
  const { load, fight } = fixture(gear('1108', '21015', '', 5))
  fight.cfg.enemyRes = 100
  load.before(0, 'skill', true)
  assert.equal(load.shred, 0)
  assert.equal(load.onHit(0, 'skill', 0, false).shred, 0)
  assert.equal(load.onHit(0, 'skill', 1, false).shred, 0)
  fight.cfg.enemyRes = 0
  assert.equal(load.onHit(0, 'skill', 2, false).shred, 0)
  load.hitLanded(0, 'skill', 2)
  assert.equal(load.onHit(0, 'skill', 3, false).shred, 16)
  assert.equal(load.shred, 16)
  load.before(0, 'ult', true)
  assert.equal(load.onHit(0, 'ult', 0, true).shred, 0)
})

test('补位重置攻陷、编码、温驯和连续命中，保留装备者自身增益', () => {
  const { load, act } = fixture(
    gear('1108', '21015', '', 5),
    gear('1006', '23007'),
    gear('1112', '23016'),
    gear('1002', '21010', '105'),
  )
  act(0, 'basic')
  act(1, 'basic')
  act(2, 'follow')
  act(3, 'skill', 4)
  assert.equal(load.statuses, 3)
  assert.equal(load.stats(3).bonus, 32)
  assert.equal(load.stats(3).atkPct, 5)
  load.newTarget()
  assert.equal(load.statuses, 0)
  assert.equal(load.vulnerability, 0)
  assert.equal(load.shred, 0)
  assert.equal(load.stats(3).bonus, 0)
  assert.equal(load.stats(3).atkPct, 5)
  load.before(3, 'basic', true)
  assert.equal(load.onHit(3, 'basic', 0, true).bonus, 8)
})

test('首个击杀只结算一次，攻击、提速、暴击率、暴伤各自按持有者完整回合到期', () => {
  const { load } = fixture(
    gear('1002', '20007'),
    gear('1206', '20014'),
    gear('1107', '21019'),
    gear('1013', '21020'),
  )
  for (let i = 0; i < 4; i++) {
    load.enter(i)
    load.onKill(i)
    load.leave(i)
    load.newTarget()
  }
  assert.equal(load.stats(0).atkPct, 24)
  assert.equal(load.stats(2).crit, 12)
  assert.equal(load.stats(3).cd, 24)
  assert.ok(load.speed(1) > 0)
  for (let n = 0; n < 2; n++)
    for (let i = 0; i < 4; i++) {
      load.enter(i)
      load.leave(i)
    }
  assert.equal(load.stats(0).atkPct, 24)
  assert.equal(load.speed(1), 0)
  for (let i = 0; i < 4; i++) {
    load.enter(i)
    load.leave(i)
  }
  assert.equal(load.stats(0).atkPct + load.stats(2).crit + load.stats(3).cd, 0)
})

test('早餐的仪式感逐个敌人叠攻到三层，星海巡航攻击增益与半血暴击率独立', () => {
  const { load, fight } = fixture(gear('1003', '21027'), gear('1002', '24001'))
  for (let kill = 1; kill <= 5; kill++) {
    load.onKill(0)
    load.onKill(0)
    assert.equal(load.stats(0).atkPct, 4 * Math.min(3, kill))
    load.newTarget()
  }
  fight.hp = 0
  load.onKill(1)
  assert.equal(load.stats(1).crit, 8)
  load.newTarget()
  fight.hp = fight.target.hp
  assert.equal(load.stats(1).crit, 0)
  assert.equal(load.stats(1).atkPct, 20)
})

test('两种击杀自疗分开核对，受击和击杀同一窗口不重复恢复', () => {
  const { load, team, fight } = fixture(gear('1107', '23002'), gear('1109', '21033'))
  fight.life.hp[0] = 100
  fight.life.hp[1] = 100
  load.struck(0, 20)
  load.onKill(0)
  assert.ok(Math.abs(fight.life.hp[0] - 100 - team[0].atk * 0.08) < 1e-6)
  load.newTarget()
  load.onKill(1)
  assert.ok(Math.abs(fight.life.hp[1] - 100 - team[1].atk * 0.12) < 1e-6)
})

test('孤独的疗愈检查施加者，队友击杀或自身最后一跳均可触发，重复通知不再给能', () => {
  const { load, fight, energy } = fixture(
    gear('1005', '24003', '', 5),
    gear('1108', '24003'),
    gear('1002'),
  )
  fight.equipmentDot(0, '游丝', 60, 1)
  load.onKill(2, false)
  load.onKill(2, false)
  assert.deepEqual(energy, [6, 0, 0])
  fight.beginEnemyTurn()
  fight.endEnemyTurn()
  load.newTarget()
  load.onKill(1, true)
  assert.deepEqual(energy, [6, 4, 0])
})

test('兼具普攻、战技和追击标签时，按各自所需标签独立触发', () => {
  const { load, team, energy } = fixture(gear('1112', '23012', '115'), gear('1002', '21017'))
  load.before(0, 'follow', true, 'basic')
  assert.deepEqual(load.onHit(0, 'follow', 0, false), { crit: 36, atkPct: 6, bonus: 0, shred: 0 })
  energy[1] = team[1].cap
  load.before(1, 'follow', true, 'skill')
  assert.equal(load.stats(1, 'follow').bonus, 24)
  load.before(1, 'follow', true, 'follow')
  assert.equal(load.stats(1, 'follow').bonus, 0)
})

test('面板判定需排除敌方禁锢、负面层数、温驯和半血条件提供的双暴', () => {
  const { load, fight, act } = fixture(
    gear('1004', '23007', '112'),
    gear('1112', '23016'),
    gear('1002', '24001'),
    gear('1101', '', '104'),
  )
  fight.hasControl = (name) => name === '禁锢'
  fight.hp = fight.target.hp / 2
  act(1, 'follow')
  act(3, 'ult', 0)
  assert.equal(load.targetCrit(0, 3), 22)
  assert.equal(load.stats(0, 'skill', 3).crit - load.targetCrit(0, 3), 0)
  assert.equal(load.targetCrit(2), 8)
  assert.equal(load.stats(0, 'skill', 3).cd, 32)
  assert.equal(load.stats(3, 'ult').cd - load.targetCD(3), 25)
})
