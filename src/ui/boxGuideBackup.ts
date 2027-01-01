import { autoVersion } from '../engine/auto'
import { adjustBoxCrit } from '../engine/boxCrit'
import { guideConfig, guideKey, scopes, type GuideGrade, type TestRow } from '../engine/boxGuide'
import { matchBoxLoadout } from '../engine/boxMatch'
import { baseOnlyCone } from '../engine/boxOutfits'
import { character, cones, version } from '../engine/model'
import { linkedEntry, setEntry } from '../engine/opening'
import type { PersonalBox } from '../engine/personalBox'
import { newMember } from '../engine/relics'
import { z } from '../engine/schema'
import { outgoingTargets, seasonTargets } from '../engine/seasonTargets'
import { getStage } from '../engine/stages'
import { benchGrades } from '../engine/teamBench'
import {
  gearRevision,
  guideHistory,
  guideRevision,
  guideSpace,
  mergeGuide,
  staleTeam,
} from './boxGuideCache'
import { guideSettings, normalizeGuideSettings, saveGuideSettings } from './boxGuideSettings'

const targets = new Map([...outgoingTargets, ...seasonTargets].map((t) => [t.id, t]))
const paths = new Map(cones.map((c) => [c.id, c.path]))
const text = z.string().min(1).max(160)
const slot = z.tuple([text, text.nullable(), text, z.int().min(1).max(5)])
const rowFields = [text, text.nullable(), z.array(slot).length(4)] as const
const rowKey = z.union([
  z.tuple(rowFields),
  z.tuple([...rowFields, z.tuple([text, z.array(text).max(6)])]),
])
const value = z.number().nonnegative()
const trial = z.tuple([value.nullable(), value.nullable(), value.nullable(), z.literal([0, 1])])
const packed = z.strictObject({
  key: z.string().max(2048),
  line: text,
  name: text,
  trials: z.array(trial).min(1).max(scopes.full.samples),
  damage: z.array(value).min(1).max(scopes.full.samples),
  retry: z.boolean().optional(),
})

// key 已含关卡、增益、站位、定位和实际光锥。保留探索队名，不要求新设备已载入同批榜单。
export function packGuideRow({ key, line, name, trials, damage }: TestRow, retry?: boolean) {
  return { key, line, name, trials, damage, retry }
}

export function unpackGuideRow(input: unknown, box: PersonalBox, grade: GuideGrade) {
  const { retry, ...entry } = packed.parse(input)
  const [stage, choice, slots, opening] = rowKey.parse(JSON.parse(entry.key))
  const target = targets.get(stage)
  const choices = getStage(stage)?.choices?.filter((c) => c.key !== 'none')
  if (
    !target ||
    entry.damage.length !== entry.trials.length ||
    (choices?.length ? !choices.some((c) => c.key === choice) : choice !== null) ||
    entry.trials.some(([score]) => score !== null && score > (target.maxScore ?? Infinity))
  )
    throw Error('试算关卡或样本不匹配')
  const members = slots.map(([id, role, cone, rank]) => {
    if (
      !Object.hasOwn(box.heroes, id) ||
      (paths.get(cone) !== character(id).path && !baseOnlyCone(id, cone))
    )
      throw Error('试算角色或光锥不匹配')
    const hero = box.heroes[id]
    return {
      ...newMember(id, grade, role ?? undefined, hero.eidolon),
      ...hero,
      cone,
      rank,
      conePinned: true,
      eidolonPinned: true,
    }
  })
  if (!matchBoxLoadout(box, members).exact) throw Error('试算配装与库存不符')
  const team = members.map((m) => adjustBoxCrit(m, members))
  const base = guideConfig(team, stage, choice ?? undefined)
  const linked = opening && linkedEntry(base)
  const config = linked ? setEntry(base, linked) : base
  if (guideKey(stage, config) !== entry.key) throw Error('试算标识不匹配')
  return { row: { ...entry, stage, config }, retry }
}

// 保留原始库存的可移植标识。IndexedDB 的键在有无 Web Crypto 的设备上不同，不能直接搬运。
const rules = [guideRevision, version, autoVersion, gearRevision].join('/')
const v9Rules = [guideRevision, version, autoVersion, 9].join('/')
const v8Rules = [guideRevision, version, autoVersion, 8].join('/')
const v7Rules = [guideRevision, version, autoVersion, 7].join('/')
const v6Rules = [guideRevision, version, autoVersion, 6].join('/')
const v5Rules = [guideRevision, version, autoVersion, 5].join('/')
const v4Rules = [guideRevision, version, autoVersion, 4].join('/')
const v3Rules = [guideRevision, version, autoVersion, 3].join('/')
const v2Rules = [guideRevision, version, autoVersion, 2].join('/')
const archive = z.strictObject({
  schema: z.literal(1),
  rules: z.literal([rules, v9Rules, v8Rules, v7Rules, v5Rules, v4Rules, v3Rules, v2Rules]),
  inventory: z.string(),
  settings: z.object({ mode: text, scope: text, grade: z.enum(benchGrades) }),
  groups: z
    .array(z.object({ grade: z.enum(benchGrades), rows: z.array(z.unknown()) }))
    .max(benchGrades.length),
})
type Archive = z.infer<typeof archive>

export async function collectGuideBackup(box: PersonalBox) {
  const groups: Archive['groups'] = []
  for (const grade of benchGrades) {
    const space = await guideSpace(box, grade)
    const rows = []
    for (const target of targets.values()) {
      const history = await guideHistory(space, [target], grade)
      for (const row of history.rows) rows.push(packGuideRow(row, history.hints[row.key]))
    }
    if (rows.length) groups.push({ grade, rows })
  }
  return {
    schema: 1,
    rules,
    inventory: JSON.stringify(box),
    settings: guideSettings(),
    groups,
  } satisfies Archive
}

export function inspectGuideBackup(input: unknown, box: PersonalBox) {
  const data = archive.parse(input)
  if (data.inventory !== JSON.stringify(box)) throw Error('试算库存已变化')
  let count = 0,
    runs = 0,
    skipped = 0
  const grades = new Set<GuideGrade>()
  for (const group of data.groups) {
    const { grade, rows } = group
    if (grades.has(grade)) throw Error('重复档位')
    grades.add(grade)
    const keys = new Set<string>()
    group.rows = rows.filter((row) => {
      const { key, trials, damage } = packed.parse(row)
      if (keys.has(key) || trials.length !== damage.length) throw Error('试算样本无效')
      keys.add(key)
      if (data.rules !== rules) {
        const [stage, , slots] = rowKey.parse(JSON.parse(key))
        const revision = Number(data.rules.split('/').at(-1))
        if (
          staleTeam(
            slots.map(([id]) => id),
            revision,
            stage,
            box.heroes['1503']?.eidolon,
            slots.map((row) => row[2]),
          )
        ) {
          skipped++
          return false
        }
      }
      count++
      runs += trials.length
      return true
    })
  }
  data.groups = data.groups.filter((g) => g.rows.length)
  return { data, count, runs, skipped }
}

export async function restoreGuideBackup(
  data: Archive,
  box: PersonalBox,
  progress: (n: number) => void,
) {
  function* records() {
    let n = 0
    for (const { grade, rows } of data.groups)
      for (const row of rows) {
        yield { grade, ...unpackGuideRow(row, box, grade) }
        if (++n % 256 === 0) progress(n)
      }
  }
  await mergeGuide(box, records())
  saveGuideSettings(normalizeGuideSettings(data.settings))
}
