import type { Event } from '../engine/rotation'
import type { TurnRecord } from '../engine/turns'

export type Marker = { index: number; kind: string; position: number }

// 同刻共用标记，靠近的时刻优先左右错开。两层都放不下才合并到最近的标记。
// 以组首为锚点，防止连续近邻连锁合并。分组不改变真实行动值或事件顺序。
export function groupPins(pins: Marker[], length: number, stagger = true) {
  const groups: { position: number; items: Marker[]; level: -1 | 0 | 1 }[] = []
  const ordered = pins.some((p, i) => i > 0 && p.position < pins[i - 1].position)
    ? [...pins].sort((a, b) => a.position - b.position)
    : pins
  for (const pin of ordered) {
    const last = groups.at(-1)
    const prior = stagger ? groups.at(-2) : last
    // 28px 点击高度，另留 1px 消化浏览器坐标舍入。
    if (
      last &&
      (pin.position === last.position || (prior && (pin.position - prior.position) * length < 29))
    ) {
      last.items.push(pin)
    } else if (last && (pin.position - last.position) * length < 29) {
      if (!last.level) last.level = -1
      groups.push({ position: pin.position, items: [pin], level: last.level === -1 ? 1 : -1 })
    } else {
      groups.push({ position: pin.position, items: [pin], level: 0 })
    }
  }
  if (ordered !== pins) for (const group of groups) group.items.sort((a, b) => a.index - b.index)
  return groups
}

export function eventLane({ slot, frame }: Event, numbered: boolean) {
  if (slot < 4) return slot
  if (slot > 4) return -1
  if (!numbered) return 4
  return frame?.targetNumber ? 3 + frame.targetNumber : -1
}

// 轨迹在切换样本前保持不变。一次遍历建立各行的事件位置和换波入口。
export function replayIndex(events: Event[], end: number, numbered: boolean) {
  const lanes: Marker[][] = []
  const waves = new Map<number, number>()
  let enemies = 1
  for (const [index, event] of events.entries()) {
    const { av, action, frame } = event
    if (frame?.wave && !waves.has(frame.wave)) waves.set(frame.wave, index)
    enemies = Math.max(enemies, frame?.enemies?.length ?? 1)
    const lane = eventLane(event, numbered)
    if (lane < 0) continue
    const kind = action.endsWith('普攻')
      ? 'basic'
      : action === '战技'
        ? 'skill'
        : action === '终结技'
          ? 'ult'
          : 'reactPin'
    const markers = (lanes[lane] ??= [])
    markers.push({ index, kind, position: Math.max(0, Math.min(1, av / end)) })
  }
  return { lanes, waves, enemies }
}

// 明确标注的时点优先于事件区间。行动值相同的回合仍独立定位。
export function turnIndex(timeline: TurnRecord[]) {
  const byEvent = new Map<number, number>()
  for (const [i, turn] of timeline.entries())
    for (const s of turn.stages)
      if (s.event !== undefined && !byEvent.has(s.event)) byEvent.set(s.event, i)
  return (selected: number) =>
    selected < 0
      ? -1
      : (byEvent.get(selected) ?? timeline.findIndex((t) => selected >= t.start && selected < t.end))
}
