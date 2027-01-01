import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  defaultConfig,
  defaultEncounter,
  template,
  resolve,
  configSchema,
  type Config,
  type EnemySpec,
} from '../src/engine/model'
import { scenarios } from '../src/engine/presets'
import { run } from '../src/engine/rotation'
import { analyze } from '../src/engine/analysis'
import { candidates } from '../src/engine/strategy'
const member = (id: string, eidolon = 0, spd = 1) => ({
  ...template(id, spd),
  eidolon,
  atk: 1000,
  crit: 0,
  cd: 0,
  err: 100,
  bonus: 0,
  start: 0,
  hp: 5000,
  cone: '',
})
function scene(id: string, e = 0, n = 3): Config {
  const enemies: EnemySpec[] = Array.from({ length: n }, () => ({
    hp: 1e6,
    toughness: 100,
    rawDamage: 0,
    spd: 1,
    weaknesses: [],
  }))
  return {
    ...defaultConfig(),
    strategy: 'auto',
    sp: 5,
    cycles: 1,
    samples: 1,
    seed: 1,
    enemyLevel: 80,
    team: [member(id, e, 100), member('1105'), member('1110'), member('1211')],
    encounter: { ...defaultEncounter(), enemies },
  }
}
function trial(c: Config, sample = 0) {
  const cfg = configSchema.parse(c),
    t = cfg.team.map(resolve)
  return run(cfg, t, candidates(t, false)[0], sample, true)
}
function example(key: string) {
  return structuredClone(scenarios.find((x) => x.key === key)!.config)
}
function close(x: number, y: number) {
  assert.ok(Math.abs(x - y) < 1e-6, x + ' / ' + y)
}
test('旧配置默认 E0，非法阶位、错位补位和非 2 至 5 人同场的配置会被拒绝', () => {
  const c = scene('1004')
  delete c.team[0].eidolon
  assert.deepEqual(trial(c), trial(scene('1004')))
  for (const v of [-1, 2.5, 7]) {
    c.team[0].eidolon = v
    assert.ok(!configSchema.safeParse(c).success)
  }
  c.team[0].eidolon = 6
  c.encounter!.targets = 2
  assert.ok(!configSchema.safeParse(c).success)
  c.encounter!.targets = 1
  for (const n of [0, 1, 6]) {
    c.encounter!.enemies = scene('1004', 0, n).encounter!.enemies
    assert.ok(!configSchema.safeParse(c).success)
  }
})
test('三名敌人各自按速度调度，无中途插入的时点，同速也分别进入和离开', () => {
  const c = scene('1103')
  c.team[0].spd = 1
  c.encounter!.enemies!.forEach((v, i) => (v.spd = [100, 125, 100][i]))
  const r = trial(c)
  assert.deepEqual(
    r.events.map((e) => [e.name, e.av]),
    [
      ['敌方 2', 80],
      ['敌方 1', 100],
      ['敌方 3', 100],
    ],
  )
  assert.equal(r.timeline.filter((w) => w.kind === 'enemy').length, 3)
})
test('独立弱点和扩散半径，主目标两侧各受一次，不向更远位置溢出', () => {
  const c = scene('1003', 0, 5)
  c.encounter!.enemies![1].weaknesses = ['火']
  c.encounter!.enemies![2].weaknesses = ['火']
  c.encounter!.priority = 'center'
  const e = trial(c).events[0]
  assert.deepEqual(
    e.frame!.enemies!.map((x) => x.toughness),
    [100, 90, 80, 100, 100],
  )
  assert.deepEqual(
    e.targets!.map((x) => x.index),
    [2, 1, 3],
  )
  close(e.damage, 3600 * 0.5 * 0.9)
  assert.equal(e.sp, 4)
  assert.equal(e.energy, 30)
})
test('银枝逐个敌人获得入场回能，群攻先对五人命中，再独立弹射六段', () => {
  const first = trial(scene('1302')).events[0]
  assert.equal(first.energy, 45)
  const c = example('volley'),
    v = trial(c).events[0]
  assert.equal(v.hits, 11)
  assert.equal(new Set(v.segments!.slice(0, 5).map((h) => h.target)).size, 5)
  assert.equal(v.energy, 5 + 3 * 5)
  assert.equal(v.sp, 5)
})
test('弹射击杀首个敌人后不会命中遗体，不提前结束战斗', () => {
  const c = scene('1004')
  c.encounter!.enemies![1].hp = 1
  const e = trial(c).events[0]
  assert.equal(e.segments![0].target, 2)
  assert.ok(e.segments!.slice(1).every((x) => x.target !== 2))
  assert.equal(e.hits, 5)
  assert.equal(e.frame!.enemies![1].hp, 0)
  assert.equal(e.energyTeam[0], 70)
})
test('瓦尔特天赋按命中前减速判定，E2 每次触发回能，额外能力只按目标计', () => {
  const c = example('bounce')
  // 固定首段命中中间精英，后续四次弹射照常按独立随机流选择。
  c.encounter!.priority = 'center'
  const e = trial(c).events.filter((x) => x.slot === 0)
  assert.equal(e[0].energy, 66)
  assert.equal(e[0].additions?.filter((a) => a.name.includes('时空扭曲')).length, 2)
  const talent = e[1].additions!.filter((a) => a.name.includes('时空扭曲'))
  assert.equal(talent.length, 5)
  assert.equal(e[1].additions!.filter((x) => x.name.includes('额外能力')).length, 3)
  assert.equal(new Set(talent.map((x) => x.name)).size, 3)
})
test('阮·梅 E2 在击破段之后立刻生效，命中前目标已经击破时只加一次', () => {
  const c = example('mei-e2')
  const expected = 500 + 0.4 * resolve(c.team[0]).baseAtk * 0.5
  const r = trial(c)
  const seg = r.events[0].segments!
  assert.deepEqual(
    seg.map((t) => !!t.meiAttack),
    [false, true, true, true, true],
  )
  assert.equal(seg[0].raw, 500)
  for (const t of seg.slice(1)) close(t.raw, expected)
  c.team[1].eidolon = 1
  for (const t of trial(c).events[0].segments!) close(t.raw, 500)
})
test('阮·梅二魂跨敌人分段判定，在未破、刚破、已破三类目标间切换', () => {
  const c = scene('1009', 1)
  c.team[1] = member('1303', 2)
  c.encounter!.enemies!.forEach((x, j) => {
    x.spd = 1
    x.toughness = j === 1 ? 10 : 5
    x.weaknesses = j === 0 ? [] : ['火']
  })
  const raw = 500 + 0.2 * resolve(c.team[0]).baseAtk
  let positive = 0,
    negative = 0
  for (let n = 0; n < 32; n++) {
    const seg = trial(c, n).events[0].segments!
    assert.equal(seg.length, 6)
    for (const t of seg) {
      if (t.before === 0) {
        close(t.raw, raw)
        positive++
      } else {
        close(t.raw, 500)
        negative++
      }
    }
  }
  assert.ok(positive && negative)
})
test('黑塔三次过线合并三圈，卡芙卡追击不能在旋转间插入', () => {
  const c = scene('1204')
  c.team[0].atk = 2600
  c.team[1] = member('1013')
  c.team[2] = { ...member('1005'), atk: 1 }
  c.encounter!.enemies!.forEach((x) => (x.hp = 2000))
  const r = trial(c),
    e = r.events[1]
  assert.equal(e.name, '黑塔')
  assert.equal(e.hits, 9)
  assert.equal(e.energy, 15)
  assert.equal(r.events[2].name, '卡芙卡')
  assert.equal(r.events.filter((x) => x.name === '黑塔').length, 1)
})
test('姬子追击自身充满保留到下一次队友攻击，无同回合递归', () => {
  const c = scene('1204')
  c.team[1] = member('1003')
  c.team[2].spd = 80
  c.encounter!.enemies!.forEach((x, j) => {
    x.toughness = 10
    x.weaknesses = [j === 1 ? '雷' : '火']
  })
  const r = trial(c)
  assert.deepEqual(
    r.events.filter((x) => x.name === '姬子').map((e) => e.av),
    [100, 125],
  )
})
test('神君只扣随机主目标的韧性，扩散不扣韧，四魂只按落雷段数回能', () => {
  const c = scene('1204', 4)
  c.cycles = 2
  c.team[0].spd = 1
  c.encounter!.enemies!.forEach((x) => (x.weaknesses = ['雷']))
  const e = trial(c).events[0]
  assert.deepEqual(
    e.frame!.enemies!.map((x) => x.toughness),
    [95, 90, 100],
  )
  assert.equal(e.energy, 21)
  assert.ok(e.hits > 3)
})
test('秘技击杀后重选存活目标，死者不再受伤或削韧', () => {
  const c = scene('1302', 0, 2)
  c.team[1] = member('1103')
  c.encounter!.enemies![0] = { hp: 1, toughness: 10, weaknesses: ['雷'], spd: 100, rawDamage: 2000 }
  c.encounter!.techniques = ['1302', '1103']
  const r = trial(c)
  assert.ok(r.events.every((e) => e.frame!.enemies![0].toughness === 10))
  assert.ok(!r.events.some((e) => e.name === '敌方 1'))
  assert.equal(r.events.find((e) => e.name === '希露瓦')?.target, '敌方 2')
  assert.equal(r.combat!.clearAV, null)
})
test('批量逐目标汇总严格分账，只有全部阵亡的样本才算通关', () => {
  const c = example('chains')
  c.samples = 24
  const a = analyze({ config: c }).report
  close(
    a.combat!.enemies!.reduce((v, e) => v + e.mean, 0),
    a.mean,
  )
  assert.ok(a.combat!.enemies!.every((e) => e.killRate >= a.combat!.winRate))
  assert.deepEqual(a, analyze({ config: c }).report)
})
test('银枝首段压至半血，剩余弹射段立刻按斩杀行迹提高 15% 伤害', () => {
  const c = scene('1302')
  delete c.encounter!.enemies
  c.encounter!.hp = 2400
  c.encounter!.weaknesses = []
  c.team[0].start = 100
  const hit = trial(c).events[0].segments!
  close(hit[0].damage, 1260)
  close(hit[1].damage, 491.625)
})
test('卡芙卡终结技对每个敌人各引爆一次，四魂从每名敌人身上回能', () => {
  const c = scene('1005', 4)
  c.team[0].start = 100
  const r = trial(c)
  const ticks = r.events.filter((e) => e.av === 0 && e.action === '持续伤害')
  assert.equal(ticks.length, 3)
  assert.equal(ticks.at(-1)?.energy, 11)
  assert.equal(new Set(ticks.map((x) => x.target)).size, 3)
})
test('桑博与艾丝妲一魂第六段各自扣一次韧性；银狼弱点不在其他目标间共享', () => {
  for (const id of ['1009', '1108']) {
    const c = scene(id, 1)
    c.encounter!.enemies!.forEach((x) => (x.weaknesses = ['风', '火']))
    const v = trial(c).events[0]
    assert.equal(v.hits, 6)
    close(
      v.frame!.enemies!.reduce((n, x) => n + x.toughness, 0),
      265,
    )
  }
  const c = scene('1006')
  c.team[1] = member('1013', 0, 90)
  const r = trial(c).events
  assert.deepEqual(
    r[0].frame!.enemies!.map((x) => x.toughness),
    [100, 80, 100],
  )
})
test('佩拉每消灭一个目标回能一次，银枝一击三杀额外回能按击杀数累计', () => {
  const c = scene('1302')
  c.team[0].start = 100
  c.team[1] = member('1106', 1)
  c.encounter!.enemies!.forEach((x) => (x.hp = 5))
  const r = trial(c)
  assert.equal(r.combat!.kills, 3)
  assert.equal(r.combat!.clearAV, 0)
  assert.equal(r.events[0].energyTeam[1], 15)
})
test('布洛妮娅二魂在被拉者出手后加速，拉条处不产生虚构的操作窗口', () => {
  const c = example('harmony')
  c.team[0] = member('1103', 0, 135)
  const r = trial(c)
  const shots = r.events.filter((e) => e.slot === 0 && e.action === '战技')
  close(shots[1].av, 10000 / 134)
  close(shots[1].speed, 135)
  close(shots[2].speed, 135 + resolve(c.team[0]).c.spd * 0.3)
  close(shots[2].av - shots[1].av, 10000 / shots[2].speed)
})
test('停云 E6 为队友恢复 60 点能量', () => {
  const c = scene('1002')
  c.team[1] = { ...member('1202', 6, 145), start: 100 }
  const r = trial(c)
  assert.equal(r.events[0].name, '停云')
  assert.equal(r.events[0].energyTeam[0], 60)
})
test('驭空一魂入场先计自身与全队速度，六魂大招先给鸣弦双暴', () => {
  const c = scene('1207', 6)
  c.team[0].start = 100
  const r = trial(c)
  const e = r.events[0]
  close(e.speed, 100 + 0.1 * resolve(c.team[0]).c.spd)
  close(e.segments![0].critBonus, 70.2)
  assert.ok(e.segments![0].bonus >= 30)
})
test('晚加入的场内速度仍不重判翁瓦克，驭空入场的一魂可以过线', () => {
  const c = example('vonwacq')
  c.team[1] = member('1207', 1)
  const r = trial(c)
  close(r.events[0].av, 6000 / 126)
})
test('布洛妮娅 E4 风弱协同追击一回合一次，不另开普通回合', () => {
  const c = scene('1105')
  c.team = [member('1105', 0, 150), member('1101', 4), member('1110', 0, 140), member('1211', 0, 130)]
  c.encounter!.enemies!.forEach((x) => (x.weaknesses = ['风']))
  const shots = trial(c).events.filter((e) => e.name === '布洛妮娅')
  assert.equal(shots.length, 1)
  assert.equal(shots[0].action, '追加攻击')
  assert.equal(shots[0].segments![0].after, 90)
})
test('全体攻击的光锥回能按不同目标数封顶，攻击类效果不按命中人数重复收取战技点', () => {
  const c = scene('1203', 0, 5)
  c.team[0] = { ...c.team[0], mode: 'gear', cone: '23008', rank: 1, start: 100, err: 0, spd: 0 }
  const r = trial(c)
  const ult = r.events.find((e) => e.name === '罗刹' && e.action === '终结技')!
  assert.equal(ult.energy, 14)
  assert.equal(ult.targets!.length, 5)
})
test('已减速敌人与未减速敌人分开，佩拉六魂群攻逐目标附伤但天赋回能每招一次', () => {
  const c = scene('1106', 6)
  c.team[0].start = 100
  const e = trial(c).events[0]
  assert.equal(e.additions?.length, 3)
  assert.equal(e.energy, 16)
})
test('满能三月七对免控组没有冻结回能，低抗性组三人冻结可分别提供回能', () => {
  const c = scene('1001', 1)
  c.team[0].start = 100
  c.team[0].ehr = 100
  const energy = trial(c).events[0].energy
  assert.equal(energy, 23)
  c.encounter!.controlRes = 100
  assert.equal(trial(c).events[0].energy, 5)
})
