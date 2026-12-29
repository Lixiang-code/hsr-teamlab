import { chars, identity } from '../engine/model'
import { outfitStars } from '../engine/teamBudget'
import type { Grade } from '../engine/relicTypes'
import type { Outfit } from '../engine/benchKits'
import type { FocusMember } from './RankMemberSearch'
import type { Lineup } from '../engine/lineups'

// 结果从多页缩至一行时，浏览器会把滚动条强制拉回页底。
// 筛选前保留当前视口所需的最小高度，避免开关跟着列表跳动。
export function keepFilterPosition(event: React.FormEvent<HTMLDivElement>) {
  const { target, currentTarget } = event
  if (!(target instanceof HTMLInputElement) || !target.closest('.rk-opt-controls,.so-bar')) return
  const top = currentTarget.getBoundingClientRect().top
  currentTarget.style.minHeight = window.scrollY ? Math.ceil(window.innerHeight - top) + 'px' : ''
}

export const normalizeSearch = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/lv|[.\s·•★&]/g, '')
    .replace(/瑕蝶/g, '遐蝶')

const aliases: Record<string, string[]> = {
  '1513': ['水砂'],
  '1512': ['水鸟'],
  '1511': ['虚照'],
  '1414': ['盾丹'],
  '1408': ['phainon', '白垩'],
  '1503': ['珍珠'],
}
const index = new Map(
  chars.map((c) => [c.id, [c.name, c.id, ...(aliases[c.id] ?? [])].map(normalizeSearch)]),
)
export const matchesMember = (id: string, term: string) =>
  index.get(id)?.some((name) => name.includes(term)) ?? false
export const exactMemberName = (id: string, term: string) => index.get(id)?.[0] === term
export const teamTerms = (query: string) =>
  query
    .normalize('NFKC')
    .split(/[\s,，、/]+/)
    .map(normalizeSearch)
    .filter(Boolean)

// 随榜单阵容对象释放，连续输入时复用标准化的队名。
const teamNames = new WeakMap<Lineup, string>()
// 四个位置均可检索，推荐入口的 focus 只影响角色页。用空格分开的条件必须同时成立。
export function matchesTeam(line: Lineup, terms: readonly string[]) {
  if (!terms.length) return true
  let name = teamNames.get(line)
  if (name === undefined) {
    name = normalizeSearch(line.name)
    teamNames.set(line, name)
  }
  return terms.every((term) => name.includes(term) || line.team.some((id) => matchesMember(id, term)))
}

// 星魂与角色形态一起保存，E0 不能与不限混同。筛选基于当前条目对应的胜出配装。
export function matchesSelected(
  line: Lineup,
  selected: FocusMember[] | undefined,
  grade: Grade,
  roles: Outfit = {},
) {
  return (
    !selected?.length ||
    selected.every(
      ({ id, star }) =>
        line.team.includes(id) && (star === undefined || outfitStars(id, grade, roles) === star),
    )
  )
}
export function readSelected(q: URLSearchParams, key = 'member', limit = 4) {
  const selected: FocusMember[] = []
  for (const token of q.getAll(key)) {
    const match = /^(\d{4})(?:-([0-6]))?$/.exec(token)
    if (!match || !index.has(match[1]) || selected.some((x) => identity(x.id) === identity(match[1])))
      continue
    selected.push(match[2] === undefined ? { id: match[1] } : { id: match[1], star: Number(match[2]) })
    if (selected.length >= limit) break
  }
  return selected
}
export function writeSelected(q: URLSearchParams, selected: FocusMember[] | undefined, key = 'member') {
  q.delete(key)
  for (const m of selected ?? []) q.append(key, m.id + (m.star === undefined ? '' : '-' + m.star))
}

export function RankToggle({
  checked,
  onChange,
}: {
  checked: boolean
  onChange: (absolute: boolean) => void
}) {
  return (
    <label className="rk-absolute" title="按当前档位和环境的全部队伍排名，计入派生队，筛选不改变名次">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      绝对排名
    </label>
  )
}
