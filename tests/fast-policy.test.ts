import assert from 'node:assert/strict'
import { test } from 'node:test'
import { totalHealth } from '../src/engine/encounter'
import { lineups } from '../src/engine/lineups'
import { resolve, template } from '../src/engine/model'
import { run, optimize } from '../src/engine/rotation'
import { battleLimit } from '../src/engine/stages'
import { candidates, trainingCandidates, type Policy } from '../src/engine/strategy'
import { buildParty } from '../src/engine/teamBench'

// 下标为各原候选所属的首个等价策略。最后一项为独立的拟合自动基线。
const fixtures = [
  ['rappa-hmc', [0, 0, 2, 3, 4]],
  ['herta-anaxa', [0, 0, 2, 3, 4, 4, 6, 7, 8]],
  ['wolf-tide', [0, 0, 0, 0, 4, 4, 4, 4, 8]],
] as const
for (const [key, representatives] of fixtures)
  test('智能训练逐条比较全量候选与合并结果 · ' + key, () => {
    const cfg = {
      ...buildParty(
        lineups.find((l) => l.id === key)!,
        'rating-moc',
        '高',
      ),
      strategy: 'smart' as const,
    }
    const team = cfg.team.map(resolve)
    const options: Policy[] = [
      ...candidates(team, true),
      { ...candidates(team, false)[0], autoBase: true },
    ]
    const original = structuredClone(options)
    const selected = trainingCandidates(team, options, true)
    assert.deepEqual(
      selected.map((x) => options.indexOf(x)),
      [...new Set(representatives)],
    )
    assert.deepEqual(options, original)
    assert.strictEqual(trainingCandidates(team, options, false), options)
    const health = cfg.encounter!.waves!.flat().reduce((n, x) => n + totalHealth(x), 0)
    const scores = options.map(() => 0)
    for (let j = 0; j < 12; j++) {
      // 与原实现一样逐候选、逐编号累计。只把各候选的执行顺序交错，便于即时对账。
      const results = options.map((o) => run(cfg, team, o, 100000 + j))
      for (const [i, r] of results.entries()) {
        const representative = representatives[i]
        if (i !== representative)
          assert.deepEqual(r, results[representative], key + ' 策略 ' + i + ' 样本 ' + j)
        const combat = r.combat!
        scores[i] +=
          Number(combat.clearAV !== null) * 1024 +
          Number(combat.alive) * 32 +
          r.total / health +
          (combat.clearAV === null ? 0 : 1 - combat.clearAV / battleLimit(cfg))
      }
    }
    const best = scores.indexOf(Math.max(...scores))
    const actual = optimize(cfg, team)
    assert.deepEqual(actual, {
      ...options[best],
      count: options.length,
      autoBase: !!options[best].autoBase,
    })
    const initial = options.map((o) => run(cfg, team, o, 0, true))
    for (const [i, root] of representatives.entries())
      if (i !== root) assert.deepEqual(initial[i], initial[root], key + ' 首条事件 ' + i)
    assert.deepEqual(run(cfg, team, actual, 0, true), initial[best])
  })

test('保留有实际影响的副输出、留点与拉条维度，固定靶及早期队伍沿用全量候选', () => {
  const teamOf = (...ids: string[]) => ids.map((id) => resolve(template(id)))
  for (const team of [
    teamOf('1201', '1213', '1101', '1202'),
    teamOf('1308', '1312', '1218', '1304'),
    teamOf('1506', '1213', '1201', '1101'),
  ]) {
    const all = candidates(team, true)
    assert.deepEqual(trainingCandidates(team, all, true), all)
  }
  const bronya = teamOf('1506', '1101', '8009', '1503')
  const all = candidates(bronya, true)
  const pruned = trainingCandidates(bronya, all, true)
  assert.deepEqual(
    pruned.map((o) => [o.reserve, o.savePull]),
    [
      [0, false],
      [0, true],
      [1, false],
      [1, true],
      [2, false],
      [2, true],
    ],
  )
  assert.deepEqual(trainingCandidates(bronya, all, false), all)
  const archer = teamOf('1401', '1015', '1403', '1409')
  const classes = trainingCandidates(archer, candidates(archer, true), true)
  assert.deepEqual(
    classes.map((o) => [o.carry, o.reserve]),
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [1, 2],
    ],
  )
})
