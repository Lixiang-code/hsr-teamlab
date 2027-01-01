import { character } from '../engine/model'
import { BestReplay } from './BoardTactic'
import type { BoxTeamSnapshot } from './BoxTeamDetail'
import { stat } from './common'

type ReplayTeam = Pick<BoxTeamSnapshot, 'config' | 'node' | 'local' | 'metric' | 'name' | 'choice'>
export function BoxReplay({ team, compact = false }: { team: ReplayTeam; compact?: boolean }) {
  const { config, node, local, metric, name, choice } = team
  // 榜单拟合、预设没有这套个人配装的实测，不借用平台最佳场。
  if (!local) return null
  const { sample, trials, damage, joint } = local
  const [score, bestTurn, bestAV] = trials[sample]
  const showTime = node.mode === 'as' && bestAV != null
  return (
    <BestReplay
      config={config}
      title={[
        name,
        node.season,
        node.label,
        choice?.name,
        config.encounter?.initiator && character(config.encounter.initiator).name + '开怪',
      ]
        .filter(Boolean)
        .join(' · ')}
      result={showTime ? metric + ' · ' + stat(bestAV) + ' 行动值' : metric}
      best={{ sample, damage300: damage, score, bestTurn, bestAV, trials, samples: trials.length }}
      source={joint ? '整套同场' : '单路最佳'}
      compact={compact}
    />
  )
}
