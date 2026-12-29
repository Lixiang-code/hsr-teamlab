import { character, type Member } from './model'
import { grades, type Grade, type BudgetGrade } from './relicTypes'
// 4.8 以形态而非显示名为准。异名同人不能继承原角色的获取方式。
export const standardIds = ['1003', '1004', '1101', '1104', '1107', '1209', '1211']
export const inviteIds = ['1102', '1205', '1208', '1221', '1302', '1006']
export const shopIds = ['1203', '1303', '1112', '1309', '1217', '1218']
const defaults = {
  开拓者及四星: [6, 6, 6, 6, 6],
  常驻五星: [2, 4, 6, 6, 6],
  相邀或兑换限定: [1, 2, 2, 6, 6],
  其他限定五星: [0, 1, 2, 6, 6],
}
export function starGroup(id: string) {
  if (id.startsWith('80') || character(id).rarity === 4) return '开拓者及四星'
  if (standardIds.includes(id)) return '常驻五星'
  if (inviteIds.includes(id) || shopIds.includes(id)) return '相邀或兑换限定'
  return '其他限定五星'
}
export function gradeStars(id: string, grade: Grade) {
  return defaults[starGroup(id)][grades.indexOf(grade)]
}
// 旧存档的整体档位等于原本的遗器档。仅在两者不同时保存覆盖值。
export function buildGrade(m: Pick<Member, 'mode' | 'relicFit' | 'buildGrade'>): Grade | undefined {
  if (m.mode !== 'gear') return
  const grade = m.relicFit?.grade
  return m.buildGrade ?? (grade === '自定义' ? undefined : grade)
}

// 调整遗器预算前记录星魂、光锥所跟随的档位，避免把默认星魂误认成手选。
export function forRelicGrade(m: Member, grade: BudgetGrade): Member {
  const build = buildGrade(m)
  const override = build === grade ? undefined : build
  if (override === m.buildGrade) return m
  const next = { ...m }
  if (override) next.buildGrade = override
  else delete next.buildGrade
  return next
}

export function alignStars(m: Member, g: Grade): Member {
  if (m.eidolonPinned && !m.buildGrade) return m
  const next = { ...m }
  delete next.buildGrade
  if (!m.eidolonPinned) next.eidolon = gradeStars(m.id, g)
  return next
}
export const gradeLabel = (g: string) =>
  (({ 低: '基础', 中: '中配', 高: '高配', 极高: '顶配', 作弊: '作弊' }) as Record<string, string>)[g] ??
  g
