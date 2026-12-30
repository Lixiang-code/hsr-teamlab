import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  baseStages,
  loadLog,
  real,
  rollSchema,
  specs,
  storeLog,
  type Spec,
  type Shot,
} from '../scripts/boardRound'
import { boardTask, type Control } from '../scripts/boardPlan'
import { autoPlan, trustedPrevious, applyAutoPlan } from '../scripts/boardAuto'
import { inputKey, ruleRecord, saveRules, guardRules } from '../scripts/boardRuleCache'
import { readRuleSnapshot } from '../scripts/boardRuleScope'
import { benchSamples } from '../src/engine/teamBench'
import { seasonChoices } from '../src/engine/seasonTargets'

const target = real.find((t) => t.mode === 'as')!
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'board-auto-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const source = join(root, 'old'),
    dir = join(root, 'new')
  for (const x of ['old', 'new', 'scripts', 'src', 'src/engine']) mkdirSync(join(root, x))
  const change = (role: string, stage = 1) => {
    writeFileSync(join(root, 'src/engine/profiles.ts'), "export const table={'1512':" + role + '}')
    writeFileSync(
      join(root, 'src/engine/challengeASData.json'),
      JSON.stringify({ stages: [{ season: '3023', floor: 4, node: 1, hp: stage }] }),
    )
    return readRuleSnapshot(root)
  }
  const all = specs()
  const list = [true, false].map((flag) => {
    const s = all.find((s) => s.g === 2 && s.line.team.includes('1512') === flag)!
    return { ...s, options: [s.options[0]], paused: [] } satisfies Spec
  })
  const snapshot = change('42')
  saveRules(source, ruleRecord('old', snapshot, list))
  const status = {
    jobId: 'old',
    schema: rollSchema,
    completed: 2,
    total: 2,
    state: 'done',
    errorCount: 0,
  }
  writeFileSync(join(source, 'status.json'), JSON.stringify(status))
  const shots: Array<Shot> = Array.from({ length: benchSamples }, (_, sample) => ({
    sample,
    damage300: 1e20,
    score: 4000,
    bestAV: 0,
    bestTurn: 0,
    kills: 1,
    wipe: false,
    intact: true,
  }))
  for (const s of list)
    storeLog(source, {
      id: s.line.id,
      tier: s.g,
      ready: {},
      core: [shots.map((x) => baseStages.map(() => x))],
      nodes: Object.fromEntries(
        real.map((t) => [
          t.id,
          {
            sets: [shots],
            extras: seasonChoices(t, s.line)
              .slice(1)
              .map(() => shots.slice(0, 2)),
          },
        ]),
      ),
    })
  const job: Control = { schema: rollSchema, kind: 'full', jobId: 'next', startedAt: 100, selector: {} }
  return { source, dir, list, change, job, snapshot, status }
}
test('旧目录、失败任务、规则缺失和名册变化均不会漏算', (t) => {
  const { source, dir, list, snapshot, status } = fixture(t)
  const valid = trustedPrevious(source)!
  assert.ok(valid)
  assert.throws(() => guardRules(dir, true), /指纹/)
  assert.throws(() => guardRules(source), /战斗规则源码已变化/)
  assert.deepEqual(autoPlan(source, list, snapshot, valid).teams, [])
  for (const patch of [
    { jobId: 'another' },
    { state: 'failed' },
    { errorCount: 1 },
    { total: 5 },
    { screen: true },
  ]) {
    writeFileSync(join(source, 'status.json'), JSON.stringify({ ...status, ...patch }))
    assert.equal(trustedPrevious(source), undefined)
  }
  assert.ok(autoPlan(source, list, snapshot, undefined).scope.full)
  const partial = structuredClone(valid)
  delete partial.inputs[inputKey(list[1])]
  assert.deepEqual(autoPlan(source, list, snapshot, partial).teams, [list[1].line.id])
  writeFileSync(join(source, inputKey(list[0]) + '.json'), '{')
  assert.deepEqual(autoPlan(source, list, snapshot, valid).teams, [list[0].line.id])
})
test('独立角色改动只重跑命中队，其他队的原始成绩原样迁入，旧目录不写入', (t) => {
  const { source, dir, list, change, job } = fixture(t)
  const plan = autoPlan(source, list, change('43'), trustedPrevious(source))
  assert.deepEqual(plan.teams, [list[0].line.id])
  applyAutoPlan(source, dir, list, plan, job)
  assert.deepEqual(job.selector, { teams: plan.teams })
  assert.equal(job.kind, 'incremental')
  assert.ok(!existsSync(join(dir, inputKey(list[0]) + '.json')))
  assert.deepEqual(loadLog(dir, list[1]), loadLog(source, list[1]))
})
test('实关变化刷新全部队伍的该节点，低于旧成绩也覆盖，断点续算只跑一次', (t) => {
  const { source, dir, list, change, job } = fixture(t)
  const plan = autoPlan(source, list, change('42', 2), trustedPrevious(source))
  applyAutoPlan(source, dir, list, plan, job)
  assert.deepEqual(job.selector, { nodes: [target.id] })
  const evaluate = boardTask(job)
  for (const s of list) {
    const log = loadLog(dir, s)
    assert.equal(evaluate(s, log, 0, 0).runs, 1)
    assert.equal(evaluate(s, log, 0, 0).runs, 0)
    assert.ok(log.nodes[target.id].sets[0][0].damage300 < 1e20)
    assert.equal(loadLog(source, s).nodes[target.id].sets[0][0].damage300, 1e20)
    assert.equal(log.core[0][0][0].damage300, 1e20)
  }
})
test('同时改角色与实关取并集，剔除被影响的配速、操作、仓库技和乐观缓存', (t) => {
  const { source, dir, list, change, job } = fixture(t)
  const plan = autoPlan(source, list, change('55', 2), trustedPrevious(source))
  for (const name of ['order', 'warehouse', 'tactic', 'outlook']) {
    const tasks = list.flatMap(({ line }, i) =>
      [target.id, baseStages[0]].map((stage, j) => ({
        ...(name === 'warehouse' ? { line } : { id: line.id }),
        stage,
        key: i + '-' + j,
      })),
    )
    writeFileSync(
      join(source, name + (name === 'outlook' ? '-keys' : '-plan') + '.json'),
      JSON.stringify({ schema: 'test', tasks }),
    )
    writeFileSync(
      join(source, name + (name === 'outlook' ? '' : '-cache') + '.json'),
      JSON.stringify({ schema: 'test', records: Object.fromEntries(tasks.map((t) => [t.key, 1])) }),
    )
  }
  applyAutoPlan(source, dir, list, plan, job)
  const a = loadLog(dir, list[0]),
    b = loadLog(dir, list[1])
  const run = boardTask(job)
  assert.equal(run(list[0], a, 0, 0).runs, baseStages.length + real.length)
  assert.equal(run(list[1], b, 0, 0).runs, 1)
  assert.equal(run(list[1], b, 0, 0).runs, 0)
  for (const file of ['order-cache', 'tactic-cache', 'warehouse-cache', 'outlook']) {
    assert.deepEqual(JSON.parse(readFileSync(join(dir, file + '.json'), 'utf8')).records, { '1-1': 1 })
  }
})
