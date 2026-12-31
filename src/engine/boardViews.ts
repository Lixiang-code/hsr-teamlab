import type { BenchData, BenchRow, TierMark, RecordMode, RoleStat } from './teamBench'

// 文件名也是传输协议。固定分桶让新增队伍不改变其他队伍详情的下载地址。
export const viewPattern =
  /^(?:(?:rank|roles)-[0-3]-[0-3]|estimate-[0-3]|(?:team|fits)-(?:[0-9]|[12][0-9]|3[01])|node-[0-3]-(?:hall|as|king|peak|pf)-[a-z0-9-]+|catalog)\.json$/
export function bucket(id: string) {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) >>> 0
  return h % 32
}

type Entry<T> = { id: string; main: T; base?: T; gold?: T }
type Score = { result: RecordMode; score: number; mark: number; pending?: boolean; picks?: number[] }
type Stats = [RoleStat | null, RoleStat | null]
export type RankPage = Pick<
  BenchData,
  'version' | 'samples' | 'anchors' | 'seed' | 'referenceCount'
> & {
  tier: number
  mode: number
  rows: Entry<Score>[]
}
export type RolePage = { tier: number; mode: number; rows: Entry<Stats>[] }

function values<T>(
  row: BenchRow,
  tier: number,
  select: (m: TierMark, picks?: number[]) => T,
): Entry<T> {
  const mark = row.tiers[tier]
  const pair = mark.variants
  return {
    id: row.id,
    main: select(mark),
    base: pair && select(pair.base.mark, pair.base.picks),
    gold: pair && select(pair.gold.mark, pair.gold.picks),
  }
}

export function rankPage(data: BenchData, tier: number, mode: number): RankPage {
  const { version, samples, anchors, seed, referenceCount } = data
  return {
    version,
    samples,
    anchors,
    seed,
    referenceCount,
    tier,
    mode,
    rows: data.rows.map((row) =>
      values(row, tier, (m, picks) => ({
        result: m.modes[mode],
        score: m.score,
        mark: m.marks[mode],
        pending: m.pending,
        picks,
      })),
    ),
  }
}
export function rolePage(data: BenchData, tier: number, mode: number): RolePage {
  return {
    tier,
    mode,
    rows: data.rows.map((row) =>
      values<Stats>(row, tier, (m) => [m.roles?.[mode] ?? null, m.roles?.[mode + 4] ?? null]),
    ),
  }
}

// 列表只读当前档、所选靶的分项。其余下标留空，仅综合排行合并四个靶。
// 完整详情独立读取，绝不把局部数据传给配装、回放或全局成绩缓存。
export function mergeRanks(
  pages: RankPage[],
  stats: RolePage[],
  ids: string[],
  tier: number,
  mode: number,
): BenchData {
  const first = pages[0]
  if (
    !first ||
    first.anchors.length !== 4 ||
    pages.length !== (mode < 0 ? 4 : 1) ||
    (stats.length && stats.length !== pages.length)
  )
    throw Error('榜单分项缺失')
  for (const [i, page] of pages.entries()) {
    const target = mode < 0 ? i : mode
    if (
      page.tier !== tier ||
      page.mode !== target ||
      page.rows.length !== ids.length ||
      page.version !== first.version ||
      page.samples !== first.samples ||
      page.anchors.some((a, j) => !Number.isFinite(a) || a <= 0 || a !== first.anchors[j]) ||
      (stats.length &&
        (stats[i].mode !== target || stats[i].tier !== tier || stats[i].rows.length !== ids.length))
    )
      throw Error('榜单分项不匹配')
  }
  const rows = ids.map((id, index): BenchRow => {
    function read(key: 'main' | 'base' | 'gold') {
      const modes: RecordMode[] = []
      const marks: number[] = []
      const roles: (RoleStat | null)[] = []
      const ref = first.rows[index][key]!
      for (const [n, page] of pages.entries()) {
        const part = page.rows[index][key]
        if (
          page.rows[index].id !== id ||
          !part ||
          !Number.isFinite(part.result.front) ||
          !part.result.sprint ||
          !!page.rows[index].base !== !!page.rows[index].gold ||
          !!page.rows[index].base !== !!first.rows[index].base ||
          (key !== 'main' &&
            (part.picks?.length !== 10 ||
              part.picks.some((k, i) => !Number.isSafeInteger(k) || k < 0 || k !== ref.picks?.[i])))
        )
          throw Error('榜单候选不匹配')
        modes[page.mode] = part.result
        marks[page.mode] = part.mark
        if (stats.length) {
          const stat = stats[n].rows[index]
          if (stat.id !== id || !stat[key]) throw Error('角色分项不匹配')
          roles[page.mode] = stat[key][0]
          roles[page.mode + 4] = stat[key][1]
        }
      }
      // 排序一律用原始均伤和全榜标尺重算，不使用取整的展示分。
      const mark: TierMark = {
        modes,
        roles,
        pending: ref.pending,
        pressure: [],
        marks,
        score: ref.score,
      }
      return { mark, picks: ref.picks! }
    }
    const { mark } = read('main')
    if (first.rows[index].base) mark.variants = { base: read('base'), gold: read('gold') }
    const tiers: TierMark[] = []
    tiers[tier] = mark
    return { id, tiers, specialties: [] }
  })
  const { version, samples, anchors, seed, referenceCount } = first
  return { version, samples, anchors, seed, referenceCount, rows }
}
