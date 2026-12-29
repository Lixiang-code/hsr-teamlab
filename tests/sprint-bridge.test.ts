import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { resumeSprint, extendSprint, sprintOverlay, sprintQueue } from '../scripts/board-sprint'
import { baseStages, type Shot, type Log, type Spec, type shot } from '../scripts/boardRound'
import { coreResult } from '../scripts/boardAggregate'
import { lineupById } from '../src/engine/lineups'
import { benchSamples, sprintModes } from '../src/engine/teamBench'
import { getStage, battleLimit } from '../src/engine/stages'
import { buildParty } from '../src/engine/teamBench'
import { configSchema } from '../src/engine/model'
import { collectRoles } from '../scripts/boardRoleFeed'
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'sprint-extension-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const s: Spec = {
    line: lineupById.get('wolf-aha')!,
    index: 0,
    g: 0,
    options: [{}, { '1506': 'swift' }, { '#1506': '2' }],
  }
  const old = (sample: number, k: number): Shot => ({
    sample,
    damage300: 100 + k,
    score: null,
    bestAV: null,
    bestTurn: null,
    wipe: false,
    intact: true,
    kills: 0,
  })
  const log: Log = {
    tier: s.g,
    id: s.line.id,
    ready: {},
    nodes: {},
    core: s.options.map((_, k) =>
      Array.from({ length: benchSamples }, (_, i) => baseStages.map(() => old(i, k))),
    ),
  }
  const simulate: typeof shot = (_l, _g, o, stage, i) => {
    const k = s.options.indexOf(o)
    const bestAV = stage === 'sprint-as' ? 850 - i : null
    return {
      ...old(i, k),
      limit: getStage(stage)!.limit,
      bestAV,
      progress: bestAV === null ? 0.5 : 1,
      role: [100 + k, 0, 0, 0, 0, 0, 0, 0, 100 + k, bestAV],
    }
  }
  return { dir, s, log, simulate }
}
test('短窗实测与延时结果不混计，分金和原配各先覆盖一套，续算后角色跟随真正最快场', async (t) => {
  const { dir, s, log, simulate } = fixture(t)
  const before = structuredClone(log)
  const stage = sprintModes.indexOf('sprint-as')
  const first = await extendSprint(dir, s, log, 0, simulate)
  assert.equal(first.runs, 8)
  const overlay = sprintOverlay(dir, s, log)
  for (const k of [0, 1, 2]) {
    const result = coreResult(s, log, k)!
    overlay.apply(k, result.modes)
    const a = result.modes[stage].sprint
    assert.equal(a.limit, k === 0 ? undefined : 2000)
    assert.equal(a.clear, k === 0 ? 0 : 1)
    if (k !== 0) assert.equal(a.samples, 1)
  }
  const second = await extendSprint(dir, s, log, 1, simulate)
  assert.equal(second.runs, 40)
  const last = await extendSprint(dir, s, log, 2, simulate)
  assert.equal(last.runs, 24)
  assert.equal(last.missing, 0)
  const done = sprintOverlay(dir, s, log)
  const item = coreResult(s, log, 0)!
  done.apply(0, item.modes)
  assert.equal(item.modes[stage].sprint.bestAV, 845)
  assert.equal(item.modes[stage].sprint.sample, 5)
  const roles = collectRoles(log, Array(8).fill(0), undefined, done.read)
  assert.equal(roles!.get(6)![5][9], 845)
  assert.deepEqual(log, before)
  assert.equal((await extendSprint(dir, s, log, 2, () => assert.fail())).runs, 0)
  s.options[0] = { '1506': 'other' }
  assert.throws(() => sprintOverlay(dir, s, log).apply(0, item.modes), /过期/)
})
test('已团灭与早通不重跑。分金另一组仍会补测，预先保证前窗一致', async (t) => {
  const { dir, s, log, simulate } = fixture(t)
  log.core[0][5][4].bestAV = 240
  log.core[2][0][4].wipe = true
  assert.deepEqual(sprintQueue(s, log, 0), [0, 2])
  const a = coreResult(s, log, 0)!
  const part = await extendSprint(dir, s, log, 0, simulate)
  assert.equal(part.runs, 7)
  sprintOverlay(dir, s, log).apply(0, a.modes)
  assert.equal(a.modes[0].sprint.bestAV, 240)
  await extendSprint(dir, s, log, 2, simulate)
  const full = sprintOverlay(dir, s, log)
  full.apply(0, a.modes)
  assert.equal(a.modes[0].sprint.fast300, 1)
  assert.equal(a.modes[0].sprint.sample, 5)
  log.core[0][0][4].damage300 = 400
  assert.throws(() => full.apply(0, a.modes), /不一致/)
})
test('只自动迁移完全匹配的旧三轮速通预设，编辑过的敌人不会被覆盖', () => {
  for (const stage of sprintModes) {
    const cfg = buildParty(lineupById.get('wolf-aha')!, stage)
    const old = { ...cfg, cycles: 3 }
    assert.equal(battleLimit(configSchema.parse(old)), getStage(stage)!.limit)
    old.encounter!.waves![0][0].hp++
    assert.equal(configSchema.safeParse(old).success, false)
  }
})

test('晋升和复查断点仅补测短窗超时场，跨时间片不重跑，也不混入错误编号或前窗伤害', (t) => {
  const { s, log, simulate } = fixture(t)
  log.core[0][0][4].bestAV = 140
  log.core[0][0][5].wipe = true
  const existing = simulate(s.line, s.g, s.options[0], sprintModes[2], 0)
  log.core[0][0][6] = existing
  let n = 0
  const count = () => n++
  const first = resumeSprint(s, log, () => n >= 3, count, simulate)
  assert.deepEqual(first, { updated: 5, done: false })
  assert.equal(log.core[0][0][6], existing)
  assert.ok(resumeSprint(s, log, () => false, count, simulate).done)
  assert.equal(n, 3 * benchSamples * sprintModes.length - 3)
  assert.equal(coreResult(s, log, 0)!.modes[0].sprint.bestAV, 140)
  assert.equal(resumeSprint(s, log, () => false, count, simulate).updated, 0)
  const old = fixture(t).log
  old.core[0][0][4].damage300 = 9999
  assert.throws(() => resumeSprint(s, old, () => false, count, simulate), /不一致/)
})
