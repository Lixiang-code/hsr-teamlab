import { useMemo } from 'react'
import { Gauge } from 'lucide-react'
import { decodeOrder } from '../engine/boardOrderGear'
import type { Outfit } from '../engine/benchKits'
import type { Lineup } from '../engine/lineups'
import { character, resolve, type Config } from '../engine/model'
import { statNames, subKeys } from '../engine/relicTypes'
import { benchGrades, buildParty } from '../engine/teamBench'
import { fmt, stat } from './numbers'
import './board-order.css'

const signed = (n: number) => (n > 0 ? '+' : '') + (Math.abs(n) < 0.05 ? fmt(n, 3) : stat(n))

export function tunedSlot(line: Lineup, roles?: Outfit) {
  return roles?.$order ? line.team.indexOf(decodeOrder(roles.$order).id) : 0
}

// 列表只解码这一行的档差。进入只读配装时才还原该档分金后的面板，比较副词条。
export function OrderTag({ roles }: { roles?: Outfit }) {
  if (!roles?.$order) return null
  const { id, delta } = decodeOrder(roles.$order)
  return (
    <span className="board-order" data-order-member={id} title="通过等预算副属性调整改变行动顺序">
      <Gauge size={13} aria-hidden="true" />
      {character(id).name} {signed(delta)} 速
    </span>
  )
}

export function OrderDetail({
  line,
  tier,
  party,
  roles,
  select,
}: {
  line: Lineup
  tier: number
  party: Config
  roles: Outfit
  select: (index: number) => void
}) {
  const before = useMemo(() => {
    const { $order, ...base } = roles
    return buildParty({ ...line, roles: base }, undefined, benchGrades[tier]).team
  }, [line, roles, tier])
  const index = tunedSlot(line, roles)
  const from = before[index]
  const to = party.team[index]
  return (
    <div className="board-order-detail">
      <button
        type="button"
        onClick={() => select(index)}
        aria-label={'查看' + character(to.id).name + '的调速配装'}
      >
        <OrderTag roles={roles} />
        {stat(resolve(from).spd)} → {stat(resolve(to).spd)}
      </button>
      {subKeys.map((key) => {
        const delta = to[key] - from[key]
        if (key === 'spd' || Math.abs(delta) < 1e-7) return null
        return (
          <span key={key}>
            {statNames[key]} {signed(delta)}
            {!['hp', 'atk', 'def'].includes(key) && '%'}
          </span>
        )
      })}
    </div>
  )
}
