import type { Config, Member } from './model'
import { planFor } from './relicPlans'

// 只在后台或个人攻略的计算线程中构造。分波时随对象展开传递，JSON、输入校验和跨线程复制都只保留真实配置。
const screening = Symbol('optimistic')
export const optimisticCritTarget = 95

// 角色编号用于核对触发来源。星魂、冷却、资源和次数限制仍由各技能检查。
const heroEvents = {
  danSpeed: '1002',
  bronyaRefund: '1101',
  claraCounter: '1107',
  lukaPunch: '1111',
  qingqueAutarky: '1201',
  sushangStance: '1206',
  yanqingFollow: '1209',
  marchExtra: '1224',
  aventurineDefense: '1304',
  aventurineBet: '1304',
  ratioFollow: '1305',
  cipherVulnerability: '1406',
  sirenVulnerability: '1410',
  sparxiePrize: '1501',
  trailblazerOpening: '8009',
} as const

type Event = keyof typeof heroEvents
type StageEvent = 'resistFirstControl' | 'focusFirstRain' | 'roulette'
const stageEvents: Record<string, readonly StageEvent[]> = {
  'hall-1037': ['resistFirstControl', 'focusFirstRain'],
  'as-3023': ['resistFirstControl'],
  'pf-2028': ['resistFirstControl'],
  'peak-12': ['resistFirstControl'],
  'king-48': ['resistFirstControl', 'roulette'],
}
export type SurvivalProjection = { carry: string; limit: number }
export type SurvivalDebt = { peak: number; remaining: number; limit: number; exceeded: boolean }
type Outlook = {
  readonly crit: readonly number[]
  readonly events: ReadonlySet<Event>
  readonly stage: readonly StageEvent[]
  readonly survival?: SurvivalProjection
}
type ScreeningConfig = Config & { [screening]?: Outlook }

export function outlook(cfg?: Config): Outlook | undefined {
  return (cfg as ScreeningConfig | undefined)?.[screening]
}

function criticalBuild(m: Member) {
  const plan = planFor(m.id, m.relicRole, m.relicFit?.grade)
  return plan.mains[0] === 'crit' || (plan.weights.crit ?? 0) > 0
}

export function optimisticConfig(c: Config, survival?: SurvivalProjection): Config {
  const e = c.encounter
  const season = e?.moc ? 'hall-' + e.moc.season : e?.challenge?.split('-', 2).join('-')
  const members = new Set(c.team.map((m) => m.id))
  if (
    survival &&
    (!members.has(survival.carry) || !Number.isFinite(survival.limit) || survival.limit < 0)
  )
    throw Error('生存试算必须指定队内主输出和有限的额外生命额度')
  const events = (Object.keys(heroEvents) as Event[]).filter((key) => members.has(heroEvents[key]))
  const config: ScreeningConfig = {
    ...c,
    [screening]: {
      crit: c.team.map((m) => (criticalBuild(m) ? 100 - optimisticCritTarget : 0)),
      events: new Set(events),
      stage: (season && stageEvents[season]) || [],
      ...(survival ? { survival: { ...survival } } : {}),
    },
  }
  return config
}

// 仍按原次序抽数，避免序列型随机流错位。零概率事件不能发生。
export function favorableProc(cfg: Config | undefined, event: Event, p: number, draw: number) {
  return draw < p || (p > 0 && outlook(cfg)?.events.has(event) === true)
}

export type ScreeningInput = {
  optimistic: number
  target?: number
  incumbent?: number
  pendingBranches?: boolean
  upperBound?: {
    value: number
    scope: string
    evidence: string
    coversAll: boolean
  }
}
export type ScreeningDecision = {
  decision: 'keep' | 'defer' | 'eliminate'
  reason: string
}

// 分数越大越好。限时目标用负 AV，复合排名需保留同分候选交给原比较器。
export function screenCandidate(input: ScreeningInput): ScreeningDecision {
  const { optimistic, target, incumbent, upperBound: bound } = input
  if (input.pendingBranches) return { decision: 'keep', reason: '关键配装待试' }
  const threshold = Math.max(target ?? -Infinity, incumbent ?? -Infinity)
  if (!Number.isFinite(threshold)) return { decision: 'keep', reason: '缺少可比门槛' }
  if (
    bound?.coversAll &&
    bound.evidence.trim() &&
    bound.scope.trim() &&
    Number.isFinite(bound.value) &&
    bound.value < threshold
  )
    return {
      decision: 'eliminate',
      reason: bound.scope + ' · ' + bound.evidence + ' · 上界 ' + bound.value + ' < ' + threshold,
    }
  if (optimistic === -Infinity) return { decision: 'defer', reason: '试算未通关，保留抽查' }
  if (Number.isFinite(optimistic) && optimistic < threshold)
    return { decision: 'defer', reason: '试算 ' + optimistic + ' 低于 ' + threshold + '，保留抽查' }
  return { decision: 'keep', reason: '分支尚有机会或需要复核' }
}
