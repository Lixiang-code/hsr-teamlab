import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer, request, type IncomingHttpHeaders } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { gunzipSync } from 'node:zlib'
import { serveBoards } from '../src/api/boardFiles'

type Reply = { status: number; headers: IncomingHttpHeaders; body: Buffer }
async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(await realpath(tmpdir()), 'board-files-'))
  const root = join(dir, 'boards')
  const revision = 'R_2026-12-27'
  const release = join(root, revision)
  const index = join(root, 'manifest.json')
  await mkdir(join(release, 'season'), { recursive: true })
  let directory = root
  const server = createServer((req, res) => serveBoards(req, res, req.url!.split('?')[0], directory))
  t.after(async () => {
    server.close()
    await rm(dir, { recursive: true, force: true })
  })
  await new Promise<void>((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const port = address.port
  function read(suffix = '', method = 'GET', accept = 'identity', known = '') {
    return new Promise<Reply>((ok, fail) => {
      // 原样发送路径，避免 URL 解析器提前消去 .. 等非法段。
      const req = request(
        {
          host: '127.0.0.1',
          port,
          method,
          path: '/api/boards' + suffix,
          headers: { 'Accept-Encoding': accept, 'X-Board-Files': known },
        },
        (res) => {
          const chunks: Buffer[] = []
          res.on('error', fail)
          res.on('data', (chunk: Buffer) => chunks.push(chunk))
          res.on('end', () =>
            ok({
              status: res.statusCode!,
              headers: res.headers,
              body: Buffer.concat(chunks),
            }),
          )
        },
      )
      req.on('error', fail)
      req.end()
    })
  }
  return {
    dir,
    root,
    index,
    revision,
    release,
    read,
    disable: () => {
      directory = ''
    },
  }
}

test('动态清单即时读取，缺失、未启用或无效时只返回未启用标记', async (t) => {
  const { read, index, revision, disable } = await fixture(t)
  const fallback = async () => {
    const result = await read()
    assert.equal(result.status, 200)
    assert.equal(result.headers['cache-control'], 'no-store')
    assert.deepEqual(JSON.parse(result.body.toString()), { active: false })
  }
  await fallback()
  for (const value of [
    '{',
    '{"active": true}',
    null,
    { active: false, revision },
    { active: true, revision: '../x' },
    { active: true, revision: 'z'.repeat(65) },
  ]) {
    await writeFile(index, typeof value === 'string' ? value : JSON.stringify(value))
    await fallback()
  }
  for (const id of [revision, 'a'.repeat(64)]) {
    const data = { active: true, revision: id, version: 'demo', progress: 0.5 }
    await writeFile(index + '.tmp', JSON.stringify(data))
    await rename(index + '.tmp', index)
    assert.deepEqual(JSON.parse((await read()).body.toString()), data)
  }
  disable()
  await fallback()
})

test('重建只追加同批次的新鲜进度，不覆盖榜单、暴露内部信息或触发数据重传', async (t) => {
  const { root, index, read, revision } = await fixture(t)
  const path = join(root, 'rebuild.json')
  const transfer = { v: 1, files: { 'team-scores.json': 'a'.repeat(64) }, history: [] }
  const meta = { active: true, revision, completed: 12, transfer }
  await writeFile(index, JSON.stringify(meta))
  const first = JSON.parse((await read()).body.toString())
  const query = async () =>
    JSON.parse((await read('', 'GET', 'identity', first.fileSet)).body.toString())
  const plain = await query()
  assert.deepEqual(plain, { active: true, revision, completed: 12, fileSet: first.fileSet })
  const updatedAt = Date.now()
  const rebuild = { phase: 'replay', done: 10, total: 42, updatedAt }
  const save = (changes: object) =>
    writeFile(path, JSON.stringify({ revision, ...rebuild, ...changes }))
  await save({ job: 'private', reason: 'private' })
  assert.deepEqual(await query(), { ...plain, rebuild })
  await save({ phase: 'blocked', reason: 'private' })
  assert.deepEqual(await query(), { ...plain, rebuild: { phase: 'blocked', updatedAt } })
  for (const bad of [
    { revision: 'previous' },
    { phase: 'switched' },
    { updatedAt: updatedAt - 610000 },
    { updatedAt: updatedAt + 90000 },
    { done: 43 },
    { done: -1 },
    { total: 0 },
    { done: 2.4 },
    { total: '42' },
    { extra: 'a'.repeat(4096) },
  ]) {
    await save(bad)
    assert.deepEqual(await query(), plain)
  }
  await writeFile(path, '{')
  assert.deepEqual(await query(), plain)
  await save({})
  await writeFile(index, JSON.stringify({ ...meta, revision: 'next' }))
  assert.deepEqual(await query(), { ...plain, revision: 'next' })
  await rm(path)
  await writeFile(index, JSON.stringify({ ...meta, rebuild }))
  assert.deepEqual(await query(), plain)
})

test('允许已发布的榜单和节点文件，按请求协商压缩和 HEAD，不缓存错误', async (t) => {
  const { read, release, revision, disable } = await fixture(t)
  const data = Buffer.from(JSON.stringify({ content: '阵容'.repeat(4096) }))
  const path = '/' + revision + '/team-scores.json'
  const missing = await read(path)
  assert.equal(missing.status, 404)
  assert.equal(missing.headers['cache-control'], 'no-store')
  for (const file of [
    'team-scores.json',
    'outfit-scores.json',
    'benchPicks.json',
    'seasonPicks.json',
    'season/hall-1037-upper.json',
    'season/as-3022-4-1.json',
    'season/pf-2028-4-third.json',
    'season/king-48-plight.json',
    'season/peak-12-1.json',
  ]) {
    await writeFile(join(release, file), data)
    const reply = await read('/' + revision + '/' + file + '?v=123')
    assert.equal(reply.status, 200)
    assert.match(reply.headers['cache-control']!, /immutable/)
    assert.match(reply.headers['content-type']!, /application\/json/)
    assert.equal(reply.headers.vary, 'Accept-Encoding')
    assert.deepEqual(reply.body, data)
  }
  const compressed = await read(path, 'GET', 'br, gzip;q=0.8')
  assert.equal(compressed.headers['content-encoding'], 'gzip')
  assert.deepEqual(gunzipSync(compressed.body), data)
  const plain = await read(path, 'HEAD', 'gzip;q=0')
  assert.equal(plain.headers['content-encoding'], undefined)
  assert.equal(plain.headers['content-length'], String(data.length))
  assert.equal(plain.body.length, 0)
  const head = await read(path, 'HEAD', 'gzip')
  assert.equal(head.headers['content-encoding'], 'gzip')
  assert.equal(head.body.length, 0)
  assert.equal((await read(path, 'POST')).status, 405)
  assert.equal((await read('', 'PUT')).status, 405)
  disable()
  assert.equal((await read(path)).status, 404)
})

test('已知文件摘要时只发进度，补丁和完整文件使用同一目录白名单', async (t) => {
  const { read, index, release, revision } = await fixture(t)
  const transfer = { v: 1, files: { 'team-scores.json': 'a'.repeat(64) }, history: [] }
  await writeFile(index, JSON.stringify({ active: true, revision, completed: 1, transfer }))
  const first = JSON.parse((await read()).body.toString())
  assert.deepEqual(first.transfer, transfer)
  assert.match(first.fileSet, /^[a-f0-9]{64}$/)
  await writeFile(index, JSON.stringify({ active: true, revision, completed: 2, transfer }))
  const small = JSON.parse((await read('', 'GET', 'identity', first.fileSet)).body.toString())
  assert.equal(small.completed, 2)
  assert.equal(small.transfer, undefined)
  assert.equal(small.fileSet, first.fileSet)
  await mkdir(join(release, 'delta', 'season'), { recursive: true })
  for (const key of ['team-scores.json', 'season/as-3023-4-3.json', 'secret.json']) {
    await writeFile(join(release, 'delta', key), '["="]')
    const r = await read('/' + revision + '/delta/' + key, 'GET', 'gzip')
    if (key === 'secret.json') assert.equal(r.status, 404)
    else {
      assert.match(r.headers['cache-control']!, /immutable/)
      assert.equal(gunzipSync(r.body).toString(), '["="]')
    }
  }
  assert.equal((await read('/' + revision + '/delta/../team-scores.json')).status, 404)
})

test('拒绝非名单文件、异常路径、目录和失效批次，不向其他批次回退', async (t) => {
  const { dir, root, release, revision, read } = await fixture(t)
  for (const file of [
    join(dir, 'team-scores.json'),
    join(root, 'team-scores.json'),
    join(release, 'team-scores.json'),
    join(release, 'secret.json'),
    join(release, 'season', 'misc-1.json'),
  ])
    await writeFile(file, '{}')
  await mkdir(join(release, 'benchPicks.json'))
  const prefix = '/' + revision
  for (const requestPath of [
    '/',
    '/missing/team-scores.json',
    '/team-scores.json',
    '/../team-scores.json',
    '/%2e%2e/team-scores.json',
    prefix + '/secret.json',
    prefix + '/season/misc-1.json',
    prefix + '/season/../team-scores.json',
    prefix + '//team-scores.json',
    prefix + '/%2fteam-scores.json',
    prefix + '/benchPicks.json',
    prefix + '/team-scores.json/',
  ]) {
    const reply = await read(requestPath)
    assert.equal(reply.status, 404, requestPath)
    assert.ok(!reply.body.toString().includes(dir))
  }
})

test(
  '拒绝清单、版本目录、节点子目录和文件本身的符号链接',
  {
    skip: process.platform === 'win32',
  },
  async (t) => {
    const { dir, root, index, release, revision, read } = await fixture(t)
    const source = join(dir, 'team-scores.json')
    await writeFile(source, JSON.stringify({ active: true, revision }))
    await symlink(source, index)
    assert.deepEqual(JSON.parse((await read()).body.toString()), { active: false })
    await symlink(dir, join(root, 'linked'))
    assert.equal((await read('/linked/team-scores.json')).status, 404)
    await symlink(source, join(release, 'team-scores.json'))
    assert.equal((await read('/' + revision + '/team-scores.json')).status, 404)
    await writeFile(join(dir, 'peak-12-1.json'), '{}')
    await rm(join(release, 'season'), { recursive: true })
    await symlink(dir, join(release, 'season'))
    assert.equal((await read('/' + revision + '/season/peak-12-1.json')).status, 404)
  },
)

test('动态榜压缩缓存仅复用同一份已校验的文件，原位更新、替换和撤下均生效', async (t) => {
  const { read, release, revision } = await fixture(t)
  const name = join(release, 'team-scores.json')
  const path = '/' + revision + '/team-scores.json'
  const packed = async () => read(path, 'GET', 'gzip')
  const first = JSON.stringify({ value: 'A'.repeat(10000) })
  await writeFile(name, first)
  assert.equal(gunzipSync((await packed()).body).toString(), first)
  const hit = await packed()
  assert.equal(Number(hit.headers['content-length']), hit.body.length)
  assert.equal(gunzipSync(hit.body).toString(), first)
  const second = JSON.stringify({ value: 'B'.repeat(11000) })
  await writeFile(name, second)
  assert.equal(gunzipSync((await packed()).body).toString(), second)
  await writeFile(name + '.tmp', first)
  await rename(name + '.tmp', name)
  assert.equal(gunzipSync((await packed()).body).toString(), first)
  await rename(name, name + '.old')
  assert.equal((await packed()).status, 404)
})
