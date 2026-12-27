import assert from 'node:assert/strict'
import test from 'node:test'
import { EncounterState } from '../src/engine/encounter'
import type { HitInput } from '../src/engine/hits'
import { roll } from '../src/engine/math'
import { defaultConfig, defaultEncounter, resolve, template } from '../src/engine/model'
import { resolveGroup } from '../src/engine/targets'

function setup(id: string, trace = true) {
  const team = [id, '1104', '1105', '1110'].map((k) => resolve({ ...template(k), eidolon: 6 }))
  const c = {
    ...defaultConfig(),
    enemyLevel: 80,
    encounter: {
      ...defaultEncounter(),
      enemies: [0, 1, 2].map(() => ({
        hp: 1e6,
        toughness: 100,
        weaknesses: [],
        spd: 100,
        rawDamage: 0,
      })),
    },
  }
  const f = new EncounterState(c, team, 0)
  const input: HitInput = {
    id,
    action: 'basic',
    slot: 0,
    element: '雷',
    seed: 17,
    sample: 3,
    ordinal: 2,
    trace,
    expectation: false,
    av: 0,
    teamLevel: 80,
    enemyLevel: 80,
    fixedBroken: false,
    shred: 0,
    resistance: 0,
    vulnerability: 0,
    raw: 600,
    mult: 600,
    atk: 100,
    bonus: 0,
    rate: 0,
    cd: 0,
    breakEffect: 0,
    efficiency: 0,
  }
  // 不同槽位允许共用同一份只读面板，不允许改动根对象或把逐段修正写回去。
  const hooks = { focus: (j: number) => f.select(j), slow: () => false, before: (a: HitInput) => a }
  return { f, input, hooks }
}

test('百段弹射按当段存活名单和原段号选敌，记录和静默路径保留同样的开盒、奖励与进度', () => {
  function replay(trace: boolean) {
    const { f, input, hooks } = setup('1506', trace)
    input.rate = 0.55
    input.cd = 70
    let n = 0
    const progress: number[] = [],
      rewards: number[][] = [],
      hits: number[][] = []
    input.equipment = {
      onHit: (_i, _a, k, c) => {
        hits.push([k, f.index, Number(c)])
        return { atkPct: 0, bonus: 0, crit: 0 }
      },
      onBreak: () => {},
    }
    input.pattern = {
      silver: {
        from: 0,
        spread: 0.01,
        box: 0.05,
        end: 0.2,
        roll: () => n++,
        reward: (kind, damage) => rewards.push([kind, damage]),
        progress: (v) => {
          progress.push(v)
          if (v === 10) f.foes[1].hp = 0
        },
      },
    }
    const { segments, ...r } = resolveGroup(Object.freeze(input), f, '百段弹射', '', hooks)
    assert.equal(f.index, 0)
    return { segments, all: { r, hits, progress, rewards, hp: f.foes.map((x) => x.hp) } }
  }
  const a = replay(true),
    b = replay(false)
  assert.deepEqual(a.all, b.all)
  assert.equal(b.segments, undefined)
  assert.deepEqual(
    a.all.progress,
    Array.from({ length: 104 }, (_, i) => i + 1),
  )
  assert.deepEqual(
    a.all.rewards.map((x) => x[0]),
    [1, 2],
  )
  assert.equal(a.all.hits.length, 116)
  assert.ok(a.all.hits.every(([k], i) => k === i))
  const bounced = a.segments!.filter((s) => s.step?.startsWith('隐藏分'))
  assert.equal(bounced.length, 100)
  for (const [i, row] of bounced.entries()) {
    const ids = i < 10 ? [0, 1, 2] : [0, 2]
    const j = ids[Math.floor(roll(17, 3, 1506, 2, 80000 + i) * ids.length)]
    assert.equal(row.target, j + 1)
    assert.equal(row.crit, roll(17, 3, 1506, 2, i * 1000 + j * 100) < 0.55)
  }
})

test('神君回弹同一目标时每段从该目标原易伤计算，六魂直击叠层封顶', () => {
  const { f, input, hooks } = setup('1204')
  f.foes[1].hp = f.foes[2].hp = 0
  input.action = 'follow'
  input.summonHits = 6
  input.vulnerability = 9
  const r = resolveGroup(Object.freeze(input), f, '神君', '', hooks)
  assert.equal(r.targets[0].directHits, 6)
  assert.deepEqual(
    r.segments!.map((x) => x.damage),
    [9, 21, 33, 45, 45, 45].map((v) => 100 * 0.5 * (1 + v / 100) * 0.9),
  )
})

test('先逐个命中不同的敌人，轮遍后仍使用当段的完整存活名单', () => {
  const { f, input, hooks } = setup('1405')
  f.select(1)
  input.action = 'skill'
  input.pattern = { unique: true, bounce: 8, loss: 5 }
  const r = resolveGroup(Object.freeze(input), f, '弹射', '', hooks)
  const targets = r.segments!.map((x) => x.target)
  assert.equal(targets[0], 2)
  assert.deepEqual(targets.slice(0, 3).sort(), [1, 2, 3])
  for (let k = 3; k < 8; k++)
    assert.equal(targets[k], 1 + Math.floor(roll(17, 3, 1405, 2, 80000 + k) * 3))
  assert.equal(f.index, 1)
})
