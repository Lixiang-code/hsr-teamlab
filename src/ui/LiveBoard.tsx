import { useEffect, useState, useSyncExternalStore } from 'react'
import { RefreshCw } from 'lucide-react'
import {
  activate,
  budgetRule,
  highBudgetRule,
  getBoardStatus,
  getRevision,
  subscribeBoards,
  type BoardManifest,
} from '../engine/liveBoard'
import {
  fitStages,
  installIndexes,
  picks,
  validateOrderBatches,
  type BenchIndex,
} from '../engine/benchWinners'
import { getCatalog, previousManifest, saveManifest } from './boardCatalog'
import { boardData } from '../engine/boardDelivery'
import { preloadNode } from '../engine/seasonRanking'
import type { SeasonTarget } from '../engine/seasonTargets'
import { topWarehouseSchema, extraWarehouseSchema } from '../engine/warehouse'
import { sameWarehouse } from './warehouseDisplay'
import { benchGrades, benchSamples, buildParty, type BenchData } from '../engine/teamBench'
import { character, identity, version } from '../engine/model'
import { assertPublishedOrder } from '../engine/benchKits'
import { builtInLineups, lineups } from '../engine/lineups'
import { BoardProgress, progressSummary } from './BoardProgress'
import './live-board.css'

export const useBoardRevision = () => useSyncExternalStore(subscribeBoards, getRevision)
let loaded: BenchData | undefined
let fetching: { revision: string; task: Promise<BenchData> } | undefined
let sizes: Map<string, number> | undefined
const refreshMs = 180000

function validPicks(bench: BenchIndex, sizes: Map<string, number>, roster: Set<string>) {
  return (
    bench.picks &&
    Object.entries(bench.picks).every(
      ([id, tiers]) =>
        roster.has(id) &&
        tiers.length === benchGrades.length &&
        tiers.every(
          (row, i) =>
            row.length === 10 &&
            row.every(
              (k) => Number.isInteger(k) && k >= 0 && k < (sizes.get(id + '/' + i) ?? Infinity),
            ),
        ),
    )
  )
}

function validate(
  data: BenchData,
  stamp: string,
  bench: BenchIndex,
  roster = lineups,
  orderSizes?: Map<string, number>,
) {
  const known = new Set(roster.map((l) => l.id))
  const ids = new Set(data.rows.map((r) => r.id))
  if (
    data.version !== version ||
    data.stamp !== stamp ||
    data.samples !== benchSamples ||
    data.anchors.length !== 4 ||
    data.anchors.some((v) => !Number.isFinite(v) || v <= 0) ||
    !ids.size ||
    ids.size !== data.rows.length ||
    data.rows.some(
      (row) =>
        bench.picks[row.id]?.length !== benchGrades.length ||
        bench.picks[row.id].some(
          (ks, i) =>
            ks.length !== 10 ||
            ks.some(
              (k) =>
                !Number.isInteger(k) ||
                k < 0 ||
                k >= (orderSizes?.get(row.id + '/' + i) ?? row.tiers[i].candidates ?? 100),
            ),
        ),
    ) ||
    data.rows.some(
      (r) =>
        !known.has(r.id) ||
        r.tiers.length !== benchGrades.length ||
        r.tiers.some(
          (t, i) =>
            (t.variants &&
              (['base', 'gold'] as const).some((side) => {
                const part = t.variants?.[side]
                return (
                  !part ||
                  part.picks?.length !== 10 ||
                  part.picks.some(
                    (k) =>
                      !Number.isInteger(k) ||
                      k < 0 ||
                      k >= (orderSizes?.get(r.id + '/' + i) ?? t.candidates ?? 100),
                  ) ||
                  part.mark?.pressure?.length !== 2 ||
                  part.mark.modes?.length !== 4 ||
                  part.mark.modes.some((m) => !m.sprint || !Number.isFinite(m.front))
                )
              })) ||
            t.pressure?.length !== 2 ||
            t.modes?.length !== 4 ||
            t.modes.some((m) => !m.sprint || !Number.isFinite(m.front)),
        ),
    )
  )
    throw Error('需要匹配的成绩和装配版本')
  return data
}
export function currentScores() {
  return loaded
}
let lastCheck = 0
const initialWait = 2500
export function waitingForFirstBoard() {
  return !!updating && !getRevision()
}
// 首次先确定可用批次，避免动态榜和安装包快照同时下载。更新时仍可立即使用旧批次。
export function prepareBoards() {
  const check = updating ?? (Date.now() - lastCheck >= refreshMs ? update() : undefined)
  if (!check || getRevision()) return Promise.resolve()
  // 清单、分片和目录校验共享首屏等待时间。恢复到本地版本即可使用，不再等在线检查。
  return new Promise<void>((resolve) => {
    function ready() {
      window.clearTimeout(timeout)
      leave()
      resolve()
    }
    const leave = subscribeBoards(ready)
    const timeout = window.setTimeout(ready, Math.max(0, initialWait - (Date.now() - lastCheck)))
    void check.then(ready, ready)
  })
}
export async function requestScores(): Promise<BenchData> {
  const ready = prepareBoards()
  if (!loaded) await ready
  if (loaded) return loaded
  const revision = getRevision()
  const stamp = picks.stamp
  if (fetching?.revision === revision) return fetching.task
  const task = boardData<BenchData>('team-scores.json', revision, { suffix: '?v=' + stamp })
    .then((data) => {
      if (getRevision() !== revision) return loaded ?? requestScores()
      loaded = validate(data, stamp, picks, lineups, sizes)
      return loaded
    })
    .finally(() => {
      if (fetching?.task === task) fetching = undefined
    })
  fetching = { revision, task }
  return task
}
let updating: Promise<void> | undefined
// 页面可以在批次切换前预取当前筛选条件，失败则保持上一份已通过校验的版本。
const readers = new Set<(info: BoardManifest, cacheOnly: boolean) => Promise<void>>()
export function watchBoardView(fn: (info: BoardManifest, cacheOnly: boolean) => Promise<void>) {
  readers.add(fn)
  return () => {
    readers.delete(fn)
  }
}
// 分路和目录并行传输。只在整套和 BOX 需要跨档时读取完整节点。
// 预取失败交给 loadSeason 按分路重试，不阻止其他页面激活已验证的目录。
export function watchSeasonNodes(nodes: SeasonTarget[], tier?: number) {
  return watchBoardView(async (info, cacheOnly) => {
    if (!globalThis.crypto?.subtle || !info.transfer) return
    const requests = nodes.map(({ id }) => {
      if (tier !== undefined) return preloadNode(info, id, tier, cacheOnly)
      const name = 'season/' + id + '.json'
      if (info.transfer?.files[name])
        return boardData(name, info.revision, { manifest: info, cacheOnly })
    })
    if (cacheOnly) await Promise.all(requests)
    else void Promise.allSettled(requests)
  })
}
async function install(info: BoardManifest, signal: AbortSignal, cacheOnly = false) {
  const prior = getBoardStatus()
  const known = prior?.transfer && prior.fileSet
  const rev = info.revision
  if (
    info.version !== version ||
    (info.budgetRule !== budgetRule && info.budgetRule !== highBudgetRule) ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(rev) ||
    !Number.isFinite(info.publishedAt) ||
    !Number.isSafeInteger(info.covered) ||
    !Number.isSafeInteger(info.expected) ||
    info.covered < 0 ||
    info.expected < 0 ||
    [
      info.orderTotal,
      info.orderDone,
      info.orderWins,
      info.warehouseDone,
      info.warehouseTotal,
      info.warehouseStale,
      info.tacticMismatch,
      info.tacticTotal,
      info.tacticDone,
      info.tacticWins,
      info.tacticClose,
      info.tacticDeep,
      info.tacticDeferred,
      info.tacticWaiting,
    ].some((count) => count !== undefined && (!Number.isSafeInteger(count) || count < 0)) ||
    (info.orderWins ?? 0) > (info.orderDone ?? 0) ||
    (info.orderDone ?? 0) > (info.orderTotal ?? 0) ||
    (info.warehouseStale ?? 0) > (info.warehouseDone ?? 0) ||
    (info.warehouseDone ?? 0) > (info.warehouseTotal ?? 0) ||
    (info.tacticWins ?? 0) > (info.tacticDone ?? 0) ||
    (info.tacticDone ?? 0) > (info.tacticTotal ?? 0) ||
    !(info.total > 0) ||
    !(info.completed >= 0 && info.completed <= info.total)
  )
    throw Error('排行榜清单尚未就绪')
  // 只更新进度时保留数据版本，避免列表重排和攻略节点重复解析。
  if (
    prior &&
    info.stamp === prior.stamp &&
    info.budgetRule === prior.budgetRule &&
    ((known && known === info.fileSet) || prior.revision === rev)
  ) {
    info.transfer ??= prior.transfer
    activate(info, false)
    return
  }
  // 攻略和英雄推荐只需要选装索引。旧发布没有文件摘要，仍执行原来的三表联检。
  const options = { manifest: info, signal, cacheOnly }
  const needScores = !cacheOnly && !info.transfer
  const [team, bench, season] = await Promise.all([
    needScores ? boardData<BenchData>('team-scores.json', rev, options) : undefined,
    boardData<BenchIndex>('benchPicks.json', rev, options),
    getCatalog(info, signal, cacheOnly),
    Promise.all([...readers].map((read) => read(info, cacheOnly))),
  ])
  const roster = [...builtInLineups, ...(season.discoveries ?? [])]
  const groups = new Set(roster.map((l) => [...l.team].sort().join('/')))
  if (
    groups.size !== roster.length ||
    season.discoveries?.some(
      (l) =>
        l.id !== 'scout-' + l.team.join('-') ||
        l.team.length !== 4 ||
        l.team.some((id) => !character(id)) ||
        new Set(l.team.map(identity)).size !== 4 ||
        !l.name ||
        !l.why ||
        !!l.roles ||
        !!l.orders ||
        l.ex?.some((id) => !l.team.includes(id)),
    )
  )
    throw Error('探索阵容校验失败')
  const extraTeams = new Set<string>()
  if (season.findings) {
    const { items, checked, verified, runs } = season.findings
    const known = new Map(roster.map((l) => [[...l.team].sort().join('/'), l.id]))
    // 只在本队的调速方案中核对，避免每条发现和对照队都遍历全榜配装。
    const orders = new Map<string, NonNullable<typeof season.orders>>()
    for (const fit of season.orders ?? []) {
      const list = orders.get(fit.id)
      if (list) list.push(fit)
      else orders.set(fit.id, [fit])
    }
    const seen = new Set<string>()
    if (
      !Array.isArray(items) ||
      ![checked, verified, runs].every((n) => Number.isSafeInteger(n) && n >= 0)
    )
      throw Error('探索统计格式无效')
    for (const d of items) {
      const { node, tier, line, row, reference } = d
      const group = [...line.team].sort().join('/')
      const token = node + '/' + tier + '/' + group
      if (
        !Object.hasOwn(season.targets, node) ||
        !Number.isInteger(tier) ||
        !benchGrades[tier] ||
        line.team.length !== 4 ||
        line.team.some((id) => !character(id)) ||
        new Set(line.team.map(identity)).size !== 4 ||
        line.id !== 'scout-' + line.team.join('-') ||
        !!line.orders ||
        line.roles?.$order !== undefined ||
        row.id !== line.id ||
        !row.roles ||
        (row.roles.$order !== undefined && !known.has(group)) ||
        !line.name ||
        row.pending ||
        row.screened ||
        (row.warehouse !== undefined &&
          (benchGrades[tier] !== '极高' || !topWarehouseSchema.safeParse(row.warehouse).success)) ||
        (row.warehouseExtras !== undefined &&
          (benchGrades[tier] === '极高' ||
            !extraWarehouseSchema.safeParse(row.warehouseExtras).success)) ||
        (row.optimistic && !sameWarehouse(row.warehouse, row.optimistic.warehouse)) ||
        row.trials?.length !== benchSamples ||
        (row.samples ?? benchSamples) !== benchSamples ||
        !Number.isSafeInteger(d.at) ||
        !Number.isFinite(new Date(d.at).getTime()) ||
        (known.has(group) && known.get(group) !== line.id) ||
        seen.has(token) ||
        !reference ||
        !reference.roles ||
        reference.id === line.id ||
        !season.ids.includes(reference.id)
      )
        throw Error('发现队与当前榜单不匹配')
      if (row.roles.$order !== undefined)
        assertPublishedOrder({ ...line, orders: orders.get(line.id) }, benchGrades[tier], row.roles)
      if (reference.roles.$order !== undefined) {
        const source = roster.find((l) => l.id === reference.id)
        if (!source) throw Error('调速对照队尚未发布')
        assertPublishedOrder(
          { ...source, orders: orders.get(source.id) },
          benchGrades[tier],
          reference.roles,
        )
      }
      seen.add(token)
      if (benchGrades[tier] === '极高') extraTeams.add(node + '/' + line.id)
    }
  }
  if (season.warehouse !== undefined) {
    const ids = new Set(roster.map((line) => line.id))
    if (!season.warehouse || typeof season.warehouse !== 'object' || Array.isArray(season.warehouse))
      throw Error('仓库技索引格式无效')
    for (const [stage, entries] of Object.entries(season.warehouse)) {
      if (
        (!fitStages.includes(stage) && !Object.hasOwn(season.targets, stage)) ||
        !entries ||
        typeof entries !== 'object' ||
        Array.isArray(entries) ||
        Object.entries(entries).some(
          ([id, choice]) =>
            (!ids.has(id) && !extraTeams.has(stage + '/' + id)) ||
            !topWarehouseSchema.safeParse(choice).success,
        )
      )
        throw Error('仓库技与当前榜单不匹配')
    }
  }
  for (const fit of season.defense ?? []) {
    const line = roster.find((l) => l.id === fit.id)
    const grade = benchGrades.find((g) => g === fit.grade)
    if (
      !line ||
      line.style !== 'rush' ||
      !grade ||
      !fit.roles.$survival ||
      fit.roles.$order !== undefined
    )
      throw Error('保命配装与阵容不匹配')
    // 只恢复已发布的期望快照，校验完再整体替换。
    buildParty({ ...line, roles: fit.roles }, undefined, grade)
  }
  const orderSizes = await validateOrderBatches(roster, season)
  if (team) validate(team, info.stamp, bench, roster, orderSizes)
  if (
    bench.version !== version ||
    bench.stamp !== info.stamp ||
    !validPicks(bench, orderSizes, new Set(season.ids)) ||
    season.ids.length !== roster.length ||
    season.ids.some((v, i) => v !== roster[i].id) ||
    !season.stamps
  )
    throw Error('本轮成绩和配装尚未同步')
  installIndexes(bench, season)
  sizes = orderSizes
  loaded = team
  activate(info)
}
function update() {
  if (updating) return updating
  lastCheck = Date.now()
  const signal = AbortSignal.timeout(30000)
  updating = (async () => {
    const prior = getBoardStatus()
    const saved = prior ? undefined : previousManifest()
    const known = prior?.transfer && prior.fileSet
    const request = fetch('/api/boards', {
      cache: 'no-store',
      signal,
      headers: known ? { 'X-Board-Files': known } : undefined,
    })
      .then(async (response) => {
        if (!response.ok) throw Error('未能读取榜单进度')
        return response.json() as Promise<BoardManifest | { active: false }>
      })
      .catch(() => undefined)
    // 等当前组件注册所需分片。旧版本只能读本地，绝不去请求已过期的网络地址。
    await Promise.resolve()
    if (saved && readers.size) await install(saved, signal, true).catch(() => undefined)
    const info = await request
    if (!info) throw Error('未能读取榜单进度')
    if (!info.active) return
    await install(info, signal)
    saveManifest(info)
  })()
    .catch((error) => {
      lastCheck = 0
      throw error
    })
    .finally(() => {
      updating = undefined
    })
  return updating
}

export function LiveBoard() {
  const status = useSyncExternalStore(subscribeBoards, getBoardStatus)
  const [busy, setBusy] = useState(false)
  const [delayed, setDelayed] = useState(false)
  const [failed, fail] = useState(false)
  const [checked, setChecked] = useState(0)
  useEffect(() => {
    if (!busy || status) return
    const timeout = window.setTimeout(
      () => setDelayed(true),
      Math.max(0, initialWait - (Date.now() - lastCheck)),
    )
    return () => window.clearTimeout(timeout)
  }, [busy, status])
  useEffect(() => {
    let active = true
    function refresh() {
      if (document.hidden) return
      setBusy(true)
      update()
        .then(
          () => {
            if (active) fail(false)
          },
          () => {
            if (active) fail(true)
          },
        )
        .finally(() => {
          if (active) setBusy(false)
        })
    }
    // 多个页面共用上次检查时间，切页不重复请求，也不让反复切页把轮询无限向后延。
    let timeout: number | undefined
    let interval: number | undefined
    function schedule(force = false) {
      clearTimeout(timeout)
      clearInterval(interval)
      if (document.hidden) return
      const wait = lastCheck + refreshMs - Date.now()
      if (!force && !updating && wait > 0) {
        timeout = window.setTimeout(() => schedule(true), wait)
      } else refresh()
      interval = window.setInterval(() => {
        clearTimeout(timeout)
        refresh()
      }, refreshMs)
    }
    const onVisibility = () => schedule()
    schedule(checked > 0)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      active = false
      clearTimeout(timeout)
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [checked])
  if (!status && !failed) {
    if (!busy || !delayed) return null
    return (
      <aside className="live-board" role="status">
        正在读取最新榜单，先用随包成绩
      </aside>
    )
  }
  const progress = status && progressSummary(status)
  return (
    <aside className="live-board">
      {progress && (
        <>
          <b>
            {progress.label}
            {progress.exploring && !failed
              ? ' · 持续探索'
              : progress.percent && ' · ' + progress.percent}
          </b>
          {progress.target > 0 && (
            <progress
              max={progress.target}
              value={progress.shown}
              aria-label={status?.rebuild ? progress.label : '榜单重算进度'}
            />
          )}
          <span className="live-time">
            {status?.rebuild ? '当前榜 ' + progress.published + ' 发布' : progress.published + ' 更新'}
          </span>
        </>
      )}
      {failed && (
        <span role="status">
          {status ? '更新暂不可用，保留上次成绩' : '更新暂不可用，使用随包成绩'}
        </span>
      )}
      <span className="live-actions">
        <button
          type="button"
          aria-label="刷新榜单"
          disabled={busy}
          onClick={() => setChecked((v) => v + 1)}
        >
          <RefreshCw size={15} className={busy ? 'spin' : ''} />
        </button>
        <BoardProgress summary={progress} failed={failed} />
      </span>
    </aside>
  )
}
