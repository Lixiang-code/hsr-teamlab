import { useState, type ReactNode } from 'react'
import {
  CalendarDays,
  Trophy,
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
]
const steps = [
  ['角色', UserRound],
  ['队伍', UsersRound],
  ['配装', Boxes],
  ['挑战', Swords],
  ['战报', ChartNoAxesCombined],
] as const
const tools = [
  [13, '本期攻略', '按上半、下半和星启节点查通关阵容', CalendarDays],
  [12, '排行榜', '队伍榜、角色榜与派生阵容', Trophy],
  [6, '取舍求解', '配队、装备、关卡与多队分配', GitCompareArrows],
  [5, '配装对照', '查看已运行的固定实验', TableProperties],
  [1, '配速助手', '比较出手顺序、行动次数和伤害', LineChart],
  [4, '混沌回忆', '双队与星启三队的完整挑战', ShieldHalf],
  [2, '资料库', '角色、光锥与遗器资料', BookOpen],
  [3, '实战校验', '用实录校验行动和伤害', FlaskConical],
  [0, '完整推演台', '自定义实验、基准与详细回放', PanelTop],
] as const
export function ClientHeader({
  page,
  go,
  numberSelect,
  saved,
  count,
}: {
  page: number
  go: (v: number) => void
  numberSelect: ReactNode
  saved: () => void
  count: number
}) {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark')
  const [menu, open] = useState(false)
  function toggle() {
    const next = dark ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    setDark(!dark)
    try {
      localStorage.setItem('hsr:theme', next)
    } catch {}
  }
  return (
    <div className="client-bar">
      <div className="client-inner">
        <button className="client-logo" onClick={() => go(7)}>
          <img src="/mark.svg" width="35" height="35" alt="" />
          星轨推演室
        </button>
        <div role="navigation" className="client-steps" aria-label="主要流程">
          {steps.map(([name, Icon], i) => (
            <button
              key={name}
              aria-current={page === 7 + i ? 'page' : undefined}
              onClick={() => go(7 + i)}
            >
              <Icon size={17} />
              {name}
            </button>
          ))}
        </div>
        <div className="client-tools">
          <button
            className="bar-tool"
            aria-label="工具"
            aria-expanded={menu}
            onClick={() => open(true)}
          >
            <LayoutGrid size={18} />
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
      {menu && (
        <Modal title="实用工具" wide close={() => open(false)}>
          <div className="tools-grid">
            {tools.map(([id, title, desc, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  open(false)
                  go(id)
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
    </div>
  )
}
