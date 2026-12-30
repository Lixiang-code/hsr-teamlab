// 只从一次已发布的批次取数，不读私有战斗日志，不用合跑结果充当回放。
// 默认按原始编号完整重放正式赢家和已上榜的分支。--quick 按节点与档位抽查，
// --check-only 只核对结构。分片命令须全部通过且 revision 一致才能切换。
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { sameOutfit, teamOutfits } from '../src/engine/benchKits'
import {
  fitStages,
  installIndexes,
  kitIndex,
  rankedParty,
  rankedWarehouse,
  validateOrderPlans,
  type BenchIndex,
  type SeasonIndex,
} from '../src/engine/benchWinners'
import { kingRounds } from '../src/engine/challengeKing'
import { lineups, type Lineup } from '../src/engine/lineups'
import { highBudgetRule, type BoardManifest } from '../src/engine/liveBoard'
import { resolve, version, type Config } from '../src/engine/model'
import { RoleMeter } from '../src/engine/roleMeter'
import { optimize, run } from '../src/engine/rotation'
import { isRetired, lifeKey } from '../src/engine/seasonLife'
import { seasonOrder, type SeasonRow, type SeasonSnapshot } from '../src/engine/seasonRanking'
import { publishedTargets, seasonChoices, type SeasonTarget } from '../src/engine/seasonTargets'
import { stageSetup } from '../src/engine/stageSetup'
import { tacticMatches, tacticSchema } from '../src/engine/tactic'
import { outfitStars } from '../src/engine/teamBudget'
import {
  benchGrades,
  benchModes,
  benchSamples,
  benchSeed,
  buildParty,
  pressureStages,
  scoreTeams,
  sprintModes,
  type BenchData,
  type RoleStat,
  type TierMark,
} from '../src/engine/teamBench'
import { outputStats, race, sprintTrial, trialSeries } from './boardAggregate'
import { sprintMetrics, type Shot } from './boardRound'
import { readRuleSnapshot } from './boardRuleScope'

const stages = [...benchModes, ...sprintModes] as string[]
const top = benchGrades.indexOf('极高')
const high = benchGrades.indexOf('高')

export function checkRelease(m: BoardManifest) {
  assert.match(m.revision, /^\d{13}-[0-9a-f]{8}$/)
  assert.equal(m.active, true)
  assert.equal(m.version, version)
  assert.equal(m.budgetRule, highBudgetRule)
  assert.equal(m.state, 'done')
  assert.equal(m.errors, 0)
  assert.ok(!m.budget && m.total > 0 && m.completed === m.total, '正式任务尚未完成')
  assert.ok(m.expected > 0 && m.covered === m.expected, '名册覆盖不完整')
  assert.equal(m.tacticMismatch ?? 0, 0, '操作优化发现基准不一致')
  assert.equal(m.warehouseStale ?? 0, 0, '仓库技发现基准不一致')
}

// 对照客户端实际载入的配置。每次独立跑一个目标，避免速通与输出合跑的窗口错误漏检。
export function replay(c: Config, stage: string, count = benchSamples) {
  assert.equal(c.seed, benchSeed)
  if (c.tactic) assert.ok(tacticMatches(tacticSchema.parse(c.tactic), c))
  const units = c.team.map(resolve)
  const plan = optimize(c, units)
  return Array.from({ length: count }, (_, sample): Shot => {
    const meter = stages.includes(stage) ? new RoleMeter() : undefined
    const r = run(c, units, plan, sample, false, false, undefined, undefined, meter)
    const f = r.combat!
    const bestAV = f.clearAV
    const bestTurn =
      bestAV === null
        ? null
        : c.encounter?.moc
          ? f.spentCycles
          : stage.startsWith('king-') || stage.startsWith('peak-')
            ? kingRounds(bestAV)
            : null
    return {
      sample,
      bestAV,
      bestTurn,
      score: f.stageScore ?? null,
      damage300: r.damage300,
      wipe: f.defeat,
      intact: f.alive,
      kills: f.kills,
      role: meter?.sample(r),
      ...(sprintModes.some((id) => id === stage) ? sprintMetrics(stage, r.total, bestAV) : {}),
    }
  })
}

function checkRole(stat: RoleStat, shots: Shot[], fastest: number | undefined) {
  // 速通达成时取最快那一场，完全未过时与输出榜一样取六场均值。
  const sample = fastest === undefined ? shots : [shots[fastest]]
  const mean = (i: number) => sample.reduce((a, s) => a + s.role![i]!, 0) / sample.length
  assert.equal(!!stat.best, fastest !== undefined)
  assert.equal(stat.samples, sample.length)
  assert.deepEqual(stat.damage, [0, 1, 2, 3].map(mean))
  assert.deepEqual(stat.protect, [4, 5, 6, 7].map(mean))
  assert.equal(stat.total, mean(8))
}

export function checkBench(mark: TierMark, j: number, shots: Shot[]) {
  assert.equal(shots.length, benchSamples)
  const { front, low, high, kills, alive, sprint } = mark.modes[j % benchModes.length]
  if (j < benchModes.length) assert.deepEqual({ front, low, high, kills, alive }, outputStats(shots))
  else assert.deepEqual(sprint, sprintTrial(shots))
  const fastest = j >= benchModes.length && sprint.bestAV !== null ? sprint.sample : undefined
  checkRole(mark.roles![j]!, shots, fastest)
}

export function checkSeason(target: SeasonTarget, r: SeasonRow, main: boolean, shots?: Shot[]) {
  const n = r.samples ?? benchSamples
  assert.ok(!r.pending && !r.budgetPending && !r.screened, '实关仍有待测方案')
  assert.ok(!main || (n === benchSamples && (r.tested ?? r.candidates) === r.candidates))
  assert.ok(Number.isSafeInteger(n) && n > 0 && n <= benchSamples)
  assert.ok(r.candidates > 0 && Number.isSafeInteger(r.candidates))
  assert.ok(r.trials && r.trials.length === n, '缺少同号逐场记录')
  assert.deepEqual(r.trials[r.sample]?.slice(0, 3), [r.score, r.bestTurn, r.bestAV])
  const passed = r.trials.filter((t) => t[2] !== null)
  assert.equal(r.clear, passed.length)
  assert.equal(r.zero, passed.filter((t) => t[1] === 0).length)
  assert.equal(r.flawless, passed.filter((t) => t[3] === 1).length)
  if (!shots) return
  assert.equal(shots.length, n)
  assert.deepEqual(r.trials, trialSeries(shots).trials)
  const best = shots.reduce((a, b) => (seasonOrder(target, b, a) < 0 ? b : a))
  assert.equal(r.sample, best.sample)
  assert.equal(r.damage300, best.damage300)
}

export function parseReplayOptions(args: string[]) {
  const { values: v } = parseArgs({
    args,
    options: {
      quick: { type: 'boolean' },
      'check-only': { type: 'boolean' },
      'require-warehouse': { type: 'boolean' },
      shard: { type: 'string' },
      shards: { type: 'string' },
    },
  })
  assert.ok(!(v.quick && v['check-only']), '抽查与仅核对结构不能同时选择')
  assert.equal(v.shard === undefined, v.shards === undefined, '--shard 和 --shards 须同时设置')
  const shard = Number(v.shard ?? 0),
    shards = Number(v.shards ?? 1)
  assert.ok(Number.isSafeInteger(shards) && Number.isSafeInteger(shard) && shard >= 0 && shard < shards)
  const mode = v['check-only'] ? 'structure' : v.quick ? 'quick' : 'full'
  return { shard, shards, mode, requireWarehouse: !!v['require-warehouse'] }
}

export function verify(dir: string, args: string[]) {
  const opt = parseReplayOptions(args)
  const manifest = (): BoardManifest & { rules?: string } =>
    JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
  const m = manifest()
  checkRelease(m)
  if (m.rules || process.env.BOARD_REQUIRE_RULES === '1')
    assert.equal(m.rules, readRuleSnapshot().hash, '回放程序与发布榜单的战斗规则不同')
  function read<T>(path: string): T {
    const data = readFileSync(join(dir, m.revision, path))
    if (m.transfer)
      assert.equal(createHash('sha256').update(data).digest('hex'), m.transfer.files[path], path)
    return JSON.parse(data.toString('utf8'))
  }
  const picks = read<BenchIndex>('benchPicks.json')
  const index = read<SeasonIndex>('seasonPicks.json')
  const board = read<BenchData>('team-scores.json')
  const outfit = read<{
    version: string
    stamp: string
    scores: Record<string, ((number | null)[] | null)[][]>
  }>('outfit-scores.json')
  for (const file of [picks, board, outfit]) {
    assert.equal(file.version, version)
    assert.equal(file.stamp, m.stamp)
  }
  assert.equal(board.seed, benchSeed)
  assert.equal(board.samples, benchSamples)
  installIndexes(picks, index)
  validateOrderPlans(lineups, index)
  const ids = lineups.map((l) => l.id)
  assert.ok(opt.shards <= ids.length)
  assert.equal(new Set(ids).size, ids.length)
  assert.equal(m.expected, ids.length * benchGrades.length)
  assert.deepEqual(index.ids, ids)
  assert.deepEqual(
    board.rows.map((r) => r.id),
    ids,
  )
  const official = new Set(ids)
  assert.deepEqual(new Set(Object.keys(picks.picks)), official)
  assert.deepEqual(new Set(Object.keys(outfit.scores)), official)
  const targets = publishedTargets()
  assert.deepEqual(new Set(Object.keys(index.targets)), new Set(targets.map((t) => t.id)))
  const retired = new Set(
    (index.lifecycle ?? []).filter(isRetired).map((e) => lifeKey(e.id, e.tier, e.mode)),
  )
  const slots = new Map(ids.map((id, i) => [id, i]))
  const scores = scoreTeams(board.rows.map((r) => ({ id: r.id, results: r.tiers.map((t) => t.modes) })))
  assert.deepEqual(board.anchors, scores.anchors)
  assert.equal(board.referenceCount, scores.referenceCount)
  const kits = lineups.map((l) => benchGrades.map((g) => teamOutfits(l, g)))
  assert.equal(
    kits.flat().reduce((sum, list) => sum + list.length, 0),
    picks.builds,
  )
  const results = {
    ...opt,
    revision: m.revision,
    teams: ids.length,
    bench: 0,
    season: 0,
    extra: 0,
    skippedRetired: 0,
    runs: 0,
  }
  function select(i: number, sampleSlot: number) {
    if (opt.mode === 'structure' || i % opt.shards !== opt.shard) return false
    return opt.mode === 'full' || i === sampleSlot
  }
  function shots(c: Config, stage: string, count = benchSamples) {
    results.runs += count
    return replay(c, stage, count)
  }
  // 一组输出/速通同装的原配、变体与主成绩只复算一次，按各自编号核对角色贡献。
  function bench(l: Lineup, i: number, g: number, t: TierMark) {
    const gear = kits[i][g]
    const values = outfit.scores[l.id][g]
    assert.equal(values.length, gear.length)
    assert.equal(t.score, scores.rows[i].tiers[g].score)
    assert.deepEqual(t.marks, scores.rows[i].tiers[g].marks)
    const groups = [{ mark: t, picks: picks.picks[l.id][g] }]
    if (t.variants) groups.push(t.variants.base, t.variants.gold)
    for (const group of groups) {
      assert.ok(!group.mark.pending && !group.mark.screened, '常规榜仍有待测方案')
      assert.equal(group.picks.length, fitStages.length)
      assert.ok(group.picks.every((k) => Number.isSafeInteger(k) && gear[k] && values[k]))
      assert.equal(group.mark.modes.length, benchModes.length)
      assert.equal(group.mark.pressure.length, pressureStages.length)
      assert.equal(group.mark.roles?.length, stages.length)
    }
    for (const [j, stage] of stages.entries()) {
      context = [l.id, g, stage].join('/')
      const simulate = select(i, (j * 17 + g) % ids.length)
      const cache = new Map<number, Shot[]>()
      if (g === top && opt.requireWarehouse)
        assert.ok(rankedWarehouse(l.id, g, stage), '缺少顶配仓库技')
      for (const { mark, picks: keys } of groups) {
        const k = keys[j]
        const mode = mark.modes[j % benchModes.length]
        const sprint = j >= benchModes.length ? mode.sprint : undefined
        assert.equal((sprint ?? mode).samples ?? benchSamples, benchSamples)
        assert.equal(values[k]![j], sprint ? sprint.bestAV : mode.front)
        const role = mark.roles?.[j]
        assert.ok(role, '缺少角色贡献')
        assert.equal(role.samples, sprint && sprint.bestAV !== null ? 1 : benchSamples)
        assert.deepEqual(
          role.kit,
          l.team.map((id) => outfitStars(id, benchGrades[g], gear[k]) + '/' + (gear[k][id] ?? 'main')),
        )
        if (!simulate) continue
        let rows = cache.get(k)
        if (!rows) {
          const config =
            mark === t
              ? rankedParty(l, g, stage)
              : buildParty({ ...l, roles: gear[k] }, stage, benchGrades[g])
          rows = shots(config, stage)
          cache.set(k, rows)
        }
        checkBench(mark, j, rows)
        if (mark === t) results.bench++
        else results.extra++
      }
      // 标尺由高配未调速的第一套装配决定。仓库技只改顶配，不能改变此处的数值。
      if (g === high && j < benchModes.length) {
        const base = t.modes[j].baseFront
        assert.equal(base, values[0]![j])
        if (simulate) {
          const rows =
            cache.get(0) ?? shots(buildParty({ ...l, roles: gear[0] }, stage, benchGrades[g]), stage)
          assert.equal(base, outputStats(rows).front)
        }
      }
    }
  }
  function season(target: SeasonTarget) {
    const stage = target.id
    const data = read<SeasonSnapshot>('season/' + stage + '.json')
    assert.equal(data.version, version)
    assert.equal(data.id, stage)
    assert.ok(data.stamp && data.stamp === index.stamps?.[stage])
    assert.deepEqual(data.replay, index.replays?.[stage])
    assert.ok(!data.replay || (data.replay.complete && data.replay.done === data.replay.total))
    assert.equal(data.samples, benchSamples)
    assert.equal(data.rows.length, benchGrades.length)
    assert.equal(index.targets[stage].length, benchGrades.length)
    const half = pressureStages.findIndex((id) => id === stage)
    for (const [g, bucket] of data.rows.entries()) {
      const live = ids.filter((id) => !retired.has(lifeKey(id, g, target.mode)))
      results.skippedRetired += ids.length - live.length
      assert.deepEqual(
        bucket.map((r) => r.id),
        live,
      )
      assert.equal(index.targets[stage][g].length, ids.length)
      const sampleSlot = slots.get(live[(targets.indexOf(target) * 17 + g) % live.length]) ?? -1
      for (const row of bucket) {
        const i = slots.get(row.id)!,
          l = lineups[i]
        context = [row.id, g, stage].join('/')
        const [k, choice] = index.targets[stage][g][i]
        assert.ok(
          Number.isSafeInteger(k) && kits[i][g][k] && sameOutfit(l.team, kits[i][g][k], row.roles),
        )
        assert.equal(choice, row.choice ?? null)
        // 混沌上下半与常规榜共用旧列，应用操作后的实关必须走新的目标索引。
        assert.equal(kitIndex(l.id, g, stage), k, '客户端实际载入的配装与本期成绩不符')
        assert.deepEqual(index.tactics?.[stage]?.[row.id + '/' + g], row.tactic)
        assert.deepEqual(rankedWarehouse(row.id, g, stage), row.warehouse)
        if (g === top && opt.requireWarehouse) assert.ok(row.warehouse, '缺少顶配仓库技')
        const options = seasonChoices(target, l)
        const simulate = select(i, sampleSlot)
        const list = [
          row,
          ...(row.paired ? [row.paired, ...(row.paired.alternatives ?? [])] : []),
          ...(row.alternatives ?? []),
        ]
        for (const r of list) {
          assert.equal(r.id, row.id)
          assert.ok(options.includes(r.choice))
          if (r !== row) assert.ok(kits[i][g].some((o) => sameOutfit(l.team, o, r.roles)))
          // 原配与分金主成绩一样必须补齐六场。只有让出限量光锥的库存备选可保留初筛场数。
          const main = r === row || r === row.paired
          checkSeason(target, r, main)
          if (!simulate) continue
          let c: Config
          if (r === row) {
            c = rankedParty(l, g, stage)
            assert.deepEqual(c.tactic, r.tactic)
            assert.deepEqual(c.warehouse, r.warehouse)
          } else {
            c = buildParty({ ...l, roles: r.roles }, stage, benchGrades[g])
            if (r.choice) c = stageSetup(c, stage, r.choice)
            c.tactic = r.tactic
            c.warehouse = r.warehouse
          }
          assert.equal(c.encounter?.challengeChoice, r.choice)
          const played = shots(c, stage, r.samples)
          checkSeason(target, r, main, played)
          // 操作优化独立于常规榜。顶配仓库技则会覆盖两边的实关摘要。
          if (half >= 0 && r === row && (!r.tactic || r.warehouse))
            assert.deepEqual(board.rows[i].tiers[g].pressure[half], race(played, true))
          if (r === row) results.season++
          else results.extra++
        }
      }
    }
  }
  let context = 'bench'
  try {
    for (const [i, r] of board.rows.entries()) {
      assert.equal(r.tiers.length, benchGrades.length)
      for (const [g, t] of r.tiers.entries()) {
        context = [r.id, g].join('/')
        bench(lineups[i], i, g, t)
      }
      if (results.runs && (i + 1) % 50 === 0)
        console.error(JSON.stringify({ ...results, through: r.id }))
    }
    for (const target of targets) {
      context = target.id
      season(target)
      if (results.runs) console.error(JSON.stringify({ ...results, through: target.id }))
    }
    assert.deepEqual(manifest(), m, '验收期间清单发生变化，请锁定待发布批次')
    return results
  } catch (error) {
    throw Error(m.revision + ' ' + context + ' 回放核查失败', { cause: error })
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.env.HSR_BOARD_DIR
  if (!dir) throw Error('请设置 HSR_BOARD_DIR 为待验收发布目录')
  console.log(JSON.stringify(verify(dir, process.argv.slice(2))))
}
