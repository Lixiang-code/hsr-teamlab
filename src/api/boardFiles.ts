import type { IncomingMessage, ServerResponse } from 'node:http'
import { constants } from 'node:fs'
import { createHash } from 'node:crypto'
import { open, readlink, realpath } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { acceptsGzip } from './assets'
import { createGzip } from 'node:zlib'
import { viewPattern } from '../engine/boardViews'
import type { BoardManifest } from '../engine/liveBoard'

const revisionPattern = /^[A-Za-z0-9_-]{1,64}$/
const filePattern =
  /^(?:delta\/)?(?:team-scores|outfit-scores|benchPicks|seasonPicks|season\/(?:hall|as|king|peak|pf)-[a-z0-9-]+)\.json$/
const inactive = Buffer.from('{"active":false}')

// 路由直接匹配未经解码的请求路径，不对用户输入做路径规范化或二次解码。
function resource(path: string) {
  const [revision, ...parts] = path.slice('/api/boards/'.length).split('/')
  const file = parts.join('/')
  const view = /^(?:delta\/)?views\/([^/]+)$/.exec(file)
  if (!revisionPattern.test(revision) || !(view ? viewPattern.test(view[1]) : filePattern.test(file)))
    return
  return revision + '/' + file
}

async function openPublished(directory: string, name: string) {
  const path = resolve(directory, name)
  // realpath 检查包括版本和 season 在内的目录，O_NOFOLLOW 保护末段。
  if ((await realpath(path)) !== path) throw Error()
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0))
  try {
    const stat = await file.stat()
    if (!stat.isFile() || !stat.size) throw Error()
    // Linux 上再核对已打开的文件，防止检查与打开之间父目录被换成指向别处的链接。
    if (process.platform === 'linux' && (await readlink('/proc/self/fd/' + file.fd)) !== path)
      throw Error()
    return {
      file,
      size: stat.size,
      key: [path, stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':'),
    }
  } catch (error) {
    await file.close()
    throw error
  }
}

// 重建只借用旧榜的发布批次做校验。进度过期、读取失败或已换榜时，照常提供榜单。
async function rebuildStatus(directory: string, revision: string): Promise<BoardManifest['rebuild']> {
  const { file, size } = await openPublished(directory, 'rebuild.json')
  try {
    if (size > 4096) return
    const row = JSON.parse(await file.readFile('utf8'))
    const { phase, updatedAt, done, total } = row
    const age = Date.now() - updatedAt
    if (row.revision !== revision || !Number.isSafeInteger(updatedAt) || age < -60000 || age > 600000)
      return
    if (phase === 'blocked' || phase === 'cutover') return { phase, updatedAt }
    if (phase !== 'base' && phase !== 'optimizers' && phase !== 'replay') return
    if (phase === 'optimizers' && done === undefined && total === undefined) return { phase, updatedAt }
    if (
      !Number.isSafeInteger(done) ||
      !Number.isSafeInteger(total) ||
      done < 0 ||
      total <= 0 ||
      done > total
    )
      return
    return { phase, updatedAt, done, total }
  } finally {
    await file.close()
  }
}

async function manifest(directory: string, knownFiles?: string | string[]) {
  const { file, size } = await openPublished(directory, 'manifest.json')
  try {
    if (size > 1024 * 1024) return inactive
    const buffer = await file.readFile()
    const data = JSON.parse(buffer.toString('utf8'))
    if (
      data?.active !== true ||
      typeof data.revision !== 'string' ||
      !revisionPattern.test(data.revision)
    )
      return inactive
    data.rebuild = await rebuildStatus(directory, data.revision).catch(() => undefined)
    if (data.transfer?.v === 1 && data.transfer.files) {
      // 同一组文件只需同步进度，避免每三分钟重发全部文件摘要和五批差异索引。
      data.fileSet = createHash('sha256').update(JSON.stringify(data.transfer.files)).digest('hex')
      if (knownFiles === data.fileSet) delete data.transfer
    }
    return Buffer.from(JSON.stringify(data))
  } finally {
    await file.close()
  }
}

// 文件仍逐次打开并校验。只保留最近成功发送的压缩结果，不缓存清单、文件句柄或未压缩大表。
const cache = new Map<string, Buffer>()
const cap = 12 * 1024 * 1024
let used = 0
function remember(key: string, data: Buffer) {
  if (cache.has(key) || data.length > cap) return
  while (used + data.length > cap) {
    const first = cache.keys().next().value!
    used -= cache.get(first)!.length
    cache.delete(first)
  }
  cache.set(key, data)
  used += data.length
}

export async function serveBoards(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  directory = process.env.HSR_BOARD_DIR,
) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Vary', 'Accept-Encoding')
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' })
    res.end('{"error":"请求方式不支持"}')
    return
  }
  const index = path === '/api/boards'
  const name = index ? undefined : resource(path)
  const input = directory && name ? await openPublished(directory, name).catch(() => null) : null
  if (!index && !input) {
    res.writeHead(404)
    res.end('{"error":"找不到该批次的榜单数据"}')
    return
  }
  try {
    // 不跨请求缓存清单。大快照只通过同一文件句柄流式读取，不进静态资源表。
    const body =
      index && directory
        ? await manifest(directory, req.headers['x-board-files']).catch(() => inactive)
        : inactive
    if (input) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    const gzip = acceptsGzip(req.headers['accept-encoding'] ?? '')
    if (gzip) res.setHeader('Content-Encoding', 'gzip')
    else res.setHeader('Content-Length', input?.size ?? body.length)
    const hit = input && gzip && cache.get(input.key)
    if (hit) {
      res.setHeader('Content-Length', hit.length)
      res.end(req.method === 'HEAD' ? undefined : hit)
      return
    }
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    const stream = input ? input.file.createReadStream() : Readable.from([body])
    if (!gzip) return await pipeline(stream, res)
    const zip = createGzip({ level: 2 })
    // 首次请求边传边收集，避免等整份榜单压缩完才开始下载。
    const chunks: Buffer[] = []
    let bytes = 0
    if (input)
      zip.on('data', (chunk: Buffer) => {
        bytes += chunk.length
        if (bytes <= cap) chunks.push(chunk)
        else chunks.length = 0
      })
    await pipeline(stream, zip, res)
    if (input && chunks.length) remember(input.key, Buffer.concat(chunks, bytes))
  } catch {
    // 客户端可能已断开，传输中也不能改回静态版本。
    res.destroy()
  } finally {
    await input?.file.close().catch(() => {})
  }
}
