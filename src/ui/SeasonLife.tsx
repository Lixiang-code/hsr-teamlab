import { useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, History, Search } from 'lucide-react'
import { seasonLife } from '../engine/benchWinners'
import { lineupById, type Lineup } from '../engine/lineups'
import { character } from '../engine/model'
import type { LifeRecord } from '../engine/seasonLife'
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
const statuses = ['全部', '观察', '退役', '复核中'] as const
const grades = ['低配', '高配', '顶配', '中配']
const outcomes = { pass: '达标', needed: '分队保留', miss: '未达标', unknown: '样本不足' }
const pageSize = 6

function goal(targets: SeasonTarget[]) {
  const target = targets[0]
  switch (target.mode) {
    case 'moc':
      return '单队 5 轮内通关'
    case 'pf':
      return '单队达到 ' + target.goal?.toLocaleString('zh-CN') + ' 分'
    case 'as':
      return '单队通关且达到 ' + target.goal?.toLocaleString('zh-CN') + ' 分'
    case 'king':
      return '骑士或王棋取得三星，或绝境通关'
  }
}

function RecordTag({ item }: { item: LifeRecord }) {
  const id = item.period.split('|')[0]
  const stage = getStage(id)
  const name = stage?.peak?.title ?? stage?.name.split(' · ')[0] ?? id
  return (
    <span data-result={item.result} title={name + ' · ' + outcomes[item.result]}>
      {name} · {outcomes[item.result]}
    </span>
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
    const label = row.review ? '复核中' : row.misses >= 3 ? '退役' : '观察'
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
                <strong>任一节点达标即保留 · {goal(targets)}</strong>
                <p>
                  同一玩法、同一档位连续 2 期未达标进入观察，连续 3
                  期退役，暂停该档玩法的常规复算。样本不足会中断连续计数。整套通关方案需要的队伍会保留。
                </p>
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
                  <small>最近三期记录从旧到新排列。载入后可在挑战页试打，不会修改榜单。</small>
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
                          <div className="life-history">
                            <b data-status={label}>
                              {label} · 连续 {row.misses} 期未达标
                            </b>
                            {(row.recent?.length ? row.recent.slice(-3) : [row.last]).map((item) => (
                              <RecordTag item={item} key={item.period} />
                            ))}
                          </div>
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
