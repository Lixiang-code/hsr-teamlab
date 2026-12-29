import assert from 'node:assert/strict'
import test from 'node:test'
import { currentFrontier, newFrontier, nextCell, promotion, shortlist } from '../scripts/board-discover'
import { propose } from '../scripts/scoutGroups'
import { appendFindings, discoveryAt, getDiscoveries, type Discovery } from '../src/engine/discoveries'
import { installDiscoveries, lineupById, lineups } from '../src/engine/lineups'
import { seasonTargets } from '../src/engine/seasonTargets'
import { winningLine } from '../src/engine/benchWinners'
import { teamOutfits, sameOutfit } from '../src/engine/benchKits'
import { benchGrades } from '../src/engine/teamBench'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const target = seasonTargets[0]
const team = propose(['1510', '1202', '1217', '1313'])
const row = {
  id: team.id,
  score: null,
  bestAV: 100,
  bestTurn: 0,
  clear: 5,
  flawless: 5,
  zero: 4,
  damage300: 1e8,
  sample: 0,
  roles: teamOutfits(team, benchGrades[1]).at(-1)!,
  candidates: 2,
}
const d: Discovery = { node: target.id, tier: 1, line: team, row, at: 123, why: '测试', reason: '补位' }
test('轮询先交叉覆盖四种玩法，扫完所有关和档才二访', () => {
  const visits: Record<string, number> = {}
  const n = seasonTargets.length * benchGrades.length
  const first = new Set<string>()
  for (let i = 0; i < n * 2; i++) {
    const c = nextCell(visits)
    assert.equal(c.cycle, Math.floor(i / n))
    if (i < 4) first.add(c.target.mode)
    visits[c.key] = c.cycle + 1
  }
  assert.equal(first.size, 4)
  assert.equal(Object.keys(visits).length, n)
})
test('按关卡与档位追加，晋升只计一次，不把发现倒填进常规榜或污染别的档位', () => {
  const feed = { ...newFrontier('unit').feed, items: [d] }
  const snap = { rows: [[], [], [], []], id: target.id, version: 'a', samples: 6, runs: 40 }
  const previous = getDiscoveries()
  const saved = [...lineups]
  const registry = new Map(lineupById)
  try {
    installDiscoveries([], [], feed)
    assert.equal(lineupById.get(team.id)?.name, team.name)
    assert.ok(!lineups.some((l) => l.id === team.id))
    assert.equal(discoveryAt(team.id, 0, target.id), undefined)
    const l = winningLine(team, 1, target.id)
    assert.ok(sameOutfit(l.team, l.roles ?? {}, row.roles))
    const merged = appendFindings(snap, feed)
    assert.deepEqual(
      merged.rows.map((a) => a.length),
      [0, 1, 0, 0],
    )
    assert.deepEqual(appendFindings({ ...snap, id: 'other' }, feed).rows, snap.rows)
    assert.equal(snap.rows[1].length, 0)
    const promoted = { ...row, bestAV: 88 }
    assert.deepEqual(appendFindings({ ...snap, rows: [[], [promoted], [], []] }, feed).rows[1], [
      promoted,
    ])
    installDiscoveries([])
    assert.ok(!lineupById.has(team.id))
  } finally {
    installDiscoveries([], [], previous)
    lineups.splice(0, lineups.length, ...saved)
    lineupById.clear()
    for (const [k, v] of registry) lineupById.set(k, v)
  }
})
test('先保留不同主输出，换位不重复；跨节点达标优先晋升，已经正式验证的跳过', () => {
  const single = { ...d, line: propose(['1510', '1202', '1217', '1409']), row: { ...row, bestAV: 66 } }
  const swap = { ...d, line: propose(['1202', '1510', '1217', '1313']), row: { ...row, bestAV: 90 } }
  const other = { ...d, line: propose(['1407', '1202', '1217', '1313']), row: { ...row, bestAV: 120 } }
  assert.deepEqual(
    shortlist([d, single, other, swap], target, 1, 3).map((x) => x.line.id),
    [single.line.id, swap.line.id, other.line.id],
  )
  assert.deepEqual(shortlist([d, single, other], target, 1, 2), [single, other])
  const feed = { ...newFrontier('unit').feed, items: [single, other, d, { ...d, node: 'second' }] }
  assert.equal(
    promotion(feed, [], () => false),
    d,
  )
  assert.equal(
    promotion(feed, [swap.line], (id) => id === other.line.id),
    single,
  )
})
test('同批重启保留断点，正式任务换批后旧试验不参与新榜', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'teamlab-discovery-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const state = newFrontier('a')
  state.feed.items = [d]
  writeFileSync(join(dir, 'discovery.json'), JSON.stringify(state))
  assert.deepEqual(currentFrontier(dir, 'a'), state)
  assert.deepEqual(currentFrontier(dir, 'b'), newFrontier('b'))
})

test('独立复算节点不占普通发现时隙，其他节点各档仍轮转', () => {
  const visits: Record<string, number> = {}
  const withheld = seasonTargets.find((t) => t.mode === 'as')!.id
  const count = (seasonTargets.length - 1) * benchGrades.length
  for (let i = 0; i < 2 * count; i++) {
    const cell = nextCell(visits, withheld)
    assert.notEqual(cell.target.id, withheld)
    assert.equal(cell.cycle, Math.floor(i / count))
    visits[cell.key] = cell.cycle + 1
  }
  assert.equal(Object.keys(visits).length, count)
})
