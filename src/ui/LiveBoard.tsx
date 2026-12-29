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
  type SeasonIndex,
} from '../engine/benchWinners'
import { boardData } from '../engine/boardDelivery'
import { topWarehouseSchema, extraWarehouseSchema } from '../engine/warehouse'
import { sameWarehouse } from './warehouseDisplay'
import { benchGrades, benchSamples, buildParty, type BenchData } from '../engine/teamBench'
import { character, identity, version } from '../engine/model'
import { assertPublishedOrder } from '../engine/benchKits'
import { builtInLineups, lineups } from '../engine/lineups'
import { Hint } from './Symbols'
import './live-board.css'

export const useBoardRevision = () => useSyncExternalStore(subscribeBoards, getRevision)
let loaded: BenchData | undefined
let fetching: { revision: string; task: Promise<BenchData> } | undefined
let sizes: Map<string, number> | undefined
let scoreReaders = 0
const refreshMs = 180000
const number = (n: number) => n.toLocaleString('zh-CN')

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
// 首次先确定可用批次，避免动态榜和安装包快照同时下载。更新时仍可立即使用旧批次。
export function prepareBoards() {
  const check = updating ?? (Date.now() - lastCheck >= refreshMs ? update() : undefined)
  if (!check) return Promise.resolve()
  const ready = check.catch(() => undefined)
  if (getRevision()) return Promise.resolve()
  // 公告或动态数据长时间无响应时允许回退到随包快照。迟到的合法版本仍可整体接管。
  return new Promise<void>((resolve) => {
    const timeout = window.setTimeout(resolve, 2500)
    void ready.then(() => {
      window.clearTimeout(timeout)
      resolve()
    })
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
function update() {
  if (updating) return updating
  lastCheck = Date.now()
  const signal = AbortSignal.timeout(30000)
  updating = (async () => {
    const prior = getBoardStatus()
    const known = prior?.transfer && prior.fileSet
    const response = await fetch('/api/boards', {
      cache: 'no-store',
      signal,
      headers: known ? { 'X-Board-Files': known } : undefined,
    })
    if (!response.ok) throw Error('未能读取榜单进度')
    const info: BoardManifest | { active: false } = await response.json()
    if (!info.active) return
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
    const options = { manifest: info, signal }
    const needScores = scoreReaders > 0 || !info.transfer
    const [team, bench, season] = await Promise.all([
      needScores ? boardData<BenchData>('team-scores.json', rev, options) : undefined,
      boardData<BenchIndex>('benchPicks.json', rev, options),
      boardData<SeasonIndex>('seasonPicks.json', rev, options),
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
          assertPublishedOrder({ ...line, orders: season.orders }, benchGrades[tier], row.roles)
        if (reference.roles.$order !== undefined) {
          const source = roster.find((l) => l.id === reference.id)
          if (!source) throw Error('调速对照队尚未发布')
          assertPublishedOrder({ ...source, orders: season.orders }, benchGrades[tier], reference.roles)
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

export function useScores(need: boolean) {
  const revision = useBoardRevision()
  const [, redraw] = useState(0)
  const [error, fail] = useState(false)
  const [again, retry] = useState(0)
  useEffect(() => {
    if (!need) return
    scoreReaders++
    let alive = true
    const leave = () => {
      alive = false
      scoreReaders--
    }
    fail(false)
    // 动态批次的 activate 已通知订阅者，无需把同一份完整榜单再写入组件状态。
    if (currentScores()) {
      void prepareBoards()
      return leave
    }
    requestScores().then(
      () => {
        if (alive) redraw((n) => n + 1)
      },
      () => {
        if (alive) fail(true)
      },
    )
    return leave
  }, [need, revision, again])
  return { scores: currentScores(), error, retry: () => retry((n) => n + 1) }
}

function optimizationLabel(s: BoardManifest) {
  if (s.warehouseTotal) {
    const otherPending =
      (s.orderDone ?? 0) < (s.orderTotal ?? 0) || (s.tacticDone ?? 0) < (s.tacticTotal ?? 0)
    if (!otherPending) return '仓库技复核'
    if ((s.warehouseDone ?? 0) < s.warehouseTotal) return '配速、操作与仓库技'
  }
  if (s.tacticTotal) return s.orderTotal ? '配速与操作' : '操作优化'
  return '配速优化'
}

export function LiveBoard() {
  const status = useSyncExternalStore(subscribeBoards, getBoardStatus)
  const [busy, setBusy] = useState(false)
  const [failed, fail] = useState(false)
  const [checked, setChecked] = useState(0)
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
  if (!status && !failed) return null
  const fmtTime = (n: number) =>
    new Date(n).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
  const budget = status?.budget && !!status.jobTarget
  const completed = budget ? (status.jobDone ?? 0) : (status?.completed ?? 0)
  const total = budget ? status.jobTarget! : (status?.total ?? 1)
  const optimized = (status?.orderDone ?? 0) + (status?.tacticDone ?? 0) + (status?.warehouseDone ?? 0)
  const planned = (status?.orderTotal ?? 0) + (status?.tacticTotal ?? 0) + (status?.warehouseTotal ?? 0)
  const tuning = status?.state === 'done' && optimized < planned
  const shown = tuning ? optimized : completed
  const target = tuning ? planned : total
  const percent = Math.floor((shown * 1000) / target) / 10
  const label = tuning
    ? optimizationLabel(status)
    : status?.state === 'done'
      ? '已完成'
      : status?.state === 'failed'
        ? '部分待重试'
        : status?.state === 'paused'
          ? '计算暂停'
          : status?.state === 'ready'
            ? '部分已发布'
            : budget
              ? status.highBudget
                ? '阵容重新分金'
                : '低中配重新分金'
              : status?.kind === 'incremental'
                ? '增量更新'
                : '全量更新'
  return (
    <aside className="live-board">
      {status && (
        <>
          <b>
            {label} · {percent.toFixed(1)}%
          </b>
          <progress
            max={target}
            value={shown}
            aria-label={tuning ? '榜单' + label + '进度' : '榜单重算进度'}
          />
          <span className="live-time">{fmtTime(status.publishedAt)} 更新</span>
        </>
      )}
      {failed && <span role="status">更新暂不可用，保留上次成绩</span>}
      <span className="live-actions">
        <button
          type="button"
          aria-label="刷新榜单"
          disabled={busy}
          onClick={() => setChecked((v) => v + 1)}
        >
          <RefreshCw size={15} className={busy ? 'spin' : ''} />
        </button>
        <Hint title="榜单更新进度">
          {status && (
            <p>
              <b>
                {label} · {percent.toFixed(1)}%
              </b>
              <br />
              {tuning && '正式榜已完成 · '}
              {number(completed)} / {number(total)} {budget ? '套新配装' : '场'}
              {budget && !!status.highTotal && (
                <>
                  {' '}
                  · 高配 {number(status.highDone ?? 0)} / {number(status.highTotal)} 套
                </>
              )}
              {!budget && status.state === 'running' && (
                <>
                  {' '}
                  · 第 {status.round + 1} 轮 · 配装 {status.kit + 1}
                </>
              )}
              {!budget && status.kind === 'incremental' && !!status.jobTarget && (
                <>
                  {' '}
                  · 本批 {number(status.jobDone ?? 0)} / {number(status.jobTarget)} 项
                </>
              )}
              {!!status.probes && <> · 乐观初筛 {number(status.probes)} 场</>}
              {!!status.orderTotal && (
                <>
                  <br />
                  配速优化 {number(status.orderDone ?? 0)} / {number(status.orderTotal)} · 胜出{' '}
                  {number(status.orderWins ?? 0)}
                </>
              )}
              {!!status.tacticMismatch && (
                <>
                  <br />有 {number(status.tacticMismatch)} 项旧基准已按当前规则复核，保留历史成绩。
                </>
              )}
              {!!status.tacticTotal && (
                <>
                  <br />
                  操作优化 {number(status.tacticDone ?? 0)} / {number(status.tacticTotal)} · 胜出{' '}
                  {number(status.tacticWins ?? 0)}
                </>
              )}
              {status.tacticDeep != null && (
                <>
                  <br />
                  上档达标深搜 {number(status.tacticDeep)} · 差距小 {number(status.tacticClose ?? 0)} ·
                  上档未达标暂缓 {number(status.tacticDeferred ?? 0)} · 等待上档成绩{' '}
                  {number(status.tacticWaiting ?? 0)}
                </>
              )}
              {!!status.warehouseTotal && (
                <>
                  <br />
                  仓库技复核 {number(status.warehouseDone ?? 0)} / {number(status.warehouseTotal)}
                  {!!status.warehouseStale && (
                    <> · {number(status.warehouseStale)} 项旧基准未能复现，已跳过</>
                  )}
                </>
              )}
            </p>
          )}
          {status && (
            <p>
              {fmtTime(status.publishedAt)} 发布，每 3 分钟检查更新。已覆盖 {number(status.covered)} /{' '}
              {number(status.expected)} 个队伍档位。
            </p>
          )}
          <p>
            服务器按队伍轮流试装，先给各队各档跑出第一条记录，再补充其他配装和样本。浏览、刷新、切换档位都不会启动推演。
          </p>
          {!!status?.warehouseTotal && (
            <p>
              顶配默认仓库技齐全。阿哈未上阵且战斗中出现阿哈时刻倒计时时，分别按无光锥和专锥叠影 5
              复核六场，整组择优计入正式成绩。阿哈上阵时按实际配装计算。
              低、中、高配只在正式未过线、乐观过线时补测，结果见乐观详情，不改正式成绩。
            </p>
          )}
          <p>
            {!!status?.tacticTotal &&
              '操作优化在本期实关比较出手时机和选敌，固定一套操作复测六场，成绩提高后才采用。'}
            {tuning && status.orderTotal
              ? '配速按关卡和档位逐项探索，先测本期攻略和前排。只采用等预算换速后六场复测严格胜出的配装。'
              : budget
                ? '本批按已完成的新增预算方案统计。已验证的原配继续参评。'
                : '进度按当前完整榜单的有效场次计算。'}
            覆盖表示一个队伍档位在所有节点都已经有成绩。「待更新」表示部分样本还未完成，旧成绩暂时保留。配装和分数按同一批次发布。
          </p>
          {status?.errors ? <p>有 {status.errors} 个队伍档位等待复核。其他队伍继续更新。</p> : null}
        </Hint>
      </span>
    </aside>
  )
}
