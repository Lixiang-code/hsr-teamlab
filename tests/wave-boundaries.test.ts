import test from 'node:test'
import assert from 'node:assert/strict'
import {
  defaultConfig,
  defaultEncounter,
  template,
  resolve,
  configSchema,
  type Member,
  type Config,
} from '../src/engine/model'
import { analyze } from '../src/engine/analysis'
import { enemyPreset } from '../src/engine/enemyCatalog'
import { scenarios } from '../src/engine/presets'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { Afflictions } from '../src/engine/afflictions'
import { Survival } from '../src/engine/survival'
const member = (id: string, spd = 1, v: Partial<Member> = {}) => ({
  ...template(id, spd),
  atk: 1000,
  hp: 5000,
  def: 1000,
  crit: 0,
  cd: 0,
  bonus: 0,
  start: 0,
  err: 100,
  cone: '',
  ...v,
})
const scene = (id: string, unit = '1002'): Config => ({
  ...defaultConfig(),
  cycles: 2,
  strategy: 'auto',
  samples: 1,
  sp: 5,
  enemyLevel: 80,
  team: [member(unit, 125), member('1105'), member('1110'), member('1211')],
  encounter: { ...defaultEncounter(), waves: [[enemyPreset(id, 80)]] },
})
function trial(c: Config, s = 0, trace = true) {
  const cfg = configSchema.parse(c),
    team = cfg.team.map(resolve)
  return run(cfg, team, candidates(team, false)[0], s, trace)
}
const demo = (key: string) => structuredClone(scenarios.find((x) => x.key === key)!.config)
test('图鉴编号必须真实存在，实验靶、同场和波次参数互相校验', () => {
  const c = scene('1003010')
  assert.ok(configSchema.safeParse(c).success)
  c.encounter!.enemies = [enemyPreset('1003010', 80), enemyPreset('1003010', 80)]
  assert.ok(!configSchema.safeParse(c).success)
  delete c.encounter!.enemies
  c.enemyLevel = 101
  assert.ok(!configSchema.safeParse(c).success)
  c.enemyLevel = 80
  c.encounter!.waves![0][0].enemyId = 'not-a-template'
  assert.ok(!configSchema.safeParse(c).success)
})
test('波次记录与样本级汇总对账，出现召唤后目标总量按实际实体统计', () => {
  const c = demo('wave')
  const r = trial(c)
  assert.equal(r.combat!.waves!.length, 2)
  assert.equal(r.combat!.waves![1].enemies.length, 3)
  assert.equal(r.combat!.kills, 6)
  assert.equal(r.combat!.remainingHP, 0)
  assert.equal(r.events.filter((x) => x.action === '爆裂指令').length, 1)
  assert.ok(Math.abs(r.total - r.combat!.waves!.reduce((s, x) => s + x.damage, 0)) < 1e-5)
  assert.deepEqual({ ...r, events: [], timeline: [] }, trial(c, 0, false))
  c.samples = 12
  const report = analyze({ config: c }).report
  const waves = report.combat!.waves!
  assert.equal(waves[0].reached, 1)
  assert.equal(waves[1].reached, waves[0].clearRate)
  assert.equal(waves[1].clearRate, report.combat!.winRate)
  assert.ok(Math.abs(waves.reduce((s, w) => s + w.damage, 0) - report.mean) < 1e-5)
})
test('复起先于清场，佩拉预先驱散时可用同一击结算胜负', () => {
  for (const id of ['1002', '1106']) {
    const c = scene('2022010', id)
    c.cycles = 1
    Object.assign(c.encounter!.waves![0][0], { hp: 10, spd: 1 })
    const r = trial(c)
    if (id === '1002') {
      assert.equal(r.events.filter((x) => x.action === '复起').length, 1)
      assert.equal(r.combat!.kills, 0)
      assert.equal(r.combat!.clearAV, null)
      assert.equal(r.combat!.remainingHP, 5)
    } else {
      assert.equal(r.combat!.clearAV, 80)
      assert.equal(r.combat!.kills, 1)
      assert.equal(r.events.length, 1)
    }
  }
})
test('盾反只对一次单体攻击触发，群攻不破盾反，反击与原攻击在同一时点', () => {
  const c = demo('guard')
  // 明确攻击仍有盾反的尉官，避免自动清理低生命的增援。
  c.encounter!.priority = 'high'
  const r = trial(c)
  const k = r.events.findIndex((e) => e.action === '穿刺')
  assert.ok(k > 0)
  assert.equal(r.events[k - 1].name, '丹恒')
  assert.equal(r.events[k].target, '丹恒')
  assert.equal(r.events[k].av, r.events[k - 1].av)
  c.team[0] = member('1204', 130)
  const v = trial(c)
  assert.equal(
    v.events.some((e, j) => e.action === '穿刺' && v.events[j - 1]?.name === '景元'),
    false,
  )
})
test('冻结和纠缠分别处理，受击后叠加纠缠，净化不保留失效层', () => {
  const u = scene('8003020').team.map(resolve),
    life = new Survival(u, 1, 0),
    delays: number[] = []
  const a = new Afflictions(u, life, 1, 0, { delay: (i, n) => delays.push(n), res: () => 0 })
  a.apply(0, { type: 'entangle', chance: 100, turns: 1, value: 0.8 }, 'a', 1, 100)
  assert.deepEqual(delays, [50])
  for (let n = 0; n < 7; n++) a.struck(0, n + 2)
  assert.equal(a.enter(0)[0].raw, 400)
  assert.ok(a.blocked(0))
  a.leave(0)
  assert.ok(!a.blocked(0))
  a.apply(0, { type: 'concussion', chance: 100, turns: 2, value: 0 }, 'b', 20, 100)
  assert.ok(!a.blocked(0))
  a.struck(0, 21)
  assert.ok(a.stunned(0))
  assert.ok(a.clean(0))
  assert.ok(!a.blocked(0))
})
test('敌人蓄力被击破，当前波内不继续释放原蓄力招', () => {
  const c = scene('8003040')
  c.team[0] = member('1106', 90, { ehr: 100 })
  const t = c.encounter!.waves![0][0]
  Object.assign(t, { hp: 9999999, toughness: 40, spd: 110, weaknesses: ['冰'] })
  c.cycles = 3
  const r = trial(c),
    actions = r.events.filter((e) => e.slot === 4).map((e) => e.action)
  assert.ok(actions.includes('黄金年代的绸缪'))
  assert.ok(!actions.includes('黄金年代的解放'))
  assert.ok(r.timeline.some((w) => w.stages.some((s) => s.label === '打断蓄力')))
})
test('满级素裳 E6 的入场速度能够触发翁瓦克', () => {
  const c = scene('8011010', '1206')
  c.team[0] = member('1206', 0, { eidolon: 6, mode: 'gear', planar: '308', err: 0 })
  const r = trial(c),
    first = r.events.find((e) => e.slot === 0)!
  assert.ok(first.speed > 120)
  assert.ok(Math.abs(first.av - 6000 / first.speed) < 1e-6)
})
test('娜塔莎 E6 选择随首段判暴时日志和纯推演一致，默认仍为独立判定', () => {
  const c = scene('1013010')
  c.team[0] = member('1105', 150, { crit: 50, cd: 100, eidolon: 6 })
  c.team[1] = member('1002')
  c.encounter!.waves![0][0].spd = 1
  let changed = 0
  for (let n = 0; n < 20; n++) {
    c.encounter!.rules = undefined
    const b = trial(c, n).events[0]
    c.encounter!.rules = { natashaSharedCrit: true }
    const r = trial(c, n),
      e = r.events[0]
    assert.deepEqual({ ...r, events: [], timeline: [] }, trial(c, n, false))
    const ratio = e.additions![0].damage / e.segments![0].damage
    assert.ok(Math.abs(ratio - 2 / 1.1) < 1e-6)
    if (e.damage !== b.damage) changed++
  }
  assert.ok(changed > 0)
})
test('纠缠和禁锢只在到达时结算并解除，冻结仍跳过行动', () => {
  const u = scene('8013010').team.map(resolve),
    life = new Survival(u, 1, 0),
    delays: number[] = []
  const a = new Afflictions(u, life, 1, 0, { delay: (i, n) => delays.push(n), res: () => 0 })
  for (const type of ['imprison', 'entangle', 'freeze'] as const) {
    a.apply(0, { type, chance: 100, turns: 1, value: 30 }, 'a', 1, 1)
    assert.equal(a.blocked(0), true)
    a.enter(0)
    a.releaseDelay(0)
    assert.equal(a.blocked(0), type === 'freeze')
    a.leave(0)
  }
  assert.deepEqual(delays, [30, 50])
})
test('五波混沌回忆窗口累加未倒退，第一波秘技和每波开始标记分别处理', () => {
  const c = scene('1002020', '1002')
  c.encounter!.waves = Array.from({ length: 5 }, () => [
    { ...enemyPreset('1002020', 80), hp: 10, spd: 1 },
  ])
  c.encounter!.techniques = ['1002']
  c.cycles = 1
  const x = trial(c)
  assert.equal(x.combat!.waves!.length, 5)
  assert.equal(x.combat!.kills, 5)
  assert.ok(x.combat!.clearAV! > 150)
  assert.equal(x.timeline.flatMap((t) => t.stages).filter((s) => s.label === '秘技准备').length, 1)
  assert.equal(x.timeline.filter((t) => t.kind === 'wave').length, 4)
  assert.deepEqual(
    x.timeline.flatMap((t) => t.stages.flatMap((s) => (s.event == null ? [] : [s.event]))),
    x.events.map((_, i) => i),
  )
})
test('免疫冰冻的模板能被破韧并受到基础延后，但不会附带冻结', () => {
  const c = scene('8003010', '1001')
  Object.assign(c.team[0], { start: 100, ehr: 250 })
  Object.assign(c.encounter!.waves![0][0], {
    toughness: 10,
    weaknesses: ['冰'],
    spd: 100,
    rawDamage: 1,
  })
  const r = trial(c)
  assert.equal(r.combat!.breakAV, 0)
  const first = r.events.find((x) => x.slot === 4)!
  assert.equal(first.action, '叹息之寒')
  assert.equal(first.av, 125)
})
test('逐波回放可从终结技入场看到罗刹六魂当次减抗，队员随后继续按当前目标读取', () => {
  const c = demo('luocha-e6'),
    a = trial(c).events[0]
  c.team[0].eidolon = 5
  const b = trial(c).events[0]
  for (const x of a.targets!) {
    const orig = b.targets!.find((v) => v.index === x.index)!
    const enemy = c.encounter!.waves![0][x.index],
      r = enemy.weaknesses.includes('虚数') ? 0 : 0.2
    assert.ok(Math.abs(x.damage - (orig.damage * (1 - r + 0.2)) / (1 - r)) < 1e-6)
  }
})
test('希儿六魂在同一死亡事件只给一次再现，波中主目标不重复结算', () => {
  const c = demo('resurgence')
  Object.assign(c.team[0], { start: 100, eidolon: 6 })
  c.encounter!.waves![1][0].hp = 1e7
  const t = trial(c).timeline.find((x) => x.kind === 'wave')!
  assert.equal(t.stages.filter((s) => s.label === '再现行动').length, 1)
})
