import { ConeIcon, PathIcon } from './Symbols'
import './legacy-icons.css'
import { ChevronDown, ExternalLink } from 'lucide-react'
import { cones, resolve, type Member } from '../engine/model'
import { conesFor, recommendedCone, tierNames, tiers } from '../engine/conePlans'
import { limitedStock, middleSource, singleCopy } from '../engine/coneTypes'
import { planFor } from '../engine/relicPlans'
import { buildGrade } from '../engine/gradeStars'
import { gearCritCap } from '../engine/relicTypes'
import { changeEquipment } from '../engine/relics'
import './cone.css'

const catalog = new Map(cones.map((x) => [x.id, x]))
export const coneName = (key: string) => catalog.get(key)?.name ?? '未装备'
function route(key: string) {
  const source = middleSource(key) ?? limitedStock.get(key)?.source
  return source === '聚灵铸星' ? '聚灵铸星 · 4 光锥碎忆' : source
}
function Options({
  id,
  member,
  apply,
  role = member?.relicRole,
}: {
  id: string
  role?: string
  member?: Member
  apply?: (m: Member) => void
}) {
  const plan = conesFor(id, role)
  const mid = recommendedCone(id, '中', role)
  return (
    <>
      <div className="cone-list">
        {tiers.map((key) => {
          const cone = plan[key],
            info = catalog.get(cone)!
          const ranks = key === 'high' ? [1, 5] : key === 'mid' ? [mid.rank] : [5]
          return (
            <div className="cone-line" key={key} data-tier={key}>
              <span className="cone-tier">{tierNames[key]}</span>
              <div>
                <b>
                  <ConeIcon id={cone} size={27} />
                  {info.name}
                </b>
                <small>
                  <PathIcon name={info.path} size={14} />
                  {info.rarity} 星 · {singleCopy(cone) && '限一 · '}
                  {route(cone) ?? (key === 'low' ? '其他四星' : '高配推荐')}
                </small>
              </div>
              <div className="cone-ranks">
                {ranks.map((rank) =>
                  member && apply ? (
                    <button
                      type="button"
                      key={rank}
                      aria-label={'仅更换光锥 · ' + tierNames[key] + ' · 叠影 ' + rank}
                      aria-pressed={member.cone === cone && member.rank === rank}
                      onClick={() => apply(changeEquipment(member, { cone, rank }))}
                    >
                      叠 {rank}
                    </button>
                  ) : (
                    <span key={rank}>叠 {rank}</span>
                  ),
                )}
              </div>
            </div>
          )
        })}
      </div>
      <p>{plan.note}</p>
      <div className="cone-source">
        <span>高配用叠影 1，顶配和作弊用叠影 5。</span>
        <a href={plan.source} target="_blank" rel="noreferrer">
          光锥参考 <ExternalLink size={12} />
        </a>
      </div>
    </>
  )
}
export function ConeInfo({ id, role }: { id: string; role?: string }) {
  return (
    <section className="lib-panel lib-relic">
      <h3>默认光锥</h3>
      <Options id={id} role={role} />
    </section>
  )
}
export function ConeFit({ member, apply }: { member: Member; apply: (m: Member) => void }) {
  const { id, cone, rank, relicFit, conePinned } = member
  const plan = conesFor(id, member.relicRole)
  const grade = relicFit?.grade
  const build = buildGrade(member)
  const match = build ? recommendedCone(id, build, member.relicRole) : undefined
  const slot = match?.cone === cone && match.rank === rank ? match.tier : undefined
  const swapped =
    (planFor(id, member.relicRole, grade).mains[0] === 'crit' ||
      planFor(id, member.relicRole).mains[0] === 'crit') &&
    relicFit?.mains[0] === 'cd' &&
    !relicFit.manualMains
  const overflow = resolve(member).crit > gearCritCap + 1e-8
  return (
    <div className="cone-fit">
      <div className="cone-current">
        <ConeIcon id={cone} size={27} />
        <strong>{coneName(cone)}</strong>
        {cone && <span>叠影 {rank}</span>}
        <label className="cone-pin">
          <input
            type="checkbox"
            checked={!!conePinned}
            onChange={(e) => apply({ ...member, conePinned: e.target.checked || undefined })}
          />
          固定光锥
        </label>
      </div>
      <details>
        <summary>
          <span>
            {slot
              ? tierNames[slot] +
                ' · ' +
                (route(plan[slot]) ?? (slot === 'low' ? '其他四星' : '高配推荐'))
              : grade === '自定义'
                ? '自选预算 · 保留当前光锥'
                : '当前自选'}
          </span>{' '}
          <span>
            三档推荐 <ChevronDown size={13} />
          </span>
        </summary>
        <Options id={id} member={member} apply={apply} />
        <p>点叠影可只换光锥。固定后，切换档位和全队配装都保留当前光锥及叠影。</p>
      </details>
      {overflow ? (
        <p className="cone-warning">面板暴击率超过 {gearCritCap}%，可调整躯干主属性。</p>
      ) : swapped ? (
        <p>本档已选暴伤衣，减少暴击率溢出。</p>
      ) : null}
    </div>
  )
}
