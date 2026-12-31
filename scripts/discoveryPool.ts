import type { Lineup } from '../src/engine/lineups'
import { character, chars, identity } from '../src/engine/model'
import { profiles } from '../src/engine/profiles'
import { seasonOrder, type SeasonSnapshot } from '../src/engine/seasonRanking'
import type { SeasonTarget } from '../src/engine/seasonTargets'
import { starGroup } from '../src/engine/gradeStars'
import { budgetCap, outfitStars } from '../src/engine/teamBudget'
import { benchGrades } from '../src/engine/teamBench'
import { oceanOpening } from './oceanTeams'
import { relations, rosterKey, validatePool } from './scoutGroups'

type Input = {
  lines: Lineup[]
  history: SeasonSnapshot
  target: SeasonTarget
  tier: number
  cycle: number
  seen: string[]
}

// 允许登记为主输出的特例。纯供能、拉条、治疗不单独用来开池。
const carry = (id: string) =>
  profiles[id].role === '输出' || ['1004', '1111', '1504', '1507', '1510'].includes(id)
const sustain = (id: string) => profiles[id].role === '生存'
const groups = [
  ['1310', '1315', '1317', '8005', '1321', '1225', '1301', '1303'], // 击破和延迟
  ['1005', '1307', '1410', '1218', '1109', '1111', '1208'], // 持续伤害
  ['1504', '1507', '1513', '1220', '1223', '1305', '1112', '1224', '1304'], // 高频追击
  ['1407', '1413', '1404', '1409', '1415', '1205'], // 扣血和忆灵
  ['1213', '1015', '1501', '1306', '1515'], // 耗点和普攻
  ['1408', '1405', '1412', '1313', '1415', '1101'], // 战技复制和主动拉条
  ['1510', '1004', '1224', '1003', '8007', '1313'], // 助战协议
  ['1514', '1515', '1512', '1306'], // 普攻连线
]
function family(id: string) {
  const group = groups.findIndex((g) => g.includes(id))
  return group >= 0 ? 'group-' + group : character(id).path
}
function linked(a: string, b: string) {
  return (
    groups.some((group) => group.includes(a) && group.includes(b)) ||
    (character(a).path === '欢愉' && character(b).path === '欢愉')
  )
}

// 两支队共用主输出和一名队友时，尝试把各自的辅助和低成本搭档交叉组合。
// 只在少见搭配轮调换六选四的起点，保留原班底、经济组和第八个探索位。
function crossOpening(home: Lineup[], pool: string[], round: number) {
  const frequency = (id: string) => home.filter((l) => l.team.includes(id)).length
  const core = pool
    .slice(1)
    .filter((id) => !sustain(id))
    .sort((a, b) => frequency(b) - frequency(a))
  const pairs = new Map<string, Lineup['team']>()
  for (const mate of core) {
    const partners = new Set(home.filter((l) => l.team.includes(mate)).flatMap((l) => l.team.slice(1)))
    partners.delete(mate)
    const assists = [...partners]
      .filter((id) => profiles[id].role === '辅助')
      .sort((a, b) => frequency(a) - frequency(b))
    for (const support of assists) {
      for (const other of partners) {
        if (sustain(other) || profiles[other].role === '辅助' || starGroup(other) === '其他限定五星')
          continue
        if (home.some((l) => l.team.includes(support) && l.team.includes(other))) continue
        const team: Lineup['team'] = [pool[0], other, mate, support]
        const union = new Set([...pool, ...team])
        if (union.size <= 7 && new Set([...union].map(identity)).size === union.size)
          pairs.set(rosterKey(team), team)
      }
    }
  }
  if (pairs.size) return [...pairs.values()][round % pairs.size]
}

export function discoveryPool({ lines, history, target, tier, cycle, seen }: Input) {
  if (history.id !== target.id || !Array.isArray(history.rows[tier]) || !benchGrades[tier])
    throw Error('探索必须使用同关卡、同档位的赛季数据')
  if (!Number.isSafeInteger(cycle) || cycle < 0) throw Error('探索轮次应是非负整数')
  // 每四次交叉轮留一次给不会进入常规输出轮询的海瑟音。沿用同一场次预算和去重。
  if (cycle % 20 === 3) {
    const ocean = oceanOpening(lines, target, Math.floor(cycle / 20))
    if (ocean) return ocean
  }
  const byID = new Map(lines.map((l) => [l.id, l]))
  const keys = new Set<string>()
  const ranked = [...history.rows[tier]]
    .filter((r) => !r.pending && !r.screened && (r.samples ?? history.samples) > 0 && byID.has(r.id))
    .sort((a, b) => seasonOrder(target, a, b) || a.id.localeCompare(b.id))
    .map((r) => byID.get(r.id)!)
  // 排除同阵容的不同登记编号及换位，避免重复投票。暂未结算的队只作为搭配知识。
  const unique = (candidates: Lineup[]) =>
    candidates.filter((line) => {
      const key = rosterKey(line.team)
      if (keys.has(key)) return false
      keys.add(key)
      return true
    })
  const scored = unique(ranked.filter((l) => carry(l.team[0])))
  const visible = [...scored, ...unique(lines.filter((l) => carry(l.team[0])))]
  const { weight } = relations(visible, tier)
  const leads = [...new Set(visible.map((l) => l.team[0]).filter(carry))]
  const poolOfCarries = chars.map((c) => c.id).filter(carry)
  const missing = poolOfCarries.filter((id) => !leads.includes(id) && profiles[id].role === '输出')
  const useCount = (id: string) => seen.filter((x) => x === id).length
  const coverage = (id: string) => visible.filter((l) => l.team[0] === id).length
  const recent = seen.slice(-Math.min(3, Math.max(1, leads.length - 1)))
  // 五个主题轮换，避免总由同流派的榜首带队。保留低覆盖和独立探索机会。
  const turn = cycle % 5
  const high = [...new Set(scored.map((l) => l.team[0]).filter(carry))].slice(0, 10)
  let candidates = high.length ? high : leads
  let reason = '本关领先队'
  if (turn === 1 && candidates.length > 1) {
    const last = recent.at(-1) ?? candidates[0]
    const other = candidates.filter((id) => family(id) !== family(last))
    if (other.length) {
      candidates = other
      reason = '切换打法'
    }
  }
  if (turn === 2) {
    candidates = [...leads].sort((a, b) => coverage(a) - coverage(b))
    reason = '补充少见搭配'
  }
  if (turn === 3) reason = '交叉配队'
  if (turn === 4) {
    candidates = [...missing, ...leads]
    reason = '独立探索'
  }
  if (!candidates.length) candidates = missing.length ? missing : poolOfCarries
  const fresh = candidates.filter((id) => !recent.includes(id))
  const options = fresh.length ? fresh : candidates
  const lead = options.sort((a, b) => useCount(a) - useCount(b))[0]
  const home = visible.filter((l) => l.team[0] === lead)
  const best = home[0]
  const used = new Set<string>()
  const pool: string[] = []
  function add(id: string) {
    const owner = identity(id)
    if (used.has(owner) || pool.length >= 8) return
    if (sustain(id) && pool.some(sustain)) return
    used.add(owner)
    pool.push(id)
  }
  add(lead)
  best?.team.slice(1).forEach(add)
  const grade = benchGrades[tier]
  const cap = budgetCap(grade)
  const featured = best && history.rows[tier].find((r) => r.id === best.id && !r.pending)
  const starred = outfitStars(lead, grade, featured?.roles)
  // 二魂会给队友额外回合。留一席给巡猎三月七检验歼破和师父追击的联动。
  if (lead === '1510' && (starred >= 2 || cap !== undefined)) add('1224')
  const opening = turn === 2 && best ? crossOpening(home, pool, Math.floor(cycle / 5)) : undefined
  opening?.forEach(add)
  const peers = scored.filter(
    (l) =>
      l !== best &&
      (l.team[0] === lead ||
        linked(l.team[0], lead) ||
        (!best && character(l.team[0]).path === character(lead).path) ||
        (best && l.team.filter((id) => best.team.includes(id)).length >= 2)),
  )
  const different = peers.find((l) => l.style !== best?.style)
  const alternative =
    turn === 3 && best
      ? peers.find((l) => l.team[0] !== lead && l.team.slice(1).some((id) => !best.team.includes(id)))
      : undefined
  const crosses = [
    ...new Set([...(alternative ? [alternative] : []), ...(different ? [different] : []), ...peers]),
  ].slice(0, 4)
  const support = new Set(crosses.flatMap((l) => l.team.slice(1)))
  const lifts = ['1512', '1313', '1306', '1101', '8007']
  const batteries = ['1202', '1217', '1401', '1512']
  const general = [
    '1512',
    '1313',
    '1306',
    '1403',
    '1101',
    '1303',
    '1202',
    '8007',
    '1409',
    '1414',
    '1217',
  ]
  const candidatesForSeat = chars
    .map((c) => c.id)
    .filter(
      (id) =>
        id !== lead &&
        (profiles[id].role !== '输出' ||
          linked(lead, id) ||
          home.some((l) => l.team.slice(1).includes(id))),
    )
  const playable = (id: string) => !used.has(identity(id)) && (!sustain(id) || !pool.some(sustain))
  const strength = (id: string) => {
    const votes = crosses.reduce((n, l, i) => n + (l.team.slice(1).includes(id) ? 3 / (1 + i) : 0), 0)
    const fit = weight(id, lead) + pool.slice(1).reduce((n, y) => n + weight(id, y) * 0.18, 0)
    const complement =
      Number(!pool.some((x) => lifts.includes(x)) && lifts.includes(id)) +
      Number(!pool.some((x) => batteries.includes(x)) && batteries.includes(id))
    return (
      2 * fit +
      votes +
      2 * Number(linked(lead, id)) +
      Number(general.includes(id)) * (best ? 0.2 : 1.8) +
      complement +
      Number(sustain(id) && (tier === 0 || tier === 3)) * 1.5
    )
  }
  function rankedSeats() {
    return candidatesForSeat
      .filter(playable)
      .map((id) => ({ id, score: strength(id) }))
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
      .map((x) => x.id)
  }
  const addIf = (id?: string) => {
    if (id) add(id)
  }
  // 同档中省下队友本体的成本，可能刚好让主输出开启二魂、六魂或穿上专光。
  // 保留高分原队的相对站位，替补只从有技能联动、同行证据或通用辅助里选。
  if (cap !== undefined) {
    const cheap = (id: string) => starGroup(id) !== '其他限定五星'
    const enough = cap === 4 ? 3 : 1
    for (const id of rankedSeats()) {
      if (pool.length >= 7 || pool.slice(1).filter(cheap).length >= enough) break
      if (cheap(id) && (linked(lead, id) || support.has(id) || general.includes(id))) add(id)
    }
    if (pool.length === 7) addIf(rankedSeats().find(sustain))
  }
  addIf(rankedSeats().find((id) => support.has(id)))
  addIf(rankedSeats().find(sustain))
  while (pool.length < 7) {
    const first = rankedSeats()[0]
    if (!first) break
    add(first)
  }
  // 第八席优先尝试主输出没有用过、但在相关队或技能联动中有依据的成员。
  const available = rankedSeats()
  const unseen = available.filter(
    (id) =>
      !home.some((l) => l.team.includes(id)) &&
      (linked(lead, id) || support.has(id) || lifts.includes(id) || batteries.includes(id)),
  )
  const choices = unseen.length ? unseen : available.slice(0, 6)
  if (choices.length) add(choices[Math.floor(cycle / 5) % choices.length])
  const required = [lead]
  validatePool(pool, required)
  const why = [
    target.season,
    target.label,
    reason,
    character(lead).name +
      (cap === undefined
        ? ' E' + starred
        : ' · 全队 ' + cap + ' 金' + (featured ? ' · 参考 E' + starred : '')),
    best ? '参考 ' + best.name : '暂无主输出阵容',
    '探索位 ' + character(pool.at(-1)!).name,
  ].join(' · ')
  return { pool, required, why, opening }
}
