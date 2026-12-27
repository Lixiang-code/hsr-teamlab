// 2.0 公共录像见 docs/field-luna.md。对照只做指定偏差分离，未回退后续全部技能。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { querySchema, resolve, type Config } from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
const file = new URL('../examples/field-luna.json', import.meta.url)
const { config } = querySchema.parse(JSON.parse(readFileSync(file, 'utf8')))
const opening = [9840, 5506, 9840]
const total = 25187
const observed: [number, string, string, number][] = [
  [12, '停云', '终结技', 7],
  [16, '停云', '战技', 6],
  [18, '花火', '战技', 5],
  [21, '丹恒·饮月', '三阶强化普攻', 3],
  [25, '丹恒·饮月', '终结技', 3],
  [28, '丹恒·饮月', '三阶强化普攻', 3],
  [29, '藿藿', '普攻', 4],
]
function replay(c: Config, sample = 0) {
  const team = c.team.map(resolve),
    p = candidates(team, false)[0]
  const r = run(c, team, p, sample, true)
  assert.deepEqual({ ...r, events: [], timeline: [] }, run(c, team, p, sample, false))
  return r.events
}
function actions(c: Config) {
  const decisions = replay(c)
    .filter((e) => e.decision)
    .slice(0, observed.length)
  const data = observed.map(([seconds, name, action, sp], k) => {
    const other = decisions[k]
    return {
      seconds,
      observed: [name, action, sp],
      model: [other.name, other.action, other.sp],
      av: other.av,
      match: name === other.name && action === other.action && sp === other.sp,
    }
  })
  const wrong = data.findIndex((x) => !x.match)
  return { prefix: wrong === -1 ? data.length : wrong, data }
}
const [dan, , sparkle] = config.team.map(resolve)
assert.deepEqual(
  config.team.map((m) => Math.round(resolve(m).spd)),
  [112, 151, 161, 171],
)
assert.equal(config.encounter!.techniques!.filter((x) => x === '1202').length, 2)
// 收集同一策略、同一行动条件的三暴结果。0 号样本随机只暴击两个位置，因此不与录像三暴直接混算。
function triple(c: Config) {
  const events = replay(c, 2).filter((e) => e.action === '秘技先攻')
  assert.equal(events.length, 3)
  assert.ok(events.every((e) => e.crits === 1 && e.hits === 1 && e.frame?.breakDamage === 0))
  return events.map((e) => e.damage)
}
const priorAttack = structuredClone(config)
priorAttack.team[0].atk -= dan.baseAtk * 0.3
const priorEnergy = structuredClone(config)
priorEnergy.team[2].start = 50 - (20 / sparkle.cap) * 100
const estimate = triple(priorAttack)
// 历史对照的起蛰分支关闭时，三人的秘技暴伤均为 212.6% 面板 + 20% 双龙骨。
const oldCrit = 1 + (dan.cd + 20) / 100
const noTrace = estimate.map((n, i) => (i === 1 ? n : (n * oldCrit) / (oldCrit + 0.24)))
function delta(values: number[]) {
  const sum = values.reduce((acc, n) => acc + n, 0)
  return {
    values,
    delta: values.map((n, i) => n - opening[i]),
    sum,
    deltaTotal: sum - total,
    deltaTotalPct: (sum / total - 1) * 100,
  }
}
const current = actions(config),
  isolated = actions(priorEnergy)
console.log(
  JSON.stringify(
    {
      source: 'https://www.bilibili.com/video/BV1FC411s7Hp/',
      observed: {
        opening,
        total,
        firstBlastRunning: [18228, 37580, 58058, 70926, 103527, 184916],
        ultimate: 138273,
        secondBlast: 157171,
      },
      matchedCritSample: 2,
      currentAttack: delta(triple(config)),
      priorAttackNoTrace: delta(noTrace),
      priorAttack: delta(estimate),
      current,
      minus20Energy: isolated,
    },
    null,
    2,
  ),
)
