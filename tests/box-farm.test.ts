import assert from 'node:assert/strict'
import test from 'node:test'
import { relicDemand, type Wear } from '../src/ui/boxRelicDemand'
import { farmPlan } from '../src/ui/boxFarmJob'
import { type Member, character } from '../src/engine/model'
import { newMember } from '../src/engine/relics'
import { type MainKey } from '../src/engine/relicTypes'
import { createBox, setHero } from '../src/engine/personalBox'
import { guideSources, makeQueue, type TestRow } from '../src/engine/boxGuide'
import { seasonTargets } from '../src/engine/seasonTargets'
import { lineupById } from '../src/engine/lineups'

const wear = (member: Member, group = 'as', mode: Wear['mode'] = 'as'): Wear => ({
  member,
  group,
  mode,
})
function equipped(id: string, body: MainKey = 'crit'): Member {
  const m = newMember(id)
  return {
    ...m,
    set1: '127',
    set2: '127',
    planar: '319',
    relicFit: { ...m.relicFit!, mains: [body, 'spd', 'bonus', 'err'] },
  }
}
test('跨玩法取峰值。同一角色重复不多计，主属性改变时单列，属性球按元素拆分', () => {
  const a = equipped('1413'),
    b = equipped('1510')
  const sets = relicDemand([
    wear(a),
    wear(b),
    wear(a, 'moc', 'moc'),
    wear(equipped(a.id, 'cd'), 'pf', 'pf'),
  ])
  assert.equal(sets.length, 2)
  const outer = sets.find((s) => s.id === '127')!
  assert.equal(outer.heroes.length, 2)
  assert.equal(outer.uses.length, 3)
  assert.equal(outer.peak, 8)
  assert.equal(outer.modes.size, 3)
  assert.equal(outer.needs.find((n) => n.main === 'crit')!.peak, 2)
  assert.equal(outer.needs.find((n) => n.main === 'cd')!.peak, 1)
  const inner = sets.find((s) => s.id === '319')!
  assert.equal(inner.peak, 4)
  assert.equal(inner.uses.length, 2)
  assert.equal(inner.needs.filter((n) => n.main === 'bonus').length, 2)
  for (const m of [a, b]) assert(inner.needs.some((n) => n.label.includes(character(m.id).element)))
  for (const n of sets.flatMap((s) => s.needs)) assert(!n.subs.some((k) => k === n.main))
})
test('三骑士、王棋与绝境分组取峰值。混搭只有两件，任选位置不计入固定需求', () => {
  const two = newMember('1415')
  assert.notEqual(two.set1, two.set2)
  const b = { ...equipped('1510'), set1: two.set1, set2: two.set1 }
  const plan = relicDemand([
    wear(two, 'knights', 'king'),
    wear(b, 'knights', 'king'),
    wear(two, 'king', 'king'),
    wear(b, 'plight', 'king'),
  ])
  const mix = plan.find((s) => s.id === two.set2)!
  assert.equal(mix.peak, 2)
  assert.equal(mix.needs.length, 4)
  assert(mix.needs.every((n) => !n.peak))
  assert.equal(mix.uses[0].partner, two.set1)
  const shared = plan.find((s) => s.id === two.set1)!
  assert.equal(shared.peak, 6)
  assert.equal(shared.needs[0].peak, 1)
  assert.equal(shared.modes.size, 1)
})
test('单路和整套分别取最佳编号。单场预筛与角色冲突不能拼入整套', () => {
  const nodes = seasonTargets.filter((t) => t.mode === 'as')
  let box = createBox(false)
  for (const name of ['cast-mem', 'wolf-aha', 'luna-shield'])
    for (const id of lineupById.get(name)!.team) box = setHero(box, id, 2, true)
  const lists = nodes.map((t) => guideSources(box, t))
  const drafts = makeQueue({ box, grade: '中', depth: 'quick', lists, known: {} })[0].slice(0, 3)
  const rows = drafts.map((d, i): TestRow => ({
    ...d,
    trials: [
      [3500, null, 500, 1],
      [i === 0 ? 3900 : 3000, null, i === 0 ? 100 : 1000, 1],
    ],
    damage: [111, 222],
  }))
  const joint = farmPlan(box, nodes, rows)!
  assert.equal(joint.sample, 0)
  assert.equal(joint.score, 10500)
  assert.equal(joint.rows.length, 3)
  assert.equal(farmPlan(box, [nodes[0]], rows)?.sample, 1)
  assert(!farmPlan(box, nodes, [rows[0], rows[1], { ...rows[2], config: rows[1].config }]))
  assert(!farmPlan(box, nodes, [rows[0], rows[1], { ...rows[2], trials: rows[2].trials.slice(0, 1) }]))
  assert(!farmPlan(box, [nodes[0]], [{ ...rows[0], trials: rows[0].trials.slice(0, 1) }]))
})
