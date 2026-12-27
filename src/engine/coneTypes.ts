export type ConePlan = {
  low: string
  mid: string
  high: string
  note: string
  source: string
}

// 按 4.8 商店表显式列出来源。新增五星必须通过实际兑换记录再加入中档。
export const hertaCones = new Set([
  '24000',
  '24001',
  '24002',
  '24003',
  '24004',
  '24005',
  '24006',
  '22000',
  '22001',
  '22002',
  '22003',
  '22004',
  '22005',
  '22007',
])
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
