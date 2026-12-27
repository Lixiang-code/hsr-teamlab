// 工程根目录用 node_modules/.bin/tsx scripts/check-bosses4.ts 复算。
// 每一编号与场次独立，统计是程序内对账，不能替代游戏对照记录。
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { boss4Ids, bossCatalog, sharedRoster } from '../src/engine/bossCatalog'
import { enemyPreset } from '../src/engine/enemyCatalog'
import { configSchema, defaultConfig, defaultEncounter, resolve, template } from '../src/engine/model'
import { candidates } from '../src/engine/strategy'
import { run } from '../src/engine/rotation'
const rows = []
for (const id of boss4Ids) {
  const p = bossCatalog[id]
  const out = {
    id,
    name: p.name,
    checks: 0,
    phases: 0,
    events: 0,
    final: 0,
    cleared: 0,
    timers: 0,
    attacks: 0,
  }
  for (let k = 0; k < 15; k++) {
    const teams = [
      ['1302', '1003', '1211', '1217'],
      ['1005', '1108', '1210', '1203'],
      ['1004', '1103', '1204', '1208'],
      ['1501', '1502', '1503', '1505'],
      ['1506', '1511', '1513', '1512'],
    ]
    const hp = [1000, 82000, 1200000][Math.floor(k / teams.length)]
    const team = teams[k % teams.length].map((code, i) => ({
      ...template(code, 120 + 5 * i),
      atk: 4100,
      hp: 24000,
      def: 4000,
      start: 80,
      crit: 80,
      cd: 160,
      bonus: 75,
      err: 120,
      eidolon: 4,
    }))
    const cfg = configSchema.parse({
      ...defaultConfig(),
      enemyLevel: 90,
      samples: 1,
      cycles: 8,
      strategy: k % 2 ? 'auto' : 'smart',
      team,
      seed: 417007 + k,
      encounter: {
        ...defaultEncounter(),
        waves: [[{ ...enemyPreset(id, 90), hp }], [{ ...enemyPreset('3001010', 90), hp: 1 }]],
      },
    })
    const units = cfg.team.map(resolve)
    const plans = candidates(units, cfg.strategy === 'smart')
    const chosen = plans[k % plans.length]
    const trace = run(cfg, units, chosen, k, true)
    const silent = run(cfg, units, chosen, k, false)
    const label = id + ' / ' + k
    assert.ok(
      isDeepStrictEqual({ ...trace, events: [], timeline: [] }, silent),
      label + ' 回放与批量不一致',
    )
    const result = trace.combat!
    const phases = result.phases ?? []
    assert.ok(Number.isFinite(trace.total) && trace.total >= 0 && result.remainingHP >= 0, label)
    assert.ok(
      Math.abs(trace.events.reduce((sum, e) => sum + e.damage, 0) - trace.total) < 1e-4,
      label + ' 逐事件伤害',
    )
    assert.ok(
      Math.abs(result.waves!.reduce((sum, w) => sum + w.damage, 0) - trace.total) < 1e-4,
      label + ' 逐波伤害',
    )
    assert.ok(
      phases.every((x, i) => x.id === id && x.phase === i + 2 && x.wave === 1),
      label + ' 转阶段顺序',
    )
    if (phases.length === p.phases - 1) out.final++
    if (result.clearAV != null) {
      assert.equal(result.remainingHP, 0, label)
      assert.equal(result.waves?.length, 2, label)
      assert.equal(phases.length, p.phases - 1, label)
      out.cleared++
    }
    for (const [i, e] of trace.events.entries()) {
      const roster = e.frame?.enemies ?? []
      assert.ok(e.av + 1e-6 >= (trace.events[i - 1]?.av ?? 0), label + ' 时间逆行')
      assert.ok(
        roster.length <= (id === '5014010' ? 6 : 5) &&
          (roster.length <= 5 ||
            roster
              .slice(3)
              .every((x) => x.hp === 0 || x.enemyId === '5012031' || x.enemyId === '5014011')) &&
          roster.every(
            (x) =>
              x.hp >= 0 &&
              x.hp <= x.maxHP + 1e-5 &&
              x.toughness >= 0 &&
              x.toughness <= x.maxToughness + 1e-5,
          ),
        label + ' 面板范围',
      )
      if (e.frame?.wave === 1 && sharedRoster[id])
        assert.ok(
          sharedRoster[id].every((key) => roster.some((e) => e.enemyId === key || e.enemyId === id)),
          label,
        )
      if (e.frame?.wave === 2)
        assert.ok(roster.length === 1 && roster[0].enemyId === '3001010', label + ' 跨波残留')
      if (e.frame?.skill) out.attacks++
    }
    out.timers += trace.timeline.filter((x) => x.owner === '首领独立行动').length
    out.checks++
    out.phases += phases.length
    out.events += trace.events.length
  }
  assert.ok(out.cleared > 0 && out.final > 0, id + ' 未覆盖通关与末阶段')
  rows.push(out)
}
console.log(
  JSON.stringify({
    checks: rows.reduce((n, row) => n + row.checks, 0),
    events: rows.reduce((n, row) => n + row.events, 0),
    rows,
  }),
)
