// 退役证据与正式榜分开。只延长未通关的混沌候选，不改榜单的战斗时限和最佳场。
import { retentionCheck, type Retention } from './discoveryRetention'
import { createHash } from 'node:crypto'
import type { Lineup } from '../src/engine/lineups'
import { resolve } from '../src/engine/model'
import { mocFloor } from '../src/engine/moc'
import { run, optimize } from '../src/engine/rotation'
import {
  applyEntry,
  descendingTiers,
  isRetired,
  lifeKey,
  outfits,
  recordSeason,
  retention,
  seasonEvidence,
  type LifeEntry,
  type LifeRecord,
} from '../src/engine/seasonLife'
import type { SeasonTarget } from '../src/engine/seasonTargets'
import type { SeasonRow, SeasonSnapshot } from '../src/engine/seasonRanking'
import { benchGrades, benchSamples, buildParty } from '../src/engine/teamBench'

type Evidence = { targets: SeasonTarget[]; rows: (SeasonRow | undefined)[]; result: LifeRecord }
export type CheckCache = Record<string, (number | null)[]>
type HallCheck = (
  line: Lineup,
  tier: number,
  evidence: Evidence,
  full: boolean,
) => LifeRecord | undefined

export function hallCheck(cache: CheckCache, stop: () => boolean, count: () => void): HallCheck {
  return (line, tier, { targets, rows, result }, full) => {
    let best = result
    for (const [i, t] of targets.entries()) {
      for (const r of outfits(rows[i]!)) {
        const key = createHash('sha256')
          .update(
            JSON.stringify([
              line.id,
              line.team,
              line.ex,
              tier,
              t.id,
              r.roles,
              full,
              retention.moc,
              benchSamples,
            ]),
          )
          .digest('hex')
        const turns = (cache[key] ??= [])
        const prior = turns.find((turn) => turn !== null && turn <= retention.moc)
        if (prior != null) return { ...result, result: 'pass', node: t.id, best: prior }
        for (const turn of turns)
          if (turn != null && (best.best === undefined || turn < best.best))
            best = { ...result, node: t.id, best: turn }
        if (turns.length === benchSamples) continue
        if (stop()) return
        const c = buildParty({ ...line, roles: r.roles }, t.id, benchGrades[tier])
        const hall = c.encounter?.moc
        if (!hall) throw Error('退役补测缺少混沌节点')
        // 0T 是第一个窗口。能记录到 6T 至少要开放七个窗口。
        c.cycles = full
          ? hall.side === 'third'
            ? 45
            : mocFloor(hall.season, hall.floor).turns
          : retention.moc + 1
        const units = c.team.map(resolve)
        const policy = optimize(c, units)
        for (let sample = turns.length; sample < benchSamples; sample++) {
          if (stop()) return
          const f = run(c, units, policy, sample, false, false).combat!
          const turn = f.clearAV === null ? null : f.spentCycles
          turns.push(turn)
          count()
          if (turn == null) continue
          if (turn <= retention.moc) return { ...result, result: 'pass', node: t.id, best: turn }
          if (best.best === undefined || turn < best.best) best = { ...result, node: t.id, best: turn }
        }
      }
    }
    return best
  }
}

export function extendHall(
  check: HallCheck,
  line: Lineup,
  tier: number,
  targets: SeasonTarget[],
  rows: (SeasonRow | undefined)[],
  result: LifeRecord,
  full: boolean,
) {
  if (targets[0].mode !== 'moc' || result.result !== 'miss' || rows.some((r) => r?.bestAV != null))
    return result
  return check(line, tier, { targets, rows, result }, full)
}

// 仅在独立期号交替或管理员显式收官时写入 history。刷新只更新本期待结算记录。
export function assessLife(
  entries: LifeEntry[],
  roster: Lineup[],
  targets: SeasonTarget[],
  snapshots: SeasonSnapshot[],
  check: HallCheck,
  settle = false,
  policy?: Retention,
) {
  const byKey = new Map(entries.map((e) => [lifeKey(e.id, e.tier, e.mode), e]))
  const modes = [...new Set(targets.map((t) => t.mode))]
  const groups = modes.map((mode) => {
    const group = targets.filter((t) => t.mode === mode)
    const snaps = group.map((t) => snapshots.find((s) => s.id === t.id)!)
    return { mode, group, snaps, period: group.map((t) => t.id).join('|') }
  })
  // 新发现的队伍每档独立观察。高档百分位不足，不能代替低档的真实赛期结论。
  const update = (entry: LifeEntry) => {
    if (policy?.discovered.has(entry.id)) byKey.set(lifeKey(entry.id, entry.tier, entry.mode), entry)
    else applyEntry(byKey, entry)
  }
  // 第一次载入新一期时，先封存上一期的独立判定，再决定低档是否需要补测。
  for (const tier of descendingTiers) {
    for (const { mode, period } of groups) {
      for (const { id } of roster) {
        const e = byKey.get(lifeKey(id, tier, mode))
        if (!e || e.review || e.pause?.inheritedFrom !== undefined) continue
        if (e.preview && e.preview.period !== period && !isRetired(e))
          update(recordSeason({ ...e, preview: undefined }, e.preview))
        else if (isRetired(e)) update(e)
      }
    }
  }
  // 综合候选优先拿到空闲窗口。其余队按档位排队，已核同号结果直接复用。
  const deferred: Array<() => boolean> = []
  const finish = (postponed: boolean) => ({
    postponed,
    entries: [...byKey.values()],
    overall: [...overall],
  })
  const overall = new Set<string>()
  for (const tier of descendingTiers) {
    const tables = groups.map(({ group, snaps }) => {
      const evidence = seasonEvidence(group, snaps, tier)
      const keep = retentionCheck(group, snaps, tier, policy)
      return (line: Lineup) => {
        const e = evidence(line.id)
        return { ...e, result: keep(line, e.rows, e.result) }
      }
    })
    for (const line of roster) {
      const { id } = line
      const cases = groups.flatMap(({ mode }, i) => {
        const entry: LifeEntry = byKey.get(lifeKey(id, tier, mode)) ?? { id, tier, mode, history: [] }
        if (isRetired(entry)) return []
        return [{ entry, ...tables[i](line) }]
      })
      let deeplyBelow =
        !policy?.discovered.has(id) &&
        cases.length === 4 &&
        cases.every((c) => c.severe && c.rows.every((r) => r?.trials?.length === benchSamples))
      const moc = cases.find((c) => c.entry.mode === 'moc')
      const evaluate = () => {
        if (moc && moc.result.result === 'miss') {
          const extended = extendHall(check, line, tier, moc.targets, moc.rows, moc.result, deeplyBelow)
          if (!extended) return false
          moc.result = extended
          if (extended.best !== undefined || extended.result !== 'miss') deeplyBelow = false
        }
        if (deeplyBelow) overall.add(id + '/' + tier)
        for (const { entry, result } of cases) {
          let next = entry
          if (settle) next = recordSeason(entry, result)
          else if (!entry.history.some((r) => r.period === result.period)) {
            // 无负面历史时只须暂存未达标记录。过线或缺测都打断连续失败。
            if (result.result === 'miss' || entry.history.length) next = { ...entry, preview: result }
            else if (entry.preview) next = { ...entry, preview: undefined }
          }
          if (deeplyBelow)
            next = { ...next, preview: undefined, pause: { last: result, comprehensive: true } }
          if (next !== entry) update(next)
        }
        return true
      }
      if (!settle && !deeplyBelow) deferred.push(evaluate)
      else if (!evaluate()) return finish(true)
    }
  }
  for (const evaluate of deferred) if (!evaluate()) return finish(true)
  return finish(false)
}
