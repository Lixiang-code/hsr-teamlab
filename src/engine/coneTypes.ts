export type ConePlan = {
  low: string
  mid: string
  high: string
  note: string
  source: string
}

// 按 4.8 商店表显式列出来源。新增五星必须通过实际兑换记录再加入中档。
// 复刻时商店与活动共用一份本体。叠影材料不增加可同时佩戴的数量。
const herta = { source: '黑塔商店', copies: 1, shop: true } as const
const rerun = { source: '活动 · 黑塔复刻', copies: 1, shop: true } as const
const quest = { source: '任务', copies: 1, shop: false } as const
type Supply = { source: string; copies: 1; shop: boolean }
export const limitedStock = new Map<string, Supply>([
  ['24000', herta],
  ['24001', herta],
  ['24002', herta],
  ['24003', herta],
  ['24004', herta],
  ['24005', herta],
  ['24006', herta],
  ['22000', rerun],
  ['22001', rerun],
  ['22002', rerun],
  ['22003', rerun],
  ['22004', rerun],
  ['22005', rerun],
  ['22006', quest],
  ['22007', rerun],
  ['22008', { source: '活动', copies: 1, shop: false }],
  ['22009', quest],
])
export const hertaCones = new Set([...limitedStock].filter(([, s]) => s.shop).map(([id]) => id))
export function singleCopy(id: string) {
  return limitedStock.get(id)?.copies === 1
}
export function duplicateCones(members: readonly { cone: string }[]) {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const { cone } of members) {
    if (!singleCopy(cone)) continue
    if (seen.has(cone)) duplicates.add(cone)
    seen.add(cone)
  }
  return [...duplicates]
}

export const passCones = new Set([
  '21028',
  '21029',
  '21030',
  '21031',
  '21032',
  '21033',
  '21034',
  '21052',
  '21053',
  '21055',
  '21056',
  '21057',
  '21058',
  '21060',
  '21061',
  '21062',
  '21065',
])
export const shardCones = new Set([
  '23000',
  '23001',
  '23002',
  '23003',
  '23004',
  '23005',
  '23007',
  '23008',
  '23009',
  '23011',
  '23012',
  '23013',
  '23016',
  '23017',
  '23018',
  '23019',
  '23026',
  '23029',
  '23030',
])
export function middleSource(id: string) {
  if (hertaCones.has(id)) return '黑塔商店'
  if (passCones.has(id)) return '无名勋礼'
  if (shardCones.has(id)) return '聚灵铸星'
}
