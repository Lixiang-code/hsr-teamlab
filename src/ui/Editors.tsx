import { recordMember } from './manualChanges'
import { useGearSwitch } from './ProtectSwitch'
import type { MemberEdit } from '../engine/editKeys'
import { Avatar, PathIcon, ElementIcon, StatIcon, ConeIcon, SetIcon } from './Symbols'
import './legacy-icons.css'
import { Techniques } from './Techniques'
import { getStage } from '../engine/stages'
import { StageInfo } from './Stages'
import { pointLimit } from '../engine/capacity'
import { levelChange } from './Waves'
import { ExRank, EidolonPicker, SkillEditor } from './Eidolons'
import { entryPanel } from '../engine/entry'
import { kitNotes } from '../engine/coverage'
import { loadoutNotes } from '../engine/loadout'
import { EncounterEditor } from './Encounter'
import { RelicFit } from './RelicFit'
import { chooseStars, toggleStarPin } from '../engine/gearChoices'
import { equipRecommended, newMember, changeEquipment } from '../engine/relics'
import { planFor } from '../engine/relicPlans'
import { useState } from 'react'
import { ArrowRight, Check, Info } from 'lucide-react'
import {
  character,
  identity,
  chars,
  cones,
  sets,
  resolve,
  template,
  memberSchema,
  type Member,
  type Config,
} from '../engine/model'
import { mainStats5Max } from '../engine/traces'
import { stat, fmt, Modal, Num } from './common'
const word = {
  spd: '速度',
  atk: '攻击力',
  crit: '暴击率 %',
  cd: '暴击伤害 %',
  bonus: '属性增伤 %',
  err: '能量恢复效率 %',
  hp: '生命上限',
  def: '防御力',
  ehr: '效果命中 %',
  res: '效果抵抗 %',
  start: '初始能量 %',
  elation: '欢愉度 %',
  break: '击破特攻 %',
  heal: '治疗量加成 %',
  atkPct: '攻击力 %',
  hpPct: '生命 %',
  defPct: '防御力 %',
  spdPct: '速度 %',
}
const gearLabels = { spd: '固定速度', atk: '固定攻击', hp: '固定生命', def: '固定防御' }
const limits = {
  spd: 400,
  atk: 30000,
  hp: 50000,
  def: 20000,
  crit: 200,
  cd: 600,
  bonus: 500,
  err: 200,
  ehr: 300,
  res: 300,
  start: 100,
  elation: 1000,
  break: 600,
  heal: 200,
  atkPct: 500,
  hpPct: 500,
  defPct: 500,
  spdPct: 200,
}
type Prop = keyof typeof word
const mainStats = [
  ['躯干', 'heal', 'crit', 'cd', 'atkPct', 'hpPct', 'defPct', 'ehr'],
  ['脚部', 'spd', 'atkPct', 'defPct', 'hpPct'],
  ['位面球', 'bonus', 'atkPct', 'hpPct', 'defPct'],
  ['连结绳', 'break', 'err', 'atkPct', 'hpPct', 'defPct'],
]

// 常规档与自定义预算的结果跟随遗器保留。满档分配还要考虑光锥、套装及星魂提供的暴击率。
function editMember(base: Member, changes: Partial<Member>): Member {
  const next = { ...base, ...changes }
  if (base.mode !== 'gear' || !next.relicFit) return next
  if (Object.keys(changes).some((k) => k !== 'start' && k !== 'elation' && Object.hasOwn(word, k)))
    return { ...next, relicFit: undefined }
  return changeEquipment(base, changes)
}

export function MemberEditor({
  fixedMember = false,
  cfg,
  i,
  save,
  close,
}: {
  cfg: Config
  i: number
  fixedMember?: boolean
  save: (m: Member) => void
  close: () => void
}) {
  const review = useGearSwitch(cfg, i)
  const [relicBusy, lockKit] = useState(false)
  const [m, setMember] = useState(cfg.team[i]),
    [panel, cache] = useState(cfg.team[i]),
    [gear, keep] = useState<Member | null>(null)
  const [main, selectMain] = useState<string[]>(
    () => m.relicFit?.mains ?? planFor(m.id, m.relicRole).mains,
  )
  function set(next: Member) {
    // 切换角色与重选推荐主属性时同步手填草稿，避免沿用前一位角色的主词条。
    if (m.id !== next.id || (next.relicFit && next.relicFit.mains !== m.relicFit?.mains))
      selectMain(next.relicFit?.mains ?? planFor(next.id, next.relicRole).mains)
    setMember(next)
  }
  const update = (changes: Partial<Member>) => {
    const keys = Object.keys(changes).map((k) => (k === 'rank' ? 'cone' : k)) as MemberEdit[]
    set(recordMember(m, editMember(m, changes), keys))
  }
  const isGear = m.mode === 'gear',
    u = resolve(m)
  const entry = entryPanel(
    cfg.team.map((x, slot) => (slot === i ? u : resolve(x))),
    i,
    !!cfg.encounter,
    cfg.encounter?.techniques,
    cfg.encounter?.challenge,
    cfg.encounter?.challengeChoice,
  )
  const bad = cfg.team.some((x, j) => j !== i && identity(x.id) === identity(m.id))
  const slots = sets.filter((x) => x.kind === 'cavern')
  function toGear() {
    if (isGear) return
    const next = gear
      ? editMember(gear, {
          eidolon: m.eidolon,
          eidolonPinned: m.eidolonPinned,
          training: m.training,
          exRank: m.exRank,
          start: m.start,
        })
      : equipRecommended(m)
    review('切换到装备模式', m, next, (value) => {
      if (value.mode === 'gear') cache(m)
      set(value)
    })
  }
  function toPanel() {
    if (!isGear) return
    const next: Member =
      panel.mode === 'panel'
        ? {
            ...panel,
            eidolon: m.eidolon,
            eidolonPinned: m.eidolonPinned,
            training: m.training,
            exRank: m.exRank,
            start: m.start,
          }
        : {
            ...template(m.id),
            eidolon: m.eidolon,
            eidolonPinned: m.eidolonPinned,
            training: m.training,
            exRank: m.exRank,
            cone: m.cone,
            rank: m.rank,
            conePinned: m.conePinned,
            relicRole: m.relicRole,
            start: m.start,
            atk: u.atk,
            hp: u.hp,
            def: u.def,
            spd: u.spd,
            err: u.err,
            crit: u.crit,
            cd: u.cd,
            bonus: u.bonus,
            ehr: u.ehr,
            res: u.res,
            elation: u.elation ?? 0,
            break: u.break,
            heal: u.heal,
          }
    review('切换到手填面板', m, next, (value) => {
      if (value.mode === 'panel') keep(m)
      set(value)
    })
  }
  return (
    <Modal title={fixedMember ? '编辑候选 · ' + u.c.name : '编辑队员 · 0' + (i + 1)} close={close} wide>
      <div className="row editHead">
        <Avatar id={m.id} size={38} />
        <select
          aria-label="选择角色"
          disabled={fixedMember}
          value={m.id}
          onChange={(e) => {
            const next = newMember(e.target.value)
            review('更换角色', m, next, (value) => {
              set(value)
              cache(value)
              keep(null)
            })
          }}
        >
          {chars.map((c) => (
            <option value={c.id} key={c.id}>
              {c.name}　{c.element} · {c.path}　{c.release}
            </option>
          ))}
        </select>
        <small className="legacy-caption">
          <ElementIcon name={u.c.element} size={18} />
          <PathIcon name={u.c.path} size={17} /> Lv.80 · {m.training ? '自定义技能' : '满行迹'}
        </small>
      </div>
      {fixedMember && cfg.encounter?.moc && (
        <p className="hint">混沌试跑按 50% 常规能量开场。这里的初始能量设置保留给其他关卡。</p>
      )}
      <EidolonPicker
        member={m}
        onChange={(eidolon) => set(recordMember(m, chooseStars(m, eidolon), ['eidolon']))}
      />
      <SkillEditor member={m} change={set} />
      <label className="legacy-eid-pin">
        <input
          type="checkbox"
          aria-label="固定星魂"
          checked={!!m.eidolonPinned}
          onChange={() => set(recordMember(m, toggleStarPin(m), ['eidolon']))}
        />
        固定星魂
        <small>{m.eidolonPinned ? '换档保留 E' + (m.eidolon ?? 0) : '手选星魂后自动固定'}</small>
      </label>
      <ExRank
        id={m.id}
        active={m.exRank}
        change={(exRank) => update({ exRank: exRank || undefined })}
      />
      {!cfg.encounter && m.exRank && (
        <p className="warning">固定单靶不创建奇缘追击与神君，奇缘只在战斗模式生效。</p>
      )}
      {!cfg.encounter && !!m.eidolon && (
        <p className="warning">固定靶只包含部分星魂效果。切换至单波实战可检查多目标和状态触发。</p>
      )}
      {['1308', '1220', '1407', '1408', '1415', '1506', '1511'].includes(m.id) && (
        <p className="hint">
          {
            (
              {
                '1308': '黄泉开场获得 5 点残梦，9 点可用终结技。',
                '1220': '飞霄开场获得 3 点飞黄，6 点可用终结技。',
                '1407': '遐蝶按全队损血和治疗积累新蕊，满级队伍上限 34,000。',
                '1408': '白厄获得 12 点火种后可以变身。',
                '1506':
                  '银狼 LV.999 开大消耗 60 隐藏分，进入无敌玩家后回 20 点。上限 300，阿哈升格后为 360，二魂及以上为 999。',
                '1511': '星神★阿哈需要 8 点愿力，最多持有 10 点。',
                '1415': '昔涟首次开大需要 24 点追忆，后续需要 12 点。',
              } as Record<string, string>
            )[m.id]
          }{' '}
          资源由专属机制决定，忽略初始能量与常规回能。
        </p>
      )}
      {u.c.path === '欢愉' && (
        <p className="hint">
          {isGear
            ? '填写装备提供的额外欢愉度，行迹与常驻装备效果自动计入。'
            : '填写战斗外欢愉度，数值 20 表示 20%。'}
          战斗内的属性转化另算。
        </p>
      )}
      {bad && <p className="warning">该角色或其其他命途已在队伍中。</p>}
      <div className="seg">
        <button className={!isGear ? 'active' : ''} onClick={toPanel}>
          录入最终面板
        </button>
        <button className={isGear ? 'active' : ''} onClick={toGear}>
          由装备计算
        </button>
      </div>
      {isGear && (
        <RelicFit
          review={review}
          key={m.id + '-' + (m.relicRole ?? 'main')}
          initialSpeed={entry.initial}
          member={m}
          apply={set}
          lock={lockKit}
        />
      )}
      <p className="hint">
        {isGear
          ? '角色、光锥、满级小行迹和套装属性自动计算。下方为遗器主副词条合计，手动修改合计后会取消档位关联。百分数填 10 即 10%。'
          : '填战斗外的最终数值。光锥仅用于确定基础攻击力，供战斗中百分比增益使用。请勿重复添加常驻效果。'}
      </p>
      <div className="grid2">
        <label>
          <span className="legacy-caption">
            <ConeIcon id={m.cone} size={19} />
            光锥 · 80 级
          </span>
          <select
            aria-label="光锥 · 80 级"
            value={m.cone}
            onChange={(e) => update({ cone: e.target.value })}
          >
            <option value="">未装备</option>
            {[...cones]
              .sort((a, b) => Number(b.path === u.c.path) - Number(a.path === u.c.path))
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} · {x.path}
                </option>
              ))}
          </select>
        </label>
        {isGear ? (
          <label>
            叠影等级
            <select
              aria-label="叠影等级"
              value={m.rank}
              onChange={(e) => update({ rank: +e.target.value })}
            >
              {[1, 2, 3, 4, 5].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        ) : (
          <label>
            <span className="legacy-caption">
              <StatIcon name="atk" />
              基础攻击力（角色 + 光锥）
            </span>
            <output>{stat(u.baseAtk)}</output>
          </label>
        )}
        {isGear &&
          (['set1', 'set2', 'planar'] as const).map((k, j) => (
            <label key={k}>
              <span className="legacy-caption">
                <SetIcon id={m[k]} size={19} />
                {['隧洞遗器 · 2 件', '另 2 件（同套触发 4 件）', '位面饰品 · 2 件'][j]}
              </span>
              <select value={m[k] ?? 0} onChange={(e) => update({ [k]: e.target.value })}>
                <option value="">未选择</option>
                {(k === 'planar' ? sets.filter((x) => x.kind === 'planar') : slots).map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
      </div>
      {isGear && (
        <>
          <details className="fold">
            <summary>快速填入五星 +15 主词条</summary>
            <p className="hint">
              手动配装时使用。保留套装，按所选主词条和固定的头部生命、手部攻击重填，清空原有副词条和档位。
            </p>
            <div className="grid2">
              {mainStats.map(([key, ...values], i) => (
                <label key={key}>
                  <span className="legacy-caption">
                    <StatIcon name={main[i] === 'bonus' ? u.c.element : main[i]} />
                    {key}
                  </span>
                  <select
                    value={main[i]}
                    onChange={(e) => selectMain(main.map((x, j) => (j === i ? e.target.value : x)))}
                  >
                    {values.map((x) => (
                      <option key={x} value={x}>
                        {word[x as Prop]}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <button
              className="secondary"
              onClick={() => {
                const changes: Partial<Record<Prop, number>> = {
                  atk: mainStats5Max.atk,
                  hp: mainStats5Max.hp,
                }
                for (const k of Object.keys(word) as Prop[])
                  if (k !== 'start' && k !== 'elation' && !changes[k]) changes[k] = 0
                for (const stat of main as (keyof typeof mainStats5Max & Prop)[])
                  changes[stat] = (changes[stat] ?? 0) + mainStats5Max[stat]
                const next = recordMember(
                  m,
                  editMember(m, changes),
                  Object.keys(changes) as MemberEdit[],
                )
                review('重填主词条', m, next, set)
              }}
            >
              填入主词条
            </button>
          </details>
          <div className="tip">
            计算面板　
            <StatIcon name="spd" size={14} />
            速度 <span title={String(u.spd)}>{stat(u.spd)}</span>　<StatIcon name="atk" size={14} />
            攻击 {stat(u.atk)}　<StatIcon name="crit" size={14} />
            双暴 {stat(u.crit)}% / {stat(u.cd)}% 　<StatIcon name={u.c.element} size={14} />
            增伤 {stat(u.bonus)}%　
            <StatIcon name="err" size={14} />
            回能 {stat(u.err)}%
            <div>
              队内入场速度 <span title={String(entry.initial)}>{stat(entry.initial)}</span> · 首动基线{' '}
              {fmt(entry.first, 4)} 行动值
              {u.planar === '308' && (entry.advance ? ' · 翁瓦克提前 40%' : ' · 翁瓦克未触发')}
            </div>
          </div>
        </>
      )}
      <div className="grid3">
        {(Object.keys(word) as Prop[])
          .filter(
            (k) =>
              (k !== 'elation' ||
                u.c.path === '欢愉' ||
                cfg.team.some((x) => resolve(x).c.path === '欢愉')) &&
              (isGear || !k.endsWith('Pct')) &&
              !(
                k === 'start' && ['1308', '1220', '1407', '1408', '1415', '1506', '1511'].includes(m.id)
              ),
          )
          .map((k) => (
            <label key={k}>
              <span className="legacy-caption">
                <StatIcon name={k === 'bonus' ? u.c.element : k === 'start' ? 'energy' : k} size={15} />
                {isGear && k in gearLabels ? gearLabels[k as keyof typeof gearLabels] : word[k]}
              </span>
              <span className={word[k].includes('%') ? 'stat-percent' : 'stat-field'}>
                <Num
                  attribute
                  min={!isGear && ['hp', 'atk', 'spd', 'err'].includes(k) ? 1 : 0}
                  max={limits[k]}
                  value={m[k] ?? 0}
                  onChange={(v) => update({ [k]: v })}
                />
              </span>
            </label>
          ))}
      </div>
      {isGear && u.effects.length > 0 && (
        <details className="fold">
          <summary>
            检查装备效果 ·{' '}
            {
              u.effects.filter((e) =>
                e.from === '308' && e.stat === 'advance' ? !!entry.advance : e.on,
              ).length
            }{' '}
            项计入静态面板或开局
          </summary>
          {[...new Set(u.effects.map((e) => e.from))].map((id) => (
            <p key={id} className="hint">
              <b>
                {id.length === 3 ? <SetIcon id={id} size={18} /> : <ConeIcon id={id} size={18} />}
                {[...sets, ...cones].find((x) => x.id === id)?.name}
              </b>
              　{loadoutNotes[id]}
            </p>
          ))}
          {u.effects.map((e, j) => (
            <p className="hint" key={j}>
              {e.from === '308' && e.stat === 'advance'
                ? entry.advance
                  ? '入场生效'
                  : '入场未触发'
                : e.on
                  ? '已纳入'
                  : e.disabled && e.stat !== 'note'
                    ? '不匹配'
                    : '未计入静态面板'}{' '}
              · {[...sets, ...cones].find((x) => x.id === e.from)?.name}　
              {e.stat !== 'note' &&
                ((word as Record<string, string>)[e.stat] ||
                  (
                    {
                      advance: '拉条',
                      ignore: '无视防御',
                      skillBonus: '战技增伤',
                      ultBonus: '终结技增伤',
                      basicBonus: '普攻增伤',
                      followBonus: '追击增伤',
                      break: '击破特攻',
                      heal: '治疗量',
                    } as Record<string, string>
                  )[e.stat]) +
                  ' +' +
                  stat(e.value)}{' '}
              {e.when}
            </p>
          ))}
        </details>
      )}
      <p className="hint">
        <Info size={14} /> 单波机制　{kitNotes[u.id]?.active} {kitNotes[u.id]?.limits}
      </p>
      <div className="row end modalBottom">
        <button className="secondary" onClick={close}>
          取消
        </button>
        <button
          className="primary"
          disabled={relicBusy || bad || !memberSchema.safeParse(m).success}
          onClick={() =>
            save(m.mode === 'panel' && cfg.team[i].mode !== 'panel' ? recordMember(m, m, ['panel']) : m)
          }
        >
          应用配置 <Check size={16} />
        </button>
      </div>
    </Modal>
  )
}
export function Settings({
  cfg,
  save,
  close,
}: {
  cfg: Config
  save: (c: Config) => void
  close: () => void
}) {
  const [c, set] = useState(cfg)
  const stage = getStage(c.encounter?.challenge)
  const fields = [
    ['enemyLevel', '敌人等级', 1, c.encounter?.waves?.flat().some((x) => x.enemyId) ? 100 : 120],
    ['enemySpd', '敌人速度', 1, 500],
    ['enemyRes', '敌方效果抵抗 %', 0, 100],
    ['resistance', '统一属性抗性 %', -50, 90],
    ['shred', '额外减防 %', 0, 100],
    ['vulnerability', '易伤 %', 0, 200],
    ['sp', '初始战技点', 0, pointLimit(c.team)],
    ['threshold', c.encounter ? '有效伤害目标' : '直伤目标', 1, 1e9],
    ['seed', '随机种子', 0, 4294967295],
  ] as const
  return (
    <Modal title="推演环境" close={close} wide>
      {stage ? (
        <>
          <StageInfo stage={stage} choice={c.encounter?.challengeChoice} compact />
          <Techniques config={c} onChange={set} />
        </>
      ) : (
        <EncounterEditor config={c} onChange={set} />
      )}
      <div className="grid2">
        {fields
          .filter(([k]) => !stage || ['sp', 'threshold', 'seed'].includes(k))
          .filter(([k]) => !(c.encounter?.waves || c.encounter?.enemies) || k !== 'enemySpd')
          .map(([k, title, min, max]) => (
            <label key={k}>
              {title}
              <Num
                value={c[k]}
                min={min}
                max={max}
                step={['enemyLevel', 'seed', 'sp'].includes(k) ? 1 : 'any'}
                onChange={(v) => set(k === 'enemyLevel' ? levelChange(c, v) : { ...c, [k]: v })}
              />
            </label>
          ))}
        {!c.encounter && (
          <label>
            韧性状态
            <select value={+c.broken} onChange={(e) => set({ ...c, broken: e.target.value === '1' })}>
              <option value="0">全程未击破</option>
              <option value="1">全程已击破</option>
            </select>
          </label>
        )}
      </div>
      <p className="hint">额外减防和易伤只修正伤害公式，不增加敌人的负面状态数量。</p>
      <div className="row end modalBottom">
        <button className="secondary" onClick={close}>
          取消
        </button>
        <button className="primary" onClick={() => save(c)}>
          应用 <ArrowRight size={16} />
        </button>
      </div>
    </Modal>
  )
}
