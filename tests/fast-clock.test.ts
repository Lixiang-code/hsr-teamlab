import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { configSchema, resolve } from '../src/engine/model'
import { optimize, run } from '../src/engine/rotation'

test('虚构战意跨过加速终点时按推进后的 AV 重读阿哈速度，批量分支与逐段回放一致', () => {
  const list = JSON.parse(readFileSync(new URL('../public/evidence.json', import.meta.url), 'utf8'))
  const row = list.rows.find((r: { key: string }) => r.key === 'kafka-10-pf-2028-4-upper')
  const c = configSchema.parse(row.config),
    team = c.team.map(resolve),
    p = optimize(c, team)
  const detail = run(c, team, p, 0, true),
    batch = run(c, team, p, 0)
  const frames = detail.events.filter(
    (e) => e.frame?.elation?.wait !== null && e.frame?.elation?.wait !== undefined,
  )
  const end = frames.findIndex(
    (e, i) =>
      i > 0 &&
      e.frame?.elation?.speed === 80 &&
      frames[i - 1].frame?.elation?.speed === 140 &&
      e.av > frames[i - 1].av,
  )
  assert.ok(end > 0)
  const start = frames[end - 1],
    finish = frames[end]
  const distance = start.frame!.elation!.wait! * 140
  assert.ok(Math.abs(finish.frame!.elation!.wait! - (distance / 80 - (finish.av - start.av))) < 1e-8)
  assert.equal(batch.total, detail.total)
  assert.equal(batch.damage300, detail.damage300)
})
