import { useMemo, useState } from 'react'
import { Check, LockKeyhole, Shirt } from 'lucide-react'
import { softTargets } from '../engine/budget'
import { character, resolve, sets, type Config, type Member } from '../engine/model'
import {
  outfitDifference,
  outfitGoals,
  outfitOrder,
  outfitPlan,
  outfitRule,
  type OutfitStats,
  type OutfitGoal,
} from '../engine/outfitStudy'
import { roleFor } from '../engine/relicPlans'
import { statNames } from '../engine/relicTypes'
import { BudgetSelect, useBudget } from './Budget'
import { activeStage, scoreUnit } from './Stages'
import { Avatar, Hint } from './Symbols'
import { fmt, Modal, stat } from './common'
import { useStudyWorker } from './useStudyWorker'
import './outfit-study.css'

type Props = { cfg: Config; apply: (cfg: Config) => void; disabled?: boolean }
const planName = (m: Member) => roleFor(m.id, m.relicRole).title
const setName = (id: string) => sets.find((s) => s.id === id)?.name
const rate = (n: number) => stat(n * 100) + '%'
const signed = (n: number) => (n > 0 ? '+' : '') + stat(n)

function changes(team: Member[], original: Member[]) {
  return team.flatMap((m, i) =>
    (m.relicRole ?? 'main') === (original[i].relicRole ?? 'main') ? [] : [i],
  )
}
function title(team: Member[], original: Member[]) {
  return (
    changes(team, original)
      .map((i) => character(team[i].id).name + ' · ' + planName(team[i]))
      .join(' ＋ ') || '当前配装'
  )
}
function delta(s: OutfitStats, base: OutfitStats, goal: OutfitGoal) {
  const { key, delta: n } = outfitDifference(s, base, goal)
  if (!n) return '与原配持平'
  if (key === 'clear') return n > 0 ? '仅此方案通关' : '仅原配通关'
  if (key === 'av') return (n > 0 ? '最快通关提前 ' : '最快通关延后 ') + stat(Math.abs(n)) + ' 行动值'
  if (key === 'cycles') return (n > 0 ? '少用 ' : '多用 ') + fmt(Math.abs(n)) + ' 轮'
  if (key === 'hp') return '剩余敌方生命 ' + (n < 0 ? '+' : '') + fmt(-n)
  if (key === 'score') return '最高分 ' + signed(n)
  const previous = key === 'peak' ? base.best.damage300 : base.damage300
  return (
    (key === 'peak' ? '最高伤害 ' : '均伤 ') +
    (previous ? signed((n / previous) * 100) + '%' : (n > 0 ? '+' : '') + fmt(n))
  )
}

function record(s: OutfitStats) {
  const b = s.best
  if (s.rule === 'damage') return '最高 ' + fmt(b.damage300)
  const points = s.rule === 'points' && b.score != null ? fmt(b.score, 1) + ' 分 · ' : ''
  if (b.clear === null)
    return points + '未通关' + (b.remainingHP != null ? ' · 余血 ' + fmt(b.remainingHP) : '')
  return points + (b.spentCycles != null ? b.spentCycles + ' 轮 · ' : '') + stat(b.clear) + ' 行动值'
}

function Details({ team, original }: { team: Member[]; original: Member[] }) {
  return (
    <details>
      <summary>查看换装</summary>
      {changes(team, original).map((i) => {
        const m = team[i],
          before = original[i]
        return (
          <div className="outfit-change" key={m.id}>
            <b>
              {character(m.id).name} · {planName(before)} → {planName(m)}
            </b>
            <span>{[...new Set([m.set1, m.set2, m.planar])].map(setName).join(' / ')}</span>
            <span>{m.relicFit?.mains.map((k) => statNames[k]).join(' / ')}</span>
            <span>
              速度 {stat(resolve(before).spd)} → {stat(resolve(m).spd)}
            </span>
          </div>
        )
      })}
    </details>
  )
}

function Study({ cfg, apply, close }: Props & { close: () => void }) {
  const { outfit, outfitPreview, busy, stop, error, clear, submit } = useStudyWorker()
  const [fixed, pin] = useState<string[]>([])
  const [goal, select] = useState<OutfitGoal>(() => outfitGoals(cfg)[0])
  const budget = useBudget()
  const plan = useMemo(() => outfitPlan(cfg, fixed), [cfg, fixed])
  const stage = activeStage(cfg)
  const scored = scoreUnit(stage)
  const showClears = !!cfg.encounter && !stage?.ratingTarget
  const zero = cfg.encounter?.moc || stage?.peak ? '0T 率' : '300 行动值内通关率'
  const rule = outfitRule(cfg)
  const labels: Record<OutfitGoal, string> = {
    best:
      rule === 'damage' ? '300 行动值单场最高' : rule === 'points' ? scored + ' · 最高分' : '最佳通关成绩',
    damage300: '300 行动值均伤',
  }
  const order = outfit ? outfitOrder(outfit.states, goal) : []
  const lead = outfitPreview?.best
  const disabled = plan.roles.length < 2
  return (
    <Modal title="按本关选装" close={close} wide>
      <div className="outfit-study">
        <div className="outfit-intro">
          <b>{stage?.name ?? (cfg.encounter ? '自定义实战' : '固定单靶')}</b>
          <Hint title="选装比较规则">
            <p>
              以当前配装为基准，对勾选队员逐一比较合适的遗器分支，并加入有配合关系的双人方案。只改遗器套装和属性方案，保留各自的投入档位、光锥、星魂、站位、秘技和初始资源。
            </p>
            <p>
              每套使用相同的样本编号和战斗策略。混沌先看最少耗轮，同轮比用时。王棋看最快通关，虚构和末日看最高分。若均未通关，先比关卡得分，再比敌方余血。评分靶和固定单靶默认按前
              300 行动值均伤排序。
            </p>
            <p>
              样本编号从 0 开始。0T 率和通关率供参考，单场最好成绩不保证下一次能复现。混沌按实际耗轮判断
              0T，王棋按 300 行动值前通关判断。
            </p>
            <p>
              同一批结果可切换目标重新排序。锁住更多人可减少候选，给剩下的方案留出更充足的样本。手填面板、自定义预算、手改遗器和自选套装保持原样。
            </p>
          </Hint>
        </div>
        <small>勾选允许更换遗器的队员。光锥、星魂和起始资源保持原样。</small>
        <div className="outfit-slots">
          {cfg.team.map((m, i) => {
            const lock = plan.locks[i]
            const allowed = !lock && !fixed.includes(m.id)
            return (
              <button
                type="button"
                key={m.id}
                disabled={busy || !!lock}
                aria-pressed={allowed}
                onClick={() => {
                  clear()
                  pin(allowed ? [...fixed, m.id] : fixed.filter((id) => id !== m.id))
                }}
              >
                <Avatar id={m.id} size={32} />
                <span>
                  <b>{character(m.id).name}</b>
                  <small>{lock || (allowed ? planName(m) : '保留原配')}</small>
                </span>
                {allowed ? <Check size={15} /> : <LockKeyhole size={14} />}
              </button>
            )
          })}
        </div>
        <div className="outfit-controls">
          <label>
            优先比较
            <select
              aria-label="选装排序目标"
              disabled={busy}
              value={goal}
              onChange={(e) => select(e.target.value as OutfitGoal)}
            >
              {outfitGoals(cfg).map((k) => (
                <option key={k} value={k}>
                  {labels[k]}
                </option>
              ))}
            </select>
          </label>
          <fieldset disabled={busy}>
            <BudgetSelect kind="study" onChange={clear} />
          </fieldset>
          {busy ? (
            <button type="button" className="secondary" onClick={stop}>
              停止比较
            </button>
          ) : (
            <button
              type="button"
              className="primary"
              disabled={disabled}
              onClick={() => {
                clear()
                submit({ outfit: { input: cfg, goal, fixed } }, budget)
              }}
            >
              {outfit ? '重新比较' : '开始比较'} · {plan.roles.length} 套
            </button>
          )}
        </div>
        {disabled && <small>当前没有可替换的遗器分支。请选择其他队员或在配装页选用自动档位。</small>}
        {error && (
          <div role="alert" className="warning">
            {error}
          </div>
        )}
        {busy && (
          <div className="outfit-working" role="status">
            <progress max={100} aria-label="选装进度" value={outfitPreview?.percent ?? 0} />
            <span>
              {outfitPreview?.percent ?? 0}% ·{' '}
              {lead
                ? '每套已完成 ' +
                  outfitPreview?.samples +
                  ' 场，暂时领先 ' +
                  title(lead.team, cfg.team) +
                  ' · ' +
                  (goal === 'best' ? record(lead.stats) : '均伤 ' + fmt(lead.stats.damage300))
                : '正在为每套方案试跑两场'}
            </span>
          </div>
        )}
        {outfit && (
          <>
            <small>
              本机 · {cfg.strategy === 'auto' ? '官方自动拟合' : '智能寻优'} · 每套{' '}
              {fmt(outfit.samples)} 场 · 共 {fmt(order.length * outfit.samples)} 场
            </small>
            {outfit.samples < softTargets.study && (
              <small className="outfit-caution">样本较少，名次可能波动。建议增加预算后复核。</small>
            )}
            <div className="outfit-results">
              {order.map(({ team, stats: s, index }, i) => (
                <article key={index}>
                  <div className="outfit-heading">
                    <b>
                      {i + 1}. {title(team, cfg.team)}
                    </b>
                    {index !== 0 && (
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => {
                          close()
                          apply({ ...cfg, team })
                        }}
                      >
                        应用这套
                      </button>
                    )}
                  </div>
                  <div className="outfit-metrics">
                    <span>
                      300 行动值均伤 <b>{fmt(s.damage300)}</b>
                    </span>
                    <span>
                      最佳场 #{s.sample} <b>{record(s)}</b>
                    </span>
                    {showClears && (
                      <>
                        <span>
                          {zero} <b>{rate(s.zero)}</b>
                        </span>
                        <span>
                          通关率 <b>{rate(s.win)}</b>
                        </span>
                      </>
                    )}
                    {cfg.encounter && (
                      <span>
                        全员存活 <b>{rate(s.alive)}</b>
                      </span>
                    )}
                  </div>
                  {index !== 0 && (
                    <div className="outfit-delta">
                      <b>{delta(s, outfit.states[0].stats, goal)}</b>
                      <Details team={team} original={cfg.team} />
                    </div>
                  )}
                </article>
              ))}
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}

export function OutfitStudy({ cfg, apply, disabled }: Props) {
  const [open, show] = useState(false)
  return (
    <>
      <button type="button" className="link outfit-open" disabled={disabled} onClick={() => show(true)}>
        <Shirt size={16} />
        按本关选装
      </button>
      {open && <Study key={JSON.stringify(cfg)} cfg={cfg} apply={apply} close={() => show(false)} />}
    </>
  )
}
