import assert from 'node:assert/strict'
import test from 'node:test'
import { planFor } from '../src/engine/relicPlans'
import { gearFocus } from '../src/ui/gearFocus'

const panel = [
  'hp',
  'atk',
  'def',
  'spd',
  'crit',
  'cd',
  'err',
  'break',
  'ehr',
  'res',
  'heal',
  'bonus',
].map((key) => ({ key }))
const memory = planFor('8007', 'main', '中')
const keys = (focus: ReturnType<typeof gearFocus>) => focus.partyRows(panel).map((item) => item.key)

test('中配记忆主补暴伤和生命，生命与抵抗同分时沿用面板顺序', () => {
  const focus = gearFocus(memory)
  assert.deepEqual(keys(focus), ['spd', 'err', 'cd', 'hp'])
  assert.equal(focus.attrs('hp', true)['data-emphasis'], 'medium')
})

test('补齐按当前方案评分，优先级高于面板顺序，速度只出现一次', () => {
  const focus = gearFocus({ ...memory, weights: { spd: 10, hpPct: 2, defPct: 4, res: 5 } })
  assert.deepEqual(keys(focus), ['spd', 'err', 'res', 'def'])
})

test('四项重点之外的速度也保留，五项全显示', () => {
  const focus = gearFocus({ ...memory, weights: { hpPct: 10, atkPct: 9, cd: 8, crit: 7, spd: -10 } })
  assert.deepEqual(keys(focus), ['spd', 'hp', 'atk', 'crit', 'cd'])
})
