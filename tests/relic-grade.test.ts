import test from 'node:test'
import assert from 'node:assert/strict'
import { configSchema, type Member, type Config, defaultEncounter } from '../src/engine/model'
import { buildGrade, gradeStars, alignStars, forRelicGrade } from '../src/engine/gradeStars'
import {
  changeRole,
  equipRecommended,
  hasRelicPreset,
  newLineup,
  newMember,
  savedKit,
  type Mains,
} from '../src/engine/relics'
import { recommendedCone } from '../src/engine/conePlans'
import { chooseStars, gradeBase, relicGradeBase, toggleStarPin } from '../src/engine/gearChoices'
import { planFor } from '../src/engine/relicPlans'
import { grades } from '../src/engine/relicTypes'
import { startingSkills } from '../src/engine/teamBench'
import { recordChoice, recordSettings, recoverConfig, reviewSwitch } from '../src/ui/manualChanges'

const noWorker = async (): Promise<never> => {
  throw Error('已制表的组合无需后台计算')
}
function withLead(m: Member): Config {
  const c = newLineup()
  c.team[0] = m
  return c
}

test('仅换遗器保留整体档、未固定和已固定的光锥与星魂、奇缘、套装和初始资源', () => {
  const m = newMember('1308', '高')
  for (const old of [
    m,
    { ...chooseStars(m, 0), conePinned: true, rank: 3, exRank: true, start: 78, planar: '308' },
  ]) {
    for (const grade of grades) {
      const changed = relicGradeBase(old, grade)
      assert.equal(buildGrade(changed), '高')
      assert.equal(changed.relicFit!.grade, grade)
      for (const key of [
        'cone',
        'rank',
        'conePinned',
        'eidolon',
        'eidolonPinned',
        'exRank',
        'start',
        'set1',
        'set2',
        'planar',
      ] as const)
        assert.equal(changed[key], old[key], key)
      assert.ok(savedKit(changed))
      assert.equal(
        configSchema.parse(withLead(changed)).team[0].buildGrade,
        grade === '高' ? undefined : '高',
      )
    }
  }
  assert.equal(m.buildGrade, undefined)
  assert.equal(m.relicFit!.grade, '高')
})

test('只改遗器后换定位、解除星魂固定均按整体档，显式整体换档重新合拢', () => {
  const m = newMember('1004', '高')
  const low = relicGradeBase(m, '低')
  const dps = changeRole(low, 'damage')
  assert.equal(buildGrade(dps), '高')
  assert.equal(dps.relicFit!.grade, '低')
  assert.equal(dps.cone, recommendedCone(m.id, '高', 'damage').cone)
  assert.equal(dps.rank, 1)
  assert.ok(savedKit(dps))
  const unpinned = toggleStarPin(chooseStars(dps, 0))
  assert.equal(unpinned.eidolon, gradeStars(m.id, '高'))
  assert.equal(buildGrade(unpinned), '高')
  assert.equal(relicGradeBase(dps, '高').buildGrade, undefined)
  const middle = gradeBase(unpinned, '中')
  assert.equal(middle.buildGrade, undefined)
  assert.equal(buildGrade(middle), '中')
  assert.equal(middle.relicFit!.grade, '中')
  assert.equal(middle.eidolon, gradeStars(m.id, '中'))
  const pinned = { ...chooseStars(dps, 1), conePinned: true }
  const reset = equipRecommended(alignStars(pinned, '极高'), '极高')
  assert.equal(reset.buildGrade, undefined)
  assert.equal(reset.cone, pinned.cone)
  assert.equal(reset.rank, pinned.rank)
  assert.equal(reset.eidolon, 1)
  assert.equal(forRelicGrade(dps, '自定义').buildGrade, '高')
})

test('旧存档不增加虚构档位。仅遗器手改可以单独迁移，不把旧锥和旧星魂带入新队', async () => {
  const m = newMember('1504', '高')
  assert.ok(!Object.hasOwn(m, 'buildGrade'))
  const old = recordChoice(m, relicGradeBase(m, '低'), 'relicGrade')
  const target = newMember('1504', '极高', 'support')
  const read = (v: Member) => recoverConfig(configSchema.parse(JSON.parse(JSON.stringify(withLead(v)))))
  assert.equal(read(m).team[0].manualFields, undefined)
  assert.deepEqual(read({ ...old, manualFields: undefined }).team[0].manualFields, ['relicGrade'])
  const plan = reviewSwitch([read(old)], [withLead(target)])
  assert.deepEqual(
    plan.groups[0].changes.map((x) => x.name),
    ['遗器档位'],
  )
  assert.equal(plan.replace[0].team[0].buildGrade, undefined)
  const [kept] = await plan.keep(noWorker)
  const out = kept.team[0]
  assert.equal(buildGrade(out), '极高')
  assert.equal(out.relicFit!.grade, '低')
  for (const key of ['cone', 'rank', 'eidolon', 'relicRole', 'set1', 'set2', 'planar'] as const)
    assert.equal(out[key], target[key], key)
  assert.ok(savedKit(out))
  assert.equal(recordChoice(old, gradeBase(old, '高'), 'grade').manualFields, undefined)
  assert.equal(recordChoice(old, relicGradeBase(old, '高'), 'relicGrade').manualFields, undefined)
})

test('同时保留角色定位、整体档和遗器档时，改动来源各自独立', async () => {
  const base = newMember('1004', '中')
  const role = recordChoice(base, changeRole(base, 'damage'), 'role')
  const high = recordChoice(role, gradeBase(role, '高'), 'grade')
  const low = recordChoice(high, relicGradeBase(high, '低'), 'relicGrade')
  const [kept] = await reviewSwitch([withLead(low)], [withLead(base)]).keep(noWorker)
  const m = kept.team[0]
  assert.equal(m.relicRole, 'damage')
  assert.equal(buildGrade(m), '高')
  assert.equal(m.relicFit!.grade, '低')
  assert.equal(m.eidolon, gradeStars('1004', '高'))
  assert.equal(m.cone, recommendedCone('1004', '高', 'damage').cone)
  assert.ok(savedKit(m))
  assert.deepEqual(new Set(m.manualFields), new Set(['role', 'grade', 'relicGrade']))
})

test('精确命中原推荐和同权重暴伤衣备表，不能把自选主属性或自定义预算当成预制表', () => {
  const m = newMember('1002', '低')
  const main = planFor(m.id, m.relicRole, '低').mains
  assert.equal(main[0], 'crit')
  const backup: Mains = [...main]
  backup[0] = 'cd'
  assert.equal(hasRelicPreset(m, '低', main), true)
  assert.equal(hasRelicPreset(m, '低', backup), true)
  assert.equal(hasRelicPreset(m, '低', ['heal', main[1], main[2], main[3]]), false)
  assert.equal(hasRelicPreset(m, '自定义', main), false)
  assert.equal(hasRelicPreset(m, '作弊', main), false)
})

function party(ids: string[]): Config {
  return {
    ...newLineup(),
    team: ids.map((id) => newMember(id, '高')),
    encounter: { ...defaultEncounter(), techniques: startingSkills(ids) },
  }
}
function editSkills(c: Config, ids: string[]) {
  return recordSettings(c, { ...c, encounter: { ...c.encounter!, techniques: ids } }, ['techniques'])
}

test('换队只保留同一形态的手改秘技。仅星神阿哈留队且都已开启时不弹窗', () => {
  const original = party(['1506', '1502', '1511', '1503'])
  const target = party(['1513', '1504', '1511', '1414'])
  const edited = editSkills(
    original,
    original.encounter!.techniques!.filter((id) => id !== '1502'),
  )
  assert.deepEqual(edited.manualTechniques, ['1502'])
  for (const c of [
    edited,
    { ...edited, manualTechniques: undefined },
    { ...original, manualSettings: ['techniques'] as const },
  ]) {
    const r = reviewSwitch([{ ...c, manualSettings: [...c.manualSettings!] }], [target])
    assert.deepEqual(r.groups, [])
    assert.deepEqual(r.backups, [])
    assert.equal(r.replace[0].manualSettings, undefined)
  }
  const moved = party(['1511', '1506', '1503', '1502'])
  assert.equal(recordSettings(original, moved, ['techniques']).manualSettings, undefined)
  assert.equal(recordSettings(original, target, ['techniques']).manualSettings, undefined)
  assert.equal(
    editSkills(original, [...original.encounter!.techniques!].reverse()).manualSettings,
    undefined,
  )
  const physical = party(['8001', '1502', '1511', '1503'])
  const disable = editSkills(
    physical,
    physical.encounter!.techniques!.filter((id) => id !== '8001'),
  )
  assert.deepEqual(reviewSwitch([disable], [party(['8007', '1502', '1511', '1503'])]).groups, [])
})

test('保留明确关闭的秘技与停云次数，新增队友的默认秘技保持不动', async () => {
  const old = party(['1506', '1202', '1511', '1503'])
  const target = party(['1513', '1202', '1511', '1414'])
  const before = editSkills(old, ['1506', '1202', '1202', '1202', '1503'])
  for (const c of [before, { ...before, manualTechniques: undefined }]) {
    const r = reviewSwitch([c], [target])
    assert.equal(r.groups.length, 1)
    assert.equal(r.groups[0].changes.length, 2)
    const [kept] = await r.keep(noWorker)
    const uses = kept.encounter!.techniques!
    assert.equal(uses.filter((id) => id === '1202').length, 3)
    assert.ok(!uses.includes('1511'))
    assert.ok(uses.includes('1414') && uses.includes('1513'))
    assert.deepEqual(r.replace[0].encounter, target.encounter)
    assert.equal(r.replace[0].manualTechniques, undefined)
    assert.deepEqual(reviewSwitch([kept], [kept]).groups, [])
    assert.ok(configSchema.safeParse(kept).success)
  }
})

test('手动指定先手与领域优先于新队默认，离队造成的互斥替换不留伪手改', async () => {
  const initial = party(['1507', '1513', '1415', '1511'])
  const edited = editSkills(initial, ['1513', '1511'])
  assert.deepEqual(edited.manualTechniques, ['1513', '1511'])
  const target = party(['1505', '1513', '1509', '1511'])
  const r = reviewSwitch([edited], [target])
  assert.equal(r.groups[0].changes.length, 2)
  const [kept] = await r.keep(noWorker)
  assert.deepEqual(kept.encounter?.techniques, ['1513', '1511'])
  assert.ok(configSchema.safeParse(kept).success)
  const leaving = party(['1507', '1415', '1503', '1414'])
  assert.deepEqual(reviewSwitch([edited], [leaving]).groups, [])
})
