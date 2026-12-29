import type { GoldResult } from './gold'
import { character, cones, type Config } from './model'
import { singleCopy } from './coneTypes'
import { standardIds } from './gradeStars'
import { conesFor } from './conePlans'
import { goldSignatures } from './goldSignatures'
import type { GoldItem, GoldRequest, GoldSpend } from './goldTypes'

const owners = new Map(Object.entries(goldSignatures).map(([hero, cone]) => [cone, hero]))
const weapons = new Map(cones.map((c) => [c.id, c]))

// 只生成选择菜单。逐项配装和战斗均放在点击后的 Worker 里。
export function goldMenu(config: Pick<Config, 'team'>): GoldItem[] {
  const items: GoldItem[] = []
  config.team.forEach((m, slot) => {
    const hero = character(m.id)
    const star = m.eidolon ?? 0
    if (hero.rarity === 5 && !m.id.startsWith('80') && star < 6) {
      items.push({
        key: slot + '-e',
        slot,
        kind: 'eidolon',
        type: '星魂',
        original: star,
        cap: 6 - star,
        standard: standardIds.includes(m.id),
        pinned: !!m.eidolonPinned,
      })
    }
    if (m.mode !== 'gear') return
    const signature = goldSignatures[m.id]
    const high = conesFor(m.id, m.relicRole).high
    for (const cone of new Set([signature, high, m.cone])) {
      const owner = owners.get(cone)
      const item = weapons.get(cone)
      if (!owner || !item || singleCopy(cone) || item.rarity !== 5 || item.path !== hero.path) continue
      const original = m.cone === cone ? m.rank : 0
      if (original >= 5) continue
      items.push({
        key: slot + '-s-' + cone,
        slot,
        kind: 'cone',
        cone,
        original,
        cap: 5 - original,
        type: cone === signature ? '专光' : cone === high ? '推荐' : '当前光锥',
        standard: standardIds.includes(owner),
        pinned: !!m.conePinned,
      })
    }
  })
  return items
}

// 点选 E 等级就会自动固定换档时的起点。是否在此基础上继续补星魂，由投入范围决定。
// 光锥则需要玩家单独按下固定按钮，沿用原来的默认保护。
export function defaultGoldItem(item: GoldItem) {
  return !item.standard && (item.kind === 'eidolon' || !item.pinned)
}

export function defaultGoldItems(config: Config) {
  return goldMenu(config)
    .filter(defaultGoldItem)
    .map((x) => x.key)
}

// 先按费用枚举到达的终点。两金同投一条线、同人一魂一锥和跨人组合均只产生一次。
// 不把两把互相替换的光锥计入同一角色的两金方案。
export function goldPackages(
  req: Pick<GoldRequest, 'coins' | 'enabled' | 'allowRanks'> & {
    input: Pick<Config, 'team'>
  },
): GoldSpend[][] {
  const keys = new Set(req.enabled)
  const choices = goldMenu(req.input).filter(
    (item) => keys.has(item.key) && (item.kind === 'eidolon' || req.allowRanks || !item.original),
  )
  const out: GoldSpend[][] = []
  for (const [i, item] of choices.entries()) {
    const one = { item, count: 1 }
    if (req.coins === 1) {
      out.push([one])
      continue
    }
    if (item.cap >= 2 && (item.kind === 'eidolon' || req.allowRanks)) out.push([{ item, count: 2 }])
    for (const other of choices.slice(i + 1)) {
      if (item.slot === other.slot && item.kind === other.kind) continue
      out.push([one, { item: other, count: 1 }])
    }
  }
  return out
}

export function goldConfig(report: GoldResult, index: number): Config {
  return { ...report.request.input, samples: report.samples, team: report.states[index].team }
}
