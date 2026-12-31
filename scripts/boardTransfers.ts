// 在未发布目录中逐文件处理。HTTP 请求只读成品，浏览器跨过多个批次时可沿历史链复用旧表。
import { createHash } from 'node:crypto'
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { writeViews } from './boardViews'
import { viewPattern } from '../src/engine/boardViews'
import { applyBoardPatch, diffBoard } from '../src/engine/boardPatch'
import type { BoardTransfer, BoardManifest } from '../src/engine/liveBoard'

const core = ['team-scores.json', 'benchPicks.json', 'seasonPicks.json', 'outfit-scores.json']
const nodePattern = /^(?:hall|as|king|peak|pf)-[a-z0-9-]+\.json$/
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const maxPatch = 512 * 1024
const check = (path: string) => {
  const full = resolve(path)
  if (realpathSync(full) !== full) throw Error('榜单路径不能含有符号链接')
  return full
}

function read(path: string, limit = 32 * 1024 * 1024) {
  const full = check(path)
  const fd = openSync(full, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0))
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || !stat.size || stat.size > limit) throw Error('无效的榜单文件')
    if (process.platform === 'linux' && readlinkSync('/proc/self/fd/' + fd) !== full)
      throw Error('榜单文件路径发生变化')
    return readFileSync(fd)
  } finally {
    closeSync(fd)
  }
}

function revision(m: BoardManifest) {
  if (m?.active !== true || typeof m.revision !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(m.revision))
    throw Error('无效的榜单批次')
  return m.revision
}

function names(folder: string) {
  const files = new Set(core)
  const nodes = join(folder, 'season')
  if (existsSync(nodes)) {
    for (const f of readdirSync(check(nodes))) if (nodePattern.test(f)) files.add('season/' + f)
  }
  return files
}

// 只在源文件与目标文件不同时解析。体积差别过小或换期导致大幅改动时直接使用完整文件。
function makePatch(before: Buffer, after: Buffer) {
  if (before.length > after.length * 2 || after.length > before.length * 2) return
  const target = after.toString().trimEnd()
  const previous = JSON.parse(before.toString())
  const value = diffBoard(previous, JSON.parse(target), 20_000)
  if (value[0] === 'set') return
  const patch = Buffer.from(JSON.stringify(value))
  if (patch.length >= after.length / 4 || patch.length > maxPatch) return
  // 每个补丁只在发布时整表还原一次。客户端校验文件摘要和补丁链即可。
  if (JSON.stringify(applyBoardPatch(previous, value)) === target) return patch
}

export function prepareTransfers(
  folder: string,
  current: BoardManifest,
  previous?: { folder: string; manifest: BoardManifest },
): BoardTransfer {
  const result: BoardTransfer = { v: 1, files: {}, history: [] }
  const id = revision(current)
  const paths = names(folder)
  if (previous) {
    if (revision(previous.manifest) === id || check(previous.folder) === check(folder))
      throw Error('不能覆盖已发布的榜单')
    if (
      previous.manifest.version !== current.version ||
      previous.manifest.budgetRule !== current.budgetRule
    )
      previous = undefined
  }
  writeViews(folder, paths, read)
  const oldPaths = previous && names(previous.folder)
  if (previous && oldPaths && existsSync(join(previous.folder, 'views'))) {
    for (const f of readdirSync(check(join(previous.folder, 'views'))))
      if (viewPattern.test(f)) oldPaths.add('views/' + f)
  }
  const last = previous?.manifest.transfer
  const changes: BoardTransfer['history'][number]['changes'] = {}
  let ready = false
  for (const path of paths) {
    const raw = read(join(folder, path))
    const to = hash(raw)
    result.files[path] = to
    if (!previous) continue
    if (!oldPaths?.has(path)) {
      if (!path.startsWith('views/')) changes[path] = ['', to, '']
      continue
    }
    if (last?.v === 1 && last.files[path] === to) continue
    const before = read(join(previous.folder, path))
    const from = hash(before)
    if (from === to) continue
    const patch = makePatch(before, raw)
    changes[path] = [from, to, patch ? hash(patch) : '']
    if (!patch) continue
    if (!ready) {
      mkdirSync(join(folder, 'delta'), { mode: 0o755 })
      mkdirSync(join(folder, 'delta', 'season'), { mode: 0o755 })
      mkdirSync(join(folder, 'delta', 'views'), { mode: 0o755 })
      ready = true
    }
    const target = join(folder, 'delta', path)
    check(dirname(target))
    writeFileSync(target, patch, { flag: 'wx', mode: 0o644 })
  }
  if (previous && oldPaths) {
    for (const path of oldPaths) {
      if (!paths.has(path)) changes[path] = [hash(read(join(previous.folder, path))), '', '']
    }
    // 站点只保留六个目录。仅进度变化的发布也占一个位置，避免指向已被回收的补丁。
    result.history.push({ revision: id, changes })
    if (last?.v === 1 && last.history[0]?.revision === previous.manifest.revision)
      result.history.push(...last.history.slice(0, 4))
  }
  return result
}

export function readTransferManifest(path: string): BoardManifest {
  const data = JSON.parse(read(path, 1024 * 1024).toString())
  revision(data)
  return data
}
