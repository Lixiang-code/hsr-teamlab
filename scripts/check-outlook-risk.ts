// 按队伍编号固定四折。每个留出批次只看乐观未达标队，各取一个抽查名额，最后才揭晓正式成绩。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { seasonOrder, type SeasonSnapshot } from '../src/engine/seasonRanking'
import { meets } from '../src/engine/seasonLife'
import { seasonTargets } from '../src/engine/seasonTargets'
import { lineups } from '../src/engine/lineups'
import { readRegistry } from './boardRoster'
import { pairedMisses, reviewPriority } from './scoutRisk'
const dir = process.argv[2]
if (!dir) throw Error('请提供同一已发布批次的 season 子目录')
readRegistry(process.env.BOARD_CACHE)
function key(id: string) {
  let n = 0
  for (const x of id) n = (n * 31 + x.charCodeAt(0)) >>> 0
  return n
}
const result = () => ({ pairedMisses: 0, recoverable: 0, audits: 0, swapped: 0, before: 0, after: 0 })
const total = result()
const modes = new Map<string, ReturnType<typeof result>>()
for (const target of seasonTargets) {
  const data: SeasonSnapshot = JSON.parse(readFileSync(join(dir, target.id + '.json'), 'utf8'))
  const mode = modes.get(target.mode) ?? result()
  modes.set(target.mode, mode)
  for (let tier = 0; tier < data.rows.length; tier++) {
    const all = pairedMisses(target, tier, data, lineups)
    for (const a of [mode, total]) {
      a.pairedMisses += all.length
      a.recoverable += all.filter((r) => meets(target, r)).length
    }
    for (let fold = 0; fold < 4; fold++) {
      const train = all.filter((r) => key(r.id) % 4 !== fold)
      const test = all.filter((r) => key(r.id) % 4 === fold).sort((a, b) => key(a.id) - key(b.id))
      const priority = reviewPriority(target, train)
      for (let i = 0; i < test.length; i += 6) {
        const cases = test
          .slice(i, i + 6)
          .map((r) => ({ best: r.optimistic!, normal: r }))
          .sort((a, b) => seasonOrder(target, a.best, b.best))
        const offset = fold + tier + i / 6
        const original = cases[offset % cases.length]
        const selected = priority?.(cases, offset) ?? original
        for (const a of [mode, total]) {
          a.audits++
          a.swapped += Number(original !== selected)
          a.before += Number(meets(target, original.normal))
          a.after += Number(meets(target, selected.normal))
        }
      }
    }
  }
}
if (!total.pairedMisses) throw Error('没有可比的同号乐观和正式成绩')
console.log(JSON.stringify({ total, modes: Object.fromEntries(modes) }, null, 2))
