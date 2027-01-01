// 仅给已经验证的单关发现安排复测，正式采纳仍由 verifyDiscovery 决定。
import type { Discovery } from '../src/engine/discoveries'
import type { Lineup } from '../src/engine/lineups'
import { character } from '../src/engine/model'
import { boardTiers, benchSamples } from '../src/engine/teamBench'
import { getStage } from '../src/engine/stages'
import { seasonChoices, seasonTargets, type SeasonTarget } from '../src/engine/seasonTargets'
import type { Frontier } from './board-discover'
import { discoveryScope } from './discoveryQueue'
import { featured } from './discoveryAlternatives'
import { rosterKey } from './scoutGroups'

const turns = ['tier', 'node', 'tier', 'mode', 'node', 'tier'] as const
export type Route = (typeof turns)[number]
type Followup = { kind: Route; target: SeasonTarget; tier: number; origin: Discovery; key: string }

// 按敌人生命加权弱点，比较同屏敌人数。首选增益沿用实关的队伍机制判断。
// 这些信息只决定先测谁，不进入战斗成绩。
function affinity(origin: Discovery, from: SeasonTarget, target: SeasonTarget, items: Discovery[]) {
  const { line } = origin
  const stage = getStage(target.id)!
  const lead = character(line.team[0]).element
  const support = new Set(line.team.slice(1).map((id) => character(id).element))
  const waves = stage.waves
  let total = 0,
    hit = 0
  for (const enemy of waves.flat()) {
    const hp = enemy.hp
    total += hp
    if (enemy.weaknesses.some((e) => e === lead)) hit += hp
    else if (enemy.weaknesses.some((e) => support.has(e))) hit += hp * 0.25
  }
  const width = (t: SeasonTarget) => Math.max(...getStage(t.id)!.waves.map((w) => w.length))
  const first = seasonChoices(target, line)[0]
  const teamBuff =
    first &&
    (first === origin.row.choice ||
      items.some(
        (d) =>
          d.node === target.id &&
          d.tier === origin.tier &&
          d.row.choice === first &&
          (d.line.team[0] === line.team[0] ||
            d.line.team.filter((id) => line.team.includes(id)).length >= 3),
      ))
  return (
    (4 * hit) / Math.max(1, total) + (teamBuff ? 1 : 0) - 0.25 * Math.abs(width(from) - width(target))
  )
}

export function nextFollowup(
  state: Frontier,
  registered: Lineup[],
  skip?: string,
  allowPreview = true,
): Followup | undefined {
  if (state.regularDue) return
  const known = new Set(registered.map((line) => rosterKey(line.team)))
  const items = state.feed.items
  const enrolled = new Set(items.map((d) => [d.node, d.tier, rosterKey(d.line.team)].join('/')))
  const available = seasonTargets.filter((t) => t.id !== skip)
  const turn = state.followTurn ?? 0
  // 每类都有独立机会，两轮优先新发现，一轮补老记录。无候选时把机会让给其他路径。
  const oldest = Math.floor(turn / turns.length) % 3 === 2
  const sources = [...items]
    .filter(
      (d) =>
        featured(d) &&
        d.node !== skip &&
        !known.has(rosterKey(d.line.team)) &&
        !d.row.pending &&
        !d.row.screened &&
        d.row.optimisticSample == null &&
        (d.row.samples ?? benchSamples) === benchSamples &&
        d.row.trials?.length === benchSamples,
    )
    .sort((a, b) => (oldest ? a.at - b.at : b.at - a.at))
  for (const kind of new Set([turns[turn % turns.length], ...turns])) {
    if (kind !== 'tier' && !allowPreview) continue
    for (const origin of sources) {
      const source = available.find((t) => t.id === origin.node)
      const pos = boardTiers.findIndex((t) => t === origin.tier)
      if (!source || pos < 0) continue
      const key = rosterKey(origin.line.team)
      const used = (target: SeasonTarget, tier: number) => {
        const scope = discoveryScope(target, tier)
        return (
          enrolled.has([target.id, tier, key].join('/')) ||
          state.checked[scope]?.includes(key) ||
          state.crossMisses?.[scope]?.includes(key)
        )
      }
      if (kind === 'tier') {
        for (const tier of [boardTiers[pos + 1], boardTiers[pos - 1]])
          if (tier !== undefined && !used(source, tier))
            return { kind, target: source, tier, origin, key }
        continue
      }
      const tier = origin.tier
      // 每种新玩法只试一个同档入口。入选后由同玩法的跨节点轮次接续。
      const triedModes = new Set(available.filter((t) => used(t, tier)).map((t) => t.mode))
      const targets = available.filter((t) =>
        kind === 'mode'
          ? t.mode !== source.mode && !triedModes.has(t.mode)
          : t.mode === source.mode && t.id !== source.id && !used(t, tier),
      )
      if (!targets.length) continue
      const [best] = targets
        .map((t) => ({ target: t, score: affinity(origin, source, t, items) }))
        .sort((a, b) => b.score - a.score)
      return { kind, target: best.target, tier, origin, key }
    }
  }
}
