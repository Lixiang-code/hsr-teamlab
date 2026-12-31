import { useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, History, Search } from 'lucide-react'
import { seasonLife } from '../engine/benchWinners'
import { lineupById, type Lineup } from '../engine/lineups'
import { character } from '../engine/model'
import {
  isRetired,
  retention,
  retireAfter,
  type LifeRecord,
  type LifeSummary,
} from '../engine/seasonLife'
import type { SeasonTarget } from '../engine/seasonTargets'
import { getStage, modeNames } from '../engine/stages'
import { TeamFaces } from './HeroIndex'
import { matchesTeam, teamTerms } from './RankingFilters'
import { Modal } from './common'
import './season-life.css'

type Props = {
  targets: SeasonTarget[]
  tier: number
  onReplay: (line: Lineup) => void
}
const statuses = ['全部', '观察', '玩法退役', '综合退役', '复核中'] as const
const grades = ['低配', '高配', '顶配', '中配']
const outcomes = { pass: '达标', needed: '分队保留', miss: '未达标', unknown: '样本不足' }
const pageSize = 6

const keepGoal = {
  moc: `单队在 ${retention.moc}T 以内通关`,
  pf: `单队达到 ${retention.pf.toLocaleString('zh-CN')} 分`,
  as: `单队通关且达到 ${retention.as.toLocaleString('zh-CN')} 分`,
  king: `骑士或王棋至少 ${retention.king} 星，或绝境通关`,
}

function RecordTag({ item, source }: { item: LifeRecord; source?: string }) {
  const id = item.period.split('|')[0]
  const stage = getStage(id)
  const name = stage?.peak?.title ?? stage?.name.split(' · ')[0] ?? id
  const text = [source, name, outcomes[item.result]].filter(Boolean).join(' · ')
  return (
    <span data-result={item.result} title={text}>
      {text}
    </span>
  )
}

function StatusHistory({ row, label }: { row: LifeSummary[number]; label: string }) {
  const source = row.inheritedFrom === undefined ? undefined : grades[row.inheritedFrom]
  if (source)
    return (
      <div className="life-history">
        <b data-status={label}>
          {row.review && '复核中 · '}随{source}
          {row.comprehensive ? '综合退役' : '退役'}
        </b>
        <RecordTag item={row.last} source={source + '记录'} />
      </div>
    )
  const records = row.comprehensive || !row.recent?.length ? [row.last] : row.recent.slice(-3)
  return (
    <div className="life-history">
      <b data-status={label}>
        {label}
        {row.comprehensive ? ' · 四种玩法均未过线' : row.misses > 0 && ` · 连续 ${row.misses} 期未达标`}
      </b>
      {records.map((item) => (
        <RecordTag item={item} key={item.period} />
      ))}
    </div>
  )
}

export function SeasonLife({ targets, tier, onReplay }: Props) {
  const [show, setShow] = useState(false)
  const [status, setStatus] = useState<(typeof statuses)[number]>('全部')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const target = targets[0]
  if (!target) return null
  const entries = (seasonLife() ?? []).flatMap((row) => {
    if (row.tier !== tier || row.mode !== target.mode) return []
    const line = lineupById.get(row.id)
    const label = row.review
      ? '复核中'
      : row.comprehensive
        ? '综合退役'
        : isRetired(row)
          ? '玩法退役'
          : '观察'
    return line ? [{ row, line, label }] : []
  })
  function close() {
    setShow(false)
    setPage(0)
    setQuery('')
    setStatus('全部')
  }
  const terms = teamTerms(query)
  const filtered = entries.filter(
    ({ line, label }) => (status === '全部' || status === label) && matchesTeam(line, terms),
  )
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const index = Math.min(pages - 1, page)
  const mode = target.mode === 'king' ? '异相仲裁' : modeNames[target.mode]
  return (
    <>
      <button type="button" className="life-open" aria-haspopup="dialog" onClick={() => setShow(true)}>
        <History size={15} />
        观察与退役{entries.length > 0 && <b>{entries.length}</b>}
      </button>
      {show &&
        createPortal(
          <Modal title={'观察与退役 · ' + mode + ' · ' + grades[tier]} wide close={close}>
            <div className="life-list">
              <div className="life-help">
                <strong>玩法保留线 · {keepGoal[target.mode]}</strong>
                <p>
                  常规队本档任一节点过线即达标。首次未达标进入观察，连续 {retireAfter}{' '}
                  期未达标暂停该玩法复算。样本不足中断计数，整套通关需要的队伍会保留。晋升的探索队逐档判断，综合百分位保留线比准入线低
                  10 个百分点，仍有冲分、让位等优势也可保留。
                  {target.mode === 'moc' && '混沌按实际耗轮判定，榜单时限不足时单独补测。'}
                </p>
                <details>
                  <summary>综合退役与档位联动</summary>
                  <p>
                    同一档位取四种玩法各自最新一期的最佳成绩。混沌各路均未通关、虚构不足 20,000
                    分、末日未通关或不足 2,600
                    分、仲裁所有骑士和王棋均未通关，四项同时满足才暂停该档四种玩法的常规复算。
                  </p>
                  <p>
                    两种退役都同步到所有更低档位。跟随退役的队伍只显示来源档的记录。来源档恢复后，再按从高到低的顺序复测。
                  </p>
                </details>
              </div>
              {entries.length > 0 ? (
                <>
                  <div className="life-filter">
                    <div role="group" aria-label="队伍状态">
                      {statuses.map((item) => (
                        <button
                          type="button"
                          key={item}
                          aria-pressed={status === item}
                          onClick={() => {
                            setPage(0)
                            setStatus(item)
                          }}
                        >
                          {item}{' '}
                          {item === '全部'
                            ? entries.length
                            : entries.filter((x) => x.label === item).length}
                        </button>
                      ))}
                    </div>
                    <label>
                      <Search size={14} />
                      <input
                        type="search"
                        value={query}
                        placeholder="搜索队名或成员"
                        aria-label="搜索队名或成员"
                        maxLength={60}
                        onChange={(e) => {
                          setQuery(e.target.value)
                          setPage(0)
                        }}
                      />
                    </label>
                  </div>
                  <small>赛期记录从旧到新排列。载入后可在挑战页试打，不会修改榜单。</small>
                  <div className="life-rows">
                    {filtered
                      .slice(index * pageSize, (index + 1) * pageSize)
                      .map(({ line, row, label }) => (
                        <div className="life-item" key={line.id}>
                          <TeamFaces ids={line.team} size={29} />
                          <div className="life-name">
                            <b>{line.name}</b>
                            <small>{line.team.map((id) => character(id).name).join(' / ')}</small>
                          </div>
                          <button
                            type="button"
                            aria-label={'载入试打 ' + line.name}
                            onClick={() => {
                              close()
                              onReplay(line)
                            }}
                          >
                            载入试打 <ArrowRight size={14} />
                          </button>
                          <StatusHistory row={row} label={label} />
                        </div>
                      ))}
                    {!filtered.length && <p className="life-empty">没有符合筛选条件的队伍</p>}
                  </div>
                  {pages > 1 && (
                    <div className="life-pages">
                      <button type="button" disabled={index === 0} onClick={() => setPage(index - 1)}>
                        上一页
                      </button>
                      <span>
                        {index + 1} / {pages}
                      </span>
                      <button
                        type="button"
                        disabled={index + 1 === pages}
                        onClick={() => setPage(index + 1)}
                      >
                        下一页
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div className="life-empty">
                  <b>本档暂时没有观察或退役队伍</b>
                  <small>每期结束后按整期成绩结算，同一期内反复更新只算一次。</small>
                </div>
              )}
            </div>
          </Modal>,
          document.body,
        )}
    </>
  )
}
