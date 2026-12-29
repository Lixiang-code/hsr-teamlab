import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultConfig } from '../src/engine/model'
import { sameWarehouse, warehouseLabel, withoutWarehouse } from '../src/ui/warehouseDisplay'

const top = { moon: true, wall: true, aha: 0 } as const
test('仓库技说明区分无光锥、专锥和上阵阿哈，不把 0 当成未持有', () => {
  assert.match(warehouseLabel(top), /遐蝶.*银狼 LV.999.*阿哈无光锥/)
  assert.match(warehouseLabel({ ...top, aha: 5 }), /专锥叠影 5/)
  assert.equal(warehouseLabel({ moon: false, wall: false, aha: 1 }), '阿哈专锥叠影 1')
  assert.match(warehouseLabel(top, true), /阿哈按上阵配装/)
  assert.doesNotMatch(warehouseLabel(top, true), /无光锥/)
  assert.equal(warehouseLabel({ moon: true, wall: false }), '遐蝶')
})

test('乐观与正式配置需要同一仓库技。切队后清除条件且不改原始配置', () => {
  const base = defaultConfig()
  const active = { ...base, warehouse: top }
  assert.equal(sameWarehouse(undefined, undefined), true)
  assert.equal(sameWarehouse(top, { ...top }), true)
  assert.equal(sameWarehouse(top, { ...top, aha: 5 }), false)
  assert.equal(sameWarehouse(top, { moon: true, wall: true }), false)
  assert.equal(sameWarehouse(top, undefined), false)
  assert.equal(withoutWarehouse(base), base)
  assert.deepEqual(withoutWarehouse(active), base)
  assert.equal(active.warehouse, top)
})
