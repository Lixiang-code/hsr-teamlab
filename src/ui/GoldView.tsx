import { useState } from 'react'
import {
  Coins,
  Download,
  Play,
  Settings2,
  Square,
  ChevronRight,
  ChevronLeft,
  Check,
} from 'lucide-react'
import type { GoldGoal, GoldItem, GoldRequest, GoldSpend } from '../engine/goldTypes'
import type { GoldResult } from '../engine/gold'
import { goldConfig, goldMenu, goldPackages, defaultGoldItems } from '../engine/goldMenu'
import { character, resolve, type Config, type Member } from '../engine/model'
import { roleFor } from '../engine/relicPlans'
import { planCatalog } from '../engine/relicPlanData'
import { statNames } from '../engine/relicTypes'
import { gradeLabel } from '../engine/gradeStars'
import { itemName } from '../engine/gearChoices'
import { eidolonData } from '../engine/eidolonData'
import { starNotes } from '../engine/starNotes'
import { battleLimit } from '../engine/stages'
import { softTargets } from '../engine/budget'
import { memberCode } from './investment'
import { useStudyWorker } from './useStudyWorker'
import { activeStage, Points, stageTitle, scoreUnit } from './Stages'
import { BudgetSelect, budgetLabel, useBudget } from './Budget'
import { fmt, stat, Modal, download } from './common'
import { Avatar, Hint, ConeIcon } from './Symbols'
import { coneConflicts } from '../engine/coneAllocation'
import { coneName } from './ConeFit'
import './gold.css'

type Props = {
  comparePool: (request: GoldRequest) => void
  input: Config
  edit: () => void
  challenge: () => void
  load: (config: Config, base: { name: string; config: Config }) => void
}
type Row = GoldResult['ranked'][number]
type Pair = Row['versusCurrent']
const goals: Record<GoldGoal, string> = {
  damage300: '前 300 行动值总伤',
  zero: '0T 通关率',
  progress: '关卡成绩与通关',
  survival: '全员存活率',
}
const rate = (n: number) => stat(n * 100) + '%'
const signed = (n: number, digits = 1) => (n > 0 ? '+' : '') + fmt(n, digits)
export function priceLabel(item: GoldItem, n: number) {
  if (item.kind === 'eidolon') return 'E' + item.original + ' → E' + (item.original + n)
  return (
    coneName(item.cone!) +
    ' ' +
    (item.original ? 'S' + item.original + ' → ' : '') +
    'S' +
    (item.original + n)
  )
}
function title(team: Member[], spend: GoldSpend[]) {
  return spend
    .map(({ item, count }) => character(team[item.slot].id).name + ' ' + priceLabel(item, count))
    .join(' ＋ ')
}
function diffLabel(report: GoldResult, pair: Pair, base: number) {
  const { metric, delta } = pair
  if (delta === 0) return '持平'
  if (metric === 'damage300') {
    const ref = report.states[base].stats.damage300
    return '300 行动值 ' + (ref > 0 ? signed((delta / ref) * 100) + '%' : signed(delta))
  }
  if (metric === 'clearAV')
    return '通关' + (delta > 0 ? '提前 ' : '延后 ') + stat(Math.abs(delta)) + ' 行动值'
  if (metric === 'score') {
    const stage = activeStage(report.request.input)
    if (!stage?.hard) return scoreUnit(stage) + ' ' + signed(delta)
  }
  const caption = metric === 'alive' ? '存活' : metric === 'zero' ? '0T' : '通关'
  return caption + ' ' + signed(delta * 100) + ' 个百分点'
}
function kitLabel(m: Member) {
  const fit = m.relicFit
  if (!fit || m.mode !== 'gear') return m.mode === 'gear' ? '手填遗器合计' : '手填面板'
  const mains = fit.mains.map((k) =>
    k === 'bonus' ? character(m.id).element + '伤' : k === 'err' ? '充能' : statNames[k],
  )
  const outer = m.set1 === m.set2 ? itemName(m.set1) : itemName(m.set1) + ' + ' + itemName(m.set2)
  return (
    outer +
    ' · ' +
    itemName(m.planar) +
    ' · ' +
    mains.join(' / ') +
    (fit.profileGrade ? ' · ' + gradeLabel(fit.profileGrade) + '词条取向' : '')
  )
}
function approach(id: string, options: string[]) {
  return options
    .map((value) => {
      const [key, profile] = value.split('@')
      const plan = planCatalog[id].find((p) => p.key === key)
      return (plan?.title ?? key) + (profile ? '（' + gradeLabel(profile) + '词条取向）' : '')
    })
    .join('、')
}
function upgradeLabel(m: Member) {
  return (
    memberCode(m) +
    (m.mode === 'gear' ? ' · ' + coneName(m.cone) + (m.cone ? ' · 叠影 ' + m.rank : '') : ' · 手填面板')
  )
}
const watched = [
  'spd',
  'crit',
  'cd',
  'err',
  'atk',
  'hp',
  'def',
  'break',
  'ehr',
  'bonus',
  'heal',
  'elation',
] as const
export function MemberDiff({ before, after }: { before: Member; after: Member }) {
  if (before === after || JSON.stringify(before) === JSON.stringify(after)) return null
  const a = resolve(before),
    b = resolve(after)
  const changes = watched.filter((k) => Math.abs((b[k] ?? 0) - (a[k] ?? 0)) > 1e-6)
  const label = (m: Member) =>
    m.mode !== 'gear' || !m.relicFit
      ? kitLabel(m)
      : roleFor(m.id, m.relicRole).title + ' · ' + kitLabel(m)
  const attr = (key: (typeof watched)[number], n: number) =>
    stat(n) + (['spd', 'atk', 'hp', 'def'].includes(key) ? '' : '%')
  return (
    <article className="gold-change">
      <div className="gold-heading">
        <Avatar id={before.id} size={34} />
        <strong>{a.c.name}</strong>
        {before.relicFit && <small>{gradeLabel(before.relicFit.grade)}遗器</small>}
      </div>
      <div className="gold-before">
        <b>当前</b>
        <div>
          {upgradeLabel(before)}
          <small>{label(before)}</small>
        </div>
      </div>
      <div className="gold-before">
        <b>方案</b>
        <div>
          {upgradeLabel(after)}
          <small>{label(after) === label(before) ? '沿用原遗器' : label(after)}</small>
        </div>
      </div>
      {!!changes.length && (
        <div className="gold-values">
          {changes.map((k) => (
            <span key={k}>
              {k === 'elation' ? '欢愉度' : statNames[k]} {attr(k, a[k] ?? 0)} →{' '}
              <b>{attr(k, b[k] ?? 0)}</b>
            </span>
          ))}
        </div>
      )}
      {Array.from({ length: (after.eidolon ?? 0) - (before.eidolon ?? 0) }, (_, j) => {
        const lvl = (before.eidolon ?? 0) + j
        const e = eidolonData[before.id]?.[lvl]
        return (
          e && (
            <p key={lvl}>
              <b>
                E{lvl + 1} · {e.name}
              </b>
              　{e.summary}
              {starNotes[before.id]?.[lvl] && <small>推演 · {starNotes[before.id][lvl]}</small>}
            </p>
          )
        )
      })}
    </article>
  )
}

function Measures({ report, items }: { report: GoldResult; items: [string, number][] }) {
  const stage = activeStage(report.request.input)
  const first = report.states[0].stats.damage300
  return (
    <div className="gold-measures">
      <table>
        <thead>
          <tr>
            <th>配置</th>
            <th>300 行动值总伤</th>
            <th>较当前</th>
            {report.states[0].stats.score !== null && <th>{scoreUnit(stage)}</th>}
            {report.request.input.encounter && (
              <>
                <th>0T</th>
                <th>通关</th>
                <th>通关行动值</th>
                <th>全员存活</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {items.map(([name, i]) => {
            const s = report.states[i].stats
            return (
              <tr key={name}>
                <th>{name}</th>
                <td>{fmt(s.damage300)}</td>
                <td>{first ? signed((s.damage300 / first - 1) * 100) + '%' : '—'}</td>
                {s.score !== null && (
                  <td>
                    <Points stage={stage} value={s.score} />
                  </td>
                )}
                {report.request.input.encounter && (
                  <>
                    <td>{rate(s.zero)}</td>
                    <td>{rate(s.win)}</td>
                    <td>{s.clearAV == null ? '—' : stat(s.clearAV)}</td>
                    <td>{rate(s.alive)}</td>
                  </>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
function FullReport({
  report,
  row,
  close,
  load,
}: {
  report: GoldResult
  row: Row
  close: () => void
  load: Props['load']
}) {
  const [tab, choose] = useState<'changes' | 'trials' | 'rules'>('changes')
  const [index, pick] = useState(row.paid)
  const before = report.request.input.team
  const after = report.states[index].team
  const available = [
    ['当前', 0],
    ['仅加金', row.unchanged],
    ['加金优选', row.paid],
    ['本组零金优选', row.before],
    ['全局零金优选', report.free],
  ] as [string, number][]
  const summary: [string, number][] = [
    ['当前', 0],
    ['仅加金', row.unchanged],
    ['仅换同款遗器', row.sameGear],
    ['加金优选', row.paid],
  ]
  if (row.before !== row.sameGear && row.before !== 0) summary.push(['本组零金优选', row.before])
  if (report.free !== row.before && report.free !== row.sameGear)
    summary.push(['全局零金优选', report.free])
  return (
    <Modal wide title={title(before, row.spend)} close={close}>
      <div className="gold-detail">
        <div className="seg" role="group" aria-label="加金报告">
          <button className={tab === 'changes' ? 'active' : ''} onClick={() => choose('changes')}>
            配装变化
          </button>
          <button className={tab === 'trials' ? 'active' : ''} onClick={() => choose('trials')}>
            前后试跑
          </button>
          <button className={tab === 'rules' ? 'active' : ''} onClick={() => choose('rules')}>
            关键金依据
          </button>
        </div>
        {tab === 'changes' && (
          <>
            <label>
              与当前队伍对比
              <select
                aria-label="查看配装组合"
                value={index}
                onChange={(e) => pick(Number(e.target.value))}
              >
                {available
                  .filter(([_, i], k) => i !== 0 && available.findIndex((p) => p[1] === i) === k)
                  .map(([label, i]) => (
                    <option key={i} value={i}>
                      {i === row.paid ? '加金优选' : label}
                    </option>
                  ))}
                {row.pairs.flatMap((p, k) =>
                  [
                    ['零金', p.free],
                    ['加金', p.paid],
                  ].map(([s, i]) =>
                    available.some((a) => a[1] === i) ? null : (
                      <option key={String(i)} value={i}>
                        组合 {k + 1} · {s}
                      </option>
                    ),
                  ),
                )}
              </select>
            </label>
            {after.map((m, i) => (
              <MemberDiff key={m.id} before={before[i]} after={m} />
            ))}
            <p className="gold-note">显示战前面板。临时加速、回能和队友增益由实际战斗结算。</p>
            <b>队员全程表现 · 当前 → 所选配置</b>
            <div className="gold-measures">
              <table>
                <thead>
                  <tr>
                    <th>队员</th>
                    <th>平均行动</th>
                    <th>平均终结技</th>
                    <th>平均个人伤害</th>
                  </tr>
                </thead>
                <tbody>
                  {after.map((m, i) => {
                    const a = report.states[0].units[i],
                      b = report.states[index].units[i]
                    return (
                      <tr key={m.id}>
                        <th>{character(m.id).name}</th>
                        <td>
                          {stat(a.turns)} → {stat(b.turns)}
                        </td>
                        <td>
                          {stat(a.ults)} → {stat(b.ults)}
                        </td>
                        <td>
                          {fmt(a.damage)} → {fmt(b.damage)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <small>统计到每场结束，提前通关可能减少后续出手次数。</small>
            <div className="row wrap">
              <button
                className="primary"
                onClick={() =>
                  load(goldConfig(report, index), { name: '加金前队伍', config: goldConfig(report, 0) })
                }
              >
                带到挑战对照
              </button>
              <button
                className="secondary"
                onClick={() =>
                  download(
                    '加金对照.json',
                    JSON.stringify(
                      { config: goldConfig(report, index), baseline: goldConfig(report, 0) },
                      null,
                      2,
                    ),
                  )
                }
              >
                导出这组配置
              </button>
            </div>
          </>
        )}
        {tab === 'trials' && (
          <>
            <Measures report={report} items={summary} />
            <p>
              在优选的同一套遗器上单独比较加金，{diffLabel(report, row.investmentOnly, row.sameGear)}
              。同号样本 {row.investmentOnly.wins} 胜、{row.investmentOnly.losses} 负、
              {row.investmentOnly.n - row.investmentOnly.wins - row.investmentOnly.losses} 平。
            </p>
            {row.investmentOnly.metric === 'clearAV' && (
              <small>平均通关时间按各自通关场次计算，配对胜负只计双方均通关的编号。</small>
            )}
            <p className="gold-note">
              每组 {fmt(report.samples)} 场。通关行动值
              只计通关样本。下方每组的零金与加金只改变所选星魂和光锥，数字为前 300 行动值
              队伍均伤。点击可查看配装。
            </p>
            {row.pairs.map((p, k) => {
              const team = report.states[p.free].team
              return (
                <div className="gold-trial" key={p.paid}>
                  <b>
                    组合 {k + 1} ·{' '}
                    {k === 0
                      ? '当前遗器'
                      : team
                          .map((m, i) =>
                            m === before[i] ? null : character(m.id).name + ' ' + kitLabel(m),
                          )
                          .filter(Boolean)
                          .join(' / ')}
                  </b>
                  <div className="row wrap">
                    {[p.free, p.paid].map((id, j) => (
                      <button
                        key={id}
                        disabled={id === 0}
                        className="link"
                        onClick={() => {
                          pick(id)
                          choose('changes')
                        }}
                      >
                        {j ? '加金' : '零金'} · {fmt(report.states[id].stats.damage300)}{' '}
                        <ChevronRight size={13} />
                      </button>
                    ))}
                  </div>
                </div>
              )
            })}
          </>
        )}
        {tab === 'rules' && (
          <>
            {row.rules.map((r, i) => (
              <article key={i} className="gold-change">
                <b>
                  {r.title}
                  {r.lost ? ' · 本次换下' : ''}
                </b>
                <small>
                  {character(r.target ?? r.id).name} ·{' '}
                  {approach(r.target ?? r.id, r.lost ? r.after : r.before)} ↔{' '}
                  {approach(r.target ?? r.id, r.lost ? r.before : r.after)}
                </small>
                <p>{r.note}</p>
                <a href={r.source} rel="noreferrer" target="_blank">
                  查看机制参考 ↗
                </a>
              </article>
            ))}
            {!report.request.refit && (
              <p className="gold-note">本批只测当前遗器。下列配装建议没有参与排名。</p>
            )}
            {!row.rules.length && <p>本组合没有命中专门的关键金换装规则。</p>}
            {row.sameGear !== 0 && report.common.includes(row.sameGear) && (
              <p>这套遗器也在其他投入上测试过，用来区分配装和加金各自带来的收益。</p>
            )}
            <p className="gold-note">
              规则决定要比较哪些配置。若原装成绩更好或持平，保留原装。实际能参与比较的组合以「前后试跑」为准。
            </p>
          </>
        )}
      </div>
    </Modal>
  )
}

function Ranking({
  report,
  reset,
  load,
}: {
  report: GoldResult
  reset: () => void
  load: Props['load']
}) {
  const [page, setPage] = useState(0)
  const [view, inspect] = useState<Row>()
  const best = report.ranked[0]
  const { input, coins, goal } = report.request
  const pages = Math.ceil(report.ranked.length / 5)
  const stage = activeStage(input)
  const noGain = best.versusFree.delta <= 0
  const caution = !!report.runnerUp?.uncertain || best.versusFree.uncertain
  const outcome = noGain
    ? '先保留预算'
    : report.tied > 1
      ? '多种方案并列'
      : caution
        ? '本批领先 · 建议复核'
        : '本批优选'
  const head: [string, number][] = [['当前', 0]]
  if (report.free !== 0) head.push(['零金优选', report.free])
  head.push(['+' + coins + ' 金优选', best.paid])
  return (
    <section className="gold-results" aria-label="阵容加金报告">
      <div className="row wrap between">
        <button className="link" onClick={reset}>
          <ChevronLeft size={15} />
          调整投入范围
        </button>
        <button
          className="secondary"
          onClick={() => download('阵容加金报告.json', JSON.stringify(report, null, 2))}
        >
          <Download size={14} />
          导出报告
        </button>
      </div>
      <div className="gold-best">
        <div className="gold-heading">
          <span className="gold-mark">
            <Coins size={16} />
            {outcome}
          </span>
          <small>
            {goals[goal]} · {stage?.name ?? (input.encounter ? '自定义实战' : '固定单靶')}
          </small>
        </div>
        <h2>
          {noGain
            ? report.free
              ? '仅调整遗器已能达到或超过加金方案'
              : '加金未超过当前队伍'
            : title(input.team, best.spend)}
        </h2>
        <p>
          {noGain && '本批加金第一名为' + title(input.team, best.spend) + '。'}
          较当前{diffLabel(report, best.versusCurrent, 0)}
          {report.free !== 0 && '，较零金优选' + diffLabel(report, best.versusFree, report.free)}。
          {report.tied > 1
            ? report.tied + ' 个方案按当前目标并列，展示其中一组。'
            : report.runnerUp &&
              '与第二名相比，' + diffLabel(report, report.runnerUp, report.ranked[1].paid) + '。'}
        </p>
        <Measures report={report} items={head} />
        <div className="row wrap">
          <button className="primary" onClick={() => inspect(best)}>
            看配装与试跑明细 <ChevronRight size={15} />
          </button>
          {report.free !== 0 && (
            <button
              className="secondary"
              onClick={() =>
                load(goldConfig(report, report.free), { name: '原队伍', config: goldConfig(report, 0) })
              }
            >
              仅采用零金换装
            </button>
          )}
        </div>
      </div>
      <div className="gold-heading">
        <b>{report.ranked.length} 种分配</b>
        <small>
          本机 {budgetLabel(report.budget)} · {report.states.length} 组配置 × {fmt(report.samples)} 场 ·
          用时 {stat(report.elapsedMs / 1000)} 秒
        </small>
        <Hint title="加金结果口径">
          <p>
            所有配置使用同一敌人、策略、种子和样本编号。每种分配分别保留表现最好的配装。零金优选是本次实际试过的全部未加金配置中的最高成绩。
          </p>
          <p>
            排名差距先看所选目标，持平再看通关和行动值等指标。与第二名或零金方案的同号样本不足{' '}
            {softTargets.study}{' '}
            场，或配对差异的参考区间包含零时，提示复核。排序已经使用本批数据，不能把首名视作独立验证。
          </p>
        </Hint>
      </div>
      {!report.complete && (
        <p className="gold-note">
          已用 {report.pilotCalls}{' '}
          场独立初筛选出共用零金备选。每种投入都测原装、共用备选与各自触发的换装，未交叉所有装备。
        </p>
      )}
      {report.samples < softTargets.study && (
        <p className="gold-note">每组只有 {report.samples} 场。可增加时间或减少可投入项目后复核。</p>
      )}
      {report.warnings.map((text) => (
        <p className="gold-note" key={text}>
          {text}
        </p>
      ))}
      <div className="gold-ranks">
        {report.ranked.slice(page * 5, page * 5 + 5).map((row, i) => {
          const n = page * 5 + i + 1
          const ids = [...new Set(row.spend.map((x) => x.item.slot))]
          const s = report.states[row.paid].stats
          return (
            <button className="gold-rank" key={n} onClick={() => inspect(row)}>
              <span>{n}</span>
              <span className="gold-faces">
                {ids.map((j) => (
                  <Avatar key={j} id={input.team[j].id} size={31} />
                ))}
              </span>
              <span className="gold-rank-name">
                <b>{title(input.team, row.spend)}</b>
                <small>
                  {row.paid === row.unchanged ? '原遗器' : '有配装调整'} · {row.pairs.length} 组前后对照
                </small>
              </span>
              <span className="gold-rank-result">
                <b>{diffLabel(report, row.versusCurrent, 0)}</b>
                <small>
                  300 行动值 {fmt(s.damage300)}
                  {input.encounter && ' · 0T ' + rate(s.zero)}
                </small>
              </span>
              <ChevronRight size={16} />
            </button>
          )
        })}
      </div>
      {pages > 1 && (
        <div className="gold-pages">
          <button disabled={!page} className="secondary" onClick={() => setPage(page - 1)}>
            上一页
          </button>
          <span>
            {page + 1} / {pages}
          </span>
          <button disabled={page + 1 === pages} className="secondary" onClick={() => setPage(page + 1)}>
            下一页
          </button>
        </div>
      )}
      {view && <FullReport report={report} row={view} load={load} close={() => inspect(undefined)} />}
    </section>
  )
}

export function GoldView({ input, edit, challenge, load, comparePool }: Props) {
  const stage = activeStage(input)
  const persistent = !!stage?.ratingTarget || !input.encounter
  const [coins, count] = useState<1 | 2>(1)
  const [enabled, allow] = useState(() => defaultGoldItems(input))
  const [refit, regear] = useState(true)
  const [allowRanks, ranks] = useState(true)
  const [preferred, target] = useState<{ stage?: string; goal: GoldGoal }>()
  // 在助手内切换关卡时，沿用勾选和金数，切到对应关卡支持的目标。
  const goal =
    preferred && preferred.stage === stage?.id
      ? preferred.goal
      : persistent
        ? 'damage300'
        : stage?.sprintTarget
          ? 'zero'
          : 'progress'
  const budget = useBudget()
  const { gold, submit, error, clear, busy, stop, progress } = useStudyWorker()
  const conflicts = coneConflicts(input.team)
  const menu = goldMenu(input)
  const request: GoldRequest = { input, coins, goal, enabled, refit, allowRanks }
  const paths = goldPackages(request).length
  const toggle = (key: string) =>
    allow((list) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key]))
  if (gold) return <Ranking report={gold} reset={clear} load={load} />
  function start() {
    if (!busy && paths) {
      clear()
      submit({ gold: request }, budget)
    }
  }
  return (
    <section className="gold-view" aria-label="阵容加金推荐">
      <div className="gold-scroll">
        <div className="gold-layout">
          <div className="gold-inputs">
            <div className="gold-heading">
              <strong>可投入项目</strong>
              <Hint title="一金怎么算">
                <p>
                  已有五星角色再获得一份加一阶星魂，获得一张跃迁五星光锥从叠影 1
                  开始，已有同锥则升一阶。手选星魂是加金前的等级，默认仍可升阶。常驻项目和手动固定的光锥需单独勾选。四星角色和开拓者不计星魂成本。
                </p>
                <p>
                  只看本人专光、当前定位的高配推荐和已装备的可叠影五星跃迁锥。不计算兑换材料、星琼、卡池开放时间或仓库里已有的副本。切换光锥不会退还原有投入。
                </p>
                <p>
                  选择两金会一起比较同一人连升、星魂加光锥、两人各一金。只在当前四位队员之间分配，不更换角色。
                </p>
              </Hint>
              <button
                disabled={busy}
                className="link gold-edit"
                onClick={() => allow(defaultGoldItems(input))}
              >
                恢复默认
              </button>
              <button type="button" disabled={busy} className="link" onClick={edit}>
                <Settings2 size={14} />
                调整配装
              </button>
            </div>
            {conflicts.length > 0 && (
              <p className="warning">
                {conflicts.join('。')}。试算会自动调整未固定的推荐光锥，手选和固定的光锥请在配装页调整。
              </p>
            )}
            <small>勾选想提升的星魂和光锥。默认跳过常驻项目与手动固定的光锥。</small>
            {input.team.map((m, i) => {
              const items = menu.filter((t) => t.slot === i)
              return (
                <article className="gold-member" key={m.id}>
                  <div className="gold-heading">
                    <Avatar id={m.id} size={39} />
                    <div>
                      <b>{character(m.id).name}</b>
                      <small>{upgradeLabel(m)}</small>
                    </div>
                  </div>
                  <div className="gold-picks">
                    {items.map((item) => {
                      const on = enabled.includes(item.key)
                      const rankLocked = !allowRanks && item.kind === 'cone' && item.original > 0
                      const blocked = busy || rankLocked
                      const label =
                        item.kind === 'eidolon'
                          ? 'E' +
                            (item.original + 1) +
                            (coins === 2 && item.cap >= 2 ? ' / E' + (item.original + 2) : '')
                          : priceLabel(item, 1) +
                            (coins === 2 && allowRanks && item.cap >= 2
                              ? ' / S' + (item.original + 2)
                              : '')
                      return (
                        <button
                          type="button"
                          key={item.key}
                          disabled={blocked}
                          aria-label={character(m.id).name + ' · ' + item.type + ' ' + label}
                          aria-pressed={on && !rankLocked}
                          onClick={() => toggle(item.key)}
                        >
                          {item.cone && <ConeIcon id={item.cone} size={23} />}
                          <span>
                            {item.type} · {label}
                            {item.standard ? ' · 常驻' : ''}
                            {item.pinned ? (item.kind === 'eidolon' ? ' · 换档保留' : ' · 已固定') : ''}
                          </span>
                          {on && !rankLocked && <Check size={13} />}
                        </button>
                      )
                    })}
                  </div>
                  {m.mode === 'panel' ? (
                    <small>手填面板只比较星魂，不改光锥与遗器。</small>
                  ) : !items.length ? (
                    <small>当前没有可继续提升的项目。</small>
                  ) : null}
                </article>
              )
            })}
          </div>
          <div className="gold-options">
            <div className="gold-amount">
              <strong>新增投入</strong>
              <div className="seg" role="group" aria-label="新增金数">
                {([1, 2] as const).map((n) => (
                  <button
                    key={n}
                    disabled={busy}
                    className={coins === n ? 'active' : ''}
                    aria-pressed={coins === n}
                    onClick={() => count(n)}
                  >
                    +{n} 金
                  </button>
                ))}
              </div>
            </div>
            <label className="gold-check">
              <input
                type="checkbox"
                checked={allowRanks}
                disabled={busy}
                onChange={(e) => ranks(e.target.checked)}
              />
              允许光锥升叠影
            </label>
            <label className="gold-check">
              <input
                type="checkbox"
                checked={refit}
                disabled={busy}
                onChange={(e) => regear(e.target.checked)}
              />
              同时比较关键金前后的遗器
            </label>
            <small>
              {refit
                ? '保留现装。命中换装条件时，用当前档位的预算另试备选。手填合计、自定义预算和作弊档只测原装。'
                : '所有方案沿用队伍当前的遗器与面板词条。'}
            </small>
            <div className="gold-scene">
              <div className="gold-heading">
                <b>当前挑战</b>
                <button disabled={busy} className="link gold-edit" onClick={challenge}>
                  换关卡
                </button>
              </div>
              <div>{stage ? stageTitle(stage) : input.encounter ? '自定义实战' : '固定单靶'}</div>
              <small>
                {input.strategy === 'auto' ? '官方自动拟合' : '智能寻优'} · {fmt(battleLimit(input))} 行动值
                · 种子 {input.seed}
              </small>
            </div>
            <label>
              优先目标
              <select
                aria-label="加金排序目标"
                disabled={busy}
                value={goal}
                onChange={(e) => target({ stage: stage?.id, goal: e.target.value as GoldGoal })}
              >
                {(Object.keys(goals) as GoldGoal[])
                  .filter(
                    (g) => !persistent || g === 'damage300' || (g === 'survival' && !!input.encounter),
                  )
                  .map((g) => (
                    <option key={g} value={g}>
                      {goals[g]}
                    </option>
                  ))}
              </select>
            </label>
            <small>
              {goal === 'progress'
                ? '优先关卡积分或星级，再比通关率、0T 和通关用时。'
                : goal === 'zero'
                  ? input.encounter?.moc
                    ? '混沌按实际耗轮判定 0T，所有波次都要在首轮内完成。'
                    : '优先在 300 行动值之前通关。换波沿用整场时钟。'
                  : goal === 'survival'
                    ? '优先全员存活，再看通关和得分。'
                    : '比较前 300 行动值的队伍伤害。提前清场会停止记伤。'}
            </small>
            <BudgetSelect kind="study" onChange={clear} />
          </div>
        </div>
      </div>
      <div className="gold-actions">
        <div className="gold-status">
          {!paths && (
            <p className="gold-note">
              可投入项目不足。可调整勾选范围{coins === 2 ? '，或改选一金' : ''}。
            </p>
          )}
          {error && (
            <p className="warning" role="alert">
              {error}
            </p>
          )}
          <small role="status">
            {busy
              ? progress
              : 'seconds' in budget
                ? '所有方案共用 ' + budget.seconds + ' 秒预算，点击后开始试跑。'
                : '每组配置各试跑 1,000 场，换装会增加总场次。'}
          </small>
        </div>
        <div className="gold-run">
          <button className="secondary" disabled={busy} onClick={() => comparePool(request)}>
            增加候选，联合选人 <ChevronRight size={14} />
          </button>
          {busy ? (
            <button className="secondary" onClick={stop}>
              <Square size={14} />
              停止试跑
            </button>
          ) : (
            <button className="primary" disabled={!paths} onClick={start}>
              <Play size={15} />
              开始试跑 · {paths} 种分配
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
