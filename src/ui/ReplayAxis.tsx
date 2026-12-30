import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { ChevronLeft, ChevronRight, LocateFixed, GitBranch } from 'lucide-react'
import type { Analysis } from '../engine/analysis'
import type { Unit, Config } from '../engine/model'
import { replayIndex, eventLane, groupPins, type Marker } from './replayIndex'
import { eventRows, isFoeAction, turnTitle, type Story } from './replayStory'
import { mechanism } from './replaySources'
import { stepTarget, type Playback } from './replayPlayback'
import { numberSnapshot, numberText, type NumberMode } from './numbers'
import { colors, fmt, Modal, stat } from './common'
import { Avatar } from './Symbols'
type Trace = Analysis['report']['first']
type AxisProps = { trace: Trace; team: Unit[]; pos: number; move: (n: number) => void; story: Story }

function pinTime(items: Marker[], events: Trace['events'], mode: NumberMode) {
  const times = items.map(({ index }) => events[index].av)
  const first = numberText(Math.min(...times), mode, 3)
  const last = numberText(Math.max(...times), mode, 3)
  return (first === last ? first : first + ' – ' + last) + ' 行动值'
}

const ReplayPins = memo(function ReplayPins({
  groups,
  events,
  move,
  open,
  selected,
  mode,
  color,
}: {
  groups: ReturnType<typeof groupPins>
  events: Trace['events']
  move: (index: number) => void
  open: (items: Marker[]) => void
  selected: number
  mode: NumberMode
  color: string
}) {
  const buttons = useMemo(
    () =>
      groups.map(({ position, items, level }) => {
        const { index, kind } = items[0]
        const event = events[index]
        const many = items.length > 1
        const choice = items.some((p) => events[p.index].decision)
        const title =
          (choice ? '抉择点 · ' : '') +
          event.name +
          ' · ' +
          pinTime(items, events, mode) +
          ' · ' +
          (many ? '查看 ' + items.length + ' 个事件' : event.action)
        const select = many ? () => open(items) : () => move(index)
        const hasUlt = many && items.some((p) => p.kind === 'ult')
        return {
          items,
          index,
          kind,
          many,
          hasUlt,
          choice,
          title,
          select,
          style: {
            top: position * 100 + '%',
            left: level ? (level < 0 ? '26%' : '74%') : '50%',
            color,
          },
        }
      }),
    [groups, events, move, open, mode, color],
  )
  return buttons.map(({ items, index, kind, many, hasUlt, choice, title, select, style }) => {
    const active = selected >= 0 && items.some((p) => p.index === selected)
    return (
      <button
        type="button"
        key={index}
        title={title}
        aria-label={title}
        aria-current={active ? 'step' : undefined}
        data-choice={choice || undefined}
        aria-haspopup={many ? 'dialog' : undefined}
        onClick={select}
        className={'pin' + (many ? ' pin-stack' : '') + (active ? ' focused' : '')}
        style={style}
      >
        {many ? <b>{items.length}</b> : <span className={'dot ' + kind} />}
        {hasUlt && <span className="dot ult" />}
      </button>
    )
  })
})

function ReplayChoices({
  items,
  events,
  pos,
  close,
  move,
}: {
  items: Marker[]
  events: Trace['events']
  pos: number
  close: () => void
  move: (index: number) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  const [time, setTime] = useState<number>()
  const times = [...new Set(items.map(({ index }) => events[index].av))]
  const shown = time == null ? items : items.filter(({ index }) => events[index].av === time)
  useEffect(() => {
    list.current?.querySelector<HTMLButtonElement>('[aria-current]')?.focus()
  }, [])
  return (
    <Modal title={'选择回放事件 · ' + items.length} close={close}>
      {times.length > 1 && (
        <div className="replay-times">
          <label>
            按行动值筛选
            <select
              value={time ?? ''}
              onChange={(e) => {
                setTime(e.target.value === '' ? undefined : Number(e.target.value))
                list.current?.scrollTo(0, 0)
              }}
            >
              <option value="">全部时刻</option>
              {times.map((av) => (
                <option key={av} value={av}>
                  {fmt(av, 3)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <div className="replay-choices" ref={list}>
        {shown.map(({ index, kind }) => {
          const event = events[index]
          return (
            <button
              type="button"
              key={index}
              data-event-index={index}
              aria-current={index === pos ? 'step' : undefined}
              onClick={() => {
                close()
                move(index)
              }}
            >
              <small>#{index + 1}</small>
              <span className={'dot ' + kind} style={{ color: colors[Math.min(4, event.slot)] }} />
              <span>
                <b>{event.action}</b>
                {event.decision && <span className="ra-choice">抉择点</span>}
                <small>
                  {event.name}
                  {event.target && ' → ' + event.target}
                </small>
              </span>
              <span>
                <b>{fmt(event.av, 3)} 行动值</b>
                <small>
                  {event.damage ? fmt(event.damage) + ' 伤害' : index === pos ? '当前事件' : ''}
                </small>
              </span>
            </button>
          )
        })}
      </div>
    </Modal>
  )
}

export function ValueAxis({
  cfg,
  trace,
  team,
  pos,
  move,
  limit,
  story,
}: AxisProps & { cfg: Config; limit: number }) {
  const { events } = trace
  const waves = trace.combat?.waves
  const [full, setFull] = useState(false)
  const [zoom, scale] = useState(1)
  const end = full
    ? Math.max(limit, events.at(-1)?.av ?? 0, 1)
    : Math.ceil(Math.max(events.at(-1)?.av ?? 0, 1))
  const [width, resize] = useState(0)
  const chart = useRef<HTMLDivElement>(null)
  const [choices, choose] = useState<Marker[]>()
  const open = useCallback((items: Marker[]) => choose(items), [])
  useLayoutEffect(() => {
    const el = chart.current!
    const observer = new ResizeObserver(() => resize(el.clientWidth))
    resize(el.clientWidth)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const count = useMemo(
    () =>
      events.reduce(
        (n, e) => Math.max(n, e.frame?.enemies?.length ?? 0, e.frame?.targetNumber ?? 0),
        cfg.encounter?.enemies?.length ?? 1,
      ),
    [events, cfg],
  )
  // 宽屏分开敌位。窄屏使用同一列，点开仍可按行动值和事件号分别查看。
  const split =
    !!(waves || cfg.encounter?.enemies) && (!width || width - 44 >= (count + team.length) * 52)
  const foes = cfg.encounter ? (split ? count : 1) : 0
  const multi = (width - 44) / (team.length + foes) >= 64
  const length = Math.max(410, Math.min(3200, Math.ceil(end * (width >= 720 ? 2.7 : 1.65)))) * zoom
  const { lanes } = useMemo(() => replayIndex(events, end, split), [events, end, split])
  const groups = useMemo(
    () => lanes.map((pins) => groupPins(pins, length, multi)),
    [lanes, length, multi],
  )
  const step = Math.max(1, Math.ceil((end * 54) / length / 5) * 5)
  const ticks = Array.from(
    { length: Math.max(1, Math.floor((end - (end * 36) / length) / step) + 1) },
    (_, i) => i * step,
  ).concat(end)
  const fences = story.boundaries.filter((b) => b.av <= end)
  const visibleTicks = ticks.filter((x) =>
    fences.every((b) => (Math.abs(b.av - x) * length) / end > 26),
  )
  const at = events[pos].av / end
  useLayoutEffect(() => {
    const el = chart.current!
    const y = length * at
    if (y - 16 < el.scrollTop || y + 94 > el.scrollTop + el.clientHeight)
      el.scrollTop = y - el.clientHeight / 2 + 50
  }, [pos, length, at])
  return (
    <div className="rp-time">
      <div className="row between wrap">
        <div className="row tabsmini wrap">
          <span className="dot basic" />
          普攻
          <span className="dot skill" />
          战技
          <span className="dot ult" />
          终结技
          {cfg.encounter && (
            <>
              <span className="dot reactPin" />
              触发
            </>
          )}
          <span className="ra-choice">
            <GitBranch size={11} />
            抉择点
          </span>
          {groups.some((l) => l.some((g) => g.items.length > 1)) && (
            <span className="pin-hint">点击数字选事件</span>
          )}
        </div>
        <div className="row">
          <label>
            <input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} />
            完整时限
          </label>
          <select
            aria-label="行动值轴缩放"
            value={zoom}
            onChange={(e) => scale(Number(e.target.value))}
          >
            {[1, 2, 4].map((n) => (
              <option key={n} value={n}>
                纵轴 {n}×
              </option>
            ))}
          </select>
        </div>
      </div>
      <div ref={chart} className="ra-vertical">
        <div
          className="ra-vgrid"
          style={{ '--cols': team.length + foes, '--length': length + 'px' } as CSSProperties}
        >
          <div className="ra-vhead">
            <b>AV ↓</b>
            {team.map((u, i) => (
              <span key={i} title={u.c.name} style={{ color: colors[i] }}>
                <Avatar id={u.id} size={25} />
                <b>{u.c.name}</b>
              </span>
            ))}
            {Array.from({ length: foes }, (_, j) => (
              <span key={'f' + j}>{split ? '敌位 ' + (j + 1) : '敌方'}</span>
            ))}
          </div>
          <div className="ra-vbody">
            <div className="ra-ruler">
              {fences.map((b) => (
                <strong
                  key={b.av}
                  data-score={b.score || undefined}
                  style={{ top: (b.av / end) * 100 + '%' }}
                  title={b.label}
                >
                  {fmt(b.av, 1)}
                  <small>{b.score ? '结算' : b.label.split(' ')[0]}</small>
                </strong>
              ))}
              {visibleTicks.map((x) => (
                <small key={x} style={{ top: (x / end) * 100 + '%' }}>
                  {fmt(x, 1)}
                </small>
              ))}
            </div>
            {Array.from({ length: team.length + foes }, (_, i) => (
              <div className="lane" key={i}>
                {ticks.map((x) => (
                  <span key={x} className="ra-tick" style={{ top: (x / end) * 100 + '%' }} />
                ))}
                {waves?.slice(1).map((w) => (
                  <span key={w.wave} className="ra-wave" style={{ top: (w.start / end) * 100 + '%' }} />
                ))}
                {fences.map((b) => (
                  <span
                    key={b.av}
                    className="ra-fence"
                    data-score={b.score || undefined}
                    style={{ top: (b.av / end) * 100 + '%' }}
                  />
                ))}
                <span className="playHead" style={{ top: at * 100 + '%' }} />
                {groups[i] && (
                  <ReplayPins
                    groups={groups[i]}
                    open={open}
                    events={events}
                    move={move}
                    color={colors[Math.min(4, i)]}
                    mode={numberSnapshot()}
                    selected={eventLane(events[pos], split) === i ? pos : -1}
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      {choices && (
        <ReplayChoices
          items={choices}
          events={events}
          pos={pos}
          move={move}
          close={() => choose(undefined)}
        />
      )}
    </div>
  )
}

function actionLabel(e: Trace['events'][number]) {
  if (e.action.endsWith('强化普攻')) return e.action.replace('强化普攻', '强普')
  if (e.action.includes('终结技')) return '终结技'
  if (e.action.includes('附加伤害')) return '附伤'
  if (e.action.includes('追加攻击')) return '追击'
  if (e.action.includes('欢愉技')) return '欢愉技'
  return e.action.split(' · ').at(-1)!
}

function tileResult(e: Trace['events'][number], amountDealt = e.damage) {
  const amount = (v: number) => numberText(v, numberSnapshot() === 'latin' ? 'latin' : 'han')
  if (amountDealt) return amount(amountDealt)
  if (e.frame?.incoming) return '−' + amount(e.frame.incoming)
  if (e.frame?.absorbed) return '盾挡 ' + amount(e.frame.absorbed)
  if (e.frame?.healing) return '+' + amount(e.frame.healing)
  if (e.decision && e.sp !== e.decision.beforeSP) return '战技点 ' + e.decision.beforeSP + '→' + e.sp
  return e.target && '→ ' + e.target
}

const rowHeight = 142
export function EventAxis({ trace, team, pos, move, story }: AxisProps) {
  const { events } = trace
  const grid = useRef<HTMLDivElement>(null)
  const [width, resize] = useState(900)
  const [first, scroll] = useState(0)
  const capacity = Math.max(3, Math.floor(width / (width < 520 ? 82 : 88)))
  const { rows, byEvent, tileOf } = useMemo(
    () => eventRows(events, story, capacity),
    [events, story, capacity],
  )
  const selected = byEvent[pos]
  const selectedTile = tileOf[pos]
  const depth = Math.min(3, rows.length)
  const top = Math.min(first, rows.length - depth)
  const start = Math.max(0, top - 2)
  const locate = useCallback(() => {
    const el = grid.current!
    el.scrollTop = (selected - 1) * rowHeight
    scroll(Math.floor(el.scrollTop / rowHeight))
  }, [selected])
  useLayoutEffect(() => {
    const el = grid.current!
    const observer = new ResizeObserver(() => resize(el.clientWidth))
    resize(el.clientWidth)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const el = grid.current!
    if (
      selected * rowHeight < el.scrollTop ||
      (selected + 1) * rowHeight > el.scrollTop + el.clientHeight
    )
      locate()
  }, [locate, pos, capacity, depth, selected])

  return (
    <>
      <div
        className="ra-chart"
        ref={grid}
        aria-label="按结算顺序排列的事件"
        style={{ height: depth * rowHeight }}
        onScroll={(e) => scroll(Math.max(0, Math.floor(e.currentTarget.scrollTop / rowHeight)))}
      >
        <div style={{ height: rows.length * rowHeight, paddingTop: start * rowHeight }}>
          {rows.slice(start, top + depth + 3).map(({ blocks }, r) => {
            const head = story.sources[blocks[0].tiles[0].index].start
            const { moment, crossed, marks } = story.rows[head]
            const boundary = crossed.map((b) => fmt(b.av, 2) + ' AV · ' + b.label)
            if (marks.includes('换波')) boundary.push('第 ' + events[head].frame?.wave + ' 波')
            const first = moment.start === head
            const delta = head ? events[head].av - events[head - 1].av : 0
            const total = events[moment.end - 1].total - (events[moment.start - 1]?.total ?? 0)
            return (
              <div className="ra-row" key={r + start} style={{ height: rowHeight }}>
                <div
                  className="ra-moment"
                  data-boundary={boundary.length ? true : undefined}
                  data-continued={(!first && !boundary.length) || undefined}
                >
                  <b>{fmt(events[head].av, 3)} AV</b>
                  <span>
                    {first
                      ? head
                        ? '+' + (delta < 0.001 ? '<0.001' : fmt(delta, 3))
                        : '开场'
                      : '同刻续行'}
                  </span>
                  {boundary.length > 0 ? (
                    <strong>{boundary.join(' · ')}</strong>
                  ) : (
                    <small>
                      同刻 {moment.end - moment.start} 条
                      {total > 0 && ' · ' + numberText(total, 'han') + ' 伤害'}
                    </small>
                  )}
                </div>
                <div
                  className="ra-strip"
                  data-sparse={
                    blocks.reduce((n, b) => n + b.tiles.length, 0) * 330 < width || undefined
                  }
                >
                  {blocks.map(({ group, tiles, size }) => {
                    const { turn } = group
                    const head = tiles[0].index
                    const more = story.sources[head].start !== group.start
                    const endTile = tiles.at(-1)!
                    const tail = mechanism(events[endTile.index])
                      ? endTile.indices.at(-1)!
                      : endTile.index
                    const id = turn?.id ?? story.rows[head].turnNo + 1
                    const owner = team.findIndex((u) => u.c.name === turn?.owner)
                    const av = events[group.start].av
                    const name = turnTitle(turn)
                    return (
                      <div
                        key={head}
                        className="ra-block"
                        data-current={group === story.rows[pos].group || undefined}
                        style={
                          {
                            flex: size,
                            '--owner': owner < 0 ? 'var(--muted)' : colors[owner],
                          } as CSSProperties
                        }
                      >
                        <button
                          type="button"
                          className="ra-band"
                          onClick={() => move(group.start)}
                          title={
                            name +
                            ' · ' +
                            fmt(av, 3) +
                            ' 行动值 · 事件 #' +
                            (group.start + 1) +
                            '–' +
                            group.end
                          }
                        >
                          <b>
                            {more ? '续 ' : ''}
                            {id}
                          </b>
                          <strong>{name}</strong>
                          {size > 1 && (
                            <span>
                              #{head + 1}
                              {tail > head ? '–' + (tail + 1) : ''}
                            </span>
                          )}
                        </button>
                        <div className="ra-tiles">
                          {tiles.map(({ index: i, size, indices, damage, mark, previous }) => {
                            const e = events[i]
                            const bonus = story.sources[i].bonus
                            const merged = mechanism(e) && indices.length > 1
                            const active = selectedTile.index === i
                            const subtitle = tileResult(e, damage)
                            const decision = e.decision?.kind
                            const hint = decision
                              ? decision === 'ult'
                                ? '终结技施放时机'
                                : decision === 'basic'
                                  ? '选择普攻'
                                  : decision === 'skill'
                                    ? '选择战技'
                                    : '选择辅助行动'
                              : ''
                            const actor = team[e.slot]
                            const enemy = !actor && isFoeAction(e)
                            const target = e.target && ' → ' + e.target
                            const title =
                              '#' +
                              (i + 1) +
                              ' · ' +
                              fmt(e.av, 3) +
                              ' 行动值 · ' +
                              e.name +
                              ' · ' +
                              e.action +
                              target +
                              (hint ? ' · 抉择点 · ' + hint : '') +
                              (bonus
                                ? ' · 附伤 ' +
                                  fmt(bonus.damage) +
                                  ' · ' +
                                  Array.from(bonus.labels.keys()).join('、')
                                : '') +
                              (merged ? ' · ' + indices.length + ' 条合计 ' + fmt(damage) : '')
                            const sp =
                              e.decision &&
                              e.sp !== e.decision.beforeSP &&
                              (e.sp > e.decision.beforeSP ? '+' : '') + (e.sp - e.decision.beforeSP)
                            const ult = e.decision?.kind === 'ult' || e.action === '终结技'
                            return (
                              <button
                                type="button"
                                className="ra-tile"
                                title={title}
                                aria-label={title}
                                key={i}
                                data-type={enemy ? 'enemy' : !actor ? 'field' : ult ? 'ult' : 'actor'}
                                data-wide={size > 1 || undefined}
                                data-index={active ? pos : i}
                                data-source={i}
                                data-choice={decision}
                                data-change={
                                  (previous != null &&
                                    story.rows[i].moment === story.rows[previous].moment &&
                                    (events[previous].slot !== e.slot ||
                                      events[previous].name !== e.name)) ||
                                  undefined
                                }
                                aria-current={active ? 'step' : undefined}
                                style={
                                  {
                                    flex: size,
                                    '--actor': actor
                                      ? colors[e.slot]
                                      : enemy
                                        ? 'var(--enemy-stroke)'
                                        : 'var(--muted)',
                                  } as CSSProperties
                                }
                                onClick={() => move(i)}
                              >
                                <span className="ra-source">
                                  {actor ? (
                                    <Avatar id={actor.id} size={19} />
                                  ) : (
                                    <b>{enemy ? '敌' : '场'}</b>
                                  )}
                                  {(size > 1 || (actor && actor.c.name !== e.name)) && (
                                    <strong>{e.name}</strong>
                                  )}
                                  {decision && (
                                    <span className="ra-choice" title={'抉择点 · ' + hint}>
                                      <GitBranch size={11} />
                                      抉择点
                                    </span>
                                  )}
                                  <small>
                                    #{i + 1}
                                    {merged ? '–' + (indices.at(-1)! + 1) : ''}
                                  </small>
                                </span>
                                <span className="ra-skill">
                                  <b>
                                    {ult &&
                                    turn?.stages.some((s) => s.event === i && s.label === '插入终结技')
                                      ? '插入终结技'
                                      : merged
                                        ? '机制结算 ×' + indices.length
                                        : e.action === '附加伤害'
                                          ? '时点结算'
                                          : actionLabel(e)}
                                  </b>
                                  {mark && <em>{mark}</em>}
                                </span>
                                <span className="ra-extra">
                                  {e.name} · {e.action}
                                  {target}
                                  <small>{e.reason}</small>
                                </span>
                                <span className="ra-result">
                                  <b>{subtitle || '—'}</b>
                                  {bonus ? (
                                    <small className="ra-bonus">
                                      附伤 {numberText(bonus.damage, 'han')}
                                    </small>
                                  ) : (
                                    sp && !subtitle.startsWith('战技点') && <small>{sp} 点</small>
                                  )}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      </div>
      {selectedTile.indices.length > 1 && (
        <div className="ra-parts" role="group" aria-label="块内原始记录">
          <span>{mechanism(events[selectedTile.index]) ? '机制结算' : '来源与附伤'}</span>
          {selectedTile.indices.map((index) => {
            const item = events[index]
            const hit = item.frame?.targetNumber
            return (
              <button
                type="button"
                key={index}
                aria-pressed={index === pos}
                onClick={() => move(index)}
                title={item.name + ' · ' + item.reason + ' → ' + item.target}
              >
                #{index + 1} {item.name} · {item.action === '附加伤害' ? '附伤' : actionLabel(item)}{' '}
                {hit && '→ 敌' + hit + ' · '}
                {fmt(item.damage)}
              </button>
            )
          })}
        </div>
      )}
      <div className="ra-page">
        <button disabled={!top} onClick={() => grid.current!.scrollBy({ top: -rowHeight * depth })}>
          <ChevronLeft size={14} />
          前一屏
        </button>
        <button onClick={locate}>
          <LocateFixed size={14} />
          定位 #{pos + 1}
        </button>
        <button
          disabled={top + depth >= rows.length}
          onClick={() => grid.current!.scrollBy({ top: rowHeight * depth })}
        >
          后一屏
          <ChevronRight size={14} />
        </button>
      </div>
    </>
  )
}

export function ReplayList({
  story,
  trace,
  pos,
  move,
  axis,
  playback,
  playing,
  pause,
}: Omit<AxisProps, 'team'> & {
  axis: boolean
  playback?: Playback
  playing: boolean
  pause: () => void
}) {
  const [range, change] = useState<'near' | 'same' | 'turn'>(axis ? 'turn' : 'near')
  // 只固定正在浏览的列表窗口。播放游标和战场仍往前走，手动浏览期间不抢滚动位置。
  const [anchor, browse] = useState<number>()
  const pinned = playing && anchor != null
  const center = pinned ? anchor : pos
  useEffect(() => {
    if (!playing) browse(undefined)
  }, [playing])
  const inspect = () => {
    if (playing && list.current && list.current.scrollHeight > list.current.clientHeight) browse(center)
  }
  const { group, moment } = story.rows[center]
  const span =
    range === 'same'
      ? moment
      : range === 'turn'
        ? group
        : { start: Math.max(0, center - 6), end: Math.min(trace.events.length, center + 7) }
  const summary = range === 'near' && playback?.byEvent[center]
  const items =
    summary && playback && summary.start === center
      ? playback.steps
          .slice(Math.max(0, summary.number - 6), summary.number + 7)
          .map((step) => ({ i: step.start, step }))
      : trace.events.slice(span.start, span.end).map((_, j) => ({ i: span.start + j, step: undefined }))
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = list.current!,
      el = box.querySelector<HTMLElement>('[aria-current]')
    if (!el || pinned) return
    if (
      range === 'near' ||
      el.offsetTop < box.scrollTop ||
      el.offsetTop + el.offsetHeight > box.scrollTop + box.clientHeight
    )
      box.scrollTop = el.offsetTop - (box.clientHeight - el.offsetHeight) / 2
  }, [pos, range, playback, pinned])
  return (
    <section className="ra-log" aria-label="行动顺序">
      <div className="ra-choose">
        <button
          aria-pressed={range === 'near'}
          onClick={() => {
            pause()
            change('near')
          }}
        >
          前后
        </button>
        <button
          aria-pressed={range === 'turn'}
          onClick={() => {
            pause()
            change('turn')
          }}
        >
          本回合 {group.end - group.start}
        </button>
        <button
          aria-pressed={range === 'same'}
          onClick={() => {
            pause()
            change('same')
          }}
        >
          同刻 {moment.end - moment.start}
        </button>
        {pinned ? (
          <button className="rp-follow" onClick={() => browse(undefined)}>
            跟随播放
          </button>
        ) : (
          <small>
            {summary && summary.start === pos
              ? summary.number + 1 + ' / ' + playback!.steps.length
              : range === 'near'
                ? '#' + (pos + 1)
                : pos - span.start + 1 + ' / ' + (span.end - span.start)}
          </small>
        )}
      </div>
      <div
        ref={list}
        className="ra-events"
        onWheel={inspect}
        onTouchMove={inspect}
        onPointerDown={(ev) => {
          if (ev.target === ev.currentTarget) inspect()
        }}
      >
        {items.map(({ i, step }) => {
          const e = trace.events[step?.main ?? i]
          const marks = step?.marks ?? story.rows[i].marks
          const target = stepTarget(e, step)
          const damage = step?.damage ?? e.damage
          const count = step?.count ?? 1
          return (
            <button
              type="button"
              key={i}
              data-index={i}
              aria-current={i === pos ? 'step' : undefined}
              data-field={e.slot >= 4 || undefined}
              onClick={() => move(i)}
            >
              <small>
                #{i + 1}
                {step && step.end > i + 1 && '–' + step.end}
              </small>
              <span>
                <b style={{ color: colors[Math.min(4, e.slot)] }}>{step?.boundary ?? e.name}</b>{' '}
                {step?.boundary ? '时点结算' : e.action}
                {count > 1 && ' ×' + count}
                <small>
                  {target && '→ ' + target}
                  {step?.bonus && <span className="ra-bonus"> · 附伤 {fmt(step.bonus.damage)}</span>}
                  {!!step?.collateral &&
                    (step.mechanisms === step.attached ? ' · 机制 +' : ' · 关联 +') +
                      fmt(step.collateral)}
                  {marks.length > 0 && ' · ' + marks.join(' · ')}
                </small>
              </span>
              <strong>
                {damage
                  ? fmt(damage)
                  : e.frame?.healing
                    ? '+' + fmt(e.frame.healing)
                    : e.decision
                      ? '点 ' + e.sp
                      : ''}
              </strong>
            </button>
          )
        })}
      </div>
    </section>
  )
}
