// 只从公开评分里提名，不把评分靶的成绩当成玩家实关结果。
import { boxConeScores, type BoxConeTable } from '../src/engine/boxConeScores'
import { character, cones, type Config, version } from '../src/engine/model'
import type { PersonalBox } from '../src/engine/personalBox'
import { getStage } from '../src/engine/stages'
import {
  baseOnlyCone,
  conePool,
  drakePanel,
  legalTeam,
  panelKey,
  type ReservedTeam,
} from './box-cone-trials'

export function personalPicks(
  table: BoxConeTable,
  box: PersonalBox,
  config: Config,
  focus: number,
  reserve: ReservedTeam[] = [],
  stage?: string,
) {
  const m = config.team[focus]
  if (!m || !legalTeam(config.team, box, config.warehouse, reserve))
    throw Error('当前配装与 BOX 或预留队伍不符')
  const mode =
    getStage(config.encounter?.challenge)?.mode ?? (config.encounter?.moc ? 'moc' : undefined)
  const target = stage ?? (mode ? 'rating-' + mode : undefined)
  if (!target) throw Error('自定义关卡需用 --target 指定评分靶')
  const role = m.relicRole ?? 'main'
  const group = boxConeScores(table, m.id, role, target)
  if (!group || table.version !== version || !table.complete)
    throw Error('缺少当前版本、角色定位或指定评分靶，请先补跑完整评分')
  const measured = new Set(group.options.map((x) => x.cone + '/' + x.rank))
  const currentPool = conePool(m.id)
  if (
    currentPool.length !== measured.size ||
    currentPool.some((t) => !measured.has(t.cone + '/' + t.rank))
  )
    throw Error('当前评分表与光锥图鉴不一致，请先更新评分')
  const blocked: string[] = []
  const options = conePool(m.id, box)
    .flatMap((t) => {
      const team = config.team.slice()
      const member = { ...m, cone: t.cone, rank: t.rank }
      team[focus] = member
      const name = cones.find((c) => c.id === t.cone)!.name
      if (!legalTeam(team, box, config.warehouse, reserve)) {
        blocked.push(name + ' · 叠 ' + t.rank)
        return []
      }
      const baseOnly = baseOnlyCone(m.id, t.cone)
      const ref = group.options.find((x) => x.cone === t.cone && (baseOnly || x.rank === t.rank))
      // 同命途未测的真实叠影保留复测，不借用其他叠影成绩。
      const current = m.cone === t.cone && m.rank === t.rank
      return [
        {
          ...t,
          name,
          baseOnly,
          current,
          relative: ref?.relative ?? null,
          ...drakePanel(member),
          priority: current || !ref || ref.revisit || (ref.relative ?? 0) >= 100,
        },
      ]
    })
    .sort(
      (a, b) =>
        (b.relative ?? -1) - (a.relative ?? -1) ||
        Number(b.current) - Number(a.current) ||
        Number(a.baseOnly) - Number(b.baseOnly),
    )
  const bestShield = Math.max(0, ...options.map((x) => x.shield ?? 0))
  // 防护需求与输出排序独立。保留实际最厚的盾和最厚的异命途盾，同面板共享试算。
  const offPath = Math.max(0, ...options.map((x) => (x.baseOnly ? (x.shield ?? 0) : 0)))
  if (bestShield)
    for (const t of options)
      if (t.shield === bestShield || (t.baseOnly && t.shield === offPath)) t.priority = true
  const shortlist = [...new Set(options.filter((x) => x.priority).map((x) => panelKey(m.id, x)))]
  return {
    id: m.id,
    hero: character(m.id).name,
    role,
    target,
    anchor: group.anchor,
    options,
    blocked,
    shortlist,
  }
}
