import { lineups } from '../src/engine/lineups'
import { buildParty } from '../src/engine/teamBench'
import { seasonTargets, seasonChoices } from '../src/engine/seasonTargets'
import { stageSetup } from '../src/engine/stageSetup'
import { getStage, healthBars } from '../src/engine/stages'
import { resolve, type Config } from '../src/engine/model'
import { optimize, run } from '../src/engine/rotation'
import type { Stage } from '../src/engine/stageTypes'

// 每类打法各一票，刻意保留打法不同的检验队。装备、策略和站位固定，不能按关卡重新选装。
export const styles = [
  ['直伤', 'ellen-dragon', 'luna-shield'],
  ['追击', 'fei-ash-aven', 'ratio-forge'],
  ['击破', 'fire-dahlia', 'rappa-fugue'],
  ['持续', 'dot-wind', 'dot-song'],
  ['忆灵', 'cast-poem', 'cast-tribbie'],
  ['欢愉', 'wolf-aha', 'tide-aha'],
  ['群攻', 'herta-anaxa', 'argenti-forge'],
  ['反击', 'yunli-ult', 'blade-jade'],
] as const
export const levels = ['中', '高'] as const
export const mean = (x: number[]) => x.reduce((s, v) => s + v, 0) / Math.max(1, x.length)
export function median(x: number[]) {
  const a = x.slice().sort((u, v) => u - v)
  if (!a.length) throw Error('空样本')
  return (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2
}
export const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x))
export function cases(held: boolean) {
  return styles.flatMap(([style, a, b]) =>
    levels.map((grade) => {
      const id = held ? b : a
      const line = lineups.find((l) => l.id === id)
      if (!line) throw Error('基准阵容不存在 ' + id)
      return { style, line, grade, held }
    }),
  )
}
export type TestCase = ReturnType<typeof cases>[number]
export function prepare(stage: Stage, spec: TestCase) {
  const { line, grade } = spec
  const raw = buildParty(line, stage.id, grade)
  const target = seasonTargets.find((t) => t.id === stage.id)
  // 使用本期攻略首选增益，不用同一批样本事后挑最好的一项。
  const choice = target && seasonChoices(target, line)[0]
  const cfg = choice ? stageSetup(raw, stage.id, choice) : raw
  const team = cfg.team.map(resolve)
  const policy = optimize(cfg, team)
  return (sample: number) => measure(cfg, stage, run(cfg, team, policy, sample, true))
}
function measure(cfg: Config, stage: Stage, r: ReturnType<typeof run>) {
  const c = r.combat!
  const end = Math.max(1, c.endAV)
  const hp = stage.waves
    .flat()
    .concat(stage.reserves?.flat() ?? [])
    .flatMap(healthBars)
    .reduce((x, y) => x + y, 0)
  const progress =
    c.clearAV !== null
      ? 1
      : clamp(
          stage.mode === 'pf' && !stage.neutral
            ? (c.stageScore ?? 0) / 40000
            : c.bossProgress && stage.waves.length === 1
              ? 1 - c.bossProgress.remaining / c.bossProgress.total
              : 1 - c.remainingHP / hp,
          0,
          1,
        )
  let count = stage.waves[0].length,
    broken = 0,
    last = 0,
    exposure = 0,
    unarmored = 0
  const first = new Map<number, number>(),
    lifetimes: number[] = []
  for (const event of r.events) {
    const frame = event.frame?.enemies
    if (!frame) continue
    const av = clamp(event.av, last, end)
    exposure += count * (av - last)
    unarmored += broken * (av - last)
    last = av
    const visible = frame.filter((e) => e.hp > 0 && !e.retired)
    count = visible.length
    broken = visible.filter((e) => e.broken).length
    for (const e of frame) {
      if (e.instance == null) continue
      if (!first.has(e.instance)) first.set(e.instance, av)
      if (e.hp <= 0 && first.get(e.instance)! >= 0) {
        lifetimes.push(av - first.get(e.instance)!)
        first.set(e.instance, -1)
      }
    }
  }
  exposure += count * (end - last)
  unarmored += broken * (end - last)
  const mobs =
    c.waves?.flatMap((w) => w.enemies.flatMap((e) => (e.killAV != null ? [e.killAV - w.start] : []))) ??
    []
  // 未打完只提供进度约束，不混入成功场的实际 AV。提前团灭按剩余进度惩罚，避免被当成速通。
  return {
    av: c.clearAV,
    progress,
    defeat: c.defeat,
    elapsed: end,
    effort: c.clearAV ?? Math.max(stage.limit, end) / Math.max(0.1, progress),
    firstBreak: c.breakAV,
    coverage: unarmored / Math.max(1, exposure),
    targets: exposure / end,
    actions: (c.enemyTurns * 100) / end,
    taken: (c.taken * 100) / end,
    kills: c.kills,
    killRate: (c.kills * 100) / end,
    life: lifetimes.length ? median(lifetimes) : mobs.length ? median(mobs) : null,
    choice: cfg.encounter?.challengeChoice,
  }
}
export type Measures = ReturnType<ReturnType<typeof prepare>>
export function realNodes(mode: string) {
  const targets = seasonTargets.filter((t) =>
    mode === 'plight'
      ? getStage(t.id)?.peak?.role === 'plight'
      : mode === 'king'
        ? getStage(t.id)?.peak?.role === 'king'
        : t.mode === mode,
  )
  if (!targets.length) throw Error('无当期节点 ' + mode)
  return targets.map((t) => getStage(t.id)!)
}
export const periods = ['moc', 'pf', 'as', 'king', 'plight'] as const
export type Period = (typeof periods)[number]
export const sampleStart = (held: boolean) => (held ? 840000 : 830000)
export function collect(s: Stage, spec: TestCase, n: number) {
  const play = prepare(s, spec)
  return Array.from({ length: n }, (_, i) => play(sampleStart(spec.held) + i))
}
