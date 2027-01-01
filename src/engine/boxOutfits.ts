import { amphoreusParams } from './amphoreusItems'
import { boxConeScores, type BoxConeTable } from './boxConeScores'
import { adjustBoxCrit } from './boxCrit'
import { pointLimit } from './capacity'
import { conesFor } from './conePlans'
import { singleCopy } from './coneTypes'
import { character, cones, configSchema, resolve, version, type Config, type Member } from './model'
import { boxConeCount, coneCategory, parseBox, type PersonalBox } from './personalBox'
import { getStage } from './stages'
import { val } from './starNotes'

const gear = new Map(cones.map((c) => [c.id, c]))
const mushroom = '21064'
const byPath = new Map<string, string[]>()
for (const c of cones) {
  if (!coneCategory(c.id)) continue
  const ids = byPath.get(c.path) ?? []
  ids.push(c.id)
  byPath.set(c.path, ids)
}

// 腾荒可牺牲被动换攻击白值。固定门槛，避免新增光锥改变旧候选。
export function baseOnlyCone(id: string, cone: string) {
  const c = gear.get(cone)
  return id === '1414' && !!c && c.path !== '存护' && c.rarity === 5 && c.atk >= 582.12
}

const drakeOptions = [
  ...byPath.get('存护')!,
  ...cones.filter((c) => baseOnlyCone('1414', c.id)).map((c) => c.id),
]

// 战前单次战技对一名队友的新盾，不含战内加攻、旧盾或龙灵叠盾。
export function drakePanel(member: Member): { atk?: number; shield?: number } {
  if (member.id !== '1414') return {}
  const u = resolve(member)
  const bonus =
    (member.set1 === '128' || member.set2 === '128' ? 10 : 0) +
    (member.set1 === member.set2 ? (member.set1 === '128' ? 12 : member.set1 === '103' ? 20 : 0) : 0) +
    (u.passive === '21053' ? amphoreusParams(u.passive, u.rank)[0] : 0)
  return {
    atk: Math.round(u.atk),
    shield: Math.round((u.atk * val(u, 'skill') + val(u, 'skill', 1)) * (1 + bonus / 100)),
  }
}

type Option = {
  cone: string
  rank: number
  stock: string
  count: number
  score: number
  original: number
  unmeasured: boolean
  revisit: boolean
  offPath: boolean
}

function choices(m: Member, box: PersonalBox, table: BoxConeTable | undefined, target: string) {
  const role = m.relicRole ?? 'main'
  const group = table && target ? boxConeScores(table, m.id, role, target) : undefined
  const path = character(m.id).path
  const plan = conesFor(m.id, role)
  const preferred = [m.cone, plan.high, plan.mid, plan.low]
  const out: Option[] = []
  for (const cone of m.id === '1414' ? drakeOptions : byPath.get(path)!) {
    const offPath = baseOnlyCone(m.id, cone)
    const single = singleCopy(cone)
    const order = preferred.indexOf(cone)
    for (let rank = 5; rank >= 1; rank--) {
      const n = boxConeCount(box, cone, rank)
      if (!n) continue
      // 异命途只吃白值。正常光锥缺少实测叠影时不套用相邻叠影成绩。
      const ref = group?.options.find((o) => o.cone === cone && (offPath || o.rank === rank))
      out.push({
        cone,
        rank,
        stock: single ? cone : cone + '/' + rank,
        count: single ? 1 : n,
        offPath,
        score: ref?.relative ?? (!group && order >= 0 ? preferred.length - order : 0),
        original: cone !== m.cone ? 0 : rank === m.rank ? 2 : 1,
        unmeasured: !!group && !ref,
        revisit: !ref || ref.revisit,
      })
    }
  }
  return out.sort(
    (a, b) =>
      b.score - a.score ||
      Number(b.cone === mushroom) - Number(a.cone === mushroom) ||
      Number(b.count === Infinity) - Number(a.count === Infinity) ||
      b.original - a.original ||
      b.rank - a.rank,
  )
}

// 按光锥逐份分配。每个位置只需四个不同库存，其余三人最多占满其中三个。
// 16 个掩码表示哪些位置已配好，保留各自的最高总参考分，不展开四人笛卡尔积。
function assign(pools: Option[][], original = false) {
  const ordered = original ? pools.map((p) => p.slice().sort((a, b) => b.original - a.original)) : pools
  const first = ordered.map((p) => p[0])
  if (first.every((o) => o.count >= 4 || first.filter((t) => t.stock === o.stock).length <= o.count))
    return first
  const stocks = new Map<string, { count: number; uses: [number, Option][] }>()
  for (const [i, options] of ordered.entries()) {
    const seen = new Set<string>()
    for (const o of options) {
      if (seen.has(o.stock)) continue
      seen.add(o.stock)
      let s = stocks.get(o.stock)
      if (!s) stocks.set(o.stock, (s = { count: o.count, uses: [] }))
      s.uses.push([i, o])
      if (seen.size === 4) break
    }
  }
  type Pick = { matched: number; score: number; slots: Option[] }
  const best: (Pick | undefined)[] = Array(16)
  best[0] = { matched: 0, score: 0, slots: [] }
  for (const { count, uses } of stocks.values()) {
    for (let k = 0; k < Math.min(count, uses.length); k++) {
      for (let mask = 14; mask >= 0; mask--) {
        const prev = best[mask]
        if (!prev) continue
        for (const [i, o] of uses) {
          const next = mask | (1 << i)
          if (next === mask) continue
          const old = best[next],
            matched = prev.matched + (original ? o.original : 0),
            score = prev.score + o.score
          if (old && (old.matched > matched || (old.matched === matched && old.score >= score)))
            continue
          const slots = prev.slots.slice()
          slots[i] = o
          best[next] = { matched, score, slots }
        }
      }
    }
  }
  return best[15]?.slots
}

export function boxOutfits(
  config: Config,
  box: PersonalBox,
  scores: BoxConeTable | undefined,
  limit: number,
  reserved?: readonly Pick<Member, 'cone' | 'rank'>[],
  // 虚空抽卡需要明确试穿新增光锥，即使该叠影尚无参考分或不是首选。
  wear?: { slot: number; cone: string; rank: number },
): Config[] {
  if (!Number.isInteger(limit) || limit < 1) return []
  const clean = configSchema.safeParse(config).data
  if (!clean || !parseBox(box) || clean.team.some((m) => m.mode !== 'gear' || !box.heroes[m.id]))
    return []
  const { warehouse, tactic, ...base } = clean
  const mode = getStage(clean.encounter?.challenge)?.mode ?? (clean.encounter?.moc ? 'moc' : undefined)
  const table = scores?.complete && scores.version === version ? scores : undefined
  const members = clean.team.map((m) => ({
    ...m,
    ...box.heroes[m.id],
    eidolonPinned: true,
    conePinned: true,
  }))
  const pools = members.map((m) => choices(m, box, table, mode ? 'rating-' + mode : ''))
  if (wear)
    pools[wear.slot] = pools[wear.slot].filter((o) => o.cone === wear.cone && o.rank === wear.rank)
  const unrestricted = reserved && assign(pools)
  // 整套入围后，按另外几路实际穿戴扣库存。任务锥不在 box.cones 中，也必须扣除。
  if (reserved) {
    const used = new Map<string, number>()
    for (const { cone, rank } of reserved) {
      const key = singleCopy(cone) ? cone : cone + '/' + rank
      used.set(key, (used.get(key) ?? 0) + 1)
    }
    for (const [i, pool] of pools.entries()) {
      for (const o of pool) o.count -= used.get(o.stock) ?? 0
      pools[i] = pool.filter((o) => o.count > 0)
    }
  }
  const best = assign(pools)
  if (!best) return []
  const seen = new Set<string>(),
    adjusted = new Map<Option, Member>(),
    result: Config[] = []
  function add(picks?: Option[]) {
    if (!picks || result.length >= limit) return
    const key = picks.map((o) => o.cone + '/' + o.rank).join(',')
    if (seen.has(key)) return
    seen.add(key)
    const team = members.map((m, i) => {
      const p = picks[i]
      let member = adjusted.get(p)
      if (!member) {
        member = adjustBoxCrit({ ...m, cone: p.cone, rank: p.rank }, members)
        adjusted.set(p, member)
      }
      return member
    })
    result.push({ ...base, team, sp: Math.min(base.sp, pointLimit(team)) })
  }
  add(best)
  if (reserved) {
    // 参考分来自不同队伍。同命途多人互换专锥时，另保留一套优先使用本人高配推荐的方案。
    // 原配匹配度每人至多 2。先比较高配推荐的件数，再比较与原配接近程度、参考分。
    const bonus = members.length * 2 + 1
    const preferred = pools.map((pool, i) => {
      const m = members[i]
      const high = conesFor(m.id, m.relicRole).high
      return pool.map((o) => ({ ...o, original: (o.cone === high ? bonus : 0) + o.original }))
    })
    add(assign(preferred, true))
    // 别路用锥不影响首选时只需核对首选和高配推荐，避免为每路重复扩展换锥。
    if (unrestricted?.every((o, i) => o === best[i])) return result
  }
  if (result.length >= limit) return result
  const drake = members.findIndex((m) => m.id === '1414')
  // 同一道具被队友占用时，固定试穿者，再为其余位置重新分配。
  function force(i: number, o: Option) {
    if (best![i] !== o && result.length < limit) add(assign(pools.map((p, j) => (i === j ? [o] : p))))
  }
  let off: Option | undefined
  if (drake >= 0) {
    // 异命途只看攻击白值就能找出其中最厚的盾，不必逐件构造完整面板。
    for (const o of pools[drake])
      if (o.offPath && (!off || gear.get(o.cone)!.atk > gear.get(off.cone)!.atk)) off = o
    let max = 0,
      shield: Option | undefined
    for (const o of pools[drake]) {
      if (o.offPath && o !== off) continue
      const n = drakePanel({ ...members[drake], cone: o.cone, rank: o.rank }).shield!
      if (n > max) {
        shield = o
        max = n
      }
    }
    if (shield) force(drake, shield)
  }
  // 一份不占其他队稀有库存的备选。原锥未持有对应叠影时尽量用实际持有的等级。
  if (!reserved) add(pools.map((p) => p.find((o) => o.count === Infinity)!))
  if (result.length < limit) add(assign(pools, true))
  if (off) force(drake, off)
  // 优先验证多件菇菇的易伤叠加，保留主输出和阿哈本人的专锥。
  add(
    best.map((o, i) =>
      i === 0 || (members[i].id === '1511' && o.cone === '23065')
        ? o
        : (pools[i].find((t) => t.cone === mushroom) ?? o),
    ),
  )
  // 未收录的实际叠影没有参考分。进入扩展搜索时让它有优先实测的机会。
  if (result.length < limit) {
    for (const [i, p] of pools.entries()) {
      const extra = p.find((o) => o.unmeasured)
      if (extra) force(i, extra)
    }
  }
  for (const retry of [true, false]) {
    for (let k = 0; k < Math.max(...pools.map((p) => p.length)) && result.length < limit; k++) {
      for (const [i, p] of pools.entries()) {
        const candidate = p[k]
        if (candidate?.revisit === retry) force(i, candidate)
      }
    }
  }
  return result
}
