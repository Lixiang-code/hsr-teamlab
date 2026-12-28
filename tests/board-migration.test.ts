import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { coreResult, halfResult } from '../scripts/boardAggregate'
import { boardTask, halfToken, type WorkLog } from '../scripts/boardPlan'
import { baseStages, loadLog, real, specs, storeLog, type Log, type Shot } from '../scripts/boardRound'
import { migrateBoard, migrateLog, migrationJob } from '../scripts/migrate-board'
import { seasonTargets } from '../src/engine/seasonTargets'
import { benchSamples, pressureStages } from '../src/engine/teamBench'
import { version } from '../src/engine/model'

const s = specs().find((x) => x.options.length >= 3)!
const upper = seasonTargets.find((t) => t.id === pressureStages[0])!
const lower = seasonTargets.find((t) => t.id === pressureStages[1])!
const shot = (sample: number, damage300: number, bestAV: number): Shot => ({
  sample,
  damage300,
  bestAV,
  bestTurn: 0,
  score: null,
  intact: true,
  wipe: false,
  kills: 1,
})
const entry = {
  sets: [[shot(0, 11, 140), shot(1, 12, 150)]],
  extras: [[shot(0, 21, 150)]],
}
function fixture() {
  const old: Log = {
    id: s.line.id,
    tier: s.g,
    ready: {},
    core: s.options.map((_, k) =>
      Array.from({ length: benchSamples }, (_, n) =>
        baseStages.map((_, j) => shot(n, j < 8 ? -123456 : 10 + k, k === 2 ? 100 + n : 200 + n)),
      ),
    ),
    nodes: {
      [real[0].id]: entry,
      'as-3022-4-1': entry,
      'rating-moc': entry,
    },
  }
  // 上下半同一套装备获选。该配装只剩聚合与原缓存的获选行。
  const kit = coreResult(s, old, 2)!
  const memory = Object.fromEntries(
    [upper, lower].map((target, i) => [
      halfToken(s, i, 2, kit.pressure[i]),
      halfResult(target, s, old, 2, kit.pressure[i]),
    ]),
  )
  old.ready[2] = kit
  old.core[2] = []
  return { old, memory }
}

test('迁移白名单隔离旧靶和过期节点，保留未完成实关样本与聚合优选', () => {
  const { old, memory } = fixture()
  const snapshot = JSON.stringify(old)
  const control = migrationJob()
  const fresh = migrateLog(s, old, memory, control)
  assert.equal(JSON.stringify(old), snapshot)
  assert.equal(fresh.boardJob, control.jobId)
  assert.deepEqual(fresh.core, [])
  assert.deepEqual(fresh.ready, {})
  assert.ok(!JSON.stringify(fresh).includes('-123456'))
  assert.deepEqual(fresh.nodes, { [real[0].id]: entry })
  assert.deepEqual(fresh.preservedCore![0][1][8], old.core[0][1][8])
  assert.deepEqual(fresh.preservedPressure!.slots, [2, 2])
  assert.deepEqual(fresh.preservedPressure!.rows, Object.values(memory))
  assert.equal(fresh.preservedPressure!.trials.length, s.options.length)
  assert.equal(migrateLog(s, old, {}, control).preservedPressure, undefined)
  assert.throws(() => migrateLog(s, { ...old, tier: 99 }, memory, control))
})

test('预热只跑一次原配和实关入选套装，原始半场逐号复用，缺明细才补算', () => {
  const { old, memory } = fixture()
  const control = migrationJob()
  const fresh = migrateLog(s, old, memory, control)
  // 这个测试只计算基础列，独立赛期由 board-control 的恢复用例覆盖。
  const run = boardTask({ ...control, selector: { nodes: baseStages.slice(0, 8) } })
  assert.equal(run(s, fresh, 0, 0).runs, 18)
  assert.equal(run(s, fresh, 0, 2).runs, 0)
  assert.deepEqual(fresh.core[0][0].slice(8), old.core[0][0].slice(8))
  assert.ok(fresh.core[0][0].slice(0, 8).every((x) => x.damage300 >= 0))
  assert.equal(fresh.core[2][0].length, 10)
  assert.equal(fresh.core[1], undefined)
  const last = s.options.length - 1
  fresh.core[last] = old.core[0].slice(0, -1)
  run(s, fresh, benchSamples - 1, last)
  assert.equal(fresh.preservedCore, undefined)
  assert.equal(fresh.preservedPressure, undefined)
})

test('只在新缓存原子提交，拒绝写入旧目录、非空目录和版本不符的缓存', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'teamlab-migration-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const src = join(dir, 'old'),
    dst = join(dir, 'new')
  const { old, memory } = fixture()
  storeLog(src, old)
  const control = join(src, 'control.json')
  writeFileSync(control, JSON.stringify({ schema: 'old', kind: 'full' }))
  writeFileSync(join(src, 'half-replays.cache'), JSON.stringify(memory))
  mkdirSync(dst)
  assert.throws(() => migrateBoard(src, src))
  assert.throws(() => migrateBoard(src, join(src, 'child')))
  assert.throws(() => migrateBoard(src, dst), /旧缓存版本/)
  assert.deepEqual(readdirSync(dst), [])
  writeFileSync(control, JSON.stringify({ schema: 'board-1-0.28.0', kind: 'full' }))
  if (String(version) !== '0.29.0') {
    assert.throws(() => migrateBoard(src, dst), /0.29.0/)
    return
  }
  const info = migrateBoard(src, dst)
  assert.equal(info.found, 1)
  assert.equal(info.frozen, 1)
  const migrated = loadLog(dst, s) as WorkLog
  const job = JSON.parse(readFileSync(join(dst, 'control.json'), 'utf8'))
  assert.equal(migrated.boardJob, job.jobId)
  assert.equal(job.schema, 'board-1-0.29.0')
  assert.deepEqual(job.selector.nodes, [...baseStages.slice(0, 8), ...real.map((t) => t.id)])
  assert.equal(migrated.preservedCore![0][0][0], null)
  assert.deepEqual(migrated.preservedPressure!.rows, Object.values(memory))
  assert.deepEqual(loadLog(src, s), old)
  assert.throws(() => migrateBoard(src, dst), /新目录必须为空/)
})
