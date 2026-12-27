/** 按发生顺序核对实测前缀。每一行表示同一个粒度的事件。 */
export type Observation = {
  name: string
  action: string
  av?: number
  damage?: number
  sp?: number
  energy?: number
  target?: string
  enemyHP?: number
  toughness?: number
  incoming?: number
  healing?: number
  breakDamage?: number
  beforeSP?: number
  beforeEnergy?: number
}

type Field = keyof Observation
const labels: Record<Field, string> = {
  name: '角色',
  action: '动作',
  av: '行动值',
  damage: '伤害',
  sp: '战技点',
  energy: '能量',
  target: '目标',
  enemyHP: '敌方生命',
  toughness: '韧性',
  incoming: '受击损血',
  healing: '治疗',
  breakDamage: '击破伤害',
  beforeSP: '出手前战技点',
  beforeEnergy: '出手前能量',
}
const fields = Object.keys(labels) as Field[]
const originalFields = fields.slice(0, fields.indexOf('beforeSP'))
export const decisionHeader = '角色,动作,目标,出手前战技点,战技点,出手前能量,能量,行动值'
export const observationHeader = (encounter: boolean) =>
  originalFields
    .slice(0, encounter ? originalFields.length : fields.indexOf('enemyHP'))
    .map((key) => labels[key])
    .join(',')

const aliases = new Map<string, Field>([
  ['行动者', 'name'],
  ['行动', 'action'],
  ['累计行动值', 'av'],
  ['伤害值', 'damage'],
  ['剩余战技点', 'sp'],
  ['剩余能量', 'energy'],
  ['敌方剩余生命', 'enemyHP'],
  ['敌方韧性', 'toughness'],
  ['剩余韧性', 'toughness'],
  ['治疗量', 'healing'],
])
for (const key of fields) {
  aliases.set(key.toLowerCase(), key)
  aliases.set(labels[key], key)
}

const normalize = (s: string) => s.trim().normalize('NFKC').replace(/[•・]/gu, '·')
const lookup = (s: string) => aliases.get(normalize(s).toLowerCase())
const MAX_ROWS = 10000
const MAX_CHARS = 1000000

function readRow(entries: [string, unknown][], n: number): Observation {
  const row: Partial<Observation> = {}
  const seen = new Set<Field>()
  for (const [column, raw] of entries) {
    const key = lookup(column)
    if (!key) throw new Error(`第 ${n} 条有未知列「${column.slice(0, 40)}」`)
    if (seen.has(key)) throw new Error(`第 ${n} 条的「${labels[key]}」重复`)
    seen.add(key)
    const value = typeof raw === 'string' ? raw.trim() : raw
    if (value === '' || value == null) continue
    if (key === 'name' || key === 'action' || key === 'target') {
      if (typeof value !== 'string' || value.length > 120 || /[\r\n]/u.test(value))
        throw new Error(`第 ${n} 条的「${labels[key]}」必须为 120 字以内的单行文本`)
      row[key] = value
    } else {
      // 数字允许带三位一组的英文千分号，禁止布尔值、空白转零和部分解析。
      const num =
        typeof value === 'string' && /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/u.test(value)
          ? Number(value.replaceAll(',', ''))
          : value
      if (
        typeof num !== 'number' ||
        !Number.isFinite(num) ||
        num < 0 ||
        num > Number.MAX_SAFE_INTEGER ||
        ((key === 'sp' || key === 'beforeSP') && !Number.isInteger(num))
      )
        throw new Error(`第 ${n} 条的「${labels[key]}」需要有效的非负${key === 'sp' ? '整数' : '数值'}`)
      row[key] = num
    }
  }
  if (!row.name || !row.action) throw new Error(`第 ${n} 条缺少角色或动作`)
  return row as Observation
}

/** 解析一行带引号的 CSV 或 TSV，支持以两个双引号表示一个双引号。 */
function cells(line: string, separator: string, n: number, limit = fields.length): string[] {
  const result: string[] = []
  let quoted = false,
    closed = false,
    field = ''
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quoted) {
      if (c !== '"') field += c
      else if (line[i + 1] === '"') {
        field += '"'
        i++
      } else {
        quoted = false
        closed = true
      }
    } else if (c === separator) {
      if (result.length >= limit - 1) throw new Error(`第 ${n} 行超过 ${limit} 列，请检查分隔符`)
      result.push(field.trim())
      field = ''
      closed = false
    } else if (c === '"' && !field.trim() && !closed) {
      quoted = true
      field = ''
    } else if (c === '"' || (closed && c.trim())) {
      throw new Error(`第 ${n} 行的引号格式有误`)
    } else if (!closed) field += c
  }
  if (quoted) throw new Error(`第 ${n} 行的双引号未闭合`)
  result.push(field.trim())
  return result
}

export function parseObservations(text: string, decisions = false): Observation[] {
  if (text.length > MAX_CHARS) throw new Error('记录超过 100 万字符，请分段核对')
  const input = text.trim()
  if (!input) throw new Error('请先粘贴实测记录')
  if (input[0] === '[' || input[0] === '{') {
    let rows: unknown
    try {
      rows = JSON.parse(input)
    } catch {
      throw new Error('JSON 格式有误，请检查引号与逗号')
    }
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > MAX_ROWS)
      throw new Error('JSON 应为包含 1 至 10000 条记录的数组')
    return rows.map((row, i) => {
      if (!row || typeof row !== 'object' || Array.isArray(row))
        throw new Error(`第 ${i + 1} 条必须是一个 JSON 对象`)
      return readRow(Object.entries(row), i + 1)
    })
  }
  // 只去除空白行，保留制表符形成的空列，避免之后的字段错位。
  const lines = text
    .replace(/^\uFEFF/u, '')
    .split(/\r\n?|\n/u)
    .filter((line) => line.trim())
  const sep = lines[0].includes('\t') ? '\t' : ','
  const limit = decisions ? fields.length : originalFields.length
  const top = cells(lines[0], sep, 1, limit)
  const hasHeader = top.some((c) => lookup(c) === 'name' || lookup(c) === 'action')
  const columns = hasHeader ? top : originalFields
  const start = hasHeader ? 1 : 0
  if (lines.length <= start || lines.length - start > MAX_ROWS)
    throw new Error('请提供 1 至 10000 条实测记录')
  return lines.slice(start).map((line, i) => {
    const values = cells(line, sep, i + 1 + start, limit)
    if (values.length > columns.length) throw new Error(`第 ${i + 1} 条数据列数超过表头`)
    return readRow(
      columns.map((col, j) => [col, values[j]]),
      i + 1,
    )
  })
}

type Comparison = {
  total: number
  matched: number
  first: number | null
  diffs: { index: number; reason: string }[]
}

function matches(field: Field, observed: string | number, predicted: string | number): boolean {
  if (typeof observed === 'string' && typeof predicted === 'string')
    return normalize(observed) === normalize(predicted)
  if (typeof observed !== 'number' || typeof predicted !== 'number') return false
  if (field === 'sp' || field === 'beforeSP') return observed === predicted
  if (field === 'beforeEnergy') return Math.abs(observed - predicted) <= 0.005 + 1e-10
  // 清零意味着击杀、击破或未造成伤害，不能用显示取整容差掩盖状态差异。
  if (field !== 'energy' && field !== 'av' && (observed === 0 || predicted === 0))
    return observed === predicted
  if (field !== 'energy' && field !== 'av' && field !== 'toughness')
    return Math.abs(observed - predicted) <= 1
  return Math.abs(observed - predicted) <= 0.005 + 1e-10
}

// 支持旧版单靶事件、导出的平铺记录与实战模型的嵌套快照。
type Simulated = Observation & {
  decision?: { beforeSP: number; beforeEnergy: number }
  frame?: Pick<Observation, 'enemyHP' | 'toughness' | 'incoming' | 'healing' | 'breakDamage'>
}
export function compare(actual: Observation[], simulated: Simulated[]): Comparison {
  const diffs: Comparison['diffs'] = []
  actual.forEach((entry, i) => {
    const prediction = simulated[i]
    if (!prediction) {
      diffs.push({ index: i + 1, reason: `推演缺少此事件（实测 ${entry.name} · ${entry.action}）` })
      return
    }
    const values = {
      ...prediction,
      ...prediction.frame,
      ...(prediction.decision
        ? { beforeSP: prediction.decision.beforeSP, beforeEnergy: prediction.decision.beforeEnergy }
        : {}),
    }
    const reasons: string[] = []
    for (const field of fields) {
      const given = entry[field],
        calculated = values[field]
      if (given == null || given === '') continue
      if (calculated == null || calculated === '' || !matches(field, given, calculated)) {
        const display = calculated == null || calculated === '' ? '缺失' : calculated
        reasons.push(`${labels[field]}（实测 ${given}，推演 ${display}）`)
      }
    }
    if (reasons.length) diffs.push({ index: i + 1, reason: reasons.join('、') })
  })
  return {
    total: actual.length,
    matched: actual.length - diffs.length,
    first: diffs[0]?.index ?? null,
    diffs,
  }
}

import type { Event } from './rotation'
/** 只比较实际记录行，不根据之后碰巧相同的动作重新对齐，也不把缺失字段当作命中。 */
export function auditDecisions(actual: Observation[], events: Event[]) {
  const sequence = events.filter((e) => e.decision)
  const summary = compare(actual, sequence)
  const fieldsToCheck = [
    'name',
    'action',
    'target',
    'beforeSP',
    'sp',
    'beforeEnergy',
    'energy',
    'av',
  ] as const
  const breakdown = fieldsToCheck
    .map((field) => {
      let observed = 0,
        matched = 0
      for (const [index, row] of actual.entries()) {
        const given = row[field]
        if (given == null || given === '') continue
        observed++
        const e = sequence[index]
        if (!e) continue
        const predicted =
          field === 'beforeSP' || field === 'beforeEnergy' ? e.decision?.[field] : e[field]
        if (predicted != null && matches(field, given, predicted)) matched++
      }
      return { field, title: labels[field], matched, observed }
    })
    .filter((x) => x.observed)
  const index = summary.first === null ? -1 : summary.first - 1
  const first = index >= 0 ? sequence[index] : undefined
  return {
    ...summary,
    breakdown,
    prefix: summary.first == null ? summary.total : summary.first - 1,
    actions: sequence.length,
    divergence:
      index < 0
        ? null
        : {
            actual: actual[index],
            predicted: first
              ? {
                  name: first.name,
                  action: first.action,
                  target: first.target,
                  av: first.av,
                  reason: first.reason,
                  sp: first.sp,
                  energy: first.energy,
                  ...first.decision,
                }
              : null,
          },
  }
}
export function decisionCsv(events: Event[]) {
  const rows = events
    .filter((e) => e.decision)
    .map((e) =>
      [
        e.name,
        e.action,
        e.target,
        e.decision!.beforeSP,
        e.sp,
        Number(e.decision!.beforeEnergy.toFixed(6)),
        Number(e.energy.toFixed(6)),
        Number(e.av.toFixed(6)),
      ]
        .map((x) => (typeof x === 'number' ? x : '"' + x.replaceAll('"', '""') + '"'))
        .join(','),
    )
  return [decisionHeader, ...rows].join('\n') + '\n'
}
