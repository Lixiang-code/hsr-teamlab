import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { catalogPatch, restoreCatalog } from '../src/engine/boardCatalogPatch'
import type { SeasonIndex } from '../src/engine/benchWinners'
import { bucket, rankPage, rolePage, viewPattern } from '../src/engine/boardViews'
import type { BenchData } from '../src/engine/teamBench'
import type { SeasonSnapshot } from '../src/engine/seasonRanking'
import bundled from '../src/engine/seasonPicks.json'

// 探索记录会持续增长。按榜单接口的实际压缩级别比较，避免未压缩长度刚过一半就退回整表。
export function smallerCatalog(patch: string, full: string) {
  return (
    patch.length < full.length &&
    gzipSync(patch, { level: 2 }).length < gzipSync(full, { level: 2 }).length * 0.9
  )
}

// 随包回退和动态发布共用相同的列表数据格式。
export function writeRankViews(data: BenchData, emit: (name: string, value: unknown) => void) {
  const { rows, stamp, ...meta } = data
  for (let tier = 0; tier < 4; tier++) {
    for (let mode = 0; mode < 4; mode++) {
      emit('rank-' + tier + '-' + mode, rankPage(data, tier, mode))
      emit('roles-' + tier + '-' + mode, rolePage(data, tier, mode))
    }
    emit('estimate-' + tier, {
      ...meta,
      rows: rows.map(({ id, tiers }) => ({ id, estimate: tiers[tier].optimistic })),
    })
  }
}

// 仅在尚未发布的目录运行，不访问任务队列，也不修改源成绩。
export function writeViews(folder: string, files: Set<string>, read: (path: string) => Buffer) {
  const load = (name: string) => JSON.parse(read(join(folder, name)).toString())
  const data: BenchData = load('team-scores.json')
  if (!data.rows?.length || !data.anchors || !data.rows[0].tiers) return
  const root = join(folder, 'views')
  if (existsSync(root)) throw Error('目标目录已包含榜单分片')
  mkdirSync(root, { mode: 0o755 })
  function emit(name: string, value: unknown) {
    const file = name + '.json'
    if (!viewPattern.test(file)) throw Error('不支持的榜单分片')
    writeFileSync(join(root, file), JSON.stringify(value), { flag: 'wx', mode: 0o644 })
    files.add('views/' + file)
  }
  writeRankViews(data, emit)
  const { rows } = data
  const fits = load('outfit-scores.json')
  for (let i = 0; i < 32; i++) {
    const group = rows.filter((row) => bucket(row.id) === i)
    if (!group.length) continue
    emit('team-' + i, group)
    emit('fits-' + i, { scores: Object.fromEntries(group.map((row) => [row.id, fits.scores[row.id]])) })
  }
  for (const path of files) {
    if (!path.startsWith('season/')) continue
    const node: SeasonSnapshot = load(path)
    if (path !== 'season/' + node.id + '.json' || node.rows.length !== 4) throw Error('节点档位不匹配')
    node.rows.forEach((rows, tier) => emit('node-' + tier + '-' + node.id, { ...node, tier, rows }))
  }
  // 浏览器已经持有随包目录。只传与它不同的部分，客户端仍核对完整目标摘要。
  const season = load('seasonPicks.json')
  const base = bundled as unknown as SeasonIndex
  const patch = catalogPatch(base, season)
  const full = JSON.stringify(season)
  const catalog = { patch, hash: createHash('sha256').update(full).digest('hex') }
  if (
    smallerCatalog(JSON.stringify(catalog), full) &&
    JSON.stringify(restoreCatalog(base, patch)) === full
  ) {
    emit('catalog', catalog)
  }
}
