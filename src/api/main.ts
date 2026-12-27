import { createServer, type ServerResponse } from 'node:http'
import { SimulationPool, defaultThreads } from './runner'
import { serveBoards } from './boardFiles'
import { gzip } from 'node:zlib'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { extname, relative, join } from 'node:path'
import { querySchema, version } from '../engine/model'
const port = Number(process.env.PORT ?? 8897)
const root = fileURLToPath(new URL('../web/', import.meta.url))
const files = new Map<string, Buffer>()
for (const file of readdirSync(root, { recursive: true, withFileTypes: true })) {
  if (file.isFile()) {
    const key = relative(root, join(file.parentPath, file.name))
    files.set('/' + key, readFileSync(root + key))
  }
}
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.csv': 'text/csv; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
}
function send(r: ServerResponse, code: number, data: unknown, compress = false) {
  if (r.destroyed || r.writableEnded) return
  const body = data instanceof Uint8Array ? data : JSON.stringify(data)
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    Vary: 'Accept-Encoding',
  }
  if (compress && body.length > 8192) {
    gzip(body, { level: 2 }, (err, result) => {
      if (r.destroyed || r.writableEnded) return
      r.writeHead(code, err ? headers : { ...headers, 'Content-Encoding': 'gzip' })
      r.end(err ? body : result)
    })
  } else {
    r.writeHead(code, headers)
    r.end(body)
  }
}
// 网页和健康检查只需静态资源。首个有效的独立 API 调用才启动兼容线程池。
const threads = defaultThreads()
let pool: SimulationPool | undefined
let pending = 0
const server = createServer(async (req, r) => {
  r.setHeader('X-Content-Type-Options', 'nosniff')
  r.setHeader('Referrer-Policy', 'same-origin')
  r.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
  )
  const path = req.url?.split('?')[0] ?? '/'
  if (path === '/api/boards' || path.startsWith('/api/boards/')) return serveBoards(req, r, path)
  if (req.method === 'GET' || req.method === 'HEAD') {
    if (path === '/api/health') return send(r, 200, { ok: true, version })
    const file = path === '/' ? '/index.html' : path
    const body = files.get(file)
    if (!body) return send(r, 404, { error: '找不到该资源' })
    r.writeHead(200, {
      'Content-Type': types[extname(file)] || 'application/octet-stream',
      'Cache-Control': file.startsWith('/assets/')
        ? 'public,max-age=86400,immutable'
        : file.startsWith('/icons/')
          ? 'public,max-age=86400'
          : 'no-cache',
      'Content-Length': body.length,
    })
    return r.end(body)
  }
  if (req.method !== 'POST' || path !== '/api/analyze') return send(r, 405, { error: '请求方式不支持' })
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    return send(r, 415, { error: '请使用 JSON' })
  if (pending >= threads + 6) return send(r, 503, { error: '队列已满，请稍后再试' })
  try {
    const chunks: Buffer[] = []
    let size = 0
    for await (const part of req) {
      size += part.length
      if (size > 32768) return send(r, 413, { error: '输入过大' })
      chunks.push(part)
    }
    const result = querySchema.safeParse(JSON.parse(Buffer.concat(chunks).toString()))
    if (!result.success)
      return send(r, 400, {
        error: '配置超出范围，请检查数值和队员是否重复',
        field: result.error.issues[0].path.join('.'),
      })
    if (pending >= threads + 6) return send(r, 503, { error: '队列已满，请稍后再试' })
    const param = new URL(req.url!, 'http://localhost').searchParams.get('estimate')
    const quick = param !== null,
      precision = Number(param)
    if (quick && (![1, 2, 5].includes(precision) || result.data.scan || result.data.pair))
      return send(r, 400, { error: '快速预估仅支持队伍与关卡，目标误差为 1、2 或 5%' })
    const compression = /(?:^|,)\s*gzip\s*(?:,|$)/i.test(req.headers['accept-encoding'] ?? '')
    const controller = new AbortController()
    const cancel = () => controller.abort()
    r.once('close', cancel)
    const deadline = setTimeout(cancel, 70000)
    pending++
    try {
      pool ??= new SimulationPool(new URL('./job.mjs', import.meta.url), threads)
      const payload = await pool.json(
        result.data,
        quick ? precision : null,
        controller.signal,
        req.headers['x-hsr-rounds'] === '1',
      )
      send(r, 200, payload, compression)
    } catch {
      controller.abort()
      send(r, 503, { error: '推演未完成，请降低样本数或改用快速预估' })
    } finally {
      clearTimeout(deadline)
      r.off('close', cancel)
      pending--
    }
  } catch {
    send(r, 400, { error: '无法解析此配置' })
  }
})
server.requestTimeout = 30000
server.headersTimeout = 10000
server.listen(port, '127.0.0.1', () => console.log('星轨推演室监听本机端口 ' + port))
