// 对照试探和正式试算分开。固定站位、增益、星魂与副属性预算，逐个编号对比。
import { readFileSync } from 'node:fs'
import { shot } from './boardRound'
import { seasonOrder } from '../src/engine/seasonRanking'
import { getTarget } from './scoutSearch'
import { benchGrades, buildParty } from '../src/engine/teamBench'
import { resolve } from '../src/engine/model'
import { survivalLabel } from '../src/engine/survivalGear'
import type { survivalStudy } from './scout-survival'
const n = Number(process.argv[3] ?? 6)
if (!Number.isSafeInteger(n) || n < 1 || n > 1000) throw Error('样本数应在 1 到 1000 之间')
const source: ReturnType<typeof survivalStudy> = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const results = source.survival.map(({ node, tier, line, roles, choice }) => {
  const { $survival, ...ordinary } = roles
  const t = getTarget(node)
  const variants = [ordinary, roles].map((fit) => {
    const unit = resolve(buildParty({ ...line, roles: fit }, node, benchGrades[tier]).team[0])
    const runs = Array.from({ length: n }, (_, i) => shot(line, tier, fit, node, i, choice))
    const best = runs.reduce((a, b) => (seasonOrder(t, a, b) <= 0 ? a : b))
    return {
      hp: unit.hp,
      def: unit.def,
      atk: unit.atk,
      best: best.bestAV,
      turn: best.bestTurn,
      clear: runs.filter((r) => r.bestAV !== null).length,
      intact: runs.filter((r) => r.intact && r.bestAV !== null).length,
      mean300: runs.reduce((a, b) => a + b.damage300, 0) / n,
    }
  })
  return { node, tier, line: line.id, ordinary, swap: survivalLabel($survival), choice, variants }
})
console.log(JSON.stringify({ samples: n, results }, null, 2))
