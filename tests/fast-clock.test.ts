import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { configSchema, resolve } from '../src/engine/model'
import { optimize, run } from '../src/engine/rotation'

function checkClock(sample: number, spent: boolean) {
  const list = JSON.parse(readFileSync(new URL('../public/evidence.json', import.meta.url), 'utf8'))
  const row = list.rows.find((r: { key: string }) => r.key === 'kafka-10-pf-2028-4-upper')
  const c = configSchema.parse(row.config),
    team = c.team.map(resolve),
    p = optimize(c, team)
  const detail = run(c, team, p, sample, true),
    batch = run(c, team, p, sample)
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
  if (spent) {
    // 上一帧还在阿哈时刻中，结算后笑点归零。重新获得笑点之前不推进阿哈。
    assert.equal(start.frame!.elation!.spent, start.frame!.elation!.punch)
    assert.ok(
      detail.events.some((e) => e.av === start.av && e.action === '阿哈结算' && !e.frame?.elation),
    )
    assert.equal(finish.frame!.elation!.wait, 10000 / 80)
  } else {
    assert.ok(start.frame!.elation!.punch > 0 && !start.frame!.elation!.spent)
    assert.ok(Math.abs(finish.frame!.elation!.wait! - (distance / 80 - (finish.av - start.av))) < 1e-8)
  }
  assert.equal(batch.total, detail.total)
  assert.equal(batch.damage300, detail.damage300)
}

test('虚构战意跨过加速终点时按推进后的 AV 重读阿哈速度，批量分支与逐段回放一致', () =>
  checkClock(1, false))
test('虚构战意加速期间耗尽笑点，恢复常速后重新获得笑点从整条开始', () => checkClock(0, true))
