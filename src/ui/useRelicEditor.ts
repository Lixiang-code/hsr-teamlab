import { useEffect, useRef, useState } from 'react'
import type { Member } from '../engine/model'
import { planFor } from '../engine/relicPlans'
import {
  equipGrade,
  defaultGrade,
  budgetOf,
  hasRelicPreset,
  relicKit,
  type Mains,
} from '../engine/relics'
import { gradeBase, relicGradeBase } from '../engine/gearChoices'
import { withGradeCone } from '../engine/conePlans'
import { alignStars, buildGrade, forRelicGrade } from '../engine/gradeStars'
import { subKeys, type BudgetGrade, type Grade, type Packed } from '../engine/relicTypes'
import type { GearSwitch } from './ProtectSwitch'
import { recordMains } from './manualChanges'

type Intent = 'main' | 'grade' | 'relicGrade' | 'role'
type Draft = { base: Member; grade: BudgetGrade; mains: Mains; intent: Intent }
type Job = { run: () => void; key: string; finish: (p: Packed) => void }
const finished = new Map<string, Packed>()
function remember(key: string, data: Packed) {
  if (finished.size >= 64) finished.delete(finished.keys().next().value!)
  finished.set(key, data)
}

export function useRelicEditor(m: Member, change: (m: Member) => void, review: GearSwitch) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, fail] = useState('')
  const active = useRef<Worker | null>(null)
  const wanted = useRef<Job | null>(null)
  const computing = useRef(false)
  const idle = useRef<number | undefined>(undefined)
  const lastSource = useRef(m)
  const last = useRef(m)
  last.current = m
  function release() {
    clearTimeout(idle.current)
    active.current?.terminate()
    active.current = null
    computing.current = false
  }
  function cancel() {
    wanted.current = null
    release()
    setDraft(null)
    fail('')
  }
  useEffect(
    () => () => {
      wanted.current = null
      release()
    },
    [],
  )
  useEffect(() => {
    if (draft && lastSource.current !== m) cancel()
  }, [m])
  function apply(value: Member, intent: Intent) {
    setDraft(null)
    fail('')
    if (intent === 'main') {
      if (!m.relicFit) review('按主属性配装', m, value, (x) => change(recordMains(x)))
      else change(recordMains(value))
    } else
      review(
        intent === 'role' ? '切换配装定位' : intent === 'grade' ? '切换配装档位' : '切换遗器档位',
        m,
        value,
        change,
        intent,
      )
  }
  function compute(input: Draft) {
    wanted.current = null
    lastSource.current = m
    const { base, grade, mains, intent } = input
    const budget = budgetOf(grade, base.relicFit?.budget)
    const plan = planFor(base.id, base.relicRole, grade)
    // 自动避开暴击溢出时，预设暴击衣也可能是用户明确手选的主属性。
    const standard = grade === '自定义' ? plan.mains : equipGrade(base, grade, true).relicFit!.mains
    const manual =
      mains.some((v, i) => v !== standard[i]) || (intent !== 'main' && !!base.relicFit?.manualMains)
    function finish(packed?: Packed) {
      if (last.current !== m) return
      const next = relicKit(base, grade, mains, grade === '自定义' ? budget : undefined, packed).member
      if (manual) next.relicFit!.manualMains = true
      apply(next, intent)
    }
    if (!budget || hasRelicPreset(base, grade, mains)) {
      finish()
      return
    }
    // 预算分配依赖整套主属性。只复用完全相同的输入，不拿上一角色的结果补数。
    const key = JSON.stringify([
      mains,
      subKeys.map((k) => plan.weights[k] ?? 0),
      budget.total,
      budget.outer,
      budget.resin,
      budget.dice,
      budget.keys,
    ])
    const saved = finished.get(key)
    if (saved) {
      finish(saved)
      return
    }
    setDraft(input)
    fail('')
    const job: Job = {
      key,
      finish,
      run() {
        clearTimeout(idle.current)
        function error(message: string) {
          release()
          if (wanted.current === job) {
            wanted.current = null
            setDraft(null)
            fail(message)
          } else wanted.current?.run()
        }
        try {
          const worker = (active.current ??= new Worker(new URL('./relicWorker.ts', import.meta.url), {
            type: 'module',
          }))
          computing.current = true
          worker.onmessage = (event: MessageEvent<{ value?: Packed; error?: string }>) => {
            if (active.current !== worker) return
            computing.current = false
            const { value } = event.data
            if (!value) {
              error(event.data.error ?? '未能计算副属性，请重试。')
              return
            }
            remember(key, value)
            idle.current = window.setTimeout(release, 30000)
            const queued = wanted.current
            if (!queued) return
            if (queued.key === key) {
              wanted.current = null
              queued.finish(value)
            } else queued.run()
          }
          worker.onerror = () => {
            if (active.current === worker) error('未能计算副属性，请重试。')
          }
          worker.postMessage({ mains, budget, weights: plan.weights })
        } catch {
          error('浏览器无法启动遗器计算。')
        }
      },
    }
    // 快速连续选择时只保留最后一条未执行请求。已经返回的旧结果只能进入缓存。
    wanted.current = job
    if (!computing.current) job.run()
  }
  const grade = m.relicFit?.grade ?? defaultGrade
  const original = m.relicFit?.mains ?? planFor(m.id, m.relicRole, grade).mains
  function edit(mains: Mains) {
    if (mains.every((v, i) => v === original[i]) && m.relicFit) {
      cancel()
      return
    }
    compute({ base: m, grade, mains, intent: 'main' })
  }
  function reset() {
    cancel()
    if (grade === '自定义')
      compute({ base: m, grade, mains: planFor(m.id, m.relicRole, grade).mains, intent: 'main' })
    else apply(equipGrade(m, grade, true), 'main')
  }
  function setGrade(g: Grade, relicOnly: boolean) {
    const intent = relicOnly ? 'relicGrade' : 'grade'
    if (g === m.relicFit?.grade && (relicOnly || buildGrade(m) === g)) {
      if (draft) cancel()
      return
    }
    if (draft?.intent === 'main' || m.relicFit?.manualMains) {
      const base = relicOnly ? forRelicGrade(m, g) : withGradeCone(alignStars(m, g), g)
      compute({ base, grade: g, mains: draft?.intent === 'main' ? draft.mains : original, intent })
    } else {
      cancel()
      apply(relicOnly ? relicGradeBase(m, g) : gradeBase(m, g), intent)
    }
  }
  return {
    draft,
    error,
    cancel,
    edit,
    reset,
    setGrade,
    customRole: (base: Member, mains: Mains) =>
      compute({ base, grade: '自定义', mains, intent: 'role' }),
  }
}
export type RelicEditor = ReturnType<typeof useRelicEditor>
