import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { boardData, transferChain } from '../src/engine/boardDelivery'
import type { BoardManifest, BoardTransfer } from '../src/engine/liveBoard'

const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const name = 'season/as-3023-4-3.json'

test('只从内容相同的基准衔接至多五次变化，中间未变的批次不请求', () => {
  const index: BoardTransfer = {
    v: 1,
    files: { [name]: sha('f') },
    history: ['f', 'e', 'd', 'c', 'b', 'a'].map((revision, i) => ({
      revision,
      changes: { [name]: [sha('edcba0'[i]), sha(revision), sha('patch')] },
    })),
  }
  assert.deepEqual(transferChain(index, name, sha('f')), [])
  assert.equal(transferChain(index, name, sha('0')), undefined)
  assert.equal(transferChain(index, name, sha('a'))?.length, 5)
  index.history.splice(1, 0, { revision: 'progress', changes: {} })
  assert.deepEqual(
    transferChain(index, name, sha('c'))?.map((x) => x.revision),
    ['d', 'e', 'f'],
  )
  index.history[2].revision = '../invalid'
  assert.equal(transferChain(index, name, sha('c')), undefined)
  index.history[2].revision = 'e'
  index.history[2].changes[name][1] = sha('other')
  assert.equal(transferChain(index, name, sha('c')), undefined)
})

test('并发合并，断网后不覆盖旧内容，失效的补丁按文件降级，再次重试绕过损坏的 HTTP 缓存', async (t) => {
  const before = '{"count":1}'
  const after = '{"count":2}'
  const make = (revision: string, hash: string): Pick<BoardManifest, 'revision' | 'transfer'> => ({
    revision,
    transfer: {
      v: 1,
      files: { [name]: hash },
      history: [{ revision, changes: { [name]: [sha(before), hash, sha('patch')] } }],
    },
  })
  const get = (manifest: ReturnType<typeof make>) => boardData(name, manifest.revision, { manifest })
  const a = make('A', sha(before)),
    b = make('B', sha(after))
  const calls: string[] = []
  let offline = false
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    calls.push(url)
    if (offline) throw Error('offline')
    if (url.includes('/delta/')) return new Response('', { status: 404 })
    if (url.includes('/A/')) return new Response(before)
    if (options.cache !== 'reload') return new Response('broken')
    return new Response(after)
  })
  const [first, second] = await Promise.all([get(a), get(a)])
  assert.equal(first, second)
  assert.equal(calls.length, 1)
  offline = true
  await assert.rejects(get(b), /offline/)
  assert.equal(await get(a), first)
  assert.equal(calls.length, 3)
  offline = false
  assert.deepEqual(await get(b), { count: 2 })
  assert.deepEqual(first, { count: 1 })
  assert.deepEqual(calls.slice(-2), ['/api/boards/B/delta/' + name, '/api/boards/B/' + name])
})

test('单关转整套只补缺档，整表摘要不符时回退，冷启动不拆四份', async (t) => {
  const calls: string[] = []
  const bodies = new Map<string, string>()
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const path = url.slice('/api/boards/round/'.length)
    calls.push(path)
    return new Response(bodies.get(path), { status: bodies.has(path) ? 200 : 404 })
  })
  for (const id of ['reuse', 'mismatch', 'cold']) {
    const full = 'season/' + id + '.json'
    const rows = [[1], [2], [3], [4]]
    const node = { id, rows, samples: 6 }
    bodies.set(full, JSON.stringify(node) + '\n')
    const files = rows.map((_, tier) => 'views/node-' + tier + '-' + id + '.json')
    for (const [tier, path] of files.entries())
      bodies.set(
        path,
        JSON.stringify({ ...node, tier, rows: id === 'mismatch' && tier === 2 ? [999] : rows[tier] }),
      )
    const manifest = {
      revision: 'round',
      transfer: {
        v: 1 as const,
        history: [],
        files: Object.fromEntries([...bodies].map(([path, content]) => [path, sha(content)])),
      },
    }
    const read = (file: string) => boardData(file, manifest.revision, { manifest })
    if (id !== 'cold') await read(files[1])
    calls.length = 0
    assert.deepEqual(await read(full), node)
    assert.deepEqual(await read(full), node)
    const missing = files.filter((_, i) => i !== 1)
    const expected = id === 'cold' ? [full] : id === 'reuse' ? missing : [...missing, full]
    assert.deepEqual(calls.sort(), expected.sort())
  }
})
