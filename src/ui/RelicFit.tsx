import { recordMember, recordMains } from './manualChanges'
import type { GearSwitch } from './ProtectSwitch'
import { SetIcon, StatIcon } from './Symbols'
import './legacy-icons.css'
import { useEffect, useRef, useState } from 'react'
import { ExternalLink, Gem, ArrowRight } from 'lucide-react'
import { type Member, character, sets, resolve } from '../engine/model'
import { ConeFit } from './ConeFit'
import { alignStars, gradeLabel, gradeStars } from '../engine/gradeStars'
import { withGradeCone } from '../engine/conePlans'
import { planFor, rolePlans } from '../engine/relicPlans'
import { RoleSelect, SpeedConversion } from './RoleSelect'
import {
  defaultGrade,
  equipRecommended,
  equipGrade,
  changeRole,
  budgetOf,
  relicKit,
  savedKit,
  isRecommended,
  type Mains,
} from '../engine/relics'
import {
  grades,
  budgets,
  presets,
  maxBudget,
  minBudget,
  slots,
  statNames,
  mainChances,
  subKeys,
  chosenSubs,
  poolCounts,
  checkBudget,
  type SubKey,
  type MainKey,
  type Budget,
  type BudgetGrade,
  type Packed,
} from '../engine/relicTypes'
import { fmt, Num, stat } from './common'
import './relic.css'
const pct = (k: SubKey | MainKey) => (['atk', 'hp', 'def', 'spd'].includes(k) ? '' : '%')
function label(k: SubKey | MainKey, el: string) {
  if (k === 'bonus') return el + '属性增伤'
  return statNames[k] + (['atkPct', 'hpPct', 'defPct'].includes(k) ? '%' : '')
}
function chance(x: number) {
  return x >= 1 ? '100.0%' : x > 0.999 ? '＞99.9%' : x > 0 && x < 0.001 ? '＜0.1%' : stat(100 * x) + '%'
}
const setName = (id: string) => sets.find((x) => x.id === id)?.name ?? '未装备'
export function RelicSetNames({ ids: [a, b, c] }: { ids: string[] }) {
  return (
    <>
      <SetIcon id={a} size={22} />
      {setName(a)}
      {a === b ? (
        ' 4 件'
      ) : (
        <>
          {' '}
          2 件 ＋ <SetIcon id={b} size={22} />
          {setName(b)} 2 件
        </>
      )}{' '}
      · <SetIcon id={c} size={22} />
      {setName(c)} 2 件
    </>
  )
}

export function RelicFit({
  member,
  review,
  initialSpeed,
  apply,
  lock,
}: {
  member: Member
  review: GearSwitch
  initialSpeed: number
  apply: (m: Member) => void
  lock: (blocked: boolean) => void
}) {
  const element = character(member.id).element
  const installed = savedKit(member),
    unit = resolve(member)
  const fit = installed && member.relicFit
  const plan = planFor(member.id, member.relicRole, fit?.profileGrade ?? fit?.grade)
  const [mains, setMains] = useState<Mains>(() => fit?.mains ?? plan.mains)
  const [draft, setDraft] = useState<Budget>(() => installed?.budget ?? presets[1])
  const [mainEdited, touch] = useState(false)
  const [dirty, mark] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const active = useRef<Worker | null>(null)
  const latest = useRef(member)
  latest.current = member
  useEffect(
    () => () => {
      active.current?.terminate()
      lock(false)
    },
    [lock],
  )
  const changed = mainEdited && mains.some((m, j) => m !== (fit?.mains ?? plan.mains)[j])
  const needs = dirty || changed
  useEffect(() => {
    lock(needs || busy)
  }, [lock, needs, busy])
  function stop() {
    active.current?.terminate()
    active.current = null
    setBusy(false)
    fail('')
  }
  function reset() {
    stop()
    const next = equipRecommended(alignStars(member, defaultGrade))
    review('恢复推荐配装', member, next, (value) => {
      touch(false)
      setMains(value.relicFit?.mains ?? next.relicFit!.mains)
      setDraft(value.relicFit?.budget ?? presets[1])
      mark(false)
      apply(value)
    })
  }
  function discard() {
    stop()
    touch(false)
    setMains(fit?.mains ?? plan.mains)
    mark(false)
    setDraft(installed?.budget ?? presets[1])
  }
  function select(grade: BudgetGrade, changeTier = true, nextRole?: string) {
    stop()
    const budget = budgetOf(grade, draft)
    if (budget && !checkBudget(budget)) {
      fail('密钥不能多于骰子。隧洞至少 4 件，位面至少 2 件。')
      return
    }
    const target = planFor(member.id, nextRole ?? member.relicRole, grade)
    const desired = nextRole ? target.mains : mains
    const automatic = changeTier && grade !== '自定义' && !changed && !fit?.manualMains
    const std =
      (automatic || isRecommended(member.id, desired, member.relicRole, grade)) && grade !== '自定义'
    const done = (data?: Packed) => {
      const current = latest.current
      const base = changeTier && !nextRole && grade !== '自定义' ? alignStars(current, grade) : current
      const [set1, set2, planar] = target.sets
      const m = nextRole
        ? { ...base, relicRole: nextRole === 'main' ? undefined : nextRole, set1, set2, planar }
        : !base.set1 && !base.set2 && !base.planar
          ? { ...base, set1, set2, planar }
          : base
      let next: Member
      if (automatic) {
        next = equipGrade(m, grade)
      } else {
        const prepared = changeTier ? withGradeCone(m, grade) : m
        next = relicKit(prepared, grade, desired, grade === '自定义' ? budget : undefined, data).member
        if (!nextRole && next.relicFit && (changed || fit?.manualMains))
          next.relicFit.manualMains = true
      }
      const finish = (value: Member) => {
        setMains(value.relicFit?.mains ?? next.relicFit!.mains)
        apply(value)
        if (value.relicFit?.budget || budget) setDraft(value.relicFit?.budget ?? budget!)
        touch(false)
        mark(false)
      }
      if (nextRole || changeTier || !current.relicFit)
        review(
          nextRole ? '切换配装定位' : '切换遗器档位',
          current,
          next,
          finish,
          nextRole ? 'role' : changeTier && grade !== '自定义' ? 'grade' : undefined,
        )
      else finish(recordMains(next))
    }
    if (std || !budget) {
      done()
      return
    }
    const old = fit?.packed
    if (!nextRole && old && !needs && fit?.grade === grade) {
      done(old)
      return
    }
    setBusy(true)
    const problem = (msg: string) => {
      stop()
      fail(msg)
    }
    try {
      const worker = (active.current = new Worker(new URL('./relicWorker.ts', import.meta.url), {
        type: 'module',
      }))
      worker.onmessage = (e: MessageEvent<{ value?: Packed; error?: string }>) => {
        if (active.current !== worker) return
        stop()
        if (e.data.value) done(e.data.value)
        else fail(e.data.error ?? '计算失败')
      }
      worker.onerror = () => {
        if (worker === active.current) problem('自选配装计算未完成，可重新计算或恢复推荐。')
      }
      worker.postMessage({ mains: desired, weights: target.weights, budget })
    } catch {
      problem('当前浏览器无法启用后台计算，可使用推荐档位。')
    }
  }
  const pending: BudgetGrade = dirty ? '自定义' : (fit?.grade ?? defaultGrade)
  function modify(d: Partial<Budget>) {
    stop()
    mark(true)
    setDraft({ ...draft, ...d })
  }
  const counts = installed?.counts,
    b = installed?.budget
  const valid = checkBudget(draft)
  const actualSets = [member.set1, member.set2, member.planar]
  const customSet = actualSets.some((s, j) => s !== plan.sets[j])
  const crafts =
    installed?.pieces.reduce((n, p) => n + p.spend.crafts.reduce((x, y) => x + y, 0), 0) ?? 0
  return (
    <section className="relic-fit" aria-label="遗器期望配装">
      <div className="relic-head">
        <Gem size={16} />
        <strong>默认配装</strong>
        <span>{fit ? gradeLabel(fit.grade) : '手填属性'}</span>
        <button type="button" className="link" onClick={reset}>
          恢复推荐配装
        </button>
      </div>
      <RoleSelect
        id={member.id}
        selected={member.relicRole}
        grade={fit?.profileGrade ?? fit?.grade}
        disabled={busy || needs}
        select={(key) => {
          if (fit?.grade === '自定义') select('自定义', false, key)
          else {
            stop()
            review('切换配装定位', member, changeRole(member, key), apply, 'role')
          }
        }}
      />
      {rolePlans[member.id].length > 1 && (
        <p>切换定位将换用该路线的遗器和评分，保留当前档位及已固定的光锥。</p>
      )}
      <div className="relic-grades" role="group" aria-label="遗器档位">
        {grades.map((g, j) => (
          <button
            key={g}
            type="button"
            title={
              gradeLabel(g) +
              ' · ' +
              (member.eidolonPinned ? '固定 ' : '默认 ') +
              'E' +
              (member.eidolonPinned ? (member.eidolon ?? 0) : gradeStars(member.id, g))
            }
            aria-label={'遗器档位 · ' + g}
            aria-pressed={fit?.grade === g}
            onClick={() => select(g)}
          >
            {gradeLabel(g)}
            <small>{budgets[j] ? fmt(budgets[j]) + ' 件' : '满档'}</small>
          </button>
        ))}
      </div>
      <ConeFit member={member} apply={(v) => apply(recordMember(member, v, ['cone']))} />
      <div className="relic-sets">
        {customSet ? '推荐 · ' : ''}
        <RelicSetNames ids={plan.sets} />{' '}
        <a href={plan.source} target="_blank" rel="noreferrer">
          配装参考 <ExternalLink size={12} />
        </a>
      </div>
      <p>
        {plan.note}
        {customSet ? ' 当前套装自选，换档会保留已选套装。' : ''}
      </p>
      <div className="relic-main">
        {mains.map((k, j) => (
          <label key={j}>
            <span className="legacy-caption">
              <StatIcon name={k === 'bonus' ? element : k} size={15} />
              {slots[j + 2]}
            </span>
            <select
              aria-label={'遗器主属性 · ' + slots[j + 2]}
              value={k}
              onChange={(e) => {
                stop()
                touch(true)
                const v: Mains = [...mains]
                v[j] = e.target.value as MainKey
                setMains(v)
              }}
            >
              {(Object.keys(mainChances[j + 2]) as MainKey[]).map((key) => (
                <option key={key} value={key}>
                  {label(key, element)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div className="relic-metrics">
        <span>
          <StatIcon name="spd" size={15} />
          速度 <b title={String(unit.spd)}>{stat(unit.spd)}</b>
        </span>
        <span>
          <StatIcon name="crit" size={15} />
          双暴{' '}
          <b>
            {stat(unit.crit)}% / {stat(unit.cd)}%
          </b>
        </span>
        <span>
          <StatIcon name="break" size={15} />
          击破 <b>{stat(unit.break ?? 0)}%</b>
        </span>
        <span>
          <StatIcon name="err" size={15} />
          回能 <b>{stat(unit.err)}%</b>
        </span>
      </div>
      <SpeedConversion id={member.id} speed={initialSpeed} />
      {fit && installed && (
        <div className="relic-total">
          {b && counts ? (
            <>
              <div className="relic-resources">
                <b>
                  隧洞 {fmt(counts[0])} · 位面 {fmt(counts[1])}
                </b>
                <span>
                  自塑 {b.resin}　骰子 {b.dice}　密钥 {b.keys}
                </span>
              </div>
              <div className="relic-share" aria-hidden="true">
                <i style={{ width: (counts[0] / b.total) * 100 + '%' }} />
              </div>
              <p>
                共 {fmt(b.total)} 件目标套装，另定向 {crafts} 件。主属性集齐概率{' '}
                {chance(Math.min(installed.complete, 1 - Number.EPSILON))}。
              </p>
            </>
          ) : (
            <p>每件 4 条初始副属性，5 次强化，全部取最高档。按输出形态给暴击率留余量。</p>
          )}
        </div>
      )}
      <details className="relic-options">
        <summary>{dirty ? '自定义预算 · 待计算' : '自定义预算与道具'}</summary>
        <div className="relic-inputs">
          {(
            [
              ['total', '目标套装总件数', minBudget, maxBudget],
              ['resin', '自塑尘脂', 0, 200],
              ['dice', '变量骰子', 0, 60],
              ['keys', '干涉密钥', 0, 60],
            ] as const
          ).map(([k, name, min, max]) => (
            <label key={k}>
              {name}
              <Num
                value={draft[k]}
                min={min}
                max={max}
                step={1}
                label={name}
                onChange={(n) => modify({ [k]: n })}
              />
            </label>
          ))}
        </div>
        <label className="relic-lock">
          <input
            type="checkbox"
            checked={draft.outer != null}
            onChange={(e) =>
              modify({
                outer: e.target.checked
                  ? poolCounts(mains, {
                      ...draft,
                      keys: Math.min(draft.keys, draft.dice),
                      outer: undefined,
                    })[0]
                  : undefined,
              })
            }
          />
          手动分配两个副本
        </label>
        {draft.outer != null && (
          <div className="relic-preview">
            <label>
              隧洞件数
              <Num
                label="隧洞件数"
                value={draft.outer}
                min={4}
                max={draft.total - 2}
                step={1}
                onChange={(n) => modify({ outer: n })}
              />
            </label>
            <span>位面 {fmt(draft.total - draft.outer)} 件</span>
          </div>
        )}
        <p>
          总数含不合适的主属性。隧洞内四部位等概率，位面内球绳各半。定向每件另需 100
          遗器残骸，默认备足。密钥要配合骰子使用。
        </p>
        {!valid && <p className="relic-error">密钥不得多于骰子，隧洞至少 4 件，位面至少 2 件。</p>}
        {!dirty && !busy && (
          <button className="link" type="button" onClick={() => select('自定义')}>
            应用自定义预算 <ArrowRight size={13} />
          </button>
        )}
      </details>
      {(busy || needs) && (
        <div className="relic-pending" role="status">
          <div>{busy ? '正在计算属性分布…' : '主属性或预算已更改，下方仍为原值。'}</div>
          <div className="row">
            <button type="button" className="link" onClick={discard}>
              {busy ? '取消计算' : '撤销改动'}
            </button>
            {!busy && (
              <button
                disabled={!valid && dirty}
                type="button"
                className="primary"
                onClick={() => select(pending, false)}
              >
                计算并填入
              </button>
            )}
          </div>
        </div>
      )}
      {error && <p className="relic-error">{error}</p>}
      {installed && (
        <details className="relic-breakdown">
          <summary>
            六件明细 · {fit?.grade === '作弊' ? '满档副属性' : '主属性概率与副属性期望'}
          </summary>
          <p>
            {b
              ? '在六件主属性集齐的条件下，每部位保留评分最高的一件。同分按原概率取平均。任一实物只有四种副属性，均值可以包含更多种。'
              : '每件下方只列实际选中的四种副属性。'}
          </p>
          <div className="relic-pieces">
            {installed.pieces.map((r, i) => {
              const s = r.spend
              return (
                <section key={i} className="relic-piece">
                  <div>
                    <b>
                      <StatIcon name={r.main === 'bonus' ? element : r.main} size={15} />
                      {slots[i]} · {label(r.main, element)}
                    </b>
                    <strong title={String(r.value)}>
                      {stat(r.value)}
                      {pct(r.main)}
                    </strong>
                  </div>
                  {b && (
                    <small>
                      主属性 {chance(r.chance)}　自然合格约 {stat(r.expected)} 件
                    </small>
                  )}
                  {s.crafts.map(
                    (n, k) =>
                      n > 0 && (
                        <p key={k}>
                          定向 {n} 件 ·{' '}
                          {k
                            ? chosenSubs(plan.weights, r.main, k)
                                .map((key) => label(key, element))
                                .join('、')
                            : '仅主属性'}
                        </p>
                      ),
                  )}
                  {!!s.dice && (
                    <p>
                      重掷 {s.dice} 次，含 {s.keys} 次密钥屏蔽
                    </p>
                  )}
                  <dl>
                    {subKeys
                      .filter((k) => !!r.subs[k])
                      .sort((a, b) => (plan.weights[b] ?? 0) - (plan.weights[a] ?? 0))
                      .map((k) => (
                        <div key={k} className={(plan.weights[k] ?? 0) > 0 ? 'useful' : ''}>
                          <dt>
                            <StatIcon name={k} size={13} />
                            {statNames[k]}
                            {['hpPct', 'atkPct', 'defPct'].includes(k) ? '%' : ''}
                          </dt>
                          <dd title={String(r.subs[k])}>
                            {stat(r.subs[k]!)}
                            {pct(k)}
                          </dd>
                        </div>
                      ))}
                  </dl>
                </section>
              )
            })}
          </div>
          <p>
            绿色为优先属性。换档改变整件评分的期望，个别属性可能下降。界面数值按显示精度舍入，配速使用保留的小数。
          </p>
        </details>
      )}
      {!installed && <p>当前保留手填合计。选择档位会按上面的主属性覆盖合计。</p>}
      <details className="relic-notes">
        <summary>评分与计算依据</summary>
        <p>
          每条满档的相对分值按本角色的常用定位设置。
          {subKeys
            .filter((k) => !!plan.weights[k])
            .sort((a, b) => plan.weights[b]! - plan.weights[a]!)
            .map((k) => statNames[k] + ' ' + plan.weights[k])
            .join('、')}
          。未列项按零分处理。
        </p>
        <p>
          以单件的完整分数分布直接计算最优值。分配兼顾四比二和主属性稀缺度。自塑按每个尘脂预计提升的分数逐件安排，定主、加一副、加两副各花
          1、2、5 个。骰子优先给合格件少、有定向的部位，原件和重掷结果择优保留。
        </p>
        <p>
          采用社区估计，五星初始四条按 20%，强化在四条内等概率。
          <a
            href="https://github.com/OneBST/GGanalysis/blob/main/GGanalysis/games/honkai_star_rail/relic_data.py"
            target="_blank"
            rel="noreferrer"
          >
            概率表
          </a>{' '}
          ·{' '}
          <a
            href="https://www.hsrzone.com/relics/hsr-self-modeling-resin-guide/"
            target="_blank"
            rel="noreferrer"
          >
            定向合成
          </a>
        </p>
      </details>
    </section>
  )
}
