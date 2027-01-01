import { applyBoardPatch } from './boardPatch'
import {
  boardUrl,
  getBoardStatus,
  getRevision,
  type BoardManifest,
  type BoardTransfer,
} from './liveBoard'

const digest = /^[a-f0-9]{64}$/
const batch = /^[A-Za-z0-9_-]{1,64}$/
type Base = { hash: string; data: unknown }
type Part = { revision: string; hash: string }

// 仅留一份未追加发现队、未做界面筛选的原始 JSON。按文件独立查找最近一次可复用的基准。
const memory = new Map<string, Base>()
const pending = new Map<string, Promise<unknown>>()
const latest = new Map<string, string>()
const retry = new Map<string, string>()

export function transferChain(index: BoardTransfer, name: string, from: string): Part[] | undefined {
  const parts: Part[] = []
  let wanted = index.files[name]
  if (!digest.test(from) || !digest.test(wanted)) return
  if (from === wanted) return parts
  if (!Array.isArray(index.history)) return
  for (const step of index.history.slice(0, 5)) {
    const edge = step?.changes?.[name]
    if (!edge) continue
    if (!Array.isArray(edge) || edge.length !== 3 || !batch.test(step.revision)) return
    const [before, after, patch] = edge
    if (after !== wanted || !digest.test(before) || !digest.test(patch)) return
    parts.unshift({ revision: step.revision, hash: patch })
    if (before === from) return parts
    wanted = before
  }
}

export async function jsonHash(value: unknown) {
  return sha256(new TextEncoder().encode(JSON.stringify(value)).buffer)
}
async function sha256(bytes: ArrayBuffer) {
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(sum, (v) => v.toString(16).padStart(2, '0')).join('')
}
async function checked(response: Response, hash: string) {
  if (!response.ok) throw Error('本批榜单文件不可用')
  const bytes = await response.arrayBuffer()
  if ((await sha256(bytes)) !== hash) throw Error('榜单文件与当前清单不符')
  return JSON.parse(new TextDecoder().decode(bytes))
}

// 普通刷新可从浏览器 HTTP 缓存恢复基准。只存 URL 所需的批次号和摘要，不在本地重复存大表。
// 缓存被清理时绝不向服务器请求过期文件，直接取本批完整版本。
function anchor(name: string): Part | undefined {
  try {
    const value = JSON.parse(localStorage.getItem('hsr:board:1:' + name) ?? 'null')
    if (
      typeof value?.revision === 'string' &&
      batch.test(value.revision) &&
      typeof value.hash === 'string' &&
      digest.test(value.hash)
    )
      return value
  } catch {
    /* 隐私模式可能不允许存储 */
  }
}

// 首次完整响应只用 HTTP 持久缓存。增量还原出的分片没有对应 HTTP 响应，
// 每种分片仅保留一份还原结果。跨标签竞争或浏览器清理后仍按目标摘要检查。
const cacheName = 'hsr-board-views-1'
const keepPatch = (name: string) =>
  name.startsWith('views/') || name === 'seasonPicks.json' || name === 'benchPicks.json'
async function restore(name: string, saved: Part, signal?: AbortSignal) {
  const url = boardUrl('/' + name, saved.revision)
  if (keepPatch(name) && globalThis.caches) {
    try {
      const copy = await caches.match('/__board_cache__/' + name, { cacheName })
      if (copy?.headers.get('X-Content-Hash') === saved.hash) return await checked(copy, saved.hash)
    } catch {
      // 单个缓存损坏或禁用 Cache Storage 时仍可以查找本机 HTTP 缓存。
      signal?.throwIfAborted()
    }
  }
  return checked(await fetch(url, { mode: 'same-origin', cache: 'only-if-cached', signal }), saved.hash)
}
async function rememberPatch(name: string, revision: string, hash: string, text: string) {
  if (!globalThis.caches) return
  try {
    const cache = await caches.open(cacheName)
    if (latest.get(name) !== hash) return
    await cache.put(
      '/__board_cache__/' + name,
      new Response(text, { headers: { 'X-Content-Hash': hash } }),
    )
    localStorage.setItem('hsr:board:1:' + name, JSON.stringify({ revision, hash }))
  } catch {
    /* 缓存不可写时保留上次完整响应的指针 */
  }
}

// 从单关或英雄推荐转到整套、BOX 时，已有的档位不再随整份节点重复下载。
// 档位只从本批清单读取，组装后仍要通过原节点的文件摘要，再交给 loadSeason 做业务校验。
async function assembleNode(
  name: string,
  revision: string,
  transfer: BoardTransfer,
  signal?: AbortSignal,
  cacheOnly = false,
) {
  const paths = [0, 1, 2, 3].map((i) => 'views/node-' + i + '-' + name.slice('season/'.length))
  if (!paths.every((path) => digest.test(transfer.files[path] ?? ''))) return
  const usable = (path: string) => {
    const hash = transfer.files[path]
    return (
      memory.get(path)?.hash === hash ||
      anchor(path)?.hash === hash ||
      pending.has(path + '/' + hash + (cacheOnly ? '/local' : ''))
    )
  }
  if (!paths.some(usable)) return
  const options = { manifest: { revision, transfer }, signal, cacheOnly }
  const parts = await Promise.all(
    paths.map((path) => boardData<{ tier: number; rows: unknown[] }>(path, revision, options)),
  )
  if (parts.some((p, i) => p.tier !== i || !Array.isArray(p.rows))) return
  const { tier, ...node } = parts[0]
  node.rows = parts.map((p) => p.rows)
  // 发布器写入节点时带行末换行，分片则不带。
  const hash = transfer.files[name]
  const text = JSON.stringify(node)
  const encode = (s: string) => sha256(new TextEncoder().encode(s).buffer)
  if ((await encode(text + '\n')) === hash || (await encode(text)) === hash) return { hash, data: node }
}

async function download(
  name: string,
  revision: string,
  index: BoardTransfer,
  signal?: AbortSignal,
  cacheOnly = false,
): Promise<Base> {
  const hash = index.files[name]
  const url = boardUrl('/' + name, revision)
  const old = memory.get(name)
  const saved = old ? undefined : anchor(name)
  const previous = old ?? saved
  if (previous && (cacheOnly || saved?.revision !== revision || name.startsWith('views/'))) {
    try {
      const parts = transferChain(index, name, previous.hash)
      if (parts && (!cacheOnly || !parts.length)) {
        let data = old ? old.data : await restore(name, saved!, signal)
        // 补丁可以并行取，但只在全部校验通过后，按旧到新顺序复制发生变化的分支。
        const patches = await Promise.all(
          parts.map(async (part) =>
            checked(await fetch(boardUrl('/delta/' + name, part.revision), { signal }), part.hash),
          ),
        )
        for (const patch of patches) data = applyBoardPatch(data, patch)
        if (parts.length && keepPatch(name)) {
          // 发布的两个索引可能带行末换行。只保存与清单逐字节匹配的版本。
          let text = JSON.stringify(data)
          const matches = async () => (await sha256(new TextEncoder().encode(text).buffer)) === hash
          if (!(await matches())) {
            text += '\n'
            if (name.startsWith('views/') || !(await matches())) throw Error('还原分片与当前清单不符')
          }
          void rememberPatch(name, revision, hash, text)
        }
        return { hash, data }
      }
    } catch {
      signal?.throwIfAborted()
      // 离线过久、缓存失效或差异损坏只回退这个文件。
    }
  }
  if (name.startsWith('season/')) {
    try {
      const combined = await assembleNode(name, revision, index, signal, cacheOnly)
      if (combined) return combined
    } catch {
      signal?.throwIfAborted()
      // 部分档缺失或损坏时保留整个节点的回退路径。
    }
  }
  if (cacheOnly) throw Error('没有本地缓存')
  // 完整文件也可能在传输中损坏。用户重试时绕过那一次的不可变 HTTP 缓存。
  let data: unknown
  try {
    data = await checked(
      await fetch(url, { signal, cache: retry.get(name) === hash ? 'reload' : 'default' }),
      hash,
    )
    retry.delete(name)
  } catch (error) {
    retry.set(name, hash)
    throw error
  }
  try {
    localStorage.setItem('hsr:board:1:' + name, JSON.stringify({ revision, hash }))
  } catch {
    /* 存储受限时仅使用当前页面内存 */
  }
  return { hash, data }
}

export async function boardData<T>(
  name: string,
  revision: string,
  options: {
    manifest?: Pick<BoardManifest, 'revision' | 'transfer'>
    signal?: AbortSignal
    cacheOnly?: boolean
    suffix?: string
  } = {},
): Promise<T> {
  // 进度变化不触发组件重算，但新访问的节点要从最新的可用目录读取。
  const info =
    options.manifest ?? (revision && revision === getRevision() ? getBoardStatus() : undefined)
  const index = info?.transfer
  const hash = index?.files?.[name]
  const id = info?.revision ?? revision
  const signal = options.signal
  if (!id || !hash || !digest.test(hash) || index?.v !== 1 || !globalThis.crypto?.subtle) {
    if (options.cacheOnly) throw Error('没有本地缓存')
    const response = await fetch(boardUrl('/' + name, id) + (options.suffix ?? ''), { signal })
    if (!response.ok) throw Error('本批榜单文件不可用')
    return response.json()
  }
  latest.set(name, hash)
  const old = memory.get(name)
  if (old?.hash === hash) return old.data as T
  const key = name + '/' + hash + (options.cacheOnly ? '/local' : '')
  const existing = pending.get(key)
  if (existing) return existing as Promise<T>
  const task = download(name, id, index, signal, options.cacheOnly)
    .then((base) => {
      if (latest.get(name) === hash) memory.set(name, base)
      return base.data
    })
    .finally(() => pending.delete(key))
  pending.set(key, task)
  return task as Promise<T>
}
