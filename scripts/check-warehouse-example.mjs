// 从仓库根目录执行 node --import tsx scripts/check-warehouse-example.mjs。只读本地配置，不需要榜单服务。
import { lineupById } from '../src/engine/lineups.ts'
import { resolve } from '../src/engine/model.ts'
import { optimize, run } from '../src/engine/rotation.ts'
import { benchSamples, benchSeed, prepareParty } from '../src/engine/teamBench.ts'

const cases = [
  {
    id: 'yunli-ash-song',
    stage: 'pf-2028-4-third',
    grade: '高',
    roles: { '#1512': '6' },
    choice: 'delirium',
    trace: 5,
  },
  {
    id: 'rush-fei-cipher',
    stage: 'pf-2028-4-lower',
    grade: '高',
    roles: { 1504: 'support', '#1220': '6', '#1504': '1', '#1406': '1' },
    choice: 'delirium',
    trace: 6,
  },
  {
    id: 'moze-ash',
    stage: 'as-3023-4-3',
    grade: '极高',
    roles: { 1223: 'refresh' },
    choice: '3111093',
  },
]

for (const { id, stage, grade, roles, choice, trace } of cases) {
  const line = lineupById.get(id)
  const base = prepareParty({ ...line, roles }, grade)(stage, choice)
  const top = grade === '极高'
  const rows = []
  for (const rank of [undefined, 0, top ? 5 : 1]) {
    const cfg = rank === undefined ? base : { ...base, warehouse: { moon: top, wall: top, aha: rank } }
    const units = cfg.team.map(resolve)
    const plan = optimize(cfg, units)
    const row = { 条件: rank === undefined ? '无仓库技' : rank ? '阿哈叠' + rank : '阿哈无锥' }
    const scores = Array.from({ length: benchSamples }, (_, i) => {
      const detail = trace === i + 1
      const result = run(cfg, units, plan, i, detail)
      if (detail) {
        const first = result.events.find((e) => e.frame?.elation?.source === '自然行动')
        row['第' + trace + '场首次自然时刻'] = first?.av.toFixed(1) ?? '未触发'
      }
      return result.combat.stageScore
    })
    scores.forEach((s, i) => (row['第' + (i + 1) + '场'] = s))
    rows.push({ ...row, 最高: Math.max(...scores) })
  }
  console.log(
    line.name,
    stage,
    top ? '顶配两组阿哈方案均开启月茧和防火墙' : '高配单项补测',
    '种子',
    benchSeed,
  )
  console.table(rows)
}
