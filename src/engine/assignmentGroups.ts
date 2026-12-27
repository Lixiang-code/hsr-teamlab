import { asStages, asStarGoals } from './challengeAS'
import { peakStages } from './challengePeak'
import { pfStages } from './challengePF'
import type { Stage } from './stageTypes'

type Side = 'upper' | 'lower' | 'third'
export type AssignmentNode = Pick<Stage, 'id' | 'name' | 'choices'> & { side: Side }
export type AssignmentGroup = {
  id: string
  mode: 'pf' | 'as' | 'king'
  season: string
  name: string
  starward: boolean
  nodes: AssignmentNode[]
  starThresholds: number[]
  prismaticThreshold?: number
}

type NodeWithSeason = AssignmentNode & { mode: AssignmentGroup['mode']; season: string }
const sides: Side[] = ['upper', 'lower', 'third']
const nodes: NodeWithSeason[] = [
  ...pfStages.map(({ id, name, choices, side, seasonId }): NodeWithSeason => ({
    id,
    name,
    choices,
    side,
    season: String(seasonId),
    mode: 'pf',
  })),
  ...asStages
    .filter((stage) => stage.floor === 4)
    .map(({ id, name, choices, node, season }): NodeWithSeason => ({
      id,
      name,
      choices,
      side: sides[node - 1],
      season,
      mode: 'as',
    })),
]

const seasons = new Map<string, NodeWithSeason[]>()
for (const node of nodes) {
  const key = node.mode + '-' + node.season
  const season = seasons.get(key)
  if (season) season.push(node)
  else seasons.set(key, [node])
}

export const assignmentGroups: AssignmentGroup[] = [...seasons.values()]
  .sort((a, b) => a[0].mode.localeCompare(b[0].mode) || Number(b[0].season) - Number(a[0].season))
  .flatMap((season): AssignmentGroup[] => {
    const [upper, lower, third] = sides.map((side) => season.find((node) => node.side === side))
    if (!upper || !lower) return []
    const { mode, season: id } = upper
    const title = upper.name.split(' · ')[0]
    return (third ? [false, true] : [false]).map((starward) => {
      const sides = starward && third ? [upper, lower, third] : [upper, lower]
      const goals =
        mode === 'as'
          ? asStarGoals(starward)
          : {
              stars: [...pfStages.find((stage) => stage.id === sides[sides.length - 1].id)!.starScores],
              ...(starward ? { prismatic: 99000 } : {}),
            }
      return {
        id: mode + '-' + id + '-4' + (starward ? '-starward' : ''),
        mode,
        season: id,
        name: title + (mode === 'as' ? ' · 难度 4' : '') + (starward ? ' · 星启' : ' · 常规'),
        starward,
        nodes: sides.map(({ id, name, choices, side }) => ({ id, name, choices, side })),
        starThresholds: goals.stars,
        ...(goals.prismatic === undefined ? {} : { prismaticThreshold: goals.prismatic }),
      }
    })
  })

for (const first of peakStages.filter((s) => s.peak.knight === 1)) {
  const { period, title } = first.peak
  const nodes = peakStages
    .filter((s) => s.peak.period === period && s.peak.role === 'knight')
    .map(({ id }, i) => ({ id, name: '骑士（' + '一二三'[i] + '）', side: sides[i] }))
  assignmentGroups.push({
    id: 'peak-' + period + '-knights',
    mode: 'king',
    season: String(period),
    name: '第 ' + String(period).padStart(3, '0') + ' 期 · ' + title + ' · 三骑士',
    starward: false,
    nodes,
    starThresholds: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  })
}
