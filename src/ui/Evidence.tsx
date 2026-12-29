import { displayTerms } from '../engine/displayTerms'
import { useEffect, useState } from 'react'
import { Download, ArrowRight, ExternalLink } from 'lucide-react'
import { querySchema, version, character, resolve } from '../engine/model'
import type { Evidence, EvidenceRow, EvidenceSide } from '../engine/evidence'
import { stat, fmt, download } from './common'
import { getStage, stageTag } from '../engine/stages'
import { Points, scoreUnit, StageInfo } from './Stages'
import { nativeElation } from '../engine/elationBaseStats'
import { coneName } from './ConeFit'
import { rememberQuery } from './sectionHistory'
import './evidence.css'

const number = (v: number | null) => (v === null ? '—' : stat(v))
const signed = (v: number) => (v > 0 ? '+' : '') + stat(v)
export function EvidenceView({ load }: { load: (row: EvidenceRow) => void }) {
  const [rows, show] = useState<EvidenceRow[]>([])
  const groupState = useState('')
  const [error, fail] = useState('')
  const [key, select] = useState(() => new URLSearchParams(location.search).get('study'))
  useEffect(() => {
    const controller = new AbortController()
    fetch('/evidence.json', { signal: controller.signal, cache: 'no-cache' })
      .then(async (res) => {
        const data: Evidence = await res.json()
        if (data.version !== version || !data.rows.length) throw Error()
        show(
          data.rows.map((row) => ({
            ...row,
            title: displayTerms(row.title),
            note: displayTerms(row.note),
          })),
        )
      })
      .catch(() => {
        if (!controller.signal.aborted) fail('未能读取当前版本的配装对照，请刷新页面。')
      })
    return () => controller.abort()
  }, [])
  if (!rows.length || error) return <p role="status">{error || '正在读取对照记录…'}</p>
  const row = rows.find((x) => x.key === key) ?? rows[0]
  const { id, a, b, config, baseline, subject, stage, delta, margin } = row
  const change = (r: EvidenceRow) => {
    const url = new URL(location.href)
    url.searchParams.set('study', r.key)
    rememberQuery(5, url)
    select(r.key)
  }
  const environment = getStage(row.stageId)

  const [filter, pickGroup] = groupState
  const filtered = rows.filter((r) => !filter || r.group === filter)
  const studies = filtered.filter((r) => r.id === id)
  // 同一个候选组合才可以横向比较，换人或交换基准都要分开。
  const siblings = row.decision
    ? rows.filter(
        (r) => r.decision === row.decision && r.a.label === row.a.label && r.b.label === row.b.label,
      )
    : []
  const aMember = config.team[subject],
    bMember = baseline.team[subject]
  const ua = resolve(aMember),
    ub = resolve(bMember)
  const compare = (label: string, left: string | number, right: string | number, bold = false) => (
    <div className={bold ? 'ev-main' : ''}>
      <span>{label}</span>
      <b>{left}</b>
      <b>{right}</b>
    </div>
  )
  const f = (label: string, fn: (s: EvidenceSide) => string | number) => compare(label, fn(a), fn(b))
  const fixed = row.fixed
  const stable = Math.abs(delta) > margin
  const limit = config.samples
  const earlyLabel =
    config.cycles < 3 ? '前 ' + (config.cycles * 100 + 50) + ' 行动值' : '前 300 行动值'
  const earlyInconclusive = Math.abs(row.delta300) <= row.margin300
  const actualStage =
    config.encounter?.challenge ||
    config.encounter?.moc ||
    config.encounter?.waves?.some((w) => w.some((e) => e.enemyId))
  const response = () => {
    if (!querySchema.safeParse({ config, baseline }).success) {
      fail('快照与当前版本不匹配。')
      return
    }
    load(row)
    window.scrollTo(0, 0)
  }
  const families = [...new Set(rows.map((r) => r.group))]
  return (
    <section className="ev" aria-label="固定配装对照">
      <div className="row wrap ev-families" aria-label="对照分类">
        <button
          type="button"
          className="secondary"
          aria-pressed={!filter}
          onClick={() => pickGroup('')}
        >
          全部 · {rows.length}
        </button>
        {families.map((g) => (
          <button
            key={g}
            type="button"
            className="secondary"
            aria-pressed={filter === g}
            onClick={() => {
              pickGroup(g ?? '')
              change(rows.find((r) => r.group === g && r.id === id) ?? rows.find((r) => r.group === g)!)
            }}
          >
            {g} · {rows.filter((r) => r.group === g).length}
          </button>
        ))}
        <a className="ev-entry secondary" href="/?view=lab">
          打开求解器 ↗
        </a>
      </div>
      <div className="ev-picker">
        <label>
          角色
          <select value={id} onChange={(e) => change(filtered.find((x) => x.id === e.target.value)!)}>
            {[...new Set(filtered.map((r) => r.id))].map((k) => (
              <option value={k} key={k}>
                {character(k).name}
              </option>
            ))}
          </select>
        </label>
        <label>
          对照条件
          <select
            value={row.key}
            onChange={(e) => change(studies.find((x) => x.key === e.target.value)!)}
          >
            {studies.map((r) => (
              <option key={r.key} value={r.key}>
                {r.title} · {r.stageId ? r.stage : r.stage.split(' · ')[0]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="ev-grid">
        <div className="ev-read">
          <div className="ev-tag">
            版本 {version}　/　拟合自动　/　{limit} 对样本
          </div>
          <h2>{row.title}</h2>
          <div className="ev-tag">
            {row.group} · {row.axis}
          </div>
          <p className="ev-crew">{row.team.join(' · ')}</p>
          {row.referenceTeam && row.referenceTeam[subject] !== row.team[subject] && (
            <p>基准队伍　{row.referenceTeam.join(' · ')}</p>
          )}
          <div className="ev-outcome">
            <small>{earlyLabel} 全队均伤差</small>
            <strong>{signed(row.delta300)}%</strong>
            <p>
              {fmt(a.damage300)} 对 {fmt(b.damage300)}
              <br />约 95% 配对区间 {signed(row.delta300 - row.margin300)}% 至{' '}
              {signed(row.delta300 + row.margin300)}%。{earlyInconclusive ? '方向未定。' : null}
              {config.cycles < 3 ? '原窗口不足 300 行动值。' : null}
            </p>
            {row.scoreDiff != null && row.scoreMargin != null && (
              <div className="ev-follow">
                <small>{scoreUnit(environment)}差</small>
                <strong>
                  {environment?.mode === 'king' && environment?.hard
                    ? signed(100 * row.scoreDiff) + ' 个百分点'
                    : signed(row.scoreDiff)}
                </strong>
                <p>
                  {row.scoreMargin === 0 ? (
                    '本组配对分差相同。'
                  ) : environment?.mode === 'king' ? (
                    '仅比较本组战果。'
                  ) : (
                    <>
                      配对半宽约 {stat(row.scoreMargin)} 分。
                      {Math.abs(row.scoreDiff) <= row.scoreMargin ? '方向未定。' : ''}
                    </>
                  )}
                </p>
              </div>
            )}
            {config.cycles >= 3 && (
              <div className="ev-follow">
                <small>{fixed ? '全程全队均伤差' : '通关场数 · 方案 / 基准'}</small>
                <strong>{fixed ? signed(delta) + '%' : a.cleared + ' / ' + b.cleared}</strong>
                {fixed ? (
                  <p>
                    约 95% 配对区间 {signed(delta - margin)}% 至 {signed(delta + margin)}%。
                    {stable
                      ? '本组' + (delta > 0 ? '方案' : '基准') + '占优。'
                      : '区间跨过零，方向未定。'}
                    <br />
                    {limit} 对中有 {row.wins} 对方案伤害更高。
                  </p>
                ) : (
                  <p>
                    {row.matched
                      ? '双方均通关 ' +
                        row.matched +
                        ' 对。方案平均' +
                        (row.timeSaved! >= 0 ? '节省 ' : '多用 ') +
                        stat(Math.abs(row.timeSaved!)) +
                        ' 行动值。'
                      : '没有双方均通关的样本，无法比较用时。'}
                    击杀截断会影响总伤害。
                  </p>
                )}
              </div>
            )}
          </div>
          {siblings.length > 1 && (
            <section className="ev-scenes" aria-label="同一取舍的不同环境">
              <h3>同一取舍 · {siblings.length} 个环境</h3>
              <p>
                {a.label} 对 {b.label}
              </p>
              <div>
                <span>切换环境</span>
                <span>前 300 行动值</span>
                <span>成绩差</span>
              </div>
              {siblings.map((r) => {
                const env = getStage(r.stageId)
                const points = r.scoreDiff
                const label =
                  points == null
                    ? '—'
                    : env?.mode === 'king'
                      ? env.hard
                        ? signed(points * 100) + ' 个百分点'
                        : signed(points) + ' 星'
                      : signed(points) + ' 分'
                const uncertain = Math.abs(r.delta300) <= r.margin300
                return (
                  <button
                    type="button"
                    key={r.key}
                    aria-pressed={r === row}
                    onClick={() => {
                      if (filter && r.group !== filter) pickGroup('')
                      change(r)
                    }}
                  >
                    <span>{r.stage}</span>
                    <b className={uncertain ? '' : r.delta300 > 0 ? 'gain' : 'loss'}>
                      {signed(r.delta300)}%{uncertain ? ' *' : ''}
                    </b>
                    <span>{label}</span>
                  </button>
                )
              })}
              <small>
                均为方案相对基准的差值。*
                表示前段均伤差的配对区间跨零。成绩差按关卡规则计，点击一行查看详情。
              </small>
            </section>
          )}
          <p>{row.note}</p>
          {environment && <StageInfo stage={environment} choice={config.encounter?.challengeChoice} />}
          {row.decision && (
            <a
              className="link"
              href={
                '/?view=lab&fixed=1&decision=' +
                row.decision +
                '&stage=' +
                row.stageId +
                (config.encounter?.challengeChoice ? '&choice=' + config.encounter.challengeChoice : '')
              }
            >
              用这组候选比较其他环境 ↗
            </a>
          )}
          <p>
            {stage} · {config.enemyLevel} 级 · {stageTag(config)} · 种子 {config.seed}
          </p>
          <div className="row wrap">
            <button type="button" className="primary" onClick={response}>
              载入两套配置 <ArrowRight size={15} />
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() =>
                download('配装对照-' + row.key + '.json', JSON.stringify({ config, baseline }, null, 2))
              }
            >
              <Download size={15} />
              导出对照
            </button>
          </div>
          <a href={row.source} target="_blank" rel="noreferrer">
            查看参考资料 <ExternalLink size={13} />
          </a>
          {row.teamSource && (
            <a style={{ marginLeft: 14 }} href={row.teamSource} target="_blank" rel="noreferrer">
              配队依据 ↗
            </a>
          )}
        </div>
        <div className="ev-metrics" aria-label="配装指标">
          {compare('场均指标', '方案', '基准', true)}
          {compare('选择', a.label, b.label)}
          {(config.team.some((m) => m.exRank) || baseline.team.some((m) => m.exRank)) &&
            compare(
              '奇缘星魂',
              config.team
                .filter((x) => x.exRank)
                .map((x) => character(x.id).name)
                .join('、') || '关闭',
              baseline.team
                .filter((x) => x.exRank)
                .map((x) => character(x.id).name)
                .join('、') || '关闭',
            )}
          {(a.exCount != null || b.exCount != null) &&
            f('奇缘相关攻击', (v) => stat(v.exCount ?? 0) + ' 次')}
          {(a.lordHits != null || b.lordHits != null) &&
            f('神君主命中', (v) => stat(v.lordHits ?? 0) + ' 段')}
          {aMember.id !== bMember.id && compare('比较位置', ua.c.name, ub.c.name)}
          {environment && scoreUnit(environment) && (
            <div className="ev-main">
              <span>{scoreUnit(environment)}</span>
              <b>
                <Points stage={environment} value={a.score} />
              </b>
              <b>
                <Points stage={environment} value={b.score} />
              </b>
            </div>
          )}
          {f('全员存活率', (v) => stat(v.alive * 100) + '%')}
          {f('首次击破行动值', (v) => number(v.firstBreak))}
          {f('击杀数', (v) => stat(v.kills))}
          {aMember.mode === 'gear' &&
            compare(
              '光锥',
              coneName(aMember.cone) + ' 叠' + aMember.rank,
              coneName(bMember.cone) + ' 叠' + bMember.rank,
            )}
          {compare('面板速度', stat(a.spd), stat(b.spd))}
          {aMember.id === '1506' &&
            bMember.id === '1506' &&
            f('面板速度转欢愉度', (v) => stat(nativeElation(id, v.spd, 0, 0, 0)) + '%')}
          {id === '1004' && compare('效果命中', stat(ua.ehr) + '%', stat(ub.ehr) + '%')}
          {compare(
            '暴击 / 暴伤',
            stat(ua.crit) + '% / ' + stat(ua.cd) + '%',
            stat(ub.crit) + '% / ' + stat(ub.cd) + '%',
          )}
          {compare('攻击力', stat(ua.atk), stat(ub.atk))}
          {compare('能量恢复效率', stat(ua.err) + '%', stat(ub.err) + '%')}
          {compare(earlyLabel + ' 伤害', fmt(a.damage300), fmt(b.damage300), true)}
          {compare('全程全队伤害', fmt(a.damage), fmt(b.damage), true)}
          {f('本人伤害', (v) => fmt(v.personal))}
          {f('本人回合', (v) => stat(v.turns))}
          {f('终结技次数', (v) => stat(v.ults))}
          {f('首次大招行动值', (v) => number(v.first) + ' (' + v.firstCount + '/' + limit + ')')}
          {f('第二次大招行动值', (v) => number(v.second) + ' (' + v.secondCount + '/' + limit + ')')}
          {f('攻击事件 / 段数', (v) => stat(v.attacks) + ' / ' + stat(v.segments))}
          {id === '1302' && f('90 / 180 能量档', (v) => stat(v.shortUlt) + ' / ' + stat(v.longUlt))}
          {id === '1504' && f('追击次数', (v) => stat(v.follows))}
          {id === '1213' && f('三阶普攻', (v) => stat(v.full))}
          {id === '1004' && f('失重覆盖', (v) => (v.weight === null ? '—' : stat(v.weight) + '%'))}
          {f('队友终结技', (v) => stat(v.teamUlts))}
          {actualStage && f('通关行动值', (v) => number(v.clearAV))}
        </div>
      </div>
      <details>
        <summary>如何解读这 {limit} 对样本</summary>
        <p>
          前 300 行动值统计开战起至累计行动值小于 300
          的伤害，换波和转阶段不清零。提前结束就停在实际结果。其余次数指标按全程计算。首次击破时间仅统计发生过击破的场次。两侧使用相同战场和样本种子。换人时整套替换该位置的配装，其余队员不变。装备用确定性的预算期望，固定面板案例直接输入指定属性。大招时点只平均实际施放的样本，括号里是施放场数。攻击事件按本人有命中记录的动作计，段数按回放命中段数相加。失重覆盖只统计队友攻击前主目标已失重的比例。
        </p>
        <p>
          伤害差和配对 t
          区间均除以基准均伤。区间只衡量抽样波动，无法覆盖机制与自动策略误差。参考资料用于确定角色搭配或机制，表中数据由模拟器计算。奇缘按双方独立开关计算。景元的奇缘相关攻击统计神君，黄泉和饮月只计各自新增追击。换人、换敌或改变轮数后需要重新比较。
        </p>
      </details>
    </section>
  )
}
