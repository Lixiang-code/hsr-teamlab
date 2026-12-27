import { useState } from 'react'
import { Play, History, LoaderCircle } from 'lucide-react'
import type { BrowserReport } from '../engine/analysis'
import type { Config } from '../engine/model'
import { useSampleReplay } from './sampleReplay'
import './replay-picker.css'

// 编辑编号只更新草稿。已生成的轨迹严格按样本号匹配，不能把旧数据展示成另一个分位。
export function useReplayChoice(cfg: Config, report?: BrowserReport) {
  const replay = useSampleReplay(cfg, report)
  const [choice, set] = useState({ preset: 0, value: '1' })
  const choices = [{ label: '首条', index: 0 }, ...(report?.typical ?? [])]
  const requested = Number(choice.value) - 1
  const valid = Number.isSafeInteger(requested) && requested >= 0 && requested < (report?.n ?? 0)
  return {
    ...replay,
    ...choice,
    choices,
    valid,
    count: report?.n ?? 0,
    trace: valid && !replay.busy && replay.index === requested ? replay.trace : undefined,
    openSample(index: number) {
      if (replay.busy || !report || index < 0 || index >= report.n) return
      set({ preset: choices.findIndex((c) => c.index === index), value: String(index + 1) })
      replay.replay(index)
    },
    select(preset: number) {
      set({ preset, value: choices[preset] ? String(choices[preset].index + 1) : choice.value })
    },
    edit(value: string) {
      set({ preset: -1, value })
    },
    generate() {
      if (valid) replay.replay(requested)
    },
  }
}
type State = ReturnType<typeof useReplayChoice>
export function ReplayPicker({
  state,
  verify = false,
  onChange,
}: {
  state: State
  verify?: boolean
  onChange?: () => void
}) {
  const { choices, preset, value, trace, valid, busy, cancel, count, error } = state
  if (count < 2) return null
  function select(i: number) {
    state.select(i)
    onChange?.()
  }
  return (
    <section className={'sample-replay ' + (verify ? 'sample-verify' : 'card')} aria-label="单场回放">
      <div className="sample-heading">
        <h2>
          <History size={16} aria-hidden />
          单场回放
        </h2>
        <span>共 {count.toLocaleString('zh-CN')} 场</span>
      </div>
      {verify ? (
        <label>
          比对轨迹
          <select
            aria-label="比对轨迹"
            value={preset}
            disabled={busy}
            onChange={(e) => select(Number(e.target.value))}
          >
            {choices.map((p, i) => (
              <option value={i} key={p.label}>
                {p.label} · 样本 {p.index + 1}
              </option>
            ))}
            <option value={-1}>自选编号</option>
          </select>
        </label>
      ) : (
        <div className="sample-presets" role="group" aria-label="代表场次">
          {choices.map((p, i) => (
            <button
              type="button"
              key={p.label}
              title={'样本 ' + (p.index + 1)}
              disabled={busy}
              aria-pressed={preset === i}
              onClick={() => select(i)}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}
      <div className="sample-controls">
        <label className="sample-number">
          样本编号
          <input
            aria-label="样本编号"
            type="number"
            min={1}
            max={count}
            step={1}
            inputMode="numeric"
            disabled={busy}
            value={value}
            aria-invalid={!valid}
            onChange={(e) => {
              state.edit(e.target.value)
              onChange?.()
            }}
          />
        </label>
        {busy ? (
          <button className="secondary sample-cancel" type="button" onClick={cancel}>
            取消生成
          </button>
        ) : (
          <button
            className="primary sample-run"
            type="button"
            disabled={!valid || !!trace}
            onClick={state.generate}
          >
            <Play size={14} aria-hidden />
            生成回放
          </button>
        )}
      </div>
      {error ? (
        <span role="alert" className="sample-error">
          {error}
        </span>
      ) : (
        <span className={'sample-note' + (valid ? '' : ' sample-error')} role="status">
          {!valid ? (
            '请输入 1 到 ' + count + ' 的整数。'
          ) : busy ? (
            <>
              <LoaderCircle className="spin" size={14} aria-hidden />
              正在本机生成第 {value} 场回放…
            </>
          ) : trace ? (
            '第 ' + (state.index + 1) + ' 场 · ' + trace.events.length + ' 次事件'
          ) : (
            '批量仅保留统计。选定样本后，按原策略在本机重放这一场。'
          )}
        </span>
      )}
    </section>
  )
}
