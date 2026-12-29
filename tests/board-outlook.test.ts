import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { outlookFile, outlookKey, readOutlook, runOutlook } from '../scripts/board-outlook'
import { propose } from '../scripts/scoutGroups'
import { outlookRanking } from '../scripts/outlookRanking'
import { roleTasks } from '../scripts/board-roles'
import { roleKey } from '../scripts/boardRoleFeed'
import { rollSchema, type shot } from '../scripts/boardRound'
import { installDiscoveries, lineupById } from '../src/engine/lineups'
import type { SeasonIndex } from '../src/engine/benchWinners'
import monthly from '../src/engine/seasonPicks.json'
import { version } from '../src/engine/model'
import {
  benchGrades,
  benchSamples,
  benchModes,
  benchSeed,
  sprintModes,
  type TierMark,
} from '../src/engine/teamBench'
import { teamOutfits, type Outfit } from '../src/engine/benchKits'
import { teamCones } from '../src/engine/stock'
import { outfitStars } from '../src/engine/teamBudget'
import { seasonTargets, seasonChoices } from '../src/engine/seasonTargets'
import type { SeasonRow } from '../src/engine/seasonRanking'

const line = lineupById.get('voyage-march')!
const other = lineupById.get('wolf-aha')!
const found = propose(['1510', '1004', '1224', '8007'])
const target = seasonTargets.find((t) => t.id === 'as-3023-4-2')!
const choices = seasonChoices(target, line)
const example = { line, g: 0, stage: target.id, roles: {}, choice: choices[0], sample: 4 }

test('旧乐观缓存只失效实际升档的星魂与专光方案，原档和降魂继续复用', () => {
  function previous(g: number, roles: Outfit) {
    const gear = teamCones(found, g, roles).map(({ id, cone, rank }) => [
      id,
      !!found.ex?.includes(id),
      outfitStars(id, benchGrades[g], roles),
      cone,
      rank,
      roles[id] ?? 'main',
    ])
    const data = [
      'optimistic-single-1/' + rollSchema,
      version,
      benchSeed,
      found.id,
      g,
      benchModes[0],
      null,
      0,
      gear,
      Object.keys(roles)
        .sort()
        .map((k) => [k, roles[k]]),
    ]
    return createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0, 32)
  }
  function current(g: number, roles: Outfit) {
    return outlookKey({ line: found, g, roles, stage: benchModes[0], sample: 0 })
  }
  for (const g of [0, 3, 1, 2]) assert.equal(current(g, {}), previous(g, {}))
  for (const n of ['0', '1']) {
    const unchanged = { '#1510': n }
    assert.equal(current(3, unchanged), previous(3, unchanged))
  }
  const upgrades: Outfit[] = [{ '#1510': '2' }, { '!1510': '23060' }]
  for (const g of [0, 3])
    for (const roles of upgrades) assert.notEqual(current(g, roles), previous(g, roles))
})

test('乐观缓存跟随实际分配、站位、目标、档位和正式样本，忽略键顺序和展示文字', () => {
  const common = { ...example, roles: { '#1510': '2', '!1510': '23060' } }
  const key = outlookKey(common)
  assert.equal(
    outlookKey({
      ...common,
      roles: { '!1510': '23060', '#1510': '2' },
      line: { ...line, name: '新名字' },
    }),
    key,
  )
  assert.notEqual(outlookKey({ ...common, roles: { '#1510': '2' } }), key)
  assert.notEqual(outlookKey({ ...common, roles: { '#1510': '1', '!1510': '23060' } }), key)
  for (const patch of [
    { stage: benchModes[0] },
    { choice: choices[1] },
    { sample: 2 },
    { g: 3 },
    { line: other },
  ])
    assert.notEqual(outlookKey({ ...common, ...patch }), key)
})

test('每个真实冠军仅复跑一场，优先热门队并覆盖发现，正规成绩和已有乐观结果均不被改写', async (t) => {
  // 模拟发布会装载临时名册，同进程的其他测试仍应读随包名册。
  const original = monthly as unknown as SeasonIndex
  t.after(() => installDiscoveries(original.discoveries ?? [], original.defense, original.findings))
  const root = mkdtempSync(join(tmpdir(), 'teamlab-outlook-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dir = join(root, 'cache'),
    output = join(root, 'board')
  mkdirSync(dir)
  const row: SeasonRow = {
    id: line.id,
    roles: {},
    choice: choices[0],
    candidates: 1,
    clear: 4,
    zero: 0,
    flawless: 2,
    bestAV: 193,
    bestTurn: null,
    score: 3807,
    sample: 4,
    damage300: 5000,
  }
  const foundRow = { ...row, id: found.id, sample: 1, choice: seasonChoices(target, found)[0] }
  const write = (folder: string, file: string, data: unknown) =>
    writeFileSync(join(folder, file), JSON.stringify(data))
  const publish = (revision: string, sample: number) => {
    const folder = join(output, revision)
    mkdirSync(join(folder, 'season'), { recursive: true })
    write(output, 'manifest.json', { version, revision, stamp: revision, errors: 0 })
    // 故意把优先队排在第二位，最后两项混沌历史列给出无效下标，确保不会重复推演。
    const slots = benchGrades.map(() => [0, 0, 0, 0, 0, 0, 0, 0, -1, -1])
    write(folder, 'benchPicks.json', {
      version,
      stamp: revision,
      picks: { [other.id]: slots, [line.id]: slots },
    })
    write(folder, 'seasonPicks.json', {
      stamps: { [target.id]: revision },
      findings: {
        items: [
          { node: target.id, tier: 0, line: found, row: foundRow },
          { node: target.id, tier: 0, line, row: { ...row, sample: 5 } },
        ],
      },
    })
    write(folder, 'season/' + target.id + '.json', {
      id: target.id,
      stamp: revision,
      version,
      samples: benchSamples,
      rows: [[{ ...row, sample, optimistic: { score: 12345 } }], [], [], []],
    })
  }
  publish('1700000000000-aaaaaaaa', 4)
  const order: string[] = []
  const simulate: typeof shot = (l, g, o, stage, sample, choice, optimistic, rescue, boost) => {
    assert.ok(optimistic)
    assert.equal(rescue, undefined)
    assert.equal(boost, undefined)
    order.push(l.id)
    if (stage === target.id) {
      assert.equal(g, 0)
      assert.equal(choice, l.id === found.id ? foundRow.choice : row.choice)
    } else {
      assert.equal(sample, 0)
      assert.equal(choice, undefined)
    }
    return {
      sample,
      score: stage === target.id ? 3000 : null,
      bestAV: 400,
      bestTurn: null,
      intact: false,
      wipe: false,
      kills: 3,
      damage300: 301,
    }
  }
  assert.equal(readOutlook(dir).season(line, 0, target, row), undefined)
  const initial = await runOutlook({ root: output, dir, limit: 2 }, simulate)
  assert.deepEqual(order, [line.id, line.id])
  assert.equal(initial.written, 2)
  assert.equal(initial.complete, false)
  const full = await runOutlook({ root: output, dir }, simulate)
  assert.equal(full.total, 2 * 4 * 8 + 2)
  assert.equal(full.written, full.total - 2)
  assert.equal(full.complete, true)
  const view = readOutlook(dir)
  const normal = view.bench(line, 0, benchModes[0], teamOutfits(line, '低')[0])
  assert.equal(normal?.length, 1)
  assert.equal(normal?.[0].sample, 0)
  assert.equal(view.bench(line, 0, 'hall-1037-upper', {}), undefined)
  const test = view.season(line, 0, target, row)!
  assert.equal(test.samples, 1)
  assert.equal(test.sample, 0)
  assert.equal(test.optimisticSample, 4)
  assert.equal(test.clear, 1)
  assert.equal(test.flawless, 0)
  assert.deepEqual(test.trials, [[3000, null, 400, 0]])
  assert.equal(view.season(found, 0, target, foundRow)?.optimisticSample, 1)
  assert.equal(view.season(line, 0, target, { ...row, sample: 2 }), undefined)
  assert.equal(row.score, 3807)
  const previous = readFileSync(join(dir, outlookFile), 'utf8')
  publish('1700000000001-bbbbbbbb', 4)
  assert.equal((await runOutlook({ root: output, dir }, simulate)).written, 0)
  assert.equal(readFileSync(join(dir, outlookFile), 'utf8'), previous)
  publish('1700000000002-cccccccc', 2)
  assert.equal((await runOutlook({ root: output, dir }, simulate)).written, 1)
  assert.equal(readOutlook(dir).season(line, 0, target, { ...row, sample: 2 })?.optimisticSample, 2)
  publish('1700000000003-dddddddd', 5)
  await assert.rejects(
    runOutlook({ root: output, dir }, (...args) => ({ ...simulate(...args), bossLeft: 0 })),
    /不合法/,
  )
  assert.equal(readOutlook(dir).season(line, 0, target, { ...row, sample: 5 }), undefined)

  // 损坏的乐观旁路不应连带阻断正式发布，也不能默默重写原文件。
  const broken = join(dir, outlookFile)
  writeFileSync(broken, '{')
  const fallback = readOutlook(dir)
  assert.equal(fallback.bench(line, 0, benchModes[0], {}), undefined)
  assert.equal(fallback.season(line, 0, target, row), undefined)
  await assert.rejects(runOutlook({ root: output, dir }, simulate), SyntaxError)
  assert.equal(readFileSync(broken, 'utf8'), '{')
})

test('逐靶取冠军同号速通，配装和编号独立失效，复查可区分均伤、推进和旧短窗', async (t) => {
  const original = monthly as unknown as SeasonIndex
  t.after(() => installDiscoveries(original.discoveries ?? [], original.defense, original.findings))
  const root = mkdtempSync(join(tmpdir(), 'teamlab-outlook-sprint-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const revision = '1700000000000-aaaaaaaa'
  const folder = join(root, revision)
  mkdirSync(folder)
  const json = (name: string, value: unknown) =>
    writeFileSync(join(folder, name), JSON.stringify(value))
  const meta = { version, stamp: revision, revision, errors: 0 }
  writeFileSync(join(root, 'manifest.json'), JSON.stringify(meta))
  json('seasonPicks.json', {})
  const options = teamOutfits(line, '高')
  const funded = options.findIndex((o) => o['#1510'] === '6')
  assert.ok(funded > 0)
  const picks = benchGrades.map((_, g) => [0, 0, 0, 0, g === 1 ? funded : 0, 0, 0, 0, 0, 0])
  json('benchPicks.json', { ...meta, picks: { [line.id]: picks } })
  const slots = picks[1].map((i) => options[i])
  const official: TierMark = {
    score: 60,
    marks: [],
    pressure: [],
    modes: benchModes.map((_, i) => ({
      front: 100,
      low: 80,
      high: 120,
      kills: 0,
      alive: 6,
      sprint: {
        bestAV: i === 1 ? null : 333,
        meanAV: i === 1 ? null : 410,
        clear: i === 1 ? 0 : 2,
        flawless: 0,
        wipe: 0,
        zero: 0,
        ...(i === 2 ? {} : { limit: 650, progress: i === 1 ? 0.83 : 1, sample: [4, 3, 0, 0][i] }),
      },
    })),
  }
  const writeBoard = (stamp = revision) =>
    json('team-scores.json', {
      ...meta,
      stamp,
      seed: benchSeed,
      samples: benchSamples,
      rows: [
        {
          id: line.id,
          tiers: benchGrades.map((_, g) =>
            g === 1 ? official : { ...official, optimistic: undefined },
          ),
        },
      ],
    })
  const args = { dir: root, root, tiers: [1] }
  const calls: number[] = []
  const simulate: typeof shot = (_, g, roles, stage, sample) => {
    calls.push(sample)
    assert.equal(g, 1)
    assert.deepEqual(roles, stage === sprintModes[0] ? options[funded] : options[0])
    return {
      sample,
      score: null,
      bestTurn: null,
      damage300: stage === benchModes[2] ? 90 : 110,
      bestAV: stage === sprintModes[1] ? null : 340,
      intact: true,
      wipe: false,
      kills: 0,
      ...(sprintModes.some((s) => s === stage)
        ? { limit: 650, progress: stage === sprintModes[1] ? 0.68 : 1 }
        : {}),
    }
  }
  writeBoard('wrong')
  await assert.rejects(runOutlook(args, simulate), /批次不一致/)
  writeBoard()
  assert.equal((await runOutlook(args, simulate)).written, 8)
  assert.deepEqual(calls, [0, 0, 0, 0, 4, 3, 0, 0])
  assert.equal((await runOutlook(args, simulate)).written, 0)
  const view = readOutlook(root)
  assert.equal(view.bench(line, 1, sprintModes[0], options[funded], 0), undefined)
  assert.equal(view.bench(line, 1, sprintModes[0], options[0], 4), undefined)
  const audit = outlookRanking(view)
  const projected = audit.bench(line, 1, official, slots, [100, 100, 100, 100])!
  assert.equal(projected.modes[0].sprint.sample, 4)
  assert.equal(projected.modes[0].sprint.samples, 1)
  assert.deepEqual(
    audit.review.map((r) => [r.metric, r.comparison, r.normalSample, r.sample]),
    [
      ['damage300', 'single-vs-mean', null, 0],
      ['clearAV', 'same-sample', 4, 4],
      ['progress', 'same-sample', 3, 3],
      ['clearAV', 'legacy-best', null, 0],
      ['clearAV', 'same-sample', 0, 0],
    ],
  )
  const progress = audit.review[2]
  assert.equal(progress.normal, null)
  assert.equal(progress.optimistic, null)
  assert.equal(progress.normalProgress, 0.83)
  assert.equal(progress.optimisticProgress, 0.68)
  official.optimistic = projected
  writeBoard()
  const task = roleTasks(root).tasks.find(
    (t) => t.optimistic && t.g === 1 && t.stage === sprintModes[0],
  )!
  assert.equal(task.optimisticSample, 4)
  assert.equal(task.key, roleKey(line, 1, task.stage, slots[4], true, 4))
  assert.notEqual(task.key, roleKey(line, 1, task.stage, slots[4], true))
  official.modes[0].sprint.sample = 1
  writeBoard()
  assert.equal(audit.bench(line, 1, official, slots, [100, 100, 100, 100]), undefined)
  assert.equal((await runOutlook(args, simulate)).written, 1)
  assert.equal(calls.at(-1), 1)

  // 同号历史短窗可回读；不能把缺失的全程样本当成正式 333 行动值通关的落后证据。
  const path = join(root, outlookFile)
  const cache = JSON.parse(readFileSync(path, 'utf8'))
  const short = { line, g: 1, stage: sprintModes[0], roles: slots[4], sample: 1 }
  delete cache.records[outlookKey(short)]
  cache.records[outlookKey(short, true)] = [null, null, null, 95, 1, 0, 0]
  writeFileSync(path, JSON.stringify(cache))
  const legacy = outlookRanking(readOutlook(root))
  const partial = legacy.bench(line, 1, official, slots, [100, 100, 100, 100])!
  assert.equal(partial.modes[0].sprint.limit, undefined)
  assert.ok(!partial.optimisticBelow.includes(sprintModes[0]))
  assert.equal((await runOutlook(args, simulate)).written, 1)
})
