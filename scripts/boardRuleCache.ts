// 一代缓存对应一份可追溯的规则快照。无来源的旧日志只能作为名册来源。
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Spec } from './boardRound'
import {
  readRuleSnapshot,
  readRuleSourceHash,
  type RuleSnapshot,
  type RuleScope,
} from './boardRuleScope'

export const ruleFile = 'battle-rules.json'
export type RuleRecord = {
  jobId: string
  snapshot: RuleSnapshot
  inputs: Record<string, string>
  scope?: RuleScope
}
export function inputDigest(s: Spec) {
  const { id, team, roles, style, ex, focus } = s.line
  return createHash('sha256')
    .update(JSON.stringify([id, team, roles, style, ex, focus, s.g, s.options, s.paused]))
    .digest('hex')
}
export const inputKey = (s: Spec) => s.line.id + '-' + s.g
export function ruleRecord(
  jobId: string,
  snapshot: RuleSnapshot,
  specs: Spec[],
  scope?: RuleScope,
): RuleRecord {
  return {
    jobId,
    snapshot,
    inputs: Object.fromEntries(specs.map((s) => [inputKey(s), inputDigest(s)])),
    scope,
  }
}
export function saveRules(dir: string, record: RuleRecord) {
  const file = join(dir, ruleFile)
  writeFileSync(file + '.tmp', JSON.stringify(record) + '\n')
  renameSync(file + '.tmp', file)
}
export function readRules(dir: string): RuleRecord | undefined {
  const file = join(dir, ruleFile)
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'))
}
export function guardRules(dir: string, required = process.env.BOARD_REQUIRE_RULES === '1') {
  const record = readRules(dir)
  if (!record) {
    if (required) throw Error('正式缓存缺少战斗规则指纹，禁止追加或发布')
    return
  }
  if (
    !record.snapshot?.sourceHash ||
    (record.snapshot.sourceHash !== readRuleSourceHash() &&
      record.snapshot.hash !== readRuleSnapshot().hash)
  )
    throw Error('战斗规则源码已变化，请用独立目录运行 boards auto，禁止在旧缓存上续算或发布')
  if (
    [
      'BOARD_SPRINT_CACHE',
      'BOARD_NODE_REPLAYS',
      'BOARD_ROLE_CACHE',
      'BOARD_BASE_CACHE',
      'BOARD_LOWER_CACHE',
    ].some((k) => process.env[k])
  )
    throw Error('有规则指纹的榜单不能叠加旧版外部成绩')
  return record
}
