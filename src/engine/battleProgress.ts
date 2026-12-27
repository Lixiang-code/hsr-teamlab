import { BossBrain } from './bossActions'
import { bossCatalog } from './bossCatalog'
import type { KingBalance } from './challengeKing'
import type { EncounterState } from './encounter'
import type { Config, EnemySpec } from './model'
import { getStage, healthBars } from './stages'

// phase 从 1 开始。末波尚未进场时用 0 表示主首领仍在候场。
export type BossProgress = { remaining: number; total: number; phase: number; phases: number }
type BossState = { bossProgress?: BossProgress; kingBalance?: KingBalance }

function mainBoss(cfg: Config) {
  const f = cfg.encounter
  const last = f?.waves?.at(-1) ?? f?.enemies
  if (!last) return
  const stage = getStage(f?.challenge)
  // 通用靶与虚构按整场目标统计。其余节点优先采用关卡指定主位，
  // 缺少指定主位时仅接纳末波唯一明确的首领，不能以血量、站位或精英身份猜测。
  if (stage?.neutral || stage?.mode === 'pf') return
  let main: EnemySpec | undefined
  if (stage?.bossSlot !== undefined) main = last[stage.bossSlot]
  else {
    if (stage?.reserves?.at(-1)?.some((e) => e.enemyId && bossCatalog[e.enemyId]?.boss)) return
    for (const e of last) {
      if (!e.enemyId || !bossCatalog[e.enemyId]?.boss) continue
      if (main) return
      main = e
    }
  }
  if (!main?.enemyId) return
  // 分裂后的两只真蛰虫拥有独立血条。普通神颅的回复口径也与仲裁变体不同。
  if (main.enemyId === '8024010' && (main.phases ?? main.phaseHP?.length ?? 3) === 3) return
  if (main.enemyId === '5035012' && !stage?.peak) return
  return main
}

function waiting(spec: EnemySpec): BossProgress {
  const bars = healthBars(spec)
  const total = bars.reduce((s, hp) => s + hp, 0)
  return { remaining: total, total, phase: 0, phases: bars.length }
}

export function pendingBoss(cfg: Config) {
  const spec = mainBoss(cfg)
  return spec && waiting(spec)
}

export function bossState(field: EncounterState): BossState {
  const spec = mainBoss(field.cfg)
  if (!spec) return {}
  if (field.moreWaves) return { bossProgress: waiting(spec) }
  // 共享部件只读同一控制器。独立召唤物即使仍在场，也不属于首领生命。
  for (const unit of field.foes) {
    const body = unit.pool?.controller ?? unit
    if (body.owner >= 0 || body.target.enemyId !== spec.enemyId || !(body.brain instanceof BossBrain))
      continue
    const phase = body.brain.phase
    const bars = body.phaseHealth
    let future = 0
    let total = 0
    for (let i = 0; i < bars.length; i++) {
      total += bars[i]
      if (i >= phase) future += bars[i]
    }
    // 以完整阶段面板为分母。王棋和回生实验仅累加已经实际返还的血量，
    // 未发生的回血以及负债、饕噬抵消的回复均不预先列入。
    const remaining = body.hp + future
    const kingBalance = field.king?.healthBalance(remaining)
    if (kingBalance) total += kingBalance.firstHeal + kingBalance.laterHeal
    if (spec.variant === 'deerRebirth')
      total += field.passives.rebirthCount(field.foes.indexOf(body)) * bars[0]
    return {
      bossProgress: { remaining, total, phase, phases: bars.length },
      ...(kingBalance ? { kingBalance } : {}),
    }
  }
  return {}
}
