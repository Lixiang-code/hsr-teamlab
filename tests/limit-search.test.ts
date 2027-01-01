import assert from 'node:assert/strict'
import test from 'node:test'
import { elationBase } from '../src/engine/elation'
import { orderGear } from '../src/engine/orderGear'
import { jointProbe, nextFocus } from '../src/engine/limitFocus'
import { buildKey, importedBuild } from '../src/engine/challengeSearch'
import {
  ascensionTactic,
  chances,
  limitRevision,
  limitRunner,
  limitRelics,
  repeatable,
  startLimit,
  threshold,
  verifyLimit,
  type LimitRoute,
  type LimitState,
} from '../src/engine/limitSearch'
import { stageSetup } from '../src/engine/stageSetup'
import { resourceLimit } from '../src/engine/capacity'
import {
  defaultConfig,
  defaultEncounter,
  template,
  configSchema,
  resolve,
  type Config,
} from '../src/engine/model'
import { entryOptions, linkedEntry, plannedEntry, setEntry } from '../src/engine/opening'
import { lineupById } from '../src/engine/lineups'
import { optimize, run } from '../src/engine/rotation'
import { buildParty } from '../src/engine/teamBench'
import { tacticSchema, tacticStage, tacticSteps } from '../src/engine/tactic'
import { TacticBattle } from '../src/engine/tacticBattle'
import type { EncounterState } from '../src/engine/encounter'
const wolf = () => buildParty(lineupById.get('wolf-aha')!, 'as-3023-4-2', '高')
function play(c: Config) {
  const team = c.team.map(resolve)
  return run(c, team, optimize(c, team), 0, true)
}
test('绯英开场追击修正后不能续用旧成绩，其余队的凹分记录仍可恢复', () => {
  const s = startLimit(buildParty(lineupById.get('evan-mc')!, 'king-48-normal', '高'))
  assert.throws(() => limitRunner({ ...s, revision: limitRevision }), /战斗规则已更新/)
  assert.doesNotThrow(() => limitRunner(s))
  assert.notEqual(startLimit(wolf()).revision, limitRevision)
  const luna = buildParty(lineupById.get('luna-concert')!, 'as-3023-4-2', '高')
  assert.equal(startLimit(luna).revision, limitRevision)
})
test('开场为真珠充能与后续等升格分别计时，阿哈本人不会被等待条件拦截', () => {
  const c = plannedEntry(buildParty(lineupById.get('evan-mc')!, 'king-48-normal', '高'))
  const t = tacticSchema.parse(ascensionTactic(c))
  const f = { life: { alive: () => true } } as unknown as EncounterState
  const rule = new TacticBattle(t, f)
  const states = t.team.map(() => ({ energy: 0, ults: 0, gap: 0, turns: 0 }))
  const fox = t.team.indexOf('1505'),
    trail = t.team.indexOf('8009')
  const pearl = t.team.indexOf('1503'),
    aha = t.team.indexOf('1511')
  assert.deepEqual(t.firstUlt, { slot: fox, turnOf: pearl })
  assert.equal(rule.hold(fox, states, 0), true)
  assert.equal(rule.hold(fox, states, 34.98, pearl), false)
  states[fox].ults++
  assert.equal(rule.hold(fox, states, 47), true)
  assert.equal(rule.hold(trail, states, 64), true)
  assert.equal(rule.hold(fox, states, 125), true)
  assert.equal(rule.hold(aha, states, 125, trail), false)
  states[aha].ults++
  assert.equal(rule.hold(fox, states, 125), false)
  assert.equal(rule.hold(trail, states, 125), false)
  assert.ok(!tacticSchema.safeParse({ ...t, at: fox + 1 }).success)
})
test('爻光可开怪成为底本，银狼失去秘技。榜单手法与手动指定复现同一场', () => {
  const base = wolf()
  const opening = linkedEntry(base)!
  assert.equal(opening.initiator, '1502')
  assert.ok(opening.techniques.includes('1503') && !opening.techniques.includes('1506'))
  const c = setEntry(base, opening)
  assert.ok(
    !configSchema.safeParse(setEntry(base, { ...opening, techniques: [...opening.techniques, '1506'] }))
      .success,
  )
  assert.ok(!configSchema.safeParse(setEntry(base, { ...opening, initiator: '1503' })).success)
  assert.ok(!configSchema.safeParse(setEntry(base, { ...opening, initiator: '1002' })).success)
  assert.equal(plannedEntry(base).encounter?.initiator, '1506')
  const shot = play(configSchema.parse(c))
  const idx = c.team.findIndex((m) => m.id === '1502')
  const first = shot.events.find((e) => e.action === '普攻开怪')
  assert.equal(first?.slot, idx)
  assert.ok(first?.frame?.states?.[idx]?.some((t) => t.includes('美学底本')))
  const tactic = tacticSchema.parse({
    v: 1,
    team: c.team.map((m) => m.id),
    stage: tacticStage(c),
    choice: c.encounter?.challengeChoice,
    hold: [],
    at: 1,
    window: 'none',
    aim: 'auto',
    opening,
  })
  assert.equal(play({ ...base, tactic }).damage300, shot.damage300)
  assert.equal(base.encounter?.initiator, undefined)
})
test('开局覆盖遐蝶本人先攻、不开遐蝶和全关。攻击型秘技不会追加普通先攻', () => {
  const c = buildParty(lineupById.get('cast-poem')!, 'as-3023-4-1', '高')
  const all = entryOptions(c)
  assert.ok(all.some((o) => o.techniques.length === 0))
  assert.ok(
    all.some(
      (o) => o.initiator === '1415' && !o.techniques.includes('1407') && o.techniques.includes('1415'),
    ),
  )
  assert.ok(all.every((o) => configSchema.safeParse(setEntry(c, o)).success))
  assert.ok(!play(plannedEntry(c)).events.some((e) => e.action === '普攻开怪'))
  assert.ok(play(setEntry(c, linkedEntry(c)!)).events.some((e) => e.action === '普攻开怪'))
})
test('同一门槛比较接近最高分但更稳的方案，达标率不覆盖最高记录', () => {
  const s = startLimit(wolf())
  const route = (id: number, score: number, checks: number[]): LimitRoute => ({
    id,
    config: s.input,
    policy: optimize(s.input, s.input.team.map(resolve)),
    best: { score, clear: 4000 - score, damage300: 1 },
    seed: 0,
    checks,
  })
  const peak = route(1, 4000, [3950, 3920, 3980, 3910])
  const easy = route(2, 3975, [3960, 3973, 3961, 3940])
  const luck = route(3, 3965, [3965])
  s.routes = [peak, easy, luck]
  assert.equal(threshold(s), 3960)
  assert.equal(repeatable(s), easy)
  assert.equal(chances(s, peak).hits, 1)
  assert.equal(chances(s, peak).repeats, 0)
  s.goal = 3999
  assert.equal(repeatable(s), undefined)
  assert.equal(s.routes[0], peak)
  assert.ok(chances(s, peak).reached)
})
test('达标不停止，完整轮次序列化后续算结果相同，回放冻结策略、配装与种子', () => {
  const c = wolf(),
    before = structuredClone(c)
  const s = startLimit(c, 0),
    step = limitRunner(s)
  step()
  const clone = JSON.parse(JSON.stringify(s)) as LimitState
  const resume = limitRunner(clone)
  step()
  resume()
  assert.equal(s.rounds, 2)
  assert.deepEqual(JSON.parse(JSON.stringify(s.routes)), JSON.parse(JSON.stringify(clone.routes)))
  for (const r of clone.routes) {
    const cfg = configSchema.parse({ ...r.config, seed: r.seed })
    assert.deepEqual(
      cfg.team.map((m) => [m.id, m.cone, m.rank, m.eidolon]),
      c.team.map((m) => [m.id, m.cone, m.rank, m.eidolon]),
    )
    verifyLimit(r, run(cfg, cfg.team.map(resolve), r.policy, 0, true))
  }
  assert.deepEqual(c, before)
  assert.throws(() => limitRunner({ ...s, revision: 'old' }))
})

test('首次反超触发联合验证，反复换位提高优先级，安静数轮后恢复常规搜索', () => {
  const a = nextFocus(undefined, { kind: 'record', from: 1, to: 2 })!
  assert.equal(a.reversal, false)
  assert.equal(a.heat, 4)
  const b = nextFocus(a, { kind: 'record', from: 2, to: 1 })!
  assert.equal(b.reversal, true)
  assert.ok(b.heat > a.heat)
  assert.equal(nextFocus(b, { kind: 'gain', from: 1, to: 1 })?.from, 2)
  assert.equal(nextFocus(nextFocus(nextFocus(b))), undefined)
  assert.equal(nextFocus(undefined, { kind: 'gain', from: 1, to: 1 })?.heat, 1)
})

test('开局与战技策略分开试过时只补第四种组合，启用秘技和开怪者必须一起换', () => {
  const config = plannedEntry(wolf())
  const base = { config, policy: optimize(config, config.team.map(resolve)) }
  const b = { ...base, config: setEntry(config, linkedEntry(config)!) }
  const c = {
    ...base,
    config: { ...config, strategy: 'smart' as const },
    policy: { ...base.policy, reserve: 1 },
  }
  const seen = new Set([base, b, c].map(buildKey))
  const d = jointProbe(b, base, [base, c], seen, 0)!
  assert.equal(d.config.encounter?.initiator, '1502')
  assert.ok(!d.config.encounter?.techniques?.includes('1506'))
  assert.equal(d.config.strategy, 'smart')
  assert.deepEqual(d.policy, c.policy)
  assert.deepEqual(d.config.team, config.team)
  assert.equal(configSchema.safeParse(d.config).success, true)
  seen.add(buildKey(d))
  assert.equal(jointProbe(b, base, [c], seen, 1), undefined)
})

test('移动达标线后可以零补算还原旧门槛的复测排名', () => {
  const s = startLimit(wolf())
  const route: LimitRoute = {
    id: 1,
    config: s.input,
    policy: optimize(s.input, s.input.team.map(resolve)),
    best: { score: 3524, clear: 476, damage300: 1 },
    checks: [3505, 3470, 3510],
    seed: 0,
  }
  s.routes = [route]
  const line = threshold(s)
  assert.equal(line, 3489)
  assert.equal(repeatable(s), route)
  s.routes.unshift({ ...route, id: 2, best: { score: 3574, clear: 426, damage300: 2 }, checks: [3450] })
  assert.equal(threshold(s), 3539)
  assert.equal(repeatable(s), undefined)
  assert.equal(repeatable(s, undefined, line), route)
  assert.equal(s.tests, 0)
})

test('竞争路线用同一批独立样本复核，暂停恢复保留调度，候选池有界', () => {
  const s = startLimit(wolf())
  const step = limitRunner(s)
  step()
  const [a, b] = s.routes
  const sizes = [a.checks.length, b.checks.length]
  s.focus = { kind: 'repeat', heat: 4, from: a.id, to: b.id, reversal: false }
  const resume = JSON.parse(JSON.stringify(s)) as LimitState
  const again = limitRunner(resume)
  step()
  again()
  assert.equal(a.checks.length, sizes[0] + 1)
  assert.equal(b.checks.length, sizes[1] + 1)
  for (let i = 0; i < 3; i++) {
    step()
    again()
  }
  assert.ok(s.routes.length <= 10)
  assert.equal(s.tests, resume.tests)
  assert.deepEqual(s.focus, resume.focus)
  assert.deepEqual(JSON.parse(JSON.stringify(s.routes)), JSON.parse(JSON.stringify(resume.routes)))
})

test('回到旧开怪方式时，即使装备不同也识别反转。复测和纪录互不触发', () => {
  const config = plannedEntry(wolf())
  const a = { id: 1, config, policy: optimize(config, config.team.map(resolve)) }
  const b = { ...a, id: 2, config: setEntry(config, linkedEntry(config)!) }
  const gear = orderGear(config.team[0], 1)
  assert.ok(gear)
  const c = { ...a, id: 3, config: { ...config, team: [gear.member, ...config.team.slice(1)] } }
  const routes = [a, b, c]
  const last = nextFocus(undefined, { from: 1, to: 2, kind: 'record' })
  assert.equal(nextFocus(last, { from: 2, to: 3, kind: 'record' }, routes)?.reversal, true)
  assert.equal(nextFocus(last, { from: 2, to: 3, kind: 'repeat' }, routes)?.reversal, false)
})

test('一次求解只复用相同主属性、权重和投入的期望，容量受限', () => {
  let calls = 0
  const solve = limitRelics(() => ({ values: [++calls], spend: [] }))
  const budget = { total: 400, resin: 2, dice: 0, keys: 0 }
  const base = () => solve(['crit', 'spd', 'bonus', 'err'], { spd: 10 }, budget)
  assert.equal(base().values[0], 1)
  assert.equal(base().values[0], 1)
  assert.equal(solve(['cd', 'spd', 'bonus', 'err'], { spd: 10 }, budget).values[0], 2)
  assert.equal(solve(['crit', 'spd', 'bonus', 'err'], { spd: 9 }, budget).values[0], 3)
  assert.equal(
    solve(['crit', 'spd', 'bonus', 'err'], { spd: 10 }, { ...budget, total: 800 }).values[0],
    4,
  )
  for (let i = 0; i < 64; i++)
    solve(['crit', 'spd', 'bonus', 'err'], { spd: 10 }, { ...budget, total: 900 + i })
  assert.ok(base().values[0] > 4)
})

test('绯英储能随实际升格生效，保留第三次连大到自然回合，超过等待时限放行', () => {
  const c = plannedEntry(buildParty(lineupById.get('evan-mc')!, 'king-48-normal', '高'))
  const t = tacticSchema.parse(ascensionTactic(c))
  const f = { life: { alive: () => true } } as unknown as EncounterState
  const rule = new TacticBattle(t, f)
  const s = t.team.map(() => ({ energy: 0, ults: 0, gap: 0, turns: 0 }))
  const fox = t.team.indexOf('1505'),
    trail = t.team.indexOf('8009')
  const u = { id: '1505', cap: 480 }
  const upgraded = [{ id: '1511', eidolon: 2 }]
  assert.equal(resourceLimit(u, false, upgraded), 480)
  assert.equal(resourceLimit(u, true), 540)
  assert.equal(resourceLimit(u, true, upgraded), 720)
  assert.ok(t.relay)
  assert.ok(!tacticSchema.safeParse({ ...t, firstUlt: undefined }).success)
  s[t.at - 1].ults = 1
  s[fox].ults = 1
  assert.equal(rule.hold(fox, s, 120, trail), false)
  s[fox].ults++
  assert.equal(rule.hold(fox, s, 120), true)
  s[trail].turns++
  assert.equal(rule.hold(fox, s, 120), false)
  s[fox].ults++
  assert.equal(rule.hold(fox, s, 120), true)
  assert.equal(rule.hold(fox, s, 123, fox), false)
  assert.equal(rule.hold(fox, s, 165), false)
  const after = tacticSchema.parse({ ...t, relay: { ...t.relay, afterAction: true } })
  assert.ok(!tacticSchema.safeParse({ ...after, relay: { ...after.relay, saveNext: false } }).success)
  const late = new TacticBattle(after, f)
  assert.equal(late.hold(fox, s, 120), true)
  assert.equal(late.hold(fox, s, 123, fox), true)
  s[fox].turns++
  assert.equal(late.hold(fox, s, 123), false)
  const timeout = new TacticBattle(after, f)
  assert.equal(timeout.hold(fox, s, 120), true)
  assert.equal(timeout.hold(fox, s, 165), false)
})

test('手动轮盘限定本期王棋，保留单独指定的停枪策略', () => {
  const cfg = stageSetup(defaultConfig(), 'king-48-normal', 'chortle')
  const tactic = tacticSchema.parse({
    v: 1,
    stage: 'king-48-normal',
    choice: 'chortle',
    team: cfg.team.map((m) => m.id),
    aim: 'auto',
    window: 'none',
    at: 1,
    hold: [],
    firstShots: 4,
  })
  assert.match(tacticSteps(tactic, [])[0], /4 枪/)
  assert.ok(!tacticSchema.safeParse({ ...tactic, stage: 'peak-12-1' }).success)
  assert.ok(!tacticSchema.safeParse({ ...tactic, firstShots: 6 }).success)
  const base = { config: cfg, policy: optimize(cfg, cfg.team.map(resolve)) }
  const b = importedBuild(base, { ...cfg, tactic })
  assert.equal(b?.config.tactic?.firstShots, 4)
  assert.notEqual(buildKey(base), buildKey(b!))
})

function kingRelayCase() {
  const c = stageSetup(
    {
      ...defaultConfig(),
      encounter: defaultEncounter(),
      seed: 3056110309,
      strategy: 'auto',
      team: ['1505', '1503', '8009', '1511'].map((id, i) => ({
        ...template(id),
        mode: 'gear' as const,
        eidolon: [1, 0, 6, 0][i],
        cone: i ? '21064' : '21065',
        rank: 5,
        set1: ['129', '133', '130', '133'][i],
        set2: ['129', '133', '130', '133'][i],
        planar: ['325', '308', '310', '310'][i],
        spd: [7.5, 77.409, 42.6434, 71.487][i],
        err: i === 3 ? 0 : 19.4394,
        hp: 770,
        atk: 400,
        def: 30,
        crit: 30,
        cd: 100,
        bonus: 0,
      })),
    },
    'king-48-normal',
    'chortle',
  )
  Object.assign(c.encounter!, {
    initiator: '1505',
    techniques: ['1503', '8009', '1511', '1505'],
    rules: { kingFirstGrab: true, ahaRefill: true },
  })
  return c
}

test('普通王棋第二阶段，真珠欢愉技补满、底本插队与额外回合后的升格联动', () => {
  const c = kingRelayCase()
  c.seed = 3056170028
  c.team.forEach((u, i) =>
    Object.assign(u, {
      spd: [7.5, 77.759, 43.032, 71.532][i],
      atk: [403.605, 377.389, 409.956, 352.8][i],
      hp: [819.911, 754.702, 705.6, 972.327][i],
      def: [19.052, 83.7, 38.104, 133.36][i],
      crit: [26.568, 2.582, 47.952, 70.632][i],
      cd: [221.616, 5.168, 150.336, 58.968][i],
      atkPct: [103.68, 5.818, 85.968, 0][i],
      defPct: [0, 107.99, 0, 54][i],
      hpPct: [0, 11.95, 0, 43.2][i],
      err: i === 3 ? 0 : 19.4394015,
      res: i === 1 ? 9.916 : 0,
      heal: i === 1 ? 34.56 : 0,
    }),
  )
  const t = ascensionTactic(c, 1)!
  c.tactic = tacticSchema.parse({ ...t, firstShots: 4, relay: { ...t.relay, controlFeast: true } })
  const team = c.team.map(resolve)
  const policy = optimize(c, team)
  const replay = run(c, team, policy, 0, true)
  const acts = replay.events.filter((e) => e.action !== '附加伤害')
  const first = acts.findIndex((e) => e.slot === 1 && e.action === '终结技')
  const early = acts.slice(first - 1, first + 10)
  const award = (e: (typeof acts)[number]) =>
    Math.floor(e.frame!.elation!.actors.find((a) => a.slot === 0)!.award)
  assert.deepEqual(
    early.map((e) => e.action.split(' · ').at(-1)),
    [
      '终结技',
      '终结技',
      '普攻',
      '强化普攻',
      '战技',
      '追加攻击',
      '战技',
      '追击',
      '欢愉技',
      '命运手偶演出',
      '召唤入场',
    ],
  )
  assert.deepEqual(early.slice(0, 10).map(award), [402, 412, 427, 434, 437, 437, 450, 462, 483, 494])
  const show = acts.filter((e) => Math.ceil(300 - e.av) === 237)
  assert.equal(award(show.find((e) => e.slot === 1)!), 494)
  assert.equal(award(show.find((e) => e.slot === 0)!), 515)
  assert.equal(award(show.at(-1)!), 589)
  assert.ok(
    replay.timeline.some(
      (x) =>
        Math.ceil(300 - x.av) === 237 &&
        x.stages.some((v) => v.label === '绯英欢愉技' && /500.*515/.test(v.note)),
    ),
  )
  assert.equal(
    acts.find((e) => Math.ceil(300 - e.av) === 149)!.frame!.elation!.actors.find((a) => a.slot === 2)!
      .award,
    59,
  )
  const sequence = acts.filter((e) => Math.ceil(300 - e.av) === 175)
  const notes = replay.timeline.filter((x) => Math.ceil(300 - x.av) === 175).flatMap((x) => x.stages)
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 7, 8, 9, 10].map((i) => award(sequence[i])),
    [650, 656, 656, 656, 666, 666, 738, 732, 743, 749],
  )
  assert.ok(notes.some((s) => s.label === '美学底本' && s.note.includes('绯英当前好活 702')))
  assert.ok(notes.some((s) => s.label === '底本回合结束' && s.note.includes('绯英当前好活 711')))
  assert.ok(notes.some((s) => s.label === '绯英欢愉技' && /717.*732/.test(s.note)))
  // 时刻开始的 61 + 10 用于四人计伤。欢愉主命中产生的 3 点只进入结算。
  assert.equal(sequence[10].frame!.elation!.punch, 61)
  assert.deepEqual(
    sequence.slice(11, 15).map((e) => e.frame!.elation!.spent),
    [71, 71, 71, 71],
  )
  assert.equal(sequence[14].frame!.elation!.punch, 74)
  // 大招 B 前后，欢愉主回合结束，绯英欢愉技前后，时刻转化后和追击后。
  for (const [index, percent] of [
    [9, 57],
    [10, 59],
    [11, 67],
    [12, 67],
    [13, 77],
    [14, 77],
    [15, 69],
    [16, 74],
  ]) {
    assert.ok(sequence[index].frame!.states![0].includes('狐狸老师充能 ' + percent + '%'))
  }
  assert.ok(notes.some((s) => s.label === '绯英欢愉技' && s.note.includes('狐狸老师充能 69% → 77%')))
  assert.equal(sequence[16].action, '狐狸老师 · 追击')
  assert.match(sequence[15].reason, /消耗 74 · 好活当赏 \+74/)
  const at = acts.filter((e) => Math.ceil(300 - e.av) === 111)
  assert.deepEqual(
    at.map((e) => String(e.slot) + e.action.split(' · ').at(-1)),
    [
      '1欢愉技',
      '2欢愉技',
      '0欢愉技',
      '3欢愉技',
      '4阿哈结算',
      '0追击',
      '0终结技',
      '0欢愉技',
      '2战技',
      '1终结技',
      '2终结技',
      '2普攻',
      '2升格联动',
      '3欢愉技',
    ],
  )
  const before = acts[acts.indexOf(at[0]) - 1]
  assert.ok(Math.abs(before.energyTeam![1] - 177.10758105) < 0.0001)
  assert.equal(at[0].energyTeam![1], 180)
  assert.ok(at[7].av < at[8].av)
  assert.match(at[9].target, /开拓者/)
  assert.match(at[10].target, /星神/)
  const basic = acts.find((e) => Math.ceil(300 - e.av) === 96 && e.slot === 0)!
  assert.equal(basic.action, '普攻')
  assert.deepEqual(
    [at[10], at[11], at[13], basic].map((e) => e.energyTeam![3]),
    [7, 8, 9, 10],
  )
  assert.deepEqual(
    [at[10], at[11], at[13], basic].map((e) => e.frame!.elation!.punch),
    [17, 80, 29, 29],
  )
  const finish = acts.find((e) => Math.ceil(300 - e.av) === 91)!
  assert.equal(finish.slot, 1)
  assert.match(finish.action, /强化普攻/)
  const mask = acts[acts.indexOf(basic) + 1]
  assert.equal(mask.action, '神的餐前甜点')
  assert.ok(basic.av < mask.av && mask.av < finish.av)
  const start = replay.events.indexOf(finish)
  const end = replay.events.indexOf(acts[acts.indexOf(finish) + 1])
  assert.ok(mask.frame!.enemies![0].hp < 300000)
  assert.ok(replay.events[end - 1].frame!.enemies![0].hp > 20000000 && end > start)
  // 只去掉翁瓦克的回能，保留开场提前。第二次换底本就已经差一点。
  team[1].err -= 5
  const alt = run(c, team, policy, 0, true).events.filter(
    (e) => Math.ceil(300 - e.av) === 175 && e.action !== '附加伤害',
  )
  assert.ok(Math.abs(alt[3].energyTeam![1] - 179.579551125) < 0.0001)
  assert.notEqual(alt[4].slot, 1)
})

function kingVideoCase(seed: number) {
  const c = kingRelayCase()
  c.seed = seed
  // 录像战前面板。未展示的速度小数和绯英物伤球按本次校准对照取值。
  const panel = [
    { hp: 2808, atk: 2187, def: 981, crit: 70.5, cd: 274.6 },
    { hp: 2826, atk: 1381, def: 2391, crit: 7.9, cd: 68.1 },
    { hp: 3111, atk: 2225, def: 1027, crit: 74.6, cd: 172.8 },
    { hp: 2829, atk: 1548, def: 1032, crit: 85, cd: 139.1 },
  ]
  c.team.forEach((u, i) => {
    Object.assign(u, {
      spd: [7.5, 77.758990698, 43.032, 71.56][i],
      err: i === 3 ? 0 : 19.4394015,
      bonus: i === 0 ? 38.8803015 : 0,
      hp: 0,
      atk: 0,
      def: 0,
      crit: 0,
      cd: 0,
    })
    if (i === 1)
      Object.assign(u, { res: 9.916241674, heal: 34.5606, ehr: 4.633822269, break: 6.957599576 })
    const base = resolve(u)
    for (const key of ['hp', 'atk', 'def', 'crit', 'cd'] as const)
      u[key] = Math.max(0, panel[i][key] - base[key])
  })
  return c
}

test('普通王棋 · 二阶段本体的伤害倍率对照与实际击破独立，饕噬前后均可核对三目标读数', () => {
  const c = kingVideoCase(3127003278)
  // 录像没有展示绯英击破特攻。单独试一条高档副词条，不能写入角色默认面板。
  c.team[0].break = 6.48
  const t = ascensionTactic(c, 1)!
  c.tactic = tacticSchema.parse({
    ...t,
    firstShots: 4,
    relay: { ...t.relay, afterAction: true, controlFeast: true, finishOnTrail: true },
  })
  const prior = play(c)
  c.encounter!.rules = { ...c.encounter!.rules, kingSecondBody: true }
  const r = play(c)
  const team = c.team.map(resolve)
  assert.deepEqual(run(c, team, optimize(c, team), 0, false).combat, r.combat)
  const beforeTransition = (v: typeof r) =>
    v.events.slice(
      0,
      v.events.findIndex((e) => e.action === '首领转阶段'),
    )
  assert.deepEqual(beforeTransition(r), beforeTransition(prior))
  const at = (v: typeof r, n: number) => v.events.filter((e) => Math.ceil(300 - e.av) === n)
  const joy = (v: typeof r, n: number) =>
    at(v, n)
      .filter((e) => e.action === '绯英 · 欢愉技')
      .at(-1)!
  const segment = (e: (typeof r.events)[number], j: number) => e.segments!.find((s) => s.target === j)!
  const video = (value: number, observed: number) => assert.ok(Math.abs(value / observed - 1) < 0.0002)
  const strike = at(r, 175).find((e) => e.action === '绯英 · 欢愉技')!
  // 物理击破保留 10% 无视防御、40% 穿透、22% 易伤，排除魔法少女和三份菇菇。
  const physical = 3767.5533 * 8.5 * 2 * 1.0648 * (100 / 208) * 1.4 * 1.22 * 0.9
  assert.ok(Math.abs(segment(strike, 1).breakDamage - physical) < 1e-5)
  for (const j of [2, 3]) video(segment(strike, j).damage, 348722)
  video(strike.damage, 1114006)
  const old = joy(prior, 111)
  const first = joy(r, 111)
  for (const j of [2, 3]) assert.equal(segment(first, j).damage, segment(old, j).damage)
  assert.ok(Math.abs(segment(first, 1).damage * 0.9 - segment(old, 1).damage) < 1e-6)
  for (const [tick, hand, body, total] of [
    [111, 164722, 219629, 549074],
    [91, 220715, 264858, 706290],
  ]) {
    const e = joy(r, tick)
    assert.equal(e.frame!.enemies![0].broken, false)
    assert.equal(e.frame!.enemies![1].broken, tick === 91)
    assert.equal(e.frame!.enemies![2].broken, tick === 91)
    const bodyHit = segment(e, 1)
    assert.ok(bodyHit.before != null && bodyHit.after != null)
    assert.equal(bodyHit.before - bodyHit.after, 20)
    video(bodyHit.damage, body)
    for (const j of [2, 3]) video(segment(e, j).damage, hand)
    video(e.damage, total)
  }
  const ult = at(r, 91).find((e) => e.slot === 3 && e.action === '终结技')!
  video(ult.damage, 1587663)
  video(ult.segments!.at(-1)!.damage, 112334)
  assert.ok(at(r, 66).some((e) => e.action === '首领转阶段' && e.frame?.phase === 3))
})

function kingThirdVideoCase() {
  const c = kingVideoCase(306788598)
  // 战前面板只显示 176。按 176.30 试算，6 轴入场同时保留早期录像的整数倒计时。
  c.team[3].spd = 71.66
  c.team[0].break = 6.48
  c.encounter!.rules = {
    ...c.encounter!.rules,
    kingSecondBody: true,
    kingThirdBody: true,
    kingThirdBreak: true,
    kingThirdMarks: true,
    kingThirdCredit: true,
    // 这一轮校准早于计伤精度、受击时机修正，保留当时的基线。
    liveShowPunch: false,
    integerJoyAward: false,
    foxFollowStart: false,
    pearlPerHit: false,
    kingThirdGate: true,
    joySkillStart: true,
  }
  return c
}

test('普通王棋 · 欢愉主跨阶段出手，二次利用底本反超，真珠补能使绯英在倒计时 4 完成 0T', () => {
  const c = kingThirdVideoCase()
  const state = startLimit(c)
  assert.equal(state.input.tactic, undefined)
  limitRunner(state)()
  const route = state.routes.find((r) => r.config.tactic?.relay?.thirdRelay)!
  assert.ok(route)
  const cfg = { ...route.config, seed: route.seed }
  const team = cfg.team.map(resolve)
  const r = run(cfg, team, route.policy, 0, true)
  verifyLimit(route, r)
  assert.deepEqual(run(cfg, team, route.policy, 0, false).combat, r.combat)
  const start = r.events.findIndex((e) => e.action === '首领转阶段' && e.frame?.phase === 3)
  assert.ok(start > 0)
  const all = r.events.slice(start).filter((e) => Math.ceil(300 - e.av) === 66)
  const main = all.filter((e) => e.action !== '附加伤害')
  assert.deepEqual(
    main.map((e) => e.slot),
    [4, 4, 2, 4, 1, 2, 2, 2, 3, 0, 4],
  )
  assert.equal(r.timeline.filter((x) => x.av === main[0].av && x.owner === '开拓者·欢愉').length, 1)
  assert.deepEqual(
    main[0]
      .frame!.elation!.actors.slice()
      .sort((a, b) => a.slot - b.slot)
      .map((a) => Math.floor(a.award)),
    [468, 36, 87, 34],
  )
  assert.ok(main[0].frame!.states![0].includes('狐狸老师充能 27%'))
  assert.deepEqual(
    [1, 2, 3, 8, 10].map((j) => main[j].frame!.enemies![0].status?.find((x) => x.startsWith('疯狂 '))),
    [
      '疯狂 50 · 笑点 49',
      '疯狂 50 · 笑点 52',
      '疯狂 90 · 笑点 52',
      '疯狂 90 · 笑点 69',
      '疯狂 140 · 笑点 69',
    ],
  )
  assert.ok(main[2].energyTeam[1] > 177 && main[2].energyTeam[1] < 178)
  assert.equal(main[3].energyTeam[1], 180)
  assert.equal(main[4].target, '开拓者·欢愉')
  assert.equal(main[5].energyTeam[2], 160)
  assert.equal(main[6].target, '星神★阿哈')
  assert.equal(main[8].energyTeam[3], 4)
  assert.equal(main[8].sp, 4)
  const video = (v: number, actual: number) => assert.ok(Math.abs(v / actual - 1) < 0.0005)
  for (const [i, value] of [
    [2, 3797],
    [3, 93853],
    [6, 4233],
    [7, 102827],
  ])
    video(all[i].damage, value)
  for (const [i, value] of [
    [7, 2112533],
    [8, 502436],
    [9, 4212993],
  ]) {
    const sum = all
      .slice(all.indexOf(main[i]), all.indexOf(main[i + 1]))
      .reduce((d, e) => d + e.damage, 0)
    video(sum, value)
  }
  const next = r.events[start + all.length]
  assert.equal(Math.ceil(300 - next.av), 62)
  assert.equal(next.slot, 3)
  assert.equal(
    Math.floor((main[10].frame!.enemies![0].hp / main[10].frame!.enemies![0].maxHP) * 100),
    78,
  )
  const at = (axis: number) => r.events.filter((e) => Math.ceil(300 - e.av) === axis)
  const pearl = at(62).find((e) => e.slot === 1)!
  assert.match(pearl.action, /强化普攻/)
  assert.ok(pearl.av > next.av)
  const point = at(61)
  const acts = point.filter((e) => e.action !== '附加伤害')
  assert.equal(acts[0].frame!.elation!.spent, 79)
  assert.deepEqual(
    acts.slice(5).map((e) => [e.slot, e.action]),
    [
      [0, '狐狸老师 · 追击'],
      [0, '狐狸老师 · 追击'],
      [4, '王棋支援'],
      [0, '终结技'],
      [0, '绯英 · 欢愉技'],
      [0, '绯英 · 欢愉技'],
      [3, '终结技'],
      [0, '战技'],
      [0, '终结技'],
      [2, '战技'],
    ],
  )
  assert.ok(acts.every((e) => e.av === acts[0].av))
  assert.deepEqual(
    [7, 8, 12, 14].map((j) => acts[j].frame!.elation!.punch),
    [86, 152, 162, 165],
  )
  assert.equal(acts[7].energyTeam[3], 7)
  video(acts[7].damage, 2430016)
  video(acts[9].damage, 659493)
  assert.equal(acts[9].damage, acts[10].damage)
  video(acts[11].damage, 1010587)
  assert.equal(acts[12].frame!.enemies![0].broken, false)
  assert.ok(acts[13].segments!.some((s) => s.breakDamage > 0))
  const last = point.at(-1)!
  assert.equal(last.energyTeam[3], 1)
  assert.equal(last.sp, 3)
  const boss = last.frame!.enemies![0]
  assert.ok(boss.status?.includes('疯狂 140 · 笑点 165'))
  assert.equal(Math.floor((boss.hp / boss.maxHP) * 100), 56)
  const entry = r.events[r.events.indexOf(last) + 1]
  assert.equal(Math.ceil(300 - entry.av), 34)
  assert.equal(entry.slot, 3)
  assert.equal(entry.target, '绯英')
  video(
    point.slice(point.indexOf(acts[13]), point.indexOf(acts[14])).reduce((n, e) => n + e.damage, 0),
    3089599,
  )
  video(
    at(34).reduce((n, e) => n + e.damage, 0),
    285513,
  )
  const copied = at(33)
  assert.match(copied[0].action, /强化普攻/)
  video(
    copied.reduce((n, e) => n + e.damage, 0),
    144884,
  )
  assert.equal(copied.at(-1)!.frame!.enemies![0].toughness, 0)
  const [bleed, attack] = at(18)
  assert.match(bleed.reason, /裂伤/)
  assert.equal(Math.floor(bleed.damage), 48001)
  const recovered = bleed.frame!.enemies![0]
  assert.equal(recovered.broken, false)
  assert.equal(recovered.toughness, recovered.maxToughness)
  assert.equal(recovered.maxToughness, 320)
  assert.ok(recovered.status?.includes('疯狂 140 · 笑点 165'))
  assert.ok(recovered.hp / recovered.maxHP > 0.55 && recovered.hp / recovered.maxHP < 0.56)
  assert.equal(bleed.sp, 4)
  assert.equal(bleed.energyTeam[3], 3)
  assert.ok(bleed.energyTeam[1] > 177 && bleed.energyTeam[1] < 178)
  assert.ok(bleed.frame!.states![0].includes('狐狸老师充能 73%'))
  assert.equal(Math.floor(bleed.frame!.elation!.actors.find((a) => a.slot === 0)!.award), 612)
  assert.equal(attack.action, '乐园坠落的嗤笑')
  assert.equal(attack.energyTeam[1], 180)
  assert.ok(attack.frame!.enemies![0].status?.includes('疯狂 180 · 笑点 165'))
  // 临时笑点两次反超，退出额外回合都被撤销。真实的我方拉条分别在开局、首次支援和第二次自然时刻。
  const seq = r.timeline.filter((x) => x.av >= main[0].av && x.av <= at(10)[0].av)
  const leads = (n: number) =>
    seq
      .filter((x) => Math.ceil(300 - x.av) === n)
      .flatMap((x) => x.stages.filter((s) => s.label === '衡量欢笑的准绳').map((s) => s.note))
  for (const n of [66, 18]) {
    const enemy = leads(n).filter((s) => s.includes('本体提前'))
    assert.equal(enemy.length, 2)
    assert.ok(enemy.every((s) => s.includes('50%')))
  }
  assert.ok(!leads(18).some((s) => s.includes('全队提前')))
  const grouped = (axis: number) => {
    const actions: { e: typeof entry; damage: number }[] = []
    for (const e of at(axis)) {
      if (e.action === '附加伤害') actions.at(-1)!.damage += e.damage
      else actions.push({ e, damage: e.damage })
    }
    return actions
  }
  const late = grouped(18)
  assert.deepEqual(
    late.map(({ e }) => e.action),
    [
      '持续伤害',
      '乐园坠落的嗤笑',
      '终结技',
      '战技',
      '狐狸老师 · 追击',
      '绯英 · 欢愉技',
      '为死而生的啼哭',
      '持续伤害',
      '谵妄痴愚，寰宇笑剧',
    ],
  )
  assert.equal(late[2].e.target, '开拓者·欢愉')
  assert.equal(late[3].e.slot, 2)
  video(late[3].damage, 118216)
  assert.ok(Math.abs(late[4].damage / 227593 - 1) < 0.004)
  video(late[5].damage, 619604)
  assert.ok(late[4].e.frame!.enemies![0].hp > recovered.maxHP * 0.55)
  assert.ok(late[5].e.frame!.enemies![0].hp < recovered.maxHP * 0.55)
  assert.ok(late[6].e.frame!.enemies![0].status?.includes('疯狂 230 · 笑点 174'))
  assert.ok(late[8].e.frame!.enemies![0].status?.includes('疯狂 250 · 笑点 174'))
  assert.equal(late[8].e.sp, 3)
  const mid = grouped(16)
  assert.deepEqual(
    mid.map(({ e }) => [e.slot, e.action]),
    [
      [2, '战技'],
      [4, '王棋支援'],
      [0, '终结技'],
    ],
  )
  assert.equal(mid[0].e.energyTeam[2], 160)
  assert.equal(mid[0].e.frame!.elation!.punch, 177)
  assert.equal(mid[2].e.frame!.elation!.punch, 243)
  for (const [i, n] of [83242, 2430016, 3724436].entries()) video(mid[i].damage, n)
  const show = grouped(10)
  assert.equal(show[0].e.frame!.elation!.spent, 253)
  assert.equal(show[0].e.sp, 2)
  assert.equal(show[0].e.energyTeam[3], 3)
  assert.equal(show[4].e.action, '阿哈结算')
  assert.equal(show[4].e.energyTeam[3], 4)
  assert.ok(Math.abs(show.slice(0, 4).reduce((n, a) => n + a.damage, 0) / 2501954 - 1) < 0.002)
  for (const row of show.slice(5, 7)) {
    assert.equal(row.e.action, '狐狸老师 · 追击')
    video(row.damage, 286960)
    assert.equal(row.e.frame!.elation!.punch, 260)
  }
  const stages = seq.find((x) => x.av === show[0].e.av && x.owner === '阿哈时刻')!.stages
  const pulled = stages.findIndex(
    (s) => s.note.includes('全队提前') && s.note.includes('260 / 疯狂 250'),
  )
  assert.ok(pulled > 0)
  assert.equal(stages.slice(0, pulled).filter((s) => s.note.includes('狐狸老师 · 追击')).length, 2)
  // 两次追击新排入的欢愉技排在第一发大招之后。自然出手后才放第二发。
  assert.deepEqual(
    show.slice(7).map(({ e }) => [e.slot, e.action]),
    [
      [0, '终结技'],
      [0, '绯英 · 欢愉技'],
      [0, '绯英 · 欢愉技'],
      [0, '战技'],
      [0, '终结技'],
    ],
  )
  for (const [i, n] of [5585498, 810971, 810971, 223788, 3477743].entries())
    video(show[7 + i].damage, n)
  const secondUlt = show[11].e
  assert.deepEqual(
    secondUlt.segments!.map((s) => s.after),
    [25, 20, 15, 10, 5, 0, 0, 0, 0, 0],
  )
  assert.equal(secondUlt.energyTeam[3], 6)
  // 前五段主伤削韧后尚未击破，第六段起附伤不再受 0.9 影响。
  const bonus = at(10).slice(at(10).indexOf(secondUlt) + 1)
  assert.equal(bonus.length, 10)
  assert.ok(Math.abs(bonus[4].damage / bonus[5].damage - 0.9) < 1e-8)
  const link = grouped(6)
  assert.deepEqual(
    link.map(({ e }) => [e.slot, e.action]),
    [
      [3, '战技'],
      [3, '令使 · 追加攻击'],
      [2, '终结技'],
      [2, '欢愉开拓者 · 欢愉技 · 升格联动'],
      [4, '为死而生的啼哭'],
      [3, '星神★阿哈 · 欢愉技'],
      [4, '王棋支援'],
      [3, '终结技'],
      [0, '狐狸老师 · 追击'],
      [0, '绯英 · 欢愉技'],
    ],
  )
  assert.equal(link[0].e.target, '绯英')
  assert.equal(link[2].e.target, '星神★阿哈')
  assert.deepEqual(
    [1, 3, 6, 7].map((i) => link[i].e.frame!.elation!.punch),
    [270, 278, 278, 344],
  )
  assert.deepEqual(
    [3, 4, 5].map((i) => link[i].e.frame!.enemies![0].toughness),
    [0, 320, 310],
  )
  assert.ok(link[4].e.frame!.enemies![0].status?.includes('疯狂 350 · 笑点 278'))
  assert.deepEqual(
    [3, 5, 7].map((i) => link[i].e.energyTeam[3]),
    [7, 8, 0],
  )
  for (const [i, n] of [
    [1, 424109],
    [3, 3201886],
    [5, 738737],
    [6, 2430016],
    [7, 2005140],
    [9, 986964],
  ])
    video(link[i].damage, n)
  assert.ok(Math.abs(link[8].damage / 305074 - 1) < 0.002)
  const end = grouped(4)
  assert.deepEqual(
    end.map(({ e }) => [e.slot, e.action]),
    [
      [1, '战技'],
      [0, '终结技'],
    ],
  )
  assert.ok(link[9].e.energyTeam[0] < 240)
  assert.ok(end[0].e.energyTeam[0] > 243 && end[0].e.energyTeam[0] < 244)
  assert.equal(end[0].e.energyTeam[3], 1)
  assert.equal(end[0].e.sp, 1)
  assert.equal(end[0].e.frame!.elation!.punch, 344)
  assert.ok(end[0].e.frame!.states![0].includes('狐狸老师充能 21%'))
  assert.ok(Math.abs(end[1].damage - end[0].e.frame!.enemies![0].hp) < 1e-5)
  assert.equal(r.combat!.bossAtZero!.remaining, 0)
  assert.ok(r.combat!.clearAV! >= 296 && r.combat!.clearAV! < 297)
  const baseline = structuredClone(cfg)
  delete baseline.encounter!.rules!.kingThirdBreak
  const unadjusted = run(baseline, team, route.policy, 0, true).events
  const tick = unadjusted.find((e) => e.av === bleed.av && e.action === bleed.action)!
  assert.ok(Math.abs(tick.damage / bleed.damage - 1.33) < 1e-6)
  assert.equal(tick.frame!.enemies![0].toughness, recovered.maxToughness)
  // 同一手法的另一组真实随机结果。首轮仍中三枪，第二轮少中一枪时，群攻仍能补满。
  const twoShots = play({ ...cfg, seed: 2390530719 })
  const duels = twoShots.events.filter((e) => e.action === '命运，轮盘豪赌')
  assert.deepEqual(
    duels.slice(0, 2).map((e) => [e.target, e.frame!.victims![0].energy]),
    [
      ['真珠', 15],
      ['真珠', 10],
    ],
  )
  const second = twoShots.events.filter((e) => Math.ceil(300 - e.av) === 77 && e.damage > 0)
  assert.deepEqual(
    second.map((e) => Math.floor(e.damage)),
    [1034049, 646280],
  )
  const entry3 = twoShots.events.find((e) => e.action === '首领转阶段' && e.frame?.phase === 3)!
  assert.equal(Math.ceil(300 - entry3.av), 66)
  assert.ok(Math.abs(entry3.energyTeam[1] - 170.885610975) < 1e-5)
  assert.equal(twoShots.events.find((e) => e.action === '乐园坠落的嗤笑')!.energyTeam[1], 180)
  const star = twoShots.events.find((e) => Math.ceil(300 - e.av) === 34)!
  assert.equal(star.slot, 3)
  assert.equal(star.frame!.elation!.punch, 165)
  assert.ok(twoShots.combat!.clearAV! >= 296 && twoShots.combat!.clearAV! < 297)
  assert.equal(twoShots.combat!.bossAtZero!.remaining, 0)
  const alt = structuredClone(cfg)
  alt.encounter!.rules!.kingThirdCredit = false
  const regular = run(alt, team, route.policy, 0, true)
  assert.equal(
    regular.events.some((e) => e.av === main[0].av && e.action === '为死而生的啼哭'),
    false,
  )
})

test('普通王棋 · 满能暂存、真珠触发饕噬，绯英在欢愉主出手前结束二阶段', () => {
  const c = kingVideoCase(113036184)
  // 固定受击与弹射样本，手法由求解器从空白配置生成。
  const s = startLimit(c)
  assert.equal(s.input.tactic, undefined)
  limitRunner(s)()
  const route = s.routes.find((r) => r.config.tactic?.relay?.afterAction)
  assert.ok(route)
  assert.equal(route.config.tactic?.firstShots, 4)
  assert.ok(route.config.tactic?.relay?.controlFeast)
  assert.ok(route.config.tactic?.relay?.finishOnTrail)
  const cfg = { ...route.config, seed: route.seed }
  const team = cfg.team.map(resolve)
  const r = run(cfg, team, route.policy, 0, true)
  verifyLimit(route, r)
  assert.deepEqual(run(cfg, team, route.policy, 0, false).combat, r.combat)
  const acts = r.events.filter((e) => e.action !== '附加伤害')
  const at = (n: number) => acts.filter((e) => Math.ceil(300 - e.av) === n)
  const closing = at(172)
  assert.deepEqual(
    closing.filter((e) => e.slot === 0).map((e) => e.action),
    ['战技', '狐狸老师 · 追击', '绯英 · 欢愉技', '终结技'],
  )
  assert.ok(closing[0].energyTeam[0] > 480)
  const award = (e: (typeof acts)[number]) => e.frame!.elation!.actors.find((a) => a.slot === 0)!.award
  const fox = at(175).at(-2)!
  assert.equal(Math.floor(award(fox)), 982)
  assert.ok(fox.frame!.states![0].includes('狐狸老师充能 74%'))
  for (const e of closing.slice(0, 3)) assert.ok(e.frame!.states![0].includes('狐狸老师充能 0%'))
  assert.ok(
    r.timeline.some(
      (x) =>
        Math.ceil(300 - x.av) === 172 &&
        x.stages.some((s) => s.label === '绯英储能' && /2%.*37.06.*17%/.test(s.note)),
    ),
  )
  const phase = closing.find((e) => e.action === '首领转阶段')!
  assert.equal(Math.floor(award(phase)), 471)
  assert.ok(phase.frame!.states![0].includes('狐狸老师充能 17%'))
  assert.ok(Math.abs(award(closing[3]) - award(phase) - award(at(237).at(-1)!)) < 1e-5)
  assert.equal(closing.find((e) => e.action === '命运，轮盘豪赌')!.target, '真珠')
  const first = at(149)[0]
  assert.equal(Math.floor(award(first)), 476)
  assert.ok(first.frame!.states![0].includes('狐狸老师充能 20%'))
  const next = at(111)
  assert.deepEqual(
    acts
      .filter((e) => e.slot === 0 && e.action === '终结技' && e.av >= phase.av && e.av < 205)
      .map((e) => Math.ceil(300 - e.av)),
    [172, 111],
  )
  assert.equal(Math.floor(award(next.find((e) => e.slot === 0 && e.action === '终结技')!)), 679)
  assert.equal(Math.floor(award(next.find((e) => e.slot === 2 && e.action === '终结技')!)), 731)
  assert.equal(Math.floor(award(at(96).find((e) => e.action === '神的餐前甜点')!)), 393)
  assert.equal(at(91)[0].action, '临摹 · 强化普攻')
  assert.equal(at(91)[1].slot, 3)
  assert.equal(at(91)[1].action, '终结技')
  assert.ok(at(91)[1].frame!.enemies![0].hp > 1e7)
  const duels = acts.filter((e) => e.action === '命运，轮盘豪赌' && e.av < 235)
  assert.deepEqual(
    duels.map((e) => [e.target, e.frame!.victims![0].energy]),
    [
      ['真珠', 15],
      ['真珠', 15],
    ],
  )
  // 124 轴只剩部分韧性时不回满。星神追加攻击击破双手后，本体 77 轴行动使其恢复。
  const hands = (e: (typeof acts)[number]) => e.frame!.enemies!.slice(1, 3).map((x) => x.toughness)
  assert.deepEqual(hands(at(124)[0]), [20, 50])
  const aeon = at(91).find((e) => e.slot === 3 && e.action === '战技')!
  assert.ok(aeon.av > at(91)[0].av)
  assert.deepEqual(hands(aeon), [5, 5])
  assert.equal(Math.floor(award(aeon)), 420)
  assert.ok(aeon.frame!.states![0].includes('狐狸老师充能 96%'))
  assert.deepEqual(hands(at(91).at(-1)!), [0, 0])
  assert.deepEqual(hands(duels[1]), [60, 60])
  const finish = at(66)[0]
  assert.equal(finish.slot, 0)
  assert.equal(finish.action, '终结技')
  assert.equal(at(66)[1].action, '首领转阶段')
  assert.equal(at(66)[1].frame!.phase, 3)
  assert.equal(finish.energyTeam[3], 3)
  assert.equal(finish.sp, 5)
  assert.ok(finish.frame!.states![0].includes('狐狸老师充能 27%'))
  const q = finish.frame!.elation!
  assert.equal(q.punch, 49)
  assert.deepEqual(
    [0, 1, 2, 3].map((i) => Math.floor(q.actors.find((a) => a.slot === i)!.award)),
    [468, 36, 87, 34],
  )
})

test('普通王棋录像对照下，独立生成底本换人手法，额外回合插入后交还开拓者操作', () => {
  const c = kingRelayCase()
  const s = startLimit(c)
  assert.equal(s.input.tactic, undefined)
  limitRunner(s)()
  const b = s.routes.find((r) => r.config.tactic?.relay && !r.config.tactic.firstShots)!
  assert.ok(b)
  const cfg = { ...b.config, seed: c.seed }
  const team = cfg.team.map(resolve)
  const t = run(cfg, team, b.policy, 0, true)
  // 最佳复测可能换种子，另用录像对照种子核对时序。
  verifyLimit(b, b.seed === cfg.seed ? t : run({ ...cfg, seed: b.seed }, team, b.policy, 0, true))
  const acts = t.events.filter((e) => e.action !== '附加伤害')
  const first = acts.find((e) => e.slot === 1 && e.action === '终结技')!
  assert.equal(acts.filter((e) => e.slot === 0 && e.action === '秘技先攻').length, 3)
  assert.match(first.target, /开拓者/)
  assert.ok(acts.some((e) => e.slot === 2 && e.av === first.av && e.action === '战技'))
  assert.ok(acts.some((e) => e.slot === 2 && e.av > 45 && e.av < 46 && e.action === '普攻'))
  const at = acts.filter((e) => Math.ceil(300 - e.av) === 175)
  assert.deepEqual(
    at.map((e) => [e.slot, e.action.split(' · ').at(-1)]),
    [
      [3, '终结技'],
      [2, '终结技'],
      [2, '升格联动'],
      [3, '欢愉技'],
      [1, '终结技'],
      [0, '追击'],
      [0, '终结技'],
      [0, '战技'],
      [0, '欢愉技'],
      [2, '战技'],
      [0, '终结技'],
      [1, '欢愉技'],
      [2, '欢愉技'],
      [0, '欢愉技'],
      [3, '欢愉技'],
      [4, '阿哈结算'],
      [0, '追击'],
      [0, '欢愉技'],
    ],
  )
  assert.equal(acts.find((e) => e.action === '大手发力咯！')?.frame?.away?.includes(2), true)
  const hands = acts
    .find((e) => e.action === '阿哈结算' && e.av > 0)!
    .frame!.enemies!.filter((e) => e.hp > 0 && e.shared && e.enemyId !== e.shared)
  assert.equal(hands.length, 2)
  assert.ok(hands.every((e) => e.status?.includes('狐狸老师') && e.status.includes('欢愉易伤')))
  // 联动打完才过 40 笑点，收尾时已有第 1 点愿力，另计开拓者伤害的 20% 真伤。
  assert.deepEqual(
    at.slice(0, 4).map((e) => e.frame!.elation!.punch),
    [34, 39, 42, 42],
  )
  assert.deepEqual(
    at.slice(0, 4).map((e) => e.energyTeam[3]),
    [0, 0, 1, 2],
  )
  const tail = t.events
    .slice(t.events.indexOf(at[3]) + 1, t.events.indexOf(at[4]))
    .filter((e) => e.reason === '星神 · 真实伤害')
  assert.equal(tail.length, 3)
  assert.ok(tail.every((e) => Math.abs(e.damage - at[2].damage / 15) < 1e-5))
  assert.equal(at[7].targets?.[0].index, 0)
  assert.equal(at[7].frame!.enemies![0].broken, false)
  assert.equal(at[8].frame!.enemies![0].broken, true)
  assert.match(at[1].target, /阿哈/)
  assert.equal(at[4].target, '绯英')
  assert.deepEqual([at[7].sp, at[9].sp], [4, 3])
  assert.deepEqual(
    [at[7], at[8], at[9]].map((e) => e.frame!.elation!.punch),
    [112, 58, 61],
  )
  const log = t.timeline.filter((e) => e.av === at[7].av).flatMap((e) => e.stages)
  assert.ok(log.some((e) => e.label === '美学底本' && e.note.endsWith('当前笑点 102')))
  assert.ok(log.some((e) => e.label === '底本回合结束' && e.note.endsWith('当前笑点 58')))
  // 同时核对实际计伤，防止只修正画面笑点、队列里仍用 112 点或 42 点。
  const fox = at[8].frame!.elation!.actors.find((a) => a.slot === 0)!
  const joy = at[8].segments![0]
  assert.ok(Math.abs(joy.raw - elationBase(joy.mult, fox.rating, 58)) < 1e-5)
  assert.ok(at.at(-1)!.energyTeam[0] >= 240)
  const next = acts[acts.indexOf(at.at(-1)!) + 1]
  assert.equal(Math.ceil(300 - next.av), 172)
  assert.equal(next.slot, 0)
})

function kingPrecisionCase() {
  const c = kingThirdVideoCase()
  // 这些只是与截断面板相容的候选小数，测试不依赖改写任何战中资源。
  c.team.forEach((m, i) => (m.cd = [322, 28, 169, 80][i] * 0.648))
  c.team[0].atk += 0.67123
  c.team[1].def += 0.69296
  c.team[2].atk += 0.26333
  const rules = c.encounter!.rules!
  delete rules.liveShowPunch
  delete rules.integerJoyAward
  delete rules.foxFollowStart
  rules.joyBonusTiming = true
  return c
}

test('王棋录像对照 · 好活取整只影响计伤，开幕笑点与后续参演的计伤值可分开', () => {
  const c = kingPrecisionCase()
  const state = startLimit(c)
  limitRunner(state)()
  const route = state.routes.find((r) => r.config.tactic?.relay?.thirdRelay)!
  const cfg = { ...route.config, seed: route.seed }
  const r = play(cfg)
  verifyLimit(route, r)
  assert.equal(Math.ceil(300 - r.combat!.clearAV!), 4)
  const at = (axis: number) => r.events.filter((e) => Math.ceil(300 - e.av) === axis)
  const near = (value: number, goal: number) => assert.ok(Math.abs(value - goal) < 1.2, String(value))
  // 两段独立截图均能区分开幕锁定和逐人读取。收尾转换数量与面板开幕值各自保留。
  for (const [axis, start, fei, aha] of [
    [61, 79, 419429, 123631],
    [10, 253, 749579, 238495],
  ]) {
    const e = at(axis)
    const end = e.findIndex((x) => x.action === '阿哈结算')
    const main = e.slice(0, end).filter((x) => x.action.includes('欢愉技'))
    assert.deepEqual(
      main.map((x) => x.frame!.elation!.spent),
      [start, start, start, start],
    )
    assert.equal(main[1].frame!.elation!.punch, start + 3)
    near(main[2].damage, fei)
    near(main[3].damage, aha)
  }
  const ev = at(18)
  const fox = ev.findIndex((e) => e.action === '狐狸老师 · 追击')
  near(ev[fox].damage + ev[fox + 1].damage, 227593)
  near(ev[fox + 2].damage, 619604)
  const first = at(66).filter((e) => e.frame?.phase === 3 && e.slot === 2)
  near(first[1].damage, 93853)
  near(first[3].damage, 102827)
  // 以录像气泡中的 994 代入同一公式，核验九段总数和末段。保留样本本身的 995。
  const link = at(6).find((e) => e.slot === 2 && e.action.includes('欢愉技'))!
  const award = link.frame!.elation!.actors.find((a) => a.slot === 0)!.award
  assert.ok(award > 995 && award < 996)
  const ratio = elationBase(100, 0, 994) / elationBase(100, 0, Math.floor(award))
  near(link.damage * ratio, 3201886)
  near(link.segments!.at(-1)!.damage * ratio, 873241)
})

test('王棋录像对照 · 真珠底本留存与逐段减伤由开局推至 6 轴联动 994 好活', () => {
  const c = kingPrecisionCase()
  // 只补全与战前面板相容的生命、防御小数，战斗内不注入好活或伤害。
  c.team.forEach((u, i) => (u.hp += [0.97904, 0.20799, 0.81607, 0.29909][i]))
  c.team[0].def += 0.59154
  c.team[1].def += 0.63012 - 0.69296
  c.team[3].def += 0.44677
  delete c.encounter!.rules!.pearlPerHit
  Object.assign(c.encounter!.rules!, {
    pearlLowReduction: true,
    pearlRetainRefresh: true,
  })
  const state = startLimit(c)
  limitRunner(state)()
  const route = state.routes.find((r) => r.config.tactic?.relay?.thirdRelay)!
  const cfg = { ...route.config, seed: route.seed }
  const r = play(cfg)
  verifyLimit(route, r)
  assert.deepEqual(run(cfg, cfg.team.map(resolve), route.policy, 0, false).combat, r.combat)
  assert.equal(Math.ceil(300 - r.combat!.clearAV!), 4)
  const at = (axis: number) =>
    r.events.filter((e) => e.frame?.phase === 3 && Math.ceil(300 - e.av) === axis)
  type E = (typeof r.events)[number]
  const award = (e: E, slot: number) => e.frame!.elation!.actors.find((x) => x.slot === slot)!.award
  const guard = (e: E) => Math.floor(award(e, 1) * 200)
  assert.equal(guard(at(62)[0]), 7362)
  assert.deepEqual(at(62)[0].frame!.hp.map(Math.floor), [503, 896, 865, 987])
  assert.equal(guard(at(16)[0]), 8790)
  assert.deepEqual(at(16)[0].frame!.hp.map(Math.floor), [545, 930, 801, 528])
  const actors = [at(34)[0], at(18).at(-1)!, at(10)[0], at(6)[0]]
  assert.deepEqual(
    actors.map((e) => award(e, 2)),
    [76, 87.5, 36.5, 164.5],
  )
  for (const [axis, total] of [
    [61, 1503408],
    [10, 2501954],
  ]) {
    const actions = at(axis)
    const sum = actions
      .slice(
        0,
        actions.findIndex((e) => e.action === '阿哈结算'),
      )
      .reduce((n, e) => n + e.damage, 0)
    assert.equal(Math.floor(sum), total)
  }
  const ten = at(10)
  const ult = ten.findIndex((e) => e.action === '终结技' && e.slot === 0)
  assert.equal(Math.floor(award(ten[ult], 0)), 1437)
  assert.equal(Math.floor(ten.slice(ult, ult + 11).reduce((n, e) => n + e.damage, 0)), 5585498)
  // 同一次十段终结技，第六段削完韧性。对照整招末读与满级天赋时都从开场重放。
  function secondUlt(events: E[]) {
    const casts = events.filter(
      (e) => Math.ceil(300 - e.av) === 10 && e.slot === 0 && e.action === '终结技',
    )
    assert.equal(casts.length, 2)
    const index = events.indexOf(casts[1])
    assert.deepEqual(
      casts[1].segments!.map((s) => s.after),
      [25, 20, 15, 10, 5, 0, 0, 0, 0, 0],
    )
    const rows = events.slice(index, index + 11)
    assert.ok(rows.slice(1).every((e) => e.reason.startsWith('书中折花')))
    return Math.floor(rows.reduce((sum, e) => sum + e.damage, 0))
  }
  assert.equal(secondUlt(r.events), 3477743)
  const old = structuredClone(cfg)
  old.encounter!.rules!.foxUltToughness = false
  assert.equal(secondUlt(play(old).events), 3644535)
  const full = structuredClone(cfg)
  delete full.encounter!.rules!.pearlLowReduction
  assert.equal(secondUlt(play(full).events), 3477510)
  const link = at(6).find((e) => e.slot === 2 && e.action.includes('欢愉技'))!
  assert.equal(Math.floor(award(link, 0)), 994)
  assert.equal(Math.floor(link.damage), 3201886)
  assert.equal(Math.floor(link.segments!.at(-1)!.damage), 873241)
  const last = at(4).find((e) => e.action === '终结技' && e.slot === 0)!
  assert.equal(Math.floor(award(last, 0)), 1063)
})

test('真珠五魂满级天赋不沿用旧凹分结果，固定 15% 的对照仍可续跑', () => {
  const c = kingVideoCase(306788598)
  c.team[1].eidolon = 4
  const prior = startLimit(c).revision
  c.team[1].eidolon = 5
  assert.notEqual(startLimit(c).revision, prior)
  c.encounter!.rules = { ...c.encounter!.rules, pearlLowReduction: true }
  assert.equal(startLimit(c).revision, prior)
})
