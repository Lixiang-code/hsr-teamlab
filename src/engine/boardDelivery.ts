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

async function checked(response: Response, hash: string) {
  if (!response.ok) throw Error('本批榜单文件不可用')
  const bytes = await response.arrayBuffer()
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (Array.from(sum, (v) => v.toString(16).padStart(2, '0')).join('') !== hash)
    throw Error('榜单文件与当前清单不符')
  return JSON.parse(new TextDecoder().decode(bytes))
}

// 普通刷新可从浏览器 HTTP 缓存恢复基准。只存 URL 所需的批次号和摘要，不在本地重复存大表。
// 缓存被清理时绝不向服务器请求过期文件，直接取本批完整版本。
function anchor(name: string): Part | undefined {
  try {
    const value = JSON.parse(sessionStorage.getItem('hsr:board:1:' + name) ?? 'null')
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

async function download(
  name: string,
  revision: string,
  index: BoardTransfer,
  signal?: AbortSignal,
): Promise<Base> {
  const hash = index.files[name]
  const url = boardUrl('/' + name, revision)
  const old = memory.get(name)
  const saved = old ? undefined : anchor(name)
  const previous = old ?? saved
  if (previous && saved?.revision !== revision) {
    try {
      const parts = transferChain(index, name, previous.hash)
      if (parts) {
        let data = old
          ? old.data
          : await checked(
              await fetch(boardUrl('/' + name, saved!.revision), {
                mode: 'same-origin',
                cache: 'only-if-cached',
                signal,
              }),
              previous.hash,
            )
        // 补丁可以并行取，但只在全部校验通过后，按旧到新顺序复制发生变化的分支。
        const patches = await Promise.all(
          parts.map(async (part) =>
            checked(await fetch(boardUrl('/delta/' + name, part.revision), { signal }), part.hash),
          ),
        )
        for (const patch of patches) data = applyBoardPatch(data, patch)
        return { hash, data }
      }
    } catch {
      signal?.throwIfAborted()
      // 离线过久、缓存失效或差异损坏只回退这个文件。
    }
  }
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
    sessionStorage.setItem('hsr:board:1:' + name, JSON.stringify({ revision, hash }))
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
    const response = await fetch(boardUrl('/' + name, id) + (options.suffix ?? ''), { signal })
    if (!response.ok) throw Error('本批榜单文件不可用')
    return response.json()
  }
  latest.set(name, hash)
  const old = memory.get(name)
  if (old?.hash === hash) return old.data as T
  const key = name + '/' + hash
  const existing = pending.get(key)
  if (existing) return existing as Promise<T>
  const task = download(name, id, index, signal)
    .then((base) => {
      if (latest.get(name) === hash) memory.set(name, base)
      return base.data
    })
    .finally(() => pending.delete(key))
  pending.set(key, task)
  return task as Promise<T>
}
