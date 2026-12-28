import type { EnemySpec } from './model'
import type { Mode, Stage } from './stageTypes'

export type Profile = Mode | 'plight'
export type TargetPanel = {
  sources: string[]
  level: number
  limit: number
  speed: number
  power: number
  toughness: number
  effectRes: number
  // 每波首领生命、陪战生命、单位总数（含后备）、首领韧性相对值。
  rows: { boss: number; mob: number; count: number; gauge: number }[]
}
export const targetId = (key: Profile) => (key === 'plight' ? 'avg-king-plight' : 'avg-' + key)
export const targetNames: Record<Profile, string> = {
  moc: '混沌回忆',
  pf: '虚构叙事',
  as: '末日幻影',
  king: '异相仲裁 · 王棋',
  plight: '异相仲裁 · 绝境',
}
const round = (v: number) => Number(v.toFixed(3))

// 同一面板用于通用、输出和速通三种窗口。场上没有实关的污染、召唤、增益、特殊抗性或返伤。
export function makeTarget(profile: Profile, panel: TargetPanel, source: string): Stage {
  const hard = profile === 'plight'
  const mode = hard ? 'king' : profile
  const reserves: EnemySpec[][] = []
  const waves = panel.rows.map((row, i) => {
    const active = Math.min(row.count, 5)
    const bossSlot = Math.floor((active - 1) / 2)
    const roster = Array.from({ length: row.count }, (_, slot): EnemySpec => {
      const main = slot === bossSlot
      const minion = !main && (mode !== 'moc' || i !== 0)
      return {
        enemyId: main ? '2004010' : '8011010',
        hp: main ? row.boss : row.mob,
        spd: round(panel.speed * (minion ? 0.86 : 1)),
        toughness: round(
          Math.max(1, Math.min(1000, panel.toughness * row.gauge * (minion ? 0.23 : 1))),
        ),
        rawDamage: round(panel.power * (minion ? 0.78 : 1)),
        effectRes: minion ? Math.min(25, panel.effectRes) : panel.effectRes,
        rank: minion ? 'normal' : 'elite',
        weaknesses: ['物理', '火', '冰', '雷', '风', '量子', '虚数'],
        resistance: 0,
      }
    })
    reserves.push(roster.slice(active))
    return roster.slice(0, active)
  })
  return {
    id: targetId(profile),
    mode,
    level: panel.level,
    limit: panel.limit,
    name: '通用假想敌 · ' + targetNames[profile],
    source,
    neutral: true,
    calibrated: true,
    ...(hard ? { hard: true } : {}),
    waves,
    ...(reserves.some((r) => r.length) ? { reserves } : {}),
    note:
      '按当期 ' +
      panel.sources.length +
      ' 个节点的参考队表现反推面板。每波一名卡芙卡，保留触电、扩散与群攻，言灵替换为单攻，陪战使用重子。' +
      (mode === 'as' ? '通用守备在未击破时承伤减半，击破后翻倍，复韧时重置。' : '') +
      (hard ? '绝境单独校准，不参与常规排名。' : ''),
    caveat:
      '仅用于同条件比较。七属性弱点，零基础抗性，无专属冻结抗性或赛期增益。独立波次连续计时，不提供实关积分。',
  }
}
