import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import {
  collectRoles,
  readRoleFeed,
  roleKey,
  roleFile,
  roleSchema,
  type RoleSample,
} from '../scripts/boardRoleFeed'
import { installDiscoveries, lineupById } from '../src/engine/lineups'
import type { SeasonIndex } from '../src/engine/benchWinners'
import monthly from '../src/engine/seasonPicks.json'
import { baseStages, shot, type Log, type Shot } from '../scripts/boardRound'
import { outlookFile, outlookKey, readOutlook, runOutlook } from '../scripts/board-outlook'
import { outlookRanking } from '../scripts/outlookRanking'
import { sampleBoard } from '../scripts/board-roles'
import { resolve, version } from '../src/engine/model'
import { run, optimize } from '../src/engine/rotation'
import { invested, teamOutfits } from '../src/engine/benchKits'
import { outfitStars } from '../src/engine/teamBudget'
import {
  benchModes,
  benchGrades,
  benchSeed,
  benchSamples,
  sprintModes,
  buildParty,
  pressureStages,
  type TierMark,
} from '../src/engine/teamBench'

const line = lineupById.get('wolf-aha')!
const kits = teamOutfits(line, '高')
const options = [kits[0], kits.find(invested)!]
const kit = (k: number) =>
  line.team.map((id) => outfitStars(id, '高', options[k]) + '/' + (options[k][id] ?? 'main'))
const picks = (k: number): number[] => Array(10).fill(k)
const key = (stage: string, k = 0, optimistic = false) =>
  roleKey(line, 1, stage, options[k], optimistic)
function sample(n: number, av: number | null = null): RoleSample {
  return [n, 2, 3, 4, 0, 8, 0, n, n + 9, av]
}
function mark(front = 110): TierMark {
  return {
    score: 90,
    marks: [90, 90, 90, 90],
    pressure: [],
    modes: benchModes.map(() => ({
      front,
      low: front - 10,
      high: front + 10,
      kills: 1,
      alive: 2,
      samples: 2,
      sprint: {
        meanAV: 121,
        bestAV: 70.012345,
        clear: 2,
        flawless: 2,
        wipe: 0,
        zero: 0,
      },
    })),
  }
}
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'board-roles-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, roleFile)
  return {
    dir,
    save(records: Record<string, unknown>, schema = roleSchema) {
      writeFileSync(path, JSON.stringify({ schema, records }))
      return readRoleFeed(dir)
    },
  }
}

test('输出和速通独立取各自冠军装，分金、原配和乐观数据按实装区分', (t) => {
  const { save } = fixture(t)
  const board = mark(210)
  board.variants = {
    base: { mark: mark(), picks: picks(0) },
    gold: { mark: mark(210), picks: picks(1) },
  }
  board.optimistic = mark(310)
  const best = 70.012345
  const attach = save({
    [key(benchModes[0])]: [sample(100), sample(102), sample(200)],
    [key(benchModes[0], 1)]: [sample(200), sample(202)],
    [key(benchModes[0], 1, true)]: [sample(301), sample(999)],
    [key(sprintModes[0])]: [sample(9, 70.012344), null, sample(42, best)],
    [key(sprintModes[0], 1)]: [sample(11, 120), sample(13, 110)],
  })
  const original = structuredClone(board.modes)
  attach(line, 1, board, options, [...picks(1).slice(0, 4), ...picks(0).slice(4)])
  assert.deepEqual(board.modes, original)
  assert.deepEqual(
    board.roles?.map((s) => s?.total ?? null),
    [210, null, null, null, 51, null, null, null],
  )
  assert.deepEqual(board.roles?.[0]?.kit, kit(1))
  assert.deepEqual(board.roles?.[4], {
    kit: kit(0),
    samples: 1,
    best: true,
    total: 51,
    damage: [42, 2, 3, 4],
    protect: [0, 8, 0, 42],
  })
  assert.deepEqual(board.variants.base.mark.roles?.[0], {
    kit: kit(0),
    samples: 2,
    total: 110,
    damage: [101, 2, 3, 4],
    protect: [0, 8, 0, 101],
  })
  assert.equal(board.variants.gold.mark.roles?.[4]?.total, 21)
  assert.equal(board.variants.gold.mark.roles?.[4]?.best, undefined)
  assert.equal(board.optimistic.roles?.[0]?.total, 310)
  assert.deepEqual(board.optimistic.roles?.[0]?.kit, kit(1))
  assert.equal(board.optimistic.roles?.[4], null)
  save({})(line, 1, board, options, picks(0))
  for (const entry of [board, board.variants.base.mark, board.variants.gold.mark, board.optimistic])
    assert.equal(entry.roles, undefined)
})

test('增量发布不挪动缺号样本，待更新、版本不兼容或更换实装时清除旧定位', (t) => {
  const { dir, save } = fixture(t)
  const board = mark()
  const rows = {
    [key(benchModes[1])]: [null, sample(101), sample(105)],
    [key(benchModes[2])]: [sample(-1), [1, 2]],
    [key(benchModes[3])]: [sample(90), sample(92)],
  }
  const attach = save(rows)
  attach(line, 1, board, options, picks(0))
  assert.equal(board.roles?.[1]?.samples, 1)
  assert.equal(board.roles?.[1]?.total, 110)
  assert.equal(board.roles?.[2], null)
  assert.equal(board.roles?.[3], null)
  attach(line, 1, board, options, picks(1))
  assert.equal(board.roles, undefined)
  attach(line, 1, board, options, picks(0))
  board.tested = 0
  attach(line, 1, board, options, picks(0))
  assert.equal(board.roles, undefined)
  board.tested = 1
  attach(line, 1, board, options, picks(0))
  save(rows, 'roles-0')(line, 1, board, options, picks(0))
  assert.equal(board.roles, undefined)
  attach(line, 1, board, options, picks(0))
  rmSync(join(dir, roleFile))
  readRoleFeed(dir)(line, 1, board, options, picks(0))
  assert.equal(board.roles, undefined)
})

function observation(i: number, row: RoleSample): Shot {
  return {
    sample: i,
    role: row,
    score: null,
    bestTurn: null,
    bestAV: row[9],
    damage300: row[8],
    intact: true,
    wipe: false,
    kills: 1,
  }
}

test('常规八靶随正式战斗记录贡献，不改计分，不向实关写入贡献', () => {
  const stage = benchModes[0]
  const raw = buildParty({ ...line, roles: options[0] }, stage, '高')
  const units = raw.team.map(resolve)
  const ref = run(raw, units, optimize(raw, units), 0)
  const result = shot(line, 1, options[0], stage, 0)
  assert.equal(result.damage300, ref.damage300)
  assert.equal(result.bestAV, ref.combat!.clearAV)
  assert.deepEqual(
    result.role?.slice(0, 4),
    ref.units.map((u) => Math.round(u.damage)),
  )
  assert.equal(result.role?.[8], Math.round(result.damage300))
  const sprint = shot(line, 1, options[0], sprintModes[0], 0, undefined, true)
  assert.equal(sprint.role?.[9], sprint.bestAV)
  assert.equal(shot(line, 1, options[0], pressureStages[0], 0).role, undefined)
})

test('只保留胜出装配。正式记录优先，旧日志按缺失样本编号补齐，乐观与变体不串用', (t) => {
  const { dir, save } = fixture(t)
  const board = mark(210)
  board.variants = {
    base: { mark: mark(), picks: picks(0) },
    gold: { mark: mark(210), picks: picks(1) },
  }
  board.optimistic = mark(310)
  const log: Log = {
    id: line.id,
    tier: 1,
    ready: {},
    nodes: {},
    core: [100, 200, 300].map((n) =>
      [0, 1].map((i) =>
        baseStages.map((_, j) =>
          observation(i, sample(n + i * 2, j === 4 && i === 1 ? 70.012345 : null)),
        ),
      ),
    ),
  }
  const current = picks(1)
  delete log.core[1][0][0].role
  log.core[0][1][1].damage300 = 999
  const direct = collectRoles(log, current, board.variants)
  assert.equal(direct?.size, 16)
  const projected = [sample(301)]
  readRoleFeed(dir)(line, 1, board, options, current, direct, projected)
  assert.equal(board.roles?.[0]?.samples, 1)
  assert.equal(board.roles?.[0]?.total, 211)
  assert.equal(board.roles?.[4]?.best, true)
  assert.equal(board.variants.base.mark.roles?.[1]?.samples, 1)
  assert.equal(board.variants.base.mark.roles?.[0]?.total, 110)
  assert.equal(board.optimistic.roles?.[0]?.total, 310)
  assert.equal(board.optimistic.roles?.[1], null)
  const attach = save({
    [key(benchModes[0], 1)]: [sample(200), sample(999)],
    [key(benchModes[1], 1)]: [sample(999), sample(999)],
    [key(benchModes[0], 1, true)]: [sample(999)],
  })
  attach(line, 1, board, options, current, direct, projected)
  assert.equal(board.roles?.[0]?.total, 210)
  assert.equal(board.roles?.[1]?.total, 210)
  assert.equal(board.optimistic.roles?.[0]?.total, 310)
  assert.equal(board.variants.gold.mark.roles?.[0]?.total, 210)
  assert.equal(board.variants.base.mark.optimistic, undefined)
  assert.equal(board.variants.gold.mark.optimistic, undefined)
})

test('乐观新记录保留定位，旧七项记录和坏定位均沿用成绩，无须追加推演', async (t) => {
  // 模拟发布会装载临时名册，同进程的其他测试仍应读随包名册。
  const original = monthly as unknown as SeasonIndex
  t.after(() => installDiscoveries(original.discoveries ?? [], original.defense, original.findings))
  const { dir } = fixture(t)
  const revision = '1700000000000-aaaaaaaa'
  const folder = join(dir, revision)
  mkdirSync(folder)
  const meta = { version, revision, stamp: revision, errors: 0 }
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(meta))
  writeFileSync(
    join(folder, 'benchPicks.json'),
    JSON.stringify({ ...meta, picks: { [line.id]: [[], picks(0)] } }),
  )
  writeFileSync(join(folder, 'seasonPicks.json'), '{}')
  const args = { root: dir, dir, tiers: [1] }
  const first = await runOutlook(args, () => observation(0, sample(301)))
  assert.equal(first.written, 8)
  const path = join(dir, outlookFile)
  const cache = JSON.parse(readFileSync(path, 'utf8'))
  const packed = (stage: string) =>
    cache.records[outlookKey({ line, g: 1, stage, roles: options[0], sample: 0 })]
  packed(benchModes[1]).pop()
  packed(benchModes[2])[7] = sample(999)
  writeFileSync(path, JSON.stringify(cache))
  const next = await runOutlook(args, () => assert.fail('不应重复推演'))
  assert.equal(next.written, 0)
  const projected: (RoleSample | undefined)[] = []
  const board = mark()
  const view = outlookRanking(readOutlook(dir))
  board.optimistic = view.bench(
    line,
    1,
    board,
    Array(8).fill(options[0]),
    Array(4).fill(100),
    projected,
  )
  assert.ok(board.optimistic)
  readRoleFeed(dir)(line, 1, board, options, picks(0), undefined, projected)
  assert.equal(board.roles, undefined)
  assert.equal(board.optimistic.roles?.[0]?.total, 310)
  assert.equal(board.optimistic.roles?.[1], null)
  assert.equal(board.optimistic.roles?.[2], null)
  assert.equal(board.optimistic.modes[2].front, 310)
})

test('同耗时最快场只认实际编号，缺号和超出发布进度的记录不能替代', (t) => {
  const { save } = fixture(t)
  const board = mark()
  const sprint = board.modes[0].sprint
  sprint.sample = 3
  const apply = (records: (RoleSample | null)[]) => {
    save({ [key(sprintModes[0])]: records })(line, 1, board, options, picks(0))
    return board.roles![4]!
  }
  const rows = [sample(10, sprint.bestAV), null, null, sample(40, sprint.bestAV)]
  assert.equal(apply(rows).total, 49)
  assert.equal(apply(rows).best, true)
  assert.equal(apply(rows.slice(0, 3)).best, undefined)
  sprint.samples = 3
  assert.equal(apply(rows).best, undefined)
  delete sprint.sample
  assert.equal(apply(rows).total, 19)
})

test('个人贡献补采定向跳到正式冠军，同号乐观独立缓存，切换编号填空位且不反复补算', async (t) => {
  const original = monthly as unknown as SeasonIndex
  t.after(() => installDiscoveries(original.discoveries ?? [], original.defense, original.findings))
  const { dir } = fixture(t)
  const revision = '1700000000000-aaaaaaaa'
  const folder = join(dir, revision)
  mkdirSync(folder)
  const meta = { version, revision, stamp: revision, errors: 0 }
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(meta))
  writeFileSync(join(folder, 'seasonPicks.json'), '{}')
  writeFileSync(
    join(folder, 'benchPicks.json'),
    JSON.stringify({ ...meta, picks: { [line.id]: benchGrades.map(() => picks(0)) } }),
  )
  const marks = benchGrades.map(() => mark())
  const normal = marks[1]
  const optional = mark()
  normal.optimistic = optional
  const winner = normal.modes[0].sprint
  const estimate = optional.modes[0].sprint
  const point = sprintModes[0]
  const calls: string[] = []
  const update = async () => {
    writeFileSync(
      join(folder, 'team-scores.json'),
      JSON.stringify({
        ...meta,
        samples: benchSamples,
        seed: benchSeed,
        rows: [{ id: line.id, tiers: marks }],
      }),
    )
    calls.length = 0
    await sampleBoard(
      dir,
      dir,
      () => false,
      Infinity,
      ({ optimistic, g, stage }, id) => {
        if (g === 1 && stage === point) calls.push((optimistic ? 'o' : 'n') + id)
        return sample(id * 10, 70.012345)
      },
    )
    return [...calls].sort()
  }
  winner.sample = estimate.sample = 4
  assert.deepEqual(await update(), ['n4', 'o4'])
  assert.deepEqual(await update(), [])
  const load = () => JSON.parse(readFileSync(join(dir, roleFile), 'utf8')).records
  const formal = key(point)
  assert.deepEqual(load()[formal], [null, null, null, null, sample(40, winner.bestAV)])
  winner.sample = estimate.sample = 1
  assert.deepEqual(await update(), ['n1', 'o1'])
  assert.equal(load()[formal][4][0], 40)
  readRoleFeed(dir)(line, 1, normal, options, picks(0))
  assert.equal(normal.roles![4]?.total, 19)
  assert.equal(optional.roles![4]?.total, 19)
  // 转为无通关记录，需要全体样本均值，之前的缺号只能逐一填回对应位置。
  winner.bestAV = null
  assert.deepEqual(await update(), ['n0', 'n2', 'n3', 'n5'])
  assert.deepEqual(await update(), [])
})
