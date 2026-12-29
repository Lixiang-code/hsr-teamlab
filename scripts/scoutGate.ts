import type { Lineup } from '../src/engine/lineups'
import { teamOutfits, type Outfit } from '../src/engine/benchKits'
import { planFor } from '../src/engine/relicPlans'
import { mainStats } from '../src/engine/relicTypes'
import { benchGrades } from '../src/engine/teamBench'
import { seasonChoices, type SeasonTarget } from '../src/engine/seasonTargets'
import type { Shot, shot } from './boardRound'
import { budgetCap } from '../src/engine/teamBudget'
import { investmentKey } from './scoutBudget'

type Probe = {
  line: Lineup
  tier: number
  target: SeasonTarget
  seed: number
  simulate: typeof shot
  remaining: number
  kits?: Outfit[]
}
type Gate = { runs: number; defer: boolean; audited: boolean; reason: string }
export function mainBonuses(line: Lineup, tier: number, kits: Outfit[], base = kits[0]) {
  const grade = benchGrades[tier]
  return line.team.map((id) => {
    const current = planFor(id, base[id], grade).mains
    const alternatives = kits.map((k) => planFor(id, k[id], grade).mains)
    const bonus = { atkPct: 0, spd: 0, err: 0 }
    for (const [slot, key] of [
      [1, 'spd'],
      [3, 'err'],
    ] as const) {
      if (current[slot] === 'atkPct' && alternatives.some((m) => m[slot] === key))
        bonus[key] += mainStats[key]
      if (current[slot] === key && alternatives.some((m) => m[slot] === 'atkPct'))
        bonus.atkPct += mainStats.atkPct
    }
    return bonus
  })
}

// 只淘汰本轮的预算优先权。位于及格线附近、缺首领状态或已通关时继续真实试装。
export function farBelow(t: SeasonTarget, r: Shot) {
  if (t.mode === 'pf') return r.score !== null && r.score < (t.goal ?? 30000) * 0.7
  if (r.bestAV !== null) {
    if (t.mode === 'moc') return r.bestTurn !== null && r.bestTurn >= 9
    if (t.mode === 'as') return r.score !== null && r.score < (t.goal ?? 3300) - 550
    return false
  }
  if (r.wipe) return false
  return r.bossLeft !== undefined && r.bossLeft >= 0.45
}
export function gateTeam({
  line,
  tier,
  target,
  seed,
  simulate,
  remaining,
  kits = teamOutfits(line, benchGrades[tier]),
}: Probe): Gate {
  const pass = (reason: string, runs = 0): Gate => ({ reason, runs, defer: false, audited: false })
  if (remaining < 1 || kits.length < 3) return pass('分支少或预算不足')
  if (budgetCap(benchGrades[tier]) !== undefined) {
    const base = investmentKey(line, tier, kits[0])
    if (kits.some((o) => investmentKey(line, tier, o) !== base)) return pass('先比较整队星魂和专光分配')
  }
  const boost = mainBonuses(line, tier, kits)
  if (!boost.some((b) => b.atkPct || b.spd || b.err)) return pass('无鞋绳争议')
  const choices = seasonChoices(target, line)
  const roll = (roles: Outfit, choice?: string) =>
    simulate(
      line,
      tier,
      roles,
      target.id,
      732000 + (seed % 500),
      choice,
      true,
      undefined,
      mainBonuses(line, tier, kits, roles),
    )
  const result = roll(kits[0], choices[0])
  if (!farBelow(target, result)) return pass('达到复测区间或结果不确定', 1)
  const grade = benchGrades[tier]
  // 快慢轴均有意义。用不加速的原配，或已经登记的慢鞋分支核对抢跑、提前耗完增益等情况。
  const slow = kits.find((k) =>
    line.team.some(
      (id) =>
        planFor(id, k[id], grade).mains[1] === 'atkPct' &&
        planFor(id, kits[0][id], grade).mains[1] === 'spd',
    ),
  )
  const speedSensitive = slow || boost.some((b) => b.spd > 0)
  let runs = 1
  if (speedSensitive) {
    if (remaining < 2) return pass('待复核配速', runs)
    const roles = slow ?? kits[0]
    const keepSpeed = mainBonuses(line, tier, kits, roles).map((b) => ({ ...b, spd: 0 }))
    const second = simulate(
      line,
      tier,
      roles,
      target.id,
      732000 + (seed % 500),
      choices[0],
      true,
      undefined,
      keepSpeed,
    )
    runs++
    if (!farBelow(target, second)) return pass('保留原速或慢鞋分支', runs)
  }
  // 固定分桶抽查，避免每次都放弃同一队。跨轮换种子时也轮换样本。
  const audited = (line.team.reduce((a, id) => a * 31 + Number(id), 0) + seed) % 8 === 0
  return {
    runs,
    defer: !audited,
    audited,
    reason: audited ? '抽查宽松门槛的误判' : '额外主属性后仍大幅低于门槛，本轮暂缓',
  }
}
