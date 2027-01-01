import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { prepareTransfers, readTransferManifest } from '../scripts/boardTransfers'
import { smallerCatalog } from '../scripts/boardViews'
import { applyBoardPatch } from '../src/engine/boardPatch'
import type { BoardManifest } from '../src/engine/liveBoard'

const team = 'team-scores.json'
test('探索记录让目录差异超过原长度的一半时仍比较实际传输体积', () => {
  const shared = Array.from({ length: 300 }, (_, i) => String(i).padStart(5, '0')).join('')
  const changes = '发现阵容'.repeat(500)
  const full = shared + changes
  assert.ok(changes.length > full.length / 2)
  assert.ok(smallerCatalog(changes, full))
  assert.ok(!smallerCatalog(shared, shared + 'x'))
  assert.ok(!smallerCatalog(full, full))
})
const node = 'season/as-3023-4-3.json'
const digest = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex')
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'))
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'transfer-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return (revision: string, score = 1) => {
    const folder = join(dir, revision)
    const manifest = { active: true, revision, version: 'v', stamp: String(score) } as BoardManifest
    mkdirSync(join(folder, 'season'), { recursive: true })
    const rows = Array.from({ length: 48 }, (_, i) => ({ id: '角色-' + i, score: i ? i : score }))
    writeFileSync(join(folder, team), JSON.stringify({ stamp: manifest.stamp, rows }) + '\n')
    writeFileSync(join(folder, node), JSON.stringify({ rows: [rows, [], [], []] }) + '\n')
    for (const f of ['benchPicks.json', 'seasonPicks.json', 'outfit-scores.json'])
      writeFileSync(join(folder, f), '{}')
    return { folder, manifest }
  }
}

test('首次升级可读旧版，无变化批次不落盘，跨批次还原整榜和单节点', (t) => {
  const make = fixture(t)
  const start = make('one')
  const two = make('two', 2)
  const progress = make('three', 2)
  const end = make('four', 3)
  const releases = [start, two, progress, end]
  const old = digest(join(start.folder, team))
  for (const [i, { folder, manifest }] of releases.entries()) {
    if (i > 0) manifest.transfer = prepareTransfers(folder, manifest, releases[i - 1])
  }
  assert.equal(digest(join(start.folder, team)), old)
  assert.equal(existsSync(join(progress.folder, 'delta')), false)
  const { history, files } = end.manifest.transfer!
  assert.deepEqual(
    history.map((h) => h.revision),
    ['four', 'three', 'two'],
  )
  assert.deepEqual(history[1].changes, {})
  for (const path of [team, node]) {
    let actual = read(join(start.folder, path))
    let base = digest(join(start.folder, path))
    for (const { revision, changes } of history.slice().reverse()) {
      if (!changes[path]) continue
      const [before, after, patch] = changes[path]
      const file = join(start.folder, '..', revision, 'delta', path)
      assert.equal(before, base)
      assert.equal(digest(file), patch)
      actual = applyBoardPatch(actual, read(file))
      base = after
    }
    assert.equal(base, files[path])
    assert.equal(base, digest(join(end.folder, path)))
    assert.deepEqual(actual, read(join(end.folder, path)))
  }
})

test('历史限五轮，增删节点和大变动省略补丁，换版重建基准', (t) => {
  const make = fixture(t)
  let prev = make('one')
  prev.manifest.transfer = prepareTransfers(prev.folder, prev.manifest)
  assert.equal(prev.manifest.transfer.history.length, 0)
  for (let i = 0; i < 7; i++) {
    const next = make('new' + i, i)
    next.manifest.transfer = prepareTransfers(next.folder, next.manifest, prev)
    prev = next
  }
  assert.deepEqual(
    prev.manifest.transfer!.history.map((h) => h.revision),
    ['new6', 'new5', 'new4', 'new3', 'new2'],
  )
  const { folder, manifest } = make('roll')
  const extra = 'season/hall-1037-upper.json'
  writeFileSync(join(folder, team), JSON.stringify({ text: '换期'.repeat(400) }))
  writeFileSync(join(folder, extra), '{}')
  writeFileSync(join(folder, 'season', 'secret.json'), 'private')
  rmSync(join(folder, node))
  const { history, files } = prepareTransfers(folder, manifest, prev)
  assert.equal(files['season/secret.json'], undefined)
  assert.equal(history[0].changes[team][2], '')
  assert.deepEqual(history[0].changes[node], [prev.manifest.transfer!.files[node], '', ''])
  assert.deepEqual(history[0].changes[extra], ['', files[extra], ''])
  assert.equal(existsSync(join(folder, 'delta')), false)
  assert.deepEqual(prepareTransfers(folder, { ...manifest, version: 'v2' }, prev).history, [])
})

test('拒绝非法旧版路径及写回同一目录', (t) => {
  const { folder, manifest } = fixture(t)('old')
  const file = join(folder, 'manifest.json')
  writeFileSync(file, JSON.stringify({ ...manifest, revision: '../invalid' }))
  assert.throws(() => readTransferManifest(file))
  assert.throws(() => prepareTransfers(folder, { ...manifest, revision: 'new' }, { folder, manifest }))
})

test('准备目录禁止通过符号链接读榜单或写补丁', { skip: process.platform === 'win32' }, (t) => {
  const make = fixture(t)
  const prev = make('original')
  const { folder, manifest } = make('linked', 2)
  symlinkSync(prev.folder, join(folder, 'delta'))
  assert.throws(() => prepareTransfers(folder, manifest, prev))
  rmSync(join(folder, node))
  symlinkSync(join(prev.folder, node), join(folder, node))
  assert.throws(() => prepareTransfers(folder, manifest))
})
