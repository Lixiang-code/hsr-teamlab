import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  configSchema,
  resolve,
  template,
  defaultConfig,
  defaultEncounter,
  querySchema,
  type Config,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

function play(input: Config, sample = 0) {
  const c = configSchema.parse(input)
  const team = c.team.map(resolve)
  return run(c, team, candidates(team, false)[0], sample, true).events
}
// https://www.bilibili.com/video/BV1FC411s7Hp/?t=11.7
// 比例中攻击、增伤、等级和防御抵消。金人 40% 虚数抗性；两个弱点敌人各自享受 24% 额外暴伤。
test('难舍梦乡十二上，饮月秘技三暴的弱点与非弱点伤害比例符合画面取整区间', () => {
  const c = querySchema.parse(
    JSON.parse(readFileSync(new URL('../examples/field-luna.json', import.meta.url), 'utf8')),
  ).config
  const hits = play(c, 2).filter((e) => e.action === '秘技先攻')
  assert.deepEqual(
    hits.map((e) => e.crits),
    [1, 1, 1],
  )
  assert.equal(hits[0].damage, hits[2].damage)
  const ratio = hits[1].damage / hits[0].damage
  assert.ok(ratio >= 5506 / 9841 && ratio < 5507 / 9840)
  assert.ok(Math.abs(ratio - (0.6 * 3.326) / 3.566) < 1e-7)
})
test('饮月三阶普攻与终结技逐目标取虚数弱点，不将主敌起蛰暴伤复制给邻位', () => {
  const enemy = { hp: 5000000, toughness: 500, rawDamage: 0, spd: 1 }
  for (const ult of [false, true])
    for (const middle of [false, true]) {
      const c = configSchema.parse({
        ...defaultConfig(),
        samples: 1,
        strategy: 'auto',
        cycles: 1,
        enemySpd: 1,
        team: [
          { ...template('1213', 150), start: ult ? 100 : 0, crit: 100, cd: 150, cone: '' },
          ...['1110', '1105', '1211'].map((id) => ({ ...template(id, 1), start: 0 })),
        ],
        encounter: {
          ...defaultEncounter(),
          priority: 'center',
          enemies: [!middle, middle, !middle].map((weak) => ({
            ...enemy,
            weaknesses: weak ? ['虚数'] : [],
          })),
        },
      })
      const first = play(c)[0]
      assert.equal(first.action, ult ? '终结技' : '三阶强化普攻')
      const h = first.segments!,
        main = h.filter((s) => s.target === 2)
      for (const t of [1, 3]) {
        const side = h.filter((s) => s.target === t)
        assert.ok(side.length > 0)
        for (const [i, s] of side.entries())
          assert.equal(s.critBonus - main[i + (ult ? 0 : 3)].critBonus, middle ? -24 : 24)
      }
    }
})
