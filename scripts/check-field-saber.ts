// 同一输入固定种子与样本号。只有可独立辨认的跳字进入差值表，随机攻击保留首样本。
import assert from 'node:assert/strict'
import input from '../examples/field-saber.json'
import { configSchema, resolve, version } from '../src/engine/model'
import { candidates } from '../src/engine/strategy'
import { run } from '../src/engine/rotation'
const c = configSchema.parse(input.config),
  team = c.team.map(resolve),
  policy = candidates(team, false)[0]
const r = run(c, team, policy, 0, true),
  e = r.events.filter((v) => v.decision)
assert.deepEqual({ ...r, events: [], timeline: [] }, run(c, team, policy, 0, false))
const observed: [number, string, string, string?][] = [
  [1.5, '花火', '战技', 'Saber'],
  [6.5, '花火', '终结技'],
  [8.15, 'Saber', '战技', '敌方 1、2'],
  [10.5, '藿藿', '战技', 'Saber'],
  [14, '藿藿', '终结技'],
  [15.9, 'Saber', '战技', '敌方 1、2'],
  [20, 'Saber', '终结技'],
  [24, '吉尔伽美什', '终结技'],
  [30.2, '吉尔伽美什', '战技'],
  [34.8, '花火', '战技', 'Saber'],
  [37.15, 'Saber', '强化普攻'],
]
const round = (x: number) => +x.toFixed(5)
const order = observed.map(([time, actor, move, target], k) => {
  const ev = e[k]
  return {
    time,
    actor,
    move,
    target,
    simActor: ev?.name,
    simMove: ev?.action,
    simTarget: ev?.target,
    simAV: ev && round(ev.av),
    matches: actor === ev?.name && move === ev.action && (!target || target === ev.target),
  }
})
const diff = (v: number, h: number) => ({
  read: v,
  sim: round(h),
  delta: round(h - v),
  deltaPct: round((h / v - 1) * 100),
})
const totals = (
  [
    [2, 91649],
    [5, 277486],
    [6, 1121749],
    [7, 670807],
    [8, 248554],
    [10, 341431],
  ] as const
).map(([k, v]) => ({
  time: order[k].time,
  actor: order[k].actor,
  move: order[k].move,
  ...diff(v, e[k].damage),
}))
const samples = [
  { k: 2, high: [6504, 45529], side: [2660, 18625] },
  { k: 5, high: [17073, 119516], side: [10674, 74723] },
]
const segmentGroups = samples.flatMap(({ k, high, side }) =>
  [high, side].flatMap(([early, last], i) => {
    const s = e[k].segments!.filter((x) => x.target === i + 1)
    assert.equal(s.length, 4)
    return [
      {
        time: order[k].time,
        target: i + 1,
        range: '1–3',
        note: '画面有重叠，同值按组读取',
        ...diff(early, s[0].damage),
      },
      { time: order[k].time, target: i + 1, range: '4', ...diff(last, s[3].damage) },
    ]
  }),
)
const main = e[6].segments!,
  bounces = main.slice(2),
  primary = bounces.find((x) => x.target === 1),
  secondary = bounces.find((x) => x.target === 2)
const range =
  primary && secondary
    ? Array.from({ length: 11 }, (_, n) => {
        const total = main[0].damage + main[1].damage + n * primary.damage + (10 - n) * secondary.damage
        return { hitsOnFirst: n, total: round(total) }
      })
    : []
const shot = e[7].segments!.find((x) => x.crit && x.mult === 100)
console.log(
  JSON.stringify(
    {
      version,
      source: 'https://www.bilibili.com/video/BV1wxgk6QEkJ/',
      scope: '创作体验服开场，配置中的未显示词条见 docs/field-saber.md',
      seed: c.seed,
      sample: 0,
      order,
      totals,
      segmentGroups,
      saberUlt: {
        firstTargetBounces: bounces.filter((x) => x.target === 1).length,
        allCrit: main.every((x) => x.crit),
        hypotheticalBySplit: range,
      },
      gilLastBounce: shot && diff(670807 - 625170, shot.damage),
    },
    null,
    2,
  ),
)
