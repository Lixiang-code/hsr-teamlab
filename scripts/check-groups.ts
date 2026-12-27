import { checkActors, checkMemoCoverage, equipmentByType, memoCoverage } from './cross-check'
import { identity } from '../src/engine/model'
import { pointLimit } from '../src/engine/capacity'
// 从工程根目录运行 npx --no-install tsx scripts/check-groups.ts。
// --seed 指定抽样序列，--repeat 重复完整矩阵，--case N --json 单独复查一例。
// 每例由首位角色、星魂、同场敌人数确定，另外三名队员的阶位和配装另行抽取。
// 该程序检查引擎内部一致性，不能代替逐条技能断言或实战样本。
import assert from 'node:assert/strict'
import {
  chars,
  cones,
  sets,
  defaultConfig,
  defaultEncounter,
  configSchema,
  template,
  resolve,
  type EnemySpec,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { techniques } from '../src/engine/techniques'
import { windowAV } from '../src/engine/math'

const args = process.argv.slice(2)
function option(name: string, fallback: number) {
  const i = args.indexOf(name)
  if (i < 0) return fallback
  const n = Number(args[i + 1])
  if (!Number.isSafeInteger(n) || n < 0) throw Error(name + ' 需要非负整数')
  return n
}
const seed = option('--seed', 3170023)
const single = option('--case', -1)
const rounds = option('--repeat', 2)
assert.ok(rounds >= 1, '重复次数至少为 1')
const debug = args.includes('--json')
const stride = chars.length * 7 * 4
const elements: EnemySpec['weaknesses'] = ['物理', '冰', '雷', '火', '量子', '虚数', '风']
const positions = ['auto', 'center', 'weak', 'low', 'high'] as const
function build(index: number) {
  // 每个编号有独立的随机流，可直接复查任意一例，不依赖先前场次的消耗顺序。
  let word = (seed ^ Math.imul(index + 1, 0x9e3779b9)) >>> 0
  const int = (n: number) => {
    word = (Math.imul(word, 1664525) + 1013904223) >>> 0
    return Math.floor((word * n) / 4294967296)
  }
  const one = <T>(a: readonly T[]) => a[int(a.length)]
  const count = 2 + (index % 4),
    level = Math.floor(index / 4) % 7
  const group = [chars[Math.floor(index / 28) % chars.length]]
  while (group.length < 4) {
    const unit = one(chars)
    if (group.every((c) => identity(c.id) !== identity(unit.id))) group.push(unit)
  }
  const unique = new Set<string>()
  const opening: string[] = []
  const team = group.map((c, j) => {
    const kind = techniques[c.id].kind
    if (!j || (int(3) !== 0 && (!['field', 'attack'].includes(kind) || !unique.has(kind)))) {
      unique.add(kind)
      opening.push(c.id)
    }
    const cone = one(cones.filter((v) => v.path === c.path)),
      relic = equipmentByType.cavern[int(equipmentByType.cavern.length)].id
    const grade = j === 0 ? level : (level + 1 + int(6)) % 7
    return {
      ...template(c.id),
      mode: 'gear' as const,
      eidolon: grade,
      cone: cone.id,
      rank: 1 + int(5),
      set1: relic,
      set2: int(5) ? relic : equipmentByType.cavern[int(equipmentByType.cavern.length)].id,
      planar: equipmentByType.planar[int(equipmentByType.planar.length)].id,
      spd: int(900) / 10,
      atk: 200 + int(2600),
      hp: 800 + int(2900),
      def: int(900),
      bonus: int(75),
      start: one([0, 50, 90, 100]),
      crit: int(90),
      cd: int(180),
      ehr: int(90),
      res: int(65),
      err: int(35),
      break: int(195),
    }
  })
  const enemies: EnemySpec[] = Array.from({ length: count }, (_, j) => ({
    hp: one([500, 2500, 20000, 100000]) + j * 100 + int(3000),
    toughness: 5 + int(20) * 5,
    spd: 60 + int(155) + j / 10,
    rank: j === 0 || int(3) === 0 ? 'elite' : 'normal',
    rawDamage: one([0, 1200, 2300, 5000, 8500]) + j,
    weaknesses: elements.filter(() => int(2) === 1),
    resistance: one([0, 10, 20, 30]),
    effectRes: one([0, 10, 20, 30, 50]),
  }))
  const cfg = configSchema.parse({
    ...defaultConfig(),
    team,
    seed: int(2 ** 32),
    cycles: 1 + int(6),
    samples: 1,
    sp: int(pointLimit(team) + 1),
    strategy: int(2) ? 'auto' : 'smart',
    enemyLevel: 70 + int(41),
    encounter: {
      ...defaultEncounter(),
      enemies,
      priority: one(positions),
      techniques: opening,
      controlRes: one([0, 0, 20, 50]),
      modifiers: { enemyDef: int(51), slow: int(51), slowChance: int(101) },
    },
  })
  const units = cfg.team.map(resolve)
  const p = one(candidates(units, cfg.strategy === 'smart'))
  return { cfg, units, p }
}

type Case = ReturnType<typeof build>
const sum = (xs: number[]) => xs.reduce((v, n) => v + n, 0)
const eps = 1e-5
function near(x: number, y: number, reason: string) {
  if (!(Math.abs(x - y) < eps)) throw Error(reason + ' ' + x + ' ≠ ' + y)
}
function valid(v: number, cap: number, label: string) {
  if (!Number.isFinite(v) || v < -eps || v > cap + eps)
    throw Error(label + ' ' + v + ' 超出 0 至 ' + cap)
}
function check({ cfg, units, p }: Case, index: number) {
  const r = run(cfg, units, p, index, true)
  const headless = run(cfg, units, p, index, false)
  assert.deepEqual({ ...r, events: [], timeline: [] }, headless, '启用回放改变结果')
  assert.deepEqual(cfg.team.map(resolve), units, '样本修改了共享队伍面板')
  const foes = cfg.encounter!.enemies!
  const startHP = foes.map((x) => x.hp),
    now = [...startHP]
  const damage = foes.map(() => 0)
  const toughness = foes.map((x) => x.toughness)
  let total = 0,
    lastAV = 0,
    cursor = 0
  const end = windowAV(cfg.cycles)
  const owner = (name: string) => /^敌方 (\d+)$/.exec(name)?.[1]
  const combat = r.combat!
  valid(r.total, sum(startHP), '全场伤害')
  near(sum(r.units.map((u) => u.damage)) + combat.chain, r.total, '每人伤害合计')
  near(
    combat.direct + combat.breakDamage + combat.dot + combat.follow + combat.chain,
    r.total,
    '各分类伤害合计',
  )
  assert.equal(r.timeline[0].kind, 'start')
  assert.equal(r.timeline.at(-2)?.kind, 'beforeEnd')
  assert.equal(r.timeline.at(-1)?.kind, 'end')
  for (const t of r.timeline) {
    const stamp = '时点 ' + t.id + ' ' + t.owner + ' '
    valid(t.av, end, stamp + '行动值')
    assert.ok(t.av + eps >= lastAV, stamp + '行动值倒退')
    lastAV = t.av
    assert.equal(t.start, cursor, stamp + '事件区间不连续')
    assert.ok(
      Number.isInteger(t.end) && t.end >= t.start && t.end <= r.events.length,
      stamp + '事件区间越界',
    )
    const refs = t.stages.flatMap((s) => (s.event === undefined ? [] : [s.event]))
    assert.deepEqual(
      refs,
      Array.from({ length: t.end - t.start }, (_, i) => i + t.start),
      stamp + '阶段事件引用不唯一',
    )
    const opponent = t.kind === 'enemy' ? Number(owner(t.owner)) - 1 : -1
    if (t.kind === 'enemy') assert.ok(now[opponent] > 0, stamp + '已阵亡敌人再次进入回合')
    for (; cursor < t.end; cursor++) {
      const e = r.events[cursor],
        f = e.frame!,
        all = f.enemies!
      const key = stamp + '事件 ' + (cursor + 1) + ' ' + e.name + ' ' + e.action + ' '
      near(e.av, t.av, key + '时点不符')
      assert.equal(all.length, foes.length, key + '快照人数')
      if (e.action === '阿哈结算') {
        assert.equal(e.name, '阿哈时刻')
        assert.equal(e.damage, 0)
        assert.equal(e.slot, 4)
        assert.ok(e.frame?.elation)
      } else if (e.slot === 4) {
        assert.equal(e.name, t.owner, key + '敌人回合归属')
        assert.ok(now[opponent] > 0, key + '已阵亡敌人再次出手')
      }
      valid(e.damage, sum(now), key + '总伤害')
      checkActors(units, e, key)
      valid(e.sp, pointLimit(cfg.team), key + '战技点')
      assert.ok(Number.isInteger(e.sp), key + '非整数战技点')
      for (let i = 0; i < 4; i++) {
        valid(f.hp[i], f.maxHP[i], key + '队员生命')
        valid(f.shield[i], Infinity, key + '护盾')
      }
      const applied = foes.map(() => 0)
      const seen = new Set<number>()
      if (e.action === '秘技先攻') assert.ok(now[f.targetNumber! - 1] > 0, key + '先攻指向已阵亡目标')
      if (e.targets?.length) {
        const segments = e.segments ?? []
        assert.equal(segments.length, e.hits, key + '分段合计')
        assert.equal(segments.filter((s) => s.crit).length, e.crits, key + '暴击段数')
        for (const hit of e.targets) {
          const j = hit.index
          assert.ok(now[j] > 0, key + '目标 ' + (j + 1) + ' 已阵亡却再次命中')
          assert.ok(!seen.has(j), key + '同一目标重复分账')
          seen.add(j)
          near(hit.before, now[j], key + '打击前生命')
          near(hit.gauge, toughness[j], key + '打击前韧性')
          for (const n of [hit.damage, hit.instant, hit.bonus]) valid(n, hit.before, key + '单目标伤害')
          const parts = segments.filter((s) => s.target === j + 1)
          assert.equal(parts.length, hit.count, key + '目标分段数')
          near(sum(parts.map((s) => s.damage)), hit.damage, key + '分段直伤合计')
          near(sum(parts.map((s) => s.breakDamage)), hit.instant, key + '分段击破合计')
          assert.equal(parts.filter((s) => s.crit).length, hit.crits, key + '目标暴击数')
          let remaining = now[j],
            gauge = hit.gauge
          for (const seg of parts) {
            assert.ok(remaining > 0, key + '同次攻击后续段命中已阵亡敌人')
            near(seg.before!, gauge, key + '分段削韧不连续')
            valid(seg.after!, gauge, key + '分段削韧')
            gauge = seg.after!
            remaining -= seg.damage + seg.breakDamage + (seg.windDamage ?? 0)
          }
          near(gauge, all[j].toughness, key + '目标最终韧性')
          applied[j] += hit.damage + hit.instant + hit.bonus
        }
        if (e.extra > 0) applied[f.targetNumber! - 1] += e.extra
      } else if (e.damage > 0) {
        const j = f.targetNumber! - 1
        assert.ok(now[j] > 0, key + '独立事件打到已阵亡目标')
        applied[j] = e.damage
      }
      near(sum(applied), e.damage, key + '逐敌伤害合计')
      let batch = 0
      for (let j = 0; j < all.length; j++) {
        const x = all[j],
          target = foes[j],
          label = key + '敌人 ' + (j + 1) + ' '
        assert.equal(x.number, j + 1, label + '编号')
        near(x.maxHP, target.hp, label + '生命上限')
        near(x.maxToughness, target.toughness, label + '韧性上限')
        valid(x.hp, now[j], label + '单体生命')
        valid(x.toughness, target.toughness, label + '单体韧性')
        assert.equal(x.broken, x.toughness === 0, label + '击破状态')
        if (x.toughness > toughness[j] + eps) {
          assert.equal(j, opponent, label + '非自身回合恢复韧性')
          near(x.toughness, x.maxToughness, label + '恢复不完整')
        }
        if (now[j] === 0) near(x.toughness, toughness[j], label + '阵亡后韧性变化')
        const change = now[j] - x.hp
        near(change, applied[j], label + '扣血与伤害不符')
        now[j] = x.hp
        toughness[j] = x.toughness
        damage[j] += applied[j]
        batch += change
      }
      if (f.targetNumber !== undefined) {
        const focus = all[f.targetNumber - 1]
        near(focus.hp, f.enemyHP, key + '当前目标生命')
        near(focus.toughness, f.toughness, key + '当前目标韧性')
      }
      near(batch, e.damage, key + '生命变化总量')
      total += batch
      near(e.total, total, key + '累计伤害')
    }
  }
  assert.equal(cursor, r.events.length, '存在无时点的事件')
  foes.forEach((x, i) => near(x.hp - now[i], damage[i], '敌人 ' + (i + 1) + ' 最终伤害'))
  near(total, r.total, '事件累计')
  near(sum(now), combat.remainingHP, '剩余生命')
  assert.equal(combat.kills, now.filter((n) => n === 0).length, '击杀计数')
  assert.equal(
    combat.clearAV !== null,
    now.every((n) => n === 0),
    '清场判定',
  )
  if (combat.clearAV !== null) near(combat.clearAV, r.events.at(-1)!.av, '清场行动值')
  return {
    events: r.events.length,
    turns: r.timeline.length,
    kills: combat.kills,
    acted: r.events.some((e) => e.slot === 0),
  }
}

type CaseLog = { runs: number; acted: number; enemyCounts: number[]; auto: number; smart: number }
const details: Record<string, CaseLog> = {}
const seen = new Set<string>(),
  equipment = new Set<string>(),
  active = new Set<string>()
const byEnemy = [0, 0, 0, 0],
  errors = new Map<string, number>()
let runs = 0,
  events = 0,
  turns = 0,
  kills = 0
const first = single < 0 ? 0 : single,
  until = single < 0 ? rounds * stride : single + 1
for (let index = first; index < until; index++) {
  const scene = build(index)
  const { cfg, p } = scene
  for (const m of cfg.team) {
    seen.add(m.id + '-' + m.eidolon)
    for (const item of [m.cone, m.set1, m.set2, m.planar]) equipment.add(item)
  }
  for (const id of cfg.encounter!.techniques!) active.add(id)
  byEnemy[cfg.encounter!.enemies!.length - 2]++
  runs++
  try {
    if (single === index && debug) console.log(JSON.stringify({ index, cfg, policy: p }))
    const r = check(scene, index)
    events += r.events
    turns += r.turns
    kills += r.kills
    const key = cfg.team[0].id + '-' + cfg.team[0].eidolon
    const row = (details[key] ??= {
      runs: 0,
      acted: 0,
      enemyCounts: [0, 0, 0, 0],
      auto: 0,
      smart: 0,
    })
    row.runs++
    row.acted += Number(r.acted)
    row[cfg.strategy]++
    row.enemyCounts[cfg.encounter!.enemies!.length - 2]++
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (single === index) throw err
    const tag =
      message
        .split('\n')[0]
        .split(' ')
        .filter((x) => x.length > 2 && !/\d/.test(x))
        .at(-1) ?? message.split('\n')[0]
    const n = errors.get(tag) ?? 0
    if (n < 2) console.error('异常场次', index, message.split('\n')[0].slice(0, 200))
    errors.set(tag, n + 1)
  }
}
if (single < 0) {
  assert.equal(seen.size, chars.length * 7)
  assert.equal(active.size, chars.length)
  assert.equal(equipment.size, cones.length + sets.length)
}
if (!errors.size && single < 0) {
  checkMemoCoverage()
  assert.equal(Object.keys(details).length, chars.length * 7)
  for (const row of Object.values(details)) assert.deepEqual(row.enemyCounts, Array(4).fill(rounds))
}
const report = {
  seed,
  runs,
  events,
  turns,
  kills,
  combinations: seen.size,
  techniques: active.size,
  equipment: equipment.size,
  byEnemy,
  memos: memoCoverage(),
  errors: Object.fromEntries(errors),
}
if (args.includes('--coverage')) console.log(JSON.stringify({ report, details }))
else console.log(report)
if (errors.size) process.exitCode = 1
