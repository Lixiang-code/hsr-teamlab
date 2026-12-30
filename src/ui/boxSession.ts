import { z } from '../engine/schema'
import {
  boxElements,
  boxPaths,
  boxConeCount,
  coneDefaults,
  parseBox,
  type PersonalBox,
} from '../engine/personalBox'

export type BoxKind = 'hero' | 'cone'
export type BoxMode = 'guided' | 'manual'
export const boxKey = 'hsr.teamlab.personal-box.v1'
export const boxGroups = { hero: boxElements, cone: boxPaths }
const mode = z.enum(['guided', 'manual']).optional()
function groupState(length: number) {
  const index = z.int().min(0).lt(length)
  return z.object({
    mode,
    index,
    checked: z
      .array(index)
      .max(length)
      .refine((items) => new Set(items).size === items.length),
  })
}
const progress = z.object({
  tab: z.enum(['hero', 'cone']),
  hero: groupState(boxElements.length),
  cone: groupState(boxPaths.length),
  finished: z.boolean(),
})
export type BoxSession = z.infer<typeof progress> & { box: PersonalBox }

export function startBox(box: PersonalBox, tab: BoxKind, mode: BoxMode): BoxSession {
  const session: BoxSession = {
    box,
    tab,
    finished: false,
    hero: { index: 0, checked: [] },
    cone: { index: 0, checked: [] },
  }
  session[tab].mode = mode
  return session
}

// 放在备份顶层，旧客户端仍能读取严格校验的 v1 box 对象。
export function exportBox(session: BoxSession, guide?: unknown) {
  return JSON.stringify({ ...session, coneDefaults, guide })
}

const defaultRules = z.strictObject({
  ordinaryFourStar: z.strictObject({
    rank: z.literal(coneDefaults.ordinaryFourStar.rank),
    copies: z.literal(coneDefaults.ordinaryFourStar.copies),
  }),
  quest: z.strictObject({
    rank: z.literal(coneDefaults.quest.rank),
    copies: z.literal(coneDefaults.quest.copies),
  }),
})

export function readBoxBackup(text: string) {
  try {
    const data = JSON.parse(text)
    if (data?.coneDefaults !== undefined && !defaultRules.safeParse(data.coneDefaults).success) return
    const box = parseBox(data?.box)
    const state = progress.safeParse(data)
    if (box && state.success) return { session: { ...state.data, box }, guide: data.guide as unknown }
  } catch {
    // 无效导入不会触碰当前登记。
  }
}
export function readBox(text: string) {
  return readBoxBackup(text)?.session
}
export function countBox(box: PersonalBox) {
  const ids = Object.keys(box.cones)
  return {
    hero: Object.keys(box.heroes).length,
    cone: ids.reduce((n, id) => n + boxConeCount(box, id), 0),
    kinds: ids.length,
  }
}
