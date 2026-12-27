import { useEffect, useState } from 'react'
import type { BrowserAnalysis } from '../engine/analysis'
import type { Config } from '../engine/model'
import { runLocal, type BattleTrace } from './clientBattle'
import { useManualTask } from './manual'

type Report = BrowserAnalysis['report']

// 批量结果只保留分位的真实样本号。再次访问时沿用当时选定的策略，不训练、不重算其他样本。
export function useSampleReplay(cfg: Config, report?: Report) {
  const { busy, cancel, start, fail, error } = useManualTask()
  const [last, save] = useState<{ report: Report; index: number; trace: BattleTrace } | null>(null)
  useEffect(() => {
    cancel()
    save(null)
  }, [report])
  const saved = last?.report === report ? last : null
  const trace = saved?.trace ?? report?.first
  const index = saved?.index ?? (report?.first ? 0 : -1)
  function replay(sample: number) {
    if (!report || busy || sample === index) return
    if (!Number.isSafeInteger(sample) || sample < 0 || sample >= report.n) {
      fail('请填写本批次范围内的样本编号。')
      return
    }
    save(null)
    if (sample === 0 && report.first) return
    void start(
      (signal) =>
        runLocal<BattleTrace>({ config: { ...cfg, samples: report.n } }, 0, signal, undefined, {
          replay: { index: sample, policy: report.policy },
        }),
      (value) => save({ report, index: sample, trace: value }),
    )
  }
  return { trace, index, replay, busy, cancel, error }
}
