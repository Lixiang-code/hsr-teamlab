// 从已校验的公开评分生成独立 HTML，不读取任何玩家文件。开源版本可以不装图标。
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { chars, cones, version } from '../src/engine/model'
import { coneCategory } from '../src/engine/personalBox'
import { rolePlans } from '../src/engine/relicPlans'
import { ratingStages } from '../src/engine/stages'
import { type BoxConeTable, coneScoreKey } from '../src/engine/boxConeScores'
import { referenceTeam } from './box-cone-trials'

const [file, source = 'public/box-cone-scores.json'] = process.argv.slice(2)
if (!file?.endsWith('.html')) throw Error('请指定仓库外的 HTML 文件，例如 /tmp/cones.html')
const scores: BoxConeTable = JSON.parse(readFileSync(source, 'utf8'))
if (!scores.complete || scores.schema !== 1 || scores.version !== version)
  throw Error('请先更新公开评分表')
function icon(path: string) {
  for (const format of ['webp', 'png']) {
    const name = 'public/icons/' + path + '.' + format
    if (existsSync(name))
      return 'data:image/' + format + ';base64,' + readFileSync(name).toString('base64')
  }
  return ''
}
const stages = ratingStages.map((s) => s.id)
const heroes = chars.map(({ id, name, path, element }) => ({
  id,
  name,
  path,
  element,
  icon: icon('face/' + id) || icon('character/' + id),
  roles: rolePlans[id].map(({ key, title }) => {
    const teams = stages.map((s) => {
      const ref = referenceTeam(id, s, key)
      if (ref.lineup !== scores.groups[coneScoreKey(id, key, s)][0]) throw Error('请更新参考队 ' + id)
      return ref.config.team.map((m) => [m.id, m.eidolon ?? 0, m.cone, m.rank])
    })
    return { key, title, teams }
  }),
}))
const items = Object.fromEntries(
  cones
    .filter((c) => coneCategory(c.id))
    .map((c) => [
      c.id,
      {
        name: c.name,
        category: coneCategory(c.id),
        icon: icon('cone/' + c.id),
        stats: [c.hp, c.atk, c.def],
      },
    ]),
)
const payload = JSON.stringify({ scores, stages, heroes, items }).replaceAll('<', '\\u003c')
const template = readFileSync(new URL('./box-cone-report.html', import.meta.url), 'utf8')
writeFileSync(
  file,
  template.replace('<!--DATA-->', () => payload),
)
console.log('光锥评分报告', file)
