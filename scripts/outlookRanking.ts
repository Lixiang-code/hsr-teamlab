import type { Lineup } from '../src/engine/lineups'
import type { RoleSample } from '../src/engine/roleMeter'
import type { Outfit } from '../src/engine/benchKits'
import { outputMark, benchModes, sprintModes, type TierMark } from '../src/engine/teamBench'
import { seasonOrder, type SeasonRow } from '../src/engine/seasonRanking'
import type { SeasonTarget } from '../src/engine/seasonTargets'
import { aggregateModes } from './boardAggregate'
import type { Shot } from './boardRound'

const stages = [...benchModes, ...sprintModes]
type Slice = {
  line: Lineup
  tier: number
  stage: string
  roles: Outfit
  sample: number
  choice?: string
}
export type Review = Slice & { normal: unknown; optimistic: unknown }
type Reader = {
  bench: (line: Lineup, tier: number, stage: string, roles: Outfit) => Shot[] | undefined
  season: (line: Lineup, tier: number, t: SeasonTarget, row: SeasonRow) => SeasonRow | undefined
}

// 单场成绩不能改变正式入围、星魂分配、配装索引、退役判定或评分锚点。
export function outlookRanking(cache: Reader) {
  const review: Review[] = []
  function bench(
    line: Lineup,
    g: number,
    normal: TierMark,
    roles: Outfit[],
    anchors: number[],
    roleSamples?: (RoleSample | undefined)[],
  ) {
    const samples: Shot[][] = []
    for (const [j, stage] of stages.entries()) {
      const records = cache.bench(line, g, stage, roles[j])
      if (records?.length !== 1) return
      samples.push(records)
    }
    if (roleSamples) for (const [j, [record]] of samples.entries()) roleSamples[j] = record.role
    const modes = aggregateModes(samples)
    const optimisticBelow: string[] = []
    for (const [j, stage] of stages.entries()) {
      const sprint = j >= benchModes.length
      const i = j % benchModes.length
      const a = sprint ? normal.modes[i].sprint.bestAV : normal.modes[i].front
      const b = sprint ? modes[i].sprint.bestAV : modes[i].front
      const nt = normal.modes[i].sprint,
        ot = modes[i].sprint
      const lower = !sprint
        ? b! < a!
        : a != null
          ? b == null
            ? !!ot.limit || a < 300
            : b > a
          : b == null && !!nt.limit && nt.limit === ot.limit && (ot.progress ?? 0) < (nt.progress ?? 0)
      if (lower) {
        optimisticBelow.push(stage)
        review.push({
          line,
          tier: g,
          stage,
          roles: roles[j],
          sample: samples[j][0].sample,
          normal: a,
          optimistic: b,
        })
      }
    }
    const exact = modes.map(({ front }, i) => outputMark(front, anchors[i]))
    return {
      modes,
      pressure: [],
      marks: exact.map((x) => Math.round(x)),
      score: Math.round(exact.reduce((x, y) => x + y, 0) / exact.length),
      optimisticBelow,
    }
  }
  function season(line: Lineup, tier: number, target: SeasonTarget, normal: SeasonRow) {
    const projected = cache.season(line, tier, target, normal)
    if (!projected) return
    const below = seasonOrder(target, projected, normal) > 0
    const summary = (r: SeasonRow) => ({
      score: r.score,
      turn: r.bestTurn,
      av: r.bestAV,
      damage300: r.damage300,
    })
    if (below)
      review.push({
        line,
        tier,
        stage: target.id,
        roles: normal.roles,
        sample: normal.sample,
        choice: normal.choice,
        normal: summary(normal),
        optimistic: summary(projected),
      })
    return { ...projected, optimisticBelow: below }
  }
  return { bench, season, review }
}
