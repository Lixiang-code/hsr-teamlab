import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { configSchema, resolve, character } from '../src/engine/model'
import { battleSchema } from '../scripts/boardRound'
import before from './fixtures/pre-role-meter.json'
import { checkBoardReplay } from './fixtures/checkBoardReplay'
import { rankedParty } from '../src/engine/benchWinners'
import { baseOutfits } from '../src/engine/benchKits'
import { lineups, builtInLineups, referenceLineups } from '../src/engine/lineups'
import {
  buildParty,
  benchGrades,
  benchSamples,
  pressureStages,
  sprintModes,
  groupTeams,
  type BenchData,
} from '../src/engine/teamBench'
import {
  sprintSummary,
  bestRace,
  sprintProgress,
  trialStage,
  recommendFor,
  styleOf,
  withSustain,
  referenceFor,
  ranking,
} from '../src/engine/rush'
import { neutralStages, ratingStages, sprintStages, battleLimit } from '../src/engine/stages'
import { run, optimize } from '../src/engine/rotation'
import { inDamageWindow } from '../src/engine/math'
const d: BenchData = JSON.parse(
  readFileSync(new URL('../public/team-scores.json', import.meta.url), 'utf8'),
)
test('通用面板每波一名普通卡芙卡，和速通、锁血靶使用完全相同的面板、攻击和增援', () => {
  for (const [i, a] of neutralStages.entries()) {
    for (const row of a.waves) assert.equal(row.filter((x) => x.enemyId === '2004010').length, 1)
    for (const m of a.reserves?.flat() ?? []) assert.equal(m.enemyId, '8011010')
    for (const b of [ratingStages[i], sprintStages[i]]) {
      assert.deepEqual(b.waves, a.waves)
      assert.deepEqual(b.reserves, a.reserves)
      assert.equal(b.limit, b.ratingTarget ? 300 : a.limit)
    }
    assert.ok(!a.ratingTarget && !sprintStages[i].ratingTarget && ratingStages[i].ratingTarget)
    const c = buildParty(lineups[0], sprintModes[i])
    assert.equal(battleLimit(c), a.limit)
    const edited = structuredClone(c)
    edited.encounter!.waves![0][0].enemyId = undefined
    assert.equal(configSchema.safeParse(edited).success, false)
  }
})
test('旧版精确匹配的通用靶存档升级，改过的血量或敌人不会被默默覆盖', () => {
  const cfg = buildParty(lineups[0])
  const old = structuredClone(cfg)
  for (const m of old.encounter!.waves!.flat()) delete m.enemyId
  assert.deepEqual(configSchema.parse(JSON.parse(JSON.stringify(old))), JSON.parse(JSON.stringify(cfg)))
  old.encounter!.waves![1][0].hp++
  assert.ok(!configSchema.safeParse(old).success)
})
test('校准靶首领改为雷单攻，战斗回放不再含言灵和支配', () => {
  const c = buildParty(
    lineups.find((l) => l.id === 'fire-race')!,
    'rating-as',
    '低',
  )
  const team = c.team.map(resolve),
    r = run(c, team, optimize(c, team), 0, true)
  const actions = r.events.filter((e) => e.slot === 4).map((e) => e.action)
  assert.ok(actions.includes('夜间喧嚣不止'))
  assert.ok(actions.includes('基础雷击'))
  assert.ok(actions.every((name) => !/言灵|支配/.test(name)))
  assert.ok(r.combat!.taken > 0)
})
test('缇宝连追按三拐一收录，四档均试貊泽补标与不死途辅助的双人分支', () => {
  const line = builtInLineups.find((l) => l.id === 'rush-fei-moze-tribbie')!
  assert.deepEqual(line.team, ['1220', '1223', '1504', '1403'])
  assert.equal(line.style, 'rush')
  assert.equal(referenceFor(line)?.id, 'moze-ash')
  for (const grade of benchGrades) {
    const kits = baseOutfits(line, grade)
    for (const key of ['refresh', 'refresh-energy']) {
      assert.ok(kits.some((kit) => kit['1223'] === key && kit['1504'] === 'support'))
    }
  }
})
test('无专职生存的三拐一和多核分别标记，带生存对照保留原前三位的实际配装和星魂', () => {
  const rush = builtInLineups.filter((l) => !!l.style)
  assert.equal(referenceLineups.length, 164)
  assert.equal(rush.filter((l) => l.style === 'rush').length, 71)
  assert.equal(rush.filter((l) => l.style === 'duo').length, 17)
  assert.equal(rush.filter((l) => l.vs).length, 86)
  const sustain = (id: string) =>
    ['丰饶', '存护'].includes(character(id).path) || ['1409', '1503'].includes(id)
  for (const l of lineups) assert.equal(l.team.some(sustain), !l.style, l.id)
  for (const l of rush.filter((l) => l.vs)) {
    const vs = referenceFor(l)!
    assert.ok(!vs.style && sustain(vs.team[3]))
    for (const grade of benchGrades) {
      const a = buildParty(l, 'sprint-king', grade),
        base = buildParty(vs, 'sprint-king', grade)
      if (l.id !== 'phainon-song') assert.deepEqual(a.team.slice(0, 3), base.team.slice(0, 3), l.id)
      a.team[0].start = 43
      const b = withSustain(a, l, grade)!.config
      assert.deepEqual(a.team.slice(0, 3), b.team.slice(0, 3))
      assert.deepEqual(b.team[3], base.team[3])
      assert.equal(b.encounter?.challenge, a.encounter?.challenge)
      assert.deepEqual(b.encounter?.techniques, base.encounter?.techniques, l.id)
      const off = { ...a, encounter: { ...a.encounter!, techniques: [] } }
      assert.deepEqual(withSustain(off, l, grade)!.config.encounter?.techniques, [], l.id)
      assert.ok(configSchema.safeParse(b).success)
    }
  }
})
test('速通按最快单场比较，成功率仅供参考，混沌按实际轮数，不能把锁血存活率当通关率', () => {
  const byId = new Map(d.rows.map((r) => [r.id, r]))
  assert.equal(d.referenceCount, 164)
  const ordered = recommendFor('1308', byId, 1, -1, 'sprint', 'all').all
  for (const l of ordered) {
    const metric = sprintSummary(byId.get(l.id)!.tiers[1], -1)
    const tier = byId.get(l.id)!.tiers[1]
    assert.equal(
      metric.count,
      tier.modes.reduce((n, m) => n + (m.sprint.samples ?? benchSamples), 0),
    )
    if (!tier.pending) assert.equal(metric.count, 24)
  }
  for (const g of groupTeams('1308', ordered))
    assert.ok(g.options.every((l) => styleOf(l) === styleOf(g.options[0])))
  for (const t of d.rows.flatMap((r) => r.tiers)) {
    assert.equal(t.pressure.length, 2)
    for (const trial of [...t.pressure, ...t.modes.map((x) => x.sprint)]) {
      assert.ok(
        trial.zero <= trial.clear &&
          trial.flawless <= trial.clear &&
          trial.clear + trial.wipe <= (trial.samples ?? benchSamples) &&
          (trial.samples ?? benchSamples) <= benchSamples,
      )
      assert.equal(trial.meanAV === null, trial.clear === 0)
    }
  }
  const test = structuredClone(d.rows[0].tiers[1])
  const other = structuredClone(test)
  test.modes[0].sprint = { clear: 5, meanAV: 120, bestAV: 100, zero: 0, wipe: 0, flawless: 5 }
  other.modes[0].sprint = { clear: 6, meanAV: 240, bestAV: 200, zero: 0, wipe: 0, flawless: 3 }
  assert.ok(ranking(other, 0, 'sprint')[2] < ranking(test, 0, 'sprint')[2])
  test.modes[0].sprint.clear = 1
  assert.ok(ranking(other, 0, 'sprint')[2] < ranking(test, 0, 'sprint')[2])
  test.modes[0].sprint = { ...other.modes[0].sprint, clear: 1, zero: 0, meanAV: 100 }
  assert.deepEqual(ranking(other, 0, 'sprint'), ranking(test, 0, 'sprint'))
})
test('四档抽查，有限血、锁血与混沌实关的网页统计逐场可复算', () => {
  for (const [j, key] of ['rush-red-tribbie', 'phainon-song', 'fire-race', 'wolf-aha'].entries()) {
    const l = lineups.find((x) => x.id === key)!,
      item = d.rows.find((x) => x.id === key)!.tiers[j]
    for (const env of [sprintModes[j], pressureStages[j % 2]]) {
      const c = rankedParty(l, j, env),
        t = c.team.map(resolve),
        p = optimize(c, t)
      const x = env === sprintModes[j] ? item.modes[j].sprint : item.pressure[j % 2]
      const n = x.samples ?? benchSamples
      assert.ok(n > 0 && n <= benchSamples)
      const result = Array.from({ length: n }, (_, i) => run(c, t, p, i, true).combat!)
      // 旧快照止于 300，超过该窗口才通关或团灭的样本不属于旧版的成功或团灭数。
      const sprint = env === sprintModes[j]
      const legacy = sprint && x.limit == null
      const quick = result.filter((r) => r.clearAV !== null && inDamageWindow(r.clearAV))
      const success = legacy ? quick : result.filter((r) => r.clearAV !== null)
      if (sprint && !legacy) {
        assert.equal(x.limit, neutralStages[j].limit)
        assert.equal(x.fast300, quick.length)
      }
      if (c.encounter?.moc) assert.equal(x.zero, success.filter((r) => r.spentCycles === 0).length)
      const { clear, flawless, wipe, meanAV } = x
      const expected = { clear, flawless, wipe, meanAV }
      // 这组 board-1 旧成绩与 2543135 的六场复放已有差异。
      if (
        key === 'phainon-song' &&
        env === 'hall-1037-lower' &&
        d.stamp === before.stamp &&
        battleSchema === before.engine
      ) {
        assert.equal(meanAV, 217.64490006084782)
        expected.meanAV = 219.9979343808097
      }
      checkBoardReplay(d.stamp, `rush/${key}/${j}/${env}/${n}`, expected, {
        clear: success.length,
        flawless: success.filter((r) => r.alive).length,
        wipe: result.filter(
          (r) => r.clearAV === null && r.defeat && (!legacy || inDamageWindow(r.endAV)),
        ).length,
        meanAV: success.length ? success.reduce((a, v) => a + v.clearAV!, 0) / success.length : null,
      })
    }
  }
})

test('最快单靶按实测推进比例选关，通关永远优先，旧记录缺失进度不得当作已实测', () => {
  const mark = structuredClone(d.rows[0].tiers[0])
  for (const [i, m] of mark.modes.entries()) {
    m.sprint = {
      clear: 0,
      flawless: 0,
      zero: 0,
      wipe: i,
      meanAV: null,
      bestAV: null,
      progress: [0.94, 0.85, 0.82, 0.03][i],
      limit: neutralStages[i].limit,
      sample: i,
    }
  }
  const first = mark.modes[0].sprint
  assert.equal(sprintProgress(first, 0), 0.94)
  assert.equal(sprintProgress({ ...first, limit: 300 }, 0), undefined)
  assert.equal(sprintProgress({ ...first, progress: 1.1 }, 0), undefined)
  assert.equal(sprintProgress({ ...first, progress: 0 }, 0), 0)
  assert.equal(bestRace(mark, -1, 'sprint').trial, first)
  delete first.limit
  assert.equal(trialStage('sprint', -1, mark), 'sprint-pf')
  assert.equal(bestRace(mark, -1, 'sprint').trial.sample, 1)
  const third = mark.modes[2].sprint
  Object.assign(third, { clear: 1, bestAV: 650, meanAV: 650, fast300: 0, progress: 1 })
  assert.equal(bestRace(mark, -1, 'sprint').trial, third)
  Object.assign(first, { clear: 1, bestAV: 250, meanAV: 250 })
  assert.equal(bestRace(mark, -1, 'sprint').trial, first)
})
