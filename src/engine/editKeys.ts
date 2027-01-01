// 只记玩家明确改过的项目，不复制一套旧面板。未带标记的旧配置仍可读取。
export const numericEdits = [
  'spd',
  'spdPct',
  'atk',
  'atkPct',
  'def',
  'defPct',
  'hp',
  'hpPct',
  'crit',
  'cd',
  'bonus',
  'err',
  'heal',
  'res',
  'ehr',
  'break',
] as const
export const mainEdits = ['body', 'boots', 'sphere', 'rope'] as const
export const memberEdits = [
  'grade',
  'relicGrade',
  'role',
  'eidolon',
  'exRank',
  'training',
  'cone',
  'set1',
  'set2',
  'planar',
  'start',
  'elation',
  'panel',
  ...mainEdits,
  'budget',
  ...numericEdits,
] as const
export const settingEdits = [
  'strategy',
  'seed',
  'threshold',
  'cycles',
  'sp',
  'techniques',
  'priority',
  'rules',
  'target',
  'formation',
] as const
export type MemberEdit = (typeof memberEdits)[number]
export type SettingEdit = (typeof settingEdits)[number]
