import { z } from './schema'
import { validEntry } from './opening'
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
    opening: z
      .strictObject({
        initiator: z.string().min(1).max(12),
        techniques: z.array(z.string().min(1).max(12)).max(6),
      })
      .optional(),
    aim: z.enum(['auto', 'center', 'focus', 'finish']),
    window: z.enum(['channel', 'wave', 'phase', 'break', 'acted', 'ready', 'afterUlt', 'none']),
    at: positive,
    // 仅改变王棋首局的停枪选择。后续轮盘仍按生命决定。
    firstShots: z.number().int().min(1).max(5).optional(),
    // 真珠在绯英、欢愉主之间切换底本的手法。
    relay: z
      .strictObject({
        trailSkillFirst: z.boolean(),
        waitForSkill: z.boolean(),
        saveNext: z.boolean(),
        afterAction: z.boolean().optional(),
        finishOnTrail: z.boolean().optional(),
        thirdRelay: z.boolean().optional(),
        controlFeast: z.boolean().optional(),
      })
      .optional(),
    // 在队友进入回合、普通行动尚未出手时插入首大。
    firstUlt: z.strictObject({ slot, turnOf: slot }).optional(),
    // 同窗释放时数组前者优先，次序以玩家可见的本人施放次数计。
    hold: z.array(z.strictObject({ slot, cast: positive })).max(2),
  })
  .refine(
    (t) =>
      (!t.opening || validEntry(t.team, t.opening)) &&
      (t.window === 'none'
        ? !t.hold.length && (t.aim !== 'auto' || !!t.opening || !!t.firstShots)
        : t.hold.length > 0) &&
      (t.hold.length < 2 || t.hold[0].slot !== t.hold[1].slot) &&
      (t.window !== 'acted' || t.at <= 4) &&
      (t.window !== 'afterUlt' || (t.at <= 4 && t.hold.every((h) => h.slot !== t.at - 1))) &&
      (!(t.firstShots || t.relay?.controlFeast) ||
        t.stage === 'king-48-normal' ||
        t.stage === 'king-48-plight') &&
      (!t.relay?.afterAction || t.relay.saveNext) &&
      (!t.relay?.finishOnTrail || (t.relay.afterAction && t.relay.controlFeast)) &&
      (!t.relay?.thirdRelay || t.relay.finishOnTrail) &&
      (!t.relay ||
        (t.window === 'afterUlt' &&
          t.team[t.at - 1] === '1511' &&
          !!t.firstUlt &&
          t.team[t.firstUlt.slot] === '1505' &&
          t.team[t.firstUlt.turnOf] === '1503' &&
          t.hold.some((h) => t.team[h.slot] === '8009' && h.cast === 1) &&
          t.hold.some((h) => t.team[h.slot] === '1505' && h.cast === 2))) &&
      (!t.firstUlt ||
        (t.window === 'afterUlt' &&
          t.firstUlt.slot !== t.firstUlt.turnOf &&
          !t.hold.some((h) => h.slot === t.firstUlt!.slot && h.cast === 1))),
  )
export type Tactic = z.infer<typeof tacticSchema>

export function tacticStage(c: Config) {
  const m = c.encounter?.moc
  return m ? 'hall-' + m.season + '-' + m.side : c.encounter?.challenge
}

export function tacticMatches(t: Tactic, c: Config) {
  const e = c.encounter
  return (
    (!t.opening || validEntry(t.team, t.opening)) &&
    t.stage === tacticStage(c) &&
    t.choice === e?.challengeChoice &&
    (!e?.moc || (!e.moc.separate && e.moc.floor === 12 && e.moc.enabled !== false)) &&
    c.team.length === t.team.length &&
    t.team.every((id, i) => c.team[i].id === id)
  )
}

export function tacticSteps(t: Tactic, names: string[]) {
  const steps: string[] = []
  if (t.opening) {
    const name = (id: string) => names[t.team.indexOf(id)]
    const active = t.opening.techniques
    steps.push(
      '战前秘技使用' +
        (active.map(name).join('、') || '无') +
        '。由' +
        name(t.opening.initiator) +
        '开怪。',
    )
  }
  if (t.aim === 'center')
    steps.push(
      t.window === 'channel'
        ? '主动选敌时优先瞄准各自战场中位，尽量同时打到两侧。'
        : '主动选敌时优先瞄准能覆盖更多敌人的中位。',
    )
  if (t.aim === 'finish') steps.push('主动选敌时优先收掉剩余生命最少的目标。')
  if (t.aim === 'focus') steps.push('可选中首领时优先集火首领。')
  const name = (i: number) => names[i] ?? '第 ' + (i + 1) + ' 位'
  if (t.firstUlt)
    steps.push(
      name(t.firstUlt.turnOf) +
        '回合开始、出手前插入' +
        name(t.firstUlt.slot) +
        '的首次终结技，最多等 45 行动值。',
    )
  if (t.firstShots)
    steps.push(
      '王棋首轮对枪最多开 ' + t.firstShots + ' 枪，命中后停手。主动承担炸膛风险，后续轮盘恢复自动。',
    )
  if (t.relay) {
    steps.push(
      '真珠首大给欢愉主。欢愉主额外回合与随后自然回合依次用' +
        (t.relay.trailSkillFirst ? '战技、普攻。' : '普攻、战技。') +
        '星神前两次战技依次指定绯英、欢愉主。',
    )
    steps.push('升格后欢愉主开大指定星神，真珠第二次开大给绯英。绯英先开大，再用额外回合打战技。')
    if (t.relay.waitForSkill) steps.push('绯英再下一次大招等欢愉主行动后再放，最多等 45 行动值。')
    if (t.relay.afterAction) {
      steps.push('绯英第四次大招等到本人自然回合出手并结清追击后再放，最多等 45 行动值。')
      if (t.relay.controlFeast)
        steps.push(
          '若绯英进入二阶段还能开第五次大招，留到二阶段首次自然阿哈时刻，最多等 75 行动值。若还能连开，第六次大招再等首次饕噬，最多等 45 行动值。',
        )
    } else if (t.relay.saveNext) steps.push('绯英第四次大招留到本人自然回合，最多等 45 行动值。')
    if (t.relay.controlFeast)
      steps.push(
        '王棋二阶段第一管血，星神留大。绯英在时刻内预留大招，等狐狸老师出手后插入。欢愉主自然回合用战技，真珠第三次开大等欢愉主出手后再给，最多等 45 行动值。真珠开大后立刻插入欢愉主大招给星神，额外回合用普攻，再结算联动。首领剩余生命不超过 8% 时绯英留大用普攻，真珠优先强化普攻。' +
          (t.relay.finishOnTrail
            ? '若第六次大招留到了饕噬期间，再等到欢愉主自然回合出手前，最多再等 45 行动值。'
            : '饕噬开始后恢复自动。'),
      )
    if (t.relay.thirdRelay)
      steps.push(
        '三阶段开场欢愉主用战技。真珠开大再给欢愉主一次战技，欢愉主开大指定星神，绯英等联动后再开大，最多等到首次自然阿哈时刻。前两次自然时刻前，星神指定绯英，真珠有临摹时强化普攻。首次自然时刻后结算追击，魔术秀充满就插入，然后绯英开大。星神等绯英进入自然回合再开大，绯英连大时第二次等战技后释放，最多等 45 行动值。绯英、欢愉主各用一次战技。真珠再开大给欢愉主，额外回合和接续的自然回合均用战技。第二次魔术秀留到这次自然出手后，再接绯英大招。欢愉主满能先留大。',
        '第二次自然阿哈时刻后，狐狸追击完先放绯英大招，再结算一魂欢愉技。绯英自然回合战技后再开大。星神战技给绯英，追加攻击后欢愉主开大给星神。联动结束时若魔术秀已满，在星神开大前使用。第二次绯英大招和欢愉主大招最多各等 45 行动值。真珠优先战技为绯英补能。',
      )
  }
  const when = {
    channel: '首领第 ' + t.at + ' 阶段开启连麦',
    wave: '进入第 ' + t.at + ' 波',
    phase: '首领进入第 ' + t.at + ' 阶段',
    break: '首领被击破',
    acted: name(t.at - 1) + ' 完成本次行动',
    afterUlt: name(t.at - 1) + ' 首次施放终结技后',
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
    if (t.hold.length === 2 && t.window !== 'afterUlt')
      steps.push('同时可开大时，先' + name(t.hold[0].slot) + '，后' + name(t.hold[1].slot) + '。')
    steps.push('若条件迟迟未满足，最多等待 ' + waitLimit(t) + ' 行动值，随后恢复自动。')
  }
  return steps
}

export const waitLimit = (t: Tactic) =>
  t.window === 'channel' || t.window === 'afterUlt'
    ? 150
    : t.window === 'wave' || t.window === 'phase'
      ? 80
      : 45
