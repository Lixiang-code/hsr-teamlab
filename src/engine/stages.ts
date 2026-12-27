import type { Config, EnemySpec } from './model'
import kings from './kingReference.json'
import { officialStages } from './stageData'
import type { Stage, Mode } from './stageTypes'
import { mocSeasons } from './moc'
import { bossCatalog } from './bossCatalog'
import { windowAV } from './math'

export const modeNames: Record<Mode, string> = {
  moc: '混沌回忆',
  pf: '虚构叙事',
  as: '末日幻影',
  king: '异相仲裁 · 王棋',
}
export const modes: Mode[] = ['moc', 'pf', 'as', 'king']
export const challengeCycles = (limit: number) => Math.max(1, Math.ceil((limit - 50) / 100))
export const mocBenchmarks: Stage[] = mocSeasons
  .filter((s) => s.version.startsWith('4.') || ['1009', '1010'].includes(s.id))
  .flatMap((s) => {
    const f = s.floors.at(-1)!
    return (['upper', 'lower', 'third'] as const).flatMap((side, i) => {
      const waves = f[side]
      if (!waves) return []
      return [
        {
          id: 'hall-' + s.id + '-' + side,
          mode: 'moc' as const,
          level: f.level,
          limit: 550,
          waves,
          season: s.id,
          side,
          floor: f.floor,
          name: s.name + ' · ' + f.floor + ' 层' + ['上半', '下半', '第三队'][i],
          source: 'https://www.hsrarchive.cc/endgame/moc/' + s.id + '/',
          note: s.summary,
          caveat: '按单队 5 轮比较，保留本期紊流与换波规则。原挑战总轮数和组队计分请用混沌回忆页。',
        },
      ]
    })
  })
export const stageList = [...officialStages, ...mocBenchmarks]
type Element = EnemySpec['weaknesses'][number]
const anyWeak: Element[] = ['物理', '火', '冰', '雷', '风', '量子', '虚数']
export function healthBars(x: EnemySpec) {
  const b = bossCatalog[x.enemyId ?? '']
  return Array.from(
    { length: x.phases ?? x.phaseHP?.length ?? b?.phases ?? 1 },
    (_, i) => x.phaseHP?.[i] ?? Math.round(x.hp * (b?.phaseHP[i] ?? 1)),
  )
}
const average = (v: number[]) => v.reduce((s, x) => s + x, 0) / Math.max(v.length, 1)
const round = (v: number) => Number(v.toFixed(3))
function generic(pool: EnemySpec[], hp?: number): EnemySpec {
  return {
    hp: Math.max(
      1,
      Math.round(hp ?? average(pool.map((x) => healthBars(x).reduce((a, b) => a + b, 0)))),
    ),
    spd: round(average(pool.map((x) => x.spd))),
    rawDamage: round(average(pool.map((x) => x.rawDamage))),
    toughness: round(average(pool.map((x) => x.toughness))),
    effectRes: round(average(pool.map((x) => x.effectRes ?? 0))),
    rank: pool.filter((x) => x.rank === 'elite').length >= pool.length / 2 ? 'elite' : 'normal',
    weaknesses: [...anyWeak],
    resistance: 0,
  }
}
function stageRoster(stage: Stage, j: number) {
  return [...stage.waves[j], ...(stage.reserves?.[j] ?? [])]
}
const byMode = (m: Mode) => stageList.filter((s) => s.mode === m)
// 同模式等权抽取最高档节点。怪物位置与波数选最接近样本均值的真实结构，不复制特定关卡的加成、控制和召唤技能。
export function neutralSources(mode: Mode) {
  // 末日与王棋指定参照期。混沌和虚构按已收录关卡的条件筛选，扩充样本后需核对均值并重算受影响的榜单。
  const all = byMode(mode).filter(
    (s) => mode !== 'as' || s.id.startsWith('as-3022-') || s.id.startsWith('as-3001-'),
  )
  const top = all.filter((s) => s.level === Math.max(...all.map((i) => i.level)))
  if (mode === 'moc')
    return all.filter(
      (s) => s.level >= 95 && s.side !== 'third' && s.season && Number(s.season) >= 1030,
    )
  if (mode === 'king')
    return [
      ...kings.map((x, i): Stage => ({
        id: 'king-ref-' + (i + 1),
        mode: 'king',
        name: '第 ' + (i + 1) + ' 期 ' + x.name,
        level: x.level,
        limit: 900,
        source: x.source,
        note: '普通王棋面板样本',
        caveat: '仅用于平均面板',
        waves: [
          [
            {
              hp: x.hp[0],
              phaseHP: x.hp,
              spd: x.spd,
              rawDamage: x.rawDamage,
              toughness: x.toughness,
              effectRes: x.effectRes,
              weaknesses: [],
              rank: 'elite',
            },
          ],
        ],
      })),
      ...all.filter((s) => s.id === 'king-48-normal'),
    ]
  return top
}
function meanStage(mode: Mode): Stage[] {
  const src = neutralSources(mode)
  if (!src.length) return []
  const bosses = mode === 'as' || mode === 'king'
  const waves: EnemySpec[][] = [],
    reserves: EnemySpec[][] = []
  const base: Omit<Stage, 'waves'> = {
    mode,
    id: 'avg-' + mode,
    name: '通用假想敌 · ' + modeNames[mode],
    level: Math.round(average(src.map((s) => s.level))),
    limit: mode === 'moc' ? 550 : src[0].limit,
    note:
      '由 ' +
      src.length +
      ' 个关卡节点计算。统一七属性弱点、基础抗性 0，首领使用普通卡芙卡的出招与被动，保留言灵、触电、扩散与群攻，陪战单位使用重子单攻。面板沿用本玩法均值。',
    caveat:
      '内部基准只比较同类输出场景。不含赛期增益。全弱点会降低植弱收益。卡芙卡有 50% 冻结抵抗，言灵会影响解控与速度收益。没有官方积分。',
    neutral: true,
    source: src[0].source,
  }
  if (bosses) {
    const pool = src.map((s) => s.waves[0][s.bossSlot ?? 0])
    const bars = pool.map(healthBars),
      phases = Math.max(1, Math.round(average(bars.map((x) => x.length))))
    const hp = average(bars.map((x) => x.reduce((a, b) => a + b, 0))) / phases
    for (let i = 0; i < phases; i++) waves.push([generic(pool, hp)])
    base.note += ' 首领总血量均摊至 ' + phases + ' 段连续血条，每段按独立目标结算。'
  } else {
    const n = Math.round(average(src.map((s) => s.waves.length)))
    for (let j = 0; j < n; j++) {
      const rosters = src.map((s) => stageRoster(s, Math.min(j, s.waves.length - 1)))
      const pop = Math.round(average(rosters.map((r) => r.length)))
      const count = Math.min(
        pop,
        5,
        Math.round(average(src.map((s) => s.waves[Math.min(j, s.waves.length - 1)].length))),
      )
      const hp = average(
        rosters.map((r) => r.reduce((v, x) => v + healthBars(x).reduce((a, b) => a + b, 0), 0)),
      )
      const elites = rosters.flat().filter((x) => x.rank === 'elite'),
        mobs = rosters.flat().filter((x) => x.rank !== 'elite')
      const eliteCount = elites.length ? Math.min(pop, Math.round(elites.length / src.length)) : 0
      const standard = Array.from({ length: pop }, (_, i) =>
        generic(i < eliteCount ? elites : mobs.length ? mobs : elites),
      )
      const factor = hp / standard.reduce((s, x) => s + x.hp, 0)
      for (const e of standard) e.hp = Math.max(1, Math.round(e.hp * factor))
      if (eliteCount === 1 && count > 2) standard.unshift(...standard.splice(1, Math.floor(count / 2)))
      waves.push(standard.slice(0, count))
      reserves.push(standard.slice(count))
    }
    base.note += ' 每波保留平均总生命与精英、杂兵数量比例。'
  }
  // 每波只放一名能完整出招的普通卡芙卡。优先占用本波精英位，纯杂兵波选中位。
  // 不直接套用其图鉴数值，让四种环境保留各自的平均攻击基值、速度、韧性和血量。
  for (const row of waves) {
    const elite = row.findIndex((x) => x.rank === 'elite')
    const boss = elite < 0 ? Math.floor(row.length / 2) : elite
    for (const [slot, unit] of row.entries()) unit.enemyId = slot === boss ? '2004010' : '8011010'
  }
  for (const row of reserves) for (const unit of row) unit.enemyId = '8011010'
  return [{ ...base, waves, ...(reserves.some((r) => r.length) ? { reserves } : {}) }]
}
export const neutralStages = modes.flatMap(meanStage)
export const allStages = [...stageList, ...neutralStages]
// 评分专用。保留完整波次、后备和有限生命上限，最后一波只锁最后一个存活个体。
export const ratingStages: Stage[] = neutralStages.map((source) => ({
  id: 'rating-' + source.mode,
  mode: source.mode,
  level: source.level,
  limit: 300,
  neutral: true,
  ratingTarget: true,
  name: '评分靶 · ' + modeNames[source.mode],
  source: source.source,
  waves: source.waves,
  reserves: source.reserves,
  note: '普通卡芙卡按技能组行动，保留言灵、触电、扩散、群攻。保留通用假想敌的面板、波次和后备。最后一波后备清空后，仅最后存活的敌人最低保留 1 点生命。',
  caveat:
    '此前正常击杀与补位。锁血的敌人仍承受全额伤害，可击破，百分比效果按有限面板计算。只比前 300 AV 输出。',
}))
// 同一组假想敌，独立跑有限生命版本。保留后备与换波，及时清场就不再承受敌方攻击。
export const sprintStages: Stage[] = neutralStages.map((source) => ({
  ...source,
  id: 'sprint-' + source.mode,
  sprintTarget: true,
  limit: 300,
  name: '速通靶 · ' + modeNames[source.mode],
  note: '与评分靶使用相同的卡芙卡技能和敌方阵容，最后一个敌人也能正常击杀。提前清场立即结束。',
  caveat:
    '独立统计 300 AV 内通关与全员存活通关。无正式赛期增益和星级奖励。支配可能改变解控队伍的相对表现。',
}))
const registry = new Map([...allStages, ...ratingStages, ...sprintStages].map((s) => [s.id, s]))
export const getStage = (id?: string) => (id ? registry.get(id) : undefined)
export const battleLimit = (c: Config) => getStage(c.encounter?.challenge)?.limit ?? windowAV(c.cycles)
export const stageTag = (c: Config) =>
  c.encounter?.challenge ? battleLimit(c) + ' AV' : c.cycles + ' 轮'
// 校验按数据结构而非属性顺序比较，防止自选敌方配置误挂正式关卡规则。
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (
    !a ||
    !b ||
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false
  const x = a as Record<string, unknown>,
    y = b as Record<string, unknown>
  return (
    Object.keys(x).every((k) => same(x[k], y[k])) &&
    Object.keys(y).every((k) => x[k] !== undefined || y[k] === undefined)
  )
}
export function matchesStage(s: Stage, level: number, cycles: number, waves?: EnemySpec[][]) {
  return (
    (!s.season || s.mode !== 'moc') &&
    s.level === level &&
    cycles === challengeCycles(s.limit) &&
    same(s.waves, waves)
  )
}

// 只迁移与上一版逐项匹配的已保存通用配置。用户手填敌人与正式关卡不适用。
export function legacyNeutralWaves(stage: Stage, waves?: EnemySpec[][]) {
  if (!stage.neutral || stage.sprintTarget || !waves || waves[0]?.[0]?.enemyId) return false
  return same(
    waves,
    stage.waves.map((row) => row.map(({ enemyId, ...rest }) => rest)),
  )
}
