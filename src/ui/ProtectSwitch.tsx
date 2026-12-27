import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { ArrowRight, ShieldCheck, LoaderCircle } from 'lucide-react'
import type { Config, Member } from '../engine/model'
import type { Packed } from '../engine/relicTypes'
import { recordChoice, reviewSwitch, type CalculateKit } from './manualChanges'
import { Modal } from './common'
import { Avatar } from './Symbols'
import './protect-switch.css'

type Apply = (plans: Config[]) => void
type Guard = (title: string, from: Config[], to: Config[], apply: Apply) => void
type Pending = ReturnType<typeof reviewSwitch> & { title: string; apply: Apply }
const SwitchContext = createContext<Guard>((_, _old, next, apply) => apply(next))

export const useSwitchGuard = () => useContext(SwitchContext)

export type GearSwitch = (
  title: string,
  before: Member,
  next: Member,
  apply: (m: Member) => void,
  choice?: 'role' | 'grade' | 'relicGrade',
) => void
export function useGearSwitch(config: Config, index: number): GearSwitch {
  const review = useSwitchGuard()
  const teamWith = (member: Member) => {
    const team = config.team.map((m, i) => (i === index ? member : m))
    const encounter = config.encounter
    return {
      ...config,
      team,
      encounter: encounter && {
        ...encounter,
        techniques: encounter.techniques?.filter((id) => team.some((m) => m.id === id)),
      },
    }
  }
  return (title, before, next, apply, choice) => {
    // 主动点选档位或定位只确认它将连带覆盖的项目。其他方案覆盖此选择时仍需确认。
    const from = choice
      ? {
          ...before,
          manualFields: before.manualFields?.filter(
            (k) => k !== choice && !(choice === 'grade' && k === 'relicGrade'),
          ),
        }
      : before
    const to =
      choice && next.manualFields === before.manualFields
        ? { ...next, manualFields: from.manualFields }
        : next
    review(title, [teamWith(from)], [teamWith(to)], ([result]) => {
      const value = result.team[index]
      apply(choice ? recordChoice(before, value, choice) : value)
    })
  }
}

// 只有按下保留且缺少对应词条表时，才在独立工作线程中重算自选主属性。
// 不复用旧定位的副词条权重，计算失败或切换取消时不改草稿。
function recalculate(signal: AbortSignal): CalculateKit {
  return (mains, weights, budget) =>
    new Promise((resolve, reject) => {
      if (signal.aborted) return reject(new Error('已取消'))
      const worker = new Worker(new URL('./relicWorker.ts', import.meta.url), { type: 'module' })
      function release() {
        signal.removeEventListener('abort', abort)
        worker.terminate()
      }
      function abort() {
        release()
        reject(new Error('已取消'))
      }
      signal.addEventListener('abort', abort, { once: true })
      worker.onmessage = ({ data }: MessageEvent<{ value?: Packed; error?: string }>) => {
        release()
        if (data.value) resolve(data.value)
        else reject(new Error(data.error || '自选主属性无法计算，请取消并检查配置。'))
      }
      worker.onerror = worker.onmessageerror = () => {
        release()
        reject(new Error('浏览器无法重新计算当前主属性。原配装未改动。'))
      }
      worker.postMessage({ mains, weights, budget })
    })
}

export const SwitchProvider = SwitchContext.Provider
export function useSwitchModal(backup: (from: Config[]) => boolean) {
  const [pending, set] = useState<Pending | null>(null)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const work = useRef<AbortController | null>(null)
  function close() {
    work.current?.abort()
    work.current = null
    wait(false)
    set(null)
    fail('')
  }
  useEffect(() => {
    window.addEventListener('popstate', close)
    return () => {
      window.removeEventListener('popstate', close)
      work.current?.abort()
    }
  }, [])
  const review: Guard = (title, before, next, apply) => {
    const plan = reviewSwitch(before, next)
    if (!plan.groups.length) {
      apply(plan.replace)
      return
    }
    fail('')
    set({ ...plan, title, apply })
  }
  async function confirm(keep: boolean) {
    if (!pending || work.current) return
    const operation = new AbortController()
    work.current = operation
    wait(true)
    try {
      const configs = keep ? await pending.keep(recalculate(operation.signal)) : pending.replace
      if (operation.signal.aborted) return
      if (keep && pending.backups.length && !backup(pending.backups))
        throw Error('无法将原方案保存到本地。请先取消并导出配置或清理浏览器存储。')
      close()
      pending.apply(configs)
    } catch (e) {
      if (operation.signal.aborted) return
      work.current = null
      wait(false)
      fail(e instanceof Error ? e.message : '切换失败，仍保留原配置。')
    }
  }
  const count = pending?.groups.reduce((n, g) => n + g.changes.length, 0)
  const dialog = pending && (
    <Modal title="保留手动修改？" close={close} wide>
      <section className="switch-review" aria-label="手动修改确认">
        <p className="switch-impact">
          <ShieldCheck size={18} />
          <span>
            {pending.title}将影响 <b>{count}</b> 项手动设置
          </span>
        </p>
        <div className="switch-rows" tabIndex={0}>
          {pending.groups.map((g, i) => (
            <section key={i} className="switch-member">
              <h3>
                {g.id && <Avatar id={g.id} size={27} />}
                {g.name}
              </h3>
              {g.note && <small>{g.note}</small>}
              <div className="switch-diff switch-head">
                <span>项目</span>
                <span>手动值</span>
                <span />
                <span>替换为</span>
              </div>
              {g.changes.map((v, j) => (
                <div key={j} className="switch-diff">
                  <span>{v.name}</span>
                  <strong>{v.old}</strong>
                  <ArrowRight size={13} />
                  <span>{v.next}</span>
                </div>
              ))}
            </section>
          ))}
        </div>
        <p className="switch-note">
          保留时按角色形态匹配，与站位无关。其他项目采用新方案。直接替换会放弃本次列出的修改。
        </p>
        {pending.backups.length > 0 && (
          <p className="switch-backup">
            无法带入的修改将随原队伍备份到「我的方案」，名称以「切换前」开头。仅选择保留时备份。
          </p>
        )}
        {error && (
          <p role="alert" className="warning">
            {error}
          </p>
        )}
        <div className="switch-actions">
          <button type="button" className="link" onClick={close}>
            取消
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => void confirm(false)}
          >
            直接替换
          </button>
          <button type="button" className="primary" disabled={busy} onClick={() => void confirm(true)}>
            {busy ? (
              <>
                <LoaderCircle className="spin" size={15} />
                合并中
              </>
            ) : (
              '保留手动修改'
            )}
          </button>
        </div>
      </section>
    </Modal>
  )
  return { review, dialog }
}
