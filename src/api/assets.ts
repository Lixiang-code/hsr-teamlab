import type { IncomingMessage, ServerResponse } from 'node:http'
import { createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'

function accepts(value: string, format: string) {
  return value.split(',').some((item) => {
    const [encoding, quality] = item
      .trim()
      .toLowerCase()
      .split(/\s*;\s*/)
    return encoding === format && (quality === undefined || Number(quality.replace(/^q=/, '')) > 0)
  })
}
export const acceptsGzip = (value = '') => accepts(value, 'gzip')

// 静态文件由当前发行版持有到进程退出。只压缩真正访问的文本，同一文件的并发请求共享一次压缩。
const compress = promisify(gzip)
const packed = new WeakMap<Buffer, Promise<Buffer>>()
const tags = new WeakMap<Buffer, string>()
export async function sendAsset(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  type: string,
  body: Buffer,
  brotli?: Buffer,
) {
  const immutable = path.startsWith('/assets/')
  res.setHeader('Content-Type', type)
  res.setHeader(
    'Cache-Control',
    immutable
      ? 'public,max-age=31536000,immutable'
      : path.startsWith('/icons/')
        ? 'public,max-age=86400'
        : 'no-cache',
  )
  const text = body.length >= 1024 && /\.(?:css|js|html|svg|json|csv)$/.test(path)
  if (text) res.setHeader('Vary', 'Accept-Encoding')
  if (!immutable) {
    // HTML 和随包成绩文件名不含版本。弱标签允许压缩和未压缩表示共用校验值。
    let tag = tags.get(body)
    if (!tag) {
      tag = 'W/"' + createHash('sha256').update(body).digest('base64url') + '"'
      tags.set(body, tag)
    }
    res.setHeader('ETag', tag)
    if (
      req.headers['if-none-match']
        ?.split(',')
        .some((s) => s.trim() === '*' || s.trim().replace(/^W\//, '') === tag.slice(2))
    ) {
      res.writeHead(304)
      return res.end()
    }
  }
  let content = body
  const encodings = req.headers['accept-encoding'] ?? ''
  if (text && brotli && accepts(encodings, 'br')) {
    content = brotli
    res.setHeader('Content-Encoding', 'br')
  } else if (text && acceptsGzip(encodings)) {
    let task = packed.get(body)
    if (!task) {
      task = compress(body, { level: 5 })
      packed.set(body, task)
    }
    try {
      content = await task
      if (res.destroyed) return
      res.setHeader('Content-Encoding', 'gzip')
    } catch {
      packed.delete(body)
    }
  }
  if (res.destroyed) return
  res.writeHead(200, { 'Content-Length': content.length })
  res.end(req.method === 'HEAD' ? undefined : content)
}
