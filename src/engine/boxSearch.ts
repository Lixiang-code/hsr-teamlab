import {
  type Draft,
  type Input,
  type TestRow,
  guideConfig,
  guideKey,
  makeQueue,
  quickBudget,
  scopes,
} from './boxGuide'
import { trialStatus, type GuideEvidence } from './boxGuideEvidence'
import { boxJoint, type BoxPart } from './boxJoint'
import { boxOutfits } from './boxOutfits'
import { newMember } from './relics'
import { kingRounds } from './challengeKing'
import { optimisticConfig } from './optimistic'
import { boxConeCount, type PersonalBox } from './personalBox'
import { seasonOrder, type SeasonTrial, type StageRecord } from './seasonRanking'
import type { SeasonTarget } from './seasonTargets'
import { studyBlock } from './studyBudget'

export type GuideProgress = {
  phase: string
  done: number
  total: number
  reused: number
  planning?: boolean
  optimistic?: number
  skipped?: number
}
type Samples = Pick<TestRow, 'trials' | 'damage'>
// 乐观只缓存复测建议。没有可用于拼队的成绩、配装或者样本号。
export type GuideHint = { key: string; stage: string; retry: boolean }
export type SearchInput = Input & {
  history?: Record<string, Samples>
  hints?: Record<string, boolean>
  verify?: Draft
}
export type Update = (p: GuideProgress, row?: TestRow, hint?: GuideHint) => void

export function simulateGuide(task: Draft, start: number, count: number): Samples {
  const { rows } = studyBlock({
    config: task.config,
    start,
    count,
    focus: 0,
    until: Infinity,
    collectOutfit: true,
  })
  const king = task.stage.startsWith('king-') || task.stage.startsWith('peak-')
  return {
    damage: rows.map((x) => x.damage300),
    trials: rows.map((x) => [
      x.score,
      x.clear === null ? null : king ? kingRounds(x.clear) : (x.spentCycles ?? null),
      x.clear,
      x.alive ? 1 : 0,
    ]),
  }
}

// 先找六场均有实测的整套。凑不齐时，整组统一回退到前两场，绝不以预跑一场代替通关率。
export function guidePlan(targets: SeasonTarget[], lists: BoxPart[][], box: PersonalBox) {
  for (const n of [6, 2]) {
    const sets = lists.map((list) =>
      list
        .filter((r) => r.trials.length >= n)
        .map((r) => (r.trials.length === n ? r : { ...r, trials: r.trials.slice(0, n) })),
    )
    if (sets.some((list) => !list.length)) continue
    const result = boxJoint(targets, sets, box)
    if (result) return result
  }
}

type Family = {
  target: SeasonTarget
  base: TestRow
  outfits: TestRow[]
  buffs: TestRow[]
  evidence?: GuideEvidence
  rush: boolean
  retry: boolean
}
type Entry = {
  row: TestRow
  family: Family
  best: StageRecord
  near: boolean
  pass: boolean
  wins: number
}

function record([score, bestTurn, bestAV]: SeasonTrial, damage300: number, sample: number) {
  return { score, bestTurn, bestAV, damage300, sample }
}
// 每轮只读相同编号。已有六场的方案也不偷看后续结果决定这一轮的名额。
function evaluate(row: TestRow, family: Family, n: number): Entry {
  let best = record(row.trials[0], row.damage[0], 0)
  let near = false,
    pass = false,
    wins = 0
  for (let i = 0; i < n; i++) {
    const trial = row.trials[i]
    const status = trialStatus(family.target, trial)
    if (status !== 'miss') near = true
    if (status === 'pass') pass = true
    if (family.target.mode === 'pf' ? status === 'pass' : trial[2] !== null) wins++
    const rec = record(trial, row.damage[i], i)
    if (seasonOrder(family.target, rec, best) < 0) best = rec
  }
  return { row, family, best, near, pass, wins }
}
const rank = (a: Entry, b: Entry) =>
  Number(b.pass) - Number(a.pass) || b.wins - a.wins || seasonOrder(a.family.target, a.best, b.best)
function distinct(entries: Entry[], limit: number, key: (e: Entry) => unknown) {
  const seen = new Set()
  const result: Entry[] = []
  for (const e of entries) {
    const k = key(e)
    if (seen.has(k)) continue
    result.push(e)
    seen.add(k)
    if (result.length === limit) break
  }
  return result
}

// 让强队的不同光锥分配竞争跨路席位。只排除上轮用过的具体配装，再求一次替代组合。
// 不能各路先截前 N，排名靠后的让锥方案可能是唯一能同时上场的一组。
function protect(lanes: Entry[][], box: PersonalBox, n: number, rounds: number) {
  const selected = new Set<TestRow>()
  if (lanes.length < 2 || lanes.some((l) => !l.length)) return selected
  const targets = lanes.map((l) => l[0].family.target)
  let pools = lanes.map((l) =>
    l.map(({ row }) => ({
      key: row.key,
      config: row.config,
      trials: row.trials.slice(0, n),
    })),
  )
  for (let j = 0; j < rounds; j++) {
    const result = boxJoint(targets, pools, box)
    if (!result) break
    result.keys.forEach((k, i) => selected.add(lanes[i].find((e) => e.row.key === k)!.row))
    pools = pools.map((list, i) => list.filter((r) => r.key !== result.keys[i]))
  }
  return selected
}
function unlimited(row: TestRow, box: PersonalBox) {
  return row.config.team.every((m) => boxConeCount(box, m.cone, m.rank) === Infinity)
}
function boost(f: Family) {
  return f.evidence?.depth ?? (f.evidence?.optimisticPass || f.evidence?.optimisticBelow ? 1 : 0)
}

type Rounds = {
  real: (r: TestRow, n: number, phase: string) => void
  review: (r: TestRow, f: Family) => boolean
  narrow: (kept: Set<TestRow>) => void
}
// 循环覆盖各路，避免在弱设备停止前只跑出一路结果。
function alternate<T>(lists: T[][], fn: (item: T) => void) {
  const length = lists.reduce((n, l) => Math.max(n, l.length), 0)
  for (let i = 0; i < length; i++) for (const list of lists) if (list[i]) fn(list[i])
}
function search(input: Input, tasks: TestRow[], { real, review, narrow }: Rounds) {
  const wide = input.depth === 'wide'
  const groups = new Map<string, Family>()
  const sources = new Map(input.lists.flat().map((s) => [s.target.id + '/' + s.line.id, s]))
  for (const row of tasks) {
    const key = row.stage + '/' + row.line
    const old = groups.get(key)
    if (!old) {
      const s = sources.get(key)!
      groups.set(key, {
        target: s.target,
        base: row,
        outfits: [row],
        buffs: [],
        evidence: s.evidence,
        rush: s.line.style === 'rush',
        retry: !!s.evidence,
      })
    } else if (row.config.encounter?.challengeChoice === old.base.config.encounter?.challengeChoice)
      old.outfits.push(row)
    else old.buffs.push(row)
  }
  const families = Array.from(groups.values())
  const lanes = input.lists.map((list) => families.filter((f) => f.target.id === list[0]?.target.id))
  const pilots = new Set<TestRow>()
  const pilot = (r: TestRow, phase: string, n = 1) => {
    real(r, n, phase)
    pilots.add(r)
  }
  // 快算只试首选。先按同号成绩保住两组能同时上场的整套，再用每路的达标、通关和成绩补足名额。
  // 每次重算只用前两场选人，避免续跑或从广搜切回时偷看后面的成绩。
  if (input.depth === 'quick') {
    const { samples, finalists } = scopes.quick
    alternate(lanes, (f) => real(f.base, samples, '首选阵容初测'))
    const ranked = lanes.map((l) => l.map((f) => evaluate(f.base, f, samples)).sort(rank))
    const joint = protect(ranked, input.box, samples, finalists - 1)
    const selected = ranked.map((l) =>
      l.sort((a, b) => Number(joint.has(b.row)) - Number(joint.has(a.row))).slice(0, finalists),
    )
    alternate(selected, (e) => real(e.row, scopes.full.samples, '入围方案补满六场'))
    return
  }

  // 保留快算的两场起点，方便中途停止。深入模式逐套预跑，广搜先逐队试首选。
  alternate(
    lanes.map((l) => l.slice(0, scopes.quick.teams)),
    (f) => pilot(f.base, '首选阵容', 2),
  )
  const opening = new Set(pilots)
  for (const f of families) if (!pilots.has(f.base)) pilot(f.base, '逐队预跑')
  if (!wide)
    alternate(
      families.map((f) => f.outfits.slice(1)),
      (r) => pilot(r, '换锥预跑'),
    )

  // 先测联动开场，避免只用默认秘技的首场结果将整队暂缓。
  if (wide)
    for (const f of families)
      for (const r of f.outfits)
        if (r.config.encounter?.initiator && !pilots.has(r)) pilot(r, '秘技开场对照', 2)
  const initial = lanes.map((l) =>
    l
      .map(
        (f) =>
          f.outfits
            .filter((r) => pilots.has(r))
            .map((r) => evaluate(r, f, 1))
            .sort(rank)[0],
      )
      .sort(rank),
  )
  // 临界、已知乐观反例和上档大幅领先的队伍直接给实测机会。其余落后阵容每队至多追加
  // 一次同号乐观试探。只挑有复核价值的部分，试探本身也要付一次完整战斗的成本。
  const reviews = initial.map((l) =>
    l.filter((e) => !e.near && !e.family.retry).slice(0, Math.ceil(l.length / 3)),
  )
  alternate(reviews, ({ row, family }) => {
    family.retry = review(row, family)
  })

  if (wide) {
    // 先找不争用稀有锥的备选，再决定扩展哪些阵容。即使首选挤占队友专锥也不会提前出局。
    if (lanes.length > 1)
      for (const f of families) {
        const spare = f.outfits.find((r) => unlimited(r, input.box))
        if (spare && !pilots.has(spare)) pilot(spare, '跨路让锥')
      }
    const first = lanes.map((l) =>
      l.flatMap((f) => f.outfits.filter((r) => pilots.has(r)).map((r) => evaluate(r, f, 1))).sort(rank),
    )
    const anchors = protect(first, input.box, 1, 2)
    const expand = new Set<Family>()
    for (const l of first) {
      for (const { family } of distinct(l, 12, (e) => e.family.base.config.team[0].id))
        expand.add(family)
      for (const { family, row, near } of l)
        if (anchors.has(row) || near || family.retry) expand.add(family)
    }
    // 立即扣除暂缓分支，避免长时间显示全量的上限。
    const possible = new Set(pilots)
    for (const f of expand) for (const r of [...f.outfits, ...f.buffs]) possible.add(r)
    narrow(possible)
    const chosen = Array.from(expand).sort((a, b) => boost(b) - boost(a))
    alternate(
      chosen.map((f) => f.outfits),
      (r) => {
        if (!pilots.has(r)) pilot(r, '换锥预跑')
      },
    )
    // 先给原配和该阵容本机最好的换锥试其它增益。确实有改善，再将胜出增益交叉换锥。
    const buffRows = chosen.map((f) => {
      const best = f.outfits.map((r) => evaluate(r, f, 1)).sort(rank)[0].row
      return f.buffs.filter(
        (r) => r.config.team === f.base.config.team || r.config.team === best.config.team,
      )
    })
    alternate(buffRows, (r) => pilot(r, '关卡增益预跑'))
    for (const f of chosen) {
      const best = [...f.outfits, ...f.buffs.filter((r) => pilots.has(r))]
        .map((r) => evaluate(r, f, 1))
        .sort(rank)[0]
      const buff = best.row.config.encounter?.challengeChoice
      if (buff !== f.base.config.encounter?.challengeChoice)
        for (const r of f.buffs)
          if (!pilots.has(r) && r.config.encounter?.challengeChoice === buff) pilot(r, '增益与光锥复核')
    }
  }
  const entries = (selected: Set<TestRow>, n: number) =>
    lanes.map((l) =>
      l
        .flatMap((f) =>
          [...f.outfits, ...f.buffs].filter((r) => selected.has(r)).map((r) => evaluate(r, f, n)),
        )
        .sort(rank),
    )
  narrow(pilots)
  const first = entries(pilots, 1)
  const pinned = protect(first, input.box, 1, 2)
  const promoted = new Set(pinned)
  const locked = new Set<Family>()
  for (const l of first) {
    for (const { family, row } of l) if (pinned.has(row)) locked.add(family)
    for (const e of distinct(l, 8, (x) => x.family.base.config.team[0].id)) promoted.add(e.row)
    const strong = new Set(l.filter((e) => e.near).map((e) => e.family))
    const seen = new Map<Family, number>()
    for (const { row, family: f, near } of l) {
      const index = seen.get(f) ?? 0
      seen.set(f, index + 1)
      // 某套团灭不能否定同队的其它搭配。放行有减员的波动局和机制不同的换锥/增益。
      if (
        locked.has(f) ||
        opening.has(row) ||
        (near && (!wide || index < 3)) ||
        (f.retry && index < 2) ||
        (!row.trials[0][3] && strong.has(f) && (!wide || index < 4))
      )
        promoted.add(row)
    }
    // 确定性抽查，不因反复点击随机追加试算。
    const deferred = l.filter((e) => !promoted.has(e.row))
    for (let i = 0; i < deferred.length; i += 12) promoted.add(deferred[i].row)
  }
  narrow(promoted)
  alternate(
    first.map((l) =>
      l
        .filter((e) => promoted.has(e.row))
        .sort(
          (a, b) =>
            Number(pinned.has(b.row)) - Number(pinned.has(a.row)) || boost(b.family) - boost(a.family),
        ),
    ),
    (e) => real(e.row, 2, '同号复测'),
  )

  const second = entries(promoted, 2)
  const finalists = protect(second, input.box, 2, 2)
  for (const r of pinned) finalists.add(r)
  for (const l of second) {
    for (const { row, family } of l) if (finalists.has(row)) locked.add(family)
    for (const { row } of distinct(l, wide ? 8 : 5, (e) => e.family.base.config.team[0].id))
      finalists.add(row)
    const seen = new Map<Family, number>()
    for (const { row, near, pass, wins, family: f } of l) {
      const i = seen.get(f) ?? 0
      seen.set(f, i + 1)
      if (locked.has(f) && (!wide || i < 4 || (pass && unlimited(row, input.box)))) finalists.add(row)
      else if (
        (pass && i === 0) ||
        (near && wins === 1 && i === 0) ||
        (f.retry && i === 0 && (wins > 0 || near || !!f.evidence?.depth))
      )
        finalists.add(row)
    }
  }
  narrow(finalists)
  alternate(
    second.map((l) => l.filter((e) => finalists.has(e.row))),
    (e) => real(e.row, 6, '入围方案补满六场'),
  )
}

// 固定档与分轮搜索共用同一套真实采样。向主线程只发送新增编号，单场预筛也能断点续算。
export function runGuide(
  input: SearchInput,
  update: Update,
  simulate = simulateGuide,
  // 跨库存缓存只保留是否复测，筛选成绩不进入正式样本。
  probeCache?: {
    read: (row: TestRow, rush: boolean) => boolean | undefined
    write: (row: TestRow, rush: boolean, retry: boolean) => void
  },
) {
  const adaptive = !input.solo && !input.verify && input.depth !== 'full'
  const quick = adaptive && input.depth === 'quick'
  const n = input.verify || input.solo ? 6 : scopes[input.depth].samples
  const phases = input.verify
    ? [[input.verify]]
    : makeQueue(input, (done, total) => {
        update({ phase: '核对库存与配装', done, total, reused: 0, planning: true })
      })
  const planned = phases.flat()
  if (!planned.length) throw Error('没有可实测的阵容，请检查 BOX 登记。')
  const tasks = planned.map((task): TestRow => {
    const prefix = adaptive ? input.history?.[task.key] : undefined
    return { ...task, trials: prefix?.trials.slice() ?? [], damage: prefix?.damage.slice() ?? [] }
  })
  const reused = tasks.reduce(
    (sum, t) => sum + Math.min(n, adaptive ? t.trials.length : (input.known[t.key] ?? 0)),
    0,
  )
  // 最多为每个阵容预留一场乐观核对。每次筛选只缩小分母，不倒扣完成数。
  const baseline = quick
    ? input.lists.reduce(
        (sum, list) => sum + quickBudget(tasks.filter((t) => t.stage === list[0]?.target.id).length),
        0,
      )
    : tasks.length * n
  const p = {
    phase: '准备预跑',
    done: reused,
    total: baseline + (adaptive && !quick ? phases[0].length : 0),
    reused,
    optimistic: 0,
    skipped: 0,
  }
  function real(row: TestRow, to: number, phase: string) {
    const start = adaptive ? row.trials.length : (input.known[row.key] ?? 0)
    // 初始只统计每支快算队前两场的复用量，入围后才计入该队已跑过的后四场。
    if (quick && to > n) {
      const extra = Math.max(0, Math.min(to, start) - n)
      p.reused += extra
      p.done += extra
    }
    if (start >= to) return
    const sample = simulate(row, start, to - start)
    if (adaptive) {
      row.trials.push(...sample.trials)
      row.damage.push(...sample.damage)
    }
    p.done += sample.trials.length
    p.phase = phase
    update({ ...p }, { ...row, ...sample })
  }
  function review(row: TestRow, f: Family) {
    const cached = input.hints?.[row.key] ?? probeCache?.read(row, f.rush)
    if (
      cached === undefined &&
      f.outfits.every((r) => r.trials.length >= n) &&
      f.buffs.every((r) => r.trials.length >= n)
    )
      return false
    p.phase = '乐观复核'
    p.optimistic++
    p.done++
    if (cached !== undefined) {
      p.reused++
      update({ ...p })
      return cached
    }
    // 三拐一减员时只给低血避让，不借血。每次都从真实配置构造独立对象。
    const healthy = f.rush && !row.trials[0][3] ? { carry: row.config.team[0].id, limit: 0 } : undefined
    const config = optimisticConfig(row.config, healthy)
    const {
      trials: [t],
    } = simulate({ ...row, config }, 0, 1)
    const retry =
      trialStatus(f.target, t) !== 'miss' ||
      (t[2] !== null && row.trials[0][2] === null) ||
      (!!t[3] && !row.trials[0][3])
    probeCache?.write(row, f.rush, retry)
    update({ ...p }, undefined, { stage: row.stage, key: row.key, retry })
    return retry
  }
  function narrow(kept: Set<TestRow>) {
    p.skipped = 0
    for (const r of tasks) if (!kept.has(r)) p.skipped += Math.max(0, n - r.trials.length)
    p.total = baseline + p.optimistic - p.skipped
    update({ ...p })
  }
  if (adaptive) {
    if (reused < baseline) search(input, tasks, { real, review, narrow })
  } else {
    const stages = ['首选阵容', '换锥复测', '其余关卡增益']
    let i = 0
    for (const [j, phase] of phases.entries()) {
      const end = i + phase.length
      while (i < end) real(tasks[i++], n, stages[j])
    }
  }
  p.total = baseline + p.optimistic - p.skipped
  if (p.done !== p.total) throw Error('试算场次不一致，请刷新后续算。')
  return { ...p, phase: '试算完成' }
}

// 只复核已入围的整套。每次锁定其他路的实装，重分本队的剩余库存，不展开跨队光锥组合。
export type ConeReview = Pick<Input, 'box' | 'grade' | 'scores' | 'known'> & {
  targets: SeasonTarget[]
  lists: TestRow[][]
  previous?: GuideProgress
}
export function reviewGuideCones(input: ConeReview, update: Update, simulate = simulateGuide) {
  const { targets, lists, box, grade, scores, known, previous } = input
  const p: GuideProgress = { done: 0, total: 0, reused: 0, ...previous, phase: '整套光锥复核' }
  const plan = boxJoint(
    targets,
    lists.map((list) => list.filter((r) => r.trials.length === scopes.full.samples)),
    box,
  )
  if (!plan) return p
  const winners = plan.keys.map((key, i) => lists[i].find((r) => r.key === key)!)
  const extras: { task: Draft; start: number }[] = []
  for (const [i, row] of winners.entries()) {
    const reserved = winners.flatMap((other, j) => (i === j ? [] : other.config.team))
    // 按原先定位重建白板，避免把上一张光锥换来的暴击副词条带到下一张。
    const team = row.config.team.map(({ id, relicRole }) => ({
      ...newMember(id, grade, relicRole, box.heroes[id].eidolon),
      ...box.heroes[id],
    }))
    const base = guideConfig(team, row.stage, row.config.encounter?.challengeChoice)
    for (const config of boxOutfits(base, box, scores, scopes.full.builds, reserved)) {
      const key = guideKey(row.stage, config)
      const start = known[key] ?? 0
      if (start >= scopes.full.samples) continue
      const task = { key, stage: row.stage, line: row.line, name: row.name, config }
      extras.push({ task, start })
      p.total += scopes.full.samples - start
    }
  }
  for (const { task, start } of extras) {
    const sample = simulate(task, start, scopes.full.samples - start)
    p.done += sample.trials.length
    update({ ...p }, { ...task, ...sample })
  }
  return p
}
