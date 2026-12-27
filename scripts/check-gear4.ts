// 全专武队与混合旧角色队并行使用装备。逐组核对回放与纯计算，不作为游戏实测。
import assert from 'node:assert/strict'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  template,
  resolve,
  chars,
  type Member,
} from '../src/engine/model'
import { pointLimit } from '../src/engine/capacity'

const parties = [
  ['1501', '1502', '1511', '1503'],
  ['1506', '1513', '1505', '1502'],
  ['1511', '1506', '1505', '1503'],
  ['8009', '1503', '1502', '1501'],
  ['1507', '1504', '1509', '1512'],
  ['1508', '1015', '1306', '1512'],
  ['1510', '8009', '1004', '1414'],
  ['1514', '1515', '1512', '1507'],
  ['1513', '1504', '1508', '1512'],
  ['1513', '1511', '1509', '1512'],
]
const cones: Record<string, string> = {
  '1501': '23053',
  '1502': '23054',
  '1503': '23055',
  '1504': '23056',
  '1505': '23058',
  '1506': '23057',
  '1507': '23059',
  '1508': '23061',
  '1509': '23062',
  '1510': '23060',
  '1511': '23065',
  '1512': '23063',
  '1513': '23064',
  '1514': '23066',
  '1515': '23067',
  '8009': '24006',
}
const cavern: Record<string, string> = {
  '1507': '132',
  '1508': '131',
  '1510': '131',
  '1509': '134',
  '1514': '134',
  '1515': '134',
  '1511': '133',
  '8009': '133',
  '1502': '130',
  '1506': '130',
}
function member(id: string, slot: number, sample: number, star: number): Member {
  const set = cavern[id] ?? '129'
  return {
    ...template(id),
    mode: 'gear',
    cone: cones[id] ?? '',
    set1: set,
    set2: set,
    planar: String(325 + ((slot + sample) % 6)),
    rank: ((slot + sample) % 5) + 1,
    hp: 3000,
    spd: 33,
    def: 1000,
    crit: 50,
    cd: 108,
    bonus: 0,
    atk: 1500,
    atkPct: 34,
    err: 0,
    heal: 0,
    start: 50,
    eidolon: star,
  }
}
const summary = { checks: 0, roles: 0, events: 0, largest: 0, items: 0, withShow: 0 }
const covered = new Set<string>()
for (const ids of parties)
  for (const n of [1, 3, 5])
    for (let star = 0; star <= 6; star++) {
      const sample = summary.checks
      const members = ids.map((id, j) => member(id, j, sample, star))
      const foe = {
        hp: 1e7,
        toughness: 520,
        rawDamage: 900,
        weaknesses: ['量子', '物理', '火', '风', '虚数', '雷', '冰'],
      }
      const c = configSchema.parse({
        ...defaultConfig(),
        team: members,
        sp: pointLimit(members),
        cycles: 3,
        strategy: 'auto',
        samples: 1,
        encounter: {
          ...defaultEncounter(),
          ...foe,
          ...(n > 1 ? { enemies: Array.from({ length: n }, () => ({ ...foe, spd: 130 })) } : {}),
        },
      })
      const team = c.team.map(resolve),
        policy = candidates(team, false)[0]
      for (const u of team)
        if (u.c.release.startsWith('4.')) {
          covered.add(u.id)
          assert.equal(u.passive, u.cone, '命途不符 ' + u.id)
        }
      const r = run(c, team, policy, sample, true),
        q = run(c, team, policy, sample, false)
      const label = '样本 ' + sample + ' 队伍 ' + ids.join('/') + ' 星魂 ' + star + ' 敌人数 ' + n
      assert.deepEqual({ ...r, events: [], timeline: [] }, q, label + ' 纯推演不一致')
      const amount = r.events.reduce((v, e) => v + e.damage, 0)
      assert.ok(Math.abs(r.total - amount) < 1e-4, label + ' 事件伤害不守恒')
      for (const event of r.events) {
        assert.ok(
          Number.isFinite(event.av + event.energy + event.sp + event.damage),
          label + ' 数值异常',
        )
        assert.ok(event.sp >= 0 && event.sp <= pointLimit(team), label + ' 战技点超限')
      }
      summary.checks++
      summary.events += r.events.length
      summary.largest = Math.max(summary.largest, r.events.length)
      summary.items += r.timeline.reduce(
        (s, t) => s + t.stages.filter((v) => v.label === '装备触发').length,
        0,
      )
      if (r.timeline.some((t) => t.stages.some((v) => v.label === '阿哈时刻'))) summary.withShow++
    }
assert.deepEqual(
  Array.from(covered).sort(),
  chars
    .filter((u) => u.release.startsWith('4.'))
    .map((u) => u.id)
    .sort(),
)
summary.roles = covered.size
assert.ok(summary.items > 0 && summary.withShow > 0)
console.log(JSON.stringify(summary, null, 2))
