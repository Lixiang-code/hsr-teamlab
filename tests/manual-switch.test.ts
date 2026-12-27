import test from 'node:test'
import assert from 'node:assert/strict'
import { configSchema, defaultEncounter, template, type Member } from '../src/engine/model'
import { lineups } from '../src/engine/lineups'
import { buildParty } from '../src/engine/teamBench'
import { chooseStars, gradeBase } from '../src/engine/gearChoices'
import { changeRole, newMember, newLineup, relicKit, savedKit } from '../src/engine/relics'
import { grades } from '../src/engine/relicTypes'
import {
  recordChoice,
  recordMember,
  recordMains,
  recordSettings,
  recoverConfig,
  reviewSwitch,
} from '../src/ui/manualChanges'

const withLead = (m: Member) => {
  const c = newLineup()
  return { ...c, team: [m, ...c.team.slice(1)] }
}
const noWork = async (): Promise<never> => {
  throw Error('非自定义配装不应后台求解')
}

test('所有推荐队伍与所有档位的生成配置即使回读也没有虚假的手改', () => {
  const other = newLineup()
  for (const l of lineups) {
    const source = buildParty(l)
    assert.deepEqual(reviewSwitch([recoverConfig(source)], [other]).groups, [], l.id)
  }
  for (const g of grades) {
    const c = withLead(newMember('1002', g))
    assert.deepEqual(reviewSwitch([recoverConfig(c)], [other]).groups, [])
  }
})
test('手动光锥叠影在换档前复核。保留只迁移该项，直接替换不遗留标记，原对象不变', async () => {
  const m = newMember('1308', '中')
  const from = recordMember(m, { ...m, rank: 3 }, ['cone'])
  const c = withLead(from)
  const auto = gradeBase(from, '高')
  const check = reviewSwitch([c], [withLead(auto)])
  assert.equal(check.groups.length, 1)
  assert.match(check.groups[0].changes[0].old, /叠 3/)
  assert.match(check.groups[0].changes[0].next, /叠 1/)
  assert.equal(check.replace[0].team[0].manualFields, undefined)
  assert.equal(check.replace[0].team[0].rank, 1)
  const [kept] = await check.keep(noWork)
  assert.equal(kept.team[0].rank, 3)
  assert.equal(kept.team[0].cone, m.cone)
  assert.equal(kept.team[0].eidolon, auto.eidolon)
  assert.equal(kept.team[0].relicFit?.grade, '高')
  assert.ok(savedKit(kept.team[0]))
  assert.equal(c.team[0].relicFit?.grade, '中')
  assert.equal(c.team[0].rank, 3)
  assert.equal(reviewSwitch([kept], [check.replace[0]]).groups.length, 1)
  assert.deepEqual(reviewSwitch([check.replace[0]], [c]).groups, [])
})
test('站位调整按角色匹配，跨半场迁移 E0、奇缘与初始能量，固定值未受影响不打扰', async () => {
  const m = newMember('1308', '高')
  const old = recordMember(m, { ...chooseStars(m, 0), start: 100, exRank: true }, [
    'eidolon',
    'start',
    'exRank',
  ])
  const c = withLead(old)
  assert.deepEqual(reviewSwitch([c], [withLead(gradeBase(old, '极高'))]).groups, [])
  const arranged = withLead(m)
  arranged.team.reverse()
  const d = withLead(newMember('1213'))
  const plan = reviewSwitch([c, d], [d, arranged])
  assert.equal(plan.backups.length, 0)
  assert.equal(plan.groups[0].changes.length, 3)
  const [, next] = await plan.keep(noWork)
  assert.equal(next.team[3].id, '1308')
  assert.equal(next.team[3].eidolon, 0)
  assert.equal(next.team[3].exRank, true)
  assert.equal(next.team[3].start, 100)
})
test('未入队时将原方案整队备份，保留不会把属性带给接替的角色', async () => {
  const m = newMember('1308')
  const c = withLead({ ...m, rank: 3, conePinned: true })
  const replacement = newLineup()
  const plan = reviewSwitch([c], [replacement])
  assert.deepEqual(plan.backups, [c])
  assert.match(plan.groups[0].note!, /备份/)
  const [v] = await plan.keep(noWork)
  assert.deepEqual(v.team, replacement.team)
})
test('手选个人定位与档位可恢复，手填速度不覆盖新方案的攻击属性', async () => {
  const m = newMember('1504')
  const role = recordChoice(m, changeRole(m, 'support'), 'role')
  const low = recordChoice(role, gradeBase(role, '低'), 'grade')
  const plan = reviewSwitch([withLead(low)], [withLead(m)])
  const [kept] = await plan.keep(noWork)
  assert.equal(kept.team[0].relicRole, 'support')
  assert.equal(kept.team[0].relicFit?.grade, '低')
  assert.equal(kept.team[0].planar, low.planar)
  const raw = recordMember(m, { ...m, spd: 77.233, relicFit: undefined }, ['spd'])
  const other = gradeBase(m, '高')
  const [next] = await reviewSwitch([withLead(raw)], [withLead(other)]).keep(noWork)
  assert.equal(next.team[0].spd, 77.233)
  assert.equal(next.team[0].atkPct, other.atkPct)
  assert.equal(next.team[0].relicFit, undefined)
  assert.deepEqual(recoverConfig(next).team[0].manualFields, ['spd'])
})
test('保留连结绳只改变该部位，换档后其余主属性采用新档', async () => {
  const m = newMember('1002', '作弊')
  const fit = m.relicFit!
  const manual = relicKit(m, '作弊', [...fit.mains.slice(0, 3), 'err'] as typeof fit.mains).member
  manual.relicFit!.manualMains = true
  const source = recordMains(manual)
  const other = newMember('1002', '高')
  const plan = reviewSwitch([withLead(source)], [withLead(other)])
  assert.deepEqual(
    plan.groups[0].changes.map((v) => v.name),
    ['连结绳'],
  )
  let recompute = 0
  const [kept] = await plan.keep(async (mains, weights, budget) => {
    const { solveBudgets } = await import('../src/engine/relicFarm')
    recompute++
    return solveBudgets(mains, weights, [budget])[0]
  })
  assert.equal(recompute, 1)
  assert.deepEqual(kept.team[0].relicFit?.mains, [...other.relicFit!.mains.slice(0, 3), 'err'])
  assert.equal(kept.team[0].relicFit?.grade, '高')
  assert.ok(savedKit(kept.team[0]))
  assert.ok(configSchema.safeParse(kept).success)
})
test('旧存档手填面板保持录入模式，显式保留时保留精确值', async () => {
  const legacy = recoverConfig(withLead(template('1002', 133.7255)))
  const next = newLineup()
  const plan = reviewSwitch([legacy], [next])
  assert.ok(plan.groups[0].changes.some((x) => x.name === '速度'))
  const [kept] = await plan.keep(noWork)
  assert.equal(kept.team[0].spd, 133.7255)
  assert.equal(kept.team[0].mode, 'panel')
  assert.equal(plan.replace[0].team[0].mode, 'gear')
})
test('自定义战斗参数和战前秘技不挤掉新关卡与未入队角色，种子仍然迁移', async () => {
  const base = { ...newLineup(), encounter: defaultEncounter() }
  const c = recordSettings(base, {
    ...base,
    seed: 730,
    enemyLevel: 91,
    encounter: { ...base.encounter, techniques: ['1002'] },
  })
  const target = buildParty(lineups.find((x) => !x.team.includes('1002'))!)
  const plan = reviewSwitch([c], [target])
  assert.deepEqual(plan.backups, [c])
  const [kept] = await plan.keep(noWork)
  assert.equal(kept.seed, 730)
  assert.equal(kept.enemyLevel, target.enemyLevel)
  assert.deepEqual(kept.encounter, target.encounter)
  assert.ok(plan.groups[0].changes.some((x) => x.next.includes('仅备份')))
  assert.equal(reviewSwitch([plan.replace[0]], [base]).groups.length, 0)
})
