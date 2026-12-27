// 本地校验真实出手记录。固定对照首条样本，不从多个样本中事后挑选最接近的一条。
import { readFileSync } from 'node:fs'
import { querySchema } from '../src/engine/model'
import { analyze } from '../src/engine/analysis'
import { autoVersion } from '../src/engine/auto'
import { auditDecisions, decisionCsv, parseObservations } from '../src/engine/compare'
const [source, observations, side = 'upper'] = process.argv.slice(2)
if (!source || !['upper', 'lower'].includes(side))
  throw Error('请提供配置 JSON、实测 CSV 或 --export，双队配置可追加 upper 或 lower')
const q = querySchema.parse(JSON.parse(readFileSync(source, 'utf-8')))
if (q.pair || q.baseline || q.scan) throw Error('请提供单队或上下半的配置')
if (side === 'lower' && !q.hall) throw Error('没有配置下半')
q.config.samples = 1
const result = analyze(q)
const events = (side === 'lower' ? result.hall!.lower : result.report).first.events
if (!observations || observations === '--export') process.stdout.write(decisionCsv(events))
else {
  const records = parseObservations(readFileSync(observations, 'utf-8'), true)
  const report = auditDecisions(records, events)
  console.log(
    JSON.stringify(
      {
        autoVersion,
        side,
        seed: q.config.seed,
        strategy: q.config.strategy,
        selectedMethod: events.find((e) => e.decision)?.decision?.method,
        ...report,
      },
      null,
      2,
    ),
  )
}
