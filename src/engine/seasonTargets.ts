import type { Lineup } from './lineups'
import { character } from './model'
import { getStage } from './stages'
import type { Mode } from './stageTypes'

export type SeasonTarget = {
  id: string
  mode: Mode
  season: string
  label: string
  maxScore?: number
  goal?: number
}

// 4.8 已接入的最高难度节点。虚构、末日的建议线取三星总分平摊，实际奖励看多队合计。
// 混沌沿用单队 5 轮比较，按 spentCycles 判断 0T，不给半场单独算星。
export const seasonTargets: SeasonTarget[] = [
  { id: 'hall-1037-upper', mode: 'moc', season: '漆黑残响', label: '上半' },
  { id: 'hall-1037-lower', mode: 'moc', season: '漆黑残响', label: '下半' },
  { id: 'hall-1037-third', mode: 'moc', season: '漆黑残响', label: '星启第三队' },
  ...['upper', 'lower', 'third'].map((side, i) => ({
    id: 'pf-2028-4-' + side,
    mode: 'pf' as const,
    season: '虚事成理',
    label: ['上半', '下半', '星启第三队'][i],
    maxScore: 40000,
    goal: 30000,
  })),
  ...['节点一', '节点二', '星启第三队'].map((label, i) => ({
    id: 'as-3023-4-' + (i + 1),
    mode: 'as' as const,
    season: '兵锋仙客',
    label,
    maxScore: 4000,
    goal: 3300,
  })),
  ...['骑士一', '骑士二', '骑士三', '王棋', '绝境'].map((label, i) => ({
    id: ['peak-12-1', 'peak-12-2', 'peak-12-3', 'king-48-normal', 'king-48-plight'][i],
    mode: 'king' as const,
    season: '喜笑与悲泣',
    label,
    maxScore: i === 4 ? 1 : 3,
    goal: i === 4 ? 1 : 3,
  })),
]

// 国服交接窗口。开服前可以让动态发布器继续展示仍可挑战的节点。
export const asRollover = Date.parse('2026-12-28T04:00:00+08:00')
export const outgoingTargets = seasonTargets.map((t) =>
  t.mode === 'as' ? { ...t, id: t.id.replace('as-3023-', 'as-3022-'), season: '领航冥茫' } : t,
)
export function publishedTargets() {
  return typeof process !== 'undefined' &&
    process.env.BOARD_TRANSITION === '1' &&
    Date.now() < asRollover
    ? outgoingTargets
    : seasonTargets
}

// 只决定先试哪一项，保留本节点全部正式选项做比较。末日的 none 是空白对照。
export function seasonChoices(target: SeasonTarget, line: Lineup): (string | undefined)[] {
  const stage = getStage(target.id)
  if (!stage || stage.mode !== target.mode) throw Error('未登记的赛期节点 ' + target.id)
  const choices = stage.choices?.map((c) => c.key).filter((key) => key !== 'none')
  if (!choices?.length) return [undefined]

  const lead = line.team[0]
  const team = line.team.map(character)
  const joy = team.filter((c) => c.path === '欢愉').length
  const memory = team.filter((c) => c.path === '记忆').length
  const spirit = ['1402', '1407', '1413'].includes(lead)
  const basic = ['1205', '1213', '1402', '1514', '1515'].includes(lead)
  let first: string
  if (target.mode === 'pf') {
    first = joy ? 'euphoria' : spirit || memory >= 2 ? 'riddle' : 'delirium'
  } else if (target.mode === 'king') {
    first = joy && (team[0].path === '欢愉' || joy >= 2) ? 'chortle' : basic ? 'cleanup' : 'navigator'
  } else if (target.id === 'as-3023-4-1') {
    first = joy ? '3111083' : memory >= 3 ? '3111080' : '3111084'
  } else if (target.id === 'as-3023-4-2') {
    const breaking = line.team.some((id) => ['1321', '1225', '8005'].includes(id))
    first = breaking ? '3111019' : basic ? '3111041' : '3111092'
  } else if (target.id === 'as-3023-4-3') {
    first = joy
      ? '3111089'
      : team[0].element === '物理'
        ? '3111068'
        : team.some((c) => ['风', '雷'].includes(c.element))
          ? '3111093'
          : '3111068'
  } else if (target.id === 'as-3022-4-1') {
    // 魔法时间按队中欢愉人数生效，金钱帝国只奖励首位的欢愉技。
    first = joy === 4 ? '3111094' : team[0].path === '欢愉' ? '3111095' : '3111096'
  } else if (target.id === 'as-3022-4-2') {
    // 攻无不克只作用于忆灵。破竹之势的击破效率也能用于非战技主攻。
    first = spirit
      ? '3111065'
      : ['1015', '1401', '1405', '1508', '1510'].includes(lead)
        ? '3111066'
        : '3111067'
  } else {
    // 喜上眉梢需要欢愉角色，才藻富赡仅降低风雷抗性。
    first = joy ? '3111089' : ['风', '雷'].includes(team[0].element) ? '3111093' : '3111092'
  }
  return choices.includes(first) ? [first, ...choices.filter((key) => key !== first)] : choices
}
