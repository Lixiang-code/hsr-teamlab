import type { EncounterState } from './encounter'
import type { Hooks } from './bossField'

// 仲裁助战 60038 / 20032。两者均按助战单位自身最大生命计倍率，未设置精英组加成。
// 基础生命 90，等级组 3 的 100 / 120 级系数，按未舍入值参与运算。
export function peakAidBase(f: EncounterState) {
  return 90 * (f.cfg.enemyLevel === 120 ? 1938.7634 : 484.69086)
}

// 星期日的列车在开场创建，充能和「意气激昂」的叠层均保留到战斗结束。
// OnListenBeforeSkillUse 只计非终结技，每次击破另计。由场地计时器派发，不能打断正在结算的多段攻击。
export class PeakTrain {
  private energy = 12.5
  private casts = 0
  constructor(private f: EncounterState) {}
  useSkill() {
    this.energy = Math.min(200, this.energy + 12.5)
  }
  broken() {
    this.energy = Math.min(200, this.energy + 50)
  }
  get ready() {
    return this.energy >= 200
  }
  get status() {
    return '遥远地平的长音 ' + this.energy + ' / 200 · 已施放 ' + this.casts + ' 次'
  }
  get attackPct() {
    return this.f.peak?.choice === 33 ? this.casts * 20 : 0
  }
  fire(h: Hooks) {
    const label = '遥远地平的长音'
    this.energy = 0
    const f = this.f
    const targets = f.livingEnemies().map((j) => f.foes[j])
    if (!targets.length) return label
    // 6003801，五等段虚数群攻，无视防御，按在场敌人数分摊。
    const amount = (peakAidBase(f) * 3.6) / targets.length / 5
    for (let k = 0; k < 5; k++) {
      for (const target of targets) {
        const j = f.foes.indexOf(target)
        if (j < 0 || target.hp <= 0 || target.retired || f.boss.immune(j)) continue
        const res = f.peak!.res(target, '虚数')
        h.collateral(j, amount * (1 - res / 100), label)
      }
    }
    this.casts++
    h.note(
      label,
      '列车第 ' +
        this.casts +
        ' 次支援' +
        (this.attackPct ? ' · 意气激昂额外攻击力 +' + this.attackPct + '%' : ''),
    )
    return label
  }
}
