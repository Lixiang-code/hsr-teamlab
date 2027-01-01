import { mocFloor, mocSeasons, type MocSeasonId, type MocSide } from './moc'
import { defaultEncounter, defaultConfig, template, type Config, type Query } from './model'

export type HallOptions = NonNullable<Query['hall']>
export function hallSeed(seed: number, side: MocSide) {
  return side === 'upper' ? seed : (seed ^ (side === 'third' ? 0x29c1b4e5 : 0x46da19f3)) >>> 0
}
import { identity } from './model'
export { identity }
export function overlap(a: Config, b: Config) {
  const roster = new Set(a.team.map((x) => identity(x.id)))
  return b.team.filter((y) => roster.has(identity(y.id))).map((y) => y.id)
}
export function stageConfig(input: Config, side: MocSide, options: Omit<HallOptions, 'lower'>): Config {
  const { season, floor, enabled, pct, fixed, elitePct } = options
  const m = mocSeasons.find((s) => s.id === season)!
  const row = mocFloor(season, floor)
  if ((options.third || side === 'third') && !row.third) throw Error('本关不开放星启模式')
  const techniques = input.encounter?.techniques?.filter((id) => input.team.some((v) => v.id === id))
  return {
    ...input,
    cycles: options.third || side === 'third' ? 45 : row.turns,
    sp: 3,
    enemyLevel: row.level,
    enemySpd: 100,
    enemyRes: 0,
    resistance: 0,
    shred: 0,
    vulnerability: 0,
    broken: false,
    team: input.team.map((x) => ({ ...x, start: 50 })),
    encounter: {
      ...defaultEncounter(),
      waves: row[side],
      waveRule: 'memory',
      initiator: input.team.some((m) => m.id === input.encounter?.initiator)
        ? input.encounter?.initiator
        : undefined,
      techniques,
      rules: input.encounter?.rules,
      priority: input.encounter?.priority,
      moc: {
        season,
        floor,
        side,
        separate: !!(options.separate && row.groupStarts?.[0]?.length === 2),
        effect: m.turbulence,
        enabled: enabled ?? true,
        pct,
        ...(m.turbulence === 'weakVolley' && elitePct != null ? { elitePct } : {}),
        fixed,
      },
    },
  }
}
export function scoreHall(
  upper: { cycles: number; won: boolean; alive: boolean }[],
  lower: { cycles: number; won: boolean; alive: boolean }[],
  season: MocSeasonId,
  floor: number,
  third?: { cycles: number; won: boolean; alive: boolean }[],
) {
  const limits = mocFloor(season, floor)
  if (third) {
    if (!limits.third || third.length !== upper.length) throw Error('星启场次或层数不匹配')
    limits.turns = 45
    limits.stars = [15, 30]
  }
  if (!upper.length || upper.length !== lower.length) throw Error('两队样本数不同')
  const counts = [0, 0, 0, 0],
    spent = new Map<number, number>()
  let clears = 0,
    flawless = 0,
    total = 0,
    failedUpper = 0,
    failedLower = 0,
    failedThird = 0,
    prismatic = 0,
    timeout = 0,
    first = 0,
    second = 0
  const rows = upper.map((a, k) => {
    const b = lower[k],
      c = third?.[k],
      used = a.cycles + b.cycles + (c?.cycles ?? 0),
      left = limits.turns - used
    if (!a.won) failedUpper++
    else if (!b.won) failedLower++
    else if (c && !c.won) failedThird++
    else if (left <= 0) timeout++
    const clear = a.won && b.won && (!c || c.won) && left > 0
    const noLoss = a.alive && b.alive && (!c || c.alive)
    const stars = clear
      ? Number(left >= limits.stars[0]) + Number(left >= limits.stars[1]) + Number(noLoss)
      : 0
    const extra = stars === 3 && left >= 33
    if (c && extra) prismatic++
    counts[stars]++
    if (clear) {
      clears++
      first += Number(left >= limits.stars[0])
      second += Number(left >= limits.stars[1])
      total += used
      flawless += Number(noLoss)
      spent.set(used, (spent.get(used) ?? 0) + 1)
    }
    return {
      index: k,
      upper: a.cycles,
      lower: b.cycles,
      ...(c ? { third: c.cycles, prismatic: extra } : {}),
      used,
      clear,
      stars,
    }
  })
  const n = upper.length
  return {
    n,
    clearRate: clears / n,
    threeRate: counts[3] / n,
    counts,
    clears,
    first,
    second,
    flawless,
    failedUpper,
    failedLower,
    ...(third ? { failedThird, prismatic, prismaticRate: prismatic / n } : {}),
    timeout,
    cycled: [...spent].sort(([a], [b]) => a - b),
    mean: clears ? total / clears : null,
    firstRun: rows[0],
    best: rows.filter((r) => r.clear).sort((a, b) => b.stars - a.stars || a.used - b.used)[0] ?? null,
  }
}
export function hallExample() {
  const team = (ids: string[], techniques: string[]): Config => ({
    ...defaultConfig(),
    strategy: 'auto',
    samples: 32,
    team: ids.map((id, j) => ({
      ...template(id, [135, 134, 156, 148][j]),
      atk: j === 0 ? 3150 : 2300,
      crit: j === 0 ? 75 : 15,
      cd: j === 0 ? 160 : 125,
      hp: id === '1208' ? 7100 : id === '1212' ? 6900 : 4400,
      def: id === '1208' ? 1520 : 1100,
      bonus: j === 0 ? 38.88 : 0,
      break: id === '1303' ? 180 : 10,
      eidolon: j === 0 ? 2 : 0,
      ehr: 55,
      start: 50,
    })),
    encounter: { ...defaultEncounter(), techniques },
  })
  return {
    upper: team(['1213', '1006', '1202', '1203'], ['1202', '1203']),
    lower: team(['1212', '1101', '1303', '1208'], ['1303', '1208']),
  }
}

export function analysisConfigs({ config, baseline, hall }: Query): Config[] {
  if (hall)
    return [
      stageConfig(config, 'upper', hall),
      stageConfig(
        {
          ...hall.lower,
          seed: hallSeed(config.seed, 'lower'),
          samples: config.samples,
          strategy: config.strategy,
        },
        'lower',
        hall,
      ),
      ...(hall.third
        ? [
            stageConfig(
              {
                ...hall.third,
                seed: hallSeed(config.seed, 'third'),
                samples: config.samples,
                strategy: config.strategy,
              },
              'third',
              hall,
            ),
          ]
        : []),
    ]
  if (baseline)
    return [
      config,
      { ...baseline, seed: config.seed, samples: config.samples, threshold: config.threshold },
    ]
  return [config]
}
