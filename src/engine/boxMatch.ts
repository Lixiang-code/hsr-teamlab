import { identity } from './model'
import { boxConeCount, type PersonalBox } from './personalBox'
import { singleCopy } from './coneTypes'

// 一次传入本轮所有同时上阵的队员。星魂、奇缘和光锥要求来自具体配装，不能从榜单档位反推。
export type BoxRequirement = {
  id: string
  eidolon: number
  exRank?: boolean
  cone: string
  rank: number
}

// 仅检查资源。即使完全匹配也没有检查遗器、仓库技、关卡或操作，不能沿用榜单成绩。
export function matchBoxLoadout(box: PersonalBox, need: readonly BoxRequirement[]) {
  const missingHeroes: string[] = []
  const duplicates: string[] = []
  const shortStars: string[] = []
  const missingExRanks: string[] = []
  const used = new Set<string>()
  let sameHeroes = true
  for (const { id, eidolon, exRank } of need) {
    const key = identity(id)
    if (used.has(key)) duplicates.push(id)
    used.add(key)
    const hero = box.heroes[id]
    if (!hero) {
      missingHeroes.push(id)
      continue
    }
    if (hero.eidolon < eidolon) shortStars.push(id)
    if (exRank && !hero.exRank) missingExRanks.push(id)
    if (hero.eidolon !== eidolon || hero.exRank !== !!exRank) sameHeroes = false
  }

  // 高要求先分，取刚好达标的最低叠影。保留实际分到的等级，不可把叠 2 拆成两份叠 1。
  const ranks: (number | null)[] = need.map(() => null)
  const missingCones: number[] = []
  const stock = new Map<string, number[]>()
  const unique = new Set<string>()
  const order = need.map((_, i) => i).sort((i, j) => need[j].rank - need[i].rank)
  for (const i of order) {
    const { cone, rank } = need[i]
    if (!Number.isInteger(rank) || rank < 1 || rank > 5) throw Error('光锥叠影必须为 1 至 5')
    let available = stock.get(cone)
    if (!available) {
      available = [0, ...[1, 2, 3, 4, 5].map((r) => boxConeCount(box, cone, r))]
      stock.set(cone, available)
    }
    // 即使旧档把限一光锥填成多份或多种叠影，实际分队也只能用一份。
    if (!unique.has(cone)) {
      for (let r = rank; r <= 5; r++) {
        if (!available[r]) continue
        ranks[i] = r
        available[r]--
        if (singleCopy(cone)) unique.add(cone)
        break
      }
    }
    if (ranks[i] === null) missingCones.push(i)
  }
  const heroesReady = !duplicates.length && !missingHeroes.length
  const starsReady = heroesReady && !shortStars.length && !missingExRanks.length
  const covered = starsReady && !missingCones.length
  const exact = covered && sameHeroes && ranks.every((r, i) => r === need[i].rank)
  return {
    heroesReady,
    starsReady,
    covered,
    exact,
    ranks,
    missingHeroes,
    duplicates,
    shortStars,
    missingExRanks,
    missingCones,
  }
}
