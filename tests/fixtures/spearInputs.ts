import type { ReplayInputs } from '../../src/engine/replayInputs'

// 只记录实际选择和可从跳字反推的判定。敌方攻击、能量与过波全部由引擎推进。
// 下标从 0 开始，敌方 0 为先锋，1 为吞神子嗣，2、3 为后来入场的斗士。
const orbitCrit = Array<boolean>(42).fill(true)
orbitCrit[25] = false
export const spearInputs: ReplayInputs = {
  1: {
    0: {
      0: { action: 'basic', target: 1 },
      1: { action: 'ult', target: 0 },
      2: { action: 'basic', target: 0 },
      3: { action: 'skill', target: 1, crits: Array(7).fill(true) },
    },
    1: {
      0: { action: 'basic', target: 0, assist: true },
      1: { action: 'ult', target: 1 },
      2: {
        action: 'skill',
        target: 1,
        bounces: [3, 1, 2, 0],
        crits: [true, false, false, false, false],
        additionalCrits: [true, false, false, false, false, true, true, false, false],
        trap: [true, true, true, true, true],
      },
      3: {
        action: 'skill',
        target: 1,
        assist: true,
        bounces: [0, 1, 0, 1],
        crits: Array(5).fill(false),
        additionalCrits: [false, false, true, false, false, false, false, false, false],
      },
    },
    2: {
      0: { target: 1 },
      1: { assist: true, target: 0 },
      2: {
        action: 'ult',
        notBefore: 71,
        target: 1,
        bounces: [1, 0, 1, 0, 0, 1, 1, 0, 0, 0, 1, 0],
        crits: orbitCrit,
      },
      3: { target: 0, bounces: [0, 0, 0, 0], crits: Array(6).fill(true) },
      4: { target: 0, bounces: [1, 2, 1] },
      5: { target: 0, bounces: [0, 1, 1, 2] },
      6: { target: 0, assist: true, bounces: [0, 1, 0, 1], crits: Array(8).fill(true) },
      7: { target: 0, bounces: [0, 1, 1], crits: Array(5).fill(true) },
      8: { action: 'ult', afterCast: [0, 4], crits: Array(19).fill(true) },
    },
    3: {
      0: { action: 'skill' },
      1: { support: 2 },
      2: { action: 'basic', target: 1, assist: true },
      3: { action: 'ult', afterCast: [0, 2] },
      4: { target: 0 },
      5: { bounces: [0, 2, 3, 1], crits: [false, false, true, false, false, false, false, true] },
      6: { support: 0 },
    },
  },
  2: {
    0: { 4: { action: 'ult' }, 5: { action: 'basic' } },
    3: { 7: { action: 'skill' } },
    1: {
      4: { action: 'ult', afterCast: [0, 5] },
      5: { assist: true, action: 'skill', crits: [false, true, false, false, false] },
    },
  },
}
