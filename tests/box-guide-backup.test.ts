import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { autoVersion } from '../src/engine/auto'
import { makeQueue, type GuideGrade, type TestRow } from '../src/engine/boxGuide'
import { lineupById } from '../src/engine/lineups'
import { version } from '../src/engine/model'
import { setHero, setConeCount } from '../src/engine/personalBox'
import type { SeasonTrial } from '../src/engine/seasonRanking'
import { seasonTargets, type SeasonTarget } from '../src/engine/seasonTargets'
import { currentGuideRows, gearRevision, guideRevision, staleTeam } from '../src/ui/boxGuideCache'
import { inspectGuideBackup, packGuideRow, unpackGuideRow } from '../src/ui/boxGuideBackup'
import { exportBox, readBox, readBoxBackup } from '../src/ui/boxSession'

const session = readBox(readFileSync('examples/demo-box.json', 'utf8'))!
const { box } = session
const sample: Record<SeasonTarget['mode'], SeasonTrial> = {
  moc: [null, 2, 370.03, 1],
  pf: [25120, null, null, 1],
  as: [3600, null, 400, 1],
  king: [1, 5, 699.8, 1],
}
function fixture(target: SeasonTarget, grade: GuideGrade, n: number, id = 'luna-concert'): TestRow {
  const line = lineupById.get(id)!
  const [draft] = makeQueue({ box, grade, known: {}, depth: 'quick', lists: [[{ line, target }]] })[0]
  return {
    ...draft,
    trials: Array.from({ length: n }, () => sample[target.mode]),
    damage: Array.from({ length: n }, (_, i) => 1250000.75 + i),
  }
}

test('王棋轮盘校准只让对应关卡旧记录失效', () => {
  const ids = ['1003', '1306', '1217', '1102']
  assert.ok(staleTeam(ids, 5, 'king-48-normal'))
  assert.ok(staleTeam(ids, 5, 'king-48-plight'))
  assert.ok(!staleTeam(ids, 5, 'peak-12-1'))
  assert.ok(!staleTeam(ids, gearRevision, 'king-48-normal'))
})

test('计伤更新重算欢愉及巡猎三月七队伍，保留无关队伍及新样本', () => {
  assert.ok(staleTeam(['1503', '1505'], 6, 'peak-12-1'))
  for (const id of ['1503', '1505', '1502', '8009', '1511', '1506', '1501', '1224']) {
    assert.ok(staleTeam([id], 8, 'king-48-normal'))
    assert.ok(staleTeam([id], 8, 'peak-12-1'))
    assert.ok(!staleTeam([id], gearRevision, 'king-48-normal'))
  }
  assert.ok(!staleTeam(['1306', '1410', '1415'], 8, 'king-48-normal'))
  assert.ok(!staleTeam(['1503', '1505'], gearRevision, 'king-48-normal'))
})

test('四种玩法的单场预筛和正式实测可以按原编号还原，保留奇缘、定位和否定的乐观建议', () => {
  const grades = ['低', '中', '高', '极高'] as const
  for (const [i, target] of seasonTargets.entries()) {
    const grade = grades[i % grades.length]
    const original = fixture(target, grade, (i % 6) + 1, i % 2 ? 'sparxie-aha' : 'luna-concert')
    const packed = JSON.parse(JSON.stringify(packGuideRow(original, false)))
    assert(!('config' in packed))
    const { row, retry } = unpackGuideRow(packed, box, grade)
    assert.equal(retry, false)
    assert.deepEqual(row, original)
  }
})

const node = seasonTargets.find((t) => t.mode === 'as')!
const source = fixture(node, '中', 2)
test('尚未加载动态榜时仍能恢复探索阵容，无建议和建议补测分别保留', () => {
  const found = { ...source, line: 'discovery-local-demo', name: '演示探索队' }
  assert(!lineupById.has(found.line))
  for (const flag of [undefined, true]) {
    const { row, retry } = unpackGuideRow(packGuideRow(found, flag), box, '中')
    assert.deepEqual(row, found)
    assert.equal(retry, flag)
  }
})

test('恢复逐套检查库存，拒绝缺失角色、缺失光锥和非法关卡或配装', () => {
  const packed = packGuideRow(source)
  const hero = source.config.team[0]
  const held = source.config.team.find((m) => box.cones[m.cone])!
  assert.throws(() => unpackGuideRow(packed, setHero(box, hero.id, null), '中'))
  assert.throws(() => unpackGuideRow(packed, setConeCount(box, held.cone, held.rank, 0), '中'))
  const [stage, choice, team] = JSON.parse(source.key)
  for (const key of [
    'not-json',
    JSON.stringify(['unknown', choice, team]),
    JSON.stringify([stage, 'unknown', team]),
    JSON.stringify([stage, choice, team.slice(1)]),
    JSON.stringify([stage, choice, [team[1], ...team.slice(1)]]),
    JSON.stringify([stage, choice, [[hero.id, 'unknown', hero.cone, hero.rank], ...team.slice(1)]]),
  ])
    assert.throws(() => unpackGuideRow({ ...packed, key }, box, '中'))
})

test('拒绝空样本、超出六场、伤害错位和损坏的统计', () => {
  const packed = packGuideRow(source)
  for (const patch of [
    { trials: [], damage: [] },
    { trials: Array(7).fill(sample.as), damage: Array(7).fill(1) },
    { damage: [1] },
    { damage: [-1, 2] },
    { trials: [sample.as, [3300, null, 700, 2]] },
    { retry: 'false' },
  ])
    assert.throws(() => unpackGuideRow({ ...packed, ...patch }, box, '中'))
})

test('库存备份维持旧格式，含试算的文件仍能由只读库存的工具载入', () => {
  const plain = exportBox(session)
  assert(!Object.hasOwn(JSON.parse(plain), 'guide'))
  assert.deepEqual(readBoxBackup(plain)?.session, session)
  const attachment = { rows: [packGuideRow(source, false)] }
  const full = exportBox(session, attachment)
  assert.deepEqual(readBox(full), session)
  assert.deepEqual(readBoxBackup(full)?.guide, attachment)
})

test('隐藏分修正只剔除旧银狼队，本机和备份都能复用其余队伍', () => {
  const wolf = fixture(node, '中', 6, 'wolf-aha')
  const prev = [source, wolf].map((row) => ({ ...row, gearRevision: 2 }))
  assert.deepEqual(currentGuideRows(prev, '中'), [prev[0]])
  const current = { ...wolf, gearRevision }
  assert.deepEqual(currentGuideRows([current], '中'), [current])
  const backup = {
    schema: 1,
    rules: [guideRevision, version, autoVersion, 2].join('/'),
    inventory: JSON.stringify(box),
    settings: { mode: 'as', scope: node.id, grade: '中' },
    groups: [{ grade: '中', rows: prev.map((r) => packGuideRow(r)) }],
  }
  const result = inspectGuideBackup(backup, box)
  assert.equal(result.skipped, 1)
  assert.equal(result.count, 1)
  assert.deepEqual(result.data.groups[0].rows, [packGuideRow(source)])
})
test('预览按档位统计场次，拒绝另一份库存、旧规则与同档重复记录', () => {
  const group = { grade: '中', rows: [packGuideRow(source, false)] }
  const guide = {
    schema: 1,
    rules: [guideRevision, version, autoVersion, gearRevision].join('/'),
    inventory: JSON.stringify(box),
    settings: { mode: 'as', scope: node.id, grade: '中' },
    groups: [group, { grade: '高', rows: [packGuideRow(fixture(node, '高', 6))] }],
  }
  const { count, runs } = inspectGuideBackup(guide, box)
  assert.deepEqual([count, runs], [2, 8])
  assert.throws(() => inspectGuideBackup(guide, setHero(box, '1213', 1)))
  assert.throws(() => inspectGuideBackup({ ...guide, rules: 'old' }, box))
  assert.throws(() => inspectGuideBackup({ ...guide, groups: [group, group] }, box))
  const duplicate = { ...group, rows: [...group.rows, ...group.rows] }
  assert.throws(() => inspectGuideBackup({ ...guide, groups: [duplicate] }, box))
})

test('海洋之诗修正只让海瑟音与昔涟同队的旧成绩失效', () => {
  const team = ['1410', '1415', '1005', '1307'] as [string, string, string, string]
  const inventory = team.reduce((b, id) => setHero(b, id, 0), box)
  const line = { ...lineupById.get('luna-concert')!, id: 'scout-ocean', team, roles: undefined }
  const [draft] = makeQueue({
    box: inventory,
    grade: '中',
    known: {},
    depth: 'quick',
    lists: [[{ line, target: node }]],
  })[0]
  const ocean = { ...draft, trials: [sample.as], damage: [100], gearRevision: 3 }
  const retained = { ...source, gearRevision: 3 }
  assert.deepEqual(currentGuideRows([ocean, retained], '中'), [retained])
  const backup = {
    schema: 1,
    rules: [guideRevision, version, autoVersion, 3].join('/'),
    inventory: JSON.stringify(inventory),
    settings: { mode: 'as', scope: node.id, grade: '中' },
    groups: [{ grade: '中', rows: [packGuideRow(ocean), packGuideRow(retained)] }],
  }
  const result = inspectGuideBackup(backup, inventory)
  assert.deepEqual([result.skipped, result.count], [1, 1])
  const current = { ...ocean, gearRevision }
  assert.deepEqual(currentGuideRows([current], '中'), [current])
})

test('入场追击修正只跳过旧版绯英队，缓存与备份保留其他队的实测', () => {
  const line = lineupById.get('evan-mc')!
  const inventory = line.team.reduce((b, id) => setHero(b, id, 0), box)
  const [draft] = makeQueue({
    box: inventory,
    grade: '中',
    known: {},
    depth: 'quick',
    lists: [[{ line, target: node }]],
  })[0]
  const fox = { ...draft, trials: [sample.as], damage: [100], gearRevision: 4 }
  const other = { ...source, gearRevision: 4 }
  assert.deepEqual(currentGuideRows([fox, other], '中'), [other])
  assert.equal(currentGuideRows([{ ...fox, gearRevision }], '中').length, 1)
  const backup = {
    schema: 1,
    rules: [guideRevision, version, autoVersion, 4].join('/'),
    inventory: JSON.stringify(inventory),
    settings: { mode: 'as', scope: node.id, grade: '中' },
    groups: [{ grade: '中', rows: [packGuideRow(fox), packGuideRow(other)] }],
  }
  const result = inspectGuideBackup(backup, inventory)
  assert.deepEqual([result.skipped, result.count], [1, 1])
})

test('广搜的爻光开场与原配分开缓存，备份保留开怪者及实际启用的秘技', () => {
  const line = lineupById.get('wolf-aha')!
  const rows = makeQueue({
    box,
    grade: '中',
    depth: 'wide',
    known: {},
    lists: [[{ line, target: node }]],
  }).flat()
  const next = rows.find((row) => row.config.encounter?.initiator === '1502')!
  assert.ok(next)
  assert.notEqual(next.key, rows[0].key)
  const original = { ...next, trials: [sample.as], damage: [123] }
  const { row } = unpackGuideRow(packGuideRow(original), box, '中')
  assert.deepEqual(row, original)
})

test('真珠各星魂均启用逐段减伤，旧试算和备份只跳过受影响的行', () => {
  const line = lineupById.get('evan-mc')!
  for (const revision of [7, 8])
    for (const rank of [4, 5, 6]) {
      const inventory = line.team.reduce((b, id) => setHero(b, id, id === '1503' ? rank : 0), box)
      const [draft] = makeQueue({
        box: inventory,
        grade: '中',
        known: {},
        depth: 'quick',
        lists: [[{ line, target: node }]],
      })[0]
      const row = { ...draft, trials: [sample.as], damage: [100], gearRevision: revision }
      const other = { ...source, gearRevision: revision }
      const expected = [other]
      assert.deepEqual(currentGuideRows([row, other], '中'), expected)
      assert.equal(currentGuideRows([{ ...row, gearRevision }], '中').length, 1)
      const result = inspectGuideBackup(
        {
          schema: 1,
          rules: [guideRevision, version, autoVersion, revision].join('/'),
          inventory: JSON.stringify(inventory),
          settings: { mode: 'as', scope: node.id, grade: '中' },
          groups: [{ grade: '中', rows: [packGuideRow(row), packGuideRow(other)] }],
        },
        inventory,
      )
      assert.equal(result.count, expected.length)
    }
})
