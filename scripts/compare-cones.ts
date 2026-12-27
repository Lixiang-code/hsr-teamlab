// 与网页复用相同的快照，只提取单独交换光锥的 24 组，避免另跑一批样本。
import { readFileSync } from 'node:fs'
import type { Evidence } from '../src/engine/evidence'
const data: Evidence = JSON.parse(
  readFileSync(new URL('../public/evidence.json', import.meta.url), 'utf8'),
)
const rows = data.rows
  .filter((r) => r.key.startsWith('cone-'))
  .map((r) => ({
    id: r.id,
    name: r.team[r.subject],
    support: r.team.filter((_, i) => i !== r.subject),
    grade: r.config.team[r.subject].relicFit!.grade,
    rank: r.config.team[r.subject].rank,
    stage: r.stage,
    current: r.a,
    reference: r.b,
    changePct: r.delta,
    marginPct: r.margin,
  }))
console.log(
  JSON.stringify(
    {
      version: data.version,
      samples: data.rows[0].config.samples,
      seed: data.rows[0].config.seed,
      rows,
    },
    null,
    2,
  ),
)
