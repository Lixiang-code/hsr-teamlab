import test from 'node:test'
import assert from 'node:assert/strict'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
  type Member,
  type Unit,
} from '../src/engine/model'
import { Survival } from '../src/engine/survival'
import { candidates } from '../src/engine/strategy'
import { run } from '../src/engine/rotation'

function actor(id: string, spd = 1, opts: Partial<Member> = {}): Member {
  return {
    ...template(id, spd),
    start: 0,
    crit: 0,
    cd: 0,
    bonus: 0,
    err: 100,
    cone: '',
    hp: 5000,
    def: 1000,
    atk: 1000,
    ...opts,
  }
}
const ally = resolve(actor('1002'))
const unit = (id: string, params: Partial<Unit> = {}): Unit => ({ ...resolve(actor(id)), ...params })
function close(n: number, m: number) {
  assert.ok(Math.abs(n - m) < 1e-6, n + ' 与 ' + m + ' 不相等')
}

test('混沌独立开战继承阵亡状态。上一组已阵亡的三月七二魂不再给丹恒开场护盾', () => {
  const foe = (spd: number, rawDamage: number) => ({
    hp: 100,
    spd,
    toughness: 100,
    weaknesses: [],
    rawDamage,
    rank: 'normal' as const,
  })
  const input = configSchema.parse({
    ...defaultConfig(),
    samples: 1,
    cycles: 2,
    strategy: 'auto',
    seed: 2,
    enemyLevel: 80,
    team: [actor('1001', 1, { eidolon: 2 }), actor('1002', 100), actor('1105'), actor('1110')],
    encounter: {
      ...defaultEncounter(),
      waves: [[foe(125, 100000)], [foe(1, 0)]],
      moc: {
        season: '110',
        floor: 1,
        side: 'upper',
        effect: 'weakMarks',
        separate: true,
        enabled: false,
      },
    },
  })
  const team = input.team.map(resolve),
    policy = candidates(team, false)[0]
  const r = run(input, team, policy, 0, true)
  assert.equal(r.events[0].frame!.hp[0], 0)
  const second = r.events.find((x) => x.frame?.wave === 2)!
  assert.deepEqual(second.frame!.hp, [0, 5000, 5000, 5000])
  assert.deepEqual(second.frame!.shield, [0, 0, 0, 0])
  const entries = r.timeline.flatMap((t) => t.stages).filter((s) => s.label === '三月七 · 入场护盾')
  assert.equal(entries.length, 1)
  assert.equal(r.combat!.alive, false)
  assert.equal(r.combat!.defeat, false)
  assert.equal(r.combat!.kills, 2)
  assert.deepEqual({ ...r, events: [], timeline: [] }, run(input, team, policy, 0, false))
})

test('开场时布洛妮娅、地火和藿藿均已倒下，不再提供防御、团队减伤、治疗或回能', () => {
  const s = new Survival(
    [unit('1101'), unit('1104', { passive: '21023', rank: 5 }), unit('1217', { eidolon: 6 }), ally],
    1,
    0,
  )
  s.hp.splice(0, 4, 0, 0, 0, 3000)
  const events: string[] = []
  s.hooks.note = (t) => events.push(t)
  s.hooks.charge = () => events.push('回能')
  s.hooks.onHeal = () => events.push('治疗')
  s.open()
  assert.deepEqual(events, [])
  close(s.defense(3), 1000)
  close(s.star(3).speed, 0)
  close(s.hp[3], 3000)
  close(s.dot(3, 1000, 80).damage, 500)
})

test('同名光锥仅按存活来源汇总。高叠影持有者阵亡不会放大仍存活的低叠影效果', () => {
  const s = new Survival(
    [unit('1104', { passive: '21023', rank: 5 }), unit('1001', { passive: '21023', rank: 1 }), ally],
    4,
    0,
  )
  s.hp[0] = 0
  s.hp[2] = 3000
  s.open()
  close(s.hp[0], 0)
  close(s.hp[2], 3600)
  close(s.dot(2, 1000, 80).damage, 500 * 0.92)
})

test('开战仍存活的布洛妮娅和三月七保留能力，护盾目标跳过阵亡者', () => {
  const march = unit('1001', { eidolon: 2 })
  const s = new Survival([unit('1104'), unit('1101'), march, ally], 4, 0)
  s.hp[0] = 0
  s.hp[3] = 2500
  s.open()
  close(s.defense(3), 1000 + 0.2 * ally.baseDef)
  close(s.shield[3], (1000 + 0.2 * march.baseDef) * 0.24 + 320)
  assert.deepEqual(s.shield.slice(0, 3), [0, 0, 0])
})

test('连续换波不重置入场状态，已阵亡的她已闭上双眼装备者也不会发起治疗', () => {
  const s = new Survival([unit('1001', { passive: '23011', rank: 5, eidolon: 2 }), ally], 7, 0)
  s.open()
  const lost = s.strikeBatch(1, { kind: 'single', target: 0, raw: 50000 }, 80)
  close(lost.absorbed, 560)
  assert.equal(s.alive(0), false)
  s.hp[1] = 2000
  s.newWave()
  close(s.hp[1], 2000)
  close(s.shield[1], 0)
})
