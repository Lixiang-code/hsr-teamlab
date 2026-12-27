// 常规动作的基础分段见 weights.ts，以下只处理会改变普通动作分段的形态和事件。
// 伤害与削韧分别归一化，所有基础回能按一次完整动作结算。资料及待核项见 docs/segments3.md。
import type { Action } from './encounter'
import type { Move3 } from './amphoreus'
import { lossWeights, weights } from './weights'

const one = [1]
const half = [0.5, 0.5]
const quarters = [0.25, 0.25, 0.25, 0.25]
const bodyThread = [0.3, 0.3, 0.1, 0.1, 0.2]
const sideThread = [0.25, 0.25, 0.5]
const fullNight = [0.1, 0.1, 0.1, 0.1, 0.1, 0.5]
const counterHits = [40 / 160, ...Array<number>(4).fill(30 / 160)]
const counterLoss = [10 / 30, ...Array<number>(4).fill(5 / 30)]
const singleSaber = [75 / 370, 75 / 370, 220 / 370]
const pairSaber = [75 / 300, 75 / 300, 150 / 300]
const saberLoss = [0.5, 0.5, 0]
const cyreneMain = [0.5, 0.15, 0.35]
const cyreneLoss = [10 / 15, 2.5 / 15, 2.5 / 15]
const cyreneAoe = [0.3, 0.7]

function separate(r: Move3, hits: number[], lossSplit?: number[]) {
  if (r.pattern) r.pattern = { ...r.pattern, secondarySplit: { hits, lossSplit } }
}

function sprite(id: string, r: Move3) {
  if (r.kind === 'joint') {
    // 连携后半是独立攻击。本体已计算整次回能，忆灵不重复恢复。
    r.hits = one
    r.lossSplit = one
    r.toughness = id === '8007' ? 5 : 10
    r.energy = 0
    r.approximate = false
    return
  }
  if (r.buffTo !== undefined || r.mult === 0) return
  switch (id) {
    case '1402':
      r.hits = bodyThread
      r.lossSplit = undefined
      r.approximate = false
      separate(r, sideThread)
      return
    case '1413':
      if (r.tag === '长夜') {
        r.hits = fullNight
        r.approximate = true
      } else {
        r.hits = one
        if (r.tag === '长夜消失') r.approximate = true
      }
      return
    case '8007':
    case '1409':
      // 迷迷的弹射加全体已由技能层提供两组独立权重。
      r.hits ??= one
      return
  }
}

// 只改动本次动作。各模板可共用不可变分段表，不能向全队共用的全体攻击 pattern 写入数据。
export function segments3(id: string, action: Action, r: Move3, enemies = 1) {
  if (r.memo) {
    sprite(id, r)
    return
  }
  switch (id) {
    case '1402':
      if (action === 'basic' && r.boosted) {
        r.hits = quarters
        r.toughness = 10
        r.approximate = false
      }
      break
    case '8007':
      if (action === 'basic' && r.boosted) r.toughness = 5
      break
    case '1404':
      if (r.tag === '弑神') {
        r.hits = half
        r.approximate = false
      }
      break
    case '1405':
      if (action === 'skill' && r.pattern?.unique && r.pattern.bounce && !r.copy) {
        r.energy = 6 * r.pattern.bounce
        if (r.pattern.bounce !== 5) r.approximate = true
      }
      break
    case '1406':
      if (action === 'ult') {
        // 先单体，后扩散。真实伤害在两次量子命中后分别计入，不参与暴击判定。
        r.hits = weights[id].ult
        r.lossSplit = lossWeights[id].ult
        separate(r, one, one)
      }
      break
    case '1407':
      // 连携总削韧 20，不能由本体先扣 20 再由死龙扣 10。
      if (action === 'skill' && r.boosted) r.toughness = 10
      break
    case '1408':
      if (r.tag === '创生') r.hits = [0.3, 0.7]
      if (r.tag === '反击') {
        // 首次群体与后四次弹射只各算一次。单目标和多目标使用同一份倍率分配。
        r.hits = counterHits
        r.lossSplit = counterLoss
        r.toughness = 30
        r.pattern = {
          all: true,
          splash: 1,
          front: 10,
          loss: 10,
          bounce: 4,
          extra: 30 / 160,
          extraLoss: 5,
        }
        r.approximate = true
      }
      if (r.tag === '最后一击') r.hits = one
      break
    case '1014':
      if (action === 'ult' && r.pattern?.bounce === 10) {
        // 终结技的群攻与弹射由动作层构造。两个来源的总削韧相同，段内分配有分歧。
        r.approximate = true
      } else if (action === 'basic' && r.pattern?.all) {
        // 两段群攻，至多两名敌人时另有一段。E3 会等比例提高基础与额外两部分。
        const extra = enemies < 3
        r.hits = extra ? (enemies === 1 ? singleSaber : pairSaber) : half
        r.lossSplit = extra ? saberLoss : half
        r.approximate = true
      }
      break
    case '1415':
      if (action === 'basic' && r.pattern?.all) {
        // 一次主目标直伤加一次两段群攻，其他目标只接收后两段。
        r.hits = cyreneMain
        r.lossSplit = cyreneLoss
        separate(r, cyreneAoe, half)
        r.approximate = true
      }
      break
    case '1321':
      if (action === 'ult') r.approximate = true
      break
  }
  r.hits ??= weights[id]?.[action]
}
