// StarRailRes 4.7.0, 03907e798b46f9eb109a1f882055cdf49ce3d374
// index_min/cn/{characters,character_skill_trees,relic_main_affixes}.json
// 只计满解锁小行迹。强化角色只计强化后分支，速度为固定值，百分比 10 表示 10%。
export const traces: Record<
  string,
  Partial<
    Record<
      | 'atkPct'
      | 'hpPct'
      | 'defPct'
      | 'spd'
      | 'crit'
      | 'cd'
      | 'bonus'
      | 'ehr'
      | 'res'
      | 'break'
      | 'elation',
      number
    >
  >
> = {
  '1501': { elation: 28.0, crit: 12.0, cd: 13.3 },
  '1502': { crit: 18.7, spd: 9.0, elation: 10.0 },
  '1503': { defPct: 22.5, spd: 9.0, res: 10.0, elation: 10.0 },
  '1504': { cd: 37.3, bonus: 14.4, atkPct: 10.0 },
  '1505': { crit: 18.7, elation: 18.0, spd: 5.0 },
  '1506': { crit: 18.7, spd: 9.0, elation: 10.0 },
  '1507': { bonus: 22.4, crit: 12.0, hpPct: 10.0 },
  '1508': { cd: 37.3, atkPct: 18.0, bonus: 8.0 },
  '1509': { crit: 18.7, atkPct: 18.0, bonus: 8.0 },
  '1510': { atkPct: 28.0, crit: 12.0, bonus: 8.0 },
  '1511': { cd: 37.3, crit: 12.0, spd: 5.0 },
  '1512': { spd: 14.0, hpPct: 18.0, crit: 6.7 },
  '1513': { crit: 18.7, spd: 9.0, elation: 10.0 },
  '8009': { atkPct: 28.0, crit: 12.0, cd: 13.3 },
  '1514': { crit: 18.7, bonus: 14.4, spd: 5 },
  '1515': { atkPct: 18, bonus: 22.4, spd: 5 },
  '1401': { bonus: 22.4, atkPct: 18.0, spd: 5.0 },
  '1402': { bonus: 22.4, crit: 12.0, defPct: 12.5 },
  '8007': { cd: 37.3, atkPct: 14.0, hpPct: 14.0 },
  '1403': { cd: 37.3, crit: 12.0, hpPct: 10.0 },
  '1404': { cd: 37.3, hpPct: 18.0, spd: 5.0 },
  '1407': { crit: 18.7, bonus: 14.4, cd: 13.3 },
  '1405': { bonus: 22.4, crit: 12.0, hpPct: 10.0 },
  '1409': { spd: 14.0, res: 18.0, hpPct: 10.0 },
  '1406': { spd: 14.0, bonus: 14.4, ehr: 10.0 },
  '1408': { cd: 37.3, crit: 12.0, spd: 5.0 },
  '1014': { bonus: 22.4, crit: 12.0, hpPct: 10.0 },
  '1015': { bonus: 22.4, atkPct: 18.0, crit: 6.7 },
  '1410': { spd: 14.0, atkPct: 18.0, ehr: 10.0 },
  '1412': { bonus: 22.4, atkPct: 18.0, hpPct: 10.0 },
  '1413': { crit: 18.7, hpPct: 18.0, cd: 13.3 },
  '1414': { atkPct: 28.0, defPct: 22.5, spd: 5.0 },
  '1415': { cd: 37.3, spd: 9.0, hpPct: 10.0 },
  '1321': { break: 37.3, res: 18.0, spd: 5.0 },
  '1306': { hpPct: 28.0, cd: 24.0, res: 10.0 },
  '1307': { atkPct: 28.0, bonus: 14.4, ehr: 10.0 },
  '1312': { bonus: 22.4, defPct: 22.5, crit: 6.7 },
  '1308': { atkPct: 28.0, cd: 24.0, bonus: 8.0 },
  '1301': { res: 28.0, break: 13.3, hpPct: 18.0 },
  '1304': { defPct: 35.0, bonus: 14.4, res: 10.0 },
  '1309': { atkPct: 28.0, hpPct: 18.0, spd: 5.0 },
  '1315': { break: 37.3, atkPct: 18.0, hpPct: 10.0 },
  '8005': { break: 37.3, bonus: 14.4, res: 10.0 },
  '1310': { break: 37.3, res: 18.0, spd: 5.0 },
  '1314': { bonus: 22.4, atkPct: 18.0, res: 10.0 },
  '1218': { ehr: 28.0, bonus: 14.4, spd: 5.0 },
  '1221': { atkPct: 28.0, hpPct: 18.0, crit: 6.7 },
  '1224': { atkPct: 28.0, cd: 24.0, defPct: 12.5 },
  '1220': { atkPct: 28.0, crit: 12.0, defPct: 12.5 },
  '1222': { break: 37.3, hpPct: 18.0, atkPct: 10.0 },
  '1223': { cd: 37.3, atkPct: 18.0, hpPct: 10.0 },
  '1317': { atkPct: 28.0, spd: 9.0, break: 13.3 },
  '1225': { spd: 14.0, break: 24.0, hpPct: 10.0 },
  '1313': { cd: 37.3, res: 18.0, defPct: 12.5 },
  '1001': { bonus: 22.4, defPct: 22.5, res: 10 }, // 三月七
  '1002': { bonus: 22.4, atkPct: 18, defPct: 12.5 }, // 丹恒
  '1003': { bonus: 22.4, atkPct: 18, res: 10 }, // 姬子
  '1004': { ehr: 28, bonus: 14.4, res: 10 }, // 瓦尔特（强化后）
  '1008': { atkPct: 28, res: 18, hpPct: 10 }, // 阿兰
  '1009': { bonus: 22.4, defPct: 22.5, crit: 6.7 }, // 艾丝妲
  '1013': { bonus: 22.4, defPct: 22.5, crit: 6.7 }, // 黑塔
  '1101': { bonus: 22.4, cd: 24, res: 10 }, // 布洛妮娅
  '1102': { atkPct: 28, cd: 24, defPct: 12.5 }, // 希儿（强化后）
  '1103': { crit: 18.7, ehr: 18, res: 10 }, // 希露瓦
  '1104': { bonus: 22.4, res: 18, defPct: 12.5 }, // 杰帕德
  '1105': { hpPct: 28, res: 18, defPct: 12.5 }, // 娜塔莎
  '1106': { bonus: 22.4, atkPct: 18, ehr: 10 }, // 佩拉
  '1107': { atkPct: 28, bonus: 14.4, hpPct: 10 }, // 克拉拉
  '1108': { atkPct: 28, ehr: 18, res: 10 }, // 桑博
  '1109': { atkPct: 28, hpPct: 18, cd: 13.3 }, // 虎克
  '1201': { atkPct: 28, bonus: 14.4, defPct: 12.5 }, // 青雀
  '1202': { atkPct: 28, defPct: 22.5, bonus: 8 }, // 停云
  '1204': { atkPct: 28, crit: 12, defPct: 12.5 }, // 景元
  '1206': { atkPct: 28, hpPct: 18, defPct: 12.5 }, // 素裳
  '1209': { atkPct: 28, bonus: 14.4, hpPct: 10 }, // 彦卿
  '1211': { hpPct: 28, defPct: 22.5, res: 10 }, // 白露
  '8001': { atkPct: 28, hpPct: 18, defPct: 12.5 }, // 开拓者·毁灭
  '8003': { defPct: 35, atkPct: 18, hpPct: 10 }, // 开拓者·存护
  '1006': { atkPct: 28, ehr: 18, bonus: 8 }, // 银狼（强化后）
  '1203': { atkPct: 28, hpPct: 18, defPct: 12.5 }, // 罗刹
  '1207': { bonus: 22.4, hpPct: 18, atkPct: 10 }, // 驭空
  '1005': { atkPct: 28, ehr: 18, hpPct: 10 }, // 卡芙卡（强化后）
  '1111': { atkPct: 28, ehr: 18, defPct: 12.5 }, // 卢卡
  '1205': { hpPct: 28, crit: 12, res: 10 }, // 刃（强化后）
  '1110': { hpPct: 28, defPct: 22.5, res: 10 }, // 玲可
  '1208': { crit: 18.7, hpPct: 18, res: 10 }, // 符玄
  '1213': { bonus: 22.4, crit: 12, hpPct: 10 }, // 丹恒·饮月
  '1112': { bonus: 22.4, crit: 12, hpPct: 10 }, // 托帕&账账
  '1210': { bonus: 22.4, break: 24, ehr: 10 }, // 桂乃芬
  '1212': { cd: 37.3, spd: 9, hpPct: 10 }, // 镜流（强化后）
  '1215': { atkPct: 28, spd: 9, hpPct: 10 }, // 寒鸦
  '1217': { hpPct: 28, res: 18, spd: 5 }, // 藿藿（强化后）
  '1302': { atkPct: 28, bonus: 14.4, hpPct: 10 }, // 银枝
  '1214': { break: 37.3, hpPct: 18, bonus: 8 }, // 雪衣
  '1303': { break: 37.3, defPct: 22.5, spd: 5 }, // 阮·梅
  '1305': { atkPct: 28, crit: 12, defPct: 12.5 }, // 真理医生
}

// 五星 +15 主词条。按公开表中十进制 base + 15 × step 计算，保留来源小数。
export const mainStats5Max = {
  hp: 705.6,
  atk: 352.8,
  hpPct: 43.2,
  atkPct: 43.2,
  defPct: 54.0000015,
  crit: 32.4,
  cd: 64.8,
  heal: 34.5606,
  ehr: 43.2,
  spd: 25.032,
  bonus: 38.8803015,
  break: 64.8,
  err: 19.4394015,
} as const
