import { character, configSchema, type Config } from './model'
import { orderGear } from './orderGear'
import { subRules, tableScale } from './relicTypes'

const quantum = Math.round(subRules.spd[2] * tableScale)

// 仅发布角色与有符号的速度档差。整数档差可精确往返，避免 178.4 - 175.1 的浮点尾差多换一档。
export function orderToken(id: string, delta: number) {
  const steps = Math.round((delta * tableScale) / quantum)
  if (
    !character(id) ||
    !Number.isFinite(delta) ||
    !steps ||
    Math.abs(delta) > 10 ||
    Math.abs(delta - (steps * quantum) / tableScale) > 1 / tableScale
  )
    throw Error('榜单调速的角色或速度档差无效')
  return 'v1/' + id + '/' + steps
}

export function decodeOrder(token: string) {
  const parts = typeof token === 'string' && /^v1\/(\d{4})\/(-?[1-9]\d?)$/.exec(token)
  if (!parts) throw Error('榜单调速记录无效')
  const id = parts[1]
  const delta = (Number(parts[2]) * quantum) / tableScale
  if (orderToken(id, delta) !== token) throw Error('榜单调速记录不匹配')
  return { id, delta }
}

// 从本队已分金、配锥及完成生存换装的实际成员重建。缺少能支付的副词条时，不能直接加面板速度。
export function restoreOrderGear(config: Config, token: string): Config {
  const { id, delta } = decodeOrder(token)
  const index = config.team.findIndex((m) => m.id === id)
  if (index < 0) throw Error('榜单调速角色不在队伍中')
  const fit = orderGear(config.team[index], delta)
  if (!fit || fit.delta !== delta) throw Error('榜单调速与当前遗器预算不匹配')
  const team = config.team.slice()
  team[index] = fit.member
  const updated = { ...config, team }
  return Object.getOwnPropertySymbols(config).length ? configSchema.parse(updated) : updated
}
