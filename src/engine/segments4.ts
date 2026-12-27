// 仅在一次施放内部展开命中。不能在分段之间主动插大或重复扣回合。
// 变长动作的 mult 是主目标及全部弹射的总倍率。资料口径见 docs/segments4.md。
import type { Action } from './encounter'
import type { FourthMove } from './planarcadia'
import { weights } from './weights'

const single = [1]
const equal = (n: number) => Array<number>(n).fill(1 / n)
const quarters = equal(4)
const fifths = equal(5)
const wedge = [0.3, 0.7]
const gil = [0.18, 0.18, 0.18, 0.46]
const bait = [0.4, 4 / 15, 1 / 3]
const banger = [0.3, 0.3, 0.4]
const showLoss = [20, ...Array<number>(10).fill(5)]
const multiFront: Record<string, number[]> = { '1508': quarters, '1514': wedge }

// 群攻或扩散先分段，之后再弹射。单敌时这两部分在一张表里；
// 多敌时由 targets.ts 按相同权重拆分首轮各目标，弹射另行抽取。
function splitFront(id: string, r: FourthMove) {
  const head = multiFront[id]
  const n = r.pattern?.bounce ?? 0
  if (!n) {
    r.hits = head
    return
  }
  if (!r.hits || !r.lossSplit) return
  const [first, ...rest] = r.hits,
    [initial, ...remaining] = r.lossSplit
  r.hits = [...head.map((w) => first * w), ...rest]
  // 没有独立的首轮削韧分配记录。只在首轮末段扣韧，不推迟到全部弹射结束。
  r.lossSplit = [...Array<number>(head.length - 1).fill(0), initial, ...remaining]
  r.approximate = true
}

function partner(id: string, r: FourthMove) {
  if (r.tag === '弓凛') r.hits = id === '1015' ? quarters : fifths
  else if (r.tag === '双王') r.hits = id === '1014' ? single : gil
  else return false
  r.toughness = 10
  r.pattern = { ...r.pattern, loss: 10 }
  r.lossSplit = undefined
  return true
}

function ashveil(action: Action, r: FourthMove) {
  if (action === 'skill' && r.mult != null && r.mult >= 300) {
    // 既有饲饵时，前两段分摊原战技，附带的 100% 独立判暴但不另扣韧。
    r.hits = bait
    r.lossSplit = [0, 1, 0]
    r.approximate = true
  } else if (action === 'ult') {
    // 日文记录与具体比例表有冲突，见校准说明。
    r.hits = weights['1504'].ult
    r.approximate = true
  } else if (action === 'follow' && r.tag === '强化追击' && r.hits?.length) {
    // 独立攻击数始终为一，前十段属于普通追击，之后每消耗四层再追加一段。
    const [first, ...extra] = r.hits
    r.hits = [...Array<number>(10).fill(first / 10), ...extra]
    r.lossSplit = [...Array<number>(9).fill(0), 1, ...Array<number>(extra.length).fill(0)]
    r.toughness = 5
    r.energy = 5
    r.approximate = true
  }
}

function elation(id: string, r: FourthMove) {
  if (id === '1513' && r.tag === '全押') {
    // 前十发为通常弹射，每发削 5。热意加段不削韧。与伤害比例独立。
    const bonus = Math.max(0, (r.pattern?.bounce ?? 0) - 10)
    r.toughness = 70
    r.lossSplit = [...showLoss.map((n) => n / 70), ...Array<number>(bonus).fill(0)]
  } else if (id === '8009' && r.pattern?.firstBounce) {
    // 八次随机命中结束后才是均摊群攻。不能沿用普攻的两段表。
    const parts = r.pattern.bounce ?? 0
    const per = r.pattern.extra ?? 0
    r.hits = [...Array<number>(parts).fill(per), 1 - parts * per]
    r.lossSplit = [...Array<number>(parts).fill(0), 1]
  } else if (id === '1502' && r.pattern?.bounce === 5) {
    r.toughness = 45
    r.lossSplit = [20 / 45, ...Array<number>(5).fill(5 / 45)]
  }
  if (r.mult) r.hits ??= single
}

export function segments4(id: string, action: Action, r: FourthMove, enemyCount = 1) {
  if (partner(id, r)) return
  if (!id.startsWith('15') && id !== '8009') return
  if (r.tag === '舞台' || r.assist) return
  if (r.show) {
    elation(id, r)
    return
  }
  if (r.tag === '乐手' || r.music) {
    r.energy = 20
    r.hits = single
    r.toughness = 10
    return
  }
  if (r.buffTo != null || (!r.mult && !r.flat)) return
  switch (id) {
    case '1504':
      ashveil(action, r)
      break
    case '1505':
      if (action === 'skill') {
        r.hits = weights[id].skill
        if (r.pattern) r.pattern = { ...r.pattern, secondarySplit: { hits: single, lossSplit: single } }
        r.approximate = false
      }
      break
    case '1506':
      if (r.tag?.startsWith('盲盒')) {
        const q = 10 / Math.max(1, enemyCount)
        r.toughness = q
        r.pattern = { ...r.pattern, loss: q }
        r.approximate = true
      }
      break
    case '1507':
      if (action === 'basic' && r.boosted) r.hits = fifths
      if (action === 'ult') r.hits = single
      break
    case '1508':
      if (action === 'skill' && r.boosted) splitFront(id, r)
      break
    case '1514':
      if (action === 'basic' && r.boosted) splitFront(id, r)
      break
    case '1515':
      if (action === 'basic' && (r.tag === '高歌' || r.boosted)) r.hits = banger
      break
  }
  r.hits ??= weights[id]?.[action]
}
// 单独的普通分支不需要拆弹射。对 1508 和 1514，头一段其实是一个多段群攻或扩散。
export function frontWeights4(id: string, action: Action, bounce: number) {
  if (!bounce) return
  if ((id === '1508' && action === 'skill') || (id === '1514' && action === 'basic'))
    return multiFront[id]
}
