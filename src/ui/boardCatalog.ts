import { restoreCatalog, type CatalogPatch } from '../engine/boardCatalogPatch'
import { boardData, jsonHash } from '../engine/boardDelivery'
import { bundled, type SeasonIndex } from '../engine/benchWinners'
import type { BoardManifest } from '../engine/liveBoard'
import { version } from '../engine/model'

const key = 'hsr:boards:views:1:' + version

// 目录差异过大时发布器只提供完整目录。两种来源都能从本机恢复，仍逐文件校验摘要。
function restorable(info: BoardManifest) {
  const files = info.transfer?.v === 1 && info.transfer.files
  return !!(
    files &&
    files['benchPicks.json'] &&
    (files['views/catalog.json'] || files['seasonPicks.json'])
  )
}

export function previousManifest(): BoardManifest | undefined {
  try {
    const info: BoardManifest = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (
      info?.active &&
      info.version === version &&
      restorable(info) &&
      info.publishedAt <= Date.now() + 60000 &&
      Date.now() - info.publishedAt < 7 * 86400000
    )
      return info
  } catch {
    /* 存储不可用时直接读取服务器清单 */
  }
}

export function saveManifest(info: BoardManifest) {
  try {
    if (restorable(info)) {
      // 只保存已通过验证的内容索引，重建提示与补丁历史只从最新清单取。
      localStorage.setItem(
        key,
        JSON.stringify({ ...info, rebuild: undefined, transfer: { ...info.transfer, history: [] } }),
      )
    } else localStorage.removeItem(key)
  } catch {
    /* 私密浏览或配额不足 */
  }
}

export async function getCatalog(manifest: BoardManifest, signal: AbortSignal, cacheOnly: boolean) {
  const name = 'views/catalog.json'
  const options = { manifest, signal, cacheOnly }
  if (manifest.transfer?.files[name] && globalThis.crypto?.subtle) {
    try {
      const { patch, hash } = await boardData<{ patch: CatalogPatch; hash: string }>(
        name,
        manifest.revision,
        options,
      )
      const next = restoreCatalog(bundled, patch)
      if ((await jsonHash(next)) === hash) return next
    } catch {
      signal.throwIfAborted()
    }
  }
  // 网站与发布器可能分两次升级。内置基准不匹配时只补完整目录。
  return boardData<SeasonIndex>('seasonPicks.json', manifest.revision, options)
}
