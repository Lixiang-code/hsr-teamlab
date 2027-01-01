import assert from 'node:assert/strict'
import { battleSchema } from '../../scripts/boardRound'
import type { BenchData, Trial } from '../../src/engine/teamBench'
import calibration from './pre-replay-calibration.json'

// 仅 c0e33bb31e20 这批旧榜有两份读数。未发生变化的抽查仍逐项对照随包成绩。
// 旧值来自 source 的同号复放，新值只作回归基准，不能用于发布或证明实战准确度。
const cases: Record<string, { record: unknown; replay: unknown }> = calibration.cases
type Stamp = BenchData['stamp']
const sameBatch = (stamp: Stamp) => stamp === calibration.stamp && battleSchema === calibration.engine

export function checkBoardReplay(stamp: Stamp, key: string, record: unknown, replay: unknown) {
  const pair = sameBatch(stamp) && cases[key]
  if (pair) assert.deepEqual({ record, replay }, pair, key)
  else assert.deepEqual(replay, record, key)
}

// 仓库技会覆盖获胜列。旧榜排序必须用同一版的关闭仓库技成绩验证。
// 同时对当前引擎开、关两次复算做精确断言，避免用新规则的分数和旧候选混排。
export function checkWarehouseReplay<T extends Trial | number>(
  stamp: Stamp,
  key: string,
  record: T,
  without: T,
  enabled: T,
): T {
  const pairs = calibration.warehouse
  if (sameBatch(stamp) && Object.hasOwn(pairs, key)) {
    const pair = pairs[key as keyof typeof pairs]
    assert.deepEqual(record, pair.record, key)
    assert.deepEqual({ with: enabled, without }, pair.replay, key)
    return pair.without as T
  }
  assert.deepEqual(enabled, record, key)
  return without
}
