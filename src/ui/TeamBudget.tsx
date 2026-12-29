import { budgetCap, outfitCost, outfitStars, isPaidCone } from '../engine/teamBudget'
import { teamCones } from '../engine/stock'
import { coneName } from './ConeFit'
import { gradeStars, starGroup } from '../engine/gradeStars'
import { benchGrades, benchModes, buildParty } from '../engine/teamBench'
import { fitStages, knownStage, picks, seasonLife, winningLine } from '../engine/benchWinners'
import { discoveryAt } from '../engine/discoveries'
import { equipGrade } from '../engine/relics'
import type { Grade } from '../engine/relicTypes'
import type { Stage } from '../engine/stageTypes'
import type { Outfit } from '../engine/benchKits'
import { lineupById, lineups, type Lineup } from '../engine/lineups'
import { character, type Member } from '../engine/model'
import { Hint } from './Symbols'
import './team-budget.css'

export type BudgetProps = { line: Lineup; tier: number; roles?: Outfit }
type Props = BudgetProps

// 只对名单和站位完全匹配的实测预设使用整队预算，不推断手选阵容的花费。
export function budgetPreset(team: Member[], grade: Grade, stage?: Stage) {
  if (budgetCap(grade) == null || team.length !== 4) return
  const tier = benchGrades.findIndex((g) => g === grade)
  const line = lineups.find((l) => l.team.every((id, i) => id === team[i].id))
  const node = stage && knownStage(stage.id) ? stage.id : benchModes[0]
  const id = 'scout-' + team.map((m) => m.id).join('-')
  const found = discoveryAt(id, tier, node)
  const source = line ?? (found && lineupById.get(id))
  if (!source) return
  if (
    !found &&
    (fitStages.includes(node)
      ? !picks.picks[source.id]?.[tier]
      : seasonLife()?.some(
          (e) =>
            e.id === source.id &&
            e.tier === tier &&
            e.mode === stage?.mode &&
            e.misses >= 3 &&
            !e.review,
        ))
  )
    return
  const winner = winningLine(source, tier, node)
  const preset = buildParty(winner, node, grade)
  return {
    line: source,
    tier,
    roles: winner.roles,
    team: preset.team,
    label: stage?.id === node ? '本关上榜配装' : '混沌评分靶配装',
  }
}

export function keepPinned(m: Member, old: Member, grade: Grade, keepCone: boolean): Member {
  const keep = old.conePinned || keepCone
  const next: Member = {
    ...m,
    start: old.start,
    exRank: old.exRank,
    elation: old.mode === 'panel' ? 0 : old.elation,
    ...(old.eidolonPinned ? { eidolon: old.eidolon, eidolonPinned: true } : {}),
    ...(keep
      ? {
          cone: old.cone,
          rank: old.rank,
          conePinned: old.conePinned,
          manualFields: old.manualFields?.includes('cone') ? ['cone'] : [],
        }
      : {}),
  }
  return (old.eidolonPinned || keep) && !m.relicFit?.packed && !m.relicFit?.manualMains
    ? equipGrade(next, grade, true)
    : next
}
export function MemberMark({ line, tier, roles = {}, i }: Props & { i: number }) {
  const id = line.team[i]
  const { cone, rank } = teamCones(line, tier, roles)[i]
  const paid = isPaidCone(cone)
  const stars = outfitStars(id, benchGrades[tier], roles)
  return (
    <span
      className="tb-member"
      data-id={id}
      data-stars={stars}
      data-paid={paid ? rank : undefined}
      title={
        character(id).name +
        ' E' +
        stars +
        ' · ' +
        coneName(cone) +
        ' S' +
        rank +
        (paid ? ' · 付费光锥' : '')
      }
    >
      E{stars}
      {paid && <span aria-label={'付费光锥 S' + rank}>S{rank}</span>}
    </span>
  )
}

export function BudgetRules() {
  return (
    <>
      <p>
        低配每队最多 4 金，中配每队最多 8
        金。每个节点可以单独分配，不必用完。高配和顶配沿用固定星魂与光锥。
      </p>
      <p>
        限定五星本体和每层星魂各算 1 金。星源相邀、聚灵铸星的角色每人减 1 金，即 E0 免费，E1 算 1
        金。常驻五星、四星和开拓者保留原档星魂，不计金。
      </p>
      <p>
        付费五星光锥 S1 算 1
        金，包含适合该角色的其他专属光锥。中配可兑换的聚灵铸星光锥不计金。限定角色最多
        E2，单人最多一件付费 S1。
      </p>
    </>
  )
}

export function BudgetNote({ tier }: { tier?: number }) {
  const cap = tier == null ? undefined : budgetCap(benchGrades[tier])
  return (
    <span className="tb-note">
      {tier == null
        ? '每队上限 · 低配 4 金 / 中配 8 金'
        : cap != null
          ? '每队上限 ' + cap + ' 金 · 可留余量'
          : ''}
      <span>
        E 星魂 · <strong>S</strong> 付费五星光锥叠影
      </span>
      <Hint title="阵容用金规则">
        <BudgetRules />
      </Hint>
    </span>
  )
}

export function memberBudget(id: string, tier: number, roles: Outfit = {}) {
  const grade = benchGrades[tier]
  const stars = outfitStars(id, grade, roles)
  const paid = !!roles['!' + id]
  const old = gradeStars(id, grade)
  const discount = starGroup(id) === '相邀或兑换限定'
  return { stars, paid, old, discount, label: 'E' + stars + (paid ? 'S1' : '') }
}

export function BudgetTag({
  line,
  tier,
  roles = {},
  compact = false,
  details = false,
}: Props & { compact?: boolean; details?: boolean }) {
  const grade = benchGrades[tier],
    cap = budgetCap(grade)
  if (cap == null) return null
  const spent = outfitCost(line.team, grade, roles)
  const members = line.team.map((id) => ({ id, ...memberBudget(id, tier, roles) }))
  const names = members.map(({ id, label }) => character(id).name + ' ' + label).join(' / ')
  const discounted = members.filter((m) => m.discount).map((m) => character(m.id).name)
  return (
    <span
      className={'tb-tag' + (details ? ' tb-details' : '')}
      data-cost={spent}
      data-cap={cap}
      title={
        '已用 ' +
        spent +
        ' 金，上限 ' +
        cap +
        ' 金。' +
        names +
        (discounted.length ? '。' + discounted.join('、') + '各减 1 金' : '')
      }
    >
      <strong>
        {spent} / {cap} 金
      </strong>
      {!compact && <span>{members.map((m) => m.label).join(' · ')}</span>}
      {details && !!discounted.length && <span>{discounted.join('、')}本体各减 1 金</span>}
    </span>
  )
}

export function budgetChange({ line, tier, roles = {} }: Props) {
  if (budgetCap(benchGrades[tier]) == null) return ''
  return line.team
    .flatMap((id) => {
      const { stars, old, paid } = memberBudget(id, tier, roles)
      if (old === stars && !paid) return []
      return [
        character(id).name +
          ' ' +
          (old === stars ? '' : 'E' + old + '→E' + stars) +
          (paid ? (old === stars ? '付费 S1' : ' + 付费 S1') : ''),
      ]
    })
    .join('、')
}
