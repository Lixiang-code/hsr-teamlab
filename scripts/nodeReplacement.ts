import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { highBudgetRule } from '../src/engine/liveBoard'
import { version } from '../src/engine/model'
import { benchGrades, benchSamples, benchSeed } from '../src/engine/teamBench'
import type { SeasonSnapshot, SeasonRow } from '../src/engine/seasonRanking'
import type { SeasonTarget } from '../src/engine/seasonTargets'
import { seasonChoices } from '../src/engine/seasonTargets'
import { sameOutfit } from '../src/engine/benchKits'
import type { Spec } from './boardRound'

export type NodeRevision = { engine: string; done: number; total: number; complete: boolean }
export type Replay = SeasonSnapshot & NodeRevision & { budgetRule: string; seed: number }
export const siegeNode = 'as-3023-4-1'
export const siegeEngine = 'board-2-0.30.0'

// 只允许独立复算目录整关替换。新规则下较低的成绩也是有效成绩，绝不能再和旧冠军取最大值。
export function replaceNode(
  target: SeasonTarget,
  data: Replay,
  list: Spec[],
  old?: NodeRevision,
  previous?: ReadonlyMap<string, SeasonRow>[],
) {
  assert.ok(
    target.id === siegeNode &&
      data.id === target.id &&
      data.version === version &&
      data.engine === siegeEngine &&
      data.budgetRule === highBudgetRule &&
      data.seed === benchSeed &&
      data.samples === benchSamples &&
      data.rows.length === benchGrades.length,
    '节点复算版本不匹配',
  )
  assert.ok(
    Number.isSafeInteger(data.done) &&
      Number.isSafeInteger(data.total) &&
      data.total > 0 &&
      data.done > 0 &&
      data.done <= data.total &&
      data.complete === (data.done === data.total),
    '节点进度异常',
  )
  if (old) assert.ok(data.engine === old.engine && data.done >= old.done, '禁止回退到旧节点记录')
  const specs = new Map(list.map((s) => [s.line.id + '/' + s.g, s]))
  for (const [g, rows] of data.rows.entries()) {
    const seen = new Set<string>()
    for (const row of rows) {
      const s = specs.get(row.id + '/' + g)
      assert.ok(s && !seen.has(row.id), '节点名册错误')
      seen.add(row.id)
      function check(item: SeasonRow, optimistic = false) {
        const n = item.samples ?? benchSamples
        assert.ok(
          item.id === row.id &&
            !item.pending &&
            item.trials?.length === n &&
            n >= 1 &&
            n <= benchSamples &&
            s!.options.some((o) => sameOutfit(s!.line.team, o, item.roles)) &&
            seasonChoices(target, s!.line).includes(item.choice) &&
            item.trials[item.sample]?.[0] === item.score &&
            item.trials[item.sample]?.[2] === item.bestAV &&
            (optimistic ? n === 1 && item.optimisticSample === row.sample : true),
          '节点复算的实装或样本不匹配 ' + row.id + ' ' + g,
        )
      }
      check(row)
      if (row.paired) check(row.paired)
      for (const r of row.alternatives ?? []) check(r)
      if (row.optimistic) check(row.optimistic, true)
    }
    // 接管后新增的发现队在本关留空，不能用旧引擎成绩补位，也不能阻断其他榜单发布。
    const required =
      old && previous?.[g]
        ? previous[g].keys()
        : list.filter((s) => s.g === g && !s.paused?.includes(target.id)).map((s) => s.line.id)
    for (const id of required) {
      const s = specs.get(id + '/' + g)
      if (s && !s.paused?.includes(target.id)) assert.ok(seen.has(id), '首轮尚未覆盖全部队伍')
    }
  }
  const { engine, done, total, complete } = data
  return { engine, done, total, complete }
}

export function readNodeReplacement(dir: string, target: SeasonTarget) {
  assert.equal(target.id, siegeNode)
  const snapshot = JSON.parse(readFileSync(join(dir, target.id + '.json'), 'utf8')) as Replay
  // 断点中的库存替代可能来自原配阶段。显示整队的待测数，不改变它自己的样本与胜负。
  for (const bucket of snapshot.rows)
    for (const r of bucket)
      if (r.budgetPending) {
        for (const option of r.alternatives ?? []) {
          option.budgetPending = true
          option.tested = r.tested
          option.candidates = r.candidates
        }
      }
  return snapshot
}
