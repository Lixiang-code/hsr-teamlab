import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Compass,
  LoaderCircle,
  ChevronRight,
  Coins,
  Orbit,
  Trophy,
  Backpack,
  UserRound,
  UsersRound,
  Boxes,
  Swords,
  ChartNoAxesCombined,
  FolderOpen,
  Moon,
  Sun,
  LayoutGrid,
  BookOpen,
  FlaskConical,
  TableProperties,
  PanelTop,
  GitCompareArrows,
  LineChart,
  ShieldHalf,
  ArrowUpRight,
} from 'lucide-react'
import { Modal } from './common'
import { Avatar } from './Symbols'
import { setTheme } from './theme'
export const clientViews = [
  'bench',
  'speed',
  'library',
  'verify',
  'hall',
  'evidence',
  'lab',
  'heroes',
  'team',
  'gear',
  'challenge',
  'report',
  'rank',
  'season',
  'rank',
  'box',
]
export const boxPage = clientViews.indexOf('box')
// 保留旧的 ?view=rank&list=heroes 分享链接。
export function clientPage(q: URLSearchParams) {
  const view = q.get('view')
  return view === 'rank' && q.get('list') === 'heroes' ? 14 : clientViews.indexOf(view ?? '')
}
const sections = [
  [7, '英雄', Orbit],
  [12, '队伍榜', Trophy],
  [14, '角色榜', UserRound],
  [13, '攻略', Compass],
  [boxPage, '我的 BOX', Backpack],
] as const
const inHeroes = (page: number) => page >= 7 && page <= 11
const steps = [
  ['角色', UserRound],
  ['队伍', UsersRound],
  ['配装', Boxes],
  ['挑战', Swords],
  ['战报', ChartNoAxesCombined],
] as const
const tools = [
  ['gold', '加金助手', '为当前队伍比较星魂、光锥和配装', Coins],
  [6, '取舍求解', '配队、装备、关卡与多队分配', GitCompareArrows],
  [5, '配装对照', '查看已运行的固定实验', TableProperties],
  [1, '配速助手', '比较出手顺序、行动次数和伤害', LineChart],
  [4, '混沌回忆', '双队与星启三队的完整挑战', ShieldHalf],
  [2, '资料库', '角色、光锥与遗器资料', BookOpen],
  [3, '实战校验', '用实录校验行动和伤害', FlaskConical],
  [0, '完整推演台', '自定义实验、基准与详细回放', PanelTop],
] as const
export function ClientHeader({
  guideBusy,
  challengeBusy,
  page,
  go,
  numberSelect,
  team,
  gold,
  saved,
  count,
}: {
  page: number
  guideBusy?: boolean
  challengeBusy?: boolean
  go: (v: number) => void
  numberSelect: ReactNode
  team: string[]
  gold: () => void
  saved: () => void
  count: number
}) {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark')
  const [menu, open] = useState(false)
  const lastHero = useRef(7)
  const heroes = inHeroes(page)
  useEffect(() => {
    if (heroes) lastHero.current = page
  }, [page, heroes])
  function toggle() {
    setTheme(dark ? 'light' : 'dark')
    setDark(!dark)
  }
  return (
    <>
      <div className="client-bar">
        <div className="client-inner">
          <button
            className="client-logo"
            aria-label="星轨推演室"
            title="返回角色列表"
            onClick={() => go(7)}
          >
            <img src="/mark.svg" width="38" height="38" alt="" />
            <span>
              星轨推演室<small aria-hidden="true">HSR TEAMLAB</small>
            </span>
          </button>
          <div role="navigation" className="client-primary" aria-label="主导航">
            {sections.map(([id, name, Icon]) => (
              <button
                key={id}
                title={id === boxPage && guideBusy ? '我的攻略正在计算' : undefined}
                type="button"
                aria-current={(id === 7 ? heroes : page === id) ? 'page' : undefined}
                onClick={() => go(id === 7 ? lastHero.current : id)}
              >
                {id === boxPage && guideBusy ? (
                  <LoaderCircle size={19} className="spin" aria-hidden="true" />
                ) : (
                  <Icon size={19} strokeWidth={1.9} />
                )}
                {name}
              </button>
            ))}
          </div>
          <div className="client-tools">
            <button
              className="bar-tool"
              aria-label="工具"
              title="工具"
              aria-expanded={menu}
              aria-current={page < 7 ? 'page' : undefined}
              onClick={() => open(true)}
            >
              <LayoutGrid size={17} />
              <span>工具</span>
            </button>
            <button className="bar-tool" title="我的方案" aria-label="我的方案" onClick={saved}>
              <FolderOpen size={18} />
              <span>我的方案</span>
              {count > 0 && <em>{count}</em>}
            </button>
            {numberSelect}
            <button
              className="bar-tool switch-night"
              title={dark ? '日间模式' : '夜间模式'}
              aria-label={dark ? '日间模式' : '夜间模式'}
              onClick={toggle}
            >
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>
        </div>
      </div>
      {heroes && (
        <div className="hero-rail">
          <div className="hero-rail-inner">
            <div role="navigation" className="client-steps" aria-label="英雄流程">
              {steps.map(([name, Icon], i) => (
                <button
                  key={name}
                  type="button"
                  aria-current={page === 7 + i ? 'page' : undefined}
                  onClick={() => go(7 + i)}
                >
                  {i === 3 && challengeBusy ? (
                    <LoaderCircle size={16} className="spin" aria-hidden="true" />
                  ) : (
                    <Icon size={16} />
                  )}
                  {name}
                </button>
              ))}
            </div>
            <button className="current-party" aria-label="当前队伍" onClick={() => go(8)}>
              <span>当前队伍</span>
              <span className="party-stack">
                {team.map((id) => (
                  <Avatar id={id} size={28} key={id} />
                ))}
              </span>
              <ChevronRight size={15} />
            </button>
          </div>
        </div>
      )}
      {menu && (
        <Modal title="实用工具" wide close={() => open(false)}>
          <div className="tools-grid">
            {tools.map(([id, title, desc, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  open(false)
                  if (id === 'gold') gold()
                  else go(id)
                }}
              >
                <Icon size={19} />
                <div>
                  <b>{title}</b>
                  <small>{desc}</small>
                </div>
                <ArrowUpRight size={15} />
              </button>
            ))}
          </div>
        </Modal>
      )}
    </>
  )
}
