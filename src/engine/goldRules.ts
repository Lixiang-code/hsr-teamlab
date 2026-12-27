import type { GoldRule } from './goldTypes'
import { goldRulesEarly } from './goldRulesEarly'
import { goldRulesLate } from './goldRulesLate'

// 辅助的投资也会改变输出位的配速。只列原本有快慢两套配装、且两套服务同一职责的组合。
// 不改变 AI 的目标选择，若增益实际给了别人，试跑中的收益也会相应消失。
const boots: Record<string, [string, string]> = {
  '1204': ['main', 'lord-pull'],
  '1205': ['main', 'advance'],
  '1212': ['main', 'pull'],
  '1213': ['active', 'main'],
  '1308': ['active', 'main'],
  '1401': ['main', 'battery'],
  '1402': ['main', 'advance'],
  '1404': ['main', 'slow'],
  '1405': ['main', 'solo-pull'],
  '1408': ['main', 'advance'],
  '1014': ['main', 'advance'],
  '1507': ['main', 'slow'],
  '1514': ['main', 'pull'],
}
const cross: GoldRule[] = Object.entries(boots).map(([target, [fast, slow]]) => ({
  id: '1101',
  target,
  unlock: { eidolon: 2 },
  before: [fast],
  after: [slow],
  title: '布洛妮娅 E2 · 受拉者换鞋',
  note: '受拉队友行动结束后获得速度增益。对照换鞋前后的首次自然行动与后续拉条，确认战技实际选中了该队友。首动不能预支这次提速。',
  source: 'https://news.17173.com/content/07252025/135105313.shtml',
}))
for (const [target, slow] of [
  ['1220', 'assisted'],
  ['1112', 'bank'],
  ['1305', 'assist'],
  ['1224', 'master-atk'],
]) {
  cross.push({
    id: '1309',
    target,
    unlock: { eidolon: 2 },
    before: ['main'],
    after: [slow],
    title: '知更鸟 E2 · 协奏内换攻击鞋',
    note: '协奏期间额外提速 16%。测试攻击鞋能否保留协奏内出手数，另看协奏前是否错过第一次追击、拜师或挂负面。',
    source: 'https://wiki.hoyolab.com/m/hsr/entry/2366?lang=zh-cn',
  })
}
export const goldRules: GoldRule[] = [...goldRulesEarly, ...goldRulesLate, ...cross]
