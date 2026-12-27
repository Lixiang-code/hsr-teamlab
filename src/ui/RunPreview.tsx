import { budgetLabel } from './Budget'
import type { RunBudget } from '../engine/budget'
import { Avatar, StatIcon } from './Symbols'
import './legacy-icons.css'
import { stageTag } from '../engine/stages'
import { ArrowRight, Gauge, Play, SlidersHorizontal } from 'lucide-react'
import type { Config, Unit } from '../engine/model'
import { fmt, colors, stat } from './common'
import './manual.css'

export function RunPreview({
  budget,
  cfg,
  team,
  stale,
  precision,
  run,
  comparison,
}: {
  budget: RunBudget
  cfg: Config
  team: Unit[]
  stale: boolean
  precision: number
  run: () => void
  comparison: boolean
}) {
  return (
    <div className="stack run-preview">
      <section className="ready-panel">
        <div className="row ready-caption">
          <SlidersHorizontal size={16} />
          {comparison ? '方案对照' : cfg.strategy === 'auto' ? '官方自动拟合' : '智能寻优'}　·　
          {stageTag(cfg)}　·　
          {budgetLabel(budget)}
          {precision ? ' · 均值误差目标 ±' + stat(precision) + '%' : ''}
        </div>
        <h2>{stale ? '配置已更改' : precision ? '准备预估伤害' : '准备推演'}</h2>
        <p role="status">
          {stale ? '上次结果已失效。' : '可以先调整队伍、装备和配速。'}点击后在本机
          {precision ? '计算伤害预估。' : '开始推演。'}
          {'seconds' in budget &&
            (comparison ? '两个方案共用预算，可提前结束。' : '可提前结束，样本不足时可补时。')}
        </p>
        <button type="button" className="ready-start" onClick={run}>
          <Play size={15} fill="currentColor" />
          {precision
            ? '计算伤害预估'
            : 'seconds' in budget
              ? '开始推演 · ' + budgetLabel(budget)
              : budget.samples === 1
                ? '开始单次推演'
                : '推演 ' + budgetLabel(budget)}
          <ArrowRight size={16} />
        </button>
      </section>
      <section className="card ready-stats">
        <div className="row between wrap">
          <h2>
            <Gauge size={18} />
            面板速览
          </h2>
          <small>战斗前 · 按站位排列</small>
        </div>
        <table aria-label="队伍面板速览">
          <thead>
            <tr>
              <th>角色</th>
              <th>
                <StatIcon name="spd" size={15} />
                速度
              </th>
              <th>
                <StatIcon name="atk" size={15} />
                攻击力
              </th>
              <th>
                <StatIcon name="hp" size={15} />
                生命值
              </th>
              <th>
                <StatIcon name="crit" size={15} />
                暴击率
              </th>
              <th>
                <StatIcon name="cd" size={15} />
                暴击伤害
              </th>
            </tr>
          </thead>
          <tbody>
            {team.map((u, i) => (
              <tr key={u.id}>
                <th>
                  <i style={{ background: colors[i] }} />
                  <Avatar id={u.id} size={25} />
                  {u.c.name}
                </th>
                <td>{stat(u.spd)}</td>
                <td>{stat(u.atk)}</td>
                <td>{stat(u.hp)}</td>
                <td>{stat(u.crit)}%</td>
                <td>{stat(u.cd)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="hint">
          修改面板会即时更新上表。
          {precision
            ? '预估结果会显示平均伤害和波动。'
            : 'samples' in budget && budget.samples === 1
              ? '推演完成后可查看行动时间线。'
              : '批量只保留统计，可按样本编号重放。'}
        </p>
      </section>
    </div>
  )
}
