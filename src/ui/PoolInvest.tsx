import { useState } from 'react'
import { Star } from 'lucide-react'
import { character, type Member } from '../engine/model'
import type { GoldItem } from '../engine/goldTypes'
import { poolGoldMenu, defaultPoolInvestment, type PoolInvestment } from '../engine/poolInvestment'
import { memberCode } from './investment'
import { Avatar, ConeIcon } from './Symbols'
import { coneName } from './ConeFit'
import { Modal } from './common'
import './pool-invest.css'

type Props = {
  members: Member[]
  value: PoolInvestment
  save: (x: PoolInvestment) => void
  close: () => void
}

function levels(item: GoldItem, settings: PoolInvestment) {
  const cone = item.kind === 'cone'
  const prefix = cone ? 'S' : 'E'
  const from = cone && !item.original ? '新购' : prefix + item.original
  if (cone && !settings.allowRanks && item.original) return from + ' · 已关闭叠影'
  const second = settings.coins === 2 && item.cap >= 2 && (!cone || settings.allowRanks)
  return (
    from + ' → ' + prefix + (item.original + 1) + (second ? ' / ' + prefix + (item.original + 2) : '')
  )
}

export function PoolInvest({ members, value, save, close }: Props) {
  const [draft, change] = useState(value)
  const menu = poolGoldMenu(members)
  const checked = new Set(draft.enabled)
  const rankOnly = (item: GoldItem) => !draft.allowRanks && item.kind === 'cone' && item.original > 0
  const total = menu.filter((item) => checked.has(item.key) && !rankOnly(item)).length
  function toggle(key: string) {
    const enabled = checked.has(key) ? draft.enabled.filter((x) => x !== key) : [...draft.enabled, key]
    change({ ...draft, enabled })
  }
  function apply() {
    // 关闭升叠影时仍保留勾选记忆，重新开启即可恢复。求解时由费用枚举排除禁用项。
    const enabled = menu.filter((x) => checked.has(x.key)).map((x) => x.key)
    save({ ...draft, enabled })
  }
  return (
    <Modal title="可投入项目" close={close} wide>
      <div className="pool-invest">
        <div className="pool-invest-head">
          <strong>+{value.coins} 金 · 仅给上场角色分配</strong>
          <button
            type="button"
            className="link"
            onClick={() => change({ ...defaultPoolInvestment(members), coins: value.coins })}
          >
            恢复默认
          </button>
        </div>
        <small>
          手选星魂只固定起点，仍可补星魂。默认跳过常驻和手动固定的光锥。取消勾选只影响投入，不影响入队。
        </small>
        <div className="pool-invest-toggles">
          <label>
            <input
              type="checkbox"
              checked={draft.allowRanks}
              onChange={(e) => change({ ...draft, allowRanks: e.target.checked })}
            />
            允许光锥升叠影
          </label>
          <label>
            <input
              type="checkbox"
              checked={draft.refit}
              onChange={(e) => change({ ...draft, refit: e.target.checked })}
            />
            比较关键金前后的遗器
          </label>
        </div>
        <small>
          {draft.refit
            ? '保留现装，遇到关键星魂或光锥时另试同预算配装，包括受影响的队友。'
            : '每名候选沿用当前遗器，单独比较星魂与光锥的变化。'}
        </small>
        <div className="pool-invest-grid">
          {members.map((m, i) => {
            const name = character(m.id).name
            const items = menu.filter((x) => x.slot === i)
            return (
              <section key={m.id} className="pool-invest-member" aria-label={name + '可投入项目'}>
                <div className="pool-invest-hero">
                  <Avatar id={m.id} size={33} />
                  <div>
                    <b>{name}</b>
                    <small>
                      {memberCode(m)} ·{' '}
                      {m.mode === 'panel'
                        ? '手填面板'
                        : m.cone
                          ? coneName(m.cone) + ' · 叠影 ' + m.rank
                          : '未装备光锥'}
                    </small>
                  </div>
                </div>
                {items.map((item) => {
                  const disabled = rankOnly(item)
                  const active = checked.has(item.key) && !disabled
                  const caption = item.cone ? item.type + ' · ' + coneName(item.cone) : '星魂'
                  const note =
                    levels(item, draft) +
                    (item.standard ? ' · 常驻' : '') +
                    (item.pinned ? (item.kind === 'eidolon' ? ' · 换档保留' : ' · 已固定') : '')
                  return (
                    <label
                      key={item.key}
                      className="pool-invest-pick"
                      data-active={active}
                      data-disabled={disabled}
                    >
                      <input
                        type="checkbox"
                        aria-label={name + ' · ' + caption}
                        disabled={disabled}
                        checked={active}
                        onChange={() => toggle(item.key)}
                      />
                      {item.cone ? (
                        <ConeIcon id={item.cone} size={24} />
                      ) : (
                        <Star size={19} aria-hidden />
                      )}
                      <span>
                        {caption}
                        <small>{note}</small>
                      </span>
                    </label>
                  )
                })}
                {!items.length && <small>当前没有可继续提升的项目。</small>}
                {m.mode === 'panel' && items.length > 0 && <small>手填面板只比较星魂。</small>}
              </section>
            )
          })}
        </div>
      </div>
      <div className="modalBottom pool-invest-bottom">
        <span role="status">已选 {total} 项</span>
        <button type="button" className="link" onClick={close}>
          取消
        </button>
        <button type="button" className="primary" onClick={apply}>
          应用范围
        </button>
      </div>
    </Modal>
  )
}
