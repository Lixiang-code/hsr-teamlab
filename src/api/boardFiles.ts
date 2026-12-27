import type { IncomingMessage, ServerResponse } from 'node:http'
import { constants } from 'node:fs'
import { open, readlink, realpath } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGzip } from 'node:zlib'

const revisionPattern = /^[A-Za-z0-9_-]{1,64}$/
const filePattern =
  /^(?:team-scores|outfit-scores|benchPicks|seasonPicks|season\/(?:hall|as|king|peak|pf)-[a-z0-9-]+)\.json$/
const inactive = Buffer.from('{"active":false}')

// 路由直接匹配未经解码的请求路径，不对用户输入做路径规范化或二次解码。
function resource(path: string) {
  const [revision, ...parts] = path.slice('/api/boards/'.length).split('/')
  const file = parts.join('/')
  if (!revisionPattern.test(revision) || !filePattern.test(file)) return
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
    return { file, size: stat.size }
  } catch (error) {
    await file.close()
    throw error
  }
}

async function manifest(directory: string) {
  const { file, size } = await openPublished(directory, 'manifest.json')
  try {
    if (size > 1024 * 1024) return inactive
    const buffer = await file.readFile()
    const data = JSON.parse(buffer.toString('utf8'))
    return data?.active === true &&
      typeof data.revision === 'string' &&
      revisionPattern.test(data.revision)
      ? buffer
      : inactive
  } finally {
    await file.close()
  }
}

function acceptsGzip(value: string) {
  return value.split(',').some((item) => {
    const [encoding, quality] = item
      .trim()
      .toLowerCase()
      .split(/\s*;\s*/)
    return encoding === 'gzip' && (quality === undefined || Number(quality.replace(/^q=/, '')) > 0)
  })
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
    const body = index && directory ? await manifest(directory).catch(() => inactive) : inactive
    if (input) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    const gzip = acceptsGzip(req.headers['accept-encoding'] ?? '')
    if (gzip) res.setHeader('Content-Encoding', 'gzip')
    else res.setHeader('Content-Length', input?.size ?? body.length)
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    const stream = input ? input.file.createReadStream() : Readable.from([body])
    if (gzip) await pipeline(stream, createGzip({ level: 2 }), res)
    else await pipeline(stream, res)
  } catch {
    // 客户端可能已断开，传输中也不能改回静态版本。
    res.destroy()
  } finally {
    await input?.file.close().catch(() => {})
  }
}
