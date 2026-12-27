// 工程根目录运行 node_modules/.bin/tsx scripts/check-swarm.ts。
// 用 --case 编号 --json 打印一例，--seed 更换样本序列，--count 控制总数。
// 逐场对比带回放和关闭日志的运行结果，并从每个事件重建逐敌生命账目。
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import {
  defaultConfig,
  defaultEncounter,
  configSchema,
  resolve,
  template,
  type EnemySpec,
} from '../src/engine/model'
import { enemyPreset } from '../src/engine/enemyCatalog'
import { run, type Event } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { techniques } from '../src/engine/techniques'

const args = process.argv.slice(2)
function option(name: string, fallback: number) {
  const key = args.indexOf(name)
  if (key < 0) return fallback
  const n = Number(args[key + 1])
  if (!Number.isSafeInteger(n) || n < 0) throw Error(name + ' 需传入非负整数')
  return n
}
const seed = option('--seed', 8024010)
const single = option('--case', -1)
const start = single >= 0 ? single : option('--start', 0)
const count = single >= 0 ? 1 : option('--count', args.includes('--full') ? 3000 : 600)
assert.ok(count >= 1)
assert.ok(!args.includes('--json') || single >= 0, '--json 需要指定 --case')
const FULL = '8024010',
  BASIC = '8024011'
const sum = (xs: number[]) => xs.reduce((x, y) => x + y, 0)
const eps = 1e-5
const stats = {
  cases: 0,
  events: 0,
  requested: [0, 0, 0],
  reached: [0, 0, 0],
  complete: 0,
  limited: 0,
  regular: 0,
  auto: 0,
  smart: 0,
  memory: 0,
  continuous: 0,
  clear: 0,
  wipe: 0,
  timedOut: 0,
  phases: 0,
  splits: 0,
  fullBeforeSplit: 0,
  actionsFromCopy: 0,
  splitAfterLoss: 0,
  newWaves: 0,
  swarmBuffs: 0,
  bothHit: 0,
  singleHit: 0,
  multiTarget: 0,
  scatter: 0,
  dot: 0,
  follow: 0,
  openings: 0,
  chains: 0,
  chainKills: 0,
  firstOriginal: 0,
  firstCopy: 0,
  sameEvent: 0,
  bothKilled: 0,
  oneLeft: 0,
}
const groups = [
  ['1302', '1003', '1103', '1211'], // 银枝、姬子与希露瓦的群攻
  ['1004', '1009', '1204', '1105'], // 弹射与神君
  ['1005', '1108', '1210', '1217'], // 持续伤害、引爆与解控
  ['1111', '1005', '1103', '1110'],
  ['1205', '1212', '1101', '1203'],
  ['1102', '1202', '1101', '1211'],
  ['1305', '1112', '1106', '1208'],
  ['1201', '1213', '1207', '1110'],
  ['1214', '1204', '1303', '1203'],
  ['1107', '1001', '1109', '1105'],
  ['1002', '1111', '1004', '1106'],
  ['8001', '1009', '1108', '1211'],
]
function setup(example: number) {
  let word = (seed ^ Math.imul(example + 1, 0x9e3779b9)) >>> 0
  const rnd = (n: number) => {
    word = (Math.imul(word, 1664525) + 1013904223) >>> 0
    return Math.floor((word * n) / 4294967296)
  }
  const pick = <T>(list: readonly T[]) => list[rnd(list.length)]
  const fixture = example < 3
  const nWaves = fixture ? 1 : 1 + (example % 3)
  const primary = rnd(nWaves)
  const level = fixture ? 90 : pick([65, 75, 80, 90, 95, 100])
  const roster = fixture ? ['1302', '1105', '1110', '1211'] : pick(groups)
  const team = roster.map((id, j) => {
    if (fixture)
      return {
        ...template(id, j ? 1 : 100),
        atk: j ? 1000 : 5000,
        hp: 10000,
        def: 1000,
        crit: 0,
        cd: 0,
        bonus: 0,
        start: 0,
        err: 100,
        cone: '',
        eidolon: j ? 0 : 6,
      }
    return {
      ...template(id, 95 + rnd(100)),
      atk: 1500 + rnd(5000),
      hp: 4000 + rnd(14000),
      def: 600 + rnd(1300),
      crit: rnd(101),
      cd: 60 + rnd(175),
      bonus: rnd(101),
      ehr: rnd(120),
      res: rnd(40),
      start: pick([0, 30, 50, 100]),
      err: 100 + rnd(35),
      break: rnd(150),
      eidolon: rnd(7),
      cone: '',
    }
  })
  const waves = Array.from({ length: nWaves }, (_, w): EnemySpec[] => {
    if (fixture) {
      const boss = {
        ...enemyPreset(FULL, level),
        spd: 1,
        phaseHP: [1, 1, example === 2 ? 5000 : 1],
      }
      return [
        boss,
        ...Array.from({ length: example === 2 ? 0 : 4 }, () => ({
          ...enemyPreset('1002020', level),
          hp: example ? 12000 : 8000,
          weaknesses: [],
          spd: 1,
          rawDamage: 0,
        })),
      ]
    }
    const group: EnemySpec[] = []
    const include = w === primary || rnd(3) === 0
    if (include) {
      const id = w === primary || rnd(2) ? FULL : BASIC
      const stages = id === FULL ? (w === primary && example % 11 !== 0 ? 3 : pick([1, 2, 3])) : 2
      const phaseHP = Array.from({ length: stages }, (_, i) =>
        i === 2
          ? pick([1, 30, 2500, 7000, 14000, 40000, 125000, 310000])
          : pick([1, 25, 300, 3500, 10000, 25000, 80000]),
      )
      group.push({
        ...enemyPreset(id, level),
        hp: phaseHP[0],
        phaseHP,
        spd: pick([65, 110, 130, 160, 190]),
        rawDamage: pick([0, 120, 500, 800, 1200]),
      })
    }
    const extras = include ? pick([0, 0, 0, 1, 1, 2, 3, 4]) : 1 + rnd(4)
    for (let j = 0; j < extras; j++) {
      const id = pick([
        '1002020',
        '8001010',
        '1002050',
        '2012010',
        '1012020',
        '8022010',
        '8022020',
        '8022030',
      ])
      const hp = pick([1, 80, 2000, 5000, 13000, 38000])
      group.splice(rnd(group.length + 1), 0, {
        ...enemyPreset(id, level),
        hp,
        spd: 60 + rnd(120),
        rawDamage: rnd(750),
      })
    }
    return group
  })
  const selected = new Set<string>()
  const tech = fixture
    ? []
    : roster.filter((id) => {
        const kind = techniques[id].kind
        if (rnd(3) || ((kind === 'attack' || kind === 'field') && selected.has(kind))) return false
        selected.add(kind)
        return true
      })
  const cfg = configSchema.parse({
    ...defaultConfig(),
    seed: fixture ? 2026 : rnd(1000000),
    enemyLevel: level,
    samples: 1,
    cycles: fixture ? 10 : pick([3, 4, 7, 9, 10]),
    strategy: fixture ? 'auto' : pick(['auto', 'smart']),
    sp: fixture ? 5 : 1 + rnd(5),
    team,
    encounter: {
      ...defaultEncounter(),
      waves,
      techniques: tech,
      priority: fixture ? 'auto' : pick(['auto', 'weak', 'low', 'high', 'center']),
      waveRule: fixture ? 'memory' : pick(['memory', 'continuous']),
    },
  })
  const units = cfg.team.map(resolve)
  const policy = pick(candidates(units, cfg.strategy === 'smart'))
  return { cfg, units, policy, waves, sample: fixture ? 0 : example }
}

type Snap = NonNullable<NonNullable<Event['frame']>['enemies']>[number]
type Stage = ReturnType<typeof setup>
const initialHP = (e: EnemySpec) =>
  sum(e.phaseHP ?? [e.hp]) + (e.enemyId === FULL ? (e.phaseHP?.[2] ?? 0) : 0)
const starting = (x: EnemySpec) => ({
  id: x.enemyId!,
  hp: x.phaseHP?.[0] ?? x.hp,
  phase: 1,
  damage: 0,
  death: null as number | null,
})
let where = ''
function verify(flag: unknown, description: string): asserts flag {
  if (!flag) throw Error(description + ' ｜ ' + where)
}
function near(a: number, b: number, description: string) {
  verify(Number.isFinite(a) && Math.abs(a - b) <= eps, description + ' ' + a + ' ≠ ' + b)
}
function valid(a: number, max: number, label: string) {
  verify(Number.isFinite(a) && a >= -eps && a <= max + eps, label + ' ' + a + ' 超出 0..' + max)
}

function simulate(example: number, stage: Stage) {
  const { cfg, units, waves, policy, sample } = stage
  const r = run(cfg, units, policy, sample, true)
  if (args.includes('--json'))
    console.log(JSON.stringify({ example, seed, cfg, policy, sample, result: r }))
  const silent = run(cfg, units, policy, sample, false)
  verify(isDeepStrictEqual({ ...r, events: [], timeline: [] }, silent), '带日志与无日志不一致')
  const c = r.combat!,
    results = c.waves!
  near(r.total, c.direct + c.follow + c.dot + c.breakDamage + c.chain + c.turbulence, '总伤害分解')
  near(r.total, sum(results.map((w) => w.damage)), '总伤害与各波之和')
  near(c.kills, sum(results.map((w) => w.kills)), '总击杀数')
  verify(results.length >= 1 && results.length <= waves.length, '波数越界')
  if (c.clearAV !== null) {
    near(c.remainingHP, 0, '已清场仍有剩余生命')
    verify(!c.defeat && results.length === waves.length, '提前清场或团灭判胜')
    near(c.clearAV, results.at(-1)!.end!, '最后一波结束时间')
    stats.clear++
  } else if (c.defeat) stats.wipe++
  else stats.timedOut++
  stats.requested[waves.length - 1]++
  stats.reached[results.length - 1]++
  if (cfg.strategy === 'smart') stats.smart++
  else stats.auto++
  if (cfg.encounter!.waveRule === 'continuous') stats.continuous++
  else stats.memory++
  if (cfg.encounter?.techniques?.length) stats.openings++
  if (c.dot > 0) stats.dot++
  if (c.follow > 0) stats.follow++
  let av = 0,
    cursor = 0,
    damage = 0,
    chain = 0
  const instances = new Set<number>()
  let remaining = sum(waves.slice(results.length).flat().map(initialHP))
  for (const w of results) {
    const input = waves[w.wave - 1]
    const boss = input.find((x) => x.enemyId === FULL || x.enemyId === BASIC)
    const bars = boss?.phaseHP ?? []
    const eligible = boss?.enemyId === FULL && bars.length === 3
    if (eligible) stats.complete++
    else if (boss?.enemyId === BASIC) stats.regular++
    else if (boss) stats.limited++
    const board = input.map(starting)
    const former: typeof board = []
    let split = 0,
      phase = 1,
      original = -1,
      copy = -1,
      full = false,
      layers = 0
    if (w.wave > 1) stats.newWaves++
    let firstDeath: '本体' | '分裂体' | '双杀' | undefined
    const fallen = new Set<number>()
    const base = damage
    const milestones = (c.phases ?? []).filter((x) => x.wave === w.wave)
    const twinHP = new Map<number, number>()
    let last: Snap[] = []
    for (; cursor < r.events.length; cursor++) {
      const e = r.events[cursor],
        frame = e.frame!,
        now = frame.enemies!
      if (frame.wave !== w.wave) break
      where =
        '第' + w.wave + '波 事件' + (cursor + 1) + ' ' + e.name + ' ' + e.action + ' AV ' + e.av
      verify(e.av + eps >= av, '行动值倒退')
      av = e.av
      valid(e.damage, Infinity, '有效伤害')
      damage += e.damage
      near(e.total, damage, '事件累计伤害')
      verify(now.length >= board.length && now.length <= 5, '同波中敌人槽位消失或超上限')
      const slot = frame.targetNumber! - 1
      verify(!!now[slot], '当前目标未登记')
      const splitting = e.action === '真蛰虫分裂'
      if (e.action === '首领转阶段') {
        const entry = milestones[phase - 1]
        verify(
          boss && entry && entry.phase === phase + 1 && frame.enemyId === boss.enemyId,
          '阶段记录错位',
        )
        near(entry.av, e.av, '转阶段行动值')
        near(entry.hp, bars[phase], '转阶段生命')
        phase++
        stats.phases++
        if (phase === 3) full = now.filter((x) => x.hp > 0).length === 5
      }
      if (splitting) {
        verify(eligible && phase === 3 && ++split === 1, '错误阶段或重复分裂')
        const a = now.find((x) => x.twin === '本体'),
          b = now.find((x) => x.twin === '分裂体')
        verify(b && b.instance != null, '未登记分裂体')
        // 满场时母体有可能先死，分裂体可以占用同一位置，但生命与实例不能继承。
        const previous = milestones[1]
        verify(previous?.phase === 3 && previous.instance !== b.instance, '分裂复用了原实体')
        original = previous.instance
        copy = b.instance
        if (a) {
          verify(a.instance === original && a.number !== b.number, '同时存活的双体未独立')
          near(a.maxHP, bars[2], '母体第三阶段生命上限')
        } else {
          verify(
            full &&
              board.some((x) => x.id === FULL && x.phase === 3 && x.hp === 0 && x.death !== null),
            '母体仍存活却被替代',
          )
          stats.splitAfterLoss++
          fallen.add(original)
          firstDeath = '本体'
          stats.firstOriginal++
        }
        verify(!instances.has(original) && !instances.has(copy), '分裂实体跨波或重复出现')
        instances.add(original)
        instances.add(copy)
        verify(b.enemyId === FULL && b.phase === 3, '分裂体模板或阶段不符')
        near(b.maxHP, bars[2], '分裂体第三阶段生命上限')
        near(b.hp, bars[2], '分裂体初始生命')
        near(b.toughness, b.maxToughness, '分裂体初始韧性')
        verify(!b.broken && !b.retired && !b.dots, '分裂体继承旧状态')
        if (full) stats.fullBeforeSplit++
        stats.splits++
      }
      if (e.targets?.length && e.targets.length > 1) {
        stats.multiTarget++
        const caster = units[e.slot]?.id
        if (
          (e.action === '战技' && ['1004', '1009', '1108'].includes(caster)) ||
          (e.action === '追加攻击' && ['1204', '1214'].includes(caster))
        )
          stats.scatter++
      }
      const applied = Array(now.length).fill(0) as number[]
      if (e.targets?.length) {
        for (const t of e.targets) {
          verify(board[t.index]?.hp > 0, '命中已阵亡的敌人')
          near(t.before, board[t.index].hp, '打击前生命')
          applied[t.index] += t.damage + t.instant + t.bonus
        }
        applied[slot] += e.extra
      } else applied[slot] = e.damage
      near(sum(applied), e.damage, '伤害按目标拆分')
      if (frame.chain != null) {
        near(frame.chain, e.damage, '死亡连锁伤害')
        chain += frame.chain
        stats.chains++
        if (!now[slot].hp) stats.chainKills++
      }
      const deadThisEvent: number[] = []
      let hitTwins = 0
      const livingQueen = now.some((x) => x.hp > 0 && (x.enemyId === FULL || x.enemyId === BASIC))
      if (livingQueen) {
        for (const [j, x] of now.entries()) {
          if (
            (!board[j] || board[j].hp <= 0) &&
            x.hp > 0 &&
            (x.enemyId === '8022010' ||
              x.enemyId === '8022020' ||
              (x.twin === '分裂体' && splitting))
          )
            layers++
        }
        if (e.action === '首领转阶段' && boss?.enemyId === BASIC) layers = 0
        for (const x of now)
          if (x.hp > 0 && [FULL, BASIC, '8022010', '8022020'].includes(x.enemyId ?? '')) {
            const buff = x.status?.find((v) => v.includes('传衍信息素'))
            const expected =
              layers === 0 ? undefined : '传衍信息素 × ' + layers + ' · 增伤 ' + layers * 8 + '%'
            verify(
              buff === expected,
              '信息素与本波繁殖数不符 ' + x.enemyId + ' ' + String(buff) + ' / ' + String(expected),
            )
            if (buff) stats.swarmBuffs++
          }
      }
      for (const [j, x] of now.entries()) {
        verify(x.number === j + 1 && !!x.enemyId, '敌人槽位或编号缺失')
        valid(x.hp, x.maxHP, '敌方生命')
        valid(x.toughness, x.maxToughness, '敌方韧性')
        verify(x.broken === (x.toughness === 0), '击破标记')
        let old = board[j]
        if (e.action === '首领转阶段' && j === slot) {
          near(old.hp, 0, '生命未空提前换阶段')
          verify(x.phase === phase && x.enemyId === boss?.enemyId, '转阶段对象不一致')
          old.hp = bars[phase - 1]
          old.phase = phase
        } else if (!old || (!old.hp && x.hp > 0)) {
          verify(splitting || e.reason.includes('召唤'), '未记录召唤或死亡对象重新出现')
          if (old) former.push(old)
          old = board[j] = starting({ ...enemyPreset(x.enemyId!, cfg.enemyLevel), hp: x.maxHP })
          if (splitting) old.phase = 3
        }
        verify(old.id === x.enemyId, '活着的敌人被覆盖')
        valid(applied[j], old.hp, '逐敌伤害')
        old.damage += applied[j]
        if (!x.retired && !(j === slot && e.reason.includes('自毁离场')))
          near(old.hp - x.hp, applied[j], '第' + (j + 1) + '位伤害与扣血不一致')
        if (x.retired) verify(x.hp === 0, '撤退后仍有生命')
        if (old.hp > 0 && !x.hp && !x.retired && (!x.phases || x.phase === x.phases))
          old.death = e.av
        if (x.twin) {
          verify(
            split === 1 &&
              x.instance != null &&
              x.instance === (x.twin === '本体' ? original : copy),
            '分裂体泄漏或换号',
          )
          const id = x.instance,
            prior = twinHP.get(id)
          if (prior != null) near(prior - x.hp, applied[j], '双体独立生命守恒')
          if (x.hp <= 0 && !fallen.has(id)) {
            fallen.add(id)
            deadThisEvent.push(id)
          }
          if (fallen.has(id)) verify(x.hp === 0, '已阵亡的分裂体重新出现')
          if (frame.skill && j === slot) {
            verify(!fallen.has(id), '已死亡的双体成员出手')
            if (id === copy) stats.actionsFromCopy++
          }
          if (applied[j] > eps) hitTwins++
          twinHP.set(id, x.hp)
        }
        old.hp = x.hp
      }
      if (hitTwins === 2) stats.bothHit++
      if (hitTwins === 1) stats.singleHit++
      if (deadThisEvent.length && !firstDeath) {
        firstDeath =
          deadThisEvent.length === 2 ? '双杀' : deadThisEvent[0] === original ? '本体' : '分裂体'
        if (firstDeath === '双杀') stats.sameEvent++
        else if (firstDeath === '本体') stats.firstOriginal++
        else stats.firstCopy++
      }
      last = now
    }
    where = '第' + w.wave + '波结算'
    const account = former.concat(board)
    near(w.damage, damage - base, '累计波次伤害')
    near(w.damage, sum(w.enemies.map((x) => x.damage)), '战报逐敌伤害')
    verify(account.length === w.enemies.length, '实体总数与战报不符')
    for (const [j, x] of account.entries()) {
      const t = w.enemies[j]
      verify(t.id === x.id, '逐敌编号不符')
      near(t.damage, x.damage, '战报逐敌伤害 ' + j)
      verify(t.killAV === x.death, '逐敌击杀时间不符 ' + j + ' ' + x.death + ' / ' + t.killAV)
    }
    near(w.kills, account.filter((x) => x.death != null).length, '击杀数与死亡记录不符')
    verify(milestones.length === phase - 1, '阶段推进次数')
    if (w.end != null) {
      verify(!board.some((x) => x.hp > 0), '存在存活敌人却切波')
      if (boss) verify(phase === bars.length, '未打完全部阶段')
      if (eligible) verify(split === 1 && fallen.size === 2, '未完成第三阶段双杀却已换波或清场')
    }
    if (split && fallen.size === 2) stats.bothKilled++
    if (split && fallen.size === 1) stats.oneLeft++
    if (w.wave === results.length) {
      remaining += sum(board.map((x) => x.hp)) + sum(bars.slice(phase))
      if (eligible && !split) remaining += bars[2]
    }
    if (last.length)
      verify(
        last.every((x) => !x.twin || x.phase === 3),
        '非第三阶段出现双体',
      )
  }
  where = '整场结算'
  near(cursor, r.events.length, '回放混入未知波次')
  near(damage, r.total, '回放总伤害')
  near(chain, c.chain, '连锁伤害合计')
  near(c.remainingHP, remaining, '剩余生命与未出场血条合计')
  stats.events += cursor
  stats.cases++
}

let fails = 0
for (let index = start; index < start + count; index++) {
  where = '初始化'
  try {
    simulate(index, setup(index))
  } catch (err) {
    fails++
    console.error('case ' + index + ' seed ' + seed + ' ' + String(err).slice(0, 650))
    if (!args.includes('--keep-going')) break
  }
}
if (!args.includes('--json')) console.log(JSON.stringify({ seed, start, count, fails, ...stats }))
if (fails) process.exitCode = 1
