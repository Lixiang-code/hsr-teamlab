import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { rankCones } from '../scripts/box-cone-ranking'
import { type Batch, conePool, drakePanel, referenceTeam } from '../scripts/box-cone-trials'
import { buildConeTable, readConeTableFiles } from '../scripts/cone-table'
import { boxConeScores } from '../src/engine/boxConeScores'
import { chars, version } from '../src/engine/model'
import { rolePlans } from '../src/engine/relicPlans'
import { ratingStages } from '../src/engine/stages'

// 用真实参考配装与合成样本测试文件格式，不启动全图鉴战斗。
function fixture(id: string, role = 'main', stage = 'rating-moc'): Batch {
  const { config, focus, lineup } = referenceTeam(id, stage, role)
  const rows = Array.from({ length: 24 }, (_, j) => ({
    damage: 2000 + j,
    clear: null,
    score: null,
    alive: 1,
  }))
  const tests = conePool(id).map((t) => ({
    ...t,
    ...drakePanel({ ...config.team[focus], cone: t.cone, rank: t.rank }),
    rows,
  }))
  return {
    version,
    focus,
    lineup,
    stage,
    rule: 'damage',
    seed: config.seed,
    n: 12,
    start: 0,
    team: config.team.map((m) => ({
      id: m.id,
      role: m.relicRole ?? 'main',
      eidolon: m.eidolon ?? 0,
      exRank: !!m.exRank,
      cone: m.cone,
      rank: m.rank,
    })),
    tests,
    blocked: [],
  }
}

test('公开静态表按形态、定位、评分靶精确查询，保留排序、分数和优先级', () => {
  const a = fixture('1510'),
    b = fixture('1510', 'energy'),
    c = fixture('1510', 'energy', 'rating-as')
  for (const t of a.tests)
    t.rows = t.rows.map((r) => ({ ...r, damage: r.damage + (t.cone === '23037' ? 101 : 0) }))
  const table = buildConeTable([a, b, c])
  assert.equal(table.complete, false)
  assert.equal(JSON.stringify(table), JSON.stringify(buildConeTable([c, a, b])))
  assert(!JSON.stringify(table).includes('damage'))
  const restored = JSON.parse(JSON.stringify(table))
  const got = boxConeScores(restored, '1510', 'main', a.stage)!
  const ranked = rankCones(a)
  assert.equal(got.anchor, ranked.anchor)
  assert.equal(got.samples, 24)
  assert.equal(got.options[0].cone, '23037')
  assert.deepEqual(
    got.options,
    ranked.options.map(({ cone, rank, relative, current, primary, revisit }) => ({
      cone,
      rank,
      current,
      primary,
      revisit,
      relative: Math.round(relative! * 100) / 100,
      baseOnly: false,
    })),
  )
  assert.equal(boxConeScores(restored, '1510', 'energy', 'rating-as')!.samples, 24)
  assert.equal(boxConeScores(restored, '1510', 'main', 'rating-as'), undefined)
  assert.equal(boxConeScores(restored, '1510', 'active', a.stage), undefined)
})

test('腾荒相同面板的异命途光锥按 ID 独立保留，只计基础属性', () => {
  const b = fixture('1414', 'shield-atk')
  const got = boxConeScores(buildConeTable([b]), '1414', 'shield-atk', b.stage)!
  const moon = got.options.find((t) => t.cone === '23015')!
  const other = got.options.find((t) => t.cone === '23024')!
  assert(moon.baseOnly && other.baseOnly)
  assert.deepEqual({ ...moon, cone: other.cone }, other)
  assert(moon.atk! > 0 && moon.shield! > 0)
  const ordinary = got.options.find((t) => t.cone === got.anchor)!
  assert(!ordinary.baseOnly && ordinary.shield! > 0)
  const invalid = fixture('1510')
  invalid.tests.push(b.tests.find((t) => t.cone === '23015')!)
  assert.throws(() => buildConeTable([invalid]), /命途/)
})

test('不把个人试穿、跨版、缺项、未测完和重复记录写为完整表', () => {
  const b = fixture('1414')
  const full = (input: Batch) => buildConeTable([input], { complete: true })
  assert.throws(() => buildConeTable([]), /空评分表/)
  assert.throws(() => buildConeTable([b, b]), /重复/)
  assert.throws(() => buildConeTable([{ ...b, lineup: undefined }]), /公开/)
  assert.throws(() => full({ ...b, version: 'old' }), /版本/)
  assert.throws(() => full({ ...b, seed: 1 }), /标准种子/)
  assert.throws(() => full({ ...b, start: 3 }), /标准种子/)
  assert.throws(() => full({ ...b, n: 3 }), /标准种子/)
  assert.throws(() => full({ ...b, tests: b.tests.slice(1) }), /图鉴/)
  assert.throws(() => full(b), /缺少参考组/)
  b.tests[0].shield = undefined
  assert.throws(() => full(b), /盾量/)
  b.tests[0].rows = []
  assert.throws(() => full(b), /完整同号/)
  b.team[0].eidolon++
  assert.throws(() => full(b), /配置不符/)
})

test('完整导出覆盖当前全图鉴、全部定位和四靶', () => {
  function* all() {
    for (const c of chars)
      for (const role of rolePlans[c.id])
        for (const stage of ratingStages) yield fixture(c.id, role.key, stage.id)
  }
  const table = buildConeTable(all(), { complete: true })
  assert(table.complete)
  assert.equal(
    Object.keys(table.groups).length,
    chars.reduce((sum, c) => sum + rolePlans[c.id].length, 0) * ratingStages.length,
  )
})

test('可跨多个 JSONL 文件逐行读入，出错指出文件与行号', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cone-table-'))
  try {
    const a = fixture('1510'),
      b = fixture('1414')
    const x = join(dir, 'x.jsonl'),
      y = join(dir, 'y.jsonl')
    await writeFile(x, JSON.stringify(a) + '\r\n')
    await writeFile(y, '\n' + JSON.stringify(b))
    assert.deepEqual(await readConeTableFiles([x, y]), buildConeTable([a, b]))
    await writeFile(y, '\n{')
    await assert.rejects(readConeTableFiles([x, y]), /y.jsonl 第 2 行/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
