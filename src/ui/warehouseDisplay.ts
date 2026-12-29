import type { Config } from '../engine/model'
import type { WarehouseChoice } from '../engine/warehouse'

export function warehouseLabel(choice: WarehouseChoice, fielded = false) {
  const names: string[] = []
  if (choice.moon) names.push('遐蝶')
  if (choice.wall) names.push('银狼 LV.999')
  if (fielded) names.push('阿哈按上阵配装')
  else if (choice.aha != null)
    names.push(choice.aha === 0 ? '阿哈无光锥' : '阿哈专锥叠影 ' + choice.aha)
  return names.join(' · ')
}

export function sameWarehouse(a?: WarehouseChoice, b?: WarehouseChoice) {
  return a?.moon === b?.moon && a?.wall === b?.wall && a?.aha === b?.aha
}

// 榜单的持有假设只跟随载入的方案。切队、换档或手动移除不留下旧条件。
export function withoutWarehouse(config: Config): Config {
  if (!config.warehouse) return config
  const { warehouse, ...rest } = config
  return rest
}
