import { inDamageWindow } from './math'
import type { JointState, JointStats } from './jointRanking'
import type { StudySample } from './studyBudget'
import type { Member } from './model'

// 一支队伍可能对应几十种付费终点。每个终点的存储大小与试跑场数无关。
export class JointTotals {
  n = 0
  private front = 0
  private total = 0
  private alive = 0
  private clear = 0
  private clearTime = 0
  private zero = 0
  private flawless = 0
  private zeroAlive = 0
  private broken = 0
  private breakTime = 0
  private score: number | null = null
  private kills = 0
  private sp = 0
  private units = Array.from({ length: 4 }, () => ({ turns: 0, ults: 0, damage: 0 }))
  add(block: StudySample[]) {
    for (const s of block) {
      this.n++
      this.front += s.damage300
      this.total += s.total
      this.alive += s.alive
      this.kills += s.kills
      this.sp += s.sp
      if (s.score != null) this.score = (this.score ?? 0) + s.score
      if (s.breakAV != null) {
        this.broken++
        this.breakTime += s.breakAV
      }
      if (s.clear != null) {
        this.clear++
        this.clearTime += s.clear
        this.flawless += s.alive
        if (inDamageWindow(s.clear)) {
          this.zero++
          this.zeroAlive += s.alive
        }
      }
      s.teamTotals?.forEach((v, i) => {
        this.units[i].turns += v.turns
        this.units[i].ults += v.ults
        this.units[i].damage += v.damage
      })
    }
  }
  stats(): JointStats {
    if (!this.n) throw Error('该联合方案尚未获得可用样本。')
    const n = this.n
    return {
      n,
      damage300: this.front / n,
      total: this.total / n,
      alive: this.alive / n,
      zero: this.zero / n,
      win: this.clear / n,
      flawless: this.flawless / n,
      zeroAlive: this.zeroAlive / n,
      clearAV: this.clear ? this.clearTime / this.clear : null,
      breakAV: this.broken ? this.breakTime / this.broken : null,
      score: this.score == null ? null : this.score / n,
      kills: this.kills / n,
      sp: this.sp / n,
      turns: this.units[0].turns / n,
      ults: this.units[0].ults / n,
      personal: this.units[0].damage / n,
    }
  }
  state(team: Member[]): JointState {
    return {
      team,
      stats: this.stats(),
      units: this.units.map((v) => ({
        turns: v.turns / this.n,
        ults: v.ults / this.n,
        damage: v.damage / this.n,
      })),
    }
  }
}
