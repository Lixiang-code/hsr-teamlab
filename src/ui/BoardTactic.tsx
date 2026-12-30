import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Play, LoaderCircle, ListChecks, BadgeCheck } from 'lucide-react'
import { character, type Config } from '../engine/model'
import { tacticSteps, tacticMatches, type Tactic } from '../engine/tactic'
import type { StageRecord, SeasonRow } from '../engine/seasonRanking'
import { kingRounds } from '../engine/challengeKing'
import { runLocal, type BattleTrace } from './clientBattle'
import { useManualTask } from './manual'
import { Modal } from './common'
import { deferred } from './Deferred'
import './board-tactic.css'

const SeasonReplay = deferred(() => import('./Results').then((m) => m.SeasonReplay))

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

// 只还原点击详情时固定的正式场次。乐观加成、当前草稿与上一次挑战均不能参与。
export function BestReplay({
  config,
  best,
  title,
  result,
  formalOnly = false,
  source = '正式最佳',
  compact = false,
}: {
  config: Config
  best: StageRecord & Pick<SeasonRow, 'samples' | 'trials'>
  title: string
  result: string
  formalOnly?: boolean
  source?: '整套同场' | '单路最佳' | '正式最佳'
  compact?: boolean
}) {
  const { busy, start, cancel, error } = useManualTask()
  const [record, show] = useState<{
    trace: BattleTrace
    config: Config
    title: string
    result: string
    number: number
  }>()
  const personal = source !== '正式最佳'
  const number = best.sample + 1
  const replay = () =>
    start(
      async (signal) => {
        if (config.tactic && !tacticMatches(config.tactic, config))
          throw Error('本场手法与配装或关卡不匹配，请刷新榜单后重试。')
        const trial = best.trials?.[best.sample]
        if (
          !Number.isSafeInteger(best.sample) ||
          number < 1 ||
          number > (best.samples ?? config.samples) ||
          (best.trials && !trial)
        )
          throw Error('本场的样本编号或成绩不完整，暂时无法回放。')
        const trace = await runLocal<BattleTrace>({ config }, 0, signal, undefined, {
          replay: { index: best.sample },
        })
        const fight = trace.combat
        const turn =
          fight?.clearAV == null
            ? null
            : config.encounter?.moc
              ? fight.spentCycles
              : /^(king|peak)-/.test(config.encounter?.challenge ?? '')
                ? kingRounds(fight.clearAV)
                : null
        if (
          !fight ||
          !trace.events.length ||
          (fight.stageScore ?? null) !== best.score ||
          turn !== best.bestTurn ||
          (fight.clearAV == null) !== (best.bestAV == null) ||
          Math.abs((fight.clearAV ?? 0) - (best.bestAV ?? 0)) > 1e-5 ||
          Math.abs(trace.damage300 - best.damage300) > Math.max(1, best.damage300 * 1e-7) ||
          (trial &&
            (trial[0] !== best.score ||
              trial[1] !== best.bestTurn ||
              trial[2] !== best.bestAV ||
              trial[3] !== Number(fight.alive)))
        )
          throw Error(
            personal
              ? '第 ' + number + ' 场与本机保存的成绩不一致，无法回放。'
              : '第 ' + number + ' 场与榜单成绩不一致，已停止回放。请在榜单更新后重试。',
          )
        return trace
      },
      (trace) => show({ trace, config, title, result, number }),
    )
  return (
    <>
      {error && (
        <small className="sb-replay-error" role="alert">
          {error}
        </small>
      )}
      <button
        type="button"
        className={compact ? 'bpg-play' : 'primary board-tactic-replay'}
        aria-haspopup="dialog"
        title={source + ' · 第 ' + number + ' 场，不会替换当前队伍'}
        onClick={busy ? cancel : replay}
      >
        {busy ? (
          <LoaderCircle className="spin" size={16} aria-hidden />
        ) : (
          <Play size={16} aria-hidden />
        )}
        {busy ? '取消生成' : personal ? '战斗回放' : formalOnly ? '回放正式场' : '回放最佳场'}
      </button>
      {record &&
        createPortal(
          <Modal
            title={record.title}
            close={() => show(undefined)}
            wide
            className="tactic-replay-modal"
          >
            <div className="sb-replay-caption">
              <strong>{record.result}</strong>
              <span>
                {source} · 第 {record.number} 场
              </span>
              <span>
                <BadgeCheck size={15} aria-hidden />
                成绩已核对
              </span>
            </div>
            {record.config.tactic && (
              <details className="sb-replay-tactics">
                <summary>查看本场手法</summary>
                <TacticGuide tactic={record.config.tactic} />
              </details>
            )}
            <SeasonReplay cfg={record.config} trace={record.trace} index={record.number - 1} />
          </Modal>,
          document.body,
        )}
    </>
  )
}
