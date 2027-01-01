// 独立实战复核使用。只接受选择和判定结果，不接受伤害、生命、能量或行动值的写入。
export type ObservedCast = {
  action?: 'basic' | 'skill' | 'ult'
  notBefore?: number
  afterCast?: readonly [slot: number, count: number]
  assist?: boolean
  target?: number
  support?: number
  bounces?: readonly number[]
  crits?: readonly boolean[]
  additionalCrits?: readonly boolean[]
  trap?: readonly boolean[]
}
// 三个索引依次为波次（从 1 开始）、队内槽位、该槽位从开战起的出手序号（均从 0 开始）。
export type ReplayInputs = Readonly<Record<number, Record<number, Record<number, ObservedCast>>>>
