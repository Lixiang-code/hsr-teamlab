import { configSchema, identity, memberSchema, type Config, type Member } from './model'
import { assumptions, alternateRule, primaryRule, ruleApplies } from './assumptions'
import { pointLimit } from './capacity'
import { allocateCones, coneConflicts, fixedCone } from './coneAllocation'
import { duplicateCones } from './coneTypes'
import { startingSkills } from './teamBench'
import { getStage } from './stages'
import type { TeamGoal } from './teamStudy'

export type OpeningMode = 'auto' | 'keep' | 'none'
export type PoolRequest = {
  input: Config
  members: Member[]
  required: string[]
  opening: OpeningMode
  goal: TeamGoal
}

// 只生成组合。候选先后决定保留成员的相对站位，同身份的不同形态可在不同组合出场。
export function poolGroups(members: readonly Member[], required: readonly string[]) {
  const groups: number[][] = []
  if (members.length < 4 || members.length > 6 || required.length > 4) return groups
  function choose(start: number, positions: number[]) {
    if (positions.length === 4) {
      if (!required.every((id) => positions.some((i) => members[i].id === id))) return
      const locked = positions.map((i) => members[i]).filter(fixedCone)
      if (!duplicateCones(locked).length) groups.push(positions)
      return
    }
    const last = members.length - (4 - positions.length)
    for (let j = start; j <= last; j++) {
      if (positions.some((i) => identity(members[i].id) === identity(members[j].id))) continue
      choose(j + 1, [...positions, j])
    }
  }
  choose(0, [])
  return groups
}

export function openingMode(input: Config): OpeningMode {
  const current = input.encounter?.techniques ?? []
  if (!current.length) return 'none'
  const auto = startingSkills(input.team.map((m) => m.id))
  return current.length === auto.length && auto.every((id, i) => current[i] === id) ? 'auto' : 'keep'
}

export function availableGoals(input: Config): TeamGoal[] {
  if (!input.encounter) return ['damage300']
  const stage = getStage(input.encounter.challenge)
  if (stage?.ratingTarget) return ['damage300', 'survival']
  return stage?.sprintTarget
    ? ['zero', 'damage300', 'progress', 'survival']
    : ['progress', 'zero', 'damage300', 'survival']
}

// 当前环境来自已校验的配置。保留关卡增益、敌人的各波面板与校准参数，只重建队员相关内容。
export function poolConfig(input: Config, party: Member[], opening: OpeningMode): Config {
  const team = input.encounter?.moc ? party.map((m) => ({ ...m, start: 50 })) : party
  const cfg = { ...input, team, sp: Math.min(input.sp, pointLimit(team)) }
  const encounter = input.encounter
  if (!encounter) return cfg
  const ids = team.map((m) => m.id)
  const techniques =
    opening === 'auto'
      ? startingSkills(ids)
      : opening === 'keep'
        ? (encounter.techniques ?? []).filter((id) => ids.includes(id))
        : []
  // 默认由站位决定的触发顺序，换人后仍然按新站位计算。只传递用户显式覆盖的选项。
  const overrides = assumptions.filter(
    (rule) => alternateRule(rule.key, encounter.rules, input.team) && ruleApplies(rule, team, input.encounter?.challenge),
  )
  const rules = Object.fromEntries(overrides.map(({ key }) => [key, !primaryRule(key, team)]))
  return {
    ...cfg,
    encounter: {
      ...encounter,
      initiator:
        opening === 'keep' && ids.includes(encounter.initiator ?? '') ? encounter.initiator : undefined,
      techniques,
      rules: overrides.length ? rules : undefined,
    },
  }
}

export function preparePool(req: PoolRequest) {
  const input = configSchema.parse(req.input)
  if (!availableGoals(input).includes(req.goal)) throw Error('该关卡不支持当前排序目标。')
  if (!['auto', 'keep', 'none'].includes(req.opening)) throw Error('秘技模式无效。')
  if (req.members.length < 4 || req.members.length > 6) throw Error('请选择 4 至 6 名候选角色。')
  const members = req.members.map((m) => memberSchema.parse(m))
  const ids = new Set(members.map((m) => m.id))
  if (ids.size !== members.length) throw Error('同一角色形态只能选择一次。')
  if (new Set(req.required).size !== req.required.length || req.required.some((id) => !ids.has(id)))
    throw Error('必选角色与候选名单不一致。')
  const groups = poolGroups(members, req.required)
  if (!groups.length) {
    const reason = coneConflicts(members.filter(fixedCone))
    if (reason.length) throw Error(reason.join('。') + '。请调整必选或更换光锥。')
    throw Error('无法组成四人队，请检查必选角色与同身份的不同形态。')
  }
  const configs = groups.map((slots) =>
    configSchema.parse(poolConfig(input, allocateCones(slots.map((i) => members[i])), req.opening)),
  )
  return { configs, groups }
}
