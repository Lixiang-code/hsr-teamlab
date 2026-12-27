import { pathToFileURL } from 'node:url'
import { memoNames } from '../src/engine/memosprite'
import type { Event } from '../src/engine/rotation'
import { identity } from '../src/engine/model'
import { pointLimit, resourceLimit } from '../src/engine/capacity'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  chars,
  cones,
  sets,
  type Unit,
  resolve,
  template,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { techniques } from '../src/engine/techniques'
import assert from 'node:assert/strict'

// 脚本之间共享核算口径。按已上线的实际套装池抽取，保留互斥命途检查。
export const equipmentByType = {
  cavern: sets.filter((x) => x.kind === 'cavern'),
  planar: sets.filter((x) => x.kind === 'planar'),
}

const memoUsers = new Set<string>()
let memoActions = 0,
  memoHits = 0,
  memoOnlyHits = 0,
  awayAttacks = 0
export const memoCoverage = () => ({
  forms: memoUsers.size,
  actions: memoActions,
  hits: memoHits,
  onlyHits: memoOnlyHits,
  attacksWhileAway: awayAttacks,
})

// 能量上限与可暂存的溢出量分开；按具体角色、星魂及阵容设上界。
function energyLimit(team: Unit[], u: Unit) {
  if (u.id === '1407' && !team.some((x) => x.id === '1415')) return u.cap
  return resourceLimit(u)
}

export function checkMemoCoverage() {
  const expected = chars
    .filter((c) => c.path === '记忆')
    .map((c) => c.id)
    .sort()
  assert.deepEqual([...memoUsers].sort(), expected, '未覆盖到全部忆灵')
  assert.ok(memoActions > 0 && memoHits > 0 && memoOnlyHits > 0, '需要覆盖独立忆灵行动及受击')
}

export function checkActors(team: Unit[], e: Event, key: string) {
  const f = e.frame!
  function within(x: number, limit: number, label: string) {
    if (!Number.isFinite(x) || x < -1e-6 || x > limit + 1e-6)
      throw Error(key + label + ' ' + x + ' 超出 0..' + limit)
  }
  within(e.slot, 4, '行动者槽位')
  assert.ok(Number.isInteger(e.slot), key + '行动者槽位不是整数')
  for (const party of [f.hp, f.maxHP, f.shield])
    assert.equal(party.length, 4, key + '忆灵状态混入四人面板')
  assert.equal(e.energyTeam.length, 4, key + '四名角色的独立资源')
  for (const [j, u] of team.entries()) {
    within(e.energyTeam[j], energyLimit(team, u), u.c.name + '的能量或专属资源')
  }
  if (e.slot < 4 && team[e.slot].c.name !== e.name) {
    assert.ok(Object.hasOwn(memoNames, team[e.slot].id), key + '本槽位不含忆灵')
    assert.equal(memoNames[team[e.slot].id], e.name, key + '忆灵行动归属')
    assert.ok(!e.decision, key + '忆灵出手不占用忆师的主动决策')
    memoActions++
  }

  // 这是动作结算后的离场快照。貊泽刚施放战技就已离场，不能据此否定他本次施技。
  // 敌方命中的直接受击名单里，不能含白厄变身期间已离场的队友或其忆灵。
  if (f.away?.length) {
    const away = new Set(f.away)
    assert.equal(away.size, f.away.length, key + '重复离场槽位')
    for (const i of away) {
      within(i, 3, '离场槽位')
      assert.ok(Number.isInteger(i) && f.hp[i] > 0, key + '阵亡或无效成员被标记为离场')
    }
    if (e.slot === 4) {
      const present = (i: number) => !away.has(i)
      if (f.victims?.length || f.memoHits?.length || e.action === '敌方攻击') awayAttacks++
      for (const hit of f.victims ?? [])
        assert.ok(present(hit.target), key + '敌人命中已离场角色 ' + team[hit.target].c.name)
      for (const hit of f.memoHits ?? [])
        assert.ok(present(hit.owner), key + '敌人命中已离场队友的忆灵 ' + hit.name)
      if (e.action === '敌方攻击' && !f.memoHits?.length && !f.victims?.length) {
        const target = team.findIndex((x) => x.c.name === e.target)
        assert.ok(target >= 0 && present(target), key + '实验靶单攻指向已离场或不存在的目标')
      }
    }
  }
  if (!f.memos?.length && !f.memoHits?.length) return
  const owners = new Set<number>(),
    instances = new Set<number>()
  for (const m of f.memos ?? []) {
    const u = team[m.owner]
    assert.ok(u && u.id === m.id && memoNames[m.id] === m.name, key + '忆灵与主人不符')
    assert.ok(
      !owners.has(m.owner) &&
        !instances.has(m.instance) &&
        Number.isInteger(m.instance) &&
        m.instance > 0,
      key + '忆灵实例或归属重复',
    )
    owners.add(m.owner)
    instances.add(m.instance)
    memoUsers.add(m.id)
    assert.ok(f.hp[m.owner] > 0, key + '主人退场，忆灵仍在场')
    assert.ok(m.max > 0 && Number.isFinite(m.max), key + '忆灵生命上限')
    within(m.hp, m.max, '忆灵生命')
    within(m.shield, Infinity, '忆灵护盾')
    within(m.turns, Infinity, '忆灵行动次数')
    assert.ok(Number.isInteger(m.turns), key + '忆灵行动次数非整数')
    within(m.spd, Infinity, '忆灵速度')
    assert.equal(m.outside, m.id === '1415', key + '界外状态不符')
    if (m.id === '1409' || (m.id === '1512' && !m.status.includes('Fever')) || m.outside) {
      assert.equal(m.spd, 0, key + '无独立行动条的忆灵速度')
      assert.equal(m.wait, null, key + '无自然行动的忆灵加入了行动条')
    } else {
      assert.ok(m.spd > 0 && m.wait !== null, key + '自然行动忆灵缺少行动条')
      within(m.wait!, Infinity, '忆灵行动值')
    }
    if (m.outside)
      assert.ok(
        Math.abs(m.hp / m.max - f.hp[m.owner] / f.maxHP[m.owner]) < 1e-6,
        key + '界外忆灵生命比例',
      )
    const cap =
      m.id === '1402'
        ? (u.eidolon ?? 0) >= 4
          ? 7
          : 6
        : m.id === '1512'
          ? 3
          : m.id === '8007'
            ? 100
            : m.id === '1409'
              ? 3
              : Infinity
    within(m.charge, cap, '忆灵充能')
  }
  const targets = new Set<number>()
  for (const hit of f.memoHits ?? []) {
    const owner = team[hit.owner]
    assert.ok(owner && owner.id !== '1415' && memoNames[owner.id] === hit.name, key + '忆灵受击者归属')
    assert.ok(!targets.has(hit.owner), key + '重复统计同一受击忆灵')
    targets.add(hit.owner)
    within(hit.energy, Infinity, '忆灵受击回能')
    within(hit.damage, Infinity, '忆灵承伤')
    within(hit.absorbed, Infinity, '忆灵吸收')
    memoHits++
  }
  if (f.memoHits?.length && !f.victims?.length) {
    memoOnlyHits++
    assert.ok(
      Math.abs(f.memoHits.reduce((n, x) => n + x.damage, 0) - f.incoming) < 1e-5,
      key + '仅忆灵承伤不符',
    )
    assert.ok(
      Math.abs(f.memoHits.reduce((n, x) => n + x.absorbed, 0) - f.absorbed) < 1e-5,
      key + '仅忆灵吸收不符',
    )
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let rng = 37898823
  const rnd = (n: number) => {
    rng = (Math.imul(1664525, rng) + 1013904223) >>> 0
    return Math.floor((rng * n) / 4294967296)
  }
  const coverage = new Set<string>(),
    equipment = new Set<string>(),
    opening = new Set<string>()
  let events = 0,
    stages = 0
  for (let t = 0; t < 2200; t++) {
    const roster = [chars[t % chars.length]]
    while (roster.length < 4) {
      const c = chars[rnd(chars.length)]
      if (roster.some((x) => identity(x.id) === identity(c.id))) continue
      roster.push(c)
    }
    const picks: string[] = [],
      modes = new Set<string>()
    const team = roster.map((c) => {
      const kind = techniques[c.id].kind
      if (rnd(3) && (!modes.has(kind) || !['field', 'attack'].includes(kind))) {
        modes.add(kind)
        picks.push(c.id)
        opening.add(c.id)
      }
      const pool = cones.filter((x) => x.path === c.path)
      const cone = pool[rnd(pool.length)],
        set = equipmentByType.cavern[rnd(equipmentByType.cavern.length)].id,
        orb = equipmentByType.planar[rnd(equipmentByType.planar.length)].id
      coverage.add(c.id)
      equipment.add(cone.id)
      equipment.add(set)
      equipment.add(orb)
      return {
        ...template(c.id),
        mode: 'gear' as const,
        rank: 1 + rnd(5),
        cone: cone.id,
        spd: rnd(112),
        atk: 420,
        hp: 1000 + rnd(3000),
        set1: set,
        set2: set,
        planar: orb,
        crit: rnd(90),
        start: rnd(4) ? rnd(100) : 100,
        def: 250 + rnd(500),
        err: rnd(30),
        ehr: rnd(95),
        break: rnd(200),
      }
    })
    const cfg = configSchema.parse({
      ...defaultConfig(),
      team,
      cycles: rnd(6) + 1,
      sp: rnd(pointLimit(team) + 1),
      strategy: rnd(2) ? 'smart' : 'auto',
      enemySpd: 70 + rnd(190),
      enemyRes: rnd(100),
      encounter: {
        ...defaultEncounter(),
        hp: 1000 + rnd(165000),
        targets: 1 + rnd(6),
        techniques: picks,
        weaknesses: ['风', '物理', '火', '冰', '量子', '虚数', '雷'].filter((x) => rnd(2)),
        toughness: 10 * (1 + rnd(15)),
        rawDamage: rnd(10500),
        modifiers: { enemyDef: rnd(50), slow: rnd(50), slowChance: 90 },
      },
    })
    const u = cfg.team.map(resolve)
    const options = candidates(u, cfg.strategy === 'smart'),
      policy = options[rnd(options.length)]
    try {
      const r = run(cfg, u, policy, t, true)
      const silent = run(cfg, u, policy, t, false)
      assert.deepEqual({ ...r, events: [], timeline: [] }, silent)
      assert.ok(Number.isFinite(r.total))
      const c = r.combat!
      assert.ok(Math.abs(r.total - c.direct - c.breakDamage - c.follow - c.dot) < 1e-5)
      assert.ok(Math.abs(r.total - r.units.reduce((sum, x) => sum + x.damage, 0)) < 1e-5)
      const refs = r.timeline.flatMap((w) =>
        w.stages.flatMap((s) => (s.event == null ? [] : [s.event])),
      )
      assert.deepEqual(
        refs,
        r.events.map((_, idx) => idx),
      )
      let acc = 0
      for (const e of r.events) {
        checkActors(u, e, '场次 ' + t + ' ' + e.name + ' ' + e.action + ' ')
        assert.ok(Number.isInteger(e.sp) && e.sp >= 0 && e.sp <= pointLimit(cfg.team))
        for (let j = 0; j < 4; j++) {
          assert.ok(e.frame!.hp[j] >= 0 && e.frame!.hp[j] <= e.frame!.maxHP[j] + 1e-5)
        }
        acc += e.damage
        assert.ok(Math.abs(e.total - acc) < 1e-5)
      }
      events += r.events.length
      stages += refs.length
    } catch (e) {
      console.log('异常场景', JSON.stringify({ cfg, policy, t }))
      throw e
    }
  }
  checkMemoCoverage()
  assert.equal(coverage.size, chars.length)
  assert.equal(opening.size, chars.length)
  assert.equal(equipment.size, cones.length + sets.length)
  console.log({
    samples: 2200,
    events,
    stages,
    characters: coverage.size,
    techniques: opening.size,
    equipment: equipment.size,
    memos: memoCoverage(),
  })
}
