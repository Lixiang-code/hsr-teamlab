import { useId, useState, useLayoutEffect, useRef, type MouseEvent } from 'react'
import {
  ArrowDownWideNarrow,
  RotateCcw,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  Minus,
  Plus,
  Trash2,
} from 'lucide-react'
import {
  boxCones,
  boxHeroes,
  canHaveExRank,
  compareBoxConeGroup,
  setHero,
  setConeCount,
  type PersonalBox,
} from '../engine/personalBox'
import { Avatar, ConeIcon, ElementIcon, PathIcon } from './Symbols'
import { browseItems } from './boxBrowse'
import { boxGroups, countBox, type BoxKind } from './boxSession'

export type BoxItem = Pick<(typeof boxHeroes)[number], 'id' | 'name' | 'rarity' | 'path'>
export type BoxEdit = { rank?: number; extraOnly?: boolean }
export type PickItem = (event: MouseEvent<HTMLButtonElement>, item: BoxItem, edit?: BoxEdit) => void
type Actions = { box: PersonalBox; pick: PickItem; update: (next: PersonalBox) => void }
const heroes = new Map(boxHeroes.map((c) => [c.id, c]))
const cones = new Map(boxCones.map((c) => [c.id, c]))

export function GroupIcon({ kind, group, size = 20 }: { kind: BoxKind; group: string; size?: number }) {
  return (
    <span aria-hidden="true">
      {kind === 'hero' ? (
        <ElementIcon name={group} size={size} />
      ) : (
        <PathIcon name={group} size={size} />
      )}
    </span>
  )
}

function HeroSlot({ item, box, update, pick, summary }: { item: BoxItem; summary: boolean } & Actions) {
  const { id, name } = item
  const editId = useId()
  const { eidolon, exRank } = box.heroes[id]
  const action = summary ? '查看推荐队伍' : '修改星魂'
  return (
    <div className="bx-owned-hero" data-owned={id}>
      <div className="bx-portrait">
        <button
          id={editId}
          className={'bx-hero-action ' + (summary ? 'bx-view-hero' : 'bx-change-hero')}
          onClick={(e) => pick(e, item)}
          title={summary ? '查看' + name + '的推荐队伍' : '修改' + name + '的星魂'}
          aria-haspopup="dialog"
          aria-label={name + ' ' + eidolon + ' 魂' + (exRank ? ' 奇缘' : '') + '，' + action}
        >
          <span className="bx-art" data-rarity={item.rarity}>
            <Avatar id={id} size={112} />
            {summary && (
              <span className="bx-tiny">
                <ElementIcon name={heroes.get(id)!.element} size={17} />
              </span>
            )}
            <span className="bx-rank">{eidolon} 魂</span>
            {summary && canHaveExRank(id) && (
              <span className="bx-extra" data-active={exRank}>
                {exRank ? '有奇缘' : '无奇缘'}
              </span>
            )}
          </span>
        </button>
        {!summary && canHaveExRank(id) && (
          <button
            type="button"
            className="bx-extra"
            aria-haspopup="dialog"
            aria-pressed={exRank}
            aria-label={name + '，' + (exRank ? '有奇缘' : '无奇缘') + '，修改奇缘星魂'}
            title="修改奇缘星魂"
            onClick={(e) => pick(e, item, { extraOnly: true })}
          >
            {exRank ? '有奇缘' : '无奇缘'}
            <ChevronDown size={12} />
          </button>
        )}
        {!summary && (
          <button
            className="bx-remove"
            aria-label={'移除' + name}
            title="移除"
            onClick={() => update(setHero(box, id, null))}
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>
      <label htmlFor={editId} className="bx-name">
        {name}
      </label>
    </div>
  )
}

function ConeSlot({
  item,
  rank,
  box,
  update,
  pick,
  summary,
}: { item: BoxItem; rank: number; summary: boolean } & Actions) {
  const { id, name } = item
  const n = box.cones[id][rank]
  const label = name + ' 叠影 ' + rank
  const set = (count: number) => update(setConeCount(box, id, rank, count))
  const details = (
    <>
      <ConeIcon id={id} size={47} />
      <span>
        <strong>{name}</strong>
        <em>
          {summary && <PathIcon name={item.path} size={15} />}叠影 {rank}
        </em>
      </span>
    </>
  )
  if (summary)
    return (
      <div className="bx-owned-cone" data-owned={id} data-rank={rank}>
        <div className="bx-cone-detail">{details}</div>
        <span className="bx-quantity">{n} 份</span>
      </div>
    )
  return (
    <div className="bx-owned-cone" data-owned={id} data-rank={rank}>
      <button
        className="bx-remove"
        aria-label={'移除' + label}
        title={'移除该叠影的全部 ' + n + ' 份'}
        onClick={() => set(0)}
      >
        <Trash2 size={16} />
      </button>
      <button
        className="bx-cone-detail bx-change-cone"
        onClick={(e) => pick(e, item, { rank })}
        aria-label={label + '，修改叠影'}
        title={'修改这 ' + n + ' 份的叠影'}
      >
        {details}
      </button>
      <div className="bx-counter">
        <button disabled={n <= 1} onClick={() => set(n - 1)} aria-label={label + ' 减少一份'}>
          <Minus size={13} />
        </button>
        <input
          key={n}
          type="number"
          min="1"
          step="1"
          inputMode="numeric"
          defaultValue={n}
          aria-label={label + ' 数量'}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.currentTarget.value = String(n)
              e.currentTarget.blur()
            }
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
          onBlur={(e) => {
            const value = e.currentTarget.valueAsNumber
            if (Number.isSafeInteger(value) && value > 0) set(value)
            else e.currentTarget.value = String(n)
          }}
        />
        <button onClick={() => set(n + 1)} aria-label={label + ' 增加一份'}>
          <Plus size={13} />
        </button>
      </div>
    </div>
  )
}
function FilterRow({
  title,
  values,
  value,
  select,
  kind,
}: {
  title: string
  values: readonly string[]
  value: string
  select: (v: string) => void
  kind?: BoxKind
}) {
  return (
    <div className="bx-filter-row" role="group" aria-label={title + '筛选'}>
      <span>{title}</span>
      {['', ...values].map((v) => (
        <button
          key={v}
          type="button"
          aria-label={v || '全部' + title}
          title={v || '全部' + title}
          aria-pressed={v === value}
          onClick={() => select(v === value ? '' : v)}
        >
          {v && kind && <GroupIcon kind={kind} group={v} size={20} />}
          <span className={v && kind ? 'bx-filter-text' : undefined}>{v || '全部'}</span>
        </button>
      ))}
    </div>
  )
}

export function BoxBrowser({ kind, ...actions }: Actions & { kind: BoxKind }) {
  const { box } = actions
  const hero = kind === 'hero'
  const [path, choosePath] = useState('')
  const [attribute, chooseAttribute] = useState('')
  const items = browseItems(box, kind, {
    path,
    element: hero ? attribute : '',
    rarity: hero ? 0 : parseInt(attribute) || 0,
  })
  const kinds = new Set(items.map((i) => i.id)).size
  const count = hero
    ? items.length + ' 名'
    : kinds + ' 种 · ' + items.reduce((n, { id, rank }) => n + box.cones[id][rank], 0) + ' 份'
  const filtered = !!(path || attribute)
  const reset = () => {
    choosePath('')
    chooseAttribute('')
  }
  return (
    <section className="bx-inventory" aria-label={hero ? '已登记角色' : '已登记光锥'}>
      <div className="bx-browse-head">
        <div className="bx-pane-top">
          <h2>
            <CheckCheck size={18} />
            {filtered ? '筛选结果' : '已登记'}
            <span aria-live="polite">{count}</span>
          </h2>
          <div className="bx-sort">
            <span title={'按上线版本、星级、' + (hero ? '星魂' : '叠影') + '降序，再按编号升序'}>
              <ArrowDownWideNarrow size={16} />
              最新上线
            </span>
            <button className="link" onClick={reset} disabled={!filtered}>
              <RotateCcw size={14} />
              重置
            </button>
          </div>
        </div>
        <div className="bx-filters">
          <FilterRow
            kind="cone"
            title="命途"
            values={boxGroups.cone}
            value={path}
            select={choosePath}
          />
          {hero ? (
            <FilterRow
              kind="hero"
              title="属性"
              values={boxGroups.hero}
              value={attribute}
              select={chooseAttribute}
            />
          ) : (
            <FilterRow
              title="星级"
              values={['5 星', '4 星']}
              value={attribute}
              select={chooseAttribute}
            />
          )}
        </div>
      </div>
      <div className="bx-owned-scroll bx-browse-list">
        {items.length ? (
          <div className={hero ? 'bx-owned-grid' : 'bx-owned-rows'}>
            {items.map(({ id, rank }) =>
              hero ? (
                <HeroSlot key={id} item={heroes.get(id)!} summary {...actions} />
              ) : (
                <ConeSlot
                  key={id + '/' + rank}
                  item={cones.get(id)!}
                  rank={rank}
                  summary
                  {...actions}
                />
              ),
            )}
          </div>
        ) : (
          <div className="bx-waiting">
            {filtered ? (
              <>
                <strong>没有符合条件的{hero ? '角色' : '光锥'}</strong>
                <button className="link" onClick={reset}>
                  清除筛选
                </button>
              </>
            ) : (
              '尚未登记' + (hero ? '角色' : '光锥') + '，点击「编辑 BOX」开始录入'
            )}
          </div>
        )}
      </div>
    </section>
  )
}

export function BoxInventory({
  kind,
  group,
  mobileOpen,
  back,
  recent,
  ...actions
}: Actions & {
  kind: BoxKind
  group: string
  mobileOpen: boolean
  back: () => void
  recent?: { id: string; rank?: number }
}) {
  const { box } = actions
  const list = useRef<HTMLDivElement>(null)
  const active = useRef<HTMLDivElement>(null)
  const counts = countBox(box)
  const hero = kind === 'hero'
  const registered = Object.keys(hero ? box.heroes : box.cones).reverse()
  if (!hero) registered.sort(compareBoxConeGroup)
  const blocks = boxGroups[kind]
    .map((label) => {
      const ids = registered.filter(
        (id) => (hero ? heroes.get(id)?.element : cones.get(id)?.path) === label,
      )
      return { label, ids }
    })
    .filter(({ ids, label }) => ids.length || label === group)
  useLayoutEffect(() => {
    const parent = list.current
    if (!parent) return
    const target = active.current
    if (!target || !parent.clientHeight) return
    parent.scrollTop += target.getBoundingClientRect().top - parent.getBoundingClientRect().top
    // 同命途可以有多份、多个叠影，刚登记的一行可能在可视区下方。
    if (!recent) return
    const rank = recent.rank ? '[data-rank="' + recent.rank + '"]' : ''
    const row = target.querySelector('[data-owned="' + recent.id + '"]' + rank)
    if (!row) return
    const bottom = row.getBoundingClientRect().bottom - parent.getBoundingClientRect().bottom
    if (bottom > 0) parent.scrollTop += bottom + 8
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      row.animate(
        [
          { outline: '2px solid var(--brand)', outlineOffset: '2px' },
          { outline: '2px solid transparent', outlineOffset: '2px' },
        ],
        1250,
      )
  }, [group, mobileOpen, recent, kind])
  return (
    <section className="bx-inventory" aria-label={hero ? '已登记角色' : '已登记光锥'}>
      <div className="bx-pane-top">
        <button onClick={back} className="bx-mobile bx-back" aria-label="返回候选">
          <ChevronLeft size={18} />
          候选
        </button>
        <h2>
          <CheckCheck size={18} />
          已登记
          <span>{hero ? counts.hero + ' 名' : counts.kinds + ' 种 · ' + counts.cone + ' 份'}</span>
        </h2>
        <small>{hero ? '点击头像改星魂' : '点击光锥改叠影'}</small>
      </div>
      <div className="bx-owned-scroll" ref={list}>
        {blocks.map(({ label, ids }) => {
          const here = group === label
          return (
            <div
              className="bx-section"
              key={label}
              ref={here ? active : undefined}
              data-current={here || undefined}
            >
              <h3>
                <GroupIcon kind={kind} group={label} size={17} />
                {label}
                <span>{ids.length}</span>
                {here && <small>当前</small>}
              </h3>
              {ids.length === 0 ? (
                <div className="bx-waiting">
                  <GroupIcon kind={kind} group={label} size={38} />
                  <strong>
                    {hero ? '还没有登记' + label + '属性角色' : '还没有登记' + label + '光锥'}
                  </strong>
                  <span>
                    {hero ? '选定星魂后，角色会出现在这里。' : '选定叠影后，可以在这里调整数量。'}
                  </span>
                </div>
              ) : hero ? (
                <div className="bx-owned-grid">
                  {ids.map((id) => (
                    <HeroSlot key={id} item={heroes.get(id)!} summary={false} {...actions} />
                  ))}
                </div>
              ) : (
                <div className="bx-owned-rows">
                  {ids.flatMap((id) =>
                    Object.keys(box.cones[id])
                      .map(Number)
                      .sort((a, b) => b - a)
                      .map((rank) => (
                        <ConeSlot
                          key={id + '/' + rank}
                          item={cones.get(id)!}
                          rank={rank}
                          summary={false}
                          {...actions}
                        />
                      )),
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
