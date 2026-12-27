import { checkActors, checkMemoCoverage, equipmentByType, memoCoverage } from './cross-check'
import { identity } from '../src/engine/model'
import { pointLimit } from '../src/engine/capacity'
// 在工程根目录运行 node --import tsx scripts/check-waves.ts。
// 默认每个首位角色、星魂和波数抽一例，--full 覆盖所有首位敌人组合。
// --case 编号 --json 复现单例。更改 --seed 可构造新的队友、装备与随机分支。
// 这里只检查数值、事件和波次结算的一致性，无法据此判断游戏还原率。
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import {
  chars,
  cones,
  defaultConfig,
  defaultEncounter,
  template,
  configSchema,
  resolve,
  type EnemySpec,
} from '../src/engine/model'
import { enemyCatalog, enemyIds, enemyPreset } from '../src/engine/enemyCatalog'
import { candidates } from '../src/engine/strategy'
import { techniques } from '../src/engine/techniques'
import { run } from '../src/engine/rotation'
import { windowAV } from '../src/engine/math'

const options = process.argv.slice(2)
function integer(name: string, fallback: number) {
  const key = options.indexOf(name)
  if (key === -1) return fallback
  const n = Number(options[key + 1])
  if (!Number.isSafeInteger(n) || n < 0) throw Error(name + ' 需要非负整数')
  return n
}
const seed = integer('--seed', 6172401)
const sample = integer('--case', -1)
const stride = chars.length * 7 * 3
const repeat = options.includes('--full') ? enemyIds.length : integer('--repeat', 1)
const start = sample >= 0 ? sample : integer('--start', 0)
const cases = sample >= 0 ? 1 : integer('--count', stride * repeat)
assert.ok(cases > 0, '抽查场数必须为正数')
assert.ok(!options.includes('--json') || sample >= 0, '--json 需要配合 --case 使用')
const epsilon = 1e-5
const sum = (a: number[]) => a.reduce((s, x) => s + x, 0)
const all = new Set<string>()
const acted = new Set<string>()
const teams = new Set<string>()
const summary = {
  cases: 0,
  events: 0,
  waves: 0,
  clears: 0,
  defeats: 0,
  spawns: 0,
  explosions: 0,
  enemyRevives: 0,
  enemyHeals: 0,
  allyRevives: 0,
  crossWaveResurgence: 0,
  attacks: 0,
  counters: 0,
  reactions: 0,
  chains: 0,
  devoured: 0,
  playerDots: 0,
}
const stats = { auto: 0, smart: 0, memory: 0, continuous: 0, requested: [0, 0, 0], reached: [0, 0, 0] }
function makeCase(i: number) {
  let s = (seed ^ Math.imul(i + 1, 0x6d2b79f5)) >>> 0
  const int = (n: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return Math.floor((s * n) / 4294967296)
  }
  const pick = <T>(xs: readonly T[]) => xs[int(xs.length)]
  const row = i % stride
  const hero = chars[Math.floor(row / 21)]
  const tier = Math.floor(row / 3) % 7
  const count = 1 + (row % 3)
  // 在同一个角色-星魂-波数档内，每轮将首个敌人轮换一位。
  const primary = enemyIds[(row + Math.floor(i / stride)) % enemyIds.length]
  const slowFirst = i < enemyIds.length
  const level = slowFirst ? 86 : pick([55, 75, 80, 85, 90, 95, 100])
  const group = [hero]
  while (group.length < 4) {
    const c = pick(chars)
    if (group.every((x) => identity(c.id) !== identity(x.id))) group.push(c)
  }
  const seen = new Set<string>()
  const opening: string[] = []
  const team = group.map((hero, k) => {
    const id = hero.id
    const type = techniques[id].kind
    if (!slowFirst && int(3) > 0 && (!['field', 'attack'].includes(type) || !seen.has(type))) {
      opening.push(id)
      seen.add(type)
    }
    const eidolon = k === 0 ? tier : int(7)
    if (slowFirst)
      return {
        ...template(id, 30 + k),
        eidolon,
        cone: '',
        hp: 22000,
        def: 1600,
        atk: 1800,
        start: 0,
        err: 100,
      }
    const relic = equipmentByType.cavern[int(equipmentByType.cavern.length)].id
    return {
      ...template(id),
      mode: 'gear' as const,
      eidolon,
      rank: 1 + int(5),
      cone: pick(cones.filter((x) => x.path === hero.path)).id,
      set1: relic,
      set2: int(4) ? relic : equipmentByType.cavern[int(equipmentByType.cavern.length)].id,
      planar: equipmentByType.planar[int(equipmentByType.planar.length)].id,
      spd: int(840) / 10,
      atk: 400 + int(3000),
      hp: 100 + int(2800),
      def: int(1000),
      crit: int(101),
      cd: int(221),
      bonus: int(110),
      break: int(220),
      start: pick([0, 50, 80, 100]),
      err: int(36),
      ehr: int(120),
      res: int(65),
    }
  })
  const waves = Array.from({ length: count }, (_, w) =>
    Array.from({ length: slowFirst ? 1 : 1 + int(5) }, (_, j) =>
      enemyPreset(!w && !j ? primary : pick(enemyIds), level),
    ),
  )
  const cfg = configSchema.parse({
    ...defaultConfig(),
    team,
    enemyLevel: level,
    sp: int(pointLimit(team) + 1),
    seed: int(4294967296),
    strategy: pick(['auto', 'smart']),
    samples: 1,
    cycles: slowFirst ? 4 : 1 + int(6),
    encounter: {
      ...defaultEncounter(),
      waves,
      waveRule: pick(['memory', 'continuous']),
      priority: pick(['auto', 'center', 'weak', 'low', 'high']),
      techniques: opening,
      modifiers: { enemyDef: int(50), slow: int(40), slowChance: int(101) },
    },
  })
  const units = cfg.team.map(resolve)
  const policy = pick(candidates(units, cfg.strategy === 'smart'))
  return { cfg, units, policy, waves, primary }
}

function fresh(spec: EnemySpec) {
  return {
    id: spec.enemyId!,
    hp: spec.hp,
    max: spec.hp,
    toughness: spec.toughness,
    maxGauge: spec.toughness,
    damage: 0,
    revives: 0,
    killAV: null as number | null,
    breakAV: null as number | null,
  }
}
type Tracked = ReturnType<typeof fresh>
let where = ''
function requireFact(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message + ' ｜ ' + where)
}
function near(actual: number, expected: number, message: string) {
  if (!(Math.abs(actual - expected) < epsilon))
    throw Error(message + ' ｜ ' + where + ' ｜ ' + actual + ' ≠ ' + expected)
}
function range(value: number, max: number, message: string) {
  if (!Number.isFinite(value) || value < -epsilon || value > max + epsilon)
    throw Error(message + ' ｜ ' + where + ' ｜ ' + value + ' 超出 0..' + max)
}
function check(i: number) {
  const { cfg, units, policy, waves, primary } = makeCase(i)
  const r = run(cfg, units, policy, i, true)
  if (options.includes('--json')) console.log(JSON.stringify({ i, cfg, policy, r }))
  const pure = run(cfg, units, policy, i, false)
  requireFact(isDeepStrictEqual({ ...r, events: [], timeline: [] }, pure), '有无日志结果不同')
  requireFact(isDeepStrictEqual(cfg.team.map(resolve), units), '共享角色面板被修改')
  const c = r.combat!,
    outcomes = c.waves!
  all.add(primary)
  teams.add(cfg.team[0].id + '-E' + cfg.team[0].eidolon)
  stats[cfg.strategy]++
  stats[cfg.encounter!.waveRule!]++
  stats.requested[waves.length - 1]++
  stats.reached[outcomes.length - 1]++
  summary.cases++
  summary.events += r.events.length
  summary.waves += outcomes.length
  summary.clears += Number(c.clearAV !== null)
  summary.defeats += Number(c.defeat)
  let wave = 0,
    board = waves[0].map(fresh),
    former: Tracked[] = [],
    waveStart = 0,
    attacks = 0
  let lastAV = 0,
    prev = 0,
    usedCycles = 0,
    total = 0,
    next = 0,
    turns = 0,
    incoming = 0
  let lastLife: number[] | undefined
  const share = [0, 0, 0, 0]
  let chains = 0
  const finish = (end: number | null) => {
    const log = outcomes[wave]
    const targets = [...former, ...board]
    const dead = targets.filter((t) => !t.hp)
    requireFact(log?.wave === wave + 1, '波末编号')
    near(log.start, waveStart, '波次开始时间')
    if (end === null) requireFact(log.end === null, '未清场出现波末时刻')
    else {
      requireFact(log.end !== null, '已清场却缺少波末时刻')
      requireFact(dead.length === targets.length, '存活敌人尚未清空就换波')
      near(log.end!, end, '波末时刻')
      near(Math.max(...dead.map((x) => x.killAV!)), end, '最后死亡时刻与波末不同')
    }
    near(log.damage, sum(targets.map((t) => t.damage)), '波末逐敌伤害')
    near(log.damage, total - prev, '波末事件累计')
    near(log.kills, dead.length, '波末击杀')
    near(log.attacks, attacks, '波末攻击次数')
    requireFact(log.enemies.length === targets.length, '波末敌人数')
    for (const [j, t] of targets.entries()) {
      const report = log.enemies[j]
      requireFact(report.id === t.id, '波末敌人身份')
      near(report.damage, t.damage, '波末单体伤害')
      requireFact(t.killAV === report.killAV, '单体死亡时刻')
      requireFact(t.breakAV === report.breakAV, '单体首次击破时刻')
    }
    turns += attacks
  }
  requireFact(
    r.timeline[0]?.kind === 'start' &&
      r.timeline.at(-2)?.kind === 'beforeEnd' &&
      r.timeline.at(-1)?.kind === 'end',
    '时序边界',
  )
  requireFact(r.timeline.filter((t) => t.kind === 'end').length === 1, '结束次数')
  for (const point of r.timeline) {
    where = '波次 ' + (wave + 1) + '，时点 ' + point.id + ' ' + point.owner
    requireFact(Number.isFinite(point.av) && point.av + epsilon >= lastAV, '行动值倒退')
    lastAV = point.av
    if (point.kind === 'wave') {
      finish(point.av)
      if (cfg.encounter!.waveRule === 'memory')
        usedCycles += Math.max(0, Math.floor((point.av - waveStart - 50 + 1e-9) / 100))
      waveStart = point.av
      wave++
      attacks = 0
      prev = total
      requireFact(wave < waves.length, '超出波次数')
      board = waves[wave].map(fresh)
      former = []
    }
    const horizon =
      cfg.encounter!.waveRule === 'memory'
        ? waveStart + windowAV(cfg.cycles - usedCycles)
        : windowAV(cfg.cycles)
    range(point.av, horizon, '行动值超出窗口')
    requireFact(
      point.start === next && point.end >= next && point.end <= r.events.length,
      '事件区间不连续',
    )
    const refs = point.stages.flatMap((t) => (t.event === undefined ? [] : [t.event]))
    const counters = new Map<number, string>()
    let response = ''
    for (const stage of point.stages) {
      if (stage.label === '敌方反击') response = stage.note
      if (response && stage.event !== undefined) {
        counters.set(stage.event, response)
        response = ''
      }
    }
    requireFact(!response, '反击没有实际事件')
    requireFact(
      refs.length === point.end - point.start && refs.every((v, j) => v === point.start + j),
      '事件未逐一登记至时点',
    )
    summary.allyRevives += point.stages.filter((x) => x.label === '复活生效').length
    const enemyPoint = point.kind === 'enemy'
    if (enemyPoint)
      requireFact(
        board.some((x) => x.hp > 0 && enemyCatalog[x.id].name === point.owner),
        '已死亡敌人进入回合',
      )
    let actor = -1
    for (; next < point.end; next++) {
      const e = r.events[next],
        f = e.frame!,
        snap = f.enemies!
      where =
        '波次 ' +
        (wave + 1) +
        '，时点 ' +
        point.id +
        ' ' +
        point.owner +
        '，事件 ' +
        next +
        ' ' +
        e.name +
        ' ' +
        e.action
      near(e.av, point.av, '事件行动值不符')
      requireFact(f.wave === wave + 1, '跨波混入旧事件')
      requireFact(snap.length >= board.length && snap.length <= 5, '在场人数异常')
      const slot = f.targetNumber! - 1
      requireFact(slot >= 0 && slot < snap.length, '当前目标不存在')
      const isDot = e.slot === 4 && e.action === '我方持续伤害'
      const rebirth = e.slot === 4 && e.action === '复起'
      const chain = e.slot === 4 && e.action === '敌方连锁'
      const change = e.slot === 4 && e.action === '敌方变化'
      const consumed = change && e.reason.includes('吞噬衍生物')
      const settlement = e.slot === 4 && e.action === '阿哈结算'
      if (settlement)
        requireFact(
          e.name === '阿哈时刻' && e.damage === 0 && !!f.elation && !f.victims,
          '异常的阿哈资源结算',
        )
      const enemyEvent = e.slot === 4 && !settlement && !isDot && !rebirth && !change && !chain
      const reaction =
        enemyEvent &&
        point.stages.some(
          (stage) => stage.label === '敌方联动' && stage.note === e.name + ' · ' + e.action,
        )
      if (reaction) {
        requireFact(
          ['不可违逆之责罚', '奉辞罚罪', '掩护支援', '丹毁'].includes(e.action),
          '未知反应技能',
        )
        requireFact(!!f.enemyId && enemyCatalog[f.enemyId].skills.includes(e.action), '反应来源不符')
        summary.reactions++
      }
      if (chain) {
        requireFact(!f.skill && !f.victims && board[slot].hp > 0, '连锁目标无效')
        near(f.chain!, e.damage, '连锁计入错误')
        chains += e.damage
        summary.chains++
      }
      const destruct = e.reason.includes('自毁离场')
      const counter = counters.get(next)
      if (counter) {
        requireFact(enemyEvent && f.enemyId === '1003010' && f.skill === '穿刺', '未登记的反击技能')
        const victim = f.victims?.[0]?.target
        requireFact(
          victim !== undefined && counter === e.name + ' → ' + units[victim].c.name,
          '反击对象错配',
        )
        requireFact(
          r.events
            .slice(point.start, next)
            .some(
              (v) =>
                v.slot === victim &&
                v.hits > 0 &&
                (v.targets?.some((x) => x.index === slot && x.count > 0) ||
                  v.frame?.targetNumber === slot + 1),
            ),
          '反击缺少前序攻击',
        )
        summary.counters++
      }
      if (enemyEvent) {
        requireFact(
          reaction || counter || (enemyPoint && point.owner === e.name),
          '敌人出手不属于自己回合',
        )
        requireFact(
          (board[slot]?.hp > 0 || (reaction && e.action === '丹毁')) && board[slot].id === f.enemyId,
          '敌人死亡后出手',
        )
        if (!counter && !reaction) {
          if (actor < 0) actor = slot
          requireFact(slot === actor, '同一回合多名敌人出手')
        }
        if (f.skill) acted.add(f.enemyId!)
      }
      if (isDot) {
        requireFact(point.kind === 'turn' && point.owner === e.target, '我方持续伤害归属错误')
        summary.playerDots++
      }
      if (point.kind === 'wave' && e.reason.includes('再现')) summary.crossWaveResurgence++
      if (f.victims !== undefined) {
        requireFact(enemyEvent && f.skill === e.action, '敌方攻击没有所属行动')
        const memoHits = f.memoHits ?? []
        requireFact(f.victims.length + memoHits.length > 0, '空攻击目标')
        attacks++
        summary.attacks++
        near(sum([...f.victims, ...memoHits].map((v) => v.damage)), f.incoming, '敌方攻击扣血')
        near(sum([...f.victims, ...memoHits].map((v) => v.absorbed)), f.absorbed, '敌方攻击吸收')
        for (const hit of f.victims) {
          range(hit.target, 3, '受击槽位')
          range(hit.energy, Infinity, '受击能量')
          range(hit.damage, Infinity, '受击伤害')
          range(hit.absorbed, Infinity, '吸收伤害')
        }
      } else if (!isDot) near(f.incoming, 0, '非攻击事件扣血')
      range(f.healing, Infinity, '治疗量')
      range(f.incoming, Infinity, '我方承伤')
      incoming += f.incoming
      range(e.sp, pointLimit(cfg.team), '战技点')
      requireFact(Number.isInteger(e.sp), '非整数战技点')
      for (let j = 0; j < 4; j++) {
        range(f.maxHP[j], Infinity, '队员生命上限')
        range(f.hp[j], f.maxHP[j], '队员生命值')
        range(f.shield[j], Infinity, '队员护盾')
      }
      checkActors(units, e, where + ' ')
      if (e.slot < 4) {
        if (lastLife && e.hits) requireFact(lastLife[e.slot] > 0, '阵亡后仍主动出手')
        const wind = e.windBySlot ?? []
        near(sum(wind), sum((e.segments ?? []).map((x) => x.windDamage ?? 0)), '风化引爆归属不符')
        share[e.slot] += e.damage - e.extra - sum(wind)
        wind.forEach((v, j) => {
          range(v, e.damage, '各角色风化引爆伤害')
          requireFact(j < 4, '风化引爆伤害槽位')
          share[j] += v
        })
        if (e.extra > 0) share[e.extraOwner!] += e.extra
      } else if (!chain) near(e.damage, 0, '敌方事件误计入我方输出')
      lastLife = f.hp
      const losses = Array<number>(snap.length).fill(0)
      if (e.targets?.length) {
        const seen = new Set<number>()
        for (const hit of e.targets) {
          const j = hit.index
          requireFact(!seen.has(j) && board[j]?.hp > 0, '重复命中或命中已死目标')
          seen.add(j)
          near(hit.before, board[j].hp, '攻击前生命不符')
          near(hit.gauge, board[j].toughness, '攻击前韧性不符')
          const rows = e.segments?.filter((x) => x.target === j + 1) ?? []
          near(rows.length, hit.count, '目标段数')
          near(sum(rows.map((s) => s.damage)), hit.damage, '目标分段直伤')
          near(sum(rows.map((s) => s.breakDamage)), hit.instant, '目标分段击破')
          losses[j] = hit.damage + hit.instant + hit.bonus
        }
        losses[slot] += e.extra
      } else losses[slot] = e.damage
      near(sum(losses), e.damage, '逐目标伤害不守恒')
      if (e.segments) {
        near(e.segments.length, e.hits, '分段数量')
        near(e.segments.filter((x) => x.crit).length, e.crits, '暴击段数')
        near(
          sum(e.segments.map((s) => s.damage + s.breakDamage + (s.windDamage ?? 0))) +
            sum((e.additions ?? []).map((x) => x.damage)) +
            e.extra,
          e.damage,
          '分段及附伤不守恒',
        )
      }
      for (const [j, x] of snap.entries()) {
        requireFact(x.number === j + 1 && !!x.enemyId, '敌人槽位不符')
        const before = board[j]
        const spawn = !before || (!before.hp && x.hp > 0 && !rebirth)
        if (spawn) {
          requireFact(enemyEvent && e.reason.includes('召唤'), '无召唤记录却出现敌人')
          if (before) former.push(before)
          const preset = enemyPreset(x.enemyId, cfg.enemyLevel)
          if (e.action === '次分裂') {
            preset.hp = board[slot].max
            preset.toughness = board[slot].maxGauge
          }
          board[j] = fresh(preset)
          if (e.action === '啸聚') board[j].hp = Math.min(board[j].max, board[slot].hp)
          summary.spawns++
        }
        const old = board[j]
        requireFact(x.enemyId === old.id, '存活敌人被替换')
        near(x.maxHP, old.max, '敌方生命上限')
        near(x.maxToughness, old.maxGauge, '敌方韧性上限')
        range(x.hp, x.maxHP, '敌方生命值')
        range(x.toughness, x.maxToughness, '敌方韧性')
        requireFact(x.broken === (x.toughness === 0), '击破标记')
        range(losses[j], old.hp, '目标有效伤害')
        const delta = x.hp - old.hp + losses[j]
        if (
          j === slot &&
          enemyEvent &&
          f.enemyId === '2023010' &&
          e.action === '召遣' &&
          e.reason.includes('消耗生命')
        ) {
          near(delta, -Math.min(Math.max(0, old.hp - 1), old.max * 0.1), '召遣扣血错误')
        } else if (j === slot && consumed) {
          requireFact(
            x.hp === 0 && old.hp > 0 && x.enemyId === '1022010' && enemyPoint,
            '吞噬衍生物目标不符',
          )
          summary.devoured++
        } else if (j === slot && destruct) {
          requireFact(enemyEvent && x.hp === 0 && old.hp > 0, '自毁事件不符')
          summary.explosions++
        } else if (j === slot && rebirth) {
          requireFact(old.hp === 0 && old.revives++ === 0 && old.id === '2022010', '无效复起')
          near(x.hp, x.maxHP * 0.5, '复起半血')
          near(f.enemyHeal!, x.hp, '复起回复不符')
          old.killAV = null
          summary.enemyRevives++
        } else if (j === slot && (enemyEvent || change) && f.enemyHeal !== undefined) {
          range(delta, old.max - old.hp, '敌方治疗越界')
          near(delta, f.enemyHeal, '敌方治疗数值')
          summary.enemyHeals += Number(delta > 0)
        } else near(delta, 0, '逐敌血量变动与伤害不符')
        if (old.toughness > 0 && x.broken) old.breakAV ??= point.av
        if (x.toughness > old.toughness + epsilon) {
          requireFact(
            enemyPoint && enemyCatalog[old.id].name === point.owner,
            '敌方在自身回合外恢复韧性',
          )
          near(x.toughness, x.maxToughness, '韧性未完整恢复')
        }
        if (!x.hp && old.hp) old.killAV = point.av
        old.hp = x.hp
        old.toughness = x.toughness
        old.damage += losses[j]
      }
      near(f.enemyHP, board[slot].hp, '当前目标生命')
      near(f.toughness, board[slot].toughness, '当前目标韧性')
      total += e.damage
      near(total, e.total, '事件累计伤害不符')
    }
  }
  const cleared = wave + 1 === waves.length && board.every((x) => x.hp === 0)
  requireFact(cleared === (c.clearAV !== null), '是否全波清场不符')
  requireFact(wave + 1 === outcomes.length, '到达波数不符')
  requireFact(wave + 1 === waves.length || board.some((x) => x.hp > 0) || c.defeat, '清空一波后未转场')
  requireFact(next === r.events.length, '存在无归属事件')
  finish(c.clearAV)
  near(turns, c.enemyTurns, '全场敌方攻击次数')
  near(
    sum(board.map((x) => x.hp)) +
      sum(
        waves
          .slice(wave + 1)
          .flat()
          .map((x) => x.hp),
      ),
    c.remainingHP,
    '剩余总血量',
  )
  near(sum(outcomes.map((x) => x.kills)), c.kills, '总击杀数')
  near(sum(outcomes.map((x) => x.damage)), r.total, '逐波伤害')
  near(chains, c.chain, '连锁总伤害')
  near(sum(r.units.map((u) => u.damage)) + chains, r.total, '逐角色总伤害')
  near(c.direct + c.dot + c.breakDamage + c.follow + c.chain, r.total, '分类伤害')
  near(total, r.total, '逐事件总伤害')
  near(incoming, c.taken, '全场我方承伤')
  for (const [j, u] of r.units.entries()) near(u.damage, share[j], '逐角色伤害归属')
  if (cleared) near(lastAV, c.clearAV!, '清场与最后时点')
  if (lastLife) {
    requireFact(c.defeat === lastLife.every((h) => !h), '全队阵亡判定')
    requireFact(c.alive === lastLife.every((h) => h > 0), '全员存活判定')
  }
}
const errors = new Map<string, number>()
for (let i = start; i < start + cases; i++) {
  where = '场次 ' + i
  try {
    check(i)
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).split('\n')[0]
    const label = message.split(' ｜ ')[0]
    const previous = errors.get(label) ?? 0
    if (previous < 3) console.error('异常场次', i, message)
    errors.set(label, previous + 1)
    if (sample >= 0) throw error
  }
}
if (!errors.size && sample < 0 && cases >= stride) {
  assert.equal(teams.size, chars.length * 7, '星魂组合覆盖不全')
  assert.equal(all.size, enemyIds.length, '首位敌人覆盖不全')
  checkMemoCoverage()
}
if (!options.includes('--json'))
  console.log(
    JSON.stringify(
      {
        seed,
        start,
        cases,
        heroes: teams.size,
        mainEnemies: all.size,
        enemiesActed: acted.size,
        summary,
        memos: memoCoverage(),
        stats,
        errors: Object.fromEntries(errors),
      },
      null,
      2,
    ),
  )
if (errors.size) process.exitCode = 1
