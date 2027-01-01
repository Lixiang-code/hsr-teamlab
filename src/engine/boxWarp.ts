import { goldSignatures } from './goldSignatures'
import {
  boxConeCount,
  boxHeroes,
  coneCategory,
  setConeCount,
  setHero,
  type PersonalBox,
} from './personalBox'

// 国服 4.8。版本联动与复刻分开到期，过期后只保留手选。
// https://www.hoyolab.com/article/47904098
// https://wiki.biligame.com/sr/跃迁/4.0
export const warpPool = boxHeroes.filter(
  (h) => Object.hasOwn(goldSignatures, h.id) && coneCategory(goldSignatures[h.id]) === '五星',
)
export function featuredWarp(now = Date.now()) {
  const end = Date.parse('2027-02-01T04:00:00+08:00')
  if (now < Date.parse('2026-12-23T11:00:00+08:00') || now >= end) return
  const early = now < Date.parse('2027-01-13T12:00:00+08:00')
  return {
    label: early ? '4.8 上半' : '4.8 下半',
    ids: ['1514', '1515', early ? '1512' : '1513'],
    until: early ? '1 月 13 日 11:59' : '2 月 1 日 03:59',
  }
}
export type WarpPick =
  | { kind: 'hero'; id: string; to: number }
  | { kind: 'cone'; id: string; from: number; to: number; copies: number }
export function virtualBox(box: PersonalBox, picks: WarpPick[]) {
  const seen = new Set<string>()
  let after = box
  let copies = 0
  for (const p of picks) {
    if (seen.has(p.id) || !Number.isInteger(p.to)) throw Error('请检查重复的抽卡项目。')
    seen.add(p.id)
    if (p.kind === 'hero') {
      const current = box.heroes[p.id]?.eidolon ?? -1
      if (!warpPool.some((h) => h.id === p.id) || p.to <= current || p.to > 6)
        throw Error('请提高目标星魂。')
      after = setHero(after, p.id, p.to)
      copies += p.to - current
    } else {
      const n = boxConeCount(box, p.id, p.from)
      if (
        !warpPool.some((h) => goldSignatures[h.id] === p.id) ||
        !Number.isInteger(p.from) ||
        p.from < 0 ||
        p.to <= p.from ||
        p.to > 5 ||
        !Number.isSafeInteger(p.copies) ||
        p.copies < 1 ||
        p.copies > 12 ||
        (p.from !== 0 && n < p.copies)
      )
        throw Error('请检查光锥的原叠影、目标叠影和份数。')
      if (p.from) after = setConeCount(after, p.id, p.from, n - p.copies)
      after = setConeCount(after, p.id, p.to, boxConeCount(after, p.id, p.to) + p.copies)
      copies += p.copies * (p.to - p.from)
    }
  }
  return { after, copies }
}
