// 仅用于回放对照。战斗引擎不读取观察值，不用实测伤害反推随机种子。
import type { Event } from './rotation'
export type Reading = {
  time: number
  name: string
  action: string
  target?: string
  sp?: number
  damage?: number
  // 实机画面的单独跳字，编号从 1 开始。目标 0 只用在没有敌方位置的附伤。
  parts?: { label: string; value: number; target?: number; segment?: number; extra?: boolean }[]
  kind?: 'opening' | 'follow'
}
type Source = { title: string; edition: string; url: string; note: string; rows: Reading[] }
const first = 'https://www.youtube.com/watch?v=Ifx_1saI7nc'
const hit = (target: number, segment: number, value: number, label: string) => ({
  target,
  segment,
  value,
  label,
})
const book = (x: number, y: number) => [
  hit(2, 1, x, '虚数主伤'),
  { extra: true, value: y, label: '赐福雷伤' },
]
const saber = (a: number, b: number, c: number, d: number) => [
  hit(1, 1, a, '主 1–3 段同值'),
  hit(1, 4, b, '主末段'),
  hit(2, 1, c, '邻 1–3 段同值'),
  hit(2, 4, d, '邻末段'),
]
export const fieldChecks: Record<string, Source> = {
  'field-light': {
    title: '重燃之光 · 十二层上半',
    edition: '1.6 正式服',
    url: first,
    note: '片尾 08:39 起展示配置。镜流在 3.4 改用生命倍率，当前保留新版技能。开场秘技、自动顺序和镜流的分段比例可分别核对。',
    rows: [
      { time: 9.8, name: '佩拉', action: '秘技先攻', damage: 1364, kind: 'opening' },
      { time: 15.4, name: '镜流', action: '战技', target: '敌方 2', sp: 2, damage: 15153 },
      {
        time: 19.8,
        name: '镜流',
        action: '强化战技',
        sp: 2,
        damage: 59949,
        parts: [
          hit(2, 1, 3996, '主早段同值'),
          hit(2, 4, 7993, '主第 4 段'),
          hit(2, 5, 19983, '主末段'),
        ],
      },
      { time: 23.16, name: '阮·梅', action: '普攻' },
      { time: 25.15, name: '阮·梅', action: '终结技' },
      { time: 29.1, name: '镜流', action: '强化战技' },
      { time: 35.1, name: '镜流', action: '终结技' },
    ],
  },
  'field-ratio': {
    title: '重燃之光 · 十二层下半',
    edition: '1.6 正式服',
    url: first,
    note: '停云两次秘技，战前回复至上限。模拟按满行迹。原片真理医生首次战技及追击主伤未暴击，默认样本两次均暴击。随机减防也会改变伤害和选敌。',
    rows: [
      { time: 246.01, name: '停云', action: '终结技', target: '真理医生', sp: 3 },
      {
        time: 248.66,
        name: '克拉拉',
        action: '战技',
        sp: 2,
        damage: 10154,
        parts: [hit(1, 1, 2368, '兴风者'), hit(2, 1, 7786, '金人勾魂使')],
      },
      { time: 250.49, name: '停云', action: '战技', target: '真理医生', sp: 1 },
      {
        time: 252.3,
        name: '真理医生',
        action: '战技',
        sp: 0,
        target: '敌方 2',
        damage: 8476,
        parts: book(6381, 2095),
      },
      {
        time: 253.95,
        name: '真理医生',
        action: '追加攻击',
        kind: 'follow',
        target: '敌方 2',
        damage: 16317,
        parts: book(14221, 2095),
      },
      {
        time: 258.88,
        name: '真理医生',
        action: '终结技',
        target: '敌方 2',
        damage: 17532,
        parts: book(10770, 6761),
      },
    ],
  },
  'field-luna': {
    title: '难舍梦乡 · 十二层上半',
    edition: '2.0 正式服',
    url: 'https://www.bilibili.com/video/BV1FC411s7Hp/',
    note: '饮月开场三个跳字都暴击。当前使用强化后的花火和藿藿，花火会更早开大。秘技多目标按受击者分别记录。',
    rows: [
      {
        time: 11.7,
        name: '丹恒·饮月',
        action: '秘技先攻',
        kind: 'opening',
        damage: 25187,
        parts: [hit(1, 1, 9840, '左位'), hit(2, 1, 5506, '中位'), hit(3, 1, 9840, '右位')],
      },
      { time: 12, name: '停云', action: '终结技', target: '丹恒·饮月', sp: 7 },
      { time: 16, name: '停云', action: '战技', target: '丹恒·饮月', sp: 6 },
      { time: 18, name: '花火', action: '战技', target: '丹恒·饮月', sp: 5 },
      {
        time: 20,
        name: '丹恒·饮月',
        action: '三阶强化普攻',
        sp: 3,
        damage: 184916,
        target: '敌方 3、2',
      },
      { time: 22, name: '丹恒·饮月', action: '终结技', sp: 3, damage: 138273 },
      { time: 27, name: '丹恒·饮月', action: '三阶强化普攻', sp: 3, damage: 157171 },
      { time: 29, name: '藿藿', action: '普攻', sp: 4 },
    ],
  },
  'field-saber': {
    title: 'Saber 与吉尔伽美什 · 十二层上半',
    edition: '4.4 创作体验服',
    url: 'https://www.bilibili.com/video/BV1wxgk6QEkJ/',
    note: '体验服样本。攻击球按首招辨别，未见单件词条。战技前 3 段跳字重叠，按同值组读数比较首段。终结技随机弹射保留当前样本落点。',
    rows: [
      { time: 1.5, name: '花火', action: '战技', target: 'Saber', sp: 5 },
      { time: 6.5, name: '花火', action: '终结技' },
      {
        time: 8.15,
        name: 'Saber',
        action: '战技',
        target: '敌方 1、2',
        damage: 91649,
        parts: saber(6504, 45529, 2660, 18625),
      },
      { time: 10.5, name: '藿藿', action: '战技', target: 'Saber' },
      { time: 14, name: '藿藿', action: '终结技' },
      {
        time: 16.1,
        name: 'Saber',
        action: '战技',
        target: '敌方 1、2',
        damage: 277486,
        parts: saber(17073, 119516, 10674, 74723),
      },
      { time: 20, name: 'Saber', action: '终结技', damage: 1121749 },
      { time: 24, name: '吉尔伽美什', action: '终结技', damage: 670807 },
      { time: 30.2, name: '吉尔伽美什', action: '战技', damage: 248554 },
      { time: 34.8, name: '花火', action: '战技', target: 'Saber' },
      { time: 37.15, name: 'Saber', action: '强化普攻', damage: 341431 },
    ],
  },
}
export function atTime(source: Source, t: number) {
  return (
    source.url +
    (source.url.includes('?') ? '&' : '?') +
    't=' +
    Math.floor(t) +
    (source.url.includes('youtube') ? 's' : '')
  )
}
export function timeText(t: number) {
  return String(Math.floor(t / 60)).padStart(2, '0') + ':' + (t % 60).toFixed(2).padStart(5, '0')
}
export const drift = (v: number, observed: number) => 100 * (v / observed - 1)
// 顺序按完整的主动决策前缀比较。动作明细按同角色同类出手第 n 次定位，避免一次插大让此后的伤害全部错行。
export function compareField(source: Source, events: Event[]) {
  const decisions = events.flatMap((e, index) => (e.decision ? [index] : []))
  let index = 0,
    previous = -1
  const seen = new Map<string, number>()
  return source.rows.map((row) => {
    const type = row.kind ?? (row.action === '终结技' ? 'ult' : 'turn')
    const id = row.name + '#' + type,
      which = seen.get(id) ?? 0
    seen.set(id, which + 1)
    const nth = row.kind ? undefined : index++
    const occurrences = events.flatMap((e, i) =>
      e.name === row.name &&
      (row.kind
        ? !e.decision && e.action === row.action
        : e.decision && (type === 'ult' ? e.decision.kind === 'ult' : e.decision.kind !== 'ult'))
        ? [i]
        : [],
    )
    const at = occurrences[which] ?? -1,
      ev = events[at]
    const sameAction = ev?.action === row.action
    const aligned = nth === undefined ? at > previous : at === decisions[nth] && sameAction
    const ordered = nth === undefined ? undefined : events[decisions[nth]]
    if (at >= 0) previous = at
    const conflicts: string[] = []
    if (!ev) conflicts.push('缺少动作')
    if (ev && !sameAction) conflicts.push('实际使用' + ev.action)
    if (nth !== undefined && at !== decisions[nth])
      conflicts.push(
        '第 ' +
          (nth + 1) +
          ' 动实算' +
          (ordered ? '为' + ordered.name + ' · ' + ordered.action : '缺失'),
      )
    if (row.kind === 'follow' && ev && !aligned) conflicts.push('追击时点不同')
    if (ev && row.target && row.target !== ev.target) conflicts.push('选人不同')
    if (ev && row.sp != null && row.sp !== ev.sp) conflicts.push('战技点不同')
    const opening = row.kind === 'opening' ? occurrences.map((i) => events[i]) : []
    const calculated = !sameAction
      ? undefined
      : opening.length
        ? opening.reduce((v, e) => v + e.damage, 0)
        : ev.damage
    const parts = (row.parts ?? []).map((p) => {
      const candidate = !sameAction
        ? undefined
        : p.extra
          ? ev?.extra
          : opening.length
            ? opening.find((e) => e.target === '敌方 ' + p.target)?.damage
            : ev?.segments?.filter((s) => s.target === p.target)[(p.segment ?? 1) - 1]?.damage
      return { ...p, sim: candidate }
    })
    return {
      row,
      at,
      ev,
      nth,
      aligned,
      conflicts,
      calculated,
      parts,
      delta:
        calculated !== undefined && row.damage !== undefined
          ? drift(calculated, row.damage)
          : undefined,
    }
  })
}
