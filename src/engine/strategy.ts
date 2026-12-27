import type { Unit } from './model'
import { autoCarry, autoSkill, type AutoContext } from './auto'
export type Policy = {
  carry: number
  reserve: number
  secondary: boolean
  savePull: boolean
  autoBase?: boolean
  shortUlt?: boolean
  bankForThree?: boolean
  holdForDraw?: boolean
}
export type Decision = { skill: boolean; reason: string }
const maintainBuff = new Set(['1202', '1303', '1208', '1207'])
export function candidates(team: Unit[], smart: boolean) {
  const ids = team.map((_, i) => i)
  const dps = ids.filter((i) => team[i].p.role === '输出')
  const targets = dps.length ? dps : ids.filter((i) => team[i].p.role !== '生存')
  if (!targets.length) targets.push(0)
  const controls: Policy[] = []
  for (const carry of targets) {
    if (!smart)
      return [
        {
          carry: autoCarry(team, -1, () => true, carry),
          reserve: 1,
          secondary: false,
          savePull: false,
        },
      ]
    // 仅会进入下方对应决策分支的角色，才需要遍历该维度。
    const canPull = team.some((x, i) => i !== carry && x.id === '1101')
    const canSpend = team.some(
      (x, i) =>
        i !== carry &&
        x.id !== '1101' &&
        !maintainBuff.has(x.id) &&
        x.p.role !== '生存' &&
        (x.id === '1201' ||
          x.id === '1213' ||
          ((x.p.skillCost ?? 1) > 0 && (x.p.skill > 0 || !!x.p.skillHp))),
    )
    const primary = team[carry].id
    for (const secondary of canSpend ? [false, true] : [false]) {
      for (const reserve of canPull || secondary ? [0, 1, 2] : [0]) {
        for (const savePull of canPull ? [false, true] : [false]) {
          const base = { carry, reserve, secondary, savePull }
          controls.push(base)
          if (team.some((x) => x.id === '1302')) controls.push({ ...base, shortUlt: true })
          if (primary === '1213') controls.push({ ...base, bankForThree: true })
          if (primary === '1201') controls.push({ ...base, holdForDraw: true })
        }
      }
    }
  }
  return controls
}
// 仅在训练时合并决策完全相同的候选。实战中 2.x 至 4.x 会完整覆盖通用
// decide 的战技选择和理由，以下各分支对应覆盖后的实际读数。其他策略字段始终保留。
function trainingDimensions(team: readonly Unit[], carry: number) {
  let reserve = false
  for (const [i, u] of team.entries()) {
    if (i === carry) continue
    const release = u.c.release
    // Planarcadia.decision 自行决定是否保留最后一点，不读取这两个开关。
    if (release.startsWith('4.')) continue
    if (release.startsWith('3.')) {
      // Amphoreus.skill 仅在副输出判断留点。无消耗技能和 Archer 在此前返回。
      if (u.p.role === '输出' && u.p.skillCost !== 0 && u.id !== '1015') reserve = true
      continue
    }
    if (release.startsWith('2.')) {
      // 匹诺康尼的战技可能随战况改变优先级或消耗，两者均按可能花点处理。
      if (u.p.role === '生存') continue
      reserve = true
      if (u.p.role !== '输出') continue
    } else if (release.startsWith('1.')) {
      if (u.id === '1101') {
        reserve = true
        continue
      }
      if (maintainBuff.has(u.id) || u.p.role === '生存') continue
    }
    // 其余早期队员（含饮月、青雀的强化分支）、2.x 副输出和未知版本保留两维。
    return { reserve: true, secondary: true }
  }
  return { reserve, secondary: false }
}
export function trainingCandidates(team: readonly Unit[], options: Policy[], combat: boolean) {
  if (!combat || options.length < 2 || team.every((u) => u.c.release.startsWith('1.'))) return options
  const dimensions = new Map<number, ReturnType<typeof trainingDimensions>>()
  const seen = new Set<string>()
  return options.filter((p) => {
    if (p.autoBase) return true
    let used = dimensions.get(p.carry)
    if (!used) {
      used = trainingDimensions(team, p.carry)
      dimensions.set(p.carry, used)
    }
    // 按原顺序保留首个原始策略对象，等分时仍选它。只对比较键消去无效维度。
    const key = JSON.stringify({
      ...p,
      reserve: used.reserve ? p.reserve : 0,
      secondary: used.secondary && p.secondary,
    })
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
export function decide(
  team: Unit[],
  i: number,
  sp: number,
  policy: Policy,
  smart: boolean,
  active: boolean,
  next: number,
  context?: AutoContext,
): Decision {
  if (!smart) return autoSkill(team, i, sp, policy.carry, active, context)
  const u = team[i],
    main = i === policy.carry,
    cost = u.p.skillCost ?? 1
  const choose = (skill: boolean, reason: string) => ({ skill, reason })
  if (cost > sp) return choose(false, '战技点不足，普攻回点')
  if (u.id === '1101') {
    if (main) return choose(false, '无其他指定拉条目标')
    if (sp - cost < policy.reserve) return choose(false, '为主输出预留战技点')
    if (policy.savePull && next < 20) return choose(false, '主输出即将行动，保留拉条')
    return choose(true, '将主输出的剩余行动值归零')
  }
  if (maintainBuff.has(u.id)) return choose(!active, active ? '增益仍在，普攻回点' : '补充增益')
  if (u.p.role === '生存') return choose(false, '静态单靶无受伤事件，普攻回点')
  if (main || cost === 0) return choose(u.p.skill > 0 || !!u.p.skillHp, '优先主输出直伤')
  if (!policy.secondary || sp - cost < policy.reserve) return choose(false, '预留点数给主输出与辅助')
  return choose(u.p.skill > 0 || !!u.p.skillHp, '消耗富余战技点')
}
