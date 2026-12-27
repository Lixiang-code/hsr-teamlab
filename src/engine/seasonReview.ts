import { balancedTrials, validBudget, type RunBudget } from './budget'
import { kingRounds } from './challengeKing'
import { previewInterval } from './jointRanking'
import type { Config } from './model'
import type { SeasonTrial } from './seasonRanking'
import { getStage } from './stages'
import { studyBlock, type StudyClock } from './studyBudget'

export type SeasonReview = {
  trials: SeasonTrial[][]
  start: number
  elapsedMs: number
}

// 固定本期攻略选出的配装、公理和种子。跳过榜单与探索阶段的 0–29 号样本。
export async function reviewSeason(
  configs: Config[],
  budget: RunBudget,
  clock: StudyClock = {},
): Promise<SeasonReview> {
  if (configs.length < 1 || configs.length > 5) throw Error('请选择 1 至 5 个节点进行复核。')
  if (!validBudget(budget) || ('samples' in budget && budget.samples !== 1000))
    throw Error('请选择限时或固定千场。')
  const start = 30
  const now = clock.now ?? (() => performance.now())
  const startTime = clock.startTime ?? now()
  const trials = configs.map((): SeasonTrial[] => [])
  const policies = configs.map((): ReturnType<typeof studyBlock>['policy'] | undefined => undefined)
  const arbitration = configs.map((c) => getStage(c.encounter?.challenge)?.mode === 'king')
  let last = startTime
  let percent = 0
  const result = await balancedTrials(
    budget,
    configs.length,
    async (i, offset, count, endAt) => {
      const part = {
        config: configs[i],
        focus: 0,
        collectOutfit: true,
        policy: policies[i],
        start: start + offset,
        count,
        until: performance.timeOrigin + endAt,
      }
      const value = clock.execute
        ? await clock.execute(part)
        : studyBlock(part, () => performance.timeOrigin + now())
      if (value.rows.length !== count) throw Error('复核分块不完整，请重试。')
      policies[i] = value.policy
      return value.rows
    },
    {
      now,
      startTime,
      workers: clock.workers,
      minSamples: 6,
      maxSamples: 'seconds' in budget ? 24 : budget.samples,
      // 只接收各关都跑完的连续分块，保留逐号合计需要的四个值。
      commit(i, rows) {
        for (const r of rows) {
          const turn =
            r.clear === null ? null : arbitration[i] ? kingRounds(r.clear) : (r.spentCycles ?? null)
          trials[i].push([r.score, turn, r.clear, r.alive ? 1 : 0])
        }
      },
      onProgress(done, target) {
        const time = now()
        if (!clock.progress || time - last < previewInterval) return
        last = time
        percent = Math.max(percent, Math.min(99, Math.floor((100 * done) / target)))
        clock.progress('整套复核 ' + percent + '% · 已完成 ' + trials[0].length + ' 组')
      },
    },
  )
  return { trials, start, elapsedMs: result.elapsedMs }
}
