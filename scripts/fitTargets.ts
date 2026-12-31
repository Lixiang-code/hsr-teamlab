import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import {
  cases,
  collect,
  realNodes,
  clamp,
  mean,
  median,
  periods,
  type Period,
  type Measures,
} from './targetSamples'
import { makeTarget, targetId, type TargetPanel } from '../src/engine/targetPanel'
import { getStage, healthBars } from '../src/engine/stages'

// 只拟合全体的统计量。按打法、档位、节点等权。未清场时另比较实际推进比例，不把缺失用时记为 0。
const rounded = (n: number) => Number(n.toFixed(4))
export function aggregate(data: Measures[][]) {
  const group = (fn: (s: Measures) => number) => data.map((xs) => mean(xs.map(fn)))
  const avg = (fn: (s: Measures) => number) => rounded(mean(group(fn)))
  // 组内平均后，按打法等权。合并中位数与截尾均值，降低专属增益和极端队的影响。
  const typical = (fn: (s: Measures) => number) => {
    const values = group(fn).sort((a, b) => a - b)
    const k = Math.floor(values.length / 8)
    return rounded((median(values) + mean(values.slice(k, values.length - k))) / 2)
  }
  return {
    win: avg((s) => Number(s.av !== null)),
    death: avg((s) => Number(s.defeat)),
    progress: avg((s) => s.progress),
    av: typical((s) => s.elapsed),
    work: Math.round(Math.exp(typical((s) => Math.log(Math.max(1, s.effort))))),
    first: typical((s) => s.firstBreak ?? Math.min(300, s.elapsed)),
    broken: avg((s) => s.coverage),
    targets: typical((s) => s.targets),
    attacks: typical((s) => s.actions),
    taken: typical((s) => s.taken),
    kills: typical((s) => s.kills),
    life: typical((s) => s.life ?? s.elapsed),
  }
}
type Stats = ReturnType<typeof aggregate>
const relative = (x: number, y: number, eps: number) => Math.abs(Math.log((x + eps) / (y + eps)))
export function loss(mode: Period, a: Stats, b: Stats) {
  const terms = [
    3 * relative(a.work, b.work, 60),
    2 * relative(a.av, b.av, 60),
    3 * Math.abs(a.progress - b.progress),
    1.5 * Math.abs(a.win - b.win),
    1.2 * Math.abs(a.death - b.death),
    relative(a.attacks, b.attacks, 0.35),
    relative(a.taken, b.taken, 600),
    0.85 * relative(a.first, b.first, 20),
    1.5 * Math.abs(a.broken - b.broken),
    relative(a.targets, b.targets, 0.4),
  ]
  if (mode === 'pf') terms.push(0.8 * relative(a.kills, b.kills, 3), 0.6 * relative(a.life, b.life, 18))
  return rounded(mean(terms))
}
type Variables = { hp: number; speed: number; power: number; tough: number; adds: number; mob: number }
function constrain(x: Variables, maxAdds = 4): Variables {
  return {
    hp: Math.round(clamp(x.hp, 1e6, 9e8)),
    speed: rounded(clamp(x.speed, 80, 290)),
    power: rounded(clamp(x.power, 160, 4200)),
    tough: Math.round(clamp(x.tough, 30, 800)),
    adds: Math.round(clamp(x.adds, 0, maxAdds)),
    mob: rounded(clamp(x.mob, 0.1, 3)),
  }
}
function starting(mode: Period) {
  const sources = realNodes(mode)
  const raws = sources.flatMap((s) => s.waves.flat())
  const rows = sources.map((s) =>
    s.waves
      .flat()
      .flatMap(healthBars)
      .reduce((a, b) => a + b, 0),
  )
  return constrain({
    hp: median(rows),
    speed: median(raws.map((u) => u.spd)),
    power: median(raws.map((u) => u.rawDamage)),
    tough: median(raws.map((u) => u.toughness)),
    adds: 0,
    mob: 1,
  })
}
function build(mode: Period, v: Variables, ref: Stats): TargetPanel {
  const sources = realNodes(mode)
  const piece = (share: number, count: number, gauge: number, ratio: number) => {
    const boss = Math.max(1, Math.round((v.hp * share) / (1 + (count - 1) * ratio)))
    const mob = count > 1 ? Math.max(1, Math.round(boss * ratio)) : 0
    return { boss, mob, count, gauge }
  }
  const under = mode === 'king' || mode === 'plight'
  // 同一批次固定两波/三波骨架。只利用当期各阶段血量比例确定王棋各段的相对长度。
  const bars = healthBars(sources[0].waves[0][0])
  const total = bars.reduce((a, b) => a + b, 0)
  const n = Math.round(clamp(ref.kills * 0.36 * v.mob ** -0.3, 8, 35))
  const rows = under
    ? bars.map((x) => piece(x / total, 1 + v.adds, 1, 0.047 * v.mob))
    : mode === 'moc'
      ? [piece(0.24, 2, 0.65, 1), piece(0.76, 1 + v.adds, 1.35, 0.068 * v.mob)]
      : mode === 'pf'
        ? [
            piece(0.09, 20, 0.45, 1),
            piece(0.26, n, 0.88, 0.052 * v.mob),
            piece(0.65, n + 2, 1, 0.023 * v.mob),
          ]
        : [piece(0.5, 1 + v.adds, 1, 0.045 * v.mob), piece(0.5, 1 + v.adds, 1, 0.045 * v.mob)]
  return {
    sources: sources.map((t) => t.id),
    level: Math.round(mean(sources.map((t) => t.level))),
    limit: sources[0].limit,
    speed: v.speed,
    power: v.power,
    toughness: v.tough,
    effectRes: Math.round(median(sources.flatMap((s) => s.waves.flat().map((t) => t.effectRes ?? 0)))),
    rows,
  }
}
// 仅限离线程序。在同一进程中逐一替换通用靶的注册值，评估完毕后完整恢复。正式节点从不被改写。
function evaluate(mode: Period, panel: TargetPanel, held: boolean, n: number) {
  const active = getStage(targetId(mode))!
  const previous = { ...active }
  const source = realNodes(mode)[0]
  try {
    delete active.reserves
    Object.assign(active, makeTarget(mode, panel, source.source))
    return aggregate(cases(held).map((spec) => collect(active, spec, n)))
  } finally {
    delete active.reserves
    Object.assign(active, previous)
  }
}
export type Reference = { hero: string; grade: string; nodes: string[]; real: Measures[][] }
export function fit(mode: Period, raw: Reference[]) {
  const input = realNodes(mode)
  const group = (held: boolean) => {
    const names = cases(held)
    return aggregate(
      names.map(({ line, grade }) => {
        const entry = raw.find((x) => x.hero === line.id && x.grade === grade)!
        assert.deepEqual(
          entry.nodes,
          input.map((t) => t.id),
        )
        assert.equal(entry.real.length, input.length)
        assert.ok(entry.real.every((e) => e.length === 2))
        return entry.real.flat()
      }),
    )
  }
  const ref = group(false)
  const trace: { vars: Variables; stats: Stats; loss: number }[] = []
  const attempt = (v: Variables) => {
    const vars = constrain(v, mode === 'as' ? 14 : 4)
    const dup = trace.find((t) => JSON.stringify(t.vars) === JSON.stringify(vars))
    if (dup) return dup
    const stats = evaluate(mode, build(mode, vars, ref), false, 1)
    const item = { vars, stats, loss: loss(mode, ref, stats) }
    trace.push(item)
    console.error(mode, trace.length, '训练距离', item.loss)
    return item
  }
  let best = attempt(starting(mode))
  let base = best
  const factor = (a: number, b: number, floor: number) => clamp((a + floor) / (b + floor), 0.42, 2.6)
  for (let i = 0; i < 6; i++) {
    const { vars: v, stats: s } = base
    const pace = factor(ref.attacks, s.attacks, 0.5)
    const hp = factor(ref.work, s.work, 50) ** 0.7 * factor(s.progress, ref.progress, 0.08) ** 0.5
    const power = factor(ref.taken, s.taken, 700) / pace ** 0.6
    const gauge = factor(ref.first, s.first, 24) ** 0.72 * factor(s.broken, ref.broken, 0.15) ** 0.4
    const adds = mode === 'pf' ? 0 : v.adds + Math.round((ref.targets - s.targets) * 1.22)
    const item = attempt({
      hp: v.hp * clamp(hp, 0.45, 2.2),
      speed: v.speed * pace ** 0.55,
      power: v.power * power ** 0.65,
      tough: v.tough * gauge,
      adds,
      mob: v.mob * factor(ref.life, s.life, 25) ** 0.32,
    })
    if (item.loss < best.loss) best = item
    base = item
  }
  for (const key of ['hp', 'tough', 'speed', 'power', 'mob'] as const) {
    const center = best.vars
    for (const multiplier of [0.79, 1.26]) {
      const a = attempt({ ...center, [key]: center[key] * multiplier })
      if (a.loss < best.loss) best = a
    }
  }
  // 细化窗口边缘的血量断点。末日的持续增援单独试有限补位，避免把 4 个短命陪战当成全程 5 目标。
  if (mode === 'moc' || mode === 'king') {
    const center = best.vars
    for (const hp of [0.86, 0.92, 0.96, 1.08]) {
      const trial = attempt({ ...center, hp: center.hp * hp })
      if (trial.loss < best.loss) best = trial
    }
  }
  if (mode === 'as') {
    const center = best.vars
    for (const adds of [7, 10, 14])
      for (const speed of [0.64, 0.84]) {
        const trial = attempt({ ...center, adds, speed: center.speed * speed, mob: 2.65 })
        if (trial.loss < best.loss) best = trial
      }
  }
  const panel = build(mode, best.vars, ref)
  const baseline = build(mode, trace[0].vars, ref)
  const verify = group(true)
  const begin = evaluate(mode, baseline, true, 2)
  const after = evaluate(mode, panel, true, 2)
  console.log('holdout', mode, loss(mode, verify, begin), loss(mode, verify, after))
  return {
    panel,
    training: { reference: ref, initial: trace[0], fitted: best, iterations: trace.length },
    validation: {
      reference: verify,
      initial: begin,
      fitted: after,
      before: loss(mode, verify, begin),
      after: loss(mode, verify, after),
    },
  }
}
// 同一期战斗规则变更时保留既有面板和训练过程。只用独立检验队重跑实关、起始靶和校准靶。
export function recheck(mode: Period, previous: ReturnType<typeof fit>) {
  const { panel, training } = previous
  const nodes = realNodes(mode)
  assert.deepEqual(
    panel.sources,
    nodes.map((n) => n.id),
  )
  const reference = aggregate(cases(true).map((spec) => nodes.flatMap((s) => collect(s, spec, 2))))
  const baseline = build(mode, training.initial.vars, training.reference)
  const initial = evaluate(mode, baseline, true, 2)
  const fitted = evaluate(mode, panel, true, 2)
  return {
    panel,
    training,
    validation: {
      reference,
      initial,
      fitted,
      before: loss(mode, reference, initial),
      after: loss(mode, reference, fitted),
    },
  }
}
const mode = periods.find((m) => m === process.argv[2])
if (mode) {
  const reference = JSON.parse(readFileSync(process.argv[3], 'utf8'))
  const output = fit(mode, reference)
  writeFileSync(process.argv[4], JSON.stringify(output, null, 2) + '\n')
}
