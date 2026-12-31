import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowUp, ChevronsUp, Crosshair, Heart, Shield, Sword, Zap } from 'lucide-react'
import type { PlaybackEvent } from './replayPlayback'
import type { Config, Unit } from '../engine/model'
import { resourceLimit, resourceName } from '../engine/capacity'
import { fmt, stat, Modal } from './common'
import { Avatar } from './Symbols'
import { EncounterFrame } from './Encounter'
import { effectName, foeName, isFoeAction, type Direction, type Effect } from './replayStory'

const signs = {
  attack: Sword,
  heal: Heart,
  shield: Shield,
  boost: ArrowUp,
  advance: ChevronsUp,
  debuff: Zap,
  field: Crosshair,
}
export function EffectLabel({ kind }: { kind: Effect }) {
  const Icon = signs[kind]
  return (
    <span className="rp-effect" data-kind={kind}>
      <Icon size={14} />
      {effectName[kind]}
    </span>
  )
}
const tips = {
  attack: 'M0 0 L13 6 L0 12 L3 6 Z',
  heal: 'M4 0 H8 V4 H12 V8 H8 V12 H4 V8 H0 V4 H4 Z',
  shield: 'M0 0 L11 1 V6 Q10 10 5.5 12 Q1 10 0 6 Z',
  boost: 'M0 6 L6 0 L12 6 L6 12 Z',
  advance: 'M0 0 L6 6 L0 12 H4 L10 6 L4 0 Z M7 0 L13 6 L7 12 H10 L16 6 L10 0 Z',
  debuff: 'M0 2 H12 L6 12 Z',
  field: '',
}
function Rays({
  action,
  centers,
  pos,
}: {
  action: Direction
  centers: Map<number, number>
  pos: number
}) {
  const id = useId().replace(/:/g, '')
  const ref = useRef<SVGSVGElement>(null)
  const [{ width, height }, measure] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const svg = ref.current!
    const resize = () => measure({ width: svg.clientWidth, height: svg.clientHeight })
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(svg)
    return () => observer.disconnect()
  }, [])
  const { from, links, ordered } = action
  const start = centers.get(from)
  // 百段弹射只压缩演出。取有明确段目标的前几个落点，其他目标保留静态指向，逐段结果在分段结算中。
  const pulses = ordered.length > 1 && new Set(ordered).size > 1 ? ordered.slice(0, 7) : []
  return (
    <svg ref={ref} className="rp-rays" aria-hidden>
      <g key={pos}>
        {width > 0 &&
          start != null &&
          links.map(({ to, kind, bonus }) => {
            const end = centers.get(to)
            if (end == null || to === from) return null
            const x = start * width,
              tx = end * width
            // 端点留出结算数字的高度。友方之间走弧线，不经过相邻卡片。
            const y = from < 4 ? height - 16 : 16
            const ty = to < 4 ? height - 26 : bonus ? 46 : 26
            const mid =
              from < 4 && to < 4 ? height * (0.32 - (Math.abs(tx - x) / width) * 0.4) : height * 0.5
            const d = `M${x} ${y} C${x} ${mid} ${tx} ${mid} ${tx} ${ty}`
            const tip = id + 'tip' + to
            return (
              <g data-kind={kind} data-from={from} data-to={to} key={to} className="rp-ray">
                <defs>
                  <marker
                    id={tip}
                    refX="6"
                    refY="6"
                    markerWidth="16"
                    markerHeight="12"
                    markerUnits="userSpaceOnUse"
                    orient={['heal', 'shield'].includes(kind) ? '0' : 'auto'}
                  >
                    <path fill="var(--effect)" d={tips[kind]} />
                  </marker>
                </defs>
                <path className="rp-trail" d={d} />
                <path className="rp-beam" pathLength={1} d={d} markerEnd={'url(#' + tip + ')'} />
                {(pulses.length ? pulses : [to]).map(
                  (target, i) =>
                    target === to && (
                      <path
                        key={i}
                        d={d}
                        pathLength={1}
                        className="rp-streak"
                        style={{ '--delay': i * 0.08 } as CSSProperties}
                      />
                    ),
                )}
                <circle cx={x} cy={y} r="3" fill="var(--effect)" />
                <circle className="rp-impact" cx={tx} cy={ty} r="8" />
              </g>
            )
          })}
      </g>
    </svg>
  )
}

function Bar({ value, max, tone }: { value: number; max: number; tone: string }) {
  return (
    <span className={'rp-bar ' + tone}>
      <i style={{ width: (max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0) + '%' }} />
    </span>
  )
}
const short = (n: number) =>
  n >= 1e8
    ? +(n / 1e8).toFixed(1) + '亿'
    : n >= 1e4
      ? +(n / 1e4).toFixed(n >= 1e6 ? 0 : 1) + '万'
      : fmt(n)

// 只显示有确切数值的落点。条长相对本次同类落点中的最大值，按站位排列，便于对照战场。
export function TargetMeters({
  action,
  team,
  event,
}: {
  action: Direction
  team: Unit[]
  event: PlaybackEvent
}) {
  const targets = action.links
    .filter((hit) => hit.value != null || hit.bonus)
    .sort((a, b) => a.to - b.to)
  const max = Math.max(0, ...targets.map((hit) => (hit.value ?? 0) + (hit.bonus ?? 0)))
  if (targets.length < 2 || !max) return null
  return (
    <div className="rd-meters" aria-label="各目标结算">
      {targets.map(({ to, value = 0, kind, bonus = 0 }) => {
        const foe = event.frame?.enemies?.find((f) => f.number === to - 3)
        const name = to < 4 ? team[to].c.name : foe ? foeName(foe) : '敌方'
        return (
          <div key={to} data-kind={kind}>
            <span>{to < 4 ? to + 1 : to - 3}</span>
            <span title={name}>{name}</span>
            <strong>
              {!!value && (kind === 'attack' ? '−' : '+') + fmt(value)}
              {bonus > 0 && <span className="ra-bonus">　附 {fmt(bonus)}</span>}
            </strong>
            <div>
              <i style={{ width: (100 * value) / max + '%' }} />
              {bonus > 0 && <i className="rd-bonus-bar" style={{ width: (100 * bonus) / max + '%' }} />}
            </div>
          </div>
        )
      })}
    </div>
  )
}
export function ReplayStage({
  cfg,
  team,
  event,
  action,
  pos,
  pause,
}: {
  cfg: Config
  team: Unit[]
  event: PlaybackEvent
  action: Direction
  pos: number
  pause: () => void
}) {
  const [inspect, show] = useState<number>()
  const frame = event.frame
  const { from, links, kind } = action
  const all = frame?.enemies
  const foes = all?.filter(
    (x) =>
      (x.hp > 0 && !x.retired) || links.some((l) => l.to === x.number + 3) || from === x.number + 3,
  )
  const slots = foes?.length ? foes.map((x) => x.number) : [frame?.targetNumber ?? 1]
  const centers = new Map<number, number>()
  const selected =
    inspect != null && inspect >= 4 ? all?.find((f) => f.number === inspect - 3) : undefined
  const active = event.slot < 4 || !!links.length || isFoeAction(event)
  const choose = (n: number) => {
    pause()
    show(n)
  }
  function role(i: number) {
    const hit = links.find((l) => l.to === i)
    const casting = active && i === from
    const fx = casting ? kind : hit?.kind
    const label = casting ? '出手' : hit ? (hit.kind === 'attack' ? '受击' : effectName[hit.kind]) : ''
    const value = hit?.value
    const change =
      value && value > 0
        ? (hit?.kind === 'attack' ? '−' : '+') + short(value)
        : hit?.absorbed
          ? '盾挡 ' + short(hit.absorbed)
          : ''
    return {
      attrs: {
        'data-unit': i,
        'data-cast': casting || undefined,
        'data-kind': fx,
        'data-impact': hit?.kind,
        onClick: () => choose(i),
      },
      tag: label && (
        <>
          {(!hit?.bonus || change || casting) && (
            <span
              className="rp-tag"
              key={pos}
              title={hit?.absorbed ? '护盾吸收 ' + fmt(hit.absorbed) : label}
            >
              {casting ? label : hit?.memo ? '忆灵受击' : change || label}
            </span>
          )}
          {!!hit?.bonus && (
            <span
              key={'bonus' + pos}
              className="rp-tag rp-bonus-tag"
              data-second={!!change || undefined}
              title={'附加伤害 ' + fmt(hit.bonus)}
            >
              附 {short(hit.bonus)}
            </span>
          )}
        </>
      ),
    }
  }
  return (
    <div className="rp-board">
      <div className="rp-enemies" data-crowded={slots.length >= 4 || undefined}>
        {slots.map((n, j) => {
          const i = n + 3,
            x = foes?.[j]
          const { attrs, tag } = role(i)
          const name = x ? foeName(x) : frame ? '敌方' : '单体靶'
          const hp = x?.hp ?? frame?.enemyHP,
            toughness = x?.toughness ?? frame?.toughness
          const hpMax = x?.maxHP ?? cfg.encounter?.hp ?? 0
          centers.set(i, (j + 0.5) / slots.length)
          return (
            <button
              key={n}
              {...attrs}
              type="button"
              className="rp-unit rp-foe"
              title={n + ' · ' + name}
              aria-label={'查看敌方 ' + n + ' · ' + name}
            >
              <span className="rp-ident">
                <b>{n}</b>
                <strong>{name}</strong>
              </span>
              {hp != null && toughness != null ? (
                <>
                  <span className="rp-life">
                    {hp <= 0 ? (x?.retired ? '退场' : '耗尽') : short(hp)}
                    <small>{x?.broken ? '击破' : x?.shared ? '共享生命' : '生命'}</small>
                  </span>
                  <Bar value={hp} max={hpMax} tone="enemy" />
                  <Bar
                    value={toughness}
                    max={x?.maxToughness ?? cfg.encounter?.toughness ?? 0}
                    tone="gauge"
                  />
                </>
              ) : (
                <small>固定目标</small>
              )}
              {tag}
            </button>
          )
        })}
      </div>
      <Rays action={action} centers={centers} pos={pos} />
      <div className="rp-allies">
        {team.map((u, i) => {
          const { attrs, tag } = role(i)
          const hp = frame?.hp[i],
            shield = frame?.shield[i] ?? 0
          const memo = frame?.memos?.find((m) => m.owner === i)
          const cap =
            u.id === '1415' && memo
              ? 12
              : resourceLimit(u, frame?.elation?.up ?? event.fixedElationUp, team)
          centers.set(i, (i + 0.5) / team.length)
          return (
            <button
              type="button"
              {...attrs}
              className="rp-unit rp-ally"
              data-down={(hp != null && hp <= 0) || undefined}
              key={u.id}
              aria-label={'查看' + u.c.name + '的状态'}
            >
              <span className="rp-ident">
                <Avatar id={u.id} size={32} />
                <strong>{u.c.name}</strong>
              </span>
              <span className="rp-life">
                {hp == null ? '—' : hp <= 0 ? '倒下' : frame?.away?.includes(i) ? '暂离' : short(hp)}
                {shield > 0 ? (
                  <small>
                    <Shield size={11} />
                    {short(shield)}
                  </small>
                ) : (
                  <small>生命</small>
                )}
              </span>
              <Bar value={hp ?? 0} max={frame?.maxHP[i] ?? 0} tone="hp" />
              <span className="rp-energy">
                <small>{resourceName(u.id)}</small>
                {fmt(event.energyTeam[i], 1)}
                <small>/{cap}</small>
              </span>
              <Bar value={event.energyTeam[i]} max={cap} tone="resource" />
              {tag}
            </button>
          )
        })}
      </div>
      {inspect != null && (
        <Modal
          title={
            (inspect < 4
              ? team[inspect].c.name
              : selected
                ? selected.number + ' · ' + foeName(selected)
                : '目标') + ' · 结算后状态'
          }
          close={() => show(undefined)}
          className="rp-unit-modal"
        >
          {frame ? (
            <EncounterFrame cfg={cfg} event={event} team={team} focus={inspect} />
          ) : (
            <p>
              {inspect < 4
                ? resourceName(team[inspect].id) + ' ' + stat(event.energyTeam[inspect])
                : '固定目标模式没有敌方生命和韧性记录。'}
            </p>
          )}
        </Modal>
      )}
    </div>
  )
}
