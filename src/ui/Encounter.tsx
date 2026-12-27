import { getStage } from '../engine/stages'
import { resourceName } from '../engine/capacity'
import { bossCatalog } from '../engine/bossCatalog'
import { EnemyOptions } from './EnemyOptions'
import { EnemyPicker, WavePlan, templateWave, AssumptionEditor } from './Waves'
import { enemyCatalog } from '../engine/enemyCatalog'
import { Techniques } from './Techniques'
import { useState } from 'react'
import { Check, Crosshair, HeartPulse, Shield, Swords, Target, Zap } from 'lucide-react'
import type { BrowserAnalysis as Analysis } from '../engine/analysis'
import { defaultEncounter, resolve, type Config, type Encounter, type EnemySpec } from '../engine/model'
import type { Event } from '../engine/rotation'
import { colors, fmt, Num, stat } from './common'
import './encounter.css'

const weaknessOptions: Encounter['weaknesses'] = ['物理', '风', '冰', '火', '雷', '虚数', '量子']
const fields = [
  ['hp', '敌方生命上限', 1000, 100000000],
  ['toughness', '韧性上限', 10, 1000],
  ['rawDamage', '单次伤害（防御前）', 0, 100000],
  ['hitEnergy', '每次受击基础回能', 0, 100],
] as const

export function EncounterEditor({
  config,
  onChange,
}: {
  config: Config
  onChange: (c: Config) => void
}) {
  const target = config.encounter
  const [selected, select] = useState(0)
  const [requestedWave, chooseWave] = useState(0)
  const wave = Math.min(requestedWave, (target?.waves?.length ?? 1) - 1)
  const foes = target?.waves?.[wave] ?? target?.enemies
  function write(row: EnemySpec[]) {
    const waves = target?.waves?.map((w, j) => (j === wave ? row : w)) ?? [row]
    patch({ waves, enemies: undefined, targets: 1 })
  }
  function pick(v: EnemySpec) {
    const line = foes ?? templateWave(config)
    write(line.map((x, j) => (j === active ? v : x)))
  }
  const active = Math.min(selected, (foes?.length ?? 1) - 1)
  const enemy = foes?.[active]
  function edit(v: Partial<EnemySpec>) {
    const row = foes?.map((e, i) => (i === active ? { ...e, ...v } : e))
    if (row && target?.waves) write(row)
    else patch({ enemies: row })
  }
  function resize(n: number) {
    if (!target) return
    const base: EnemySpec = {
      hp: target.hp,
      toughness: target.toughness,
      spd: config.enemySpd,
      rawDamage: target.rawDamage,
      weaknesses: target.weaknesses,
      rank: 'elite',
    }
    const enemies = n > 1 ? Array.from({ length: n }, (_, i) => foes?.[i] ?? { ...base }) : undefined
    if (target.waves) write(enemies ?? [foes?.[0] ?? base])
    else patch({ enemies, targets: 1 })
    select(Math.min(n - 1, active))
  }
  const [last, setLast] = useState<Encounter>(() => target ?? defaultEncounter())
  function switchMode(enabled: boolean) {
    if (enabled === !!target) return
    if (target) setLast(target)
    onChange({ ...config, encounter: enabled ? last : undefined })
  }
  function patch(change: Partial<Encounter>) {
    if (target) onChange({ ...config, encounter: { ...target, ...change } })
  }
  return (
    <section className="enc-editor" aria-label="目标设置">
      <div className="seg" role="group" aria-label="目标类型">
        <button
          type="button"
          aria-pressed={!target}
          className={!target ? 'active' : ''}
          onClick={() => switchMode(false)}
        >
          <Crosshair size={15} aria-hidden />
          固定单靶
        </button>
        <button
          type="button"
          aria-pressed={!!target}
          className={target ? 'active' : ''}
          onClick={() => switchMode(true)}
        >
          <Swords size={15} aria-hidden />
          敌人技能与波次
        </button>
      </div>
      <p className="hint">
        {target
          ? '图鉴敌人按技能表与拟合顺序出手。实验靶仍使用单次攻击。'
          : '固定目标不攻击，韧性状态全程不变。敌人速度用于计算负面状态到期时间。'}
        首轮 150 AV，后续每轮 100 AV。
      </p>
      {target && (
        <>
          <WavePlan
            config={config}
            wave={wave}
            patch={patch}
            switchTo={(j) => {
              chooseWave(j)
              select(0)
            }}
          />
          <div className="formation">
            {!foes && <EnemyPicker level={config.enemyLevel} pick={pick} />}
            <div className="row between">
              <strong>同时在场</strong>
              <div className="foe-count" role="group" aria-label="同时在场人数">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-label={n + ' 名同场'}
                    aria-pressed={(foes?.length ?? 1) === n}
                    onClick={() => resize(n)}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
            {foes && enemy && (
              <>
                <div
                  className="foe-slots"
                  style={{ gridTemplateColumns: 'repeat(' + foes.length + ', minmax(0,1fr))' }}
                >
                  {foes.map((e, i) => (
                    <button key={i} type="button" aria-pressed={active === i} onClick={() => select(i)}>
                      <b>{e.enemyId ? enemyCatalog[e.enemyId].name : '敌方 ' + (i + 1)}</b>
                      <small>
                        {e.enemyId && bossCatalog[e.enemyId]?.boss
                          ? '首领'
                          : e.rank === 'normal'
                            ? '普通'
                            : '精英'}
                      </small>
                      <span>{stat(e.spd)} 速</span>
                    </button>
                  ))}
                </div>
                <EnemyPicker
                  key={wave + '-' + active}
                  current={enemy}
                  level={config.enemyLevel}
                  pick={pick}
                />
                <EnemyOptions
                  key={[wave, active, enemy.enemyId].join('-')}
                  enemy={enemy}
                  edit={edit}
                  historical={!!target.moc}
                />
                {enemy.enemyId &&
                  bossCatalog[enemy.enemyId]?.boss &&
                  bossCatalog[enemy.enemyId].phases > 1 && (
                    <details className="fold">
                      <summary>
                        阶段生命 ·{' '}
                        {enemy.phases ?? enemy.phaseHP?.length ?? bossCatalog[enemy.enemyId].phases} 条
                      </summary>
                      <p className="hint">
                        默认每条使用模板生命。单独填写阶段生命后优先使用这些数值。转阶段不刷新轮次。
                      </p>
                      <div className="grid2">
                        {Array.from(
                          {
                            length:
                              enemy.phases ??
                              enemy.phaseHP?.length ??
                              bossCatalog[enemy.enemyId].phases,
                          },
                          (_, k) => (
                            <label key={k}>
                              第 {k + 1} 阶段生命
                              <Num
                                min={1}
                                max={1e8}
                                step={1}
                                value={enemy.phaseHP?.[k] ?? enemy.hp}
                                onChange={(v) => {
                                  const values =
                                    enemy.phaseHP?.slice() ??
                                    Array(enemy.phases ?? bossCatalog[enemy.enemyId!].phases).fill(
                                      enemy.hp,
                                    )
                                  values[k] = v
                                  edit({ phaseHP: values })
                                }}
                              />
                            </label>
                          ),
                        )}
                      </div>
                      <button className="link" onClick={() => edit({ phaseHP: undefined })}>
                        各阶段使用相同生命
                      </button>
                    </details>
                  )}
                <div className="grid2" key={wave + '-' + active + '-' + enemy.enemyId}>
                  <label>
                    敌方 {active + 1} 类别
                    <select
                      value={enemy.rank ?? 'elite'}
                      onChange={(e) => edit({ rank: e.target.value as EnemySpec['rank'] })}
                    >
                      <option value="elite">精英</option>
                      <option value="normal">普通</option>
                    </select>
                  </label>
                  <label>
                    速度
                    <Num
                      attribute
                      value={enemy.spd}
                      min={1}
                      max={500}
                      onChange={(spd) => edit({ spd })}
                    />
                  </label>
                  <label>
                    生命上限
                    <Num value={enemy.hp} min={1} max={1e8} step={1} onChange={(hp) => edit({ hp })} />
                  </label>
                  <label>
                    韧性上限
                    <Num
                      attribute
                      value={enemy.toughness}
                      min={1}
                      max={1000}
                      onChange={(toughness) => edit({ toughness })}
                    />
                  </label>
                  <label>
                    {enemy.enemyId ? '攻击力白值' : '单次伤害（防御前）'}
                    <Num
                      attribute
                      value={enemy.rawDamage}
                      max={100000}
                      onChange={(rawDamage) => edit({ rawDamage })}
                    />
                  </label>
                  <label>
                    效果抵抗 %
                    <Num
                      attribute
                      value={enemy.effectRes ?? config.enemyRes}
                      max={100}
                      onChange={(effectRes) => edit({ effectRes })}
                    />
                  </label>
                  <label>
                    {enemy.enemyId ? '统一覆盖抗性 %' : '属性抗性 %'}
                    {enemy.enemyId && enemy.resistance == null ? (
                      <button
                        className="secondary"
                        type="button"
                        onClick={() => edit({ resistance: config.resistance })}
                      >
                        按图鉴 · 改为统一
                      </button>
                    ) : (
                      <Num
                        attribute
                        value={enemy.resistance ?? config.resistance}
                        min={-50}
                        max={90}
                        onChange={(resistance) => edit({ resistance })}
                      />
                    )}
                  </label>
                  <label>
                    全队选敌倾向
                    <select
                      value={target.priority ?? 'auto'}
                      onChange={(e) => patch({ priority: e.target.value as Encounter['priority'] })}
                    >
                      {Object.entries({
                        auto: '策略自动',
                        center: '优先中位',
                        low: '优先低血量',
                        high: '优先高血量',
                        weak: '优先匹配弱点',
                      }).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="row between">
                  <strong>敌方 {active + 1} 弱点</strong>
                  <button
                    type="button"
                    className="link"
                    onClick={() =>
                      target.waves
                        ? write(foes.map(() => ({ ...enemy })))
                        : patch({ enemies: foes.map(() => ({ ...enemy })) })
                    }
                  >
                    将此配置复制到全部
                  </button>
                </div>
                <div className="enc-weaknesses">
                  {weaknessOptions.map((el) => (
                    <button
                      key={el}
                      type="button"
                      aria-pressed={enemy.weaknesses.includes(el)}
                      onClick={() =>
                        edit({
                          weaknesses: enemy.weaknesses.includes(el)
                            ? enemy.weaknesses.filter((t) => t !== el)
                            : [...enemy.weaknesses, el],
                        })
                      }
                    >
                      {el}
                    </button>
                  ))}
                </div>
                <p className="hint">
                  点选上方位置编辑每个敌人。下方分属性抗性优先于各自的属性抗性。选敌倾向只影响常规自动选择，反击和弹射按各自规则决定。
                </p>
              </>
            )}
          </div>
          <div className="grid2">
            {fields
              .filter(([key]) => !foes || key === 'hitEnergy')
              .map(([key, label, min, max]) => (
                <label key={key}>
                  {key === 'hitEnergy' && target.waves ? '缺少技能数据时的受击基础回能' : label}
                  <Num
                    attribute={key !== 'hp'}
                    min={min}
                    max={max}
                    step={key === 'hp' ? 1 : 'any'}
                    value={target[key]}
                    onChange={(v) => patch({ [key]: v })}
                  />
                </label>
              ))}
          </div>
          <Techniques config={config} onChange={onChange} />
          <AssumptionEditor config={config} patch={patch} />
          <details className="fold">
            <summary>{foes ? '可驱散状态' : '连续补位与可驱散状态'}</summary>
            {!foes && (
              <p className="hint">
                同一时间只有一个目标。击杀后下一名同参数敌人补位，不重置我方行动条。此设置不模拟群攻或换波。
              </p>
            )}
            <div className="grid2">
              {!foes && (
                <label>
                  目标总数
                  <select
                    aria-label="目标总数"
                    value={target.targets ?? 1}
                    onChange={(e) => patch({ targets: +e.target.value })}
                  >
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <option value={n} key={n}>
                        {n} 名
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {(['enemyDef', 'slow', 'slowChance'] as const).map((k, i) => {
                const mod = target.modifiers ?? { enemyDef: 0, slow: 0, slowChance: 100 }
                return (
                  <label key={k}>
                    {['敌方可驱散防御提升 %', '受击后减速 %', '减速基础概率 %'][i]}
                    <Num
                      attribute
                      value={mod[k]}
                      min={0}
                      max={100}
                      onChange={(x) => patch({ modifiers: { ...mod, [k]: x } })}
                    />
                  </label>
                )
              })}
            </div>
            <p className="hint">
              减速按受击者基础速度计算，持续 2 个自身回合，可被净化。防御提升和减速均默认为零。
            </p>
          </details>
          {!foes && (
            <>
              <div className="row between">
                <span>敌方弱点</span>
                <small>
                  {target.weaknesses.length ? `已选 ${target.weaknesses.length} 项` : '未设置弱点'}
                </small>
              </div>
              <div className="enc-weaknesses" role="group" aria-label="敌方弱点">
                {weaknessOptions.map((el) => {
                  const selected = target.weaknesses.includes(el)
                  return (
                    <button
                      key={el}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        patch({
                          weaknesses: selected
                            ? target.weaknesses.filter((v) => v !== el)
                            : [...target.weaknesses, el],
                        })
                      }
                    >
                      {selected && <Check size={12} aria-hidden />}
                      {el}
                    </button>
                  )
                })}
              </div>
            </>
          )}
          <details className="fold">
            <summary>分属性抗性与控制抵抗</summary>
            <p className="hint">
              未覆盖的属性使用下方统一抗性。弱点决定能否削韧。下方快捷填入只是一组普通目标假设。
            </p>
            <div className="row wrap">
              {!foes && (
                <button
                  className="secondary"
                  type="button"
                  onClick={() =>
                    patch({
                      elemental: Object.fromEntries(
                        weaknessOptions.map((el) => [el, target.weaknesses.includes(el) ? 0 : 20]),
                      ),
                    })
                  }
                >
                  按当前弱点填入 0% / 20%
                </button>
              )}
              <button
                className="secondary"
                type="button"
                onClick={() => patch({ elemental: undefined })}
              >
                恢复统一抗性
              </button>
            </div>
            <div className="grid3">
              {weaknessOptions.map((el) => (
                <label key={el}>
                  {el}抗性 %
                  <Num
                    attribute
                    value={target.elemental?.[el] ?? config.resistance}
                    min={-50}
                    max={90}
                    onChange={(n) => patch({ elemental: { ...target.elemental, [el]: n } })}
                  />
                </label>
              ))}
              <label>
                控制抵抗 %
                <Num
                  attribute
                  value={target.controlRes ?? 0}
                  min={0}
                  max={100}
                  onChange={(n) => patch({ controlRes: n })}
                />
              </label>
            </div>
            <p className="hint">
              控制抵抗额外作用于冻结、禁锢和纠缠判定，不影响普通减速。各项取值由当前输入决定。
            </p>
          </details>
        </>
      )}
    </section>
  )
}

const frac = (n: number, total: number) => (total > 0 ? Math.min(1, Math.max(0, n / total)) : 0)
const pct = (v: number) => stat(v * 100) + '%'
// 进度条按原始占比绘制，避免把显示时的舍入带回图形。
const width = (v: number, cap: number) => frac(v, cap) * 100 + '%'
const av = (n: number | null) => (n == null ? '—' : fmt(n, 2))
const damageTypes = [
  ['direct', '直伤（含附加）', '#198168'],
  ['breakDamage', '击破', '#d08746'],
  ['follow', '追击', '#7364bb'],
  ['dot', '持续伤害', '#427fc0'],
  ['chain', '敌方连锁', '#975344'],
  ['turbulence', '记忆紊流', '#7a81a4'],
] as const

export function EncounterReport({ cfg, data }: { cfg: Config; data: Analysis }) {
  const report = data.report.combat
  if (!cfg.encounter || !report) return null
  const rating = getStage(cfg.encounter?.challenge)?.ratingTarget
  const n = data.report.n
  const one = n === 1
  const many = !!cfg.encounter.enemies || (cfg.encounter.targets ?? 1) > 1
  const metrics = [
    [
      many ? '全部击杀率' : one ? '击杀结果' : '击杀率',
      one ? (report.winRate ? '已击杀' : '未击杀') : pct(report.winRate),
    ],
    [
      one ? '生存结果' : '全员存活率',
      one
        ? report.aliveRate
          ? '全员存活'
          : report.wipeRate
            ? '全队倒下'
            : '有减员'
        : pct(report.aliveRate),
    ],
    [one ? '首次击破 AV' : '平均首次击破 AV', av(report.breakAV)],
    [one ? '击杀 AV' : '平均击杀 AV', av(report.clearAV)],
  ]
  if (rating) {
    metrics[0] = [one ? '击杀数' : '场均击杀', stat(report.kills)]
    metrics[3] = ['评分窗口', '300 AV']
  }
  const categories = damageTypes.filter(([k]) => report[k] > 0 || !['chain', 'turbulence'].includes(k))
  const total = categories.reduce((sum, [key]) => sum + report[key], 0)
  const avg = one ? '' : '场均'
  return (
    <section className="card enc-report">
      <div className="row between wrap">
        <h2>
          <Target aria-hidden size={18} />
          {cfg.encounter.waves ? '波次分析' : '单波实战分析'}
        </h2>
        <small>
          {cfg.encounter.waves
            ? cfg.encounter.waves.length + ' 波'
            : cfg.encounter.enemies
              ? cfg.encounter.enemies.length + ' 名同场'
              : '实验单体敌人'}{' '}
          · {fmt(n)} 次
        </small>
      </div>
      <div className="enc-metrics">
        {metrics.map(([key, v]) => (
          <div key={key}>
            <small>{key}</small>
            <b>{v}</b>
          </div>
        ))}
      </div>
      <p className="hint">
        {rating
          ? '评分靶只在最后一波后备全部入场后锁住最后一名敌人的生命。'
          : one
            ? '横线表示本次未触发。'
            : `击破率 ${pct(report.breakRate)}，团灭率 ${pct(report.wipeRate)}。两项 AV 分别只统计发生过击破、击杀的样本。`}
      </p>
      {many && (
        <p className="tip">
          {cfg.encounter.enemies ? '同时在场' : '同模板连续补位'}　
          {cfg.encounter.enemies?.length ?? cfg.encounter.targets} 名 · 每场击杀 {fmt(report.kills, 2)}{' '}
          名。击杀 AV 以最后一个目标倒下为准。
        </p>
      )}
      {report.waves && !rating && (
        <>
          <div className="foe-stats scroll">
            <table aria-label="波次明细">
              <thead>
                <tr>
                  <th>波次</th>
                  <th>到达率</th>
                  <th>清场率</th>
                  <th>平均耗时 AV</th>
                  <th>场均伤害</th>
                  <th>敌方进攻</th>
                </tr>
              </thead>
              <tbody>
                {report.waves.map((w, j) => (
                  <tr key={j}>
                    <th>第 {j + 1} 波</th>
                    <td>{pct(w.reached)}</td>
                    <td>{pct(w.clearRate)}</td>
                    <td>{av(w.duration)}</td>
                    <td>{fmt(w.damage)}</td>
                    <td>{fmt(w.attacks, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">
            清场率按全部样本计算，耗时只计清完该波的样本。累计 AV 跨波连续。
            {cfg.encounter.waveRule === 'continuous'
              ? '保留剩余行动路程。'
              : '换波重排行动条，每波首轮 150 AV。'}
          </p>
        </>
      )}
      {report.enemies && (
        <div className="foe-stats scroll">
          <table aria-label="逐目标分析">
            <thead>
              <tr>
                <th>位置</th>
                <th>{avg}伤害</th>
                <th>击破率</th>
                <th>首破 AV</th>
                <th>击杀率</th>
                <th>击杀 AV</th>
                <th>{avg}出手</th>
              </tr>
            </thead>
            <tbody>
              {report.enemies.map((x, j) => (
                <tr key={j}>
                  <th>敌方 {j + 1}</th>
                  <td>{fmt(x.mean)}</td>
                  <td>{pct(x.breakRate)}</td>
                  <td>{av(x.breakAV)}</td>
                  <td>{pct(x.killRate)}</td>
                  <td>{av(x.clearAV)}</td>
                  <td>{fmt(x.turns, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="enc-distribution">
        <div className="row between wrap">
          <strong>伤害构成</strong>
          <small>
            {avg}合计 {fmt(total)}
          </small>
        </div>
        <div className="enc-bar" aria-hidden>
          {categories.map(([key, , color]) => (
            <span key={key} style={{ background: color, width: width(report[key], total) }} />
          ))}
        </div>
        <div className="enc-legend">
          {categories.map(([key, label, color]) => (
            <div key={key} title={avg + label + ' ' + fmt(report[key], 2)}>
              <span>
                <i style={{ background: color }} />
                {label}
              </span>
              <b>{total ? pct(frac(report[key], total)) : '—'}</b>
            </div>
          ))}
        </div>
      </div>
      <div className="enc-health">
        <span>
          <Shield aria-hidden size={15} />
          {avg}承伤 <b>{fmt(report.taken)}</b>
        </span>
        <span>
          <HeartPulse aria-hidden size={16} />
          {avg}治疗 <b>{fmt(report.healed)}</b>
        </span>
      </div>
      <p className="hint">
        {cfg.encounter.waves
          ? '每个敌人按技能组行动，技能顺序和部分触发条件为拟合。'
          : '实验敌人每次出手攻击一名队员。'}
        {rating
          ? '末敌锁血后仍计全额伤害，百分比效果按有限生命上限计算。'
          : '按实际扣血量统计，不计超出剩余生命的伤害。'}
      </p>
    </section>
  )
}

function Gauge({
  label,
  current,
  cap,
  kind,
}: {
  label: string
  current: number
  cap: number
  kind: string
}) {
  const v = Math.max(current, 0)
  return (
    <div className={'enc-gauge enc-' + kind}>
      <div>
        <span>{label}</span>
        <span>
          <b>{stat(v)}</b> / {stat(cap)}
        </span>
      </div>
      <div className="enc-bar" aria-hidden>
        <span style={{ width: width(v, cap) }} />
      </div>
    </div>
  )
}

export function EncounterFrame({ cfg, event }: { cfg: Config; event: Event }) {
  const target = cfg.encounter
  const frame = event.frame
  if (!frame || !target) return null
  // 事件总伤害已经包含击破和附加伤害，展示追击本体时将两项扣除。
  const body = Math.max(0, event.damage - event.extra - frame.breakDamage)
  const facts: (false | [string, number])[] = [
    frame.breakDamage > 0 && ['击破伤害', frame.breakDamage],
    frame.incoming > 0 && ['受击损血', frame.incoming],
    frame.absorbed > 0 && ['护盾吸收', frame.absorbed],
    frame.healing > 0 && ['治疗', frame.healing],
    event.action === '追加攻击' && body > 0 && ['追击', body],
    event.action === '持续伤害' && ['持续伤害', event.damage],
  ]
  return (
    <section className="enc-frame" aria-label="行动结算后状态">
      {frame.navigator && (
        <div className="nav-report" aria-label="拓星者助战状态">
          <div className="aha-heading">
            <b>拓星者 · {frame.navigator.active ? (frame.navigator.mode ?? '待启动协议') : '暂离'}</b>
            <span>领航旗语 {frame.navigator.flag} 回合</span>
            <span>
              共享助战 {frame.navigator.charges}/{frame.navigator.max}
            </span>
            <span>
              剩余额外助战 {frame.navigator.remaining}/{frame.navigator.extraMax}
            </span>
          </div>
          <div className="nav-progress">
            <span>
              裁决 · 终结技{' '}
              <b>
                {frame.navigator.verdict}/{frame.navigator.ultThreshold}
              </b>
            </span>
            <span>
              歼破 · 目标命中{' '}
              <b>
                {frame.navigator.decimation}/{frame.navigator.hitThreshold}
              </b>
            </span>
            <span>
              源能{' '}
              <b>
                {frame.navigator.source}/{frame.navigator.cap}
              </b>
              {!!frame.navigator.beams && ' · 余 ' + frame.navigator.beams + ' 束'}
            </span>
          </div>
        </div>
      )}
      {frame.elation && (
        <div className="aha-report" aria-label="阿哈时刻与笑点">
          <div className="aha-heading">
            <b>
              {frame.elation.up ? '爽点' : '笑点'} {stat(frame.elation.punch)}
            </b>
            <span>阿哈 {stat(frame.elation.speed)} 速</span>
            <span>
              {frame.elation.wait == null ? '等待笑点' : '剩余 ' + fmt(frame.elation.wait, 2) + ' AV'}
            </span>
          </div>
          {frame.elation.source && (
            <div className="aha-current">
              {frame.elation.source} · 本次计入 {stat(frame.elation.spent ?? 0)} 点
            </div>
          )}
          {!!frame.elation.actors.length && (
            <div className="aha-billing">
              {frame.elation.actors.map((x) => (
                <span key={x.slot}>
                  <b>{resolve(cfg.team[x.slot]).c.name}</b>
                  <small>
                    {x.order ? '顺位值 ' + x.order : '压轴'} · 欢愉度 {stat(x.rating)}%
                  </small>
                  <strong>
                    {frame.elation!.up ? '绝活共赏' : '好活当赏'} {stat(x.award)}
                  </strong>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
      {frame.enemies ? (
        <div className="foe-monitor">
          {frame.enemies
            .filter((x, i, ls) => x.shared && ls.findIndex((y) => y.shared === x.shared) === i)
            .map((x) => (
              <div key={x.shared} style={{ gridColumn: '1 / -1' }}>
                <Gauge label="共享生命" current={x.hp} cap={x.maxHP} kind="enemy" />
              </div>
            ))}
          {frame.enemies.map((x) => {
            const hit = event.targets?.find((t) => t.index === x.number - 1)
            const dmg = hit
              ? hit.damage +
                hit.instant +
                hit.bonus +
                (frame.targetNumber === x.number ? event.extra : 0)
              : frame.targetNumber === x.number && !event.targets
                ? event.damage
                : 0
            return (
              <section key={x.number} className={x.hp <= 0 ? 'gone' : dmg ? 'touched' : ''}>
                <div className="row between">
                  <b>
                    {x.enemyId
                      ? x.number +
                        ' · ' +
                        (x.twin ? '真蛰虫 · ' + x.twin : enemyCatalog[x.enemyId].name)
                      : '敌方 ' + x.number}
                  </b>
                  <small>
                    {dmg > 0
                      ? '−' + fmt(dmg)
                      : x.hp <= 0
                        ? x.retired
                          ? '退场'
                          : x.phases && x.phase! < x.phases
                            ? '转阶段'
                            : '已击杀'
                        : x.broken
                          ? '已击破'
                          : x.dots
                            ? x.dots + ' 种持续伤害'
                            : '存活'}
                  </small>
                </div>
                {!!x.phases && x.phases > 1 && (
                  <small>
                    阶段 {x.phase} / {x.phases}
                  </small>
                )}
                {x.naturalWeaknesses && (
                  <small>天然弱点 {x.naturalWeaknesses.join('、') || '无'}</small>
                )}
                {!!x.status?.length && <small>{x.status.join(' · ')}</small>}
                {x.shared ? (
                  <small>共享生命 · 独立韧性</small>
                ) : (
                  <Gauge label="生命" current={x.hp} cap={x.maxHP} kind="enemy" />
                )}
                {!!x.layerSize && (
                  <small>
                    剩余 {Math.ceil(x.toughness / x.layerSize)} 层 · 每层 {stat(x.layerSize)}
                  </small>
                )}
                {!!x.exo && <small>虚韧性 {stat(x.exo)}</small>}
                <Gauge label="韧性" current={x.toughness} cap={x.maxToughness} kind="toughness" />
              </section>
            )
          })}
        </div>
      ) : (
        <div className="enc-target">
          <Gauge
            label={
              (target.targets ?? 1) > 1
                ? '目标 ' + frame.targetNumber + '/' + target.targets
                : '敌方生命'
            }
            current={frame.enemyHP}
            cap={target.hp}
            kind="enemy"
          />
          <Gauge label="韧性" current={frame.toughness} cap={target.toughness} kind="toughness" />
        </div>
      )}
      {!!frame.collectiveShield && (
        <div className="enc-shield">全队共享护盾 {stat(frame.collectiveShield)}</div>
      )}
      <div className="enc-team">
        {cfg.team.map((m, i) => {
          const u = resolve(m)
          const down = frame.hp[i] <= 0
          const spirit = frame.memos?.find((x) => x.owner === i)
          const taken = frame.memoHits?.find((x) => x.owner === i)
          const acting = event.name === spirit?.name
          const victim = frame.victims?.find((x) => x.target === i)
          const chosen = !!victim || event.slot === i || event.target === u.c.name
          return (
            <div
              key={m.id}
              className={'enc-ally' + (chosen ? ' enc-chosen' : '') + (down ? ' enc-down' : '')}
            >
              <div className="enc-ally-head">
                <strong>
                  <i style={{ background: colors[i] }} />
                  {u.c.name}
                </strong>
                {down ? <small>倒下</small> : frame.away?.includes(i) ? <small>暂离</small> : null}
              </div>
              <Gauge label="生命" current={frame.hp[i]} cap={frame.maxHP[i]} kind="hp" />
              <Gauge
                label={
                  ['1506', '1511'].includes(u.id)
                    ? resourceName(u.id) + ' · 门槛'
                    : u.id === '1505'
                      ? '能量 · 每次消耗 240'
                      : resourceName(u.id)
                }
                current={event.energyTeam[i]}
                cap={u.id === '1415' && spirit ? 12 : u.cap}
                kind="energy"
              />
              {victim && (
                <div className="wave-states">
                  −{fmt(victim.damage)} 生命
                  {victim.absorbed > 0 ? ' · 抵挡 ' + fmt(victim.absorbed) : ''}
                  {victim.energy ? ' · 基础回能 ' + stat(victim.energy) : ''}
                </div>
              )}
              {!!frame.states?.[i]?.length && (
                <div className="wave-states">{frame.states[i].join(' · ')}</div>
              )}
              {frame.shield.some((v) => v > 0) && (
                <div className="enc-shield">
                  <Shield size={12} aria-hidden />
                  护盾 {stat(frame.shield[i])}
                </div>
              )}
              {spirit && (
                <section
                  aria-label={spirit.name + '的忆灵状态'}
                  className={'memo-state' + (acting ? ' memo-active' : '')}
                >
                  <div className="memo-head">
                    <strong>{spirit.name}</strong>
                    <span>
                      {spirit.outside ? '界外' : spirit.spd ? stat(spirit.spd) + ' 速' : '额外行动'}
                    </span>
                  </div>
                  <Gauge label="生命" current={spirit.hp} cap={spirit.max} kind="hp" />
                  {spirit.id === '8007' && (
                    <Gauge label="充能" current={spirit.charge} cap={100} kind="energy" />
                  )}
                  <div className="memo-values">
                    {spirit.wait != null && <span>剩余 {fmt(spirit.wait, 2)} AV</span>}
                    {spirit.shield > 0 && <span>护盾 {stat(spirit.shield)}</span>}
                    {spirit.id === '1402' && <span>叠速 {spirit.charge} 层</span>}
                    {spirit.id === '1409' && <span>治疗增伤 {spirit.charge} 层</span>}
                    {spirit.status.map((s) => (
                      <span key={s}>{s}</span>
                    ))}
                  </div>
                </section>
              )}
              {taken && (
                <div className="wave-states">
                  {taken.name}受击 · 损血 {fmt(taken.damage)}
                  {taken.absorbed > 0 ? ' · 挡下 ' + fmt(taken.absorbed) : ''}
                  {taken.energy ? ' · 忆师回能 ' + stat(taken.energy) : ''}
                </div>
              )}
            </div>
          )
        })}
      </div>
      <div className="enc-facts">
        <Zap size={13} aria-hidden />
        <span>
          {frame.enemies
            ? frame.enemies.filter((x) => x.hp > 0).length + ' 名存活'
            : frame.enemyHP <= 0
              ? '目标已击杀'
              : frame.toughness <= 0
                ? '目标已击破'
                : '行动结算后'}
        </span>
        {facts.map(
          (fact) =>
            fact && (
              <span key={fact[0]}>
                {fact[0]} <b>{fmt(fact[1])}</b>
              </span>
            ),
        )}
      </div>
    </section>
  )
}
