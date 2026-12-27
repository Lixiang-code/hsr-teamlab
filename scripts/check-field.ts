// 固定样本号从零开始。按同一主动事件对齐后，统计随机结果的分布，不按观测值挑选种子。
import assert from 'node:assert/strict'
import { scenarios } from '../src/engine/presets'
import { fieldChecks, compareField, timeText } from '../src/engine/field'
import { resolve, version } from '../src/engine/model'
import { candidates } from '../src/engine/strategy'
import { run } from '../src/engine/rotation'
import { direct } from '../src/engine/math'
const n = Number(process.argv[2] ?? 256)
if (!Number.isInteger(n) || n < 1 || n > 10000) throw Error('复算组数须为 1 至 10000')
const round = (x: number) => Number(x.toFixed(5))
const results = Object.entries(fieldChecks).map(([key, source]) => {
  const cfg = scenarios.find((x) => x.key === key)!.config
  const team = cfg.team.map(resolve),
    policy = candidates(team, false)[0]
  const rows = source.rows.map(() => ({ loss: [] as number[], same: 0, matched: 0 }))
  const baseline = run(cfg, team, policy, 0, true)
  const open = compareField(source, baseline.events)
  for (let i = 0; i < n; i++) {
    const r = i === 0 ? baseline : run(cfg, team, policy, i, true)
    if (i === 0 || i === n - 1)
      assert.deepEqual({ ...r, events: [], timeline: [] }, run(cfg, team, policy, i, false))
    for (const [j, c] of compareField(source, r.events).entries()) {
      if (c.calculated != null) {
        rows[j].matched++
        if (c.row.damage != null) rows[j].loss.push(c.calculated)
      }
      if (!c.conflicts.length) rows[j].same++
    }
  }
  const details = open.map(({ row, ev, at, conflicts, parts, calculated, delta, nth }, i) => {
    const x = rows[i],
      sorted = x.loss.sort((a, b) => a - b)
    const pct = (p: number) => round(sorted[Math.round((sorted.length - 1) * p)])
    return {
      time: timeText(row.time),
      actor: row.name,
      action: row.action,
      ordinal: nth == null ? null : nth + 1,
      target: row.target,
      sp: row.sp,
      recorded: row.damage,
      at,
      simAction: ev?.action,
      simTarget: ev?.target,
      simSP: ev?.sp,
      av: ev && round(ev.av),
      conflicts,
      calculated: row.damage != null && calculated != null ? round(calculated) : undefined,
      deltaPct: delta != null ? round(delta) : undefined,
      parts: parts.map((p) => ({ ...p, sim: p.sim != null ? round(p.sim) : undefined })),
      actionSamples: x.matched,
      observedChoices: x.same,
      damageRange: sorted.length
        ? { min: pct(0), p05: pct(0.05), median: pct(0.5), p95: pct(0.95), max: pct(1) }
        : undefined,
    }
  })
  return { key, source: source.url, edition: source.edition, seed: cfg.seed, samples: n, details }
})
// 只检验下半首攻的条件敏感性，不把未知减防层数当成已观测输入。
// 录像中停云的战技、终结技显示 10/12，真理医生主伤和赐福首击均未暴击。
const t = scenarios.find((x) => x.key === 'field-ratio')!.config.team.map(resolve)
const debuffs = [0, 1, 2, 3].map((stacks) => {
  function evaluate(raw: number, bonus: number, critExtra: number, resistance = 0) {
    return round(
      direct({
        raw,
        bonus,
        critExtra,
        level: 80,
        enemy: 95,
        shred: 8 * stacks,
        resistance,
        vulnerability: 0,
        broken: false,
      }),
    )
  }
  const clara = (t[1].atk + t[1].baseAtk * 0.08) * 1.125
  const ratio = t[2].atk + t[2].baseAtk * 0.58
  return {
    stacks,
    wind: evaluate(clara, t[1].bonus, 0, 20),
    envoy: evaluate(clara, t[1].bonus, t[1].cd + 10),
    skill: evaluate(ratio * 1.5, t[2].bonus + 50 + 24 + 50, 0),
    lightning: evaluate(ratio * 0.6, 50 + 24 + 50, 0),
    follow: evaluate(ratio * 2.7, t[2].bonus + 50 + 24 + 50 + 30 + 15, 0),
    ult: evaluate(ratio * 2.4, t[2].bonus + 50 + 24 + 50 + 15, 0),
  }
})
console.log(
  JSON.stringify(
    {
      version,
      results,
      conditional: {
        assumptions: '不计额外追击易伤，演绎按 5 项负面。两敌减防层数分别读取同列，不要求相等。',
        debuffs,
      },
    },
    null,
    2,
  ),
)
