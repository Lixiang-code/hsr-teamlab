import { limitedStock, passCones } from './coneTypes'
import { exRanks } from './exRank'
import { starGroup } from './gradeStars'
import { chars, cones } from './model'
import { z } from './schema'

// 与游戏内筛选框逐行读取的顺序一致。
export const boxElements = ['物理', '火', '冰', '雷', '风', '量子', '虚数'] as const
export const boxPaths = [
  '毁灭',
  '巡猎',
  '智识',
  '同谐',
  '虚无',
  '存护',
  '丰饶',
  '记忆',
  '欢愉',
] as const

export type PersonalBox = {
  version: 1
  full: boolean
  heroes: Record<string, { eidolon: number; exRank: boolean }>
  // 光锥 ID → 叠影等级 → 份数。未登记的等级不占条目。
  cones: Record<string, Record<number, number>>
}

function ordered<T extends { rarity: number; release: string }>(items: T[]) {
  return [...items]
    .reverse()
    .sort((a, b) => b.rarity - a.rarity || Number(b.release) - Number(a.release))
}

const coneById = new Map(cones.map((c) => [c.id, c]))
export function coneCategory(id: string) {
  const c = coneById.get(id)
  const stock = limitedStock.get(id)
  if (c?.rarity === 5) return stock?.shop ? '黑塔商店' : '五星'
  if (c?.rarity !== 4) return
  if (id === '21018') return '舞舞舞'
  if (passCones.has(id)) return '大月卡'
  // 复刻后能在黑塔商店买到的活动光锥也只归入活动。
  if (stock) return stock.source === '任务' ? '任务' : '活动'
  return '普通四星'
}

// 候选与已登记列表都把黑塔商店和活动光锥放在末尾，组内沿用各自的原顺序。
export function compareBoxConeGroup(a: string, b: string) {
  return Number(isDefaultCone(a)) - Number(isDefaultCone(b))
}

export const boxHeroes = ordered(chars)
export const boxCones = ordered(
  cones.filter((c) => {
    const group = coneCategory(c.id)
    return group && group !== '任务' && group !== '普通四星'
  }),
).sort((a, b) => compareBoxConeGroup(a.id, b.id))
const heroIds = new Set(boxHeroes.map((c) => c.id))
const coneIds = new Set(boxCones.map((c) => c.id))

export function canHaveExRank(id: string) {
  return Object.hasOwn(exRanks, id)
}
export function isDefaultHero(id: string) {
  return heroIds.has(id) && starGroup(id) === '开拓者及四星'
}
export function isDefaultCone(id: string) {
  const category = coneCategory(id)
  return category === '活动' || category === '黑塔商店'
}

// 只在首次选择时预填，之后读档必须保留用户主动移除、降魂或修改叠影的结果。
export function createBox(full: boolean): PersonalBox {
  const box: PersonalBox = { version: 1, full, heroes: {}, cones: {} }
  if (full) {
    for (const { id } of boxHeroes)
      if (isDefaultHero(id)) box.heroes[id] = { eidolon: 6, exRank: false }
    for (const { id } of boxCones) if (isDefaultCone(id)) box.cones[id] = { 5: 1 }
  }
  return box
}

const boxSchema = z.strictObject({
  version: z.literal(1),
  full: z.boolean(),
  heroes: z
    .record(
      z.string().refine((id) => heroIds.has(id)),
      z.strictObject({ eidolon: z.int().min(0).max(6), exRank: z.boolean() }),
    )
    .refine((list) => Object.entries(list).every(([id, hero]) => !hero.exRank || canHaveExRank(id))),
  cones: z.record(
    z.string().refine((id) => coneIds.has(id)),
    z
      .record(z.string().regex(/^[1-5]$/), z.int().positive())
      .refine((ranks) => Object.keys(ranks).length > 0),
  ),
})

export function parseBox(raw: unknown): PersonalBox | undefined {
  return boxSchema.safeParse(raw).data
}

export function setHero(
  box: PersonalBox,
  id: string,
  eidolon: number | null,
  exRank = box.heroes[id]?.exRank ?? false,
): PersonalBox {
  if (!heroIds.has(id)) return box
  const heroes = { ...box.heroes }
  if (eidolon === null) {
    if (!heroes[id]) return box
    delete heroes[id]
  } else {
    if (!Number.isInteger(eidolon) || eidolon < 0 || eidolon > 6) return box
    heroes[id] = { eidolon, exRank: canHaveExRank(id) && exRank }
  }
  return { ...box, heroes }
}

// full 仅控制创建 BOX 时的一次性预填，不决定普通四星和任务光锥的库存。
// 备份写入明确的字符串，避免 JSON 把 Infinity 序列化为 null。
export const coneDefaults = {
  ordinaryFourStar: { rank: 5, copies: 'unlimited' },
  quest: { rank: 5, copies: 1 },
} as const

export function boxConeCount(box: PersonalBox, id: string, rank?: number) {
  // 普通四星与任务锥不占用户登记项，任务锥仍须遵守原有的单份约束。
  const category = coneCategory(id)
  const rule =
    category === '普通四星'
      ? coneDefaults.ordinaryFourStar
      : category === '任务'
        ? coneDefaults.quest
        : undefined
  if (rule)
    return rank !== undefined && rank !== rule.rank
      ? 0
      : rule.copies === 'unlimited'
        ? Infinity
        : rule.copies
  const ranks = box.cones[id]
  if (!ranks) return 0
  return rank === undefined ? Object.values(ranks).reduce((sum, n) => sum + n, 0) : (ranks[rank] ?? 0)
}

function validRank(rank: number) {
  return Number.isInteger(rank) && rank >= 1 && rank <= 5
}
export function setConeCount(box: PersonalBox, id: string, rank: number, count: number): PersonalBox {
  if (!coneIds.has(id) || !validRank(rank) || !Number.isSafeInteger(count) || count < 0) return box
  if (boxConeCount(box, id, rank) === count) return box
  const cones = { ...box.cones }
  const ranks = { ...cones[id] }
  if (count) ranks[rank] = count
  else delete ranks[rank]
  if (Object.keys(ranks).length) cones[id] = ranks
  else delete cones[id]
  return { ...box, cones }
}

export function addCone(box: PersonalBox, id: string, rank: number) {
  return setConeCount(box, id, rank, boxConeCount(box, id, rank) + 1)
}

// 修改一行的叠影时，同等级已有库存直接合并，保持总份数。
export function moveCone(box: PersonalBox, id: string, from: number, to: number) {
  if (!coneIds.has(id) || !validRank(from) || !validRank(to) || from === to) return box
  const count = boxConeCount(box, id, from)
  if (!count) return box
  const next = setConeCount(box, id, to, boxConeCount(box, id, to) + count)
  return next === box ? box : setConeCount(next, id, from, 0)
}
