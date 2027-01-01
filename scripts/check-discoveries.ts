// 只读一个完整批次。默认只核对发布数据，--replay 才按冠军样本号进入战斗引擎。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { validateOrderPlans, type SeasonIndex } from '../src/engine/benchWinners'
import { appendFindings } from '../src/engine/discoveries'
import { installDiscoveries, lineups, type Lineup } from '../src/engine/lineups'
import { character, configSchema, identity, version } from '../src/engine/model'
import { sameOutfit, teamOutfits, validOrderFields } from '../src/engine/benchKits'
import { coneConflicts } from '../src/engine/coneAllocation'
import { benchGrades, benchSamples, buildParty } from '../src/engine/teamBench'
import { seasonOrder, type SeasonSnapshot, type SeasonRow } from '../src/engine/seasonRanking'
import { seasonTargets, seasonChoices, type SeasonTarget } from '../src/engine/seasonTargets'
import { stageSetup } from '../src/engine/stageSetup'
import { limitedCones } from '../src/engine/stock'
import { topWarehouseSchema } from '../src/engine/warehouse'
import { admission } from './discoveryVerify'
import type { Finding } from './discoveryPolicy'
import type { ClassifiedDiscovery } from './discoveryAlternatives'
import { propose, rosterKey } from './scoutGroups'
import { shot } from './boardRound'
import { outfitStars } from '../src/engine/teamBudget'
import { checkInvestment } from './scoutBudget'

const {
  values: { replay },
} = parseArgs({ options: { replay: { type: 'boolean' } } })
const read = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8'))
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
function paths() {
  const dir = process.env.HSR_BOARD_DIR
  if (!dir)
    return {
      source: 'bundle',
      index: join(root, 'src/engine/seasonPicks.json'),
      season: join(root, 'public/season'),
    }
  const m = read<{ revision: string; version: string; errors: number }>(join(dir, 'manifest.json'))
  assert.match(m.revision, /^\d{13}-[0-9a-f]{8}$/)
  assert.equal(m.version, version, '榜单版本与引擎不匹配')
  assert.equal(m.errors, 0, '榜单仍有错误')
  const base = join(dir, m.revision)
  return { source: m.revision, index: join(base, 'seasonPicks.json'), season: join(base, 'season') }
}
const files = paths()
const index = read<SeasonIndex>(files.index)
const feed = index.findings ?? { items: [], runs: 0, checked: 0, verified: 0 }
assert.ok(Array.isArray(feed.items), '缺少发现列表')
installDiscoveries(index.discoveries ?? [], index.defense ?? [], feed, index.orders)
validateOrderPlans(lineups, index)
const regular = new Map(lineups.map((l) => [l.id, l]))
assert.deepEqual(
  index.ids,
  lineups.map((l) => l.id),
  '正式名册与赛季索引不匹配',
)
const byTeam = new Map(lineups.map((l) => [rosterKey(l.team), l.id]))
const snapshots = new Map<string, SeasonSnapshot>()
const cells = new Set<string>(),
  teams = new Set<string>(),
  identifiers = new Map<string, string>()
const stats = {
  source: files.source,
  items: feed.items.length,
  nodes: 0,
  cells: 0,
  promoted: 0,
  legacyReferences: 0,
  alternatives: 0,
  trials: 0,
  replayed: 0,
}

function historyFor(target: SeasonTarget) {
  let d = snapshots.get(target.id)
  if (!d) {
    d = read<SeasonSnapshot>(join(files.season, target.id + '.json'))
    assert.equal(d.id, target.id, '节点不匹配')
    assert.equal(d.version, version, '节点版本不匹配')
    assert.ok(d.stamp && d.stamp === index.stamps?.[target.id], '索引与节点不是同一批次')
    assert.equal(d.samples, benchSamples)
    assert.equal(d.rows.length, benchGrades.length)
    for (const list of d.rows) {
      assert.equal(new Set(list.map((r) => r.id)).size, list.length, '正式成绩存在重复编号')
      assert.ok(
        list.every((r) => regular.has(r.id)),
        '正式成绩中有未登记阵容',
      )
    }
    snapshots.set(target.id, d)
  }
  return d
}

function checkTrials(target: SeasonTarget, row: SeasonRow, alternative: boolean) {
  const n = row.samples ?? benchSamples
  assert.ok(
    Number.isSafeInteger(n) && n > 0 && (alternative ? n <= benchSamples : n === benchSamples),
    '样本数无效',
  )
  assert.ok(Number.isSafeInteger(row.sample) && row.sample >= 0 && row.sample < n, '最佳样本号无效')
  assert.ok(Array.isArray(row.trials) && row.trials.length === n, '逐场记录不完整')
  assert.ok(Number.isFinite(row.damage300) && row.damage300 >= 0, '300 AV 伤害异常')
  let clear = 0,
    zero = 0,
    flawless = 0
  for (const [sample, t] of row.trials.entries()) {
    assert.ok(Array.isArray(t) && t.length === 4, '逐场记录格式错误')
    const [score, bestTurn, bestAV, intact] = t
    assert.ok(
      t.slice(0, 3).every((v) => v === null || (Number.isFinite(v) && v >= 0)),
      '非法成绩',
    )
    assert.ok(intact === 0 || intact === 1, '无减员标记无效')
    assert.ok(target.mode === 'moc' ? score === null : score !== null, '关卡计分类型不匹配')
    const timed = target.mode === 'moc' || target.mode === 'king'
    assert.ok(
      timed && bestAV !== null ? Number.isSafeInteger(bestTurn) : bestTurn === null,
      '耗轮与通关状态矛盾',
    )
    if (bestAV !== null) {
      clear++
      if (bestTurn === 0) zero++
      flawless += intact
    }
    // 未通关时逐场序列没有 300 AV 伤害，只检查已知的比较字段。
    assert.ok(
      seasonOrder(target, { sample, bestAV, bestTurn, score, damage300: row.damage300 }, row) >= 0,
      '有更好的逐场成绩',
    )
  }
  assert.deepEqual(
    row.trials[row.sample].slice(0, 3),
    [row.score, row.bestTurn, row.bestAV],
    '最佳场不匹配',
  )
  assert.deepEqual(
    [row.clear, row.zero, row.flawless],
    [clear, zero, flawless],
    '通关、0T 或全员存活计数不匹配',
  )
  stats.trials += n
}

function checkRow(
  target: SeasonTarget,
  tier: number,
  line: Lineup,
  row: SeasonRow,
  reproduce: boolean,
) {
  const grade = benchGrades[tier]
  const outfits = teamOutfits(line, grade)
  const choices = seasonChoices(target, line)
  const stock = new Set<string>()
  for (const item of [row, ...(row.alternatives ?? [])]) {
    const alternative = item !== row
    if (alternative) stats.alternatives++
    assert.ok(!alternative || !item.alternatives, '不允许嵌套备选')
    assert.equal(item.id, line.id)
    assert.ok(!item.pending && !('survivalDebt' in item) && !('bossLeft' in item), '待更新或试算成绩')
    assert.ok(choices.includes(item.choice), '节点增益无效')
    assert.ok(
      item.roles.$order !== undefined
        ? validOrderFields(line, item.roles)
        : Object.keys(item.roles).every(
            (k) => k === '$survival' || line.team.includes(k.replace(/^[@#!]/, '')),
          ),
      '配装字段无效或含队外角色',
    )
    checkInvestment(line, tier, item.roles)
    assert.ok(
      outfits.some((o) => sameOutfit(line.team, o, item.roles)),
      '未登记的配装',
    )
    assert.ok(Number.isSafeInteger(item.candidates) && item.candidates > 0, '配装数量无效')
    if (!alternative && regular.has(line.id)) {
      const value = index.targets[target.id]?.[tier]?.[index.ids.indexOf(line.id)]
      assert.ok(
        value &&
          value[1] === (item.choice ?? null) &&
          outfits[value[0]] &&
          sameOutfit(line.team, outfits[value[0]], item.roles),
        '正式配装索引不匹配',
      )
    }
    const raw = buildParty({ ...line, roles: item.roles }, target.id, grade)
    const party = configSchema.parse(item.choice ? stageSetup(raw, target.id, item.choice) : raw)
    assert.deepEqual(coneConflicts(party.team), [], '单份光锥冲突')
    for (const m of party.team) {
      const paid = item.roles['!' + m.id]
      const expected = paid ?? item.roles['@' + m.id]
      if (expected !== undefined) assert.equal(m.cone, expected, '未穿上指定光锥')
      if (paid) assert.equal(m.rank, 1, '付费光锥必须为一叠')
      assert.equal(m.eidolon ?? 0, outfitStars(m.id, grade, item.roles), '实际星魂与分配记录不符')
    }
    const limited = limitedCones(line, tier, item.roles)
    assert.equal(new Set(limited).size, limited.length, '单份光锥重复')
    const key = limited.join('/')
    assert.ok(!stock.has(key), '光锥备选占用重复')
    stock.add(key)
    if (!reproduce && !alternative && item.trials === undefined) {
      // 旧正式榜可能只保留汇总，不能按最佳场补齐序列。对照已与原节点逐字段核对。
      assert.ok(
        Number.isSafeInteger(item.sample) && item.sample >= 0 && item.sample < benchSamples,
        '旧对照样本号无效',
      )
      stats.legacyReferences++
    } else checkTrials(target, item, alternative)
  }
  // 晋升队和近邻使用正式榜的配速、操作与仓库技。独立发现也可能已完成顶配仓库技复核。
  assert.deepEqual(row.tactic, index.tactics?.[target.id]?.[line.id + '/' + tier])
  const choice = grade === '极高' ? index.warehouse?.[target.id]?.[line.id] : undefined
  assert.deepEqual(row.warehouse, choice)
  if (choice) topWarehouseSchema.parse(choice)
  if (reproduce && replay) {
    const run = shot(
      line,
      tier,
      row.roles,
      target.id,
      row.sample,
      row.choice,
      false,
      undefined,
      undefined,
      undefined,
      choice || row.tactic ? { choice: choice ?? {}, seen: new Set(), tactic: row.tactic } : undefined,
    )
    assert.deepEqual(
      [run.score, run.bestTurn, run.bestAV, Number(run.intact)],
      row.trials![row.sample],
      '最佳场回放与记录不符',
    )
    assert.ok(
      Math.abs(run.damage300 - row.damage300) <= Math.max(1e-6, row.damage300 * 1e-12),
      '回放伤害不匹配',
    )
    stats.replayed++
  }
}

for (const d of feed.items) {
  const { node, tier, line, row, reference } = d
  const cell = node + '/' + tier
  try {
    const target = seasonTargets.find((t) => t.id === node)
    assert.ok(target && Number.isSafeInteger(tier) && benchGrades[tier], '节点或档位未登记')
    const history = historyFor(target)
    const official = history.rows[tier]
    assert.ok(
      line.team.length === 4 &&
        line.team.every((id) => character(id)) &&
        new Set(line.team.map(identity)).size === 4,
      '成员或角色身份无效',
    )
    const group = rosterKey(line.team)
    const token = cell + '/' + group
    assert.ok(!teams.has(token), '同档同关四人组合重复')
    teams.add(token)
    cells.add(cell)
    const known = regular.get(line.id)
    const canonical = known ?? propose(line.team)
    assert.equal(canonical.id, line.id, '探索编号与站位不符')
    assert.deepEqual(canonical.team, line.team, '正式登记站位不一致')
    assert.deepEqual(canonical.ex, line.ex, '奇缘设置不一致')
    assert.equal(canonical.style, line.style, '队伍定位与登记不符')
    assert.ok(!byTeam.has(group) || byTeam.get(group) === line.id, '与另一支正式队重复')
    const order = line.team.join('/')
    assert.ok(
      !identifiers.has(line.id) || identifiers.get(line.id) === order,
      '不同节点的同编号阵容不一致',
    )
    identifiers.set(line.id, order)
    assert.ok(reference && reference.id !== line.id, '缺少有效近邻对照')
    const refLine = regular.get(reference.id)
    assert.ok(refLine, '对照不在正式名册内')
    const main = official.find((r) => r.id === line.id)
    if (known) assert.ok(main, '晋升队缺少本关正式成绩')
    if (main) stats.promoted++
    const chosen = main ?? row
    const merged = appendFindings(history, feed).rows[tier].filter((r) => r.id === line.id)
    assert.ok(merged.length === 1 && merged[0] === chosen, '合并后没有唯一保留正式成绩')
    checkRow(target, tier, canonical, row, true)
    if (main) assert.ok(isDeepStrictEqual(main, row), '晋升后发现页应改用最新正式成绩')
    const proof = (d as Finding).competition
    if (proof)
      assert.ok(
        Number.isSafeInteger(proof.size) && proof.size >= 0 && typeof proof.keeping === 'boolean',
        '竞争力依据无效',
      )
    const verdict = admission(
      {
        line: canonical,
        tier,
        target,
        history,
        policy: proof && { size: proof.size, keeping: proof.keeping, comparison: proof },
      },
      chosen,
    )
    assert.ok(verdict.qualified, verdict.reason)
    assert.ok(isDeepStrictEqual(verdict.reference, reference), '近邻并非同档正式榜中最接近的可用阵容')
    assert.equal(verdict.reason, d.reason, '发现理由与当前对照不一致')
    if ('alternative' in d)
      assert.deepEqual(
        (d as ClassifiedDiscovery).alternative,
        verdict.alternative ?? null,
        '备选对照与正式榜不一致',
      )
    checkRow(target, tier, refLine, reference, false)
  } catch (err) {
    throw Error(cell + ' ' + line.id + ' ' + (err instanceof Error ? err.message : String(err)), {
      cause: err,
    })
  }
}
stats.nodes = snapshots.size
stats.cells = cells.size
console.log(JSON.stringify(stats))
