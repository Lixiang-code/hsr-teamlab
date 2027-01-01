import { memberCode } from './investment'
import { recordMember } from './manualChanges'
import type { GearSwitch } from './ProtectSwitch'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronRight, Pin, Search, Settings2, Star } from 'lucide-react'
import { type Member, character, cones, displayEffects, elements, resolve } from '../engine/model'
import {
  gearChoices,
  gearName,
  itemName,
  availableGear,
  sameGear,
  worn,
  applyGear,
  chooseStars,
  toggleStarPin,
  type GearChoice,
  type GearKind,
} from '../engine/gearChoices'
import { buildGrade, gradeLabel, gradeStars } from '../engine/gradeStars'
import { singleCopy } from '../engine/coneTypes'
import { conesFor } from '../engine/conePlans'
import { rolePlans, planFor } from '../engine/relicPlans'
import { changeRole, changeEquipment, equipRecommended } from '../engine/relics'
import { grades, budgets, statNames, subKeys } from '../engine/relicTypes'
import { exRanks } from '../engine/exRank'
import { EidolonEffects, formatInlinePercent, SkillEditor } from './Eidolons'
import { useRelicEditor } from './useRelicEditor'
import { GearValue } from './GearValue'
import { gearFocus } from './gearFocus'
import { RelicBoard } from './RelicBoard'
import { loadoutNotes } from '../engine/loadout'
import { Modal, stat, fmt } from './common'
import { Avatar, ConeIcon, SetIcon, StatIcon, Hint, PathIcon, Traits } from './Symbols'
import './gear-panel.css'
import './cone-ranks.css'
import './gear-preview.css'

type Props = {
  review: GearSwitch
  member: Member
  change: (member: Member) => void
  openAdvanced: () => void
}
type Tab = GearKind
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
// 队伍卡片与配装面板共用方案档位、词条映射和单位。手填面板也保留当前定位的重点。
export function panelAttributes(m: Member) {
  const u = resolve(m)
  const plan = planFor(m.id, m.relicRole, m.relicFit?.profileGrade ?? m.relicFit?.grade)
  const focus = gearFocus(plan)
  const rows = (Object.keys(stats) as Array<keyof typeof stats>)
    .filter((k) => k !== 'elation' || u.c.path === '欢愉' || !!u.elation)
    .map((key) => ({
      key,
      label: stats[key],
      icon: key === 'bonus' ? u.c.element : key,
      value: u[key] ?? 0,
      unit: unit(key),
      emphasis: focus.attrs(key, true),
    }))
  return { u, plan, focus, rows }
}
function Attributes({ member: m, full = false }: { member: Member; full?: boolean }) {
  const { u, plan, focus, rows } = useMemo(() => panelAttributes(m), [m])
  // 窄屏优先给方案重点留位，余位依次展示配速、欢愉度和次要词条。
  const priorities = new Set([...focus.high].map((k) => k.replace('Pct', '')))
  const extra = [
    'spd',
    ...(u.c.path === '欢愉' && u.elation ? ['elation'] : []),
    ...subKeys.filter((k) => plan.weights[k]).sort((a, b) => focus.order(b) - focus.order(a)),
  ]
  for (const k of extra) {
    if (priorities.size >= 4) break
    priorities.add(k.replace('Pct', ''))
  }
  return (
    <dl className={'gp-stats' + (full ? ' gp-stats-full' : '')} aria-label="属性面板">
      {rows.map(({ key: k, label, icon, value, unit, emphasis }) => (
        <div
          key={k}
          data-stat={k}
          data-priority={priorities.has(k) || undefined}
          {...emphasis}
          data-path-stat={k === 'elation' && u.elation && u.c.path === '欢愉' ? true : undefined}
          title={label + ' ' + value + unit}
        >
          <dt>
            <StatIcon name={icon} />
            {label}
          </dt>
          <GearValue value={value} title={String(value)}>
            {stat(value)}
            {unit}
          </GearValue>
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
  return (
    <Hint title={gearName(x)}>
      <ItemEffects item={x} />
    </Hint>
  )
}
function ItemEffects({ item: x }: { item: GearChoice }) {
  const cone = itemMap.get(x.id)
  return (
    <>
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
    </>
  )
}
function Option({
  item: x,
  kind,
  selected,
  pick,
  order,
  rank,
}: {
  item: GearChoice
  kind: GearKind
  selected: boolean
  pick: (rank?: number) => void
  order?: number
  rank?: number
}) {
  const c = itemMap.get(x.id)
  const equipped = kind === 'cone' && selected ? rank : undefined
  const name = gearName(x)
  const pcs = x.other !== undefined && x.other !== x.id ? '2 + 2' : kind === 'cavern' ? '4 件' : '2 件'
  return (
    <div
      className={'gp-option' + (kind === 'cone' ? ' gp-cone-option' : '') + (selected ? ' is-on' : '')}
    >
      <button
        type="button"
        onClick={() => pick()}
        aria-pressed={selected}
        aria-label={'选择' + sections[kind] + ' · ' + name}
      >
        {order !== undefined && <span className="gp-order">{String(order + 1).padStart(2, '0')}</span>}
        <ItemArt item={x} kind={kind} size={order === undefined ? 34 : 43} />
        <span className="gp-line">
          <b>{name}</b>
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
            {singleCopy(x.id) && '限一 · '}
            {x.reason}
          </small>
        </span>
        {selected && kind !== 'cone' && <Check size={17} strokeWidth={2.8} />}
      </button>
      {kind === 'cone' && (
        <div className="gp-cone-ranks" role="group" aria-label={name + ' · 叠影等级'}>
          <span className="gp-cone-caption">
            {equipped ? (
              <>
                <Check size={13} strokeWidth={2.8} />
                叠影 {equipped}
              </>
            ) : (
              '叠影'
            )}
          </span>
          {[1, 2, 3, 4, 5].map((r) => (
            <button
              key={r}
              type="button"
              title={name + ' · 叠影 ' + r}
              aria-label={(selected ? '' : name + ' · ') + '叠影 ' + r}
              aria-pressed={equipped === r}
              data-filled={r <= (equipped ?? 0) || undefined}
              onClick={() => pick(r)}
            >
              {r}
            </button>
          ))}
        </div>
      )}
      <ItemInfo item={x} />
    </div>
  )
}

// 过滤时沿用仍在列表内的行，避免重建每件光锥的五个叠影按钮和图标。
const InventoryOption = memo(function InventoryOption({
  id,
  reason,
  kind,
  selected,
  rank,
  choose,
}: {
  id: string
  reason: string
  kind: GearKind
  selected: boolean
  rank: number
  choose: (item: GearChoice, rank?: number) => void
}) {
  const item = { id, reason }
  return (
    <Option
      kind={kind}
      item={item}
      selected={selected}
      rank={rank}
      pick={(value) => choose(item, value)}
    />
  )
})

function Inventory({
  member: m,
  kind,
  close,
  choose,
}: {
  member: Member
  kind: GearKind
  close: () => void
  choose: (x: GearChoice, rank?: number) => void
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
  const combined = useCallback(
    (x: GearChoice) =>
      kind !== 'cavern'
        ? x
        : piece === 1
          ? { ...x, other: m.set2 }
          : piece === 2
            ? { ...x, id: m.set1, other: x.id }
            : { ...x, other: x.id },
    [kind, piece, m.set1, m.set2],
  )
  const pick = useCallback(
    (x: GearChoice, rank?: number) => choose(combined(x), rank),
    [choose, combined],
  )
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
            {kind === 'cone' && m.cone && ' · 叠影 ' + m.rank}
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
            <InventoryOption
              key={x.id}
              kind={kind}
              id={x.id}
              reason={x.reason}
              choose={pick}
              selected={
                piece ? x.id === (piece === 1 ? m.set1 : m.set2) : sameGear(combined(x), current)
              }
              rank={m.rank}
            />
          ))}
          {!choices.length && <p>没有找到匹配的{sections[kind]}。</p>}
        </div>
      </div>
    </Modal>
  )
}

function Details({ member: m, openAdvanced }: { member: Member; openAdvanced?: () => void }) {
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
        {openAdvanced && (
          <button className="gp-link" type="button" onClick={openAdvanced}>
            <Settings2 size={15} /> 高级编辑
          </button>
        )}
      </div>
      <div className="gp-between gp-attribute-title">
        <strong>{m.mode === 'gear' ? '装备面板' : '手填面板'}</strong>
        <Hint title="完整属性与评分">
          <Attributes member={m} full />
          <b>{roles.length > 1 ? plan.title : '副属性评分'}</b>
          <p>{plan.note}</p>
          <p>
            高亮显示当前方案的重点属性，带色条的是评分最高的词条。队伍页始终显示速度和全部重点属性，不足四项时按遗器评分从高到低补齐。重点会随定位、档位和推荐主属性变化。
            {openAdvanced && '箭头表示本次调整的增减。'}
          </p>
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

function PlanLabel({ plan, editing }: { plan: ReturnType<typeof planFor>; editing?: boolean }) {
  return (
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
        {editing && (
          <p>
            同一定位可以有几套配装。切换时按原预算更新套装、主属性和词条评分，保留已固定的光锥与叠影。
          </p>
        )}
      </Hint>
    </span>
  )
}

function GradeLabel({ editing }: { editing?: boolean }) {
  return (
    <span>
      整体档位{' '}
      <Hint title="配装档位">
        <p>
          基础、中配、高配、顶配分别对应 {budgets.map((x) => fmt(x)).join('、')} 件目标遗器，另投入
          2、6、20、60 个自塑尘脂，按整套预算计算期望。作弊档使用满档词条。
        </p>
        <p>
          榜单和全队配装按分金结果调整个人遗器。低配和中配队伍里，星魂超过本档默认值或获得付费光锥，遗器升一档。高配队伍里，仅分金升至
          6 魂的队员使用顶配遗器。每人最多升一档，整体档位不变。
        </p>
        {editing && (
          <p>
            选中档显示当前实际星魂，其他档位显示单人默认值或手动固定值。单人换档会更新未固定的星魂、光锥与叠影。想按榜单分配全队用金，请用「全队配装」。遗器区的单独换档不会改变光锥或星魂。
          </p>
        )}
      </Hint>
    </span>
  )
}

function ActiveStars({ member: m }: { member: Member }) {
  const ex = exRanks[m.id]
  return (
    <>
      <EidolonEffects id={m.id} level={m.eidolon ?? 0} compact />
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
    </>
  )
}

function Body({ member: m, change, openAdvanced, review }: Props) {
  const [tab, select] = useState<Tab>('cone')
  const [inventory, show] = useState<GearKind | null>(null)
  const relic = useRelicEditor(m, change, review)
  const overall = buildGrade(m)
  const grade = m.relicFit?.grade
  const plan = planFor(m.id, m.relicRole, m.relicFit?.profileGrade ?? grade)
  const roles = rolePlans[m.id]
  const who = character(m.id)
  const ex = exRanks[m.id]
  const rank = m.eidolon ?? 0
  const current = worn(m, tab)
  const list = useMemo(() => gearChoices(m, tab), [m, tab])
  const inactive = m.cone && itemMap.get(m.cone)?.path !== who.path
  const inList = current && list.some((x) => sameGear(x, current))
  function choose(kind: GearKind, x: GearChoice, coneRank?: number) {
    // 点击名称保留既有推荐规则，点击叠影则一次写入光锥和指定等级，包括同锥调级。
    const next =
      kind === 'cone' && coneRank !== undefined
        ? changeEquipment(m, { cone: x.id, rank: coneRank })
        : applyGear(m, kind, x)
    change(recordMember(m, next, kind === 'cavern' ? ['set1', 'set2'] : [kind]))
    show(null)
  }
  function setRole(key: string) {
    if (key === plan.key) return
    relic.cancel()
    if (grade === '自定义') {
      const target = planFor(m.id, key, grade),
        [set1, set2, planar] = target.sets
      relic.customRole(
        { ...m, relicRole: key === 'main' ? undefined : key, set1, set2, planar },
        target.mains,
      )
    } else review('切换配装定位', m, changeRole(m, key), change, 'role')
  }
  return (
    <section className="gp-root" aria-label="角色配装" data-grade={overall} data-relic-grade={grade}>
      <div className="gp-controls gp-tier gp-card">
        {m.mode === 'gear' ? (
          <>
            <div className="gp-labeled">
              <PlanLabel plan={plan} editing />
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
              <GradeLabel editing />
              <div className="gp-choices" role="group" aria-label="配装档位">
                {grades.map((g) => (
                  <button
                    type="button"
                    key={g}
                    title={
                      gradeLabel(g) +
                      ' · ' +
                      (m.eidolonPinned ? '固定 ' : overall === g ? '当前 ' : '单人默认 ') +
                      'E' +
                      (m.eidolonPinned || overall === g ? rank : gradeStars(m.id, g))
                    }
                    aria-label={'配装档位 · ' + g}
                    aria-pressed={overall === g}
                    onClick={() => relic.setGrade(g, false)}
                  >
                    {gradeLabel(g)}
                    <small>E{m.eidolonPinned || overall === g ? rank : gradeStars(m.id, g)}</small>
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
      <div className="gp-left">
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
                    data-filled={(i > 0 && i <= rank) || undefined}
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
          <ActiveStars member={m} />
          <SkillEditor member={m} change={change} />
        </div>
      </div>
      {m.mode === 'gear' && (
        <>
          <RelicBoard member={m} editor={relic} />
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

            <div className="gp-between gp-picker-heading">
              <span className="gp-inline">
                <b>推荐{sections[tab]}</b>
                <Hint title={'推荐' + sections[tab]}>
                  <p>{tab === 'cone' ? conesFor(m.id, m.relicRole).note : plan.note}</p>
                  <p>
                    {tab === 'cone'
                      ? '按当前定位的高、中、低配依次列出，其他定位的候选列在后面。「限一」表示整套分队共用 1 件，叠影材料不计本体。点光锥名称按推荐叠影装备，点数字直接装备该光锥并指定叠影。固定后切换档位或定位会保留当前光锥与叠影。'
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
              <span className="gp-inline">
                {tab === 'cone' && (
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
                )}
                <button
                  type="button"
                  className="gp-link"
                  aria-label={'全部' + sections[tab]}
                  onClick={() => show(tab)}
                >
                  全部 <ChevronRight size={14} />
                </button>
              </span>
            </div>
            {tab === 'cone' && inactive && (
              <small className="gp-warning">命途不符，只计入基础属性。</small>
            )}
            {current &&
              !inList &&
              (tab === 'cone' && current.id ? (
                <Option
                  item={{ ...current, reason: '当前自选' }}
                  kind="cone"
                  selected
                  rank={m.rank}
                  pick={(rank) => choose('cone', current, rank)}
                />
              ) : (
                <div className="gp-custom">
                  <ItemArt kind={tab} item={current} size={28} />
                  <span>{tab === 'cone' ? '未装备光锥' : gearName(current) + ' · 当前自选'}</span>
                  {(current.id || current.other) && <ItemInfo item={current} />}
                </div>
              ))}
            <div className="gp-recs">
              {list.map((x, i) => (
                <Option
                  key={x.id + '-' + x.other}
                  item={x}
                  kind={tab}
                  order={i}
                  selected={sameGear(current!, x)}
                  rank={m.rank}
                  pick={(rank) => choose(tab, x, rank)}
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
          choose={(x, rank) => choose(inventory, x, rank)}
        />
      )}
    </section>
  )
}
// 队员切换后销毁旧草稿及其计算线程，禁止旧结果写回新队员。
export function GearPanel(props: Props) {
  return <Body key={props.member.id} {...props} />
}

const effectLabel = {
  ...statNames,
  ...stats,
  spdPct: '速度',
  basicBonus: '普攻增伤',
  skillBonus: '战技增伤',
  ultBonus: '终结技增伤',
  followBonus: '追击增伤',
  ignore: '无视防御',
  advance: '行动提前',
}
const elementName = Object.fromEntries(Object.entries(elements).map(([name, id]) => [id, name]))

// 从穿戴记录读取真实叠影和套装件数。两套混搭时每条效果都归入对应的两件套。
function EquippedItems({ member: m }: { member: Member }) {
  const effects = displayEffects(m)
  return (
    <div className="gp-picker gp-card gp-equipped" aria-label="已穿戴装备">
      {(Object.keys(sections) as GearKind[]).map((kind) => {
        const item = worn(m, kind)
        const ids = [...new Set([item.id, item.other ?? ''])].filter(Boolean)
        const cone = itemMap.get(item.id)
        const inactive = cone && cone.path !== character(m.id).path
        const count = kind === 'cavern' && item.id && item.id === item.other ? 4 : 2
        return (
          <section key={kind} data-gear={kind} aria-label={sections[kind]}>
            <div className="gp-between">
              <strong>{sections[kind]}</strong>
              <span>
                {!ids.length
                  ? '未装备'
                  : cone
                    ? '叠影 ' + m.rank
                    : ids.length === 2
                      ? '2 + 2'
                      : count + ' 件'}
              </span>
            </div>
            {ids.map((id) => (
              <div className="gp-worn" data-item={id} key={id}>
                <ItemArt kind={kind} item={{ id, reason: item.reason }} />
                <div>
                  <div className="gp-inline">
                    <b>{itemName(id)}</b>
                    {ids.length === 1 && <ItemInfo item={item} />}
                  </div>
                  {cone && (
                    <small className="gp-inline">
                      <PathIcon name={cone.path} size={15} />
                      {cone.path} · {cone.rarity} 星 · 80 级
                    </small>
                  )}
                  {inactive ? (
                    <p>命途不符，只计入基础属性。</p>
                  ) : (
                    effects
                      .filter((e) => e.from === id)
                      .map(({ stat: k, value, element, when }, i) => (
                        <p key={i}>
                          {k !== 'note' && (
                            <span>
                              {element && elementName[element]}
                              {effectLabel[k]} {value >= 0 ? '+' : ''}
                              {stat(value)}%
                            </span>
                          )}
                          {when && formatInlinePercent(when)}
                        </p>
                      ))
                  )}
                </div>
              </div>
            ))}
          </section>
        )
      })}
    </div>
  )
}

// 只展示已生成的配装快照。切换队员时重置局部展开状态，避免把两人的面板显示成一次调装。
export function GearPreview({
  member: m,
  personal,
  label,
}: {
  member: Member
  personal?: boolean
  label?: string
}) {
  const grade = personal ? m.relicFit?.grade : (buildGrade(m) ?? m.relicFit?.grade)
  const plan = planFor(m.id, m.relicRole, m.relicFit?.profileGrade ?? m.relicFit?.grade)
  const rank = m.eidolon ?? 0
  return (
    <section
      key={[m.id, plan.key, grade, rank, m.cone, m.rank].join('/')}
      className="gp-root gp-preview"
      aria-label={character(m.id).name + ' · ' + (label ?? (personal ? '我的 BOX 配装' : '上榜配装'))}
      data-member={m.id}
      data-role={plan.key}
      data-grade={grade}
      data-relic-grade={m.relicFit?.grade}
      data-eidolon={rank}
      data-cone={m.cone}
      data-rank={m.rank}
    >
      <div className="gp-controls gp-tier gp-card">
        <div className="gp-labeled">
          <PlanLabel plan={plan} />
          <b>{plan.title}</b>
        </div>
        <div className="gp-labeled">
          {personal ? <span>遗器期望</span> : <GradeLabel />}
          <b>
            {personal && grade === '低' ? '低配' : grade ? gradeLabel(grade) : '手填'} · {memberCode(m)}
            {m.exRank && ' · 奇缘'}
            {m.relicFit && m.relicFit.grade !== grade && ' · 遗器' + gradeLabel(m.relicFit.grade)}
          </b>
        </div>
      </div>
      <div className="gp-left">
        <div className="gp-person-panel gp-card">
          <Details member={m} />
        </div>
        <div className="gp-controls gp-stars gp-card">
          <strong>星魂 · E{rank}</strong>
          <ActiveStars member={m} />
        </div>
      </div>
      {m.mode === 'gear' && (
        <>
          <RelicBoard member={m} />
          <EquippedItems member={m} />
        </>
      )}
    </section>
  )
}
