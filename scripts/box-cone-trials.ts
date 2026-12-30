// 离线换锥试验。保持其他三个位置不变，不经过榜单候选、预算剪枝或缓存。
import { matchBoxLoadout } from '../src/engine/boxMatch'
import { midConeChoices } from '../src/engine/coneAllocation'
import { duplicateCones, singleCopy } from '../src/engine/coneTypes'
import { referenceLineups } from '../src/engine/lineups'
import { character, cones, type Config, type Member, version } from '../src/engine/model'
import { outfitRule } from '../src/engine/outfitStudy'
import { boxConeCount, coneCategory, type PersonalBox } from '../src/engine/personalBox'
import { getStage } from '../src/engine/stages'
import { studyBlock } from '../src/engine/studyBudget'
import { changeRole } from '../src/engine/relics'
import { baseOnlyCone, drakePanel } from '../src/engine/boxOutfits'
export { baseOnlyCone, drakePanel }
import { buildParty } from '../src/engine/teamBench'

const gear = new Map(cones.map((c) => [c.id, c]))
export type Probe = { cone: string; rank: number; category: string }
export type ResultRow = {
  damage: number
  score: number | null
  clear: number | null
  cycles?: number
  hp?: number
  alive?: number
}
export type Tested = Probe & { rows: ResultRow[]; atk?: number; shield?: number }
export type Batch = {
  version: string
  stage: string
  choice?: string
  seed: number
  start: number
  n: number
  rule: ReturnType<typeof outfitRule>
  focus: number
  lineup?: string
  team: ReturnType<typeof describe>[]
  tests: Tested[]
  blocked: Probe[]
}
export function describe(m: Member) {
  return {
    id: m.id,
    eidolon: m.eidolon ?? 0,
    exRank: !!m.exRank,
    cone: m.cone,
    rank: m.rank,
    role: m.relicRole ?? 'main',
  }
}
export function panelKey(id: string, t: Pick<Probe, 'cone' | 'rank'>) {
  const c = gear.get(t.cone)!
  return baseOnlyCone(id, t.cone) ? 'base/' + [c.hp, c.atk, c.def].join('/') : t.cone + '/' + t.rank
}
export function conePool(id: string, box?: PersonalBox) {
  const path = character(id).path
  return cones
    .flatMap((c) => {
      const category = coneCategory(c.id)
      if ((c.path !== path && !baseOnlyCone(id, c.id)) || !category) return []
      const ranks = box
        ? [1, 2, 3, 4, 5].filter((r) => boxConeCount(box, c.id, r) > 0)
        : category === '五星'
          ? [1]
          : category === '大月卡'
            ? [1, 5]
            : [5]
      return ranks.map((rank) => ({ cone: c.id, rank, category }))
    })
    .sort((a, b) => Number(b.cone === '21064') - Number(a.cone === '21064'))
}
export type ReservedTeam = { team: Member[]; warehouse?: Config['warehouse'] }
export function legalTeam(
  team: Member[],
  box?: PersonalBox,
  warehouse?: Config['warehouse'],
  reserve: ReservedTeam[] = [],
) {
  const members = reserve.length ? [...team, ...reserve.flatMap((t) => t.team)] : team
  if (
    members.some(
      (m) =>
        m.mode !== 'gear' ||
        (gear.get(m.cone)?.path !== character(m.id).path && !baseOnlyCone(m.id, m.cone)),
    )
  )
    return false
  if (duplicateCones(members).length) return false
  if (!box) return true
  const need = members.map(describe)
  // 多队共用同一个队外阿哈。若她实际出战，其他队的仓库技必须和她的穿戴一致。
  let rank: number | undefined
  for (const row of [{ team, warehouse }, ...reserve]) {
    const w = row.warehouse
    if ((w?.moon && !box.heroes['1407']) || (w?.wall && !box.heroes['1506'])) return false
    if (w?.aha === undefined || row.team.slice(0, 4).some((m) => m.id === '1511')) continue
    if (rank !== undefined && rank !== w.aha) return false
    rank = w.aha
  }
  if (rank !== undefined) {
    const holder = box.heroes['1511']
    if (!holder) return false
    const worn = need.find((m) => m.id === '1511')
    if (worn && (worn.cone === '23065' ? worn.rank : 0) !== rank) return false
    if (!worn && rank) need.push({ id: '1511', ...holder, cone: '23065', rank, role: 'main' })
  }
  return matchBoxLoadout(box, need).exact
}
// 参考组只用公开预设。各形态固定一个队友环境；让出同命途的限一锥后所有试穿都保持这个环境。
export function referenceTeam(id: string, stage: string, role?: string) {
  const line = referenceLineups
    .filter((l) => l.team.includes(id))
    .sort((a, b) => {
      const priority = (l: typeof a) =>
        Number(role ? (l.roles?.[id] ?? 'main') === role : !l.roles?.[id]) * 4 +
        Number(l.focus?.includes(id)) * 2 +
        Number(l.team[0] === id)
      return priority(b) - priority(a)
    })[0]
  if (!line || !getStage(stage)?.ratingTarget) throw Error('请指定已有形态和评分靶')
  const config = buildParty(line, stage, '中')
  const focus = line.team.indexOf(id)
  if (role && role !== (config.team[focus].relicRole ?? 'main'))
    config.team[focus] = changeRole(config.team[focus], role)
  const path = character(id).path
  config.team = config.team.map((m, i) => {
    if (
      i === focus ||
      !singleCopy(m.cone) ||
      (character(m.id).path !== path && !baseOnlyCone(id, m.cone))
    )
      return m
    const ordinary = conePool(m.id).filter((x) => x.category === '普通四星')
    const preferred = midConeChoices(m).find((key) => ordinary.some((x) => x.cone === key))
    return { ...m, cone: preferred ?? ordinary[0].cone, rank: 5 }
  })
  return { lineup: line.id, config, focus }
}
export function probe(input: {
  config: Config
  focus: number
  n: number
  start?: number
  box?: PersonalBox
  reserve?: ReservedTeam[]
  lineup?: string
  only?: Set<string>
}): Batch {
  const { config, focus, n, start = 0, box, reserve = [], lineup } = input
  if (
    !Number.isInteger(n) ||
    n < 2 ||
    n > 1000 ||
    !Number.isSafeInteger(start) ||
    start < 0 ||
    start > 1e7
  )
    throw Error('请检查每批样本数和起始编号')
  if (!config.team[focus] || !legalTeam(config.team, box, config.warehouse, reserve))
    throw Error('请确认整队的实际星魂、奇缘、命途与光锥库存，并检查跨队占用')
  const tests: Tested[] = [],
    blocked: Probe[] = []
  const orig = config.team[focus]
  const panels = new Map<string, ResultRow[]>()
  for (const option of conePool(orig.id, box)) {
    const k = panelKey(orig.id, option)
    if (input.only && !input.only.has(k)) continue
    const { cone, rank } = option
    const team = config.team.slice()
    team[focus] = { ...orig, cone, rank }
    if (!legalTeam(team, box, config.warehouse, reserve)) {
      blocked.push(option)
      continue
    }
    const panel = drakePanel(team[focus])
    const cached = panels.get(k)
    if (cached) {
      tests.push({ ...option, ...panel, rows: cached })
      continue
    }
    const { rows } = studyBlock({
      config: { ...config, team },
      focus,
      start,
      count: 2 * n,
      until: Infinity,
      collectOutfit: true,
    })
    tests.push({
      ...option,
      ...panel,
      rows: rows.map((x) => ({
        damage: x.damage300,
        score: x.score,
        clear: x.clear,
        cycles: x.spentCycles,
        hp: x.remainingHP,
        alive: x.alive,
      })),
    })
    panels.set(k, tests.at(-1)!.rows)
  }
  const e = config.encounter
  return {
    version,
    seed: config.seed,
    start,
    n,
    focus,
    lineup,
    stage: e?.challenge ?? (e?.moc ? 'moc' : 'custom'),
    choice: e?.challengeChoice,
    rule: outfitRule(config),
    team: config.team.map(describe),
    tests,
    blocked,
  }
}
