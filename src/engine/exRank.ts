import type { Unit } from './model'
import type { Follow } from './encounter'

// 4.8 正式表 AvatarExRankConfig 及对应 Avatar_*_00_Ability。独立于 E1 到 E6。
export const exRanks: Record<string, { title: string; effect: string; source: string }> = {
  '1204': {
    title: '万钧入盏，风静灯明',
    effect:
      '神君最多 30 段，满段立即行动。开战及神君行动后强化 4 回合，景元增伤 240%，战技和终结技分别额外叠 6 和 12 段。',
    source: 'https://www.hsrarchive.cc/characters/1204/',
  },
  '1213': {
    title: '沧溟间，月落潮平',
    effect:
      '逆鳞上限 4。全队每消耗 5 点战技点，先获得 3 回合 240% 增伤，再追击全体 6 段共 500%，计作普攻伤害。获得 1 片逆鳞。用逆鳞抵扣也计数。',
    source: 'https://www.hsrarchive.cc/characters/1213/',
  },
  '1308': {
    title: '虚隙一顾…枯骨眠霜',
    effect:
      '队友攻击出手前已有集真赤的目标后，黄泉追击全体 300%，再弹射 6 次各 80%。计作终结技伤害，适用奈落。增加 1 点残梦和 1 层集真赤。黄泉回合开始重置一次。',
    source: 'https://www.hsrarchive.cc/characters/1308/',
  },
}
export type ExtraRankKind = 'crimson' | 'dragon'
// 追加攻击沿用正常的行动后队列。只记录已经达成的触发，不在点位间创建额外回合。
export class ExRankState {
  readonly dragon: number
  readonly acheron: number
  readonly lord: number
  private spent = 0
  private eligible = true
  private queue: ExtraRankKind[] = []
  constructor(team: Unit[]) {
    const member = (id: string) => team.findIndex((u) => u.id === id && u.exRank)
    this.dragon = member('1213')
    this.acheron = member('1308')
    this.lord = member('1204')
  }
  get remainder() {
    return this.spent
  }
  get waiting() {
    return this.queue.length > 0
  }
  enter(i: number) {
    if (i === this.acheron) this.eligible = true
  }
  spend(n: number) {
    if (this.dragon < 0 || n <= 0) return 0
    this.spent += n
    const triggers = Math.floor(this.spent / 5)
    this.spent %= 5
    for (let j = 0; j < triggers; j++) this.queue.push('dragon')
    return triggers
  }
  get canMark() {
    return this.acheron >= 0 && this.eligible && !this.queue.includes('crimson')
  }
  contact(actor: number, marked: boolean) {
    if (!marked || actor === this.acheron || !this.canMark) return false
    this.eligible = false
    this.queue.push('crimson')
    return true
  }
  next(ready: (slot: number) => boolean): Follow | undefined {
    const index = this.queue.findIndex((t) => ready(t === 'dragon' ? this.dragon : this.acheron))
    if (index === -1) return
    const [exRank] = this.queue.splice(index, 1)
    if (exRank === 'dragon')
      return {
        slot: this.dragon,
        name: '奇缘追击 · 沧溟间，月落潮平',
        mult: 500,
        hits: 6,
        energy: 5,
        bonus: 0,
        cd: 0,
        exRank,
      }
    return {
      slot: this.acheron,
      name: '奇缘追击 · 虚隙一顾…枯骨眠霜',
      mult: 780,
      hits: 7,
      energy: 0,
      bonus: 0,
      cd: 0,
      exRank,
    }
  }
}
