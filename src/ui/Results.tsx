import { ReplayPicker, useReplayChoice } from './ReplayPicker'
import { KingReport } from './KingHealth'
import { Avatar, Hint } from './Symbols'
import { FieldCompare } from './FieldCompare'
import { resourceName, pointLimit } from '../engine/capacity'
import { HitTable } from './HitTable'
import { Phases } from './Phases'
import { observationHeader } from '../engine/compare'
import { EncounterFrame, EncounterReport } from './Encounter'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { replayIndex, eventLane, groupPins, type Marker } from './replayIndex'
import { numberSnapshot, numberText, type NumberMode } from './numbers'
import {
  Play,
  Pause,
  SkipForward,
  SkipBack,
  RotateCcw,
  Download,
  Crosshair,
  Activity,
  ArrowUpRight,
  ArrowDownRight,
  Info,
  ChevronRight,
} from 'lucide-react'
import type { BrowserAnalysis as Analysis, Analysis as FullAnalysis } from '../engine/analysis'
import { resolve, character, type Config } from '../engine/model'
import { battleLimit, getStage } from '../engine/stages'
import { scoreUnit, Points, activeStage } from './Stages'
import { BattleOutcome, OutcomeCompare } from './BattleOutcome'
import { colors, download, fmt, stat, Modal } from './common'
import './damage300.css'
type Context = { data: Analysis; cfg: Config }
type Trace = FullAnalysis['report']['first']
type Replay = { trace: Trace; index: number }
function Distribution({ r }: { r: Analysis['report'] }) {
  const max = Math.max(...r.buckets)
  return (
    <div className="hist">
      <div className="row between">
        <span>伤害分布</span>
        <span>{fmt(r.n)} 次</span>
      </div>
      <div className="bars">
        {r.buckets.map((v, i) => (
          <div
            key={i}
            title={
              fmt(r.min + ((r.max - r.min) * i) / r.buckets.length) +
              ' 至 ' +
              fmt(r.min + ((r.max - r.min) * (i + 1)) / r.buckets.length) +
              ' · ' +
              v +
              ' 次'
            }
            style={{ height: Math.max(3, (100 * v) / max) + '%', opacity: 0.43 + (0.57 * v) / max }}
          />
        ))}
      </div>
      <div className="row between">
        <small>{fmt(r.min)}</small>
        <small>{fmt(r.max)}</small>
      </div>
    </div>
  )
}
function Count({ data, cfg, play }: Context & { play?: (index: number) => void }) {
  const r = data.report
  const outcome = r.combat?.outcome
  if (!outcome) return <DamageCount cfg={cfg} data={data} />
  const single = r.n === 1
  return (
    <BattleOutcome result={outcome} stage={activeStage(cfg)} score={r.stageScore} play={play}>
      <div className="damage300-summary bo-damage">
        <div>
          <span>{single ? '前 300 行动值总伤' : '前 300 行动值平均总伤'}</span>{' '}
          <b>{fmt(r.damage300.mean)}</b>
        </div>
        <div>
          <span>{single ? '单次有效伤害' : '平均有效伤害'}</span> <b>{fmt(r.mean)}</b>
        </div>
        {single ? (
          <div>
            剩余战技点{' '}
            <b>
              {r.first?.sp ?? '—'} / {pointLimit(cfg.team)}
            </b>
          </div>
        ) : (
          <details>
            <summary>全部样本 · 伤害分布</summary>
            <div className="bo-dist">
              <Distribution r={r} />
              <div>
                <span>
                  有效伤害中位数 <b>{fmt(r.median)}</b>
                </span>
                <span>
                  P05 – P95{' '}
                  <b>
                    {fmt(r.p05)} – {fmt(r.p95)}
                  </b>
                </span>
                <span>
                  均值 95% 置信区间 <b>± {fmt(r.ci ?? 0, 1)}</b>
                </span>
                {cfg.manualSettings?.includes('threshold') && (
                  <span>
                    手动目标 {fmt(cfg.threshold)} · 达成 <b>{stat(100 * r.rate)}%</b>
                  </span>
                )}
              </div>
            </div>
          </details>
        )}
      </div>
    </BattleOutcome>
  )
}
function DamageCount({ data, cfg }: Context) {
  const stage = getStage(cfg.encounter?.challenge)
  const r = data.report,
    policy = r.policy,
    single = r.n === 1
  return (
    <section className={stage?.ratingTarget ? 'summary score-summary' : 'summary'}>
      <div className="sumLeft">
        <div className="row metricLabel">
          <Crosshair size={16} />
          {stage?.ratingTarget
            ? single
              ? '前 300 行动值总伤'
              : '前 300 行动值平均总伤'
            : cfg.encounter
              ? single
                ? '单次有效伤害'
                : '平均有效伤害'
              : single
                ? '单次总直伤'
                : '平均总直伤'}
          <span>{stage?.ratingTarget ? '末波末敌锁血' : cfg.encounter ? '扣除溢出' : '单体靶'}</span>
        </div>
        <div className="big">{fmt(r.mean)}</div>
        <div className="sumNote">
          {single ? '首条轨迹 · 种子 ' + cfg.seed : '均值 95% 置信区间　± ' + fmt(r.ci ?? 0, 1)}
        </div>
      </div>
      {single ? (
        <div className="sumRight">
          <div>
            自然行动　<b>{r.by.reduce((s, x) => s + x.turns, 0)}</b>
          </div>
          <div>
            终结技　<b>{r.by.reduce((s, x) => s + x.ults, 0)}</b>
          </div>
        </div>
      ) : (
        <Distribution r={r} />
      )}
      {r.damage300 && !stage?.ratingTarget && (
        <div className="damage300-summary">
          <div className="damage300-value">
            <span>{single ? '前 300 行动值总伤' : '前 300 行动值平均总伤'}</span>
            <b>{fmt(r.damage300.mean)}</b>
          </div>
          <small>统计 0 ≤ 行动值 &lt; 300。短窗口或提前结束只计已推演部分。</small>
        </div>
      )}
      <div className="sumFooter">
        {single ? (
          <>
            <div>
              剩余战技点{' '}
              <b>
                {r.first?.sp ?? '—'} / {pointLimit(cfg.team)}
              </b>
            </div>
            <div>
              主输出 <b>{character(cfg.team[policy.carry].id).name}</b>
            </div>
          </>
        ) : (
          <>
            <div>
              中位数 <b>{fmt(r.median)}</b>
            </div>
            <div>
              P05 – P95{' '}
              <b>
                {fmt(r.p05)} – {fmt(r.p95)}
              </b>
            </div>
            {cfg.manualSettings?.includes('threshold') && (
              <div>
                手动目标 {fmt(cfg.threshold)} · 达成 <b>{stat(100 * r.rate)}%</b>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  )
}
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
  through,
  mode,
  color,
}: {
  groups: ReturnType<typeof groupPins>
  events: Trace['events']
  move: (index: number) => void
  open: (items: Marker[]) => void
  selected: number
  through: number
  mode: NumberMode
  color: string
}) {
  const buttons = useMemo(
    () =>
      groups.map(({ position, items, level }) => {
        const { index, kind } = items[0]
        const event = events[index]
        const many = items.length > 1
        const title =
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
          title,
          select,
          style: {
            left: position * 100 + '%',
            top: level ? (level < 0 ? '26%' : '74%') : '50%',
            color,
          },
        }
      }),
    [groups, events, move, open, mode, color],
  )
  return buttons.map(({ items, index, kind, many, hasUlt, title, select, style }) => {
    const active = selected >= 0 && items.some((p) => p.index === selected)
    return (
      <button
        type="button"
        key={index}
        title={title}
        aria-label={title}
        aria-current={active ? 'step' : undefined}
        aria-haspopup={many ? 'dialog' : undefined}
        onClick={select}
        className={'pin' + (many ? ' pin-stack' : '') + (active ? ' focused' : '')}
        style={index >= through ? { ...style, opacity: 0.33 } : style}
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

export function Trajectory({ cfg, trace, index }: Pick<Context, 'cfg'> & Replay) {
  const events = trace.events
  const [pos, go] = useState(() => {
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
    }),
    [playing, play] = useState(false),
    [rate, speed] = useState(1)
  const e = events[pos],
    team = useMemo(() => cfg.team.map(resolve), [cfg.team]),
    waves = trace.combat?.waves,
    numbered = !!(waves || cfg.encounter?.enemies),
    end = waves
      ? cfg.tactic
        ? Math.max(25, Math.ceil((events.at(-1)?.av ?? 0) / 25) * 25)
        : Math.max(battleLimit(cfg), Math.ceil((trace.timeline.at(-1)?.av ?? 0) / 25) * 25)
      : battleLimit(cfg)
  const {
    lanes,
    waves: waveStart,
    enemies,
  } = useMemo(() => replayIndex(events, end, numbered), [events, end, numbered])
  const tactics = useMemo(() => {
    if (!cfg.tactic) return []
    // 只标出实际发生过的终结技。同一行动值内仍保留玩家的施放次序。
    return cfg.tactic.hold
      .flatMap(({ slot, cast }) => {
        let count = 0
        const i = events.findIndex(
          (event) => event.slot === slot && event.decision?.kind === 'ult' && ++count === cast,
        )
        return i < 0 ? [] : [{ i, slot, cast }]
      })
      .sort((a, b) => a.i - b.i)
  }, [events, cfg.tactic])
  const road = useRef<HTMLDivElement>(null)
  const [width, resize] = useState(0)
  const [choices, choose] = useState<Marker[]>()
  const open = useCallback((items: Marker[]) => {
    play(false)
    choose(items)
  }, [])
  useLayoutEffect(() => {
    const axis = road.current
    if (!axis) return
    resize(axis.getBoundingClientRect().width)
    const observer = new ResizeObserver(([entry]) => resize(entry.contentRect.width))
    observer.observe(axis)
    return () => observer.disconnect()
  }, [events])
  const groups = useMemo(() => lanes.map((pins) => groupPins(pins, width)), [lanes, width])
  useEffect(() => {
    if (!playing) return
    if (pos >= events.length - 1) {
      play(false)
      return
    }
    const id = setTimeout(() => go(pos + 1), 1200 / rate)
    return () => clearTimeout(id)
  }, [pos, playing, rate, events.length])
  const move = useCallback(
    (i: number) => {
      play(false)
      go(Math.min(events.length - 1, Math.max(i, 0)))
    },
    [events.length],
  )
  const stage = getStage(cfg.encounter?.challenge)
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
  if (!e)
    return (
      <div className="card">
        时间窗口内没有行动，请提高速度或轮数。
        {damageWindow}
        <Phases timeline={trace.timeline} selected={-1} events={[]} jump={() => {}} />
      </div>
    )
  const cols = waves
    ? Array.from({ length: 6 }, (_, i) => Math.round((i * end) / 5))
    : Array.from({ length: cfg.cycles + 1 }, (_, i) => (i ? 50 + i * 100 : 0))
  return (
    <section className="card timeline">
      <div className="row between">
        <h2>
          <Activity size={19} />
          行动时间线
        </h2>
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
          {groups.some((lane) => lane.some((g) => g.items.length > 1)) && (
            <span className="pin-hint">点击数字选事件</span>
          )}
        </div>
      </div>
      <div className="row between replayPick">
        <span>{cfg.samples > 1 ? '所选记录' : '单次记录'}</span>
        <small>
          样本 {index + 1} · 总计 {fmt(trace.total)}
          {trace.combat?.clearAV != null ? ' · ' + fmt(trace.combat.clearAV, 2) + ' 行动值击杀' : ''}
        </small>
      </div>
      {damageWindow}
      {tactics.length > 0 && (
        <div className="wave-jumps" role="group" aria-label="跳转到优化操作">
          {tactics.map(({ i, slot, cast }) => (
            <button type="button" key={i} aria-pressed={i === pos} onClick={() => move(i)}>
              {team[slot].c.name} · 第 {cast} 次终结技 · {stat(events[i].av)} 行动值
            </button>
          ))}
        </div>
      )}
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
      <div className="scroll">
        <div className="track" style={{ minWidth: Math.max(430, cfg.cycles * 104 + 100) }}>
          <div className="axis">
            <small>行动值</small>
            <div className="road" ref={road}>
              {cols.map((x) => (
                <small key={x} style={{ left: (x / end) * 100 + '%' }}>
                  {x}
                </small>
              ))}
            </div>
          </div>
          {(waves
            ? [
                ...team,
                ...Array.from({ length: enemies }, (_, j) => ({
                  id: 'wave' + j,
                  c: { name: '敌位 ' + (j + 1) },
                })),
              ]
            : cfg.encounter?.enemies
              ? [
                  ...team,
                  ...cfg.encounter.enemies.map((_, n) => ({
                    id: 'foe' + n,
                    c: { name: '敌方 ' + (n + 1) },
                  })),
                ]
              : cfg.encounter
                ? [...team, { id: 'enemy', c: { name: '敌方' } }]
                : team
          ).map((u, i) => (
            <div
              className="lane"
              key={u.id}
              data-stagger={groups[i]?.some((g) => g.level) || undefined}
            >
              <div className="unitName">
                <i style={{ background: colors[Math.min(4, i)] }} />
                {u.c.name}
              </div>
              <div className="road">
                {cols.map((x) => (
                  <span key={x} className="gridLine" style={{ left: (x / end) * 100 + '%' }} />
                ))}
                {waves?.slice(1).map((w) => (
                  <span
                    key={w.wave}
                    className="wave-divider"
                    style={{ left: (100 * w.start) / end + '%' }}
                  />
                ))}
                <span className="playHead" style={{ left: (e.av / end) * 100 + '%' }} />
                {lanes[i] && (
                  <ReplayPins
                    groups={groups[i]}
                    open={open}
                    events={events}
                    move={move}
                    color={colors[Math.min(4, i)]}
                    mode={numberSnapshot()}
                    selected={eventLane(e, numbered) === i ? pos : -1}
                    through={
                      playing ? (lanes[i].find((pin) => pin.index > pos)?.index ?? Infinity) : Infinity
                    }
                  />
                )}
              </div>
            </div>
          ))}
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
      <div className="eventRow" data-event-index={pos}>
        <div className="row eventMain">
          {cfg.team[e.slot] && <Avatar id={cfg.team[e.slot].id} size={36} />}
          <b style={{ color: colors[e.slot] }}>{e.name}</b>
          <span>{e.action}</span>
          <ChevronRight size={14} />
          <span>{e.target}</span>
          <strong>{e.damage ? fmt(e.damage) + ' 伤害' : fmt(e.av, 2) + ' 行动值'}</strong>
        </div>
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
        {e.additions?.map((x, j) => (
          <p key={j}>
            {x.name}　附加伤害 {fmt(x.damage, 2)}
            {x.crit != null ? (x.crit ? ' · 暴击' : ' · 未暴击') : ''}
          </p>
        ))}
        {e.extra > 0 && (
          <p>
            含赐福雷伤 {fmt(e.extra)}，计入{team[e.extraOwner!].c.name}的贡献
          </p>
        )}
        <p>
          {e.reason}　·　战技点 {e.decision && <>{e.decision.beforeSP} → </>}
          {e.sp}/{pointLimit(cfg.team)}
          {e.slot < 4 && (
            <>
              　·　{resourceName(team[e.slot].id)}{' '}
              {e.decision && <>{fmt(e.decision.beforeEnergy, 1)} → </>}
              {fmt(e.energy, 1)}/{team[e.slot].cap}
            </>
          )}
          　·　速度 {stat(e.speed)}
        </p>
      </div>
      <FieldCompare cfg={cfg} events={events} pos={pos} jump={move} />
      <EncounterFrame cfg={cfg} event={e} team={team} />
      <div className="row controls">
        <button title="回到开头" onClick={() => move(0)}>
          <RotateCcw size={16} />
        </button>
        <button title="上一步" disabled={!pos} onClick={() => move(pos - 1)}>
          <SkipBack size={16} />
        </button>
        <button
          className="roundPlay"
          aria-label={playing ? '暂停' : '播放'}
          onClick={() => {
            if (!playing && pos === events.length - 1) go(0)
            play(!playing)
          }}
        >
          {playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
        </button>
        <button title="下一步" disabled={pos === events.length - 1} onClick={() => move(pos + 1)}>
          <SkipForward size={16} />
        </button>
        <input
          aria-label="回放进度"
          type="range"
          min="0"
          max={events.length - 1}
          value={pos}
          onChange={(e) => move(+e.target.value)}
        />
        <small>
          {pos + 1} / {events.length}
        </small>
        <select aria-label="回放倍速" value={rate} onChange={(e) => speed(+e.target.value)}>
          {[0.5, 1, 2, 4].map((x) => (
            <option key={x} value={x}>
              {x}×
            </option>
          ))}
        </select>
      </div>
      <div className="footline">
        样本 {index + 1}　·　{fmt(e.av, 3)} 行动值　·　累计{cfg.encounter ? '伤害' : '直伤'}{' '}
        {fmt(e.total)}
        　·　
        {waves
          ? '第 ' +
            (e.frame?.wave ?? 1) +
            ' 波 · 波内 ' +
            fmt(e.av - (waves[(e.frame?.wave ?? 1) - 1]?.start ?? 0), 3) +
            ' 行动值'
          : cfg.cycles + ' 轮共 ' + end + ' 行动值'}
      </div>
      <HitTable event={e} />
      <Phases timeline={trace.timeline} selected={pos} events={events} jump={move} />
    </section>
  )
}
function ComparePanel({ data, cfg }: Context) {
  const stage = getStage(cfg.encounter?.challenge)
  const { delta, delta300, reference, report, paired } = data
  if (!delta || !reference) return null
  const up = delta.mean >= 0
  return (
    <section className="card">
      <div className="row between">
        <h2>对照方案</h2>
        <small>同种子 · 配对 {fmt(delta.n)} 次</small>
      </div>
      {data.environmentDiff && (
        <div className="warning" style={{ marginTop: 12 }}>
          两组环境或初始战技点不同，不能把差值单独归因于配装。
        </div>
      )}
      {report.combat?.outcome && reference.combat?.outcome && (
        <OutcomeCompare current={report.combat.outcome} reference={reference.combat.outcome} />
      )}
      <div className="row splitData">
        <div>
          <small>基准均值</small>
          <h3>{fmt(reference.mean)}</h3>
        </div>
        <div>
          <small>当前均值</small>
          <h3>{fmt(report.mean)}</h3>
        </div>
        <div>
          <small>平均差值</small>
          <h3 className={up ? 'good' : 'loss'}>
            {up ? <ArrowUpRight size={18} /> : <ArrowDownRight size={18} />}
            {fmt(delta.mean)}{' '}
            {reference.mean > 0 ? '(' + fmt((100 * delta.mean) / reference.mean, 2) + '%)' : ''}
          </h3>
        </div>
      </div>
      {stage && report.stageScore && reference.stageScore && data.scoreDelta && (
        <div className="stage-score stage-assessment">
          <div>
            <span>
              {scoreUnit(stage)} · 当前 <Points stage={stage} value={report.stageScore.mean} /> 对基准{' '}
              <Points stage={stage} value={reference.stageScore.mean} />
            </span>
            <b>
              差值{' '}
              {stage.mode === 'king' && stage.hard ? (
                stat(100 * data.scoreDelta.mean) + ' 个百分点'
              ) : (
                <Points stage={stage} value={data.scoreDelta.mean} />
              )}
            </b>
          </div>
          {stage.peak && report.combat?.zeroClears != null && reference.combat?.zeroClears != null && (
            <div>
              <span>
                0T 通关率 · 当前 {stat((100 * report.combat.zeroClears) / report.n)}% 对基准{' '}
                {stat((100 * reference.combat.zeroClears) / reference.n)}%
              </span>
              <b>
                差值{' '}
                {stat(
                  100 *
                    (report.combat.zeroClears / report.n - reference.combat.zeroClears / reference.n),
                )}{' '}
                个百分点
              </b>
            </div>
          )}
        </div>
      )}
      {delta300 && reference.damage300 && report.damage300 && (
        <div className="damage300-comparison">
          <h3>前 300 行动值平均总伤</h3>
          <div className="damage300-values">
            <div>
              <small>基准</small>
              <b>{fmt(reference.damage300.mean)}</b>
            </div>
            <div>
              <small>当前</small>
              <b>{fmt(report.damage300.mean)}</b>
            </div>
            <div>
              <small>同种子平均差</small>
              <b className={delta300.mean >= 0 ? 'good' : 'loss'}>
                {delta300.mean > 0 ? '+' : ''}
                {fmt(delta300.mean)}
                {reference.damage300.mean > 0
                  ? '（' + fmt((100 * delta300.mean) / reference.damage300.mean, 2) + '%）'
                  : ''}
              </b>
            </div>
          </div>
          {delta300.ci != null && (
            <p className="hint">
              差值 95% 置信区间　{fmt(delta300.mean - delta300.ci)} 至{' '}
              {fmt(delta300.mean + delta300.ci)}
            </p>
          )}
        </div>
      )}
      {report.combat && reference.combat && (
        <div className="tip" style={{ marginTop: 12 }}>
          全员存活　{stat(reference.combat.aliveRate * 100)}% → {stat(report.combat.aliveRate * 100)}%
        </div>
      )}
      {paired && report.combat?.outcome && reference.combat?.outcome && (
        <div className="pair-report">
          <div>
            <small>仅当前击杀</small>
            <b>{fmt(paired.nowOnly)} 场</b>
          </div>
          <div>
            <small>仅基准击杀</small>
            <b>{fmt(paired.baseOnly)} 场</b>
          </div>
          <div>
            <small>双方均击杀</small>
            <b>{fmt(paired.both)} 场</b>
          </div>
          <div>
            <small>双方均未击杀</small>
            <b>{fmt(paired.neither)} 场</b>
          </div>
          {paired.saved && (
            <p className="hint">
              双方都击杀的同号样本中，当前方案
              {Math.abs(paired.saved.mean) < 0.005
                ? '平均耗时相同'
                : (paired.saved.mean > 0 ? '平均提前 ' : '平均推迟 ') +
                  fmt(Math.abs(paired.saved.mean), 3) +
                  ' 行动值'}
              。
            </p>
          )}
        </div>
      )}
      <p className="hint">
        伤害差值 95% 置信区间　
        {delta.ci === null
          ? '单次无区间'
          : fmt(delta.mean - delta.ci) + ' 至 ' + fmt(delta.mean + delta.ci) + '。仅反映抽样波动。'}
      </p>
    </section>
  )
}
function Details({ data, cfg, trace, index }: Context & { trace?: Trace; index: number }) {
  const [log, set] = useState(false)
  const r = data.report,
    p = r.policy,
    team = cfg.team
  const exportCsv = (trace: Trace) =>
    download(
      '推演日志-' + (index + 1) + '.csv',
      '\uFEFF' +
        observationHeader(!!cfg.encounter) +
        '\n' +
        trace.events
          .map((e) =>
            [
              e.name,
              e.action,
              e.av,
              e.damage,
              e.sp,
              e.energy,
              e.target,
              ...(e.frame
                ? [
                    e.frame.enemyHP,
                    e.frame.toughness,
                    e.frame.incoming,
                    e.frame.healing,
                    e.frame.breakDamage,
                  ]
                : []),
            ].join(','),
          )
          .join('\n'),
    )
  return (
    <section className="card breakdown">
      <div className="row between wrap">
        <div className="underTabs">
          <button className={!log ? 'active' : ''} onClick={() => set(false)}>
            伤害构成
          </button>
          <button className={log ? 'active' : ''} onClick={() => set(true)}>
            事件日志
          </button>
        </div>
        {trace && (
          <button className="link" onClick={() => exportCsv(trace)}>
            <Download size={15} />
            导出所选轨迹
          </button>
        )}
      </div>
      {log && !trace ? (
        <p className="hint">请先生成所选场次的回放，再查看或导出事件日志。</p>
      ) : log && trace ? (
        <div className="scroll tableWrap">
          <table>
            <thead>
              <tr>
                {[
                  '行动值',
                  '角色',
                  '动作',
                  '目标',
                  cfg.encounter ? '有效伤害' : '直伤合计',
                  '其中附伤',
                  '暴击段',
                  '战技点',
                  '能量',
                  '决策依据',
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {trace.events.map((e, i) => (
                <tr key={i}>
                  <td>{fmt(e.av, 3)}</td>
                  <td style={{ color: colors[e.slot] }}>{e.name}</td>
                  <td>{e.action}</td>
                  <td>{e.target}</td>
                  <td>{fmt(e.damage)}</td>
                  <td>
                    {e.extra || e.additions?.length
                      ? fmt(e.extra + (e.additions?.reduce((v, x) => v + x.damage, 0) ?? 0))
                      : '—'}
                  </td>
                  <td>{e.hits ? e.crits + '/' + e.hits : '—'}</td>
                  <td>{e.sp}</td>
                  <td>{stat(e.energy)}</td>
                  <td>{e.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <div className="contribution">
            {r.by.map((u, i) => (
              <div className="row" key={i}>
                <span className="who">
                  <Avatar id={team[i].id} size={23} /> {character(team[i].id).name}
                </span>
                <div className="barLine">
                  <i
                    style={{
                      background: colors[Math.min(4, i)],
                      width: (100 * u.damage) / (r.mean || 1) + '%',
                    }}
                  />
                </div>
                <b>{fmt(u.damage)}</b>
                <small>
                  {fmt(u.turns, 2)} 动 · {fmt(u.ults, 2)} 大
                </small>
              </div>
            ))}
          </div>
          <div className="tip">
            <Info size={15} />{' '}
            {cfg.strategy === 'smart'
              ? cfg.encounter
                ? '在独立训练样本上比较 ' +
                  p.count +
                  ' 组候选，优先击杀，其次保全队员，再看伤害与击杀时间。' +
                  (p.autoBase ? '本次沿用拟合自动。' : '')
                : p.autoBase
                  ? '比较 ' + p.count + ' 组候选后沿用拟合自动，它在训练样本中的平均总直伤最高。'
                  : '按窗口总直伤比较 ' +
                    p.count +
                    ' 组策略，预留 ' +
                    p.reserve +
                    ' 点，' +
                    (p.secondary ? '允许副攻消耗余点' : '优先给主输出留点') +
                    '。'
              : '自动模式使用社区观察和规则拟合，尚未用实战校准。'}
            主输出为{character(team[p.carry].id).name}。
            {team[p.carry].id === '1213' &&
              (p.bankForThree ? '饮月在不能三阶强化时普攻留点。' : '饮月优先使用可支付的最高阶普攻。')}
            {team[p.carry].id === '1201' &&
              (p.holdForDraw ? '青雀倾向于摸牌后再开大。' : '青雀能量充足时优先开大。')}
          </div>
        </>
      )}
    </section>
  )
}
export function Results(props: Context & { compact?: boolean }) {
  const [tab, choose] = useState(0)
  const r = props.data.report
  const choice = useReplayChoice(props.cfg, r)
  const { trace, index } = choice
  const picker = <ReplayPicker state={choice} />
  const timeline = trace && <Trajectory key={index} cfg={props.cfg} trace={trace} index={index} />
  const details = <Details {...props} trace={trace} index={index} />
  if (props.compact)
    return (
      <div className="stack">
        <div className="report-tabs" role="group" aria-label="报告内容">
          {['总览', '行动回放', '伤害与日志', ...(props.cfg.encounter ? ['战场结算'] : [])].map(
            (k, j) => (
              <button aria-pressed={tab === j} key={k} onClick={() => choose(j)}>
                {k}
              </button>
            ),
          )}
        </div>
        {tab === 0 && (
          <>
            <Count
              {...props}
              play={(index) => {
                choice.openSample(index)
                choose(1)
              }}
            />
            <KingReport id={props.cfg.encounter?.challenge} data={props.data} />
            <ComparePanel {...props} />
            <section className="card dmg-card">
              <h2>
                队伍贡献
                <Hint title="队伍贡献">
                  <p>
                    按队员实际造成的平均伤害统计。战场事件和关卡伤害可能没有角色归属，成员占比之和可能小于
                    100%。
                  </p>
                </Hint>
              </h2>
              {props.cfg.team.map((m, i) => {
                const rate = r.mean > 0 ? (100 * r.by[i].damage) / r.mean : 0
                return (
                  <div key={m.id} className="dmg-row">
                    <Avatar id={m.id} size={42} />
                    <div>
                      <div className="row between">
                        <b>{character(m.id).name}</b>
                        <span>
                          {fmt(r.by[i].damage)} · {stat(rate)}%
                        </span>
                      </div>
                      <div className="dmg-track">
                        <i style={{ width: Math.min(rate, 100) + '%', background: colors[i] }} />
                      </div>
                    </div>
                  </div>
                )
              })}
            </section>
          </>
        )}
        {(tab === 1 || tab === 2) && picker}
        {tab === 1 && timeline}
        {tab === 2 && details}
        {tab === 3 && <EncounterReport cfg={props.cfg} data={props.data} />}
      </div>
    )
  return (
    <div className="stack">
      <Count {...props} />
      <KingReport id={props.cfg.encounter?.challenge} data={props.data} />
      <ComparePanel {...props} />
      <EncounterReport cfg={props.cfg} data={props.data} />
      {picker}
      {timeline}
      {details}
    </div>
  )
}
