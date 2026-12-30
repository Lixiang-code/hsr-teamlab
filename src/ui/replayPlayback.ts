import type { Unit } from '../engine/model'
import type { Event } from '../engine/rotation'
import { direction, turnTitle, type Story } from './replayStory'
import { targetNo, mechanism, type Bonus } from './replaySources'

// 只为播放建立索引。start/end 指向原始事件的左闭右开区间，日志、决策和回合索引不变。
export type PlaybackStep = {
  start: number
  end: number
  number: number
  main: number
  count: number
  bonus?: Bonus
  boundary?: string
  damage: number
  breakDamage: number
  healing: number
  collateral: number
  attached: number
  mechanisms: number
  targets: Map<number, number>
  marks: string[]
}
export type Playback = ReturnType<typeof playbackSteps>
// 合播没有逐段倍率等数据，单独保留落点金额，不伪造引擎的 TargetHit。
export type PlaybackEvent = Event & {
  playbackDamage?: ReadonlyMap<number, number>
  playbackBonus?: ReadonlyMap<number, number>
}
const playerHits = new Set(['秘技先攻', '击破结算', '持续伤害', '天赋削韧'])
const fieldHits = new Set(['机制结算', '虚构叙事', '记忆紊流', '敌方连锁'])
const arrival = (e: Event) => e.action === '增援入场' || e.action === '召唤入场'
const simple = (e: Event) =>
  !e.decision &&
  !e.segments?.length &&
  !e.targets?.length &&
  !e.frame?.victims?.length &&
  !e.frame?.memoHits?.length &&
  !e.frame?.incoming &&
  !e.frame?.absorbed
// 少数关卡把一轮弹射写成「伤害 1 / 15」到「伤害 15 / 15」，新的一轮必须重新起播。
const packet = /^(.*\D)(\d+)\s*\/\s*(\d+)$/
function sameTrigger(a: Event, b: Event) {
  if (a.slot !== b.slot || a.action !== b.action || !simple(a) || !simple(b)) return false
  if (arrival(a)) return true
  if (!a.frame?.targetNumber && !a.target.startsWith('敌方')) return false
  if (a.slot < 4) return playerHits.has(a.action) && a.name === b.name && a.reason === b.reason
  if (!fieldHits.has(a.action)) return false
  if (a.reason === b.reason) return true
  const x = a.reason.match(packet),
    y = b.reason.match(packet)
  return !!(x && y && x[1] === y[1] && x[3] === y[3] && Number(y[2]) === Number(x[2]) + 1)
}

export function playbackSteps(events: Event[], story: Story, combine = true) {
  const steps: PlaybackStep[] = [],
    byEvent: PlaybackStep[] = []
  let lastMain = 0
  for (let i = 0; i < events.length;) {
    const source = story.sources[i]
    const main = source.index
    const e = events[main]
    const prev = events[lastMain]
    let current = steps.at(-1)
    const row = story.rows[i]
    const contiguous =
      current &&
      (story.adjacent[i] ||
        (arrival(prev) &&
          arrival(e) &&
          row.group === story.rows[i - 1].group &&
          row.moment === story.rows[i - 1].moment &&
          prev.frame?.wave === e.frame?.wave &&
          !row.crossed.length))
    const attached =
      combine &&
      contiguous &&
      !source.bonus &&
      mechanism(e) &&
      simple(e) &&
      !mechanism(prev) &&
      (prev.damage > 0 ||
        prev.hits > 0 ||
        !!prev.targets?.length ||
        !!prev.decision ||
        prev.action === '秘技先攻')
    const repeat = combine && contiguous && !current?.bonus && !source.bonus && sameTrigger(prev, e)
    if (!current || (!attached && !repeat)) {
      current = {
        start: i,
        end: i,
        main,
        count: 0,
        number: steps.length,
        damage: 0,
        breakDamage: 0,
        healing: 0,
        collateral: 0,
        attached: 0,
        mechanisms: 0,
        targets: new Map(),
        marks: [],
        bonus: source.bonus,
        boundary: e.action === '附加伤害' ? turnTitle(row.group.turn) : undefined,
      }
      steps.push(current)
    }
    if (!attached) {
      lastMain = main
      current.count++
      if (!current.boundary) current.damage += Math.max(0, e.damage - (source.bonus?.included ?? 0))
      const n = targetNo(e)
      if (playerHits.has(e.action) || fieldHits.has(e.action) || arrival(e))
        current.targets.set(n, (current.targets.get(n) ?? 0) + e.damage)
    }
    // 附伤和触发动作之间可能夹着战甲、虚构或击破结算，合播时仍单独记账。
    current.end = source.end
    for (; i < current.end; i++) {
      const item = events[i]
      if (attached || (i !== main && item.action !== '附加伤害')) {
        current.collateral += item.damage
        current.attached++
        if (mechanism(item)) current.mechanisms++
      } else {
        current.breakDamage += item.frame?.breakDamage ?? 0
        current.healing += item.frame?.healing ?? 0
      }
      for (const mark of story.rows[i].marks)
        if (!current.marks.includes(mark)) current.marks.push(mark)
      byEvent.push(current)
    }
  }
  // 极少量纯被动时点没有任何可归属的动作。保留原始定位，自动播放直接跳过。
  const nextAction = (index: number) => {
    while (byEvent[index]?.boundary) index = byEvent[index].end
    return index
  }
  return { steps, byEvent, nextAction }
}

export function stepTarget(e: Event, step?: PlaybackStep) {
  return step && step.count > 1 && step.targets.size
    ? '敌方 ' + Array.from(step.targets.keys()).join('、')
    : e.target
}

// 动作归属与伤害来自原动作，生命、资源和累计值取最后一条，避免把战甲损血算给出手者。
export function playbackFrame(events: Event[], team: Unit[], pos: number, step?: PlaybackStep) {
  const first = events[step?.main ?? pos]
  const last = events[step ? step.end - 1 : pos]
  const field = first.slot === 4 && fieldHits.has(first.action)
  const batch = step && step.count > 1
  const event: PlaybackEvent = step
    ? {
        ...first,
        ...(step.boundary ? { action: '时点结算', name: step.boundary } : {}),
        playbackBonus: step.bonus?.targets,
        playbackDamage: batch && step.targets.size ? step.targets : undefined,
        frame: last.frame && {
          ...last.frame,
          targetNumber: first.frame?.targetNumber,
          victims: first.frame?.victims,
          memoHits: first.frame?.memoHits,
          incoming: first.frame?.incoming ?? 0,
          absorbed: first.frame?.absorbed ?? 0,
          breakDamage: step.breakDamage,
          healing: step.healing,
        },
        sp: last.sp,
        energy: last.energyTeam[first.slot] ?? first.energy,
        energyTeam: last.energyTeam,
        total: last.total,
        target: stepTarget(first, step),
        damage: step.damage,
      }
    : first
  const action = direction(event, events[pos - 1], team)
  if (field || arrival(first)) {
    // 场地伤害只标记落点，不让受击敌人指向自己。
    action.from = -1
    action.kind = 'field'
    action.focus = undefined
    const impacts = step?.targets ?? new Map([[targetNo(first), first.damage]])
    action.links = field
      ? Array.from(impacts, ([n, value]) => ({
          from: -1,
          to: n + 3,
          kind: 'attack' as const,
          value,
        })).filter((l) => l.to > 3)
      : []
  } else if (batch) {
    action.focus = undefined
    action.links = Array.from(step.targets, ([n, value]) => ({
      from: first.slot,
      to: n + 3,
      kind: 'attack',
      value,
    }))
    action.kind = 'attack'
  }
  if (step?.bonus) {
    const amounts = new Map<number, number>()
    for (const l of action.links) {
      if (l.to < 4 || l.value == null) continue
      const n = l.to - 3
      // 群攻的原命中行已含星魂附伤和赐福，单体的 event.damage 在上面已经拆过。
      if (first.targets?.length)
        l.value = Math.max(0, l.value - (step.bonus.includedByTarget.get(n) ?? 0))
      amounts.set(n, l.value)
    }
    if (step.boundary) {
      action.from = -1
      action.kind = 'field'
      action.links = []
    }
    for (const [n, value] of step.bonus.targets) {
      const link = action.links.find((l) => l.to === n + 3)
      if (link) link.bonus = value
      else action.links.push({ from: action.from, to: n + 3, kind: 'attack', bonus: value })
    }
    event.playbackDamage = amounts
  }
  return { event, action }
}
