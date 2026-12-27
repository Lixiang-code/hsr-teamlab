// 单独运行的自动策略回归。覆盖每个点数边界，包括入场后发生的回点。
import assert from 'node:assert/strict'
import { pointLimit } from '../src/engine/capacity'
import { autoVersion } from '../src/engine/auto'
import {
  chars,
  configSchema,
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
  type Config,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

function scene(id: string, eidolon: number, sp: number, targets: number) {
  // 三位陪测队员和敌人均为 1 速。首个普通出手之前不让他们获得行动机会。
  const team = [id, '1105', '1110', '1211'].map((key, i) => ({
    ...template(key, i ? 1 : 125),
    eidolon: i ? 0 : eidolon,
    cone: '',
    atk: 2200,
    hp: 6400,
    def: 1800,
    crit: 0,
    cd: 0,
    bonus: 0,
    err: 100,
    start: 0,
  }))
  const c: Config = {
    ...defaultConfig(),
    team,
    sp,
    seed: 322,
    samples: 1,
    cycles: 1,
    strategy: 'auto',
    enemyLevel: 80,
    enemySpd: 1,
    encounter: { ...defaultEncounter(), hp: 1e7, rawDamage: 0, weaknesses: [], toughness: 800 },
  }
  if (targets > 1)
    c.encounter!.enemies = Array.from({ length: targets }, (_, j) => ({
      hp: 1e7,
      toughness: 800,
      spd: 1,
      rawDamage: 0,
      weaknesses: [],
      rank: j ? 'normal' : 'elite',
    }))
  return configSchema.parse(c)
}

const roster = chars.filter((u) => u.release.startsWith('4.'))
assert.equal(roster.length, 16)
let cases = 0,
  events = 0
const rows = []
for (const u of roster) {
  const first = []
  for (const targets of [1, 3])
    for (let e = 0; e <= 6; e++) {
      const actions = []
      for (let sp = 0; sp <= pointLimit([u]); sp++) {
        const config = scene(u.id, e, sp, targets)
        const team = config.team.map(resolve),
          policy = candidates(team, false)[0]
        const on = run(config, team, policy, 0, true),
          off = run(config, team, policy, 0, false)
        const key = [u.name, e, targets, sp].join(' / ')
        assert.deepEqual({ ...on, events: [], timeline: [] }, off, key)
        const first = on.events.find((x) => x.decision && x.decision.kind !== 'ult')
        assert.ok(first?.decision && first.slot === 0 && first.decision.method === 'auto', key)
        assert.ok(Number.isFinite(on.total), key)
        for (const x of on.events)
          assert.ok(
            x.sp >= 0 && x.sp <= pointLimit(team) && Number.isFinite(x.damage + x.energy + x.sp),
            key,
          )
        // 检查免点与强制分支，首动前可由入场、召唤或追击改变初始资源。
        const kind = first.decision.kind
        if (u.id === '1508') assert.equal(kind, 'skill', key)
        if (u.id === '1507' || u.id === '1509' || u.id === '1503') assert.equal(kind, 'basic', key)
        if (u.id === '1510' && !first.decision.beforeSP) assert.equal(kind, 'assist', key)
        if (!first.decision.beforeSP && !['1501', '1508', '1510'].includes(u.id))
          assert.equal(kind, 'basic', key)
        if (kind === 'assist') assert.equal(first.decision.beforeSP, first.sp, key)
        actions.push(kind === 'skill' ? '技' : kind === 'assist' ? '助' : '普')
        cases++
        events += on.events.length
      }
      first.push({ targets, e, actions: actions.join('') })
    }
  const defaultAction = first[0].actions
  rows.push({
    id: u.id,
    name: u.name,
    defaultAction,
    variants: first.filter((x) => x.actions !== defaultAction),
  })
}
console.log(JSON.stringify({ version: autoVersion, cases, events, rows }, null, 2))
