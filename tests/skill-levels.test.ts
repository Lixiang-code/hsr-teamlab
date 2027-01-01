import test from 'node:test'
import assert from 'node:assert/strict'
import { chars, memberSchema, resolve, template } from '../src/engine/model'
import { pct } from '../src/engine/starNotes'
import {
  eidolonParams,
  skillParams,
  traceKeys,
  traceLevel,
  trainableMax,
} from '../src/engine/eidolonData'
import { Starblazer } from '../src/engine/starblazer'
import { chooseStars } from '../src/engine/gearChoices'
import { staleTeam, gearRevision } from '../src/ui/boxGuideCache'
import { recordMember } from '../src/ui/manualChanges'

test('所有角色的可调节点与星魂满级表一致，降低一级只调本人的技能', () => {
  for (const { id } of chars) {
    const keys = traceKeys(id)
    assert.ok(keys.length >= 4, id)
    const full = Object.fromEntries(keys.map((k) => [k, trainableMax(k)]))
    const low = Object.fromEntries(keys.map((k) => [k, 1]))
    for (const e of [0, 3, 5, 6]) {
      const m = { ...template(id), eidolon: e }
      assert.deepEqual(resolve(m).p, resolve({ ...m, training: full }).p, id)
      for (const key of Object.keys(eidolonParams[id])) {
        const base = skillParams(id, e, key)
        assert.deepEqual(skillParams(id, e, key, false, full), base)
        const scaled = skillParams(id, e, key, false, low)
        assert.equal(scaled.length, base.length, id + '/' + key)
        assert.ok(scaled.every(Number.isFinite))
      }
    }
  }
})
test('星魂在基础等级之后计入，辅助分支、忆灵、欢愉技沿用各自行迹节点', () => {
  const old = template('1004')
  const welt = chooseStars({ ...old, training: { basic: 2, talent: 8 } }, 4)
  assert.equal(traceLevel(welt.id, 4, 'basic', welt.training), 3)
  assert.equal(traceLevel(welt.id, 2, 'basic', welt.training), 2)
  assert.equal(pct(resolve(welt), 'basic'), 70)
  assert.equal(pct(resolve(welt), 'talent'), 87.5)
  assert.equal(pct(resolve(old), 'talent'), 100)
  const m = resolve({
    ...template('8007'),
    eidolon: 6,
    training: { skill: 9, talent: 9, memoTalent: 5 },
  })
  assert.equal(pct(m, 'skill'), 63)
  assert.equal(pct(m, 'talent', 1), 83)
  assert.equal(pct(m, 'm03'), 12)
  // 彼岸之息在玩家等级和星魂之外另加战技 3 级，忆灵技 2 级。
  assert.equal(pct({ ...m, skillBoost: true }, 'skill'), 72)
  assert.deepEqual(skillParams('8007', 6, 'm01', true, { memoSkill: 4 }), skillParams('8007', 6, 'm01'))
  assert.deepEqual(skillParams('1004', 4, 'skill', true, { skill: 7 }), skillParams('1004', 4, 'skill'))
  const j = resolve({ ...template('1510'), training: { basic: 1, talent: 1 } })
  assert.equal(j.p.basic, 50)
  assert.equal(new Starblazer(j).attack('队友').front, 80)
  assert.equal(traceLevel('1505', 3, 'elation', { elation: 6 }), 7)
  assert.equal(traceLevel('1505', 5, 'elation', { elation: 6 }), 8)
})
test('手填等级可保存、可恢复，拒绝超限与不属于本人的技能', () => {
  const m = template('1004')
  for (const training of [
    { skill: 11 },
    { basic: 7 },
    { talent: 0 },
    { memoSkill: 1 },
    { elation: 5 },
  ]) {
    assert.equal(memberSchema.safeParse({ ...m, training }).success, false)
  }
  const edited = recordMember(m, { ...m, training: { skill: 7 } }, ['training'])
  const saved = memberSchema.parse(JSON.parse(JSON.stringify(edited)))
  assert.deepEqual(saved.training, { skill: 7 })
  assert.ok(saved.manualFields?.includes('training'))
  const cleared = recordMember(saved, { ...saved, training: undefined }, ['training'])
  assert.ok(!cleared.manualFields?.includes('training'))
})
test('调整战斗规则后只保留不受影响的旧 BOX 记录', () => {
  assert.ok(staleTeam(['1004'], 9))
  assert.ok(staleTeam(['1110'], 9, 'hall-1037-lower'))
  assert.ok(staleTeam(['1108'], 9, '', 0, ['21015']))
  assert.ok(!staleTeam(['1108'], 9))
  assert.ok(!staleTeam(['1004'], gearRevision, 'hall-1037-lower'))
})
