// 从「我的方案」导出的配装只作输入，stdout 每行一组同号试验，不重写输入或榜单。
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { configSchema } from '../src/engine/model'
import { readBox } from '../src/ui/boxSession'
import { personalPicks } from './box-cone-picks'
import { probe } from './box-cone-trials'
const { values: v } = parseArgs({
  options: {
    box: { type: 'string' },
    team: { type: 'string' },
    reserve: { type: 'string', multiple: true },
    slot: { type: 'string' },
    suggest: { type: 'boolean' },
    priority: { type: 'boolean' },
    scores: { type: 'string', default: 'public/box-cone-scores.json' },
    target: { type: 'string' },
    n: { type: 'string', default: '6' },
    start: { type: 'string', default: '0' },
  },
})
if (!v.box || !v.team)
  throw Error(
    '需要 --box 备份路径 --team 配置路径，可选 --reserve 其他队配置 --slot 1至4 --n 每批样本数 --start 首个编号',
  )
const read = (file: string) => readFileSync(file, 'utf8')
const plan = (file: string) => configSchema.parse(JSON.parse(read(file)).config)
const session = readBox(read(v.box))
if (!session) throw Error('BOX 备份校验失败')
const config = plan(v.team)
const reserve = (v.reserve ?? []).map(plan)
const slots = v.slot === undefined ? [0, 1, 2, 3] : [Number(v.slot) - 1]
if (v.suggest && v.priority) throw Error('请选择查看建议或按建议试穿')
const scores = v.suggest || v.priority ? JSON.parse(read(v.scores)) : undefined
for (const focus of slots) {
  const suggestions = scores
    ? personalPicks(scores, session.box, config, focus, reserve, v.target)
    : undefined
  if (v.suggest) {
    console.log(JSON.stringify(suggestions))
    continue
  }
  console.log(
    JSON.stringify(
      probe({
        config,
        focus,
        only: suggestions ? new Set(suggestions.shortlist) : undefined,
        box: session.box,
        reserve,
        n: Number(v.n),
        start: Number(v.start),
      }),
    ),
  )
}
