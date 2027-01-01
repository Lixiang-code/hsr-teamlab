import { buildKey, type Build } from './challengeSearch'

// 一次求解内的编号。快照只引用还在候选池中的路线，不保留整条搜索历史。
export type Focus = {
  from: number
  to: number
  kind: 'record' | 'target' | 'repeat' | 'gain'
  heat: number
  reversal: boolean
}
type Change = Pick<Focus, 'from' | 'to' | 'kind'>
type IndexedBuild = Build & { id: number }
function axes({ config: c, policy }: Build) {
  return [
    JSON.stringify([c.encounter?.initiator, c.encounter?.techniques]),
    JSON.stringify(c.team),
    JSON.stringify(c.tactic),
    JSON.stringify([c.strategy, policy]),
  ]
}
// 同一项选择反向切换时，即使其他项已经调整过，也要认得。例如银狼开怪 → 爻光开怪
// → 银狼开怪（新配速）。最高分与复测推荐分别判断，不能把两个不同的目标拼成反转。
function reversed(last: Focus, change: Change, routes: IndexedBuild[]) {
  if (
    (last.kind === 'repeat') !== (change.kind === 'repeat') ||
    last.from === last.to ||
    change.from === change.to
  )
    return false
  if (last.to !== change.from) return false
  if (last.from === change.to) return true
  const a = routes.find((r) => r.id === last.from),
    b = routes.find((r) => r.id === last.to),
    c = routes.find((r) => r.id === change.to)
  if (!a || !b || !c) return false
  const before = axes(a),
    middle = axes(b),
    after = axes(c)
  return before.some((v, i) => v !== middle[i] && v === after[i])
}
export function nextFocus(
  last?: Focus,
  change?: Change,
  routes: IndexedBuild[] = [],
): Focus | undefined {
  const left = Math.floor((last?.heat ?? 0) / 2)
  if (!change) return last && left ? { ...last, heat: left } : undefined
  const reversal = !!last && reversed(last, change, routes)
  // 同一个方案又抽到一次更高分时，短暂追加一次邻域试探，不能不断挤掉正在复核的两个方案。
  if (change.kind === 'gain' && last && left && last.kind !== 'gain') return { ...last, heat: left }
  const boost = reversal ? 7 : change.kind === 'gain' ? 1 : change.kind === 'target' ? 5 : 4
  return { ...change, heat: Math.min(7, left + boost), reversal }
}

// 同一个冻结队伍内，交换一整组已验证过的选择。开怪者与启用秘技、四人遗器和
// 策略与战技点分配各自保持完整。只拿一条未试过的组合，避免展开笛卡尔积。
export function jointProbe(
  a: Build,
  b: Build,
  alternatives: Build[],
  known: Set<string>,
  turn: number,
): Build | undefined {
  function mix(x: Build, y: Build, axis: number): Build {
    const c = x.config
    if (axis === 0) return { ...x, config: { ...c, encounter: y.config.encounter } }
    if (axis === 1) return { ...x, config: { ...c, team: y.config.team } }
    if (axis === 2) return { ...x, config: { ...c, tactic: y.config.tactic } }
    return { config: { ...c, strategy: y.config.strategy }, policy: y.policy }
  }
  const parts = new Map<Build, ReturnType<typeof axes>>()
  function get(build: Build) {
    if (!parts.has(build)) parts.set(build, axes(build))
    return parts.get(build)!
  }
  function cross(x: Build, y: Build) {
    if (x === y) return
    const left = get(x),
      right = get(y)
    const changes = left.map((v, i) => v !== right[i])
    if (changes.filter(Boolean).length < 2) return
    for (let k = 0; k < 4; k++) {
      const axis = (turn + k) % 4
      if (!changes[axis]) continue
      for (const probe of [mix(x, y, axis), mix(y, x, axis)])
        if (!known.has(buildKey(probe))) return probe
    }
  }
  // A→B 如果仅改变一项，就从本轮同种子的其他变体里找互补项。例：把爻光开怪
  // 用到刚在银狼开怪下试过的配速上。遇到 A→B→A 时也能保留两套独立的起点。
  const direct = cross(a, b)
  if (direct) return direct
  for (const other of alternatives) {
    const next = cross(a, other) ?? cross(b, other)
    if (next) return next
  }
}
