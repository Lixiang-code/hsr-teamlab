import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import { sendAsset } from '../src/api/assets'
import { brotliCompressSync, brotliDecompressSync, gunzipSync } from 'node:zlib'

test('客户端脚本与离线成绩协商压缩，换版本不会以旧标签返回 304', async (t) => {
  let body = Buffer.from('星轨推演室'.repeat(400))
  const server = createServer((req, res) =>
    sendAsset(
      req,
      res,
      req.url!,
      'application/json',
      body,
      req.url?.startsWith('/assets/') ? brotliCompressSync(body) : undefined,
    ),
  )
  t.after(() => server.close())
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const get = (path: string, encoding: string, tag = '', method = 'GET') =>
    new Promise<{
      code?: number
      tag?: string
      content?: string
      cache?: string
      data: Buffer
      size: number
    }>((ok, fail) => {
      const req = request(
        {
          hostname: '127.0.0.1',
          port: address.port,
          method,
          path,
          headers: { 'Accept-Encoding': encoding, 'If-None-Match': tag },
        },
        (res) => {
          const chunks: Buffer[] = []
          res.on('data', (x) => chunks.push(x))
          res.on('end', () =>
            ok({
              code: res.statusCode,
              tag: res.headers.etag,
              content: res.headers['content-encoding'],
              cache: res.headers['cache-control'],
              data: Buffer.concat(chunks),
              size: Number(res.headers['content-length']),
            }),
          )
          res.on('error', fail)
        },
      )
      req.on('error', fail)
      req.end()
    })
  const file = '/team-scores.json'
  const [a, b] = await Promise.all([get(file, 'br, gzip'), get(file, 'gzip;q=0.5')])
  assert.equal(a.content, 'gzip')
  assert.equal(a.cache, 'no-cache')
  assert.ok(a.tag)
  assert.deepEqual(a.data, b.data)
  assert.deepEqual(gunzipSync(a.data), body)
  const plain = await get(file, 'gzip;q=0')
  assert.deepEqual(plain.data, body)
  assert.equal(plain.content, undefined)
  const head = await get(file, 'gzip', '', 'HEAD')
  assert.equal(head.size, a.data.length)
  assert.equal(head.data.length, 0)
  const same = await get(file, 'identity', '"stale", ' + a.tag)
  assert.equal(same.code, 304)
  assert.equal(same.data.length, 0)
  body = Buffer.from('第二版'.repeat(400))
  const updated = await get(file, 'gzip', a.tag)
  assert.notEqual(updated.tag, a.tag)
  assert.deepEqual(gunzipSync(updated.data), body)
  assert.match((await get('/assets/app-abc.js', 'gzip')).cache!, /immutable/)
  const br = await get('/assets/app-abc.js', 'gzip, br')
  assert.equal(br.content, 'br')
  assert.deepEqual(brotliDecompressSync(br.data), body)
  assert.equal((await get('/assets/app-abc.js', 'br;q=0, gzip')).content, 'gzip')
  assert.equal((await get('/assets/app-abc.js', 'br', '', 'HEAD')).size, br.data.length)
  assert.equal((await get('/icons/test.webp', 'gzip')).content, undefined)
})
