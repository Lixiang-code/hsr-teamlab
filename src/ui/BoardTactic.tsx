import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { History, ListChecks } from 'lucide-react'
import { character, type Config } from '../engine/model'
import { tacticSteps, type Tactic } from '../engine/tactic'
import type { StageRecord } from '../engine/seasonRanking'
import { runLocal, type BattleTrace } from './clientBattle'
import { useManualTask } from './manual'
import { Modal } from './common'
import { deferred } from './Deferred'
import './board-tactic.css'

const Trajectory = deferred(() => import('./Results').then((m) => m.Trajectory))

export function TacticTag({ tactic }: { tactic?: Tactic }) {
  if (!tactic) return null
  return (
    <span className="board-tactic" title="按本关的操作步骤复测，查看详情了解出手时机">
      <ListChecks size={13} aria-hidden />
      操作优化
    </span>
  )
}

export function TacticGuide({
  tactic,
  children,
  remove,
}: {
  tactic: Tactic
  children?: ReactNode
  remove?: () => void
}) {
  const steps = tacticSteps(
    tactic,
    tactic.team.map((id) => character(id).name),
  )
  return (
    <section className="board-tactic-guide" aria-label="操作优化">
      <div>
        <b>
          <ListChecks size={16} aria-hidden />
          {remove ? '已启用本关操作' : '操作优化'}
        </b>
        {remove && (
          <button className="link" type="button" onClick={remove}>
            移除操作
          </button>
        )}
      </div>
      <ol>
        {steps.map((text, i) => (
          <li key={i}>{text}</li>
        ))}
      </ol>
      {children}
    </section>
  )
}

// 只重放打开详情时冻结的正式配置。即使正查看乐观结果，也不重放有利判定。
export function TacticReplay({ build, best }: { build: () => Config; best: StageRecord }) {
  const { busy, start, cancel, error } = useManualTask()
  const [record, show] = useState<{ cfg: Config; trace: BattleTrace }>()
  const replay = () =>
    start(
      async (signal) => {
        const cfg = build()
        const trace = await runLocal<BattleTrace>({ config: cfg }, 0, signal, undefined, {
          replay: { index: best.sample },
        })
        const fight = trace.combat
        if (
          !fight ||
          !trace.events.length ||
          (fight.stageScore ?? null) !== best.score ||
          (fight.clearAV == null) !== (best.bestAV == null) ||
          Math.abs((fight.clearAV ?? 0) - (best.bestAV ?? 0)) > 1e-5 ||
          Math.abs(trace.damage300 - best.damage300) > Math.max(1, best.damage300 * 1e-7)
        )
          throw Error('本机复算与榜单成绩不一致，请刷新榜单后重试。')
        return { cfg, trace }
      },
      (value) => show(value),
    )
  return (
    <>
      <button type="button" className="link board-tactic-replay" onClick={busy ? cancel : replay}>
        <History size={15} aria-hidden />
        {busy ? '取消生成' : '回放正式最佳场 · 第 ' + (best.sample + 1) + ' 场'}
      </button>
      {error && <small role="alert">{error}</small>}
      {record &&
        createPortal(
          <Modal
            title={'正式最佳场 · 第 ' + (best.sample + 1) + ' 场'}
            close={() => show(undefined)}
            wide
            className="tactic-replay-modal"
          >
            <Trajectory cfg={record.cfg} trace={record.trace} index={best.sample} />
          </Modal>,
          document.body,
        )}
    </>
  )
}
