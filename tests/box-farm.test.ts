import assert from 'node:assert/strict'
import test from 'node:test'
import { sharePieces } from '../src/ui/boxRelicSharing'
import { effectText, relicBonuses } from '../src/ui/equipmentLabels'
import { equipmentEffects } from '../src/engine/equipment'
import { planDemand, relicDemand, type Wear } from '../src/ui/boxRelicDemand'
import { farmPlan } from '../src/ui/boxFarmJob'
import { defaultConfig, type Member, character, sets as catalogSets } from '../src/engine/model'
import { newMember } from '../src/engine/relics'
import { type MainKey, type SubKey } from '../src/engine/relicTypes'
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
  assert.equal(shared.recommended, 6)
  assert.equal(mix.minimum, 2)
  assert.equal(mix.independent, 2)
  const a = shared.uses.find((u) => u.partner)!.picked!
  const bSlots = mix.uses[0].picked!
  assert.equal(a.length, 2)
  assert.equal(bSlots.length, 2)
  assert.deepEqual([...a, ...bSlots].sort(), [0, 1, 2, 3])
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

test('翁瓦克按部位换装，4 球 5 绳覆盖 5 人。晴歌与昔涟同场时必须多留一颗球', () => {
  function vonwacq(id: string, orb: MainKey, rope: MainKey = 'err') {
    const member = newMember(id)
    member.planar = '308'
    member.relicFit!.mains = ['crit', 'spd', orb, rope]
    return member
  }
  const robin = vonwacq('1512', 'hpPct')
  const cyrene = vonwacq('1415', 'hpPct', 'hpPct')
  const regulars = [vonwacq('1502', 'hpPct'), vonwacq('8009', 'atkPct'), vonwacq('1503', 'defPct')]
  const groups: Wear['mode'][] = ['as', 'king', 'moc', 'pf']
  const lineup = groups.flatMap((mode) =>
    [...regulars, mode === 'moc' ? cyrene : robin].map((m) => wear(m, mode, mode)),
  )
  const set = relicDemand(lineup).find((s) => s.id === '308')!
  assert.deepEqual([set.peak, set.minimum, set.recommended, set.independent], [8, 9, 9, 10])
  for (const [slot, count] of [
    [4, 4],
    [5, 5],
  ]) {
    assert.equal(set.needs.filter((n) => n.slot === slot).flatMap((n) => n.pieces).length, count)
  }
  const share = set.needs.flatMap((n) => n.pieces).filter((p) => p.ids.length > 1)
  assert.equal(share.length, 1)
  assert.deepEqual(share[0].ids, ['1512', '1415'])
  assert.deepEqual(share[0].common, ['spd', 'crit'])
  const same = relicDemand([...lineup, wear(robin, 'moc', 'moc')]).find((s) => s.id === '308')!
  assert.deepEqual([same.peak, same.minimum, same.recommended, same.independent], [10, 10, 10, 10])
  assert(same.needs.every((n) => n.pieces.every((p) => p.ids.length === 1)))
})

test('副属性逐件求交集，部分契合能共享，重点不重合或超过四条需分开', () => {
  const user = (id: string, subs: SubKey[], ...groups: string[]) => ({
    id,
    subs,
    groups: new Set(groups),
  })
  const first = user('a', ['spd', 'cd'], 'knights')
  const b = user('b', ['spd', 'defPct'], 'king')
  const c = user('c', ['cd', 'defPct'], 'plight')
  const partial = sharePieces([first, b])
  assert.equal(partial.pieces.length, 1)
  assert.deepEqual(partial.pieces[0].common, ['spd'])
  const three = sharePieces([first, b, c])
  assert.equal(three.pieces.length, 2)
  assert.equal(three.minimum, 1)
  assert(three.divergent)
  for (const keys of [
    ['hpPct', 'crit'],
    ['spd', 'crit', 'hpPct', 'defPct'],
  ] as const) {
    const split = sharePieces([first, user('b', [...keys], 'king')])
    assert.equal(split.pieces.length, 2)
    assert(split.divergent)
  }
  const repeat = sharePieces([first, b, user('a', ['spd', 'crit'], 'king')])
  assert.equal(repeat.independent, 2)
  assert.equal(repeat.pieces.length, 2)
  assert(!repeat.divergent)
})

test('重新分配可以消除局部冲突。同一件不能穿给在任意一组中同时出现的角色', () => {
  const group = (id: string, ...ids: string[]) => ({ id, groups: new Set(ids), subs: ['spd' as const] })
  const cross = sharePieces([
    group('a', 'ac', 'a'),
    group('b', 'bd', 'b'),
    group('c', 'ac', 'cd'),
    group('d', 'bd', 'cd'),
  ])
  assert.equal(cross.minimum, 2)
  assert.equal(cross.pieces.length, 2)
  assert.deepEqual(
    cross.pieces.map((p) => p.ids),
    [
      ['a', 'd'],
      ['b', 'c'],
    ],
  )
  const triangle = sharePieces([group('a', 'ac', 'ab'), group('b', 'ab', 'bc'), group('c', 'ac', 'bc')])
  assert.equal(triangle.minimum, 2)
  assert.equal(triangle.pieces.length, 3)
  assert(!triangle.divergent)
})

test('套装说明和图鉴使用同一组效果，四件套不重复两件加成，保留入场门槛', () => {
  for (const { id, kind } of catalogSets) {
    const { pair, four } = relicBonuses(id, kind)
    assert(pair.length)
    for (const effect of [...pair, ...four]) {
      const text = effectText(effect)
      assert(text && !text.includes('undefined'))
    }
    assert.equal(!!four.length, kind === 'cavern')
    assert.deepEqual([...pair, ...four], equipmentEffects(id, 1, kind === 'cavern' ? 4 : 2))
  }
  assert.equal(effectText(relicBonuses('308', 'planar').pair[1]), '行动提前 +40%（入场且速度≥120）')
})

test('抽后清单先按所选角色形态取配装，同队未选的同套装角色不计入峰值和共用', () => {
  const nodes = seasonTargets.filter((t) => t.mode === 'as')
  const team = [equipped('1413'), equipped('1510'), equipped('1512'), equipped('1309')]
  const row = (stage: string): TestRow => ({
    stage,
    key: stage,
    line: 'sample',
    name: 'sample',
    config: { ...defaultConfig(), team },
    damage: [1, 1],
    trials: [
      [3500, null, 500, 1],
      [3400, null, 600, 1],
    ],
  })
  const plan = { rows: nodes.map((n) => row(n.id)) }
  const sources = [{ group: { id: 'as', title: '星启三队', nodes }, plan }]
  assert.deepEqual(planDemand(sources), relicDemand(team.map((m) => wear(m))))
  assert.deepEqual(planDemand(sources, new Set(['1512'])), relicDemand([wear(team[2])]))
  assert.deepEqual(
    planDemand(sources, new Set(['1413', '1510'])),
    relicDemand([wear(team[0]), wear(team[1])]),
  )
  assert.deepEqual(planDemand(sources, new Set(['1514'])), [])
})
