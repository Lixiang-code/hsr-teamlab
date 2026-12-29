// 两端的输入都是已解析的榜单 JSON。edit 只记变化，rebuild 在增删或重排时
// 按新顺序列出原对象键或原数组下标，-1 表示新行。外层负责校验批次、文件摘要。
type Change = [key: number | string, patch: BoardPatch]
export type BoardPatch = ['='] | ['set', unknown] | ['edit' | 'rebuild', Change[]]

function record(x: unknown): x is Record<string, unknown> {
  return x !== null && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype
}

function rowKey(x: unknown): string | undefined {
  if (!record(x)) return
  // 新发现插入列表中间时，后面的长战报只需变更位置。相同四人还要区分节点和档位。
  if (record(x.line) && typeof x.line.id === 'string' && typeof x.node === 'string')
    return JSON.stringify([x.node, x.tier, x.line.id])
  if (typeof x.id === 'string')
    return x.grade && x.roles ? JSON.stringify([x.id, x.grade, x.roles]) : x.id
}

function positions(before: unknown[], after: unknown[]) {
  if (!rowKey(before[0])) return
  const keys = before.map(rowKey)
  const next = after.map(rowKey)
  if (keys.includes(undefined) || next.includes(undefined) || next.every((v, i) => v === keys[i]))
    return
  const index = new Map(keys.map((key, i) => [key, i]))
  if (index.size === keys.length && new Set(next).size === next.length)
    return next.map((key) => index.get(key) ?? -1)
}

function changes(entries: Change[], rebuild: boolean): BoardPatch {
  if (!rebuild && !entries.length) return ['=']
  return [rebuild ? 'rebuild' : 'edit', entries]
}

// 整榜重算时及早停止，避免为每个变化的数值分配一个补丁节点。
export function diffBoard(before: unknown, after: unknown, limit = Infinity): BoardPatch {
  return diff(before, after, { left: limit }) ?? ['set', after]
}

function diff(before: unknown, after: unknown, budget: { left: number }): BoardPatch | undefined {
  if (before === after) return ['=']
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object')
    return ['set', after]

  const entries: Change[] = []
  if (Array.isArray(before) && Array.isArray(after)) {
    // 只有按队伍排列的行才需关心换序。数值列、装备下标等按原位置比较。
    const moved = positions(before, after)
    const rebuild = !!moved || before.length !== after.length
    for (let i = 0; i < after.length; i++) {
      const j = moved ? moved[i] : i < before.length ? i : -1
      if (j >= 0 && before[j] === after[i] && !rebuild) continue
      const patch = diff(before[j], after[i], budget)
      if (!patch) return
      if (rebuild || patch[0] !== '=') {
        if (--budget.left < 0) return
        entries.push([j, patch])
      }
    }
    return changes(entries, rebuild)
  }

  if (!record(before) || !record(after)) return ['set', after]
  const from = Object.keys(before)
  const keys = Object.keys(after)
  const rebuild = keys.length !== from.length || keys.some((k, i) => k !== from[i])
  for (const key of keys) {
    const value = Object.hasOwn(before, key) ? before[key] : undefined
    if (!rebuild && value === after[key]) continue
    const patch = diff(value, after[key], budget)
    if (!patch) return
    if (rebuild || patch[0] !== '=') {
      if (--budget.left < 0) return
      entries.push([key, patch])
    }
  }
  return changes(entries, rebuild)
}

function invalid(): never {
  throw Error('榜单差异格式无效')
}

function keyAllowed(k: unknown): k is string {
  return typeof k === 'string' && k !== '__proto__' && k !== 'constructor' && k !== 'prototype'
}

function checkValue(x: unknown, depth: number) {
  if (depth > 64) invalid()
  if (x === null || typeof x === 'string' || typeof x === 'boolean' || Number.isFinite(x)) return
  if (Array.isArray(x)) {
    for (const item of x) checkValue(item, depth + 1)
    return
  }
  if (!record(x)) invalid()
  for (const k of Object.keys(x)) {
    if (!keyAllowed(k)) invalid()
    checkValue(x[k], depth + 1)
  }
}

function apply(before: unknown, patch: unknown, depth: number): unknown {
  if (!Array.isArray(patch) || depth > 64) invalid()
  const [op, data] = patch
  if (op === '=' && patch.length === 1 && before !== undefined) return before
  if (patch.length !== 2) invalid()
  if (op === 'set') {
    checkValue(data, depth)
    return data
  }
  if ((op !== 'edit' && op !== 'rebuild') || !Array.isArray(data)) invalid()
  const rebuild = op === 'rebuild'
  if (!rebuild && !data.length) invalid()

  // 每层只复制一次。即使后面的某一项无效，已展示的上批快照仍保持完整。
  const seen = new Set<number | string>()
  if (Array.isArray(before)) {
    const result: unknown[] = rebuild ? [] : before.slice()
    for (const entry of data) {
      if (!Array.isArray(entry) || entry.length !== 2) invalid()
      const [i, next] = entry
      if (!Number.isSafeInteger(i) || i < (rebuild ? -1 : 0) || i >= before.length || seen.has(i))
        invalid()
      if (i !== -1) seen.add(i)
      result[rebuild ? result.length : i] = apply(i === -1 ? undefined : before[i], next, depth + 1)
    }
    return result
  }
  if (!record(before)) invalid()
  const result: Record<string, unknown> = rebuild ? {} : { ...before }
  for (const entry of data) {
    if (!Array.isArray(entry) || entry.length !== 2) invalid()
    const [key, next] = entry
    if (!keyAllowed(key) || seen.has(key)) invalid()
    seen.add(key)
    const exists = Object.hasOwn(before, key)
    if (!rebuild && !exists) invalid()
    result[key] = apply(exists ? before[key] : undefined, next, depth + 1)
  }
  return result
}

export function applyBoardPatch(before: unknown, patch: unknown): unknown {
  return apply(before, patch, 0)
}
