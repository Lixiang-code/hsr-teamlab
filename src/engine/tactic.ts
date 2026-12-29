import { z } from './schema'
import type { Config } from './model'

// 存储玩家可以观察和复现的条件，不允许携带随机数、战报索引或任意脚本。
const slot = z.number().int().min(0).max(3)
const positive = z.number().int().min(1).max(64)
export const tacticSchema = z
  .strictObject({
    v: z.literal(1),
    stage: z.string().min(1).max(80),
    team: z.array(z.string().min(1).max(12)).length(4),
    choice: z.string().max(48).optional(),
    aim: z.enum(['auto', 'center', 'focus', 'finish']),
    window: z.enum(['channel', 'wave', 'phase', 'break', 'acted', 'ready', 'none']),
    at: positive,
    // 同窗释放时数组前者优先。每人只改一次，次序以玩家可见的本人施放次数计。
    hold: z.array(z.strictObject({ slot, cast: positive })).max(2),
  })
  .refine(
    (t) =>
      (t.window === 'none' ? !t.hold.length && t.aim !== 'auto' : t.hold.length > 0) &&
      (t.hold.length < 2 || t.hold[0].slot !== t.hold[1].slot) &&
      (t.window !== 'acted' || t.at <= 4),
  )
export type Tactic = z.infer<typeof tacticSchema>

export function tacticStage(c: Config) {
  const m = c.encounter?.moc
  return m ? 'hall-' + m.season + '-' + m.side : c.encounter?.challenge
}

export function tacticMatches(t: Tactic, c: Config) {
  const e = c.encounter
  return (
    t.stage === tacticStage(c) &&
    t.choice === e?.challengeChoice &&
    (!e?.moc || (!e.moc.separate && e.moc.floor === 12 && e.moc.enabled !== false)) &&
    c.team.length === t.team.length &&
    t.team.every((id, i) => c.team[i].id === id)
  )
}

export function tacticSteps(t: Tactic, names: string[]) {
  const steps: string[] = []
  if (t.aim === 'center')
    steps.push(
      t.window === 'channel'
        ? '主动选敌时优先瞄准各自战场中位，尽量同时打到两侧。'
        : '主动选敌时优先瞄准能覆盖更多敌人的中位。',
    )
  if (t.aim === 'finish') steps.push('主动选敌时优先收掉剩余生命最少的目标。')
  if (t.aim === 'focus') steps.push('可选中首领时优先集火首领。')
  const name = (i: number) => names[i] ?? '第 ' + (i + 1) + ' 位'
  const when = {
    channel: '首领第 ' + t.at + ' 阶段开启连麦',
    wave: '进入第 ' + t.at + ' 波',
    phase: '首领进入第 ' + t.at + ' 阶段',
    break: '首领被击破',
    acted: name(t.at - 1) + ' 完成本次行动',
    ready: '队友的终结技能量充满',
    none: '',
  }[t.window]
  if (t.hold.length) {
    steps.push(
      '将' +
        t.hold.map((h) => name(h.slot) + '的第 ' + h.cast + ' 次终结技').join('、') +
        '留到' +
        when +
        '时释放。',
    )
    if (t.hold.length === 2)
      steps.push('同时可开大时，先' + name(t.hold[0].slot) + '，后' + name(t.hold[1].slot) + '。')
    steps.push('若条件迟迟未满足，最多等待 ' + waitLimit(t) + ' 行动值，随后恢复自动。')
  }
  return steps
}

export const waitLimit = (t: Tactic) =>
  t.window === 'channel' ? 150 : t.window === 'wave' || t.window === 'phase' ? 80 : 45
