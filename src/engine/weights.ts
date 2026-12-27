// 只放普通分支的主目标数据。变体、额外攻击段及召唤物段数请由技能模块决定。
// 详见 docs/weights.md。未查到比例的多段技能只记段数，不用等分冒充实测。
type Attack = 'skill' | 'basic' | 'ult' | 'follow'
type ByAction<T> = Record<string, Partial<Record<Attack, T>>>
const equal = (count: number) => Array<number>(count).fill(1 / count)

export const weights: ByAction<number[]> = {
  // 4.x 记录零魂普通分支的单敌情况。欢愉、强化、召唤和连携见 segments4.ts。
  '1501': { basic: [1], ult: [1] },
  '1502': { basic: equal(4) },
  '1503': { basic: [1] },
  '1504': { basic: [1], skill: [0.6, 0.4], ult: equal(20), follow: equal(10) },
  '1505': {
    basic: [1],
    skill: [0.2, 0.2, 0.2, 0.4],
    ult: [160 / 1240, ...Array<number>(9).fill(120 / 1240)],
    follow: [1],
  },
  '1506': { basic: [1], skill: [1] },
  '1507': { basic: [1], skill: [3 / 7, ...Array<number>(4).fill(1 / 7)] },
  '1508': { basic: [1], skill: [1], ult: [1] },
  '1509': {
    basic: [0.3, 0.3, 0.4],
    skill: [0.1, 0.1, 0.2, 0.2, 0.4],
    ult: [4 / 14, ...Array<number>(10).fill(1 / 14)],
  },
  '1510': { basic: [1] },
  '1511': { basic: [1], ult: [0.4, ...Array<number>(5).fill(0.12)], follow: [1] },
  '1512': { basic: [1] },
  '1513': { basic: equal(4), skill: [1], ult: [1] },
  '1514': {
    basic: [1],
    skill: [0.1, 0.1, 0.1, 0.1, 0.6],
    ult: [1],
    follow: [...Array<number>(8).fill(0.05), 0.6],
  },
  '1515': { basic: [1], ult: [1] },
  '8009': { basic: equal(2), skill: [1] },
  // 3.x 的本体常规动作。连携分别以本体和忆灵为攻击者，特殊分支见 segments3.ts。
  '1401': { basic: [1], skill: equal(3), ult: [1] },
  '1402': { basic: [0.2, 0.2, 0.6] },
  '8007': { basic: [1] },
  '1403': { basic: [1], ult: [1], follow: [1] },
  '1404': { basic: [1], skill: [1], ult: [1] },
  '1405': { basic: [1], skill: equal(5), ult: [1] },
  '1406': {
    basic: [1],
    skill: [0.1, 0.1, 0.1, 0.1, 0.1, 0.5],
    ult: [0.75, 0.25],
    follow: [0.2, 0.1, 0.1, 0.6],
  },
  '1407': { basic: [0.2, 0.8], skill: [1] },
  '1408': { basic: [1], skill: [1] },
  '1409': { basic: [1] },
  '1014': {
    basic: [1],
    skill: [0.1, 0.1, 0.1, 0.7],
    ult: [280 / 1380, ...Array<number>(10).fill(110 / 1380)],
  },
  '1015': {
    basic: [0.3, 0.35, 0.35],
    skill: [1],
    ult: [...Array<number>(14).fill(0.04), 0.44],
    follow: [1],
  },
  '1410': { basic: equal(2), ult: [1] },
  '1412': { basic: [1], ult: [1] },
  '1413': { basic: [1] },
  '1414': { basic: [0.3, 0.7], ult: [1], follow: equal(4) },
  '1415': { basic: [1] },
  '1321': { basic: [1], skill: [1], ult: [1], follow: equal(5) },
  // 2.x 只放常规出手。强化普攻、变长弹射、分次斩击和特殊追击参见 segments2.ts。
  '1306': { basic: [1] },
  '1307': { basic: [1], skill: [1], ult: [1] },
  '1312': { basic: [1], skill: [1] },
  '1301': { basic: equal(2), ult: [1] },
  '1304': { basic: [1], ult: [1], follow: equal(7) },
  '1308': { basic: [1], skill: [0.1, 0.1, 0.1, 0.7] },
  '1309': { basic: [0.33, 0.33, 0.34] },
  '1315': { basic: [0.3, 0.7], ult: [0.2, 0.8] },
  '8005': { basic: [1], skill: equal(5) },
  '1310': { basic: [1], skill: [0.4, 0.6] },
  '1314': { basic: [1], ult: [1], follow: [0.15, 0.15, 0.15, 0.15, 0.4] },
  '1218': { basic: [1], skill: [1], ult: [1] },
  '1221': { basic: [1], skill: [1], follow: [1] },
  '1224': { basic: [0.4, 0.6], ult: [1], follow: [1] },
  '1220': { basic: [0.2, 0.2, 0.6], skill: [0.34, 0.33, 0.33], follow: [1] },
  '1222': { basic: [1], skill: [1], ult: [1] },
  '1223': {
    basic: [1],
    skill: [0.15, 0.15, 0.7],
    ult: [1],
    follow: [0.08, 0.08, 0.08, 0.08, 0.08, 0.6],
  },
  '1317': { basic: equal(2), skill: equal(2) },
  '1313': { basic: [1] },
  '1225': { basic: [1] },
  '1001': { basic: [1], ult: equal(4), follow: [1] }, // 三月七
  '1002': { basic: [0.45, 0.55], skill: [0.3, 0.15, 0.15, 0.4], ult: [1] }, // 巡猎丹恒
  '1003': {
    basic: [0.4, 0.6],
    skill: [0.2, 0.2, 0.05, 0.05, 0.05, 0.05, 0.4],
    ult: [1],
    follow: [0.2, 0.2, 0.2, 0.4],
  }, // 姬子
  '1004': { basic: [1], skill: equal(5) }, // 强化瓦尔特，战技五次各 72%
  '1005': { ult: [1] }, // 强化卡芙卡
  '1006': { skill: [1], ult: [1] }, // 强化银狼
  '1008': { basic: [0.3, 0.7], skill: [1], ult: [0.3, 0.1, 0.6] }, // 阿兰
  '1009': { basic: [1], skill: equal(5) }, // 艾丝妲
  '1013': { basic: [1], skill: [0.3, 0.7], ult: [1], follow: [1] }, // 黑塔
  '1101': { basic: [1] }, // 布洛妮娅
  '1102': { ult: [1] }, // 强化希儿
  '1103': { basic: [1], skill: [1], ult: [1] }, // 希露瓦
  '1104': { basic: equal(2), skill: [0.15, 0.35, 0.5] }, // 杰帕德
  '1105': { basic: [1] }, // 娜塔莎
  '1106': { basic: equal(2), skill: [1], ult: [1] }, // 佩拉
  '1107': { basic: [1], skill: [1], follow: [1] }, // 克拉拉，无标记战技
  '1108': { basic: [0.3, 0.3, 0.4], skill: equal(5), ult: equal(4) }, // 桑博
  '1109': { basic: [1], skill: [1], ult: [0.3, 0.7] }, // 虎克
  '1110': { basic: [1] }, // 玲可
  '1111': { basic: [1], skill: [1], ult: [1] }, // 卢卡，未强化普攻
  '1112': { basic: [1], skill: equal(7), follow: equal(7) }, // 托帕，账账未强化
  '1201': { basic: [1], ult: [1] }, // 青雀
  '1202': { basic: [0.3, 0.7] }, // 停云，赐福附伤另计
  '1203': { basic: [0.3, 0.3, 0.4], ult: [1] }, // 罗刹
  '1204': { basic: [0.45, 0.55], skill: [0.4, 0.3, 0.3], ult: [1] }, // 景元，神君为动态段数
  '1205': { ult: [1] }, // 强化刃
  '1206': { basic: [1], skill: [0.3, 0.7], ult: [1] }, // 素裳，剑势另计
  '1207': { basic: [1], ult: [1] }, // 驭空，普通分支
  '1208': { basic: [1], ult: [1] }, // 符玄
  '1209': { basic: [0.5, 0.25, 0.25], skill: equal(4), ult: [1], follow: [0.3, 0.7] }, // 彦卿
  '1210': { basic: [1], skill: [1], ult: [1] }, // 桂乃芬
  '1211': { basic: [1] }, // 白露
  '1212': { skill: [1], ult: [1] }, // 强化镜流，无罅飞光
  '1213': { basic: [0.3, 0.7], ult: [0.3, 0.3, 0.4] }, // 饮月，强化分支由 Enhanced 决定
  '1214': { basic: [0.4, 0.6], skill: [1], ult: [1], follow: equal(3) }, // 雪衣
  '1215': { basic: [1], skill: [1] }, // 寒鸦
  '1302': { basic: [1], skill: [1], ult: [280 / 850, ...Array<number>(6).fill(95 / 850)] }, // 银枝 180 能量
  '1303': { basic: [1] }, // 阮·梅
  '1305': { basic: [1], skill: [1], ult: [1], follow: [1] }, // 真理医生
  '8001': { basic: [1], skill: [1], ult: [1] }, // 物理开拓者
  '8003': { basic: [1], ult: [1] }, // 存护开拓者，普通普攻
}

// 受强化改动影响，旧分段占比未在新版独立复核。新版仍可查到段数。
export const knownCounts: ByAction<number> = {
  '1410': { skill: 2 }, // 海瑟音战技可查段数，暂缺权重
  // 2.x 弹射和大招只登记未加额外段数的次数。特殊分支优先采用运行时数据。
  '1312': { ult: 3 },
  '1220': { ult: 7 },
  '1004': { ult: 2 },
  '1005': { basic: 2, skill: 3, follow: 6 },
  '1006': { basic: 3 },
  '1102': { basic: 2, skill: 4 },
  '1205': { basic: 2, follow: 3 },
  '1212': { basic: 2 },
  '1217': { basic: 4 },
}

// 比例按一次攻击的主目标总削韧归一化。不能把伤害权重直接抄到削韧表。
export const lossWeights: ByAction<number[]> = {
  '1505': { ult: [20 / 65, ...Array<number>(9).fill(5 / 65)] },
  '1507': { skill: [10 / 30, ...Array<number>(4).fill(5 / 30)] },
  '1509': { ult: [40 / 60, ...Array<number>(10).fill(2 / 60)] },
  '1511': { ult: [20 / 45, ...Array<number>(5).fill(5 / 45)] },
  '1401': { skill: equal(3) },
  '1405': { skill: [10 / 30, 5 / 30, 5 / 30, 5 / 30, 5 / 30] },
  '1406': { ult: [1 / 3, 2 / 3] },
  '1014': { ult: [40 / 60, ...Array<number>(10).fill(2 / 60)] },
  '1321': { follow: equal(5) },
  '1304': { follow: equal(7) },
  '8005': { skill: [20 / 40, 5 / 40, 5 / 40, 5 / 40, 5 / 40] },
  '1009': { skill: [10 / 30, 5 / 30, 5 / 30, 5 / 30, 5 / 30] },
  '1108': { skill: [10 / 30, 5 / 30, 5 / 30, 5 / 30, 5 / 30] },
  // 余 5 韧时三段普攻可打出超击破。末段暂取 4，前两段各 3 仍待独立实测。
  '1203': { basic: [0.3, 0.3, 0.4] },
  '1214': { follow: [5 / 15, 5 / 15, 5 / 15] },
  '1302': { ult: [20 / 50, ...Array<number>(6).fill(5 / 50)] },
}
for (const [id, actions] of Object.entries(weights)) {
  const counts = (knownCounts[id] ??= {})
  for (const action of Object.keys(actions) as Attack[]) {
    const n = actions[action]!.length
    counts[action] = n
    // 已核实的单段攻击只有一个可能的扣韧时点。
    if (n === 1) (lossWeights[id] ??= {})[action] = [1]
  }
}
