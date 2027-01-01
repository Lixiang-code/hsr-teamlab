// 索引从 0 开始。技能参数保留资料表量纲，主倍率按百分数输出。
import level11 from './elationLevel11.json'
import boostRows from './mocSkill3.json'
import records from './eidolons.json'
import parameterTables from './eidolonParams.json'
import levelIndex from './skillLevels.json'

export type Skill = 'basic' | 'skill' | 'ult' | 'talent'
export type Eidolon = { name: string; summary: string; levels?: Partial<Record<Skill, number>> }
export type Trace = Skill | 'memoSkill' | 'memoTalent' | 'elation'
// 存可升级的基础等级，星魂加级和关卡加级在读数时计算。
export type Training = Partial<Record<Trace, number>>
export const traceNames: Record<Trace, string> = {
  basic: '普攻',
  skill: '战技',
  ult: '终结技',
  talent: '天赋',
  memoSkill: '忆灵技',
  memoTalent: '忆灵天赋',
  elation: '欢愉技',
}
export const trainableMax = (key: Trace) =>
  key === 'basic' || key === 'memoSkill' || key === 'memoTalent' ? 6 : 10
const byLevel = levelIndex as unknown as Record<string, Record<string, [Trace, number[][]]>>
const branches = new Map<string, Map<Trace, string>>()
for (const [id, entries] of Object.entries(byLevel)) {
  const map = new Map<Trace, string>()
  for (const [code, [key]] of Object.entries(entries)) if (!map.has(key)) map.set(key, code)
  branches.set(id, map)
}
export function traceKeys(id: string) {
  return [...(branches.get(id)?.keys() ?? [])]
}
export function traceBoost(id: string, eidolon: number, key: Trace) {
  const code = branches.get(id)?.get(key)
  if (!code) return 0
  if (key === 'elation') return Number(eidolon >= 3) + Number(eidolon >= 5)
  return eidolon >= getRow(id, eidolon, code).eidolon ? (trainableMax(key) === 6 ? 1 : 2) : 0
}
export function traceLevel(id: string, eidolon: number, key: Trace, training?: Training) {
  return (training?.[key] ?? trainableMax(key)) + traceBoost(id, eidolon, key)
}
type SkillRanks = { base: number[]; up: number[]; eidolon: number }
export const eidolonData: Record<string, Eidolon[]> = records
export const eidolonParams: Record<string, Record<string, SkillRanks>> = parameterTables
const aliases: Record<string, Skill> = { '01': 'basic', '02': 'skill', '03': 'ult', '04': 'talent' }
export const enhancedVersions: Record<string, string> = {
  '1306': '4.0',
  '1307': '4.0',
  '1310': '4.2',
  '1004': '4.2',
  '1005': '3.4',
  '1006': '3.4',
  '1102': '4.2',
  '1205': '3.4',
  '1212': '3.4',
  '1217': '4.2',
}

// 普通分支与两位技能编码指向同一行。使用无原型索引，避免未知编号命中继承属性。
const lookup: Record<string, Record<string, SkillRanks>> = Object.create(null)
for (const [id, skills] of Object.entries(eidolonParams)) {
  const bySkill: Record<string, SkillRanks> = Object.assign(Object.create(null), skills)
  for (const [code, skill] of Object.entries(aliases)) bySkill[code] = skills[skill]
  lookup[id] = bySkill
}
function getRow(id: string, eidolon: number, action: string) {
  if (!Number.isInteger(eidolon) || eidolon < 0 || eidolon > 6)
    throw new RangeError('星魂须为 0 至 6 的整数')
  const row = lookup[id]?.[action]
  if (!row) throw new RangeError('没有对应的角色或技能参数 ' + id + ' / ' + action)
  return row
}

export function skillLevel(id: string, eidolon: number, skill: Skill): number {
  const row = getRow(id, eidolon, skill)
  const upgraded = eidolon >= row.eidolon
  return skill === 'basic' ? (upgraded ? 7 : 6) : upgraded ? 12 : 10
}

/** 包含特殊技能后缀。共享数组只供读取。 */
export const midElation: Record<string, Record<string, number[]>> = level11
const boosted: Record<string, Record<string, SkillRanks>> = boostRows
export function skillParams(
  id: string,
  eidolon: number,
  skill: string,
  raised = false,
  training?: Training,
): number[] {
  if (training) {
    const entry = byLevel[id]?.[aliases[skill] ?? skill]
    if (entry) {
      const [key, rows] = entry
      const learned = training[key]
      if (learned != null && learned < trainableMax(key)) {
        const stage = raised && boosted[id]?.[skill] ? (key === 'memoSkill' ? 2 : 3) : 0
        const rank = learned + traceBoost(id, eidolon, key) + stage
        return rows[rank - 1]
      }
    }
  }
  // 每个欢愉技在三魂与五魂各提升一级，中间档单独取表。
  if (
    (eidolon === 3 || eidolon === 4) &&
    Object.hasOwn(midElation, id) &&
    Object.hasOwn(midElation[id], skill)
  )
    return midElation[id][skill]
  const row = (raised && boosted[id]?.[skill]) || getRow(id, eidolon, skill)
  return eidolon >= row.eidolon ? row.up : row.base
}

// 普通分支，单体目标。只包括直接倍率，不合并附加伤害、天赋、星魂的独立攻击。
// 加成型、治疗型技能没有直接伤害，不能把第一个增益参数当作攻击倍率。
const utilitySkills = new Set(
  '1402 8007 1403 1409 1412 1413 1414 1415 1306 1301 1304 1309 1315 1314 1224 1225 1313 1001 1101 1105 1110 1201 1202 1203 1205 1207 1208 1211 1213 1217 1303 8003'.split(
    ' ',
  ),
)
const utilityUlts = new Set(
  '1402 8007 1407 1409 1408 1413 1415 1306 1309 8005 1310 1221 1317 1313 1009 1101 1104 1105 1107 1110 1112 1202 1211 1215 1217 1303'.split(
    ' ',
  ),
)
const talentIndex: Record<string, number> = {
  '1304': 2,
  '1314': 4,
  '1221': 0,
  '1220': 0,
  '1222': 1,
  '1223': 2,
  '1001': 0,
  '1003': 0,
  '1004': 0,
  '1005': 0,
  '1013': 1,
  '1103': 0,
  '1107': 1,
  '1108': 1,
  '1109': 0,
  '1112': 1,
  '1202': 0,
  '1204': 1,
  '1205': 1,
  '1207': 0,
  '1209': 3,
  '1214': 1,
  '1305': 0,
}
export function mainMultiplier(
  id: string,
  eidolon: number,
  skill: Skill,
  raised = false,
  training?: Training,
): number {
  const values = skillParams(id, eidolon, skill, raised, training)
  if (skill === 'basic') return Math.round(values[0] * 1e8) / 1e6
  if (id.startsWith('15') || id === '8009') {
    if (skill === 'talent') return 0
    const answer =
      skill === 'skill'
        ? ['1501', '1502', '1503', '1510', '1511', '1512', '1515'].includes(id)
          ? 0
          : id === '1505'
            ? values[1]
            : id === '1507'
              ? values[0] + values[1] * values[2]
              : values[0]
        : ['1502', '1503', '1506', '1507', '1511', '1512', '8009'].includes(id)
          ? 0
          : id === '1505' || id === '1509'
            ? values[0] + values[1] * values[2]
            : id === '1510'
              ? values[8]
              : id === '1501'
                ? values[1]
                : values[0]
    return Math.round(answer * 1e8) / 1e6
  }
  let ratio: number
  if (skill === 'skill') {
    if (utilitySkills.has(id)) return 0
    const index = id === '1008' || id === '1108' ? 1 : 0
    ratio =
      id === '1401'
        ? 3 * values[0]
        : id === '1407'
          ? values[1]
          : values[index] * (['1405', '8005', '1004', '1009', '1108'].includes(id) ? 5 : 1)
  } else if (skill === 'ult') {
    if (utilityUlts.has(id)) return 0
    if (id === '1406') ratio = values[0] + values[3]
    else if (id === '1014') ratio = values[0] + values[1] * values[2]
    else if (id === '1312') ratio = values[0] * values[1]
    else if (id === '1304') ratio = values[1]
    else if (id === '1308') ratio = values[5]
    else if (id === '1314') ratio = values[2]
    else if (id === '1220') ratio = values[3]
    else if (id === '1302') {
      const full = skillParams(id, eidolon, '14', raised, training)
      ratio = full[0] + full[1] * full[2]
    } else ratio = values[id === '1209' ? 2 : 0]
  } else {
    const index = talentIndex[id]
    if (index === undefined) return 0
    ratio = values[index]
  }
  return Math.round(ratio * 1e8) / 1e6
}
