import type { Event } from '../engine/rotation'
import type { TurnRecord } from '../engine/turns'

type Marker = { index: number; kind: string; left: string; top: string }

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
    const { slot, av, action, frame } = event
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
    let top = kind === 'ult' ? '18%' : '51%'
    // 保持原算法，只在前六条事件中检查同一行动者的重叠标记。
    if (kind !== 'ult') {
      for (let i = index - 1; i >= Math.max(0, index - 6); i--) {
        const prev = events[i]
        if (prev.slot === slot && prev.action !== '终结技' && av - prev.av < end * 0.025) {
          top = '82%'
          break
        }
      }
    }
    const markers = (lanes[lane] ??= [])
    markers.push({ index, kind, top, left: (av / end) * 100 + '%' })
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
