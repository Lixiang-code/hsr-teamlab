import test from 'node:test'
import assert from 'node:assert/strict'
import { configSchema, resolve, type Config } from '../src/engine/model'
import { optimize, replayBattle, run, type Event } from '../src/engine/rotation'
import { damageReadout } from '../src/engine/damageReadout'
import { spearInputs } from './fixtures/spearInputs'
import spear from './fixtures/replay-spear.json'
import feiying from './fixtures/replay-feiying.json'

function check(c: Config, controlled = false) {
  const team = c.team.map(resolve),
    policy = optimize(c, team)
  const go = (trace: boolean) =>
    controlled
      ? replayBattle(c, team, policy, 49337, spearInputs, trace)
      : run(c, team, policy, 0, trace)
  const x = go(true),
    y = go(false)
  assert.deepEqual(x.combat, y.combat)
  assert.equal(x.total, y.total)
  assert.equal(x.damage300, y.damage300)
  return x
}

test('王棋录像 · 绯英 111 轴三目标，10 轴同招击破，4 轴内结束', () => {
  const r = check(configSchema.parse(feiying))
  const at = (v: number) => r.events.filter((e) => Math.ceil(300 - e.av) === v)
  const early = at(111)
    .filter((e) => e.action === '绯英 · 欢愉技')
    .at(-1)!
  assert.equal(Math.floor(early.damage), 549074)
  assert.deepEqual(
    early.segments!.map((h) => Math.floor(h.damage)),
    [164722, 219629, 164722],
  )
  // 91 轴对照只验证同条件伤害。连续推演中右侧目标仍可能未被击破。
  const middle = at(91)
    .filter((e) => e.action === '绯英 · 欢愉技')
    .at(-1)!
  const sides = middle.segments!
  assert.deepEqual(
    sides.slice(0, 2).map((h) => Math.floor(h.damage)),
    [220715, 264858],
  )
  const right = sides[2].damage / (sides[2].before === 0 ? 1 : 0.9)
  assert.equal(Math.floor(right), 220715)
  assert.equal(Math.floor(middle.damage - sides[2].damage + right), 706290)
  const late = at(10)
  assert.ok(late.filter((e) => Math.floor(e.damage) === 810971).length === 2)
  const idx = late.map((e) => e.slot === 0 && e.action === '终结技').lastIndexOf(true)
  assert.ok(idx >= 0)
  const main = late[idx],
    hits = main.segments!
  assert.equal(hits.length, 10)
  assert.deepEqual([hits[0].before, hits.findIndex((h) => h.after === 0)], [45, 5])
  const extra = late.slice(idx + 1, idx + 1 + hits.length)
  assert.ok(extra.every((e) => e.action === '附加伤害'))
  assert.equal(Math.floor(extra.reduce((d, e) => d + e.damage, main.damage)), 3477743)
  assert.equal(Math.ceil(300 - r.combat!.clearAV!), 4)
})

const film = [
  107463, 1368, 4253, 380913, 551675, 287337, 49123, 361378, 2767, 35084, 379380, 86642, 642212, 59658,
  17237, 674285, 467568, 42521, 2825181, 598898,
]
function read(e: Event) {
  return damageReadout(e)
}
test('漆黑残响录像 · 条件回放的第一波 20 次攻击、跨波状态与扣血上限', () => {
  const r = check(configSchema.parse(spear), true)
  const wave = r.combat!.waves![0]
  assert.ok(wave.end != null && wave.end < 150)
  assert.equal(wave.kills, 4)
  assert.equal(Math.round(wave.damage), 10128370)
  const attacks = r.events.filter((e) => e.frame?.wave === 1 && e.segments?.length)
  assert.deepEqual(
    attacks.map((e) => read(e).total),
    film,
  )
  assert.deepEqual(
    attacks[1].additions?.map((h) => Math.floor(h.damage)),
    [520],
  )
  assert.deepEqual(
    attacks[2].segments!.map((h) => h.mult),
    [15, 135, 15, 135],
  )
  assert.equal(attacks[6].additions?.filter((x) => x.name.includes('时空扭曲')).length, 3)
  assert.equal(attacks[6].frame!.navigator?.decimation, 4)
  assert.deepEqual(
    attacks[6].targets!.map((t) => t.count),
    [2, 1, 1, 1],
  )
  assert.deepEqual(
    attacks.slice(11, 13).map((e) => e.slot),
    [3, 2],
  )
  assert.equal(read(attacks[15]).cumulative[3], 559892)
  assert.ok(read(attacks[15]).overkill > 0)
  assert.deepEqual(
    attacks.slice(16).map((e) => e.frame!.navigator!.decimation),
    [6, 8, 9, 9],
  )
  const skill = attacks[18]
  assert.deepEqual(
    [0, 2, 4, 6].map((i) => read(skill).cumulative[i]),
    [104064, 336887, 569710, 2825181],
  )
  const last = attacks[19]
  // 末段视频逐帧复核。每一行的下标从 1 开始，只比对能读清的累计跳字。
  const checkAt = (e: Event, counts: number[], totals: number[]) => {
    const tally = read(e).cumulative
    assert.deepEqual(
      counts.map((n) => tally[n - 1]),
      totals,
      e.action,
    )
  }
  checkAt(attacks[14], [2, 3, 4, 8], [1541, 4127, 4924, 17237])
  checkAt(
    last,
    [3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 17, 18, 19],
    [
      191186, 212645, 246979, 255562, 264145, 272729, 281312, 315646, 444397, 508773, 530231, 564565,
      573148, 581731, 590315, 598898,
    ],
  )
  // 录像空放的三段仅用于复核显示。没有存活目标，不能记为实际扣血或消耗接续次数。
  const pulse = last.segments![1]
  const empty = (pulse.damage * 80) / 60
  assert.equal(
    Math.floor(
      last.segments!.reduce((a, h) => a + h.damage + h.breakDamage, 0) * (1 + last.supportRatio!) +
        3 * empty * (1 + last.supportRatio!),
    ),
    856400,
  )
  // 瓦尔特的独立附伤在战报中按目标分列，这里按录像中的五次命中复原累计值。
  const welt = attacks[17]
  const atHit = [0, 2, 4, 0, 0, 1, 3, 1, 1]
  assert.equal(welt.additions!.length, atHit.length)
  const rounds = welt.segments!.map((h) => Math.fround(h.damage) + Math.fround(h.breakDamage))
  welt.additions!.forEach((h, i) => (rounds[atHit[i]] += Math.fround(h.damage)))
  assert.deepEqual(
    [2, 3, 4, 5].map((n) => Math.floor(rounds.slice(0, n).reduce((a, b) => a + b, 0))),
    [17603, 22579, 26789, 42521],
  )
  assert.deepEqual([last.frame!.navigator!.beams, last.frame!.navigator!.source], [1, 2])
  assert.equal(last.energyTeam![0], 220)
  const second = r.events.filter((e) => e.frame?.wave === 2 && e.segments?.length)
  assert.ok(second[0].action.includes('接续'))
  assert.ok(second[1].action.includes('歼破'))
  assert.deepEqual(
    second.slice(0, 6).map((e) => read(e).total),
    [169621, 135435, 131794, 1695, 95073, 202654],
  )
  // 第七次出伤，录像将战甲破坏也算进瓦尔特本次战技。独立读数先分别截取整数。
  const breaker = second[6]
  const armor = r.events[r.events.indexOf(breaker) + 1]
  assert.deepEqual([breaker.slot, breaker.action, armor.action], [1, '战技', '机制结算'])
  assert.deepEqual([read(breaker).total, Math.floor(armor.damage)], [29968, 1550260])
  assert.equal(read(breaker).total + Math.floor(armor.damage), 1580228)
  assert.equal(second[0].av, wave.end)
  assert.equal(second[0].frame!.navigator!.beams, 0)
})
