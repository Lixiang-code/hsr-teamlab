import { useState } from 'react'
import { Check, Search } from 'lucide-react'
import { chars, identity, type Config, type Member } from '../engine/model'
import { buildGrade, gradeLabel, gradeStars } from '../engine/gradeStars'
import { recommendedCone } from '../engine/conePlans'
import { gearName, itemName } from '../engine/gearChoices'
import { grades, statNames, type Grade } from '../engine/relicTypes'
import { planFor, rolePlans } from '../engine/relicPlans'
import { newMember } from '../engine/relics'
import { gearCode, memberCode } from './investment'
import { Avatar, ConeIcon, ElementIcon, elements, PathIcon, paths } from './Symbols'
import { Modal, stat } from './common'
import './pool-picker.css'

type Props = {
  current?: Member
  excluded: string[]
  saved: { name: string; config: Config }[]
  grade: Grade
  pick: (m: Member) => void
  close: () => void
}
const sources = [
  ['keep', '沿用当前'],
  ['preset', '推荐配装'],
  ['saved', '我的方案'],
] as const
type Source = (typeof sources)[number][0]

const ordered = [...chars].reverse().sort((a, b) => Number(b.release) - Number(a.release))
const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[.\s·★&•]/g, '')
    .replace(/lv(?=999)/g, '')
    .replace(/瑕蝶/g, '遐蝶')

export function PoolPicker({ current, excluded, saved, grade, pick, close }: Props) {
  const [keyword, search] = useState('')
  const [element, setElement] = useState('')
  const [path, setPath] = useState('')
  const [savedOnly, setSavedOnly] = useState(false)
  const [id, select] = useState(current?.id ?? '')
  const [source, setSource] = useState<Source>(current ? 'keep' : 'preset')
  const [slot, setSlot] = useState(0)
  const [tier, setTier] = useState<Grade>(() => {
    const g = current && buildGrade(current)
    return g ?? grade
  })
  const [role, setRole] = useState(current?.relicRole ?? 'main')
  const [failure, warn] = useState('')
  const filterKey = [keyword, element, path, savedOnly].join('|')
  const query = normalize(keyword)
  const list = ordered.filter(
    (c) =>
      (!element || c.element === element) &&
      (!path || c.path === path) &&
      (!savedOnly || saved.some((s) => s.config.team.some((m) => m.id === c.id))) &&
      normalize(c.name + c.element + c.path + c.id + c.release).includes(query),
  )
  const selected = list.find((c) => c.id === id && !excluded.includes(id))
  const same = current?.id === id
  const forms = selected && excluded.some((x) => identity(x) === identity(id))
  const matches = saved.flatMap((s) => {
    const member = s.config.team.find((x) => x.id === id)
    return member ? [{ name: s.name, member }] : []
  })
  const reused = source === 'keep' ? current : source === 'saved' ? matches[slot]?.member : undefined

  // 下方预览只读角色、光锥和遗器方案目录。生成新成员仅发生在确认时。
  const plan = selected && source === 'preset' ? planFor(id, role, tier) : undefined
  const light = plan ? recommendedCone(id, tier, role) : reused
  const mains = plan?.mains ?? reused?.relicFit?.mains
  const sets = plan?.sets ?? (reused && [reused.set1, reused.set2, reused.planar])
  function choose(next: string) {
    warn('')
    select(next)
    const existing = current?.id === next
    setSource(savedOnly ? 'saved' : existing ? 'keep' : 'preset')
    setSlot(0)
    setRole(existing ? (current?.relicRole ?? 'main') : 'main')
  }
  function confirm() {
    if (!selected || (!plan && !reused)) return
    let result: Member
    try {
      result = reused ? structuredClone(reused) : newMember(id, tier, role)
    } catch {
      warn('无法读取此配装，请选择其他配装或使用已保存的角色。')
      return
    }
    pick(result)
  }
  return (
    <Modal title={current ? '调整候选角色' : '添加候选角色'} wide close={close}>
      <div className="pool-picker">
        <div className="pool-pick-filters">
          <div className="pool-pick-search">
            <Search size={15} aria-hidden />
            <input
              type="search"
              aria-label="搜索候选角色"
              placeholder="搜索角色名或编号"
              value={keyword}
              onChange={(e) => search(e.target.value)}
            />
          </div>
          <select aria-label="候选属性" value={element} onChange={(e) => setElement(e.target.value)}>
            <option value="">全部属性</option>
            {Object.keys(elements).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <select aria-label="候选命途" value={path} onChange={(e) => setPath(e.target.value)}>
            <option value="">全部命途</option>
            {Object.keys(paths).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </div>
        <div className="pool-pick-meta">
          <span>{list.length} 个角色形态</span>
          {saved.length > 0 && (
            <button
              type="button"
              aria-pressed={savedOnly}
              onClick={() => {
                setSavedOnly(!savedOnly)
                if (!savedOnly && matches.length) setSource('saved')
              }}
            >
              {savedOnly && <Check size={13} />}只看已保存
            </button>
          )}
          {(keyword || path || element || savedOnly) && (
            <button
              type="button"
              className="link"
              onClick={() => {
                search('')
                setElement('')
                setPath('')
                setSavedOnly(false)
              }}
            >
              清除筛选
            </button>
          )}
        </div>
        <div className="pool-pick-list" key={filterKey} role="group" aria-label="候选角色列表">
          {list.map((c) => {
            const disabled = excluded.includes(c.id)
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={c.id === id && !disabled}
                aria-label={c.name + (disabled ? ' · 已在候选中' : '')}
                disabled={disabled}
                onClick={() => choose(c.id)}
              >
                <Avatar id={c.id} size={34} />
                <span>
                  <strong>{c.name}</strong>
                  <small>
                    <ElementIcon name={c.element} size={15} />
                    <PathIcon name={c.path} size={14} />
                    {disabled ? '已选' : c.path}
                  </small>
                </span>
              </button>
            )
          })}
          {!list.length && <p>没有匹配的角色，请调整筛选。</p>}
        </div>
        {selected && light && (
          <div className="pool-pick-editor">
            <div className="pool-pick-source">
              <b>{selected.name}</b>
              <div className="seg" role="group" aria-label="候选配装来源">
                {sources
                  .filter(([key]) =>
                    key === 'keep' ? same : key === 'saved' ? matches.length > 0 : true,
                  )
                  .map(([key, text]) => (
                    <button
                      type="button"
                      key={key}
                      className={source === key ? 'active' : ''}
                      aria-pressed={source === key}
                      onClick={() => {
                        setSource(key)
                        warn('')
                      }}
                    >
                      {text}
                    </button>
                  ))}
              </div>
            </div>
            {source === 'preset' && (
              <div className="pool-pick-build">
                <label>
                  配装档位
                  <select
                    aria-label="候选档位"
                    value={tier}
                    onChange={(e) => {
                      warn('')
                      setTier(e.target.value as Grade)
                    }}
                  >
                    {grades.map((g) => (
                      <option key={g} value={g}>
                        {gradeLabel(g)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  配装方案
                  <select
                    aria-label="候选配装方案"
                    value={role}
                    onChange={(e) => {
                      warn('')
                      setRole(e.target.value)
                    }}
                  >
                    {rolePlans[id].map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            {source === 'saved' && (
              <label>
                复用方案中的{selected.name}
                <select
                  aria-label="候选已保存方案"
                  value={slot}
                  onChange={(e) => setSlot(Number(e.target.value))}
                >
                  {matches.map(({ name, member }, j) => (
                    <option key={j} value={j}>
                      {name} · {memberCode(member)} ·{' '}
                      {member.mode === 'panel' ? '手填面板' : itemName(member.cone)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="pool-pick-preview" aria-live="polite">
              {reused?.mode !== 'panel' && light.cone && <ConeIcon id={light.cone} size={38} />}
              <div>
                <b>
                  {reused ? memberCode(reused) : gearCode(gradeStars(id, tier), light.cone, light.rank)}
                  {reused?.exRank && ' · 奇缘'}
                  {reused?.relicFit && ' · ' + gradeLabel(buildGrade(reused) ?? reused.relicFit.grade)}
                  {reused?.mode === 'panel'
                    ? ' · 手填面板'
                    : ' · ' + itemName(light.cone) + (light.cone ? ' · 叠影 ' + light.rank : '')}
                </b>
                {reused?.mode === 'panel' && (
                  <small>
                    速度 {stat(reused.spd)} · 攻击 {stat(reused.atk)} · 生命 {stat(reused.hp)}
                  </small>
                )}
                {reused?.mode !== 'panel' && sets && (
                  <small>
                    {gearName({ id: sets[0], other: sets[1] })} · {itemName(sets[2])}
                  </small>
                )}
                {reused?.mode !== 'panel' && mains && (
                  <small>
                    {mains
                      .map((m) => (m === 'bonus' ? selected.element + '伤' : statNames[m]))
                      .join(' / ')}
                  </small>
                )}
              </div>
            </div>
            {forms && <small>候选中已有同身份的其他形态，比较时每支队伍只会选用一种。</small>}
            {failure && (
              <p className="warning" role="alert">
                {failure}
              </p>
            )}
          </div>
        )}
        <div className="pool-pick-actions">
          {!selected && <small>选择一名角色，再确认配装。</small>}
          <button type="button" className="link" onClick={close}>
            取消
          </button>
          <button type="button" className="primary" onClick={confirm} disabled={!selected || !light}>
            {current ? '更新候选' : '加入候选'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
