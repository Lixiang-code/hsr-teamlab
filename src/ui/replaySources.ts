import type { Event } from '../engine/rotation'

// 原动作内的附伤已计入 damage，单独记日志的附伤则没有。这里只做显示投影。
export type Bonus = {
  damage: number
  included: number
  targets: Map<number, number>
  includedByTarget: Map<number, number>
  labels: Map<string, number>
  records: number[]
}
export type Source = { index: number; start: number; end: number; bonus?: Bonus }
function addBonus(source: Source, number: number, amount: number, label: string, record?: number) {
  const b: Bonus = (source.bonus ??= {
    damage: 0,
    included: 0,
    targets: new Map(),
    includedByTarget: new Map(),
    labels: new Map(),
    records: [],
  })
  b.damage += amount
  b.targets.set(number, (b.targets.get(number) ?? 0) + amount)
  b.labels.set(label, (b.labels.get(label) ?? 0) + amount)
  if (record != null) {
    b.records.push(record)
    source.start = Math.min(source.start, record)
    source.end = Math.max(source.end, record + 1)
  } else {
    b.included += amount
    b.includedByTarget.set(number, (b.includedByTarget.get(number) ?? 0) + amount)
  }
}
export const targetNo = (e: Event) =>
  e.frame?.targetNumber ?? Number(e.target.match(/^敌方 (\d+)/)?.[1] ?? 1)
export const mechanism = (e: Event) => e.slot === 4 && e.action === '机制结算'
const between = new Set([
  '虚构叙事',
  '机制结算',
  '记忆紊流',
  '敌方连锁',
  '击破结算',
  '天赋削韧',
  '坚防守备击破',
])
// 同一时点按真实出手截断。场地扣血、战甲和击破可能穿插在出手与附伤之间。
// 冻结解除等回合起始伤害在本时点首条动作里展示，不能倒挂到上回合。
export function replaySources(events: Event[], adjacent: boolean[]) {
  const sources: Source[] = events.map((_, index) => ({ index, start: index, end: index + 1 }))
  let source: Source | undefined
  let pending: number[] = []
  function attach(s: Source, i: number) {
    const e = events[i]
    addBonus(s, targetNo(e), e.damage, e.name + ' · ' + e.reason, i)
    sources[i] = s
  }
  function flush() {
    if (!pending.length) return
    const anchor = sources[pending[0]]
    for (const i of pending) attach(anchor, i)
    pending = []
  }
  for (const [i, e] of events.entries()) {
    if (!adjacent[i]) {
      flush()
      source = undefined
    }
    if (e.action === '附加伤害' && !e.decision) {
      if (source) attach(source, i)
      else pending.push(i)
      continue
    }
    const s = sources[i]
    // 出手后首领可能先做自身准备，再记队友的附伤。真实受击、独立行动不能跳过。
    const response =
      source &&
      events[source.index].slot < 4 &&
      e.slot === 4 &&
      e.target === '自身' &&
      !e.damage &&
      !e.frame?.healing &&
      !e.frame?.incoming &&
      !e.frame?.absorbed &&
      !e.frame?.memoHits?.length
    if (!source || e.decision || (!response && !between.has(e.action)) || e.frame?.victims?.length)
      source = s
    if (pending.length) {
      for (const k of pending) attach(s, k)
      pending = []
    }
    for (const extra of e.additions ?? []) {
      const n = extra.name.match(/ · 敌方 (\d+)$/)
      addBonus(s, n ? Number(n[1]) : targetNo(e), extra.damage, extra.name.replace(/ · 敌方 \d+$/, ''))
    }
    if (e.extra > 0) addBonus(s, targetNo(e), e.extra, '赐福雷伤')
  }
  flush()
  return sources
}
