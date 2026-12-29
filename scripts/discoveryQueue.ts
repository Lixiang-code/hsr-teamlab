// 私有断点只记站位、建议和排队原因。公开成绩仍须通过 verifyDiscovery。
import type { Lineup } from '../src/engine/lineups'
import type { SeasonTarget } from '../src/engine/seasonTargets'
import { highBudgetRule } from '../src/engine/liveBoard'
import { benchGrades } from '../src/engine/teamBench'
import { budgetCap } from '../src/engine/teamBudget'
import type { shot } from './boardRound'
import { propose, rosterKey, type Quartet } from './scoutGroups'
import {
  scout,
  verifyCount,
  verifyPreview,
  type Candidate,
  type PendingReview,
  type Verified,
} from './scoutSearch'

type Saved = Omit<Candidate, 'line'> & { team: Quartet; why: string }
type Waiting = Saved & { reason: PendingReview['reason'] | 'legacy' }
// daily 仅在迁移旧断点时读到。
type Nominee = Saved & { reason: 'pause' | 'quota' | 'daily' }
export type DiscoveryQueue = { pending: Waiting[]; nominated: Nominee[]; credit?: number }

export function discoveryScope(target: SeasonTarget, tier: number) {
  const key = target.id + '/' + tier
  if (tier === 1) return key + '/' + highBudgetRule
  return budgetCap(benchGrades[tier]) !== undefined ? key + '/team-gold' : key
}

export function saveSuggestion({ line, roles, choice }: Candidate, why: string): Saved {
  return { team: line.team, roles, choice, why }
}

// 旧记录没有站位、优选配装或复核标记。尽量复用本格历史主输出，
// 按原规则作用域限流补查一次。已入榜或已登记的队在消费前过滤。
export function legacyQueue(keys: string[], leads: string[]): DiscoveryQueue {
  const recent = [...leads].reverse()
  const pending = [...new Set(keys)].map((key): Waiting => {
    const ids = key.split('-')
    const lead = recent.find((id) => ids.includes(id))
    if (lead) ids.unshift(...ids.splice(ids.indexOf(lead), 1))
    return { team: ids as Quartet, roles: {}, why: '旧批次补查', reason: 'legacy' }
  })
  return { pending, nominated: [] }
}

export function reviewPending(
  queue: DiscoveryQueue,
  target: SeasonTarget,
  tier: number,
  budget: number,
  simulate: typeof shot,
  shouldYield?: (runs: number) => boolean,
) {
  // 常规窗口每批分出五分之一。自定义小窗口若连一队都跑不完，
  // 累积的是下批可分给补查的份额，实际花费仍从下批总额扣除。
  const share = (queue.credit ?? 0) + budget / 5
  const cap = Math.min(36, budget - 1)
  const limit = Math.min(cap, Math.floor(share))
  const reviewed: (Verified & { why: string })[] = []
  const oversized: Waiting[] = []
  let runs = 0
  for (const item of queue.pending) {
    if (shouldYield?.(runs)) break
    const remaining = limit - runs
    if (remaining < verifyCount) break
    let result: Verified | undefined
    if (item.reason === 'gate' || item.reason === 'legacy') {
      // 尚无实装建议。锁住原队，绕过鞋绳门槛，按同样的规则选出关键配装与增益。
      // scout 会在第一场前预留整套初筛和两场真实样本，不足则零消耗留到下批。
      const fixed = scout(
        {
          node: target.id,
          tier,
          budget: remaining,
          pool: item.team,
          required: item.team,
          source: [],
          refine: false,
          gate: false,
          top: 1,
        },
        simulate,
      )
      if (!fixed.stats.runs) {
        if (remaining < cap) break
        // 即使攒满份额也放不下，保留给更大窗口，后面的普通候选仍可补测。
        oversized.push(item)
        continue
      }
      runs += fixed.stats.runs
      result = fixed.best
    } else {
      result = verifyPreview(
        { line: propose(item.team), roles: item.roles, choice: item.choice },
        target,
        tier,
        simulate,
      )
      runs += result?.samples ?? 0
    }
    if (!result) throw Error('暂缓队伍没有可复核的合法配装')
    reviewed.push({ ...result, why: item.why })
  }
  queue.pending.splice(0, reviewed.length + oversized.length, ...oversized)
  if (!runs && limit < cap && queue.pending.length) queue.credit = share
  else delete queue.credit
  return { reviewed, runs }
}

// 如果队伍在等待时已晋升，不再花两场或整套复核预算。
export function skipRegistered(queue: DiscoveryQueue, source: Lineup[], done: Set<string>) {
  const known = new Set(source.map((line) => rosterKey(line.team)))
  const keep = ({ team }: Saved) => {
    const key = rosterKey(team)
    if (known.has(key)) done.add(key)
    return !done.has(key)
  }
  queue.nominated = queue.nominated.filter(keep)
  queue.pending = queue.pending.filter(keep)
}
