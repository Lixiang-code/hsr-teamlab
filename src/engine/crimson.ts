// 集真赤按敌方实例分布；一刀完成后重新选择目标，绝不在刀与刀之间开放插队窗口。
import type { EncounterState } from './encounter'
import { roll } from './math'

export class Crimson {
  private marks = new Map<number, number>()
  private serial = 0
  private targets = new Set<number>()
  constructor(private f: EncounterState) {}
  value(instance: number) {
    return this.marks.get(instance) ?? 0
  }
  get total() {
    let total = 0
    for (const x of this.marks.values()) total += x
    return total
  }
  reset() {
    this.marks.clear()
    this.targets.clear()
  }
  begin() {
    this.targets.clear()
  }
  record() {
    this.targets.add(this.f.foe.instance)
  }
  // 同数时按首领、精英、普通排序；同级同印的开场落点以固定样本种子抽取。
  select(affected = false, random = false) {
    const f = this.f
    const living = f.selectable()
    const subset = affected ? living.filter((j) => this.targets.has(f.foes[j].instance)) : living
    const choices = subset.length ? subset : living
    let best = -1,
      ties: number[] = []
    for (const j of choices) {
      const x = f.foes[j]
      const score =
        3 * this.value(x.instance) + (x.profileBoss?.boss ? 2 : x.target.rank === 'elite' ? 1 : 0)
      if (score > best) {
        ties = [j]
        best = score
      } else if (score === best) ties.push(j)
    }
    if (!ties.length) return -1
    if (random && ties.length > 1)
      return ties[Math.floor(roll(f.cfg.seed, f.sample, 1308, this.serial++, 81772) * ties.length)]
    return ties[0]
  }
  add(amount: number, j = this.select()) {
    const id = this.f.foes[j]?.instance
    if (id !== undefined && amount > 0) this.marks.set(id, this.value(id) + amount)
  }
  transfer() {
    const present = new Set(this.f.livingEnemies().map((j) => this.f.foes[j].instance))
    let orphan = 0
    for (const [id, n] of this.marks)
      if (!present.has(id)) {
        this.marks.delete(id)
        orphan += n
      }
    if (orphan) this.add(orphan)
  }
  // 暂时充满未使用时，只撤回新增印记；持有者退场则从转移后的目标撤回。
  rollback(n: number, instance: number) {
    const ids = [instance, ...this.marks.keys()]
    for (const id of new Set(ids)) {
      const take = Math.min(n, this.value(id))
      if (take > 0) this.marks.set(id, this.value(id) - take)
      n -= take
      if (n <= 0) break
    }
  }
  consume(j: number) {
    const id = this.f.foes[j].instance,
      n = Math.min(3, this.value(id))
    if (n) this.marks.set(id, this.value(id) - n)
    return n
  }
}
export type SlashOrder = {
  next: () => number
  strike: (j: number) => number
  consume: (j: number) => number
  transfer: () => void
  clear: () => void
  initial: number
}
