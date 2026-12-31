import type { SubKey } from '../engine/relicTypes'

type Wearer = { id: string; groups: Set<string>; subs: SubKey[] }
type Piece = {
  ids: string[]
  groups: Set<string>
  common: SubKey[]
  priorities: Set<SubKey>
}

function combine(a: Piece, b: Piece): Piece {
  return {
    ids: [...new Set([...a.ids, ...b.ids])],
    groups: new Set([...a.groups, ...b.groups]),
    common: a.common.filter((s) => b.common.includes(s)),
    priorities: new Set([...a.priorities, ...b.priorities]),
  }
}

// 只给出一套可以照着换装的分配。同一人换定位时先合并全部出场，避免只看其中一次。
export function sharePieces(wearers: Wearer[]) {
  const owners = new Map<string, Piece>()
  for (const { id, groups, subs } of wearers) {
    const piece = { ids: [id], groups, common: subs, priorities: new Set(subs) }
    const prev = owners.get(id)
    owners.set(id, prev ? combine(prev, piece) : piece)
  }

  const counts = new Map<string, number>()
  for (const person of owners.values())
    for (const group of person.groups) counts.set(group, (counts.get(group) ?? 0) + 1)
  const minimum = Math.max(0, ...counts.values())

  // 先试共同重点占比高的分配。某人借不到时回退重配，达到主属性下限后立即停止。
  // 各节点单队时组合可能很多，限制搜索，始终保留一套完整可行的方案。
  const people = [...owners.values()].sort((a, b) => b.groups.size - a.groups.size)
  let pieces = people
  let remaining = 2048
  function visit(index: number, plan: Piece[]) {
    if (pieces.length === minimum || plan.length >= pieces.length || remaining-- <= 0) return
    if (index === people.length) {
      pieces = plan
      return
    }
    const person = people[index]
    const choices = []
    for (const [i, piece] of plan.entries()) {
      if ([...person.groups].some((group) => piece.groups.has(group))) continue
      const merged = combine(piece, person)
      if (!merged.common.length || merged.priorities.size > 4) continue
      choices.push({ i, merged, score: merged.common.length / merged.priorities.size })
    }
    for (const { i, merged } of choices.sort((a, b) => b.score - a.score))
      visit(
        index + 1,
        plan.map((piece, j) => (i === j ? merged : piece)),
      )
    visit(index + 1, [...plan, person])
  }
  visit(0, [])
  const divergent = pieces.some((a, i) =>
    pieces.slice(i + 1).some((b) => ![...a.groups].some((g) => b.groups.has(g))),
  )
  return { pieces, minimum, independent: owners.size, divergent }
}
