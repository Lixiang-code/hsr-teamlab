import type { BossMove } from './bossActions'
import type { EncounterState } from './encounter'
import { Toughness } from './break'
import numbers from './enemyNumbers.json'

type Foe = EncounterState['foes'][number]

/** 场景变体只作用于当前实体，不能改写共享模板。 */
export function cocoliaMove(x: Foe, move: BossMove) {
  if (move.name === '创世者的决意') {
    const speed = x.target.phase2Speed
    if (speed != null) x.target.spd = speed
    move.note =
      speed == null
        ? '攻击转为虚数。提速幅度待核，沿用第一阶段面板速度'
        : '攻击转为虚数，二阶段面板速度按设置取 ' + speed
    return
  }
  if (move.name !== '裂魂寒流') return
  if (x.target.cocoliaVariant === '1005012') {
    move.mult = 6.5
    move.effect = { type: 'freeze', chance: 100, turns: 1, value: 1 }
    move.note = '历战余响 · 灭世者的决意附加冻结'
  } else {
    move.note = '普通模板只计档案可确认的单段倍率，整招段数待核'
  }
}

export function cocoliaSpear(x: Foe, owner: Foe | undefined, level: number) {
  const id = x.target.enemyId
  if (
    owner?.target.enemyId !== '1005010' ||
    owner.target.cocoliaVariant !== '1005012' ||
    (id !== '1002013' && id !== '1002014')
  )
    return
  const autoId = id === '1002013' ? '1002017' : '1002018'
  if (x.target.autoId === autoId) return
  const hp = Math.round(209.25 * numbers.levels[level - 1][0])
  x.target.autoId = autoId
  x.hp = x.target.hp = x.phaseHealth[0] = hp
  x.target.toughness = 40
  x.gauge = new Toughness(40, x.target.weaknesses, level, hp, true)
}

/** 序列按单个引擎的恢复次数消费。禁止从击破者的属性反推下一组弱点。 */
export class EngineWeaknesses {
  private steps = new Map<number, number>()
  reset() {
    this.steps.clear()
  }
  spawned(x: Foe, owner: Foe | undefined) {
    if (x.target.enemyId !== '8013141' || owner?.target.enemyId !== '8015010') return
    const plan = owner.target.engineRecoveryWeaknesses
    if (plan) x.target.engineRecoveryWeaknesses = plan.map((row) => [...row])
  }
  recovered(x: Foe) {
    if (x.target.enemyId !== '8013141' || x.hp <= 0 || x.gauge.broken) return
    const n = this.steps.get(x.instance) ?? 0
    this.steps.set(x.instance, n + 1)
    const row = x.target.engineRecoveryWeaknesses?.[n]
    if (!row?.length) return
    x.target.weaknesses = [...row]
    x.gauge.replaceNatural(row)
  }
  status(x: Foe) {
    const n = this.steps.get(x.instance)
    if (!n) return ''
    const known = n <= (x.target.engineRecoveryWeaknesses?.length ?? 0)
    const current = x.target.weaknesses.join('、') || '无'
    return '引擎狭缝 · 第 ' + n + ' 次恢复 · ' + (known ? '指定弱点 ' : '待核，保留 ') + current
  }
}
