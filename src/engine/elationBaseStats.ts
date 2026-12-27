// 只处理单人面板转换，入场预览与战斗共用。欢愉度以百分点为单位。
export function nativeElation(id: string, spd: number, atk: number, def: number, cd: number): number {
  switch (id) {
    case '1501':
      return Math.min(80, Math.floor(Math.max(0, atk - 2000) / 100) * 5)
    case '8009':
      return Math.min(60, Math.floor(Math.max(0, atk - 1000) / 200) * 10)
    case '1502':
      return spd >= 120 ? 30 + Math.min(200, spd - 120) : 0
    case '1506':
      return spd >= 160 ? 50 + Math.min(100, spd - 160) * 2 : 0
    case '1511':
      return spd >= 150 ? 150 : spd >= 125 ? 120 : 0
    case '1503':
      return def >= 2400 ? 32 + Math.min(36, Math.floor((def - 2400) / 100)) * 3 : 0
    case '1505':
      return 0.2 * cd
    case '1513':
      return spd >= 140 ? 30 + Math.min(200, spd - 140) : 0
    default:
      return 0
  }
}
