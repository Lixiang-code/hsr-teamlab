import type { GuideGrade } from '../engine/boxGuide'
import { planAV, type FarmPlan } from '../engine/boxPlan'
import { getStage } from '../engine/stages'
import { benchGrades } from '../engine/teamBench'
import { fmt, stat } from './common'
import type { BoxTeamSnapshot } from './BoxTeamDetail'
import type { FarmGroup } from './useBoxFarm'

export const tierNames = ['低配', '高配', '顶配', '中配']
export function fictionResult(score: number, av: number | null) {
  return fmt(score) + ' 分 · ' + (av == null ? '未清场' : stat(av) + ' 行动值')
}
export function starResult(score: number, av: number | null) {
  return score + ' 星 · ' + (av == null ? '未通关' : stat(av) + ' 行动值')
}
export function planResult(group: FarmGroup, p: FarmPlan) {
  const node = group.nodes[0]
  if (node.mode === 'moc') return p.won ? p.turns + 'T' : '未通关'
  if (node.mode === 'pf') return fictionResult(p.score, planAV(p))
  if (node.mode !== 'king') return fmt(p.score) + ' 分'
  if (node.maxScore === 1) return p.won ? stat(p.rows[0].trials[p.sample][2]!) + ' 行动值' : '未通关'
  return starResult(p.score, planAV(p))
}

export function planTeam(group: FarmGroup, p: FarmPlan, i: number, grade: GuideGrade): BoxTeamSnapshot {
  const row = p.rows[i],
    config = row.config,
    node = group.nodes[i],
    tier = benchGrades.indexOf(grade)
  const [score, turn, av] = row.trials[p.sample]
  return {
    config,
    name: row.name,
    node,
    tier,
    grade: tierNames[tier],
    direct: false,
    start: 0,
    origin: '我的攻略',
    choice: getStage(node.id)?.choices?.find((c) => c.key === config.encounter?.challengeChoice),
    metric:
      node.mode === 'moc' || node.maxScore === 1
        ? av == null
          ? '未通关'
          : (turn != null && node.mode === 'moc' ? turn + 'T · ' : '') + stat(av) + ' 行动值'
        : node.mode === 'pf'
          ? fictionResult(score ?? 0, av)
          : node.mode === 'king'
            ? starResult(score ?? 0, av)
            : fmt(score ?? 0) + ' 分',
    local: {
      sample: p.sample,
      trials: row.trials.slice(0, p.count),
      damage: row.damage[p.sample],
      joint: p.rows.length > 1,
    },
  }
}
