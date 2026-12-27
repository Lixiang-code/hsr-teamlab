import { chars } from '../engine/model'
import type { Lineup } from '../engine/lineups'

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
export const teamTerms = (query: string) =>
  query
    .normalize('NFKC')
    .split(/[\s,，、/]+/)
    .map(normalizeSearch)
    .filter(Boolean)

// 四个位置均可检索，推荐入口的 focus 只影响角色页。用空格分开的条件必须同时成立。
export function matchesTeam(line: Lineup, terms: readonly string[]) {
  return terms.every(
    (term) =>
      line.team.some((id) => matchesMember(id, term)) || normalizeSearch(line.name).includes(term),
  )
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
