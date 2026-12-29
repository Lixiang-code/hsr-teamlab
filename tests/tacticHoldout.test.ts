import assert from 'node:assert/strict'
import test from 'node:test'
import { orderBest, orderPriority } from '../scripts/boardOrder'
import { pilotCount, type Shot } from '../scripts/boardRound'
import { solveTactics } from '../scripts/boardTactic'
import { lineupById } from '../src/engine/lineups'
import { configSchema, resolve, type Member } from '../src/engine/model'
import { createRelicSession } from '../src/engine/relicFarm'
import { planFor } from '../src/engine/relicPlans'
import { budgetOf, relicKit, type Mains } from '../src/engine/relics'
import { optimize, run } from '../src/engine/rotation'
import { benchSamples, prepareParty } from '../src/engine/teamBench'

// 只提供战前配置。四人的速度、入场生命、套装和星魂光锥来自实测，
// 饮月暴伤衣、充能绳、关卡增益及其他面板沿用实验假设。参见 docs/segments4.md。
function holdout() {
  const line = lineupById.get('rush-luna-tribbie')!
  const roles = {
    '#1213': '2',
    '#1306': '0',
    '#1512': '0',
    '#1403': '0',
    '!1213': '23015',
    '!1512': '23063',
  }
  const c = prepareParty({ ...line, roles }, '中')('as-3023-4-3', '3111093')
  const team = c.team
  // 先按 8 金分配建立遗器档位，再按实测把晴歌调为一魂。9 金输入仅用于隔离验证。
  team[2].eidolon = 1
  for (const i of [1, 3]) Object.assign(team[i], { cone: '21018', rank: 5 })
  const relics = createRelicSession()
  function equip(m: Member, mains: Mains) {
    const grade = m.relicFit!.grade
    const packed = relics(mains, planFor(m.id, m.relicRole, grade).weights, budgetOf(grade)!)
    return relicKit(m, grade, mains, undefined, packed).member
  }
  team[0] = equip({ ...team[0], relicRole: 'active' }, ['cd', 'spd', 'hpPct', 'err'])
  team[2] = equip(team[2], ['hpPct', 'spd', 'hpPct', 'hpPct'])
  const mains: Mains = [...team[3].relicFit!.mains]
  mains[1] = 'spd'
  team[3] = equip({ ...team[3], relicRole: 'eagle' }, mains)
  const speed = [143, 165, 154, 155]
  const health = [3954, 4605, 9562, 5597]
  for (const [i, m] of team.entries()) {
    m.set1 = m.set2 = ['134', '121', '127', '110'][i]
    m.planar = ['324', '317', '323', '317'][i]
    m.spd += speed[i] - resolve(m).spd
    // 星启三级助阵在战斗内增加 600 生命。先还原静态面板，回放时仍由引擎施加。
    const u = resolve(m)
    m.hpPct += ((health[i] - 600 - u.hp) * 100) / u.baseHp
  }
  return configSchema.parse(c)
}

test('星启第三队留出验证，固定输入盲搜后用同一套操作逐场回放', (t) => {
  const c = holdout()
  const units = c.team.map(resolve)
  assert.equal(c.seed, 2026)
  assert.equal(c.strategy, 'auto')
  assert.equal(c.tactic, undefined)
  assert.deepEqual(
    units.map((u) => u.id),
    ['1213', '1306', '1512', '1403'],
  )
  assert.deepEqual(
    units.map((u) => Math.round(u.spd)),
    [143, 165, 154, 155],
  )
  assert.deepEqual(
    units.map((u) => Math.round(u.hp + 600)),
    [3954, 4605, 9562, 5597],
  )
  assert.equal(units[2].err, 100)
  // 与正式计划一样，基线由第一至第六场的自动结果决定，不预选某个编号。
  const stage = c.encounter!.challenge!
  const samples = Array.from({ length: benchSamples }, (_, i) => i)
  const policy = optimize(c, units)
  const baseline = samples.map((sample): Shot => {
    const r = run(c, units, policy, sample)
    const f = r.combat!
    return {
      sample,
      score: f.stageScore ?? null,
      bestAV: f.clearAV,
      bestTurn: null,
      damage300: r.damage300,
      intact: f.alive,
      wipe: f.defeat,
      kills: f.kills,
    }
  })
  const base = orderBest(stage, baseline)
  const original = base.score!
  const result = solveTactics(c, units, base.sample, orderPriority(stage, base))
  const { runs, probes, winner } = result
  assert.ok(runs > 0 && runs <= 12)
  assert.ok(probes && probes.length > 0 && probes.length <= 3)
  assert.equal(c.tactic, undefined)

  const auto = baseline.map((s) => s.score)
  t.diagnostic(
    JSON.stringify({ runs, auto, best: original, sample: base.sample + 1, improved: !!winner }),
  )

  // 搜索返回后才独立回放所有候选。审计不计入求解预算，也不回流给求解器。
  let auditedBest = original
  let pickedBest = original
  let matched = 0
  for (const { tactic, shots } of probes) {
    assert.deepEqual(
      shots.map((s) => s.sample),
      samples.slice(0, pilotCount),
    )
    const picked = !!winner && JSON.stringify(tactic) === JSON.stringify(winner.tactic)
    const replay = configSchema.parse(JSON.parse(JSON.stringify({ ...c, tactic })))
    assert.deepEqual(replay.tactic, JSON.parse(JSON.stringify(tactic)))
    const party = replay.team.map(resolve)
    const plan = optimize(replay, party)
    const scores = samples.map((i) => {
      const r = run(replay, party, plan, i, true, false)
      const f = r.combat!
      assert.equal(f.survivalDebt, undefined)
      for (const s of [shots.find((x) => x.sample === i), picked ? winner?.shots[i] : undefined]) {
        if (!s) continue
        assert.equal(s.survivalDebt, undefined)
        assert.equal(f.stageScore, s.score)
        assert.equal(f.clearAV, s.bestAV)
        assert.equal(f.alive, s.intact)
        assert.equal(r.damage300, s.damage300)
      }
      return [i + 1, f.stageScore!, f.clearAV] as const
    })
    const best = Math.max(...scores.map(([, score]) => score))
    if (picked) {
      pickedBest = best
      matched++
    }
    auditedBest = Math.max(auditedBest, best)
    const pilot = shots.map((s) => s.sample + 1)
    t.diagnostic(JSON.stringify({ tactic, pilot, picked, scores, best }))
  }
  const auditRuns = samples.length * probes.length
  t.diagnostic(JSON.stringify({ auditRuns, pickedBest, auditedBest, missed: auditedBest - pickedBest }))
  assert.ok(winner)
  assert.equal(matched, 1)
  assert.deepEqual(
    winner.shots.map((s) => s.sample),
    samples,
  )
  assert.ok(pickedBest >= 3600)
  assert.equal(auditedBest - pickedBest, 0)
})
