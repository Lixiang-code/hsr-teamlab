// 默认图鉴初筛。仅向 stdout 输出逐行 JSON，允许按形态分批生成。
import { chars } from '../src/engine/model'
import { probe, referenceTeam } from './box-cone-trials'
const [stage = 'rating-moc', batch = '3', ...only] = process.argv.slice(2)
if (only.some((id) => !chars.some((c) => c.id === id))) throw Error('角色形态不存在')
for (const { id } of chars) {
  if (only.length && !only.includes(id)) continue
  console.log(
    JSON.stringify(
      probe({
        ...referenceTeam(id, stage),
        start: Number(process.env.STUDY_START ?? 0),
        n: Number(batch),
      }),
    ),
  )
}
