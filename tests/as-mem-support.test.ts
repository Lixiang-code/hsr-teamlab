import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultConfig, defaultEncounter, resolve, template, type Config } from '../src/engine/model'
import { optimize, run, type Event } from '../src/engine/rotation'
import { stageSetup } from '../src/engine/stageSetup'

function replay(cfg: Config) {
  const units = cfg.team.map(resolve)
  return run(cfg, units, optimize(cfg, units), 0, true).events
}

function general(choice: string) {
  const team = ['1407', '1413', '8007', '1409'].map((id, i) => ({
    ...template(id, [90, 141, 173, 189][i]),
    hp: 5800,
    def: 1050,
    crit: 0,
    cd: 100,
    start: id === '8007' ? 100 : 60,
    eidolon: id === '8007' ? 6 : 0,
    cone: '',
  }))
  return replay(
    stageSetup({ ...defaultConfig(), strategy: 'auto', team, samples: 1 }, 'as-3023-4-1', choice),
  )
}

function bonus(events: Event[], action: string, count: number) {
  const hit = events.find((e) => e.action === action && e.frame?.memos?.length === count)
  const first = hit?.segments?.[0]
  assert.ok(first, action + ' · 在场忆灵 ' + count)
  return first.bonus
}

test('前尘影事按实际在场忆灵数判定，两个时不加成，满三个时覆盖忆灵本身', () => {
  const neutral = general('none')
  const boosted = general('3111080')
  const delta = (action: string, count: number) =>
    bonus(boosted, action, count) - bonus(neutral, action, count)
  assert.equal(delta('迷迷 · 终结技', 2), 0)
  assert.equal(delta('长夜 · 独立行动', 2), 0)
  assert.equal(delta('长夜 · 消耗忆质', 3), 60)
  assert.equal(delta('死龙 · 焰息 1', 3), 60)
})

test('迷迷的声援按常胜军实际受到的原伤结算，坚防守备与战甲都只参与一次', () => {
  const events = general('none')
  const verified = new Set<string>()
  for (const [i, event] of events.entries()) {
    if (event.slot !== 0 || !['遐蝶', '死龙'].includes(event.name)) continue
    const hit = event.targets?.find((t) => t.index === 0)
    const boss = event.frame?.enemies?.find((enemy) => enemy.number === 1)
    // 只取全招处于相同守备状态、没有击破附伤和溢出截断的样本。
    if (!hit?.damage || hit.instant || hit.bonus || !boss || boss.hp < hit.damage) continue
    if ((hit.gauge === 0) !== boss.broken) continue
    for (let j = i + 1; j < events.length; j++) {
      const extra = events[j]
      if (extra.av !== event.av || extra.segments?.length) break
      if (extra.reason !== '迷迷的声援' || extra.frame?.targetNumber !== 1) continue
      // 满级声援 30%，四魂对无能量上限的遐蝶额外提高 6%，一魂共享给死龙。
      const label = event.name + (boss.broken ? '已击破' : '未击破')
      assert.ok(Math.abs(extra.damage / hit.damage - 0.36) < 1e-8, label)
      verified.add(label)
      break
    }
    if (verified.size === 4) break
  }
  assert.deepEqual(verified, new Set(['遐蝶未击破', '死龙未击破', '遐蝶已击破', '死龙已击破']))
})

test('迷迷连续攻击的 5% 充能刚好触顶时，声援在同一行动值发动', () => {
  const team = ['8007', '1002', '1105', '1104'].map((id, i) => ({
    ...template(id, [125, 100, 1, 1][i]),
    start: 0,
    err: 100,
    cone: '',
  }))
  const events = replay({
    ...defaultConfig(),
    team,
    strategy: 'auto',
    samples: 1,
    cycles: 1,
    sp: 5,
    enemySpd: 1,
    encounter: { ...defaultEncounter(), hp: 1e7, toughness: 800, rawDamage: 0 },
  })
  const attack = events.findIndex((e) => e.action === '迷迷 · 连续攻击')
  assert.ok(attack > 0)
  assert.equal(events[attack - 1].frame?.memos?.[0]?.charge, 96)
  assert.equal(events[attack].frame?.memos?.[0]?.charge, 100)
  const support = events.slice(attack + 1).find((e) => e.action === '迷迷 · 声援')
  assert.ok(support)
  assert.equal(support.av, events[attack].av)
})
