import assert from 'node:assert/strict'
import test from 'node:test'
import { Destruction, usesDestruction } from '../src/engine/destruction'
import { resolve, template } from '../src/engine/model'
import { Survival } from '../src/engine/survival'

function near(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-7, `实算 ${a}，期望 ${b}`)
}

// 故意让四人生命上限互不相同，防止把镜流的耗血误套成施法者上限。
function fixture(staticPanel = false, ids = ['1205', '1212', '1008', '1214']) {
  const team = ids.map((id, i) =>
    resolve({ ...template(id), hp: [10000, 8000, 6000, 4000][i], heal: 0, break: 100 }),
  )
  const life = staticPanel ? undefined : new Survival(team, 2026, 0)
  const advance: [number, number][] = []
  const d = new Destruction(team, life, (slot, pct) => advance.push([slot, pct]))
  if (life) {
    life.hooks.onLose = (i, n) => d.lost(i, n)
    life.hooks.onHeal = (_, i, n) => d.healed(i, n)
    life.hooks.tauntPct = (i) => d.tauntPct(i)
    life.hooks.defPct = (i) => d.defPct(i)
  }
  return { d, life, team, advance }
}

test('毁灭分支只接管已实现的五种形态，其他角色的动作和战技点保持不变', () => {
  const { d } = fixture(true, ['1107', '1213', '1201', '8003'])
  for (const id of ['1205', '1212', '1008', '8001', '1214']) assert.ok(usesDestruction(id))
  for (let i = 0; i < 4; i++) {
    assert.equal(d.before(i, 'basic', 0), undefined)
    assert.deepEqual(d.prepare(i, false, 1), { skill: false, sp: 1, note: '' })
  }
})

for (const fixed of [true, false])
  test(
    (fixed ? '固定靶' : '生存回调') + '下刃的战技与四次强化普攻共耗一点，追击、治疗与账本只算一次',
    () => {
      const { d } = fixture(fixed)
      let sp = 1
      for (let t = 0; t < 4; t++) {
        const prepare = d.prepare(0, false, sp)
        assert.equal(prepare.skill, false)
        assert.equal(prepare.sp, 0)
        assert.equal(!!prepare.note, t === 0)
        const hit = d.before(0, 'basic', prepare.sp)!
        assert.deepEqual(
          [hit.hpMult, hit.mult, hit.toughness, hit.bonus, hit.energy, hit.sp],
          [130, 0, 20, 40, 30, 0],
        )
        sp = hit.sp
        near(d.health(0), 6000 - 1000 * t)
        d.after(0, 'basic', 0, false, false)
        assert.ok(d.inHellscape(0))
        assert.equal(d.tauntPct(0), 1000)
        if (t < 3) assert.equal(d.next(), undefined)
        else {
          const job = d.next()!
          assert.equal(job.slot, 0)
          assert.equal(job.hits, 3)
          const follow = d.before(0, 'follow', sp)!
          assert.deepEqual([follow.hpMult, follow.bonus, follow.energy, follow.sp], [130, 60, 25, 0])
          d.after(0, 'follow', 0, false, false)
          near(d.health(0), 6000) // 治疗 25% × 1.2
          assert.equal(d.next(), undefined)
        }
        d.end(0)
      }
      assert.equal(d.inHellscape(0), false)
      assert.equal(d.tauntPct(0), 0)
      const ult = d.before(0, 'ult', sp)!
      near(d.health(0), 5000)
      // 此前损血 7000、治疗折入 750、大招另耗 1000。
      near(ult.flat, (7000 + 750 + 1000) * 1.2)
      assert.equal(ult.hpMult, 150)
      d.after(0, 'ult', 0, false, false)
      near(d.before(0, 'ult', sp)!.flat, 5000 * 1.2)
    },
  )

test('刃低于半血时终结技恢复至半血，累计损失上限为最大生命的九成', () => {
  const { d, life } = fixture()
  life!.lose(0, 6000)
  const ult = d.before(0, 'ult', 2)!
  near(d.health(0), 5000)
  near(ult.flat, (6000 + 1000 * 0.25) * 1.2)
  d.after(0, 'ult', 0, false, false)
  life!.lose(0, 9000)
  near(d.health(0), 1)
  near(d.before(0, 'ult', 2)!.flat, 9000 * 1.2)
  near(d.health(0), 5000)
})

test('刃没有战技点时使用普通普攻，地狱变开启前的蓄力也能在准备阶段触发追击', () => {
  const { d, life } = fixture()
  const choice = d.prepare(0, true, 0)
  assert.deepEqual(choice, { skill: false, sp: 0, note: '' })
  const basic = d.before(0, 'basic', 0)!
  assert.deepEqual([basic.hpMult, basic.sp, basic.energy], [50, 1, 20])
  for (let i = 0; i < 4; i++) life!.lose(0, 10)
  assert.equal(d.next(), undefined)
  d.prepare(0, true, 1)
  assert.equal(d.next()!.slot, 0)
  assert.equal(d.next(), undefined)
})

test('镜流第二次获得朔望时只提前一次，强化战技不占点并先扣每名队友各自生命的 5%', () => {
  const { d, advance } = fixture()
  for (let k = 0; k < 2; k++) {
    const skill = d.before(1, 'skill', 2 - k)!
    assert.deepEqual([skill.energy, skill.hpMult, skill.sp, skill.crit], [35, 150, 1 - k, 0])
    assert.equal(d.after(1, 'skill', 20, false, false), 0)
    d.end(1)
  }
  assert.deepEqual(advance, [[1, 100]])
  assert.ok(d.transformed(1))
  assert.equal(d.prepare(1, false, 0).skill, true)
  const first = d.before(1, 'skill', 0)!
  assert.deepEqual([first.hpMult, first.crit, first.cd, first.energy, first.sp], [150, 50, 132, 38, 0])
  assert.deepEqual(first.hits, [0.1, 0.1, 0.1, 0.2, 0.5])
  assert.deepEqual(
    [0, 1, 2, 3].map((i) => d.health(i)),
    [9500, 8000, 5700, 3800],
  )
  d.after(1, 'skill', 20, false, false)
  d.end(1)
  const second = d.before(1, 'skill', 0)!
  assert.equal(second.cd, 220)
  d.after(1, 'skill', 20, false, false)
  d.end(1)
  d.before(1, 'skill', 0)
  d.after(1, 'skill', 20, false, false)
  assert.ok(d.transformed(1))
  d.end(1)
  assert.equal(d.transformed(1), false)
  assert.equal(d.before(1, 'basic', 0)!.cd, 0)
  assert.deepEqual(advance, [[1, 100]])
})

test('镜流最后一层强化战技后同回合插大可续转魄，溢出的朔望只强化下一击', () => {
  const { d, advance } = fixture(true)
  d.after(1, 'skill', 0, false, false)
  d.after(1, 'ult', 0, false, false)
  for (let n = 0; n < 3; n++) {
    d.before(1, 'skill', 0)
    d.after(1, 'skill', 0, false, false)
    if (n < 2) d.end(1)
  }
  const ult = d.before(1, 'ult', 0)!
  assert.deepEqual([ult.hpMult, ult.bonus, ult.crit, ult.cd], [180, 20, 50, 220])
  d.after(1, 'ult', 0, false, false)
  d.end(1)
  assert.ok(d.transformed(1))
  for (let n = 0; n < 4; n++) {
    d.before(1, 'ult', 0)
    d.after(1, 'ult', 0, false, false)
  }
  assert.equal(d.before(1, 'skill', 0)!.ignore, 25)
  d.after(1, 'skill', 0, false, false)
  d.end(1)
  assert.equal(d.before(1, 'skill', 0)!.ignore, 0)
  assert.deepEqual(advance, [[1, 100]])
})

test('镜流在队友行动中累计二十次损血可进入转魄，单次施法可给刃叠满天赋', () => {
  const { d, life, advance } = fixture()
  d.after(1, 'skill', 0, false, false)
  for (let n = 0; n < 4; n++) life!.lose(0, 1)
  for (let n = 0; n < 15; n++) life!.lose(2, 1)
  assert.equal(d.transformed(1), false)
  life!.lose(3, 1)
  assert.ok(d.transformed(1))
  assert.deepEqual(advance, [[1, 100]])
  d.before(1, 'skill', 0)
  assert.equal(d.next()!.slot, 0)
  assert.equal(d.next(), undefined)
})

test('阿兰先支付生命再计算损血增伤，零战技点与一滴血时能继续出手，击杀后按条件自疗', () => {
  const { d } = fixture()
  for (let n = 1; n <= 8; n++) {
    const hit = d.before(2, 'skill', 0)!
    const expected = Math.max(1, 6000 - n * 900)
    near(d.health(2), expected)
    near(hit.bonus, 72 * (1 - expected / 6000))
    assert.deepEqual([hit.sp, hit.mult, hit.energy], [0, 240, 30])
    d.after(2, 'skill', 0, false, n === 8)
  }
  near(d.health(2), 1201)
  near(d.before(2, 'ult', 2)!.bonus, 72 * (1 - 1201 / 6000))
})

test('物理开拓者仅自己造成击破时叠层，单体终结技不使用扩散增伤', () => {
  const { d, team, life } = fixture(false, ['8001', '1212', '1008', '1214'])
  assert.equal(d.opening(0), 15)
  assert.equal(d.opening(1), 0)
  d.after(2, 'skill', 20, true, false)
  assert.equal(d.before(0, 'skill', 1)!.atkPct, 0)
  for (let n = 1; n <= 3; n++) {
    d.after(0, 'skill', 20, true, false)
    const hit = d.before(0, 'skill', 1)!
    assert.equal(hit.atkPct, 20 * Math.min(2, n))
    assert.equal(hit.bonus, 25)
    near(life!.defense(0), team[0].def + team[0].baseDef * 0.1 * Math.min(2, n))
  }
  const ult = d.before(0, 'ult', 0)!
  assert.deepEqual([ult.mult, ult.toughness, ult.bonus], [450, 30, 0])
})

test('雪衣按实际削韧积攒恶报，队友每次攻击最多增加一层，追击不回叠，溢出保留', () => {
  const { d } = fixture()
  d.after(3, 'ult', 40, false, false)
  d.after(3, 'skill', 20, false, false)
  d.after(1, 'skill', 50, false, false)
  assert.equal(d.next(), undefined)
  d.after(3, 'ult', 40, false, false)
  const job = d.next()!
  assert.deepEqual([job.slot, job.hits, job.energy], [3, 3, 6])
  const hit = d.before(3, 'follow', 0)!
  assert.deepEqual([hit.mult, hit.sp, hit.toughness, hit.energy], [270, 0, 15, 6])
  d.after(3, 'follow', 15, false, false)
  assert.match(d.describe(3), /恶报 3\/8/)
  d.after(3, 'skill', 9, false, false)
  assert.match(d.describe(3), /恶报 3\/8/)
  for (let n = 0; n < 4; n++) d.after(0, 'basic', 10, false, false)
  assert.equal(d.next(), undefined)
  d.after(2, 'skill', 1, true, false)
  assert.equal(d.next()!.slot, 3)
})

test('雪衣击破特攻转增伤封顶，终结技按敌方剩余韧性和半韧阈值检查', () => {
  const { d, team } = fixture()
  near(d.before(3, 'ult', 3, 20, 40)!.bonus, 100 + 30 + 10)
  near(d.before(3, 'ult', 3, 20, 50)!.bonus, 100 + 30)
  near(d.before(3, 'ult', 3, 0, 50)!.bonus, 100)
  team[3].break = 300
  near(d.before(3, 'ult', 3, 100, 100, 50)!.bonus, 240 + 60 + 10)
})
