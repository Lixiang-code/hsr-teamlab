// 分金只增加同一支队伍在当前目标的可比较成绩。不改原有赢家、库存替补与乐观数据。
import assert from 'node:assert/strict'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { invested, sameOutfit } from '../src/engine/benchKits'
import { optimalKits, type KitResult } from '../src/engine/benchWinners'
import { budgetCap } from '../src/engine/teamBudget'
import { benchGrades, benchSamples, outputMark, type TierMark } from '../src/engine/teamBench'
import type { SeasonRow } from '../src/engine/seasonRanking'
import type { SeasonTarget } from '../src/engine/seasonTargets'
import { halfResult, nodeResult } from './boardAggregate'
import { loadLog, battleSchema, rollSchema, type Log, type Spec } from './boardRound'
import type { Registry } from './boardRoster'

// 两类各自选十个目标的赢家，始终使用原始候选下标。局部编号不能用于穿戴。
export function splitKits(s: Spec, results: KitResult[], indices: number[]) {
  if (!budgetCap(benchGrades[s.g])) return
  const choose = (gold: boolean) => {
    const local: KitResult[] = [],
      keys: number[] = []
    for (const [i, value] of results.entries()) {
      const k = indices[i]
      if (invested(s.options[k]) !== gold) continue
      local.push(value)
      keys.push(k)
    }
    if (!keys.length) return
    const picked = optimalKits(local)
    const candidates = s.options.filter((o) => invested(o) === gold).length
    return { ...picked, picks: picked.picks.map((j) => keys[j]), candidates, tested: keys.length }
  }
  const gold = choose(true)
  if (!gold) return
  const base = choose(false)
  return base && { base, gold }
}
export type KitGroups = NonNullable<ReturnType<typeof splitKits>>

// 单独计算展示分，不把变体加入参考队或改变标尺。
export function variantMarks(groups: KitGroups, anchors: number[], pending: boolean) {
  const part = ({ modes, pressure, picks, candidates, tested }: KitGroups['base']) => {
    const exact = modes.map((m, i) => outputMark(m.front, anchors[i]))
    const mark: TierMark = {
      modes,
      pressure,
      score: Math.round(exact.reduce((a, x) => a + x, 0) / exact.length),
      marks: exact.map((m) => Math.round(m)),
    }
    if (tested < candidates) {
      if (pending) Object.assign(mark, { tested, candidates, pending: true })
      else mark.screened = candidates - tested
    }
    return { mark, picks }
  }
  return { base: part(groups.base), gold: part(groups.gold) }
}

export function pairedResult(row: SeasonRow, baseline?: SeasonRow): SeasonRow {
  if (!baseline || row.pending || baseline.pending || !invested(row.roles) || invested(baseline.roles))
    return row
  assert.equal(baseline.id, row.id)
  // 只附带真实原配，不复制库存树、上一批的乐观成绩或已嵌套的变体。
  const { alternatives, optimistic, optimisticBelow, optimisticSample, paired, ...base } = baseline
  return { ...row, variant: 'gold', paired: { ...base, variant: 'base' } }
}

// 只读兼容在引入 paired 之前已合并的日志。基线必须是同一战斗版本和同一批已完成的原始任务。
export function originalSource(dir: string, job: string | undefined, source?: string) {
  if (!source) return
  assert.notEqual(realpathSync(dir), realpathSync(source))
  assert.ok(!existsSync(join(source, 'offline.json')), '离线成绩不能补充原配')
  const status = JSON.parse(readFileSync(join(source, 'status.json'), 'utf8'))
  assert.ok(
    job &&
      status.jobId === job &&
      (status.schema === rollSchema ||
        (process.env.BOARD_SPRINT_CACHE && status.schema === battleSchema)) &&
      status.state === 'done' &&
      !status.errorCount &&
      !status.budget,
    '原配日志必须来自同批完成的原始任务',
  )
  const a = join(source, 'control.json'),
    b = join(dir, 'control.json')
  if (existsSync(a) || existsSync(b))
    assert.ok(readFileSync(a).equals(readFileSync(b)), '原配日志的基线不符')
  // 空闲发现会追加阵容、保命配装并推进游标。只核对已有编号对应的四人、奇缘和定位。
  const rosterPath = join(source, 'roster.json')
  const roster: Registry | undefined = existsSync(rosterPath)
    ? JSON.parse(readFileSync(rosterPath, 'utf8'))
    : undefined
  const prior = new Map(roster?.discoveries.map((line) => [line.id, line]))
  return (spec: Spec) => {
    const { line } = spec
    if (!existsSync(join(source, line.id + '-' + spec.g + '.json'))) return
    const entry = prior.get(line.id)
    if (entry) {
      assert.deepEqual(entry.team, line.team)
      assert.deepEqual(entry.ex, line.ex)
      assert.deepEqual(entry.roles, line.roles)
    }
    return loadLog(source, spec)
  }
}

// 原配回放只读本级数据。完整计算仍有逐套初筛记录，分金增量压缩日志时则另存原配赢家。
export function pairSeason(
  s: Spec,
  log: Log,
  groups?: KitGroups,
  source?: (s: Spec) => Log | undefined,
) {
  let archive: Log | undefined
  return (target: SeasonTarget, row: SeasonRow, half: number): SeasonRow => {
    if (row.pending || !budgetCap(benchGrades[s.g]) || !invested(row.roles) || row.paired) return row
    let baseline: SeasonRow | undefined
    if (half >= 0) {
      if (!groups) return row
      const { base } = groups
      const k = base.picks[8 + half]
      // 旧格式 ready 只有聚合统计，halfResult 会触发补打，发布路径不得额外发起战斗。
      if (!log.core[k]?.length || log.ready[k]) return row
      baseline = halfResult(target, s, log, k, base.pressure[half])
      baseline.candidates = base.candidates
      delete baseline.screened
      delete baseline.tested
      if (base.tested < base.candidates) baseline.tested = base.tested
    } else {
      const node = log.nodes[target.id]
      if (node?.complete && source) {
        archive ??= source(s)
        if (!archive) return row
        assert.equal(archive.id, s.line.id)
        assert.equal(archive.tier, s.g)
        const original = { ...s, options: s.options.slice(0, archive.core.length) }
        assert.ok(original.options.length && original.options.every((o) => !invested(o)))
        baseline = nodeResult(target, original, archive)
        if (baseline)
          assert.ok(
            (baseline.samples ?? benchSamples) === benchSamples &&
              original.options.some((o) => sameOutfit(s.line.team, o, baseline!.roles)),
            '原配记录不匹配',
          )
      } else if (node && !node.complete) {
        // extras 来自入围的变体，不能用在原配上。原配仅两次初筛时保留实际样本数。
        const indices = s.options.flatMap((o, i) => (invested(o) ? [] : [i]))
        const options = indices.map((i) => s.options[i])
        const sets = indices.map((i) => node.sets[i] ?? [])
        baseline = nodeResult(
          target,
          { ...s, options },
          { ...log, nodes: { [target.id]: { sets, extras: [] } } },
        )
      }
    }
    return pairedResult(row, baseline)
  }
}
