import { writeFileSync } from 'node:fs'
import { chars, version } from '../src/engine/model'
import { kitNotes } from '../src/engine/coverage'
import { techniques } from '../src/engine/techniques'
import { scenarios } from '../src/engine/presets'
const rows = [
  '# 1.x 至 4.x 角色机制逐项核对',
  '',
  '引擎 ' +
    version +
    '。按首次上线版本排列。每行列出当前推演中的主要机制和已知偏差，角色使用 80 级、满行迹和已录入的强化形态。星魂 E0 至 E6 可调，完整逐阶说明见[星魂参数](eidolons.md)及网页队员配置。实测准确性须按版本、角色、装备与环境分开判断。',
  '',
  '[独立奇缘星魂](ex-rank.md) · [配装定位、光锥和对照](loadouts.md) · [默认遗器和整套预算](relic-expectation.md) · [社区录像与时序](field.md) · [4.x 角色与欢愉](planarcadia.md) · [4.x 星魂顺序与助战](order4.md) · [4.x 分段](segments4.md) · [4.x 自动决策](auto4.md) · [4.x 敌人](enemies4.md) · [3.x 触发顺序](order3.md) · [3.x 分段](segments3.md) · [3.x 自动决策](auto3.md) · [2.x 逐段、时序及自动决策](order2.md) · [技能倍率与来源](profiles.md) · [战前秘技](techniques.md) · [分段权重](weights.md) · [装备效果](loadout.md) · [验收口径](validation.md)',
  '',
  '| 首发 | 角色 | 推演中的效果 | 秘技 | 待核与限制 |',
  '| --- | --- | --- | --- | --- |',
]
for (const c of [...chars].sort((a, b) => a.release.localeCompare(b.release))) {
  const t = techniques[c.id],
    k = kitNotes[c.id]
  rows.push(
    '| ' +
      [c.release, c.name, k.active, t.summary, k.limits + ' ' + (t.limits ?? '')]
        .map((s) => s.trim().replaceAll('|', '／'))
        .join(' | ') +
      ' |',
  )
}
rows.push(
  '',
  '## 可复算示例',
  '',
  '使用下表的网页链接打开临时方案，也可以在项目根目录运行 `npm run --silent simulate -- examples/vonwacq.json`。',
  '',
  '| 公开入口 | 观察点 | 输入 |',
  '| --- | --- | --- |',
)
for (const s of scenarios)
  rows.push(
    '| [' +
      s.name +
      '](http://127.0.0.1:8897/?case=' +
      s.key +
      ') | ' +
      s.info +
      ' | [JSON](../examples/' +
      s.key +
      '.json) |',
  )
writeFileSync(new URL('../docs/coverage.md', import.meta.url), rows.join('\n') + '\n')
