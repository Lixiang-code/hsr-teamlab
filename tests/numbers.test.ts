import assert from 'node:assert/strict'
import test from 'node:test'
import { numberText, numericField } from '../src/ui/numbers'
test('数值详情保留分组，英文字母及汉字均到十个单位才进位', () => {
  for (const [n, english, chinese] of [
    [2000, '2,000', '2,000'],
    [9999, '9,999', '9,999'],
    [10000, '10K', '10,000'],
    [12870, '12.9K', '12,870'],
    [60000, '60K', '60,000'],
    [99999, '100K', '99,999'],
    [100000, '100K', '10万'],
    [162500, '162.5K', '16.3万'],
    [1e6, '1000K', '100万'],
    [1e7, '10M', '1000万'],
    [1e8, '100M', '10000万'],
    [1e9, '1000M', '10亿'],
    [1e10, '10G', '100亿'],
    [-1234567890, '-1234.6M', '-12.3亿'],
  ] as const) {
    assert.equal(numberText(n, 'latin'), english)
    assert.equal(numberText(n, 'han'), chinese)
    assert.equal(numberText(n, 'detail'), n.toLocaleString('zh-CN'))
  }
  assert.equal(numberText(10.3, 'han', 1, true), '10.3')
  assert.equal(numberText(100.02, 'latin', 3), '100.02')
  assert.equal(numericField(628921.33), '628921.3')
})
