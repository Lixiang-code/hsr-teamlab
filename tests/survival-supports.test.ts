import test from 'node:test'
import assert from 'node:assert/strict'
import { template, resolve, type Unit } from '../src/engine/model'
import { Survival } from '../src/engine/survival'

const unit = (id: string, hp = 4000, def = 1000, atk = 2000) =>
  resolve({ ...template(id), cone: '', hp, def, atk, err: 100 })
const withCone = (id: string, passive: string, rank = 1) => ({ ...unit(id), passive, rank })
function setup(...team: Unit[]) {
  const s = new Survival(team, 19, 0)
  const energy: number[][] = [],
    lost: [number, number, string][] = [],
    heals: number[][] = [],
    shields: number[][] = []
  s.hooks = {
    charge: (i, e, scaled) => energy.push([i, e, Number(scaled)]),
    onLose: (i, n, kind) => lost.push([i, n, kind]),
    onHeal: (...e) => heals.push(e),
    onShield: (...e) => shields.push(e),
  }
  return { s, energy, lost, heals, shields }
}
function hit(s: Survival, target: number, raw: number) {
  for (let i = 0; i < 1000; i++) {
    if (s.strike(i, 0, 80).target === target) return s.strike(i, raw, 80)
  }
  throw new Error('未找到目标')
}
function near(n: number, m: number) {
  assert.ok(Math.abs(n - m) < 1e-6, n + ' 与 ' + m + ' 不相等')
}
function turn(s: Survival, i: number) {
  s.start(i)
  s.end(i)
}
function skill(s: Survival, i: number, j = i) {
  s.before(i, 'skill')
  const n = s.cast(i, 'skill', j)
  s.after(i, 'skill', false)
  return n
}

test('符玄按原始伤害分配，每人独立计算防御、减伤和盾，不把分摊当成受击', () => {
  const { s, lost } = setup(unit('1208', 8000, 1500), unit('1002'), unit('1001'))
  skill(s, 0)
  assert.equal(s.matrixActive, true)
  near(s.max[0], 8480)
  near(s.max[1], 4480)
  skill(s, 2, 1)
  const r = hit(s, 1, 4000)
  near(r.damage, 0)
  near(r.absorbed, 4000 * 0.35 * 0.5 * 0.82)
  near(r.shared!.damage, 4000 * 0.65 * 0.4 * 0.82)
  near(r.shared!.absorbed, 0)
  near(s.taken, r.shared!.damage)
  assert.deepEqual(
    lost.map((a) => [a[0], a[2]]),
    [[0, 'share']],
  )
  assert.equal(r.bonusEnergy, undefined)
})

test('符玄在阵中续阵额外回能，生命加成不递归，最后一回合离场后结束', () => {
  const { s, energy } = setup(unit('1208', 6000), unit('1002'))
  s.start(0)
  skill(s, 0)
  s.end(0)
  assert.equal(s.skillTarget(0, true), -1)
  turn(s, 0)
  turn(s, 0)
  s.start(0)
  assert.equal(s.skillTarget(0, true), 0)
  skill(s, 0)
  s.end(0)
  near(s.max[0], 6360)
  assert.deepEqual(energy, [[0, 20, 1]])
  turn(s, 0)
  turn(s, 0)
  s.start(0)
  assert.ok(s.matrixActive)
  s.end(0)
  assert.equal(s.matrixActive, false)
  near(s.max[1], 4000)
})

test('符玄消耗一次翻转回复已损生命的 90%，终结技补次数并治疗队友，致命受击不翻转', () => {
  const { s } = setup(unit('1208'), unit('1002'))
  near(s.lose(0, 2000), 2000)
  near(s.hp[0], 3800)
  s.lose(0, 2000)
  near(s.hp[0], 1800)
  s.hp[1] = 1000
  s.cast(0, 'ult', 0)
  near(s.hp[0], 3780)
  near(s.hp[1], 1333)
  skill(s, 0)
  s.cast(0, 'ult', 0)
  hit(s, 0, 100000)
  assert.equal(s.alive(0), false)
  assert.equal(s.matrixActive, false)
  near(s.max[1], 4000)
})

test('罗刹半血自动治疗不占战技点，回能一次，结界由第二层开启，按攻击行为治疗', () => {
  const { s, energy } = setup(unit('1203'), unit('1002', 10000))
  s.hooks.atk = () => 2000
  s.lose(1, 5000)
  near(s.hp[1], 7000)
  assert.deepEqual(energy, [[0, 30, 1]])
  s.lose(1, 2200)
  near(s.hp[1], 4800)
  s.before(0, 'ult')
  s.cast(0, 'ult', 0)
  s.after(0, 'ult', true)
  near(s.hp[1], 4800)
  s.hp[0] = 3000
  s.before(1, 'follow')
  s.after(1, 'follow', true)
  near(s.hp[1], 5400)
  near(s.hp[0], 3233)
  turn(s, 0)
  turn(s, 0)
  s.before(1, 'basic')
  s.after(1, 'basic', true)
  near(s.hp[1], 5400)
  s.lose(1, 500)
  near(s.hp[1], 6900)
  assert.equal(energy.length, 2)
})

test('强化后藿藿开场回能及禳命，受益人、最低比例者、剩余半血成员分别治疗', () => {
  const { s, energy } = setup(unit('1217'), unit('1002'), unit('1003'))
  s.open()
  s.open()
  assert.deepEqual(energy, [[0, 30, 0]])
  s.hp[1] = 3000
  s.hp[2] = 1000
  near(s.start(1), 900)
  near(s.hp[1], 3300)
  near(s.hp[2], 1600)
  assert.equal(energy.length, 4)
  s.end(1)
  s.before(1, 'ult')
  near(s.hp[1], 3600)
  near(s.hp[2], 2200)
  assert.equal(energy.length, 7)
  turn(s, 0)
  turn(s, 0)
  s.hp[1] = 3000
  near(s.start(1), 0)
  s.end(1)
  s.cast(0, 'ult', 0)
  near(s.start(1), 600)
})

test('藿藿战技恢复指定与相邻两人，边缘不环绕，跳过阵亡者', () => {
  const { s } = setup(unit('1217'), unit('1002'), unit('1003'), unit('1004'))
  s.hp.fill(1000)
  near(skill(s, 0, 1), 1600 + 1280 * 2)
  assert.deepEqual(s.hp, [2280, 2600, 2280, 1000])
  s.hp[1] = 0
  near(skill(s, 0, 0), 1600)
  assert.equal(s.hp[1], 0)
  assert.equal(s.hp[3], 1000)
})

test('火主战技嘲讽、受击叠层、盾和强普自疗，免费强普保留四层', () => {
  const { s, energy, shields } = setup(unit('8003'), unit('1002'))
  s.start(0)
  assert.equal(s.skillTarget(0, false), 0)
  skill(s, 0)
  s.end(0)
  assert.equal(shields.length, 2)
  near(s.shield[1], 140)
  for (let i = 0; i < 3; i++) {
    const r = s.strike(i, 1000, 80)
    assert.equal(r.target, 0)
    near(r.damage + r.absorbed, 1000 * 0.5 * 0.5 * 0.85)
  }
  assert.equal(s.fireEnhanced(0), true)
  s.endEnemy()
  s.cast(0, 'ult', 0)
  s.after(0, 'ult', true)
  s.start(0)
  assert.deepEqual(energy, [[0, 5, 1]])
  near(s.atkBonus(0), unit('8003').baseAtk * 0.15)
  s.hp[0] = 2000
  s.after(0, 'basic', true)
  near(s.hp[0], 2200)
  assert.equal(s.fireEnhanced(0), true)
  s.end(0)
  near(s.atkBonus(0), 0)
  s.start(0)
  s.after(0, 'basic', true)
  s.end(0)
  assert.equal(s.fireEnhanced(0), false)
  near(s.hp[0], 2400)
})

test('火主普通攻击能叠层，嘲讽受效果抵抗修正，敌人离场后解除', () => {
  const { s } = setup(unit('8003'), unit('1002'))
  s.hooks.enemyRes = () => 100
  skill(s, 0)
  assert.equal(hit(s, 1, 500).target, 1)
  for (let i = 0; i < 3; i++) s.after(0, 'basic', true)
  assert.ok(s.fireEnhanced(0))
  s.hooks.enemyRes = () => 0
  skill(s, 0)
  s.endEnemy()
  assert.equal(hit(s, 1, 500).target, 1)
})

test('生命消耗忽略护盾且最低保留一点，实际治疗和名义治疗分别上报，固定设定不算治疗', () => {
  const { s, lost, heals } = setup(unit('1205'), unit('1001'))
  skill(s, 1, 0)
  near(s.lose(0, 10000), 3999)
  near(s.hp[0], 1)
  near(s.shield[0], 1330)
  near(s.taken, 0)
  assert.deepEqual(lost, [[0, 3999, 'cost']])
  near(s.restore(0, 1999, 0, false), 1999)
  near(s.hp[0], 2000)
  assert.equal(heals.length, 0)
  near(s.restore(0, 1000), 1200)
  near(s.restore(0, 1000), 800)
  assert.deepEqual(heals, [
    [0, 0, 1200, 1200],
    [0, 0, 800, 1200],
  ])
})

test('装备追加防御与布洛妮娅入场防御按基础防御计，杰帕德回合初转攻快照', () => {
  const u = withCone('1104', '23005')
  const { s } = setup(u, unit('1101'))
  const base = u.c.def
  s.open()
  near(s.defense(0), 1000 + 0.2 * base)
  const hit1 = hit(s, 0, 1000)
  near(hit1.damage, 1000000 / (2000 + 0.2 * base))
  near(s.defense(0), 1000 + 0.44 * base)
  s.start(0)
  near(s.atkBonus(0), s.defense(0) * 0.35)
  s.end(0)
  near(s.defense(0), 1000 + 0.2 * base)
  turn(s, 0)
  near(s.defense(0), 1000)
  const amber = setup(withCone('1001', '20003', 5)).s
  amber.hp[0] = 2000
  near(amber.defense(0), 1000)
  amber.hp[0] = 1999
  near(amber.defense(0), 1000 + 0.32 * unit('1001').c.def)
})

test('记忆的质料先承伤后成盾，持盾减伤和三回合冷却互相独立', () => {
  const { s } = setup(withCone('1001', '24002'))
  near(s.strike(0, 1000, 80).damage, 500)
  near(s.shield[0], 640)
  near(s.strike(1, 1000, 80).absorbed, 440)
  near(s.shield[0], 200)
  turn(s, 0)
  turn(s, 0)
  near(s.shield[0], 0)
  s.strike(2, 100, 80)
  near(s.shield[0], 0)
  turn(s, 0)
  s.strike(3, 100, 80)
  near(s.shield[0], 640)
})

test('减伤、抗性和开场恢复按各自规则计算，地火只持续受益者五个回合', () => {
  const { s } = setup(withCone('1001', '21023'), withCone('1104', '21002'), unit('1002'))
  s.hp[2] = 2000
  s.open()
  near(s.hp[2], 2600)
  near(hit(s, 2, 1000).damage, 500 * 0.92 * 0.92)
  for (let n = 0; n < 5; n++) turn(s, 2)
  near(hit(s, 2, 1000).damage, 500 * 0.92)
  const eyes = setup(withCone('1001', '23011')).s
  eyes.hp[0] = 1000
  eyes.open()
  near(eyes.hp[0], 3400)
})

test('治疗相关光锥按施放行为、治疗者与目标分别计算', () => {
  const { s } = setup(withCone('1105', '22001', 5), unit('1002'))
  s.hp[1] = 2000
  near(skill(s, 0, 1), 700 * 1.38)
  const warm = setup(withCone('1105', '21028')).s
  warm.hp[0] = 2000
  warm.after(0, 'basic', true)
  near(warm.hp[0], 2088)
  const night = setup(withCone('1105', '23017'), unit('1002')).s
  night.hp[1] = 500
  night.before(0, 'ult')
  near(night.hp[1], 500 + 400 * 1.6)
  const post = setup(withCone('1001', '20010')).s
  post.hp[0] = 500
  post.before(0, 'ult')
  near(post.hp[0], 1220)
  const breakthrough = setup(withCone('1001', '20017')).s
  breakthrough.hp[0] = 1000
  breakthrough.after(0, 'basic', true, true)
  near(breakthrough.hp[0], 1480)
})

test('铁卫四件套的满半血边界、额外能量与持续减伤', () => {
  const hero = { ...unit('1105'), mode: 'gear' as const, set1: '106', set2: '106' }
  const { s, energy } = setup(hero)
  s.hp[0] = 2000
  near(s.start(0), 352)
  assert.deepEqual(energy, [[0, 5, 1]])
  near(s.strike(0, 1000, 80).damage, 460)
})

test('护盾量、治疗量、伤害减免与动态防御只取各自适用的装备效果', () => {
  const knight = { ...unit('1001'), mode: 'gear' as const, set1: '103', set2: '103' }
  const { s } = setup(knight, withCone('1104', '21009', 5))
  s.hooks.defPct = (i) => (i === 0 ? 20 : 0)
  const strength = (0.57 * (1000 + knight.c.def * 0.2) + 760) * 1.2
  near(skill(s, 0, 1), strength)
  near(hit(s, 1, 1000).absorbed, 380)
  const fast = setup(withCone('1105', '20001', 1), unit('1002', 10000)).s
  fast.hp[1] = 4000
  near(skill(fast, 0, 1), 700 * 1.22)
  near(fast.start(1), 528)
  const timed = setup({ ...withCone('1105', '21014', 5), res: 100 }, unit('1002', 10000)).s
  timed.hp[1] = 4000
  near(skill(timed, 0, 1), 700 * 1.37)
})

test('符玄与队友同时濒死时两个目标各自进入回调，清除阵法后不再产生分摊', () => {
  const { s } = setup(unit('1208'), unit('1002'), unit('1004'))
  skill(s, 0)
  const target = Array.from({ length: 500 }, (_, i) => i).find((i) => s.strike(i, 0, 80).target === 1)!
  const down: number[] = []
  const r = s.strike(target, 100000, 80, (i) => down.push(i))
  assert.deepEqual(down, [1, 0])
  near(r.damage, 4240)
  near(r.shared!.damage, 4240)
  near(s.max[2], 4000)
  near(s.taken, 8480)
  assert.equal(s.lowest(), 2)
  const next = s.strike(0, 1000, 80)
  near(next.damage, 500)
  assert.equal(next.shared, undefined)
})

test('连续多场混合治疗、耗血、护盾与嘲讽后生命不越界，种子可回放', () => {
  const parties = [
    ['1208', '1105', '1203', '1211'],
    ['1110', '1104', '1205', '1217'],
    ['8003', '1001', '1107', '1217'],
  ]
  for (const ids of parties) {
    const members = ids.map((id) => unit(id))
    const trial = (sample: number) => {
      const s = new Survival(members, 57, sample)
      s.open()
      for (let n = 0; n < 48 && s.lowest() >= 0; n++) {
        const i = n % 4
        if (s.alive(i)) {
          s.start(i)
          if (n % 7 === 0) s.lose(i, 420)
          const j = s.skillTarget(i, true)
          if (j >= 0) skill(s, i, j)
          else {
            s.before(i, 'basic')
            s.after(i, 'basic', true)
          }
          const aim = s.ultTarget(i, true)
          if (aim >= 0 && n % 3 === 0) {
            s.before(i, 'ult')
            s.cast(i, 'ult', aim)
            s.after(i, 'ult', ids[i] === '1208' || ids[i] === '1203' || ids[i] === '8003')
          }
          s.end(i)
        }
        s.strike(n, 2300 + n * 35, 90)
        s.endEnemy()
        for (let j = 0; j < 4; j++) {
          assert.ok(s.hp[j] >= 0 && s.hp[j] <= s.max[j] + 1e-8)
          assert.ok(s.shield[j] >= 0 && Number.isFinite(s.shield[j]))
        }
      }
      return [s.hp, s.max, s.shield, s.healed, s.taken]
    }
    for (let k = 0; k < 10; k++) assert.deepEqual(trial(k), trial(k))
  }
})

test('单体战技净化主目标，罗刹半血急救也净化；玲可群体净化只处理存活者', () => {
  for (const id of ['1001', '1105', '1203', '1217']) {
    const { s } = setup(unit(id), unit('1002'), unit('1003'))
    const clean: number[][] = []
    s.hooks.onCleanse = (i, j) => {
      clean.push([i, j])
      return true
    }
    skill(s, 0, 1)
    assert.deepEqual(clean, [[0, 1]])
    if (id === '1203') {
      s.lose(2, 2500)
      assert.deepEqual(clean, [
        [0, 1],
        [0, 2],
      ])
    }
  }
  const { s } = setup(unit('1110'), unit('1002'), unit('1003'), unit('1004'))
  s.hp[1] = 0
  const clean: number[] = []
  s.hooks.onCleanse = (_, j) => {
    clean.push(j)
    return true
  }
  skill(s, 0, 2)
  assert.equal(clean.length, 0)
  s.cast(0, 'ult', 2)
  assert.deepEqual(clean, [0, 2, 3])
})

test('藿藿禳命只在净化成功时扣次数，达到六次后继续治疗，刷新后再可净化', () => {
  const { s, energy } = setup(unit('1217'), unit('1002'))
  s.open()
  let calls = 0
  s.hooks.onCleanse = () => ++calls > 2
  for (let t = 0; t < 5; t++) turn(s, 1)
  assert.equal(calls, 8)
  assert.equal(energy.length, 11)
  s.cast(0, 'ult', 0)
  turn(s, 1)
  assert.equal(calls, 10)
})
