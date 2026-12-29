// 只由 board-control fork，进程内复用角色表、候选分支和战斗模块。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadLog, specs, storeLog } from './boardRound'
import { boardTask, type Control, type Job } from './boardPlan'

const directory = process.env.BOARD_CACHE
if (!directory || !process.send) throw Error('请从 board-control 启动计算进程')
const cache = directory
const list = specs()
const control: Control = JSON.parse(readFileSync(join(cache, 'control.json'), 'utf8'))
const evaluate = boardTask(control)

process.on('disconnect', () => process.exit(0))
process.on('message', ({ index, round, kit }: Job) => {
  try {
    const spec = list[index]
    if (!spec || spec.index !== index || !spec.options[kit]) throw Error('配装编号无效')
    const log = loadLog(cache, spec)
    const result = evaluate(spec, log, round, kit)
    if (result.runs || result.changed) storeLog(cache, log)
    process.send?.(result)
  } catch (e) {
    process.send?.({ runs: 0, error: e instanceof Error ? e.message : String(e) })
  }
})
