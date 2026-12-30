import type { Config, Unit } from './model'
import { tacticStage, type Tactic } from './tactic'
import type { Opportunity, TacticTrace } from './tacticBattle'

// 能力只属于角色或光锥。关卡通过实际战斗暴露分场、换波、转阶段和击破机会。
function abilities(u: Unit) {
  return {
    refresh: u.id === '1403', // 天赋：每位其他队友开大可触发一次群体追击，自己开大刷新
    advance: u.passive === '21018' || u.id === '1309',
    support: u.p.role === '辅助',
    protected: u.p.role === '生存',
  }
}
export function proposeTactics(c: Config, units: Unit[], trace: TacticTrace, carry: number) {
  const stage = tacticStage(c)!
  const team = units.map((u) => u.id)
  const perks = units.map(abilities)
  const result: Tactic[] = []
  const used = new Set<string>()
  function add(window: Tactic['window'], at: number, list: Opportunity[], aim: Tactic['aim'] = 'auto') {
    const hold = list.map(({ slot, cast }) => ({ slot, cast }))
    const key = JSON.stringify([window, at, hold, aim])
    if (used.has(key) || result.length >= 3 || hold.some((h) => h.cast > 64)) return
    used.add(key)
    result.push({ v: 1, stage, team, choice: c.encounter?.challengeChoice, window, at, hold, aim })
  }
  const seen = trace.ults.filter((x) => !perks[x.slot].protected)
  // 多次出现的限时命中机制。保留首轮启动，给下一个危险阶段留资源。
  if (trace.channel) {
    const ready = seen
      .filter((x) => x.cast > 1 && x.phase === 1)
      .filter((x, i, all) => all.findIndex((v) => v.slot === x.slot) === i)
    const refresh = ready.find((x) => perks[x.slot].refresh)
    const trigger = ready
      .filter((x) => x !== refresh)
      .sort((a, b) => {
        const merit = (x: Opportunity) =>
          2 * Number(perks[x.slot].advance) + Number(perks[x.slot].support)
        return merit(b) - merit(a)
      })[0]
    // 先保留一次联动名额，不要求任何一个单人试探先胜出。
    if (refresh && trigger) add('channel', 2, [refresh, trigger], 'center')
    if (trigger) add('channel', 2, [trigger], 'center')
    if (refresh) add('channel', 2, [refresh], 'center')
    add('none', 1, [], 'center')
  }
  // 转场前最后一次进攻或辅助大。以真实的施放序号为锚，不写死时间。
  for (const window of ['wave', 'phase'] as const) {
    const at = window === 'wave' ? trace.waves : trace.phases
    if (at < 2) continue
    const previous = seen.filter((x) => x[window] === at - 1).reverse()
    const burst = previous.find((x) => x.slot === carry)
    const buff = previous.find((x) => x.slot !== carry && perks[x.slot].support)
    if (burst && buff && Math.abs(burst.av - buff.av) <= 40) add(window, at, [buff, burst])
    if (burst ?? buff) add(window, at, [burst ?? buff!])
  }
  const wasted = seen.find((x) => perks[x.slot].advance && x.near >= 0)
  if (wasted) add('acted', wasted.near + 1, [wasted])
  const early = seen.find(
    (x) => x.slot === carry && !x.broken && trace.firstBreak > x.av && trace.firstBreak - x.av <= 45,
  )
  if (early) add('break', 1, [early])
  if (trace.multi) {
    add('none', 1, [], 'center')
    add('none', 1, [], stage.startsWith('pf-') ? 'finish' : 'focus')
  }
  return result
}
