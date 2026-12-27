import { recordMember, recordMains } from './manualChanges'
import type { GearSwitch } from './ProtectSwitch'
import { useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, Pin, Search, Settings2, Star } from 'lucide-react'
import { type Member, character, cones, resolve } from '../engine/model'
import {
  gearChoices,
  gearName,
  itemName,
  availableGear,
  sameGear,
  worn,
  applyGear,
  gradeBase,
  chooseStars,
  toggleStarPin,
  type GearChoice,
  type GearKind,
} from '../engine/gearChoices'
import { alignStars, gradeLabel, gradeStars } from '../engine/gradeStars'
import { conesFor, withGradeCone } from '../engine/conePlans'
import { rolePlans, planFor } from '../engine/relicPlans'
import {
  changeRole,
  changeEquipment,
  equipRecommended,
  relicKit,
  defaultGrade,
  budgetOf,
  isRecommended,
  type Mains,
} from '../engine/relics'
import {
  grades,
  budgets,
  statNames,
  mainChances,
  mainStats,
  subKeys,
  slots,
  type BudgetGrade,
  type Packed,
  type MainKey,
} from '../engine/relicTypes'
import { exRanks } from '../engine/exRank'
import { EidolonEffects } from './Eidolons'
import { RelicBoard } from './RelicBoard'
import { loadoutNotes } from '../engine/loadout'
import { Modal, stat, fmt } from './common'
import { Avatar, ConeIcon, SetIcon, StatIcon, Hint, PathIcon, Traits } from './Symbols'
import './gear-panel.css'

type Props = {
  review: GearSwitch
  member: Member
  change: (member: Member) => void
  openAdvanced: () => void
}
type Tab = GearKind
type Adjustment = { base: Member; grade: BudgetGrade; mains: Mains }
const sections = { cone: '光锥', cavern: '隧洞遗器', planar: '位面饰品' }
const stats = {
  hp: '生命',
  atk: '攻击',
  def: '防御',
  spd: '速度',
  crit: '暴击率',
  cd: '暴击伤害',
  err: '充能效率',
  break: '击破特攻',
  ehr: '效果命中',
  res: '效果抵抗',
  heal: '治疗量',
  bonus: '增伤',
  elation: '欢愉度',
}
const itemMap = new Map(cones.map((c) => [c.id, c]))
const allPaths = [...new Set(cones.map((c) => c.path))]
const unit = (k: string) => (['atk', 'hp', 'def', 'spd'].includes(k) ? '' : '%')
const mainName = (k: MainKey, element: string) =>
  k === 'bonus'
    ? element + '属性增伤'
    : k === 'err'
      ? '充能效率'
      : statNames[k] + (k.endsWith('Pct') ? '%' : '')
function Attributes({ member: m, full = false }: { member: Member; full?: boolean }) {
  const u = resolve(m)
  // 窄屏保留速度和三项定位重点。治疗、命中、击破或防御角色无需固定展示双暴。
  const plan = planFor(m.id, m.relicRole, m.relicFit?.profileGrade ?? m.relicFit?.grade)
  const weight = plan.weights
  const priorities = new Set<string>(['spd'])
  if (['1506', '1511', '1502', '1513'].includes(m.id)) priorities.add('elation')
  if (plan.mains[0] === 'heal') priorities.add('heal')
  if (plan.mains[3] === 'err' && (weight.crit ?? 0) < 4) priorities.add('err')
  for (const k of subKeys.filter((k) => weight[k]).sort((a, b) => weight[b]! - weight[a]!)) {
    if (priorities.size === 4) break
    priorities.add(k.replace('Pct', ''))
  }
  const rows = (Object.keys(stats) as Array<keyof typeof stats>).filter(
    (k) => k !== 'elation' || u.c.path === '欢愉' || !!u.elation,
  )
  return (
    <dl className={'gp-stats' + (full ? ' gp-stats-full' : '')} aria-label="属性面板">
      {rows.map((k) => (
        <div
          key={k}
          data-stat={k}
          data-priority={priorities.has(k) || undefined}
          title={stats[k] + ' ' + (u[k] ?? 0) + unit(k)}
        >
          <dt>
            <StatIcon name={k === 'bonus' ? u.c.element : k} />
            {stats[k]}
          </dt>
          <dd>
            {stat(u[k] ?? 0)}
            {unit(k)}
          </dd>
        </div>
      ))}
    </dl>
  )
}
function ItemArt({ kind, item: x, size = 40 }: { kind: GearKind; item: GearChoice; size?: number }) {
  if (kind === 'cone') return <ConeIcon id={x.id} size={size} />
  return x.other !== undefined && x.id !== x.other ? (
    <span className="gp-dual" style={{ width: size, height: size }}>
      <SetIcon id={x.id} size={size * 0.73} />
      <SetIcon id={x.other} size={size * 0.73} />
    </span>
  ) : (
    <SetIcon id={x.id} size={size} />
  )
}
function ItemInfo({ item: x }: { item: GearChoice }) {
  const cone = itemMap.get(x.id)
  return (
    <Hint title={gearName(x)}>
      {cone && (
        <p>
          <PathIcon name={cone.path} /> {cone.path} · {cone.rarity} 星 · 80 级
        </p>
      )}
      {cone && (
        <p>
          <StatIcon name="hp" /> 生命 {stat(cone.hp)}　<StatIcon name="atk" /> 攻击 {stat(cone.atk)}　
          <StatIcon name="def" /> 防御 {stat(cone.def)}
        </p>
      )}
      {[...new Set([x.id, x.other])].filter(Boolean).map((id) => (
        <p key={id}>
          <b>{itemName(id!)}</b>　{loadoutNotes[id!] ?? '当前只计入基础属性。'}
        </p>
      ))}
      {x.other !== undefined && x.other !== x.id && <p>每套仅启用两件效果。</p>}
    </Hint>
  )
}
function Option({
  item: x,
  kind,
  selected,
  pick,
  order,
}: {
  item: GearChoice
  kind: GearKind
  selected: boolean
  pick: () => void
  order?: number
}) {
  const c = itemMap.get(x.id)
  const pcs = x.other !== undefined && x.other !== x.id ? '2 + 2' : kind === 'cavern' ? '4 件' : '2 件'
  return (
    <div className={'gp-option' + (selected ? ' is-on' : '')}>
      <button
        type="button"
        onClick={pick}
        aria-pressed={selected}
        aria-label={'选择' + sections[kind] + ' · ' + gearName(x)}
      >
        {order !== undefined && <span className="gp-order">{String(order + 1).padStart(2, '0')}</span>}
        <ItemArt item={x} kind={kind} size={order === undefined ? 34 : 43} />
        <span className="gp-line">
          <b>{gearName(x)}</b>
          <small>
            {c ? (
              <>
                <PathIcon name={c.path} size={15} />
                {order !== undefined && (
                  <>
                    <Star size={11} fill="currentColor" />
                    {c.rarity} ·{' '}
                  </>
                )}
              </>
            ) : order === undefined ? null : (
              pcs + ' · '
            )}
            {x.reason}
          </small>
        </span>
        {selected ? <Check size={17} strokeWidth={2.8} /> : null}
      </button>
      <ItemInfo item={x} />
    </div>
  )
}

function Inventory({
  member: m,
  kind,
  close,
  choose,
}: {
  member: Member
  kind: GearKind
  close: () => void
  choose: (x: GearChoice) => void
}) {
  const [query, search] = useState('')
  const [path, filter] = useState('')
  const [piece, slot] = useState(0)
  const choices = availableGear(m, kind, query, path)
  const current = worn(m, kind)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [query, path, piece])
  const combined = (x: GearChoice) =>
    kind !== 'cavern'
      ? x
      : piece === 1
        ? { ...x, other: m.set2 }
        : piece === 2
          ? { ...x, id: m.set1, other: x.id }
          : { ...x, other: x.id }
  return (
    <Modal title={'全部' + sections[kind]} close={close} wide>
      <div className="gp-inventory">
        {kind === 'cavern' && (
          <div className="gp-choices" role="group" aria-label="更换范围">
            {['整套 4 件', '第一组 2 件', '第二组 2 件'].map((key, i) => (
              <button type="button" key={i} aria-pressed={piece === i} onClick={() => slot(i)}>
                {key}
              </button>
            ))}
          </div>
        )}
        <div className="gp-filter">
          <label>
            <Search size={16} />
            <input
              autoFocus
              type="search"
              value={query}
              aria-label={'搜索' + sections[kind]}
              placeholder={'搜索' + sections[kind]}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          {kind === 'cone' && (
            <select aria-label="命途筛选" value={path} onChange={(e) => filter(e.target.value)}>
              <option value="">全部命途</option>
              {allPaths.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          )}
        </div>
        <div className="gp-between">
          <small>
            {choices.length} 项 ·{' '}
            {kind === 'cavern' && piece
              ? '保留 ' + itemName(piece === 1 ? m.set2 : m.set1)
              : '当前 ' + gearName(current)}
          </small>
          <button
            className="gp-link"
            type="button"
            onClick={() => choose(combined({ id: '', reason: '' }))}
          >
            卸下
          </button>
        </div>
        <div className="gp-list" ref={list}>
          {choices.map((x) => (
            <Option
              key={x.id}
              kind={kind}
              item={x}
              selected={
                piece ? x.id === (piece === 1 ? m.set1 : m.set2) : sameGear(combined(x), current)
              }
              pick={() => choose(combined(x))}
            />
          ))}
          {!choices.length && <p>没有找到匹配的{sections[kind]}。</p>}
        </div>
      </div>
    </Modal>
  )
}

function EditMains({
  draft,
  apply,
  close,
}: {
  draft: Adjustment
  apply: (m: Member) => void
  close: () => void
}) {
  const { base, grade } = draft
  const [mains, set] = useState<Mains>(draft.mains)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const current = useRef<Worker | null>(null)
  const plan = planFor(base.id, base.relicRole, grade)
  const budget = budgetOf(grade, base.relicFit?.budget)
  const manual = !isRecommended(base.id, mains, base.relicRole, grade)
  useEffect(
    () => () => {
      current.current?.terminate()
      current.current = null
    },
    [],
  )
  function done(data?: Packed) {
    const m = relicKit(base, grade, mains, grade === '自定义' ? budget : undefined, data).member
    if (manual) m.relicFit!.manualMains = true
    apply(m)
  }
  function stop() {
    current.current?.terminate()
    current.current = null
    wait(false)
  }
  function calculate() {
    if (busy) return
    if ((!manual && grade !== '自定义') || !budget) {
      done()
      return
    }
    wait(true)
    fail('')
    try {
      const worker = (current.current = new Worker(new URL('./relicWorker.ts', import.meta.url), {
        type: 'module',
      }))
      worker.onmessage = (e: MessageEvent<{ value?: Packed; error?: string }>) => {
        if (worker !== current.current) return
        stop()
        if (e.data.value) done(e.data.value)
        else fail(e.data.error ?? '未完成计算，可重试。')
      }
      worker.onerror = () => {
        if (worker === current.current) {
          stop()
          fail('计算失败，请重试或选择默认主属性。')
        }
      }
      worker.postMessage({ mains, weights: plan.weights, budget })
    } catch {
      stop()
      fail('当前浏览器无法启用配装计算。')
    }
  }
  return (
    <Modal title="调整主属性" close={close}>
      <div className="gp-mains-dialog">
        <div className="gp-between">
          <b>
            {plan.title} · {gradeLabel(grade)}
          </b>
          <button className="gp-link" type="button" disabled={busy} onClick={() => set(plan.mains)}>
            恢复推荐
          </button>
        </div>
        {mains.map((k, i) => (
          <label key={i}>
            {slots[i + 2]}
            <StatIcon name={k === 'bonus' ? character(base.id).element : k} />
            <select
              disabled={busy}
              value={k}
              aria-label={'主属性 · ' + slots[i + 2]}
              onChange={(e) => {
                const values: Mains = [...mains]
                values[i] = e.target.value as MainKey
                set(values)
              }}
            >
              {(Object.keys(mainChances[i + 2]) as MainKey[]).map((v) => (
                <option key={v} value={v}>
                  {mainName(v, character(base.id).element)}　{stat(mainStats[v])}
                  {unit(v)}
                </option>
              ))}
            </select>
          </label>
        ))}
        <p>头部固定生命，手部固定攻击。应用后按所选档位重新计算副属性。</p>
        {error && <p role="alert">{error}</p>}
        <div className="gp-between">
          <button type="button" className="gp-link" onClick={close}>
            取消
          </button>
          <button type="button" className="gp-apply" disabled={busy} onClick={calculate}>
            {busy ? '计算中…' : '计算并应用'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

function Details({ member: m, openAdvanced }: { member: Member; openAdvanced: () => void }) {
  const grade = m.relicFit?.grade
  const plan = planFor(m.id, m.relicRole, m.relicFit?.profileGrade ?? grade)
  const who = character(m.id)
  const roles = rolePlans[m.id]
  const w = plan.weights
  return (
    <>
      <div className="gp-person">
        <Avatar id={m.id} size={51} />
        <div>
          <b>{who.name}</b>
          <Traits id={m.id} />
        </div>
        <button className="gp-link" type="button" onClick={openAdvanced}>
          <Settings2 size={15} /> 高级编辑
        </button>
      </div>
      <div className="gp-between gp-attribute-title">
        <strong>{m.mode === 'gear' ? '装备面板' : '手填面板'}</strong>
        <Hint title="完整属性与评分">
          <Attributes member={m} full />
          <b>{roles.length > 1 ? plan.title : '副属性评分'}</b>
          <p>{plan.note}</p>
          <div className="gp-weights">
            {subKeys
              .filter((k) => w[k])
              .sort((a, b) => w[b]! - w[a]!)
              .map((k) => (
                <span key={k}>
                  <StatIcon name={k} />
                  {statNames[k]}
                  {k.endsWith('Pct') ? '%' : ''} <b>{w[k]}</b>
                </span>
              ))}
          </div>
          <a href={plan.source} target="_blank" rel="noreferrer">
            参考资料 ↗
          </a>
        </Hint>
      </div>
      <Attributes member={m} />
    </>
  )
}
function Body({ member: m, change, openAdvanced, review }: Props) {
  const [tab, select] = useState<Tab>('cone')
  const [inventory, show] = useState<GearKind | null>(null)
  const [edit, adjust] = useState<Adjustment | null>(null)
  const grade = m.relicFit?.grade
  const plan = planFor(m.id, m.relicRole, m.relicFit?.profileGrade ?? grade)
  const roles = rolePlans[m.id]
  const who = character(m.id)
  const ex = exRanks[m.id]
  const rank = m.eidolon ?? 0
  const current = worn(m, tab)
  const list = gearChoices(m, tab)
  const inactive = m.cone && itemMap.get(m.cone)?.path !== who.path
  const inList = current && list.some((x) => sameGear(x, current))
  function choose(kind: GearKind, x: GearChoice) {
    const next = applyGear(m, kind, x)
    change(recordMember(m, next, kind === 'cavern' ? ['set1', 'set2'] : [kind]))
    show(null)
  }
  function setRole(key: string) {
    if (key === plan.key) return
    if (grade === '自定义') {
      const target = planFor(m.id, key, grade),
        [set1, set2, planar] = target.sets
      adjust({
        base: { ...m, relicRole: key === 'main' ? undefined : key, set1, set2, planar },
        grade,
        mains: target.mains,
      })
    } else review('切换配装定位', m, changeRole(m, key), change, 'role')
  }
  return (
    <section className="gp-root" aria-label="角色配装">
      <div className="gp-person-panel gp-card">
        <Details member={m} openAdvanced={openAdvanced} />
      </div>
      <div className="gp-controls gp-stars gp-card">
        <div className="gp-labeled">
          <span>
            星魂{' '}
            <Hint title={who.name + ' · 星魂'}>
              <p>
                手选 E0 至 E6
                后自动固定。解除固定会恢复当前档位的默认星魂，手填和自定义预算保留原值。奇缘星魂独立选择。
              </p>
            </Hint>
          </span>
          <div className="gp-star-row">
            <div className="gp-choices" role="group" aria-label="星魂等级">
              {Array.from({ length: 7 }, (_, i) => (
                <button
                  type="button"
                  key={i}
                  aria-pressed={rank === i}
                  onClick={() => change(recordMember(m, chooseStars(m, i), ['eidolon']))}
                >
                  E{i}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="gp-pin gp-star-pin"
              aria-label="固定星魂"
              title={m.eidolonPinned ? '解除固定星魂' : '固定星魂，换档保留'}
              aria-pressed={!!m.eidolonPinned}
              onClick={() => change(recordMember(m, toggleStarPin(m), ['eidolon']))}
            >
              <Pin size={15} fill={m.eidolonPinned ? 'currentColor' : 'none'} />
            </button>
            {ex && (
              <div className="gp-extra">
                <button
                  type="button"
                  aria-pressed={!!m.exRank}
                  aria-label="启用奇缘星魂"
                  onClick={() =>
                    change(recordMember(m, { ...m, exRank: !m.exRank || undefined }, ['exRank']))
                  }
                >
                  {m.exRank && <Check size={13} />}奇缘
                </button>
              </div>
            )}
          </div>
        </div>
        <EidolonEffects id={m.id} level={rank} compact />
        {ex && (
          <section className="gp-extra-effect" aria-label="奇缘星魂说明">
            <strong>奇缘 · {ex.title}</strong>
            <small>{m.exRank ? '已启用' : '未启用'}</small>
            <p>{ex.effect}</p>
            <a href={ex.source} target="_blank" rel="noreferrer">
              资料 ↗
            </a>
          </section>
        )}
      </div>
      <div className="gp-controls gp-tier gp-card">
        {m.mode === 'gear' ? (
          <>
            <div className="gp-labeled">
              <span>
                方案{' '}
                <Hint title={plan.title}>
                  <p>{plan.note}</p>
                  {plan.basis && (
                    <p>
                      依据 · {plan.basis}　
                      <a href={plan.source} target="_blank" rel="noreferrer">
                        查看资料 ↗
                      </a>
                    </p>
                  )}
                  <p>
                    同一定位可以有几套配装。切换时按原预算更新套装、主属性和词条评分，保留已固定的光锥与叠影。
                  </p>
                </Hint>
              </span>
              {roles.length === 1 ? (
                <b>{plan.title}</b>
              ) : (
                <div className="gp-choices gp-plan-choices" role="group" aria-label="配装定位">
                  {roles.map((p) => (
                    <button
                      type="button"
                      key={p.key}
                      aria-pressed={p.key === plan.key}
                      onClick={() => setRole(p.key)}
                    >
                      {p.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="gp-labeled">
              <span>
                档位{' '}
                <Hint title="配装档位">
                  <p>
                    基础、中配、高配、顶配分别对应 {budgets.map((x) => fmt(x)).join('、')}{' '}
                    件目标遗器，另投入 2、6、20、60 个自塑尘脂，按整套预算计算期望。作弊档使用满档词条。
                  </p>
                  <p>
                    档名下方是切换后采用的星魂。切换档位会更新未固定的星魂、光锥与叠影，保留当前套装。高级编辑可设置自定义预算。
                  </p>
                </Hint>
              </span>
              <div className="gp-choices" role="group" aria-label="配装档位">
                {grades.map((g) => (
                  <button
                    type="button"
                    key={g}
                    title={
                      gradeLabel(g) +
                      ' · ' +
                      (m.eidolonPinned ? '固定 ' : '默认 ') +
                      'E' +
                      (m.eidolonPinned ? rank : gradeStars(m.id, g))
                    }
                    aria-label={'配装档位 · ' + g}
                    aria-pressed={grade === g}
                    onClick={() => {
                      if (grade === g && (m.eidolonPinned || rank === gradeStars(m.id, g))) return
                      if (m.relicFit?.manualMains)
                        adjust({
                          base: withGradeCone(alignStars(m, g), g),
                          grade: g,
                          mains: m.relicFit.mains,
                        })
                      else review('切换配装档位', m, gradeBase(m, g), change, 'grade')
                    }}
                  >
                    {gradeLabel(g)}
                    <small>E{m.eidolonPinned ? rank : gradeStars(m.id, g)}</small>
                  </button>
                ))}
              </div>
            </div>
            {(!grade || grade === '自定义') && (
              <small>
                {grade === '自定义' ? '已使用自定义预算' : '当前为手填遗器合计'} ·
                选择档位会替换当前数值。
              </small>
            )}
          </>
        ) : (
          <div className="gp-manual">
            <p>手填面板只记录最终属性，无法单独拆出遗器属性。切换后会用默认中配方案替换当前数值。</p>
            <button
              type="button"
              className="gp-apply"
              onClick={() => review('使用推荐装备', m, equipRecommended(m), change)}
            >
              使用推荐装备
            </button>
          </div>
        )}
      </div>
      {m.mode === 'gear' && (
        <>
          <RelicBoard
            member={m}
            open={() =>
              adjust({
                base: m,
                grade: grade ?? defaultGrade,
                mains: m.relicFit?.mains ?? plan.mains,
              })
            }
          />
          <div className="gp-picker gp-card">
            <div className="gp-tabs" role="group" aria-label="装备类型">
              {(Object.keys(sections) as Tab[]).map((t) => {
                const item = worn(m, t)
                return (
                  <button
                    type="button"
                    key={t}
                    aria-label={sections[t]}
                    aria-pressed={tab === t}
                    onClick={() => select(t)}
                  >
                    <ItemArt item={item} kind={t} size={27} />
                    <span>{sections[t]}</span>
                  </button>
                )
              })}
            </div>

            <div className="gp-between">
              <span className="gp-inline">
                <b>推荐{sections[tab]}</b>
                <Hint title={'推荐' + sections[tab]}>
                  <p>{tab === 'cone' ? conesFor(m.id, m.relicRole).note : plan.note}</p>
                  <p>
                    {tab === 'cone'
                      ? '按当前定位的高、中、低配依次列出，其他定位的候选列在后面。固定后切换档位或定位会保留当前光锥与叠影。'
                      : '首选使用当前定位的配置。备选按触发条件和使用场景排列。更换套装保留主属性与当前预算。'}
                  </p>
                  <a
                    href={tab === 'cone' ? conesFor(m.id, m.relicRole).source : plan.source}
                    target="_blank"
                    rel="noreferrer"
                  >
                    参考资料 ↗
                  </a>
                </Hint>
              </span>
              <button
                type="button"
                className="gp-link"
                aria-label={'全部' + sections[tab]}
                onClick={() => show(tab)}
              >
                全部 <ChevronRight size={14} />
              </button>
            </div>
            {current && !inList && (
              <div className="gp-custom">
                <ItemArt kind={tab} item={current} size={28} />
                <span>{gearName(current)} · 当前自选</span>
                {(current.id || current.other) && <ItemInfo item={current} />}
              </div>
            )}
            {tab === 'cone' && (
              <>
                <div className="gp-rank">
                  <span>叠影</span>
                  <div className="gp-choices" role="group" aria-label="叠影等级">
                    {[1, 2, 3, 4, 5].map((r) => (
                      <button
                        type="button"
                        key={r}
                        disabled={!m.cone}
                        aria-pressed={m.rank === r}
                        aria-label={'叠影 ' + r}
                        onClick={() =>
                          change(recordMember(m, changeEquipment(m, { rank: r }), ['cone']))
                        }
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="gp-pin"
                    aria-pressed={!!m.conePinned}
                    aria-label="固定光锥"
                    onClick={() =>
                      change(
                        recordMember(m, { ...m, conePinned: !m.conePinned || undefined }, ['cone']),
                      )
                    }
                  >
                    <Pin size={14} />
                    {m.conePinned ? '已固定' : '固定光锥'}
                  </button>
                </div>
                {inactive && <small className="gp-warning">命途不符，只计入基础属性。</small>}
              </>
            )}
            <div className="gp-recs">
              {list.map((x, i) => (
                <Option
                  key={x.id + '-' + x.other}
                  item={x}
                  kind={tab}
                  order={i}
                  selected={sameGear(current!, x)}
                  pick={() => choose(tab, x)}
                />
              ))}
            </div>
          </div>
        </>
      )}
      {inventory && (
        <Inventory
          member={m}
          kind={inventory}
          close={() => show(null)}
          choose={(x) => choose(inventory, x)}
        />
      )}
      {edit && (
        <EditMains
          draft={edit}
          close={() => adjust(null)}
          apply={(next) => {
            const finish = (value: Member) => {
              adjust(null)
              change(value)
            }
            if (m.relicRole !== next.relicRole || m.relicFit?.grade !== next.relicFit?.grade)
              review(
                m.relicRole !== next.relicRole ? '切换配装定位' : '切换配装档位',
                m,
                next,
                finish,
                m.relicRole !== next.relicRole ? 'role' : 'grade',
              )
            else finish(recordMains(next))
          }}
        />
      )}
    </section>
  )
}
// 队员切换后销毁旧草稿及其计算线程，禁止旧结果写回新队员。
export function GearPanel(props: Props) {
  return <Body key={props.member.id} {...props} />
}
