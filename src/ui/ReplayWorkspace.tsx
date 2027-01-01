import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useRef,
  useSyncExternalStore,
  type CSSProperties,
} from 'react'
import {
  Play,
  Pause,
  SkipForward,
  SkipBack,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  ChartGantt,
  ListFilter,
  BookOpenText,
  Maximize2,
  Minimize2,
  Flag,
} from 'lucide-react'
import { resourceLimit, resourceName, pointLimit } from '../engine/capacity'
import type { Analysis } from '../engine/analysis'
import { resolve, type Config } from '../engine/model'
import { battleLimit, getStage } from '../engine/stages'
import { scoreUnit, Points } from './Stages'
import { FieldCompare } from './FieldCompare'
import { HitTable } from './HitTable'
import { Phases } from './Phases'
import { EncounterFrame } from './Encounter'
import { colors, fmt, stat } from './common'
import { playbackFrame, playbackSteps } from './replayPlayback'
import { foeName, replayStory, turnTitle, type Story } from './replayStory'
import { EventAxis, ValueAxis, ReplayList } from './ReplayAxis'
import { ReplayStage, EffectLabel, TargetMeters } from './ReplayStage'
import './replay-workspace.css'
import { ReplayDesk } from './ReplayDesk'

type Trace = Analysis['report']['first']
type View = 'play' | 'events' | 'time'
export type Cursor = ReturnType<typeof createCursor>
function initialEvent(events: Trace['events']) {
  const key = new URLSearchParams(location.search).get('case')
  return Math.max(
    0,
    events.findIndex((e, i) => {
      if (key === 'field-saber')
        return (
          e.name === 'Saber' &&
          e.action === '战技' &&
          events.slice(0, i).some((v) => v.name === 'Saber' && v.action === '战技')
        )
      if (key === 'field-ratio') return e.name === '停云' && e.action === '终结技'
      if (key === 'aha') return e.action === '阿哈结算'
      if (key === 'stage4') return !!e.frame?.elation?.up
      if (key === 'spark4') return e.action.includes('直播连线')
      if (key === 'silver999') return e.action.includes('百段')
      if (key === 'fever') return e.name === '晴空乐手'
      if (key === 'zero') return e.action.includes('零号连线')
      if (key === 'decimation') return e.action.endsWith('歼破')
      if (key === 'verdict') return e.action.endsWith('裁决')
      if (key === 'orbit6') return e.action.includes('轨道脉冲')
      if (key === 'pearl4') return e.slot === 0 && (e.action === '战技' || e.action === '普攻')
      if (key === 'encore') return e.slot === 0 && e.action === '终结技'
      if (key === 'orbit') return e.action.includes('助战')
      if (key === 'forge') return e.name === '千冶·刃' && e.action === '战技'
      if (key === 'garment') return e.name === '衣匠' && e.action.includes('连携')
      if (key === 'netherwing') return e.action.includes('焰息 1')
      if (key === 'memoria') return (e.frame?.memos?.length ?? 0) >= 3
      if (key === 'cycles') return e.reason.includes('回路连接')
      if (key === 'phainon') return e.action.includes('死星天裁')
      if (key === 'evernight') return e.action.includes('消耗忆质')
      if (key === 'chains') return e.action === '战技' && e.name === '姬子'
      if (key === 'harmony') return e.name === '布洛妮娅' && e.action === '战技'
      if (key === 'storms') return e.action === '终结技' && e.name === '卡芙卡'
      if (key === 'resurgence') return e.frame?.wave === 2
      if (key === 'guard') return e.action === '穿刺'
      if (key === 'wave') return e.action === '爆裂指令'
      if (key === 'jingliu-auto') return e.name === '镜流' && e.action === '终结技'
      if (key === 'swarm') return e.action === '真蛰虫分裂'
      if (key === 'cocolia') return e.action === '灭世纪的预兆'
      if (key === 'rebloom') return e.action === '回生'
      if (key === 'arm') return e.action === '等待指令'
      if (key === 'ram') return e.action === '冲撞'
      if (key === 'core') return e.action === '引擎狭缝'
      if (key === 'deer') return e.action === '首领转阶段'
      if (key === 'swords') return e.action === '燕归来'
      if (key === 'frost') return e.action === '永冬之雨'
      if (key === 'lord') return e.name === '景元' && e.action === '追加攻击'
      if (key === 'fuxuan') return e.action === '敌方攻击' && e.target !== '符玄'
      if (key === 'jingliu') return e.name === '镜流' && e.action === '强化战技'
      if (key === 'mei') return e.action === '延后恢复'
      if (key === 'topaz') return e.reason.includes('账账')
      return true
    }),
  )
}

// 战报页签之间仅共享样本的事件下标和视图，不缓存或复制战斗快照。
export function createCursor(events: Trace['events']) {
  const count = events.length
  let current = { pos: initialEvent(events), view: 'play' as View }
  const listeners = new Set<() => void>()
  return {
    read: () => current,
    subscribe: (notify: () => void) => {
      listeners.add(notify)
      return () => {
        listeners.delete(notify)
      }
    },
    move: (pos: number, view = current.view) => {
      current = { pos: Math.max(0, Math.min(count - 1, pos)), view }
      for (const notify of listeners) notify()
    },
  }
}

function Jumps({
  story,
  trace,
  move,
  pause,
}: {
  story: Story
  trace: Trace
  move: (i: number) => void
  pause: () => void
}) {
  const options = useMemo(
    () =>
      Array.from(story.keys, ([key, ids]) => (
        <optgroup label={key + ' · ' + ids.length} key={key}>
          {ids.map((i) => (
            <option key={i} value={i}>
              {key} · #{i + 1} {trace.events[i].name} {key === '抉择点' && trace.events[i].action} ·{' '}
              {fmt(trace.events[i].av, 3)}
            </option>
          ))}
        </optgroup>
      )),
    [story, trace],
  )
  return (
    <label className="rp-jump">
      <ListFilter size={15} />
      <select
        value=""
        disabled={!options.length}
        aria-label="跳转关键事件"
        onPointerDown={pause}
        onChange={(ev) => move(Number(ev.target.value))}
      >
        <option value="" disabled>
          关键事件
        </option>
        {options}
      </select>
    </label>
  )
}
function TurnInfo({
  story,
  trace,
  pos,
  move,
}: {
  story: Story
  trace: Trace
  pos: number
  move: (i: number) => void
}) {
  const { events } = trace
  const { group, turnNo } = story.rows[pos]
  const [anchor, pin] = useState<number>()
  const start = events[group.start],
    last = events[group.end - 1]
  const delta = turnNo > 0 ? start.av - events[story.turns[turnNo - 1].start].av : 0
  const damage = last.total - (events[group.start - 1]?.total ?? 0)
  const before = start.decision?.beforeSP ?? events[group.start - 1]?.sp
  const reference = anchor != null ? events[anchor] : undefined
  return (
    <div className="ra-turn">
      <div>
        <strong>{turnTitle(group.turn)}</strong>
        <span>{fmt(start.av, 3)} 行动值</span>
        {turnNo > 0 && <span>{delta === 0 ? '与上一时点同刻' : '距上一时点 ' + fmt(delta, 3)}</span>}
        <button aria-pressed={!!reference} onClick={() => pin(reference ? undefined : pos)}>
          <Flag size={13} />
          {reference ? '取消起点' : '设为起点'}
        </button>
      </div>
      <div>
        <span>
          事件 #{group.start + 1}
          {group.end > group.start + 1 ? '–' + group.end : ''}
        </span>
        <span>
          期间伤害 <b>{fmt(damage)}</b>
        </span>
        {before != null && (
          <span>
            战技点{' '}
            <b>
              {before} → {last.sp}
            </b>
          </span>
        )}
      </div>
      {reference && anchor != null && (
        <div className="ra-measure">
          <button onClick={() => move(anchor)}>回到 #{anchor + 1}</button>
          <span>相隔 {fmt(Math.abs(events[pos].av - reference.av), 3)} 行动值</span>
          <span>累计伤害差 {fmt(Math.abs(events[pos].total - reference.total))}</span>
        </div>
      )}
    </div>
  )
}

export function Trajectory({
  cfg,
  trace,
  index,
  cursor,
  showLog,
  inlineDetails,
  highlightTactics,
}: {
  cfg: Config
  trace: Trace
  index: number
  cursor?: Cursor
  inlineDetails?: boolean
  highlightTactics?: boolean
  showLog?: () => void
}) {
  const { events } = trace
  const store = useMemo(() => cursor ?? createCursor(events), [events, cursor])
  const { pos, view } = useSyncExternalStore(store.subscribe, store.read)
  const [playing, play] = useState(false),
    [rate, speed] = useState(1)
  const [snapshot, setSnapshot] = useState(() => new URLSearchParams(location.search).has('case'))
  const axis = view !== 'play'
  const desk = !axis && !inlineDetails
  const [full, setFull] = useState(false)
  useEffect(() => {
    if (!full) return
    const escape = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return
      const top = Array.from(document.querySelectorAll('dialog[open]')).at(-1)
      if (top !== (root.current?.closest('dialog[open]') ?? undefined)) return
      ev.preventDefault()
      setFull(false)
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [full])
  const root = useRef<HTMLElement>(null)
  const team = useMemo(() => cfg.team.map(resolve), [cfg.team])
  const waves = trace.combat?.waves
  const end = battleLimit(cfg)
  const stage = getStage(cfg.encounter?.challenge)
  const story = useMemo(
    () =>
      replayStory(events, trace.timeline, {
        limit: Math.max(end, events.at(-1)?.av ?? 0),
        rule: stage?.peak
          ? 'king'
          : stage?.mode === 'as'
            ? 'score'
            : cfg.encounter?.waveRule === 'continuous'
              ? 'continuous'
              : 'memory',
        waveStarts: waves?.map((w) => w.start) ?? [],
      }),
    [trace, stage, end, cfg.encounter, waves],
  )
  const waveStart = useMemo(() => {
    const map = new Map<number, number>()
    events.forEach((e, i) => {
      const w = e.frame?.wave
      if (w && !map.has(w)) map.set(w, i)
    })
    return map
  }, [events])
  const [combine, setCombine] = useState(true)
  const playback = useMemo(() => playbackSteps(events, story, combine), [events, story, combine])
  const step = !axis ? playback.byEvent[pos] : undefined
  // 滑块、日志、关键事件仍可精确定位组内任意一条。
  const batch = step && step.start === pos && (step.end > pos + 1 || step.bonus) ? step : undefined
  const next = step ? playback.nextAction(step.end) : pos + 1
  const back = step
    ? step.start === pos
      ? (playback.steps[step.number - 1]?.start ?? 0)
      : step.start
    : pos - 1
  const [pauseNotice, showPause] = useState(false)
  const pause = useCallback(() => {
    if (playing) showPause(true)
    play(false)
  }, [playing])
  useEffect(() => {
    if (!pauseNotice) return
    const id = setTimeout(() => showPause(false), 1200)
    return () => clearTimeout(id)
  }, [pauseNotice])
  const move = useCallback(
    (i: number) => {
      pause()
      store.move(i)
    },
    [store, pause],
  )
  function switchView(next: View) {
    pause()
    if (next !== 'play') setFull(false)
    store.move(pos, next)
  }
  const toggle = () => {
    if (playing) {
      pause()
      return
    }
    if (next >= events.length) {
      const first = playback.nextAction(0)
      if (first >= events.length) return
      store.move(first)
    } else if (step?.boundary) store.move(next)
    else if (step && step.start !== pos) store.move(step.start)
    showPause(false)
    play(true)
  }
  useEffect(() => {
    if (!playing) return
    if (next >= events.length) {
      play(false)
      return
    }
    const id = setTimeout(() => store.move(next), 1200 / rate)
    return () => clearTimeout(id)
  }, [next, playing, rate, events.length, store])
  useEffect(() => {
    const key = (ev: KeyboardEvent) => {
      const el = ev.target as HTMLElement
      if (
        ev.defaultPrevented ||
        ev.ctrlKey ||
        ev.metaKey ||
        ev.altKey ||
        el.isContentEditable ||
        el.closest('input,textarea,select')
      )
        return
      if (el !== document.body && !root.current?.contains(el)) return
      if (
        Array.from(document.querySelectorAll('dialog[open]')).at(-1) !==
        (root.current?.closest('dialog[open]') ?? undefined)
      )
        return
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') move(ev.key === 'ArrowRight' ? next : back)
      else if (ev.code === 'Space' && !axis && !el.closest('button') && !ev.repeat) toggle()
      else return
      ev.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [pos, next, back, axis, playing, move])
  const tactics = useMemo(() => {
    if (!cfg.tactic) return []
    // 只标出实际发生过的终结技。同一行动值内仍保留玩家的施放次序。
    const { hold, firstUlt, relay } = cfg.tactic
    const casts = firstUlt ? [{ slot: firstUlt.slot, cast: 1 }, ...hold] : [...hold]
    if (firstUlt && relay?.waitForSkill) casts.push({ slot: firstUlt.slot, cast: 3 })
    if (firstUlt && relay?.saveNext) casts.push({ slot: firstUlt.slot, cast: 4 })
    return casts
      .flatMap(({ slot, cast }) => {
        let count = 0
        const i = events.findIndex(
          (event) => event.slot === slot && event.decision?.kind === 'ult' && ++count === cast,
        )
        return i < 0 ? [] : [{ i, slot, cast }]
      })
      .sort((a, b) => a.i - b.i)
  }, [events, cfg.tactic])
  const clear = trace.combat?.clearAV
  const finishAV = clear ?? trace.timeline.at(-1)?.av
  const damageWindow = typeof trace.damage300 === 'number' && (
    <div className="damage300-trace">
      前 300 行动值总伤 <b>{fmt(trace.damage300)}</b>
      {stage && trace.combat?.stageScore != null && (
        <span>
          {' '}
          · {scoreUnit(stage)}{' '}
          <b>
            <Points stage={stage} value={trace.combat.stageScore} />
          </b>
        </span>
      )}
      {stage?.peak ? (
        <span> · {clear != null ? trace.combat!.spentCycles + 'T 通关' : '未通关'}</span>
      ) : (
        finishAV != null &&
        finishAV < 300 && (
          <span>
            {' '}
            · {clear != null ? '提前通关' : '轨迹结束'}于 {fmt(finishAV, 2)} 行动值
          </span>
        )
      )}
    </div>
  )
  if (!events[pos])
    return (
      <div className="card">
        时间窗口内没有行动，请提高速度或轮数。
        {damageWindow}
        <Phases timeline={trace.timeline} selected={-1} events={[]} jump={() => {}} />
      </div>
    )

  const { group, turnNo, moment } = story.rows[pos]
  const marks = batch?.marks ?? story.rows[pos].marks
  const { event: e, action } = playbackFrame(events, team, pos, batch)
  const last = batch ? batch.end - 1 : pos
  const mainCount = batch?.count ?? 1
  const props = { trace, team, pos, move, story }
  const result = e.damage
    ? fmt(e.damage) + ' 伤害'
    : e.frame?.incoming
      ? fmt(e.frame.incoming) + ' 损血'
      : e.frame?.absorbed
        ? fmt(e.frame.absorbed) + ' 抵挡'
        : e.frame?.healing
          ? fmt(e.frame.healing) + ' 治疗'
          : ''
  const stepper = (
    <div className="rp-stepper">
      <button disabled={!turnNo} onClick={() => move(story.turns[turnNo - 1].start)}>
        <ChevronLeft size={15} />
        上一时点
      </button>
      <button
        disabled={turnNo === story.turns.length - 1}
        onClick={() => move(story.turns[turnNo + 1].start)}
      >
        下一时点
        <ChevronRight size={15} />
      </button>
      <button disabled={moment.end === events.length} onClick={() => move(moment.end)}>
        下个时刻
        <ChevronsRight size={15} />
      </button>
    </div>
  )
  const controls = (
    <>
      <div className="row controls">
        <button title="回到开头" aria-label="回到开头" onClick={() => move(0)}>
          <RotateCcw size={16} />
        </button>
        <button title="上一步" aria-label="上一步" disabled={!pos} onClick={() => move(back)}>
          <SkipBack size={16} />
        </button>
        {!axis && (
          <button className="roundPlay" aria-label={playing ? '暂停' : '播放'} onClick={toggle}>
            {playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
            {pauseNotice && (
              <span className="rp-pause-flash" role="status">
                <Pause size={13} fill="currentColor" />
                已暂停
              </span>
            )}
          </button>
        )}
        <button
          title="下一步"
          aria-label="下一步"
          disabled={next >= events.length}
          onClick={() => move(next)}
        >
          <SkipForward size={16} />
        </button>
        <input
          onPointerDown={pause}
          aria-label="回放进度"
          type="range"
          min="0"
          max={events.length - 1}
          value={pos}
          onChange={(e) => move(+e.target.value)}
        />
        <small>
          {last + 1} / {events.length}
        </small>
        {!axis && (
          <select aria-label="回放倍速" value={rate} onChange={(e) => speed(+e.target.value)}>
            {[0.5, 1, 2, 4].map((x) => (
              <option key={x} value={x}>
                {x}×
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="footline">
        样本 {index + 1} · {fmt(e.av, 3)} 行动值 · 累计{cfg.encounter ? '伤害' : '直伤'} {fmt(e.total)}
        {' · '}
        {waves
          ? '第 ' +
            (e.frame?.wave ?? 1) +
            ' 波 · 波内 ' +
            fmt(e.av - (waves[(e.frame?.wave ?? 1) - 1]?.start ?? 0), 3) +
            ' 行动值'
          : cfg.cycles + ' 轮共 ' + end + ' 行动值'}
        {e.frame?.elation && (
          <span>
            {' '}
            · {e.frame.elation.up ? '爽点' : '笑点'} {stat(e.frame.elation.punch)}
          </span>
        )}
      </div>
    </>
  )
  const headline = (
    <div className="rp-headline">
      <div className="eventMain">
        <b style={{ color: colors[Math.min(4, e.slot)] }} title={e.name}>
          {e.name}
        </b>
        <span title={e.action}>{e.action}</span>
        <ChevronRight size={15} />
        <span title={e.target}>{e.target}</span>
        <strong>{result || marks[0] || fmt(e.av, 2) + ' 行动值'}</strong>
      </div>
      <div className="rp-context">
        {Array.from(new Set([action.kind, ...action.links.map((l) => l.kind)])).map((kind) => (
          <EffectLabel key={kind} kind={kind} />
        ))}
        {mainCount > 1 && <b className="rp-pack">{mainCount} 条合播</b>}
        {batch?.bonus && <b className="rp-pack rp-bonus">附伤 {fmt(batch.bonus.damage)}</b>}
        {!!batch?.collateral && (
          <b className="rp-pack">
            {batch.mechanisms === batch.attached ? '机制' : '关联'} +{fmt(batch.collateral)}
          </b>
        )}
        {action.focus && !batch && (
          <span title={foeName(action.focus)}>
            {action.focus.number} · {foeName(action.focus)}
          </span>
        )}
        {marks.map((k) => (
          <b key={k}>{k}</b>
        ))}
        <span>
          战技点 {e.decision && e.decision.beforeSP + ' → '}
          {e.sp}/{pointLimit(cfg.team)}
        </span>
        {e.slot < 4 && (
          <span>
            {resourceName(team[e.slot].id)} {e.decision && fmt(e.decision.beforeEnergy, 1) + ' → '}
            {fmt(e.energy, 1)}
          </span>
        )}
      </div>
    </div>
  )

  const selector = !axis && (!combine || playback.steps.length < events.length) && (
    <select
      aria-label="播放方式"
      value={combine ? 'grouped' : 'single'}
      onClick={pause}
      onChange={(ev) => {
        pause()
        const on = ev.target.value === 'grouped'
        setCombine(on)
        if (on) store.move(playbackSteps(events, story).byEvent[pos].start)
      }}
    >
      <option value="grouped">合并播放</option>
      <option value="single">逐招播放</option>
    </select>
  )
  const side = (
    <div className="rp-side">
      <div className="rp-turn">
        <b>{turnTitle(group.turn)}</b>
        <span>{fmt(e.av, 3)} 行动值</span>
        {!desk && selector}
      </div>
      <ReplayList
        playing={playing}
        pause={pause}
        playback={axis ? undefined : playback}
        key={axis ? 'analysis' : 'play'}
        story={story}
        trace={trace}
        pos={pos}
        move={move}
        axis={axis}
      />
      {!axis && stepper}
    </div>
  )
  const notes = (
    <div className="rp-notes">
      <div className="rp-note-title">
        <b>
          {axis ? (
            '结算变化'
          ) : (
            <>
              #{pos + 1}
              {batch && '–' + batch.end} · {e.name} · {e.action} {e.target && '→ ' + e.target}
            </>
          )}
        </b>
        {!desk && showLog && (
          <button
            onClick={() => {
              pause()
              showLog()
            }}
          >
            <BookOpenText size={14} />
            查看日志
          </button>
        )}
      </div>
      {desk && (
        <div className="rd-metric">
          <strong>{result || marks[0] || turnTitle(group.turn)}</strong>
          <span>{fmt(e.av, 3)} 行动值</span>
        </div>
      )}
      {desk && <TargetMeters action={action} team={team} event={e} />}
      {batch?.bonus && (
        <div className="rp-bonus-info">
          {Array.from(batch.bonus.labels, ([label, amount]) => (
            <div key={label}>
              <span>附伤 · {label}</span>
              <b>{fmt(amount)}</b>
            </div>
          ))}
        </div>
      )}
      {batch && batch.end > pos + 1 && (
        <details className="rp-parts" key={pos} onClickCapture={pause}>
          <summary>
            查看 {batch.end - pos} 条原始记录
            {batch.attached > 0 &&
              (batch.mechanisms === batch.attached ? ' · 其中机制结算 ' : ' · 其中关联结算 ') +
                batch.attached +
                ' 条，另计 ' +
                fmt(batch.collateral) +
                ' 伤害'}
          </summary>
          {events.slice(pos, batch.end).map((item, k) => (
            <button
              key={k}
              onClick={() => {
                setCombine(false)
                move(pos + k)
              }}
            >
              <span>
                #{pos + k + 1} {item.name} · {item.action} →{' '}
                {item.frame?.targetNumber && item.slot >= 4
                  ? '敌方 ' + item.frame.targetNumber
                  : item.target}
              </span>
              <b>{fmt(item.damage)}</b>
            </button>
          ))}
        </details>
      )}
      {e.exRank && (
        <p className="extra-caption">
          奇缘星魂 ·{' '}
          {e.exRank === 'lord'
            ? '神君 · ' + (e.targets?.reduce((n, h) => n + h.directHits, 0) ?? e.hits) + ' 段主命中'
            : e.exRank === 'crimson'
              ? '黄泉追击 · 同时视为终结技伤害'
              : '饮月追击 · 同时视为普攻伤害'}
        </p>
      )}
      {e.rankProgress != null && (
        <p className="extra-caption">饮月奇缘耗点　{e.rankProgress} / 5　·　含逆鳞抵扣</p>
      )}
      {!batch?.bonus &&
        e.additions?.map((x, j) => (
          <p key={j}>
            {x.name}　附加伤害 {fmt(x.damage, 2)}
            {x.crit != null ? (x.crit ? ' · 暴击' : ' · 未暴击') : ''}
          </p>
        ))}
      {!batch?.bonus && e.extra > 0 && (
        <p>
          含赐福雷伤 {fmt(e.extra)}，计入{team[e.extraOwner!].c.name}的贡献
        </p>
      )}
      {events[pos - 1]?.frame && e.frame && (
        <div className="rp-deltas">
          {action.deltas.map(({ hp, shield }, i) => {
            const energy = e.energyTeam[i] - events[pos - 1].energyTeam[i]
            const changes = (
              [
                ['生命', hp],
                ['护盾', shield],
                [resourceName(team[i].id), energy],
              ] as const
            ).filter(([, v]) => Math.abs(v) >= 0.05)
            return changes.length ? (
              <span key={i}>
                <b>{team[i].c.name}</b>{' '}
                {changes.map(([key, v]) => key + ' ' + (v > 0 ? '+' : '') + fmt(v, 1)).join(' · ')}
              </span>
            ) : null
          })}
        </div>
      )}
      {desk && e.reason && <p className="rd-reason">{e.reason}</p>}
      <p>
        {!desk && !axis && e.reason && <>{e.reason}　·　</>}战技点{' '}
        {e.decision && <>{e.decision.beforeSP} → </>}
        {e.sp}/{pointLimit(cfg.team)}
        {e.slot < 4 && (
          <>
            　·　{resourceName(team[e.slot].id)}{' '}
            {e.decision && <>{fmt(e.decision.beforeEnergy, 1)} → </>}
            {fmt(e.energy, 1)}/
            {team[e.slot].id === '1415' && e.frame?.memos?.some((m) => m.owner === e.slot)
              ? 12
              : resourceLimit(team[e.slot], e.frame?.elation?.up ?? e.fixedElationUp, team)}
          </>
        )}
        　·　速度 {stat(e.speed)}
      </p>
    </div>
  )
  const tacticJumps = tactics.length > 0 && (
    <div className="wave-jumps" role="group" aria-label="跳转到优化操作">
      {highlightTactics && <b>手法定位</b>}
      {tactics.map(({ i, slot, cast }) => (
        <button type="button" key={i} aria-pressed={i === pos} onClick={() => move(i)}>
          {team[slot].c.name} · 第 {cast} 次终结技 · {stat(events[i].av)} 行动值
        </button>
      ))}
    </div>
  )
  const summary = (
    <div className="rp-summary">
      <span>
        样本 {index + 1} · 总计 {fmt(trace.total)}
        {clear != null ? ' · ' + fmt(clear, 2) + ' 行动值击杀' : ''}
      </span>
      {damageWindow}
      {!highlightTactics && tacticJumps}
      {waves && (
        <div className="wave-jumps" aria-label="跳转波次">
          {waves.map((w) => {
            const ix = waveStart.get(w.wave) ?? -1
            return (
              <button
                key={w.wave}
                disabled={ix < 0}
                aria-pressed={e.frame?.wave === w.wave}
                onClick={() => move(ix)}
              >
                第 {w.wave} 波 · {fmt(w.start, 2)} 行动值
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
  const deck = (
    <>
      {headline}
      <ReplayStage cfg={cfg} team={team} event={e} action={action} pos={pos} pause={pause} />
      {controls}
    </>
  )
  return (
    <section
      className="card timeline rp"
      ref={root}
      aria-label="行动回放"
      data-view={view}
      data-full={(desk && full) || undefined}
      style={{ '--period': 1200 / rate + 'ms' } as CSSProperties}
    >
      <div className="rp-top">
        <div className="rp-modes">
          <button aria-pressed={!axis} onClick={() => switchView('play')}>
            <Play size={15} />
            战斗播放
          </button>
          <button aria-pressed={axis} onClick={() => switchView(axis ? view : 'events')}>
            <ChartGantt size={16} />
            行动轴分析
          </button>
        </div>
        <div className="rp-coordinate">
          样本 {index + 1} {waves && ' · 第 ' + (e.frame?.wave ?? 1) + ' 波'}
          <b>{fmt(e.av, 3)} 行动值</b>
        </div>
        <Jumps story={story} trace={trace} move={move} pause={pause} />
        {desk && showLog && (
          <button
            className="rd-full"
            title={full ? '退出全屏' : '全屏播放'}
            aria-label={full ? '退出全屏' : '全屏播放'}
            onClick={() => setFull(!full)}
          >
            {full ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            <span>{full ? '退出全屏' : '全屏播放'}</span>
          </button>
        )}
      </div>
      {highlightTactics && tacticJumps}
      <div className="eventRow" data-event-index={pos} data-event-last={last}>
        {axis && (
          <>
            <div className="ra-toggle">
              <div className="rp-modes">
                <button aria-pressed={view === 'events'} onClick={() => switchView('events')}>
                  事件视图
                </button>
                <button aria-pressed={view === 'time'} onClick={() => switchView('time')}>
                  行动值视图
                </button>
              </div>
              {view === 'events' && (
                <small className="ra-hint">
                  金色「抉择点」标记可选操作 · 附伤随来源显示 · 点方块查原始记录
                </small>
              )}
              {stepper}
            </div>
            <div className="ra-selected">
              <div className="ra-active-turn">
                <strong>{turnTitle(group.turn)}</strong>
                <span>
                  同刻第 {pos - moment.start + 1} / {moment.end - moment.start} 条
                </span>
              </div>
              {headline}
            </div>
            {view === 'events' ? (
              <EventAxis {...props} />
            ) : (
              <ValueAxis {...props} cfg={cfg} limit={end} />
            )}
            {controls}
            <TurnInfo {...props} />
          </>
        )}

        {desk ? (
          <ReplayDesk
            selector={selector}
            showLog={
              showLog
                ? () => {
                    pause()
                    showLog()
                  }
                : undefined
            }
            windows={{
              order: side,
              action: notes,
              summary,
              hits: e.segments?.length ? (
                <HitTable event={e} expanded />
              ) : (
                <p className="rd-empty">本次行动没有独立分段记录</p>
              ),
              state: e.frame ? (
                <>
                  <p className="rd-state">
                    第 {batch && pos + 1 + '–'}
                    {last + 1} 条结算后
                  </p>
                  <EncounterFrame cfg={cfg} event={e} team={team} />
                </>
              ) : (
                <p className="rd-empty">固定目标未记录全场状态</p>
              ),
              phases: (
                <div onClickCapture={pause}>
                  <Phases
                    expanded
                    timeline={trace.timeline}
                    selected={pos}
                    events={events}
                    jump={move}
                  />
                </div>
              ),
            }}
          >
            {deck}
          </ReplayDesk>
        ) : (
          <>
            <div className="rp-layout">
              <div className="rp-deck">
                {!axis && deck}
                {axis && (
                  <div className="ra-reason">
                    <b>
                      #{pos + 1} · {e.name} · {e.action} {e.target && '→ ' + e.target}
                    </b>
                    <p>{e.reason || '未记录决策依据'}</p>
                    <span>速度 {stat(e.speed)}</span>
                  </div>
                )}
              </div>
              {side}
            </div>
            {notes}
          </>
        )}
      </div>
      {!desk && (
        <>
          <div onClickCapture={pause}>
            <FieldCompare cfg={cfg} events={events} pos={pos} jump={move} />
            <HitTable event={e} />
            {e.frame && (
              <details
                className="rp-snapshot"
                open={snapshot}
                onToggle={(ev) => setSnapshot(ev.currentTarget.open)}
              >
                <summary>
                  全场状态与效果{' '}
                  <small>
                    第 {batch && pos + 1 + '–'}
                    {last + 1} 条结算后
                  </small>
                </summary>
                {snapshot && <EncounterFrame cfg={cfg} event={e} team={team} />}
              </details>
            )}
            <Phases timeline={trace.timeline} selected={pos} events={events} jump={move} />
          </div>
          {summary}
        </>
      )}
    </section>
  )
}
