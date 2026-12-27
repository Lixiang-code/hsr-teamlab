import { defaultGoldItem, goldMenu, goldPackages } from './goldMenu'
import type { GoldItem, GoldRequest } from './goldTypes'
import type { Config, Member } from './model'
import type { PoolRequest } from './poolTeams'

export type PoolInvestment = Pick<GoldRequest, 'coins' | 'enabled' | 'allowRanks' | 'refit'>
export type JointRequest = PoolRequest & { investment: PoolInvestment }

// 权限属于角色形态，不属于候选格子。在确定四人和站位后重新映射回队内序号。
function ownedKey(team: Member[], item: GoldItem) {
  return team[item.slot].id + '/' + (item.kind === 'eidolon' ? 'e' : item.cone)
}
export function poolGoldMenu(members: Member[]): GoldItem[] {
  return goldMenu({ team: members }).map((item) => ({ ...item, key: ownedKey(members, item) }))
}
export function defaultPoolInvestment(members: Member[]): PoolInvestment {
  const enabled = poolGoldMenu(members)
    .filter(defaultGoldItem)
    .map((x) => x.key)
  return { coins: 1, enabled, allowRanks: true, refit: true }
}

export function adaptInvestment(
  value: PoolInvestment,
  before: Member[],
  after: Member[],
): PoolInvestment {
  const prior = new Map(poolGoldMenu(before).map((x) => [x.key, x]))
  const enabled = poolGoldMenu(after)
    .filter((x) => {
      const old = prior.get(x.key)
      if (!old || (x.kind === 'cone' && old.pinned !== x.pinned)) return defaultGoldItem(x)
      return value.enabled.includes(x.key)
    })
    .map((x) => x.key)
  return { ...value, enabled }
}

export function forTeam(team: Member[], value: PoolInvestment): PoolInvestment {
  const allowed = new Set(value.enabled)
  return {
    ...value,
    enabled: goldMenu({ team })
      .filter((x) => allowed.has(ownedKey(team, x)))
      .map((x) => x.key),
  }
}

export function teamGoldRequest(config: Config, req: JointRequest): GoldRequest {
  return { input: config, goal: req.goal, ...forTeam(config.team, req.investment) }
}

// 仅统计合法投入方式，不创建遗器、策略或战斗。开场点数冲突在正式组队时另行排除。
export function jointCount(members: Member[], groups: number[][], budget: PoolInvestment) {
  // 同一个角色出现在多支队伍时，同一种升级入口只计一次。
  const scope = { stars: 0, newCones: 0, ranks: 0 }
  const seen = new Set<string>()
  let one = 0,
    two = 0
  for (const ids of groups) {
    const team = ids.map((i) => members[i])
    const request = { ...forTeam(team, budget), input: { team } }
    const singles = goldPackages({ ...request, coins: 1 })
    one += singles.length
    for (const [{ item }] of singles) {
      const key = ownedKey(team, item)
      if (seen.has(key)) continue
      seen.add(key)
      if (item.kind === 'eidolon') scope.stars++
      else if (item.original) scope.ranks++
      else scope.newCones++
    }
    if (budget.coins === 2) two += goldPackages(request).length
  }
  return { one, two, scope }
}

// 从四人加金页转入联合求解时，把项目绑定从队内位置换成角色形态。
export function investmentFromGold(request: GoldRequest): PoolInvestment {
  const enabled = goldMenu(request.input)
    .filter((item) => request.enabled.includes(item.key))
    .map((item) => ownedKey(request.input.team, item))
  return { coins: request.coins, allowRanks: request.allowRanks, refit: request.refit, enabled }
}
