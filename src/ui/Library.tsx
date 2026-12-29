import { Avatar, ConeIcon, SetIcon, ElementIcon, PathIcon, StatIcon } from './Symbols'
import './legacy-icons.css'
import { ConeInfo } from './ConeFit'
import { planFor } from '../engine/relicPlans'
import { RoleSelect } from './RoleSelect'
import { statNames } from '../engine/relicTypes'
import { billing } from '../engine/elation'
import { ExRank, EidolonNotes, formatInlinePercent } from './Eidolons'
import { stat } from './common'
import { resourceName } from '../engine/capacity'
import { memoNames } from '../engine/memosprite'
import { techniques } from '../engine/techniques'
import { knownCounts } from '../engine/weights'
import { kitNotes } from '../engine/coverage'
import { loadoutNotes } from '../engine/loadout'
import { RelicSetNames } from './RelicFit'
import { Fragment, memo, useMemo, useRef, useLayoutEffect, useState } from 'react'
import {
  ArrowDownWideNarrow,
  Crosshair,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Gem,
  Layers3,
  LockKeyhole,
  Search,
  SearchX,
  Sparkles,
  UsersRound,
  UserRoundPlus,
  X,
} from 'lucide-react'
import { catalog, chars, cones, sets } from '../engine/model'
import { profiles, type Profile } from '../engine/profiles'
import { equipmentEffects, type Effect } from '../engine/equipment'
import './library.css'

type Character = (typeof catalog.characters)[number]
type Cone = (typeof catalog.cones)[number]
type Relic = (typeof catalog.sets)[number]
type Item = Character | Cone | Relic
type Kind = 'characters' | 'cones' | 'sets'
const tabs = [
  { id: 'characters', label: '角色', Icon: UsersRound, list: chars },
  { id: 'cones', label: '光锥', Icon: Sparkles, list: cones },
  { id: 'sets', label: '遗器', Icon: Gem, list: sets },
] as const
const versions = [
  '1.0',
  '1.1',
  '1.2',
  '1.3',
  '1.4',
  '1.5',
  '1.6',
  '2.0',
  '2.1',
  '2.2',
  '2.3',
  '2.4',
  '2.5',
  '2.6',
  '2.7',
  '3.0',
  '3.1',
  '3.2',
  '3.3',
  '3.4',
  '3.5',
  '3.6',
  '3.7',
  '3.8',
  '4.0',
  '4.1',
  '4.2',
  '4.3',
  '4.4',
  '4.5',
  '4.6',
  '4.7',
  '4.8',
]
const effectNames: Record<Effect['stat'], string> = {
  atkPct: '攻击力',
  hpPct: '生命上限',
  defPct: '防御力',
  spdPct: '速度',
  crit: '暴击率',
  cd: '暴击伤害',
  bonus: '伤害',
  elation: '欢愉度',
  basicBonus: '普攻伤害',
  skillBonus: '战技伤害',
  ultBonus: '终结技伤害',
  followBonus: '追加攻击伤害',
  break: '击破特攻',
  ehr: '效果命中',
  res: '效果抵抗',
  heal: '治疗量',
  err: '能量恢复效率',
  ignore: '无视防御',
  advance: '行动提前',
  note: '说明',
}
const elements: Record<string, string> = {
  Physical: '物理',
  Fire: '火',
  Ice: '冰',
  Wind: '风',
  Thunder: '雷',
  Imaginary: '虚数',
  Quantum: '量子',
}
const parts = (item: Relic) => (item.kind === 'planar' ? '位面饰品' : '隧洞遗器')
const rowMeta = (item: Item) =>
  'spd' in item
    ? item.element + ' · ' + item.path
    : 'path' in item
      ? item.path + ' · ' + item.rarity + '星'
      : parts(item)
const readOnly = (item: Item) => item.release === '2+'
const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[·•&!。・\s]/gu, '')
function ItemPicture({ item, size }: { item: Item; size: number }) {
  if (readOnly(item)) return <Layers3 size={size} aria-hidden />
  if ('spd' in item) return <Avatar id={item.id} size={size} />
  if ('path' in item) return <ConeIcon id={item.id} size={size} />
  return <SetIcon id={item.id} size={size} />
}
function ItemMeta({ item }: { item: Item }) {
  if (!('path' in item)) return <>{rowMeta(item)}</>
  return (
    <span className="legacy-meta">
      {'spd' in item && (
        <>
          <ElementIcon name={item.element} size={15} />
          {item.element} ·{' '}
        </>
      )}
      <PathIcon name={item.path} size={15} />
      {item.path}
      {!('spd' in item) && ' · ' + item.rarity + '星'}
    </span>
  )
}
const searchTerms = new WeakMap<Item, string>()
function searchable(item: Item) {
  const cached = searchTerms.get(item)
  if (cached) return cached
  const role = 'spd' in item ? (profiles[item.id]?.role ?? '') : ''
  const text = normalize(
    [item.name, item.id, rowMeta(item), role, 'rarity' in item ? item.rarity + '星' : ''].join(' '),
  )
  searchTerms.set(item, text)
  return text
}

function StatPanel({ item }: { item: Character | Cone }) {
  const [level, setLevel] = useState(80)
  const growth = 'growth' in item ? item.growth : null
  const stages = [1, 20, 30, 40, 50, 60, 70, 80]
  // 等级处于突破边界时，预览下一阶突破后的基础属性。
  const stage = Math.min(stages.indexOf(level), 6)
  const stats: [string, number | string, string][] = []
  if ('spd' in item) stats.push(['基础速度', item.spd, 'spd'])
  for (const [key, title] of [
    ['atk', '攻击力'],
    ['hp', '生命值'],
    ['def', '防御力'],
  ] as const) {
    const v = growth?.[key]
    stats.push([title, v ? v[stage] + (level - 1) * v[7] : item[key], key])
  }
  if ('spd' in item)
    stats.push(
      [
        readOnly(item) ? '资源上限' : resourceName(item.id) + '上限',
        item.id === '1407' ? 34000 : (item.maxEnergy ?? '—'),
        'energy',
      ],
      ['基础仇恨', item.taunt, 'taunt'],
    )
  return (
    <section className="lib-panel">
      <div className="lib-section-title">
        <h3>基础属性</h3>
        {growth ? (
          <label className="lib-sub-select">
            <select
              aria-label="预览等级"
              value={level}
              onChange={(e) => setLevel(Number(e.target.value))}
            >
              {[...stages].reverse().map((v) => (
                <option key={v} value={v}>
                  {v} 级{v > 1 && v < 80 ? ' · 突破后' : ''}
                </option>
              ))}
            </select>
            <ChevronDown aria-hidden size={14} />
          </label>
        ) : (
          <small>80 级</small>
        )}
      </div>
      <dl className="lib-stats">
        {stats.map(([title, v, key]) => (
          <div key={title}>
            <dt>
              {key === 'taunt' ? (
                <Crosshair size={14} aria-hidden className="legacy-target" />
              ) : (
                <StatIcon name={key} size={15} />
              )}
              {title}
            </dt>
            <dd>{typeof v === 'number' ? stat(v) : v}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function Recommended({ id, element, role }: { id: string; element: string; role: string }) {
  const p = planFor(id, role)
  if (!p) return null
  return (
    <section className="lib-panel lib-relic">
      <div className="lib-section-title">
        <h3>默认遗器</h3>
        <a href={p.source} target="_blank" rel="noreferrer">
          配装参考 ↗
        </a>
      </div>
      <b>
        <RelicSetNames ids={p.sets} />
      </b>
      <p>
        衣 / 鞋 / 球 / 绳　
        {p.mains.map((k, i) => (
          <Fragment key={i}>
            {i > 0 ? ' / ' : ''}
            <StatIcon name={k === 'bonus' ? element : k} size={15} />
            {k === 'bonus' ? element + '属性增伤' : statNames[k] + (k.endsWith('Pct') ? '%' : '')}
          </Fragment>
        ))}
      </p>
      <p>{p.note}</p>
    </section>
  )
}
function Skills({ profile: p, id }: { profile: Profile; id: string }) {
  const rows = [
    ['普攻', p.basic, p.basicHp, p.basicEnergy, p.basicHits],
    ['战技', p.skill, p.skillHp, p.skillEnergy, p.skillHits],
    ['终结技', p.ult, p.ultHp, p.ultEnergy, p.ultHits],
  ] as const
  return (
    <section className="lib-panel">
      <div className="lib-section-title">
        <h3>主目标直伤</h3>
        <small>0 星魂 · 等级 6 / 10 / 10</small>
      </div>
      <table className="lib-skills">
        <thead>
          <tr>
            <th>动作</th>
            <th>倍率</th>
            <th>段数</th>
            <th>
              <StatIcon name="energy" size={14} />
              基础回能
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, atk, hp, energy, hits]) => {
            const factor =
              id === '8003' && name === '终结技'
                ? '100.0% 攻击 + 150.0% 防御'
                : [atk ? stat(atk) + '% 攻击' : '', hp ? stat(hp) + '% 生命' : '']
                    .filter(Boolean)
                    .join(' + ')
            return (
              <tr key={name}>
                <td>{name}</td>
                <td>{factor || '—'}</td>
                <td>
                  {knownCounts[id]?.[name === '普攻' ? 'basic' : name === '战技' ? 'skill' : 'ult'] ??
                    hits?.length ??
                    (factor ? '待核' : '—')}
                </td>
                <td>{energy == null ? '—' : stat(energy)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {billing[id] != null && (
        <div className="lib-note">
          <Sparkles size={16} aria-hidden />
          <div>
            <strong>欢愉技 · {id === '1511' ? '压轴' : '参演编号 ' + billing[id]}</strong>
            <p>按阿哈时刻计入的笑点计算。三魂和五魂各升一级。普通增伤不进入欢愉伤害。</p>
          </div>
        </div>
      )}
      {memoNames[id] && (
        <div className="lib-note">
          <Sparkles size={16} aria-hidden />
          <div>
            <strong>忆灵 · {memoNames[id]}</strong>
            <p>
              {
                (
                  {
                    '1512':
                      '三名晴空乐手共用忆灵状态，登齐后进入 Fever。倒计时 140 速，气氛归零时退场。',
                    '1402': '衣匠初始速度取忆师的 35.0%，独立行动可叠速。至高之姿下普攻触发连携。',
                    '8007': '迷迷初始速度 130，首次召唤充能 90.0%。充满后施放声援并拉条。',
                    '1407': '死龙初始速度 165，生命上限 34,000。自动模式首次行动连续吐息至退场。',
                    '1409': '小伊卡没有自然回合，按队友损血触发治疗，雨过天晴期间跟随风堇出手。',
                    '1413': '长夜初始速度 160。达到 16 点忆质后优先结算消耗忆质的攻击。',
                    '1415': '德谬歌位于界外，与昔涟同步生命比例，通过额外回合赠诗和攻击。',
                  } as Record<string, string>
                )[id]
              }
            </p>
            <p>独立伤害和受击可在战斗回放中查看。伤害合计归入忆师。</p>
          </div>
        </div>
      )}
      <EidolonNotes key={id} id={id} />
      <ExRank id={id} />
      <div className="lib-note">
        <CircleHelp aria-hidden size={16} />
        <div>
          <strong>单波实战的处理方式</strong>
          <p>{formatInlinePercent(kitNotes[id]?.active)}</p>
          <p>
            战前秘技　{formatInlinePercent(techniques[id]?.summary)}{' '}
            {formatInlinePercent(techniques[id]?.limits)}
          </p>
          <p>待核或受限　{formatInlinePercent(kitNotes[id]?.limits)}</p>
          <p>上表为普通分支的基础倍率，不含强化、被动和事件回能。横线表示该栏没有独立倍率。</p>
        </div>
      </div>
    </section>
  )
}

function EffectList({ effects }: { effects: Effect[] }) {
  return (
    <ul className="lib-effects">
      {effects.map(({ stat: key, value, element, when }, i) => (
        <li key={i}>
          {key === 'note' ? (
            <span>{when && formatInlinePercent(when)}</span>
          ) : (
            <div>
              <strong>
                <StatIcon name={element ? (elements[element] ?? element) : key} size={16} />
                {element ? (elements[element] ?? element) : ''}
                {effectNames[key]}{' '}
                <b>
                  {value >= 0 ? '+' : ''}
                  {stat(value)}%
                </b>
              </strong>
              {when && <p>{formatInlinePercent(when)}</p>}
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}

function Equipment({ item }: { item: Cone | Relic }) {
  const [rank, setRank] = useState(1)
  const pair = equipmentEffects(item.id, rank, 2)
  const four =
    'kind' in item && item.kind === 'cavern'
      ? equipmentEffects(item.id, rank, 4).slice(pair.length)
      : []
  return (
    <section className="lib-panel">
      {'path' in item ? (
        <>
          <div className="lib-section-title">
            <h3>叠影预览</h3>
            <div className="lib-ranks" role="group" aria-label="光锥叠影等级">
              {[1, 2, 3, 4, 5].map((r) => (
                <button
                  type="button"
                  aria-pressed={rank === r}
                  aria-label={'叠影 ' + r + ' 阶'}
                  key={r}
                  onClick={() => setRank(r)}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>
          <EffectList effects={pair} />
        </>
      ) : (
        <>
          <h3>二件套</h3>
          <EffectList effects={pair} />
          {four.length > 0 && (
            <>
              <h3>四件套追加效果</h3>
              <EffectList effects={four} />
            </>
          )}
        </>
      )}
      <div className="lib-note">
        <CircleHelp size={16} aria-hidden />
        <p>
          {'path' in item ? '光锥被动仅在命途一致时生效。' : ''}
          {loadoutNotes[item.id]}
        </p>
      </div>
    </section>
  )
}

function Detail({ item, pick }: { item: Item; pick: (id: string, role: string) => void }) {
  const locked = readOnly(item)
  const profile = 'spd' in item ? profiles[item.id] : undefined
  const [role, useRole] = useState('main')
  return (
    <article className="lib-detail" aria-label="资料详情">
      <header className="lib-detail-head">
        <div>
          <div className="lib-meta">
            {locked ? '扩展索引' : item.release + ' 上线'}
            <span>·</span>
            <ItemMeta item={item} />
            {profile && (
              <>
                <span>·</span>
                {profile.role}
              </>
            )}
          </div>
          <div className="lib-title">
            <ItemPicture item={item} size={43} />
            <h2>{item.name}</h2>
            {'spd' in item && <small className="lib-rarity">{item.rarity} 星</small>}
          </div>
        </div>
        {!locked && profile && (
          <button type="button" className="lib-pick" onClick={() => pick(item.id, role)}>
            <UserRoundPlus size={16} aria-hidden />
            加入队伍
          </button>
        )}
        {locked && (
          <span className="lib-locked">
            <LockKeyhole aria-hidden size={13} />
            只读
          </span>
        )}
      </header>
      {'path' in item && <StatPanel item={item} />}
      {locked ? (
        <div className="lib-note">
          <Layers3 size={16} aria-hidden />
          <p>此条目仅供查询，尚未接入推演。可切回已接入版本查看可推演数据。</p>
        </div>
      ) : 'spd' in item ? (
        profile && (
          <>
            <section className="lib-panel">
              <h3>配装定位 · 中配</h3>
              <RoleSelect id={item.id} selected={role} select={useRole} />
            </section>
            <ConeInfo id={item.id} role={role} />
            <Recommended id={item.id} role={role} element={item.element} />
            <Skills profile={profile} id={item.id} />
          </>
        )
      ) : (
        <Equipment item={item} />
      )}
    </article>
  )
}

const CatalogRow = memo(function CatalogRow({
  item,
  active,
  select,
}: {
  item: Item
  active: boolean
  select: (id: string) => void
}) {
  return (
    <button type="button" className="lib-row" onClick={() => select(item.id)} aria-pressed={active}>
      <ItemPicture item={item} size={36} />
      <span className="lib-row-title">
        {item.name}
        <small>
          <ItemMeta item={item} />
        </small>
      </span>
      <span className="lib-measure">
        {'spd' in item ? (
          <>
            <StatIcon name="spd" size={14} />
            速度 <b>{stat(item.spd)}</b>
          </>
        ) : 'atk' in item ? (
          <>
            <StatIcon name="atk" size={14} />
            攻击 <b>{stat(item.atk)}</b>
          </>
        ) : item.kind === 'planar' ? (
          '2 件'
        ) : (
          '2 / 4 件'
        )}
      </span>
      {active ? <Check aria-hidden size={15} /> : <ChevronRight aria-hidden size={15} />}
    </button>
  )
})

export default function Library({ pick }: { pick: (id: string, role: string) => void }) {
  const [kind, changeKind] = useState<Kind>('characters')
  const [scope, setScope] = useState('all')
  const [query, setQuery] = useState('')
  const [active, select] = useState('')
  const [order, setOrder] = useState('release')
  const extended = scope === '2+'
  const groups = useMemo(
    () =>
      tabs.map((tab) => {
        const items: readonly Item[] = extended ? catalog[tab.id] : tab.list
        return {
          ...tab,
          items: items.filter(
            (item) =>
              scope === 'all' ||
              (scope.endsWith('.x')
                ? item.release.startsWith(scope.slice(0, 2))
                : item.release === scope),
          ),
        }
      }),
    [scope, extended],
  )
  const group = groups.find((t) => t.id === kind)!
  const results = useMemo(() => {
    const words = query.split(/\s+/u).map(normalize).filter(Boolean)
    const results = group.items.filter((item) => words.every((s) => searchable(item).includes(s)))
    if (order === 'speed') results.sort((a, b) => ('spd' in b ? b.spd : 0) - ('spd' in a ? a.spd : 0))
    if (order === 'atk') results.sort((a, b) => ('atk' in b ? b.atk : 0) - ('atk' in a ? a.atk : 0))
    return results
  }, [group, query, order])
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [results])
  const current = results.find((item) => item.id === active) ?? results[0]
  function reset() {
    setScope('all')
    setQuery('')
    setOrder('release')
    select('')
  }
  return (
    <section className="lib-root" aria-label="资料库">
      <div className="lib-toolbar">
        <div className="lib-tabs" role="group" aria-label="资料类别">
          {groups.map(({ id, label, Icon, items }) => (
            <button
              type="button"
              aria-pressed={id === kind}
              key={id}
              onClick={() => {
                changeKind(id)
                setQuery('')
                setOrder('release')
                select('')
              }}
            >
              <Icon aria-hidden size={16} />
              {label}
              <span>{items.length}</span>
            </button>
          ))}
        </div>
        <div className="lib-queries">
          <div className="lib-search">
            <Search aria-hidden size={16} />
            <input
              aria-label="搜索资料"
              placeholder={kind === 'sets' ? '搜索名称或种类' : '搜索名称或命途'}
              value={query}
              maxLength={80}
              onChange={(e) => {
                setQuery(e.target.value)
                select('')
              }}
            />
            {query && (
              <button aria-label="清空搜索" type="button" onClick={() => setQuery('')}>
                <X aria-hidden size={15} />
              </button>
            )}
          </div>
          <label className="lib-filter">
            <select
              aria-label="上线版本"
              value={scope}
              onChange={(e) => {
                setScope(e.target.value)
                select('')
              }}
            >
              <option value="all">全部已接入</option>
              <option value="1.x">1.x 全部</option>
              <option value="2.x">2.x 全部</option>
              <option value="3.x">3.x 全部</option>
              <option value="4.x">4.x 全部</option>
              {versions.map((v) => (
                <option key={v} value={v}>
                  {v} 上线
                </option>
              ))}
              {catalog.characters.some((x) => x.release === '2+') && (
                <option value="2+">其他版本 · 仅查询</option>
              )}
            </select>
            <ChevronDown aria-hidden size={15} />
          </label>
        </div>
      </div>
      {current ? (
        <div className="lib-content">
          <div className="lib-browser">
            <div className="lib-list-head">
              <span role="status">
                共 {results.length} {kind === 'sets' ? '套' : '项'}
                {extended ? ' · 只读' : ''}
              </span>
              {kind !== 'sets' && (
                <label className="lib-sub-select">
                  <ArrowDownWideNarrow size={15} aria-hidden />
                  <select
                    aria-label="排序"
                    value={order}
                    onChange={(e) => {
                      setOrder(e.target.value)
                      select('')
                    }}
                  >
                    <option value="release">{extended ? '编号顺序' : '上线顺序'}</option>
                    {kind === 'characters' && <option value="speed">速度从高到低</option>}
                    <option value="atk">攻击从高到低</option>
                  </select>
                  <ChevronDown aria-hidden size={13} />
                </label>
              )}
            </div>
            <div className="lib-list" ref={list}>
              {results.map((item) => (
                <CatalogRow key={item.id} item={item} active={item.id === current.id} select={select} />
              ))}
            </div>
          </div>
          <Detail item={current} key={current.id} pick={pick} />
        </div>
      ) : (
        <div className="lib-empty" role="status">
          <SearchX aria-hidden size={28} />
          <h3>
            {group.items.length === 0 ? '此版本没有新增' + group.label : '未找到相符的' + group.label}
          </h3>
          <button type="button" onClick={reset}>
            查看全部已接入 {group.label}
          </button>
        </div>
      )}
    </section>
  )
}
