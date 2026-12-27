import test from 'node:test'
import assert from 'node:assert/strict'
import type { PairCell, PairResult } from '../src/engine/analysis'
import { preferredPair } from '../src/ui/pairRank'

const cell = (
  ix: number,
  iy: number,
  damage300: number,
  turnsX: number,
  orderRate: number | null,
): PairCell => ({
  ix,
  iy,
  x: 160 + ix,
  y: 155 + iy,
  rawX: 60 + ix,
  rawY: 55 + iy,
  score: 200000 - damage300,
  damage300,
  turnsX,
  turnsY: 4,
  winRate: 0,
  aliveRate: 1,
  stageScore: null,
  clearAV: null,
  orderRate,
})

test('双人配速按目标选择，分开前段、整场、先动率和行动次数', () => {
  const result: PairResult = {
    samples: 4,
    best: 3,
    current: 1,
    cells: [
      cell(-1, -1, 1200, 4, null),
      cell(0, 0, 500, 3, 0.75),
      cell(0, 1, 700, 5, 0.5),
      cell(1, -1, 900, 3, 1),
      cell(1, 0, 1100, 5, 0.5),
      cell(0, -1, 1000, 3, 1),
    ],
  }
  assert.equal(preferredPair(result, 'stage'), 3)
  assert.equal(preferredPair(result, 'damage300'), 0)
  assert.equal(preferredPair(result, 'turns'), 4)
  assert.equal(preferredPair(result, 'order'), 5)
})
test('双人配速同收益优先少改，完全相同保留原配速，先动率缺失不当作 0%', () => {
  const same: PairResult = {
    samples: 4,
    best: 2,
    current: 2,
    cells: [cell(-1, -1, 500, 3, 0), cell(-1, 0, 500, 3, 0), cell(0, 0, 500, 3, 0)],
  }
  for (const goal of ['order', 'damage300', 'turns'] as const)
    assert.equal(preferredPair(same, goal), 2)
  same.cells[2].damage300 = 400
  assert.equal(preferredPair(same, 'damage300'), 1)
  same.cells[1].orderRate = null
  assert.equal(preferredPair(same, 'order'), 0)
  same.cells[0].orderRate = null
  same.cells[2].orderRate = null
  assert.equal(preferredPair(same, 'order'), 2)
  assert.equal(preferredPair(same, 'turns'), 1)
})
