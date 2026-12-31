import { character, chars, identity, template } from '../src/engine/model'
import type { Lineup } from '../src/engine/lineups'
import { profiles } from '../src/engine/profiles'
import { exRanks } from '../src/engine/exRank'
import { poolGroups } from '../src/engine/poolTeams'
import { gradeStars, starGroup } from '../src/engine/gradeStars'
import { budgetCap } from '../src/engine/teamBudget'
import { benchGrades } from '../src/engine/teamBench'

export type SearchMethod = 'directed' | 'five' | 'full' | 'random' | 'enumerate'
export type Quartet = Lineup['team']
export const rosterKey = (ids: string[]) => [...ids].sort().join('-')

// 形态不同即为不同候选。仅做组内合法性检查和多队避让时才合并身份。
export function validatePool(pool: string[], required: string[]) {
  if (pool.length < 4 || new Set(pool).size !== pool.length || pool.some((id) => !character(id)))
    throw Error('候选至少四人，角色编号须有效且形态不重复')
  if (new Set(pool.map(identity)).size < 4) throw Error('候选身份不足四人')
  if (
    required.length > 4 ||
    required.some((id) => !pool.includes(id)) ||
    new Set(required.map(identity)).size !== required.length
  )
    throw Error('必选成员须在池中，最多四人且身份互不冲突')
}

export function propose(team: Quartet): Lineup {
  const ex = team.filter((id) => Object.hasOwn(exRanks, id))
  const roles = team.map((id) => profiles[id].role)
  const sustain = roles.includes('生存')
  // 飞霄带队时貊泽靠猎物追击供飞黄。貊泽自己带队、或另有输出时仍按原定位。
  const multi =
    roles.filter((role, i) => role === '输出' && !(team[0] === '1220' && team[i] === '1223')).length >=
    2
  const names = team.map((id) => character(id).name)
  return {
    id: 'scout-' + team.join('-'),
    name: names[0] + ' · ' + names.slice(1).join(' / '),
    team,
    why: '后台探索的' + (sustain ? '带生存' : '无生存') + '组合。按该站位复核秘技、关卡增益和配装。',
    ...(sustain ? {} : { style: multi ? ('duo' as const) : ('rush' as const) }),
    ...(ex.length ? { ex } : {}),
  }
}

// 每条关联只排试跑顺序。得分、命中及淘汰均来自后续模拟。
const linked = [
  ['1510', '1224', '1004', '1003'], // 歼破协议
  ['1504', '1513', '1507', '1220', '1223'], // 高频追击
  ['1317', '1315', '1321', '1225', '8005', '1310'], // 击破
  ['1005', '1307', '1410', '1218'], // 持续伤害
  ['1410', '1415'], // 海洋之诗
  ['1407', '1413', '1409', '1415'], // 生命与忆灵
  ['1501', '1213', '1306', '1015'], // 战技点
  ['1514', '1515', '1512'], // 普攻连线
]

export function relations(visible: Lineup[], tier: number) {
  const pairs = new Map<string, number>()
  const key = (a: string, b: string) => (a < b ? a + '/' + b : b + '/' + a)
  // 已按该关卡、档位的公开成绩排序，同行证据使用对数压缩，避免热门辅助垄断。
  visible.forEach(({ team }, rank) => {
    for (const [i, a] of team.entries()) {
      for (const b of team.slice(i + 1)) {
        const pair = key(a, b)
        pairs.set(pair, (pairs.get(pair) ?? 0) + 1 + 4 / (1 + rank))
      }
    }
  })
  const weights = new Map<string, number>()
  function weight(a: string, b: string) {
    const token = key(a, b)
    const cached = weights.get(token)
    if (cached !== undefined) return cached
    let n = Math.log1p(pairs.get(token) ?? 0)
    if (linked.some((g) => g.includes(a) && g.includes(b))) n += 1.1
    if (character(a).path === '欢愉' && character(b).path === '欢愉') n += 1.2
    if (token === '1224/1510') {
      const grade = benchGrades[tier]
      if (gradeStars('1510', grade) >= 2) n += 1.8
      else if (budgetCap(grade) !== undefined) n += 1 // 可通过同队免费角色释放的预算进入二魂分支。
    }
    if (profiles[a].role === '生存' && profiles[b].role === '生存') n -= 3
    weights.set(token, n)
    return n
  }
  function priority(ids: string[]) {
    let n = 0
    for (const [i, a] of ids.entries()) for (const b of ids.slice(i + 1)) n += weight(a, b)
    return n
  }
  return { weight, priority }
}

export function automaticPool(
  visible: Lineup[],
  required: string[],
  tier: number,
  seed: number,
  avoid: string[],
) {
  const blocked = new Set(avoid.map(identity))
  const available = chars.map((c) => c.id).filter((id) => !blocked.has(identity(id)))
  if (new Set(available.map(identity)).size < 4) throw Error('避让名单移除后有效候选不足四人')
  const leads = [...new Set(visible.map((l) => l.team[0]).filter((id) => available.includes(id)))]
  const anchors = required.length
    ? required
    : [leads.length ? leads[seed % leads.length] : available[0]]
  const { weight } = relations(visible, tier)
  const others = available.filter((id) => !anchors.includes(id))
  const scores = new Map(others.map((id) => [id, anchors.reduce((v, x) => v + weight(x, id), 0)]))
  others.sort((a, b) => scores.get(b)! - scores.get(a)!)
  const pool = [...anchors, ...others.slice(0, 10)]
  // 同轮另外两席独立轮询，覆盖历史上少见的拍档。
  const rest = others.slice(10)
  for (let j = 0; j < Math.min(rest.length, 2); ++j) pool.push(rest[(seed + j) % rest.length])
  return pool
}

export function* enumerate(pool: string[], required: string[]) {
  // 仅作小名单全枚举对照。槽位固定为候选顺序。
  for (let a = 0; a < pool.length - 3; a++)
    for (let b = a + 1; b < pool.length - 2; b++)
      for (let c = b + 1; c < pool.length - 1; c++)
        for (let d = c + 1; d < pool.length; d++) {
          const team: Quartet = [pool[a], pool[b], pool[c], pool[d]]
          if (new Set(team.map(identity)).size === 4 && required.every((id) => team.includes(id)))
            yield team
        }
}

export class Groups {
  private readonly seen = new Set<string>()
  private readonly tried = new Set<string>()
  private readonly visible: Quartet[]
  private readonly affinity: ReturnType<typeof relations>
  private readonly economy?: Quartet
  private readonly coverage = new Map<string, number>()
  private readonly members
  private starts = 0
  private randomState: number
  private random() {
    this.randomState = (Math.imul(this.randomState, 1664525) + 1013904223) >>> 0
    return this.randomState / 0x100000000
  }
  constructor(
    private readonly pool: string[],
    private readonly required: string[],
    source: Lineup[],
    tier: number,
    seed: number,
    private readonly method: Exclude<SearchMethod, 'enumerate'>,
    private readonly opening?: Quartet,
  ) {
    this.randomState = seed
    this.members = new Map(pool.map((id) => [id, template(id)]))
    this.affinity = relations(source, tier)
    // 从四限定种子单换、双换均看不到三名免费队友。给锁定主输出的小池一个独立起点。
    if (
      method === 'directed' &&
      pool.length > 6 &&
      required.length === 1 &&
      required[0] === pool[0] &&
      budgetCap(benchGrades[tier]) !== undefined
    ) {
      const lead = required[0]
      const ids = [lead]
      const ranked = pool
        .slice(1)
        .filter((id) => starGroup(id) !== '其他限定五星')
        .sort((a, b) => this.affinity.weight(lead, b) - this.affinity.weight(lead, a))
      for (const id of ranked) {
        if (ids.some((a) => identity(a) === identity(id))) continue
        if (profiles[id].role === '生存' && ids.some((a) => profiles[a].role === '生存')) continue
        ids.push(id)
        if (ids.length === 4) break
      }
      if (ids.length === 4) this.economy = pool.filter((id) => ids.includes(id)) as Quartet
    }
    this.visible = source
      .filter(
        (l) => l.team.every((id) => pool.includes(id)) && required.every((id) => l.team.includes(id)),
      )
      .map((l) => l.team)
    if (
      method === 'directed' &&
      opening &&
      opening.every((id) => pool.includes(id)) &&
      required.every((id) => opening.includes(id))
    )
      this.visible.unshift(opening)
  }

  private restart() {
    const ids = [...this.required]
    const options = this.pool.map((id) => ({ id, order: this.random() }))
    const novelty = ({ id, order }: (typeof options)[number]) =>
      this.method === 'random'
        ? order
        : order * 2 +
          ids.reduce((sum, a) => sum + this.affinity.weight(id, a), 0) -
          Math.log1p(this.coverage.get(id) ?? 0)
    while (ids.length < 4) {
      let first = '',
        best = -Infinity
      for (const x of options) {
        if (ids.some((a) => identity(a) === identity(x.id))) continue
        const score = novelty(x)
        if (score > best) {
          first = x.id
          best = score
        }
      }
      ids.push(first)
    }
    return ids as Quartet
  }

  // 每四组依次选历史起点、前两支领先队和独立起点。
  private start(frontier: Quartet[], attempt: number) {
    const step = this.starts++
    if (this.method === 'random' || attempt > 5 || step % 4 === 3) return this.restart()
    if (step % 4 === 0) return this.visible[Math.floor(step / 4)] ?? this.restart()
    if (step === 1 && this.economy) return this.economy
    return frontier[(step % 4) - 1] ?? this.visible[step] ?? this.restart()
  }

  private additions(seed: Quartet): string[] | undefined {
    const rest = this.pool.filter((id) => !seed.includes(id))
    if (!rest.length) return []
    const scores = rest.map((id) =>
      this.method === 'random'
        ? this.random()
        : seed.reduce((sum, x) => sum + this.affinity.weight(id, x), 0) -
          Math.log1p(this.coverage.get(id) ?? 0),
    )
    let best: string[] | undefined
    let priority = -Infinity
    const consider = (pair: string[], rank: number) => {
      if (rank > priority && !this.tried.has(rosterKey([...seed, ...pair]))) {
        best = pair
        priority = rank
      }
    }
    for (const [i, a] of rest.entries()) {
      if (this.method === 'five' || rest.length === 1) {
        consider([a], scores[i])
        continue
      }
      for (let j = i + 1; j < rest.length; j++) {
        const b = rest[j]
        const bonus = this.method === 'random' ? 0 : 2 * this.affinity.weight(a, b)
        consider([a, b], scores[i] + scores[j] + bonus)
      }
    }
    return best
  }

  next(frontier: Quartet[]) {
    for (let attempt = 0; attempt < 20; attempt++) {
      const seed = this.start(frontier, attempt)
      const extra = this.additions(seed)
      if (!extra) continue
      const batch = this.pool.filter((id) => seed.includes(id) || extra.includes(id))
      const token = rosterKey(batch)
      if (this.tried.has(token)) continue
      this.tried.add(token)
      for (const id of batch) this.coverage.set(id, (this.coverage.get(id) ?? 0) + 1)
      const teams: Quartet[] = []
      for (const pos of poolGroups(
        batch.map((id) => this.members.get(id)!),
        this.required,
      )) {
        const team = pos.map((i) => batch[i]) as Quartet
        const k = rosterKey(team)
        if (this.seen.has(k)) continue
        this.seen.add(k)
        teams.push(team)
      }
      if (!teams.length) continue
      if (this.method !== 'random') {
        const value = (team: Quartet) =>
          this.affinity.priority(team) +
          (extra.length === 2 && extra.every((id) => team.includes(id))
            ? this.affinity.weight(extra[0], extra[1])
            : 0)
        const scores = new Map(teams.map((t) => [t, value(t)]))
        teams.sort((a, b) => scores.get(b)! - scores.get(a)!)
        if (seed === this.economy || seed === this.opening) {
          const i = teams.findIndex((t) => rosterKey(t) === rosterKey(seed))
          if (i > 0) teams.unshift(...teams.splice(i, 1))
        }
      }
      return { teams, seed, extra }
    }
  }
}
