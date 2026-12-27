import assert from 'node:assert/strict'
import test from 'node:test'
import {
  character,
  cones,
  configSchema,
  defaultConfig,
  template,
  type Config,
} from '../src/engine/model'
import { newMember, savedKit } from '../src/engine/relics'
import { planCatalog } from '../src/engine/relicPlanData'
import { rolePlans } from '../src/engine/relicPlans'
import { grades } from '../src/engine/relicTypes'
import { goldSignatures } from '../src/engine/goldSignatures'
import { defaultGoldItems, goldMenu, goldPackages } from '../src/engine/goldMenu'
import { goldRules } from '../src/engine/goldRules'
import { buy, prepareGold, triggeredRules } from '../src/engine/goldCandidates'
import { goldReport } from '../src/engine/gold'
import type { GoldRequest } from '../src/engine/goldTypes'
import type { StudySample } from '../src/engine/studyBudget'

function request(): GoldRequest {
  const input: Config = {
    ...defaultConfig(),
    strategy: 'auto',
    team: [newMember('1213', '中'), newMember('1306', '中'), newMember('1202'), newMember('8007')],
  }
  return {
    input,
    goal: 'damage300',
    coins: 1,
    enabled: ['0-e', '0-s-23015', '0-s-23066', '1-e'],
    refit: true,
    allowRanks: true,
  }
}
const sample = (damage300: number, clear: number | null = null): StudySample => ({
  damage300,
  total: damage300,
  score: null,
  personal: 0,
  turns: 1,
  ults: 0,
  clear,
  breakAV: null,
  alive: 1,
  kills: 0,
  sp: 3,
})

test('本人五星光锥与高配推荐独立，关键金资料指向合法星魂、同命途光锥与同角色方案', () => {
  assert.equal(Object.keys(goldSignatures).length, 68)
  assert.equal(new Set(Object.values(goldSignatures)).size, 68)
  for (const [id, key] of Object.entries(goldSignatures)) {
    const item = cones.find((c) => c.id === key)!
    assert.equal(item.rarity, 5, key)
    assert.equal(item.path, character(id).path, id + ' / ' + key)
  }
  for (const r of goldRules) {
    assert.ok(r.note && r.title && r.source.startsWith('https://'))
    const gate = r.unlock
    if ('cone' in gate)
      assert.equal(cones.find((c) => c.id === gate.cone)?.path, character(r.id).path, r.title)
    else assert.ok(gate.eidolon >= 1 && gate.eidolon <= 6)
    for (const ref of [...r.before, ...r.after]) {
      const [key, grade] = ref.split('@')
      assert.ok(
        planCatalog[r.target ?? r.id].some((p) => p.key === key),
        r.title + ' / ' + key,
      )
      if (grade) assert.ok(grades.some((g) => g === grade))
    }
  }
})

test('两金直接列终点，能同人两魂、首锥后叠影、同人一魂一锥以及分给两人', () => {
  const req = request()
  assert.equal(goldPackages(req).length, 4)
  req.coins = 2
  const options = goldPackages(req)
  assert.equal(options.length, 9)
  const teams = options.map((p) => buy(req.input.team, p))
  assert.ok(teams.some(([m]) => m.eidolon === 3))
  assert.ok(teams.some(([m]) => m.cone === '23015' && m.rank === 2))
  assert.ok(teams.some(([m]) => m.cone === '23066' && m.eidolon === 2))
  assert.ok(teams.some(([a, b]) => a.eidolon === 2 && b.eidolon === 2))
  for (const pack of options) {
    assert.equal(
      pack.reduce((sum, v) => sum + v.count, 0),
      2,
    )
    assert.ok(pack.filter((x) => x.item.slot === 0 && x.item.kind === 'cone').length <= 1)
  }
  assert.equal(goldPackages({ ...req, allowRanks: false }).length, 7)
  assert.equal(req.input.team[0].eidolon, 1)
})

test('已有叠影与星魂逐级收费，排除四星星魂、开拓者星魂和商店专属光锥', () => {
  const q = request()
  q.input.team[0] = { ...q.input.team[0], eidolon: 5, cone: '23015', rank: 4 }
  q.enabled = ['0-e', '0-s-23015']
  q.coins = 2
  const packs = goldPackages(q)
  assert.equal(packs.length, 1)
  const [m] = buy(q.input.team, packs[0])
  assert.equal(m.rank, 5)
  assert.equal(m.eidolon, 6)
  assert.ok(goldMenu(q.input).every((x) => x.kind !== 'eidolon' || x.slot < 2))
  assert.ok(!goldMenu(q.input).some((x) => x.cone?.startsWith('24')))
  assert.equal(goldPackages({ ...q, allowRanks: false }).length, 0)
  const c = defaultConfig()
  assert.equal(defaultGoldItems(c).length, 0)
  assert.ok(goldMenu(c).every((x) => x.kind === 'eidolon' && x.standard))
  q.input.team[0].eidolonPinned = true
  assert.ok(defaultGoldItems(q.input).includes('0-e'))
  q.input.team[0].conePinned = true
  assert.ok(!defaultGoldItems(q.input).includes('0-s-23015'))
  assert.ok(defaultGoldItems(q.input).includes('0-e'))
})

test('饮月 E2 试两种绳，零金与加金严格配对，不移动站位、不动奇缘与初始资源', () => {
  const q = request()
  q.input.team[0].exRank = true
  q.input.team[0].start = 31
  const old = structuredClone(q.input)
  const m = prepareGold(q)
  const path = m.paths.find((x) => x.spend[0].item.key === '0-e')!
  assert.deepEqual(
    new Set(path.pairs.map((p) => m.configs[p.paid].team[0].relicFit?.mains[3])),
    new Set(['err', 'atkPct']),
  )
  for (const pair of path.pairs) {
    const a = m.configs[pair.free].team[0],
      b = m.configs[pair.paid].team[0]
    assert.deepEqual({ ...a, eidolon: 2 }, b)
    assert.equal(a.eidolon, 1)
    assert.equal(a.start, 31)
    assert.equal(a.exRank, true)
    assert.equal(a.cone, old.team[0].cone)
    assert.equal(a.relicFit?.grade, '中')
    assert.ok(savedKit(a))
  }
  m.share(m.allFree)
  assert.ok(m.paths.every((x) => x.pairs.length === m.allFree.length))
  assert.deepEqual(q.input, old)
  assert.ok(prepareGold({ ...q, refit: false }).paths.every((x) => x.pairs.length === 1))
})

test('借用高档主属性时仍取当前预算，存档可还原；本人改变职责时不误触双智识规则', () => {
  const q = request()
  q.input.team[0] = newMember('1405', '中', 'support')
  q.enabled = ['0-s-23041']
  const matrix = prepareGold(q)
  const variant = matrix.configs.find(
    (c) => c.team[0].relicFit?.mains[3] === 'atkPct' && c.team[0].cone === '23041',
  )!
  const parsed = configSchema.parse(JSON.parse(JSON.stringify(variant)))
  const m = parsed.team[0]
  assert.equal(m.relicFit?.grade, '中')
  assert.equal(m.relicFit?.profileGrade, '高')
  assert.equal(savedKit(m)?.budget?.total, 1200)
  q.input.team[0] = newMember('1405', '中')
  assert.ok(!prepareGold(q).paths[0].rules.some((r) => r.before.includes('support@中')))
})

test('二魂跨人换鞋只在有对应队友、匹配原职责时触发；手填面板不动装备', () => {
  const q = request()
  const bronya = { ...template('1101'), eidolon: 1 }
  q.input.team = [newMember('1205', '高'), bronya, template('1202'), template('1105')]
  q.enabled = ['1-e']
  const { paths, configs } = prepareGold(q)
  assert.ok(paths[0].rules.some((x) => x.target === '1205'))
  assert.ok(paths[0].pairs.some((p) => configs[p.paid].team[0].relicRole === 'advance'))
  assert.equal(configs[paths[0].pairs[0].paid].team[1].spd, bronya.spd)
  assert.ok(!goldMenu(q.input).some((x) => x.slot === 1 && x.kind === 'cone'))
  assert.ok(!triggeredRules(q.input.team, q.input.team).length)
  assert.ok(!rolePlans['1205'].some((p) => p.key === 'carry'))
})

test('同装配对避免把零金换装增益计入抽取，装备交叉后允许首选翻转', () => {
  const q = request()
  q.enabled = ['0-e', '1-e']
  const m = prepareGold(q)
  m.share(m.allFree)
  const rows = new Map<number, StudySample[]>(
    m.configs.map((c, i): [number, StudySample[]] => {
      const switches = c.team[0].relicFit?.mains[3] === 'atkPct'
      const gain = c.team[0].eidolon === 2 ? 1 : c.team[1].eidolon === 2 ? 15 : 0
      const v = (switches ? 130 : 100) + gain
      return [i, [sample(v), sample(v)]]
    }),
  )
  const r = goldReport(m, rows, 'damage300')
  assert.equal(r.ranked[0].spend[0].item.slot, 1)
  assert.equal(r.states[r.free].stats.damage300, 130)
  assert.equal(r.ranked[0].investmentOnly.delta, 15)
  assert.equal(r.ranked[0].versusCurrent.delta, 45)
  assert.ok(r.ranked[0].versusFree.uncertain)
})

test('0T 不含 300 AV 边界，缺任一同编号样本时拒绝比较', () => {
  const q = request()
  q.refit = false
  q.enabled = ['0-e', '1-e']
  const m = prepareGold(q)
  const rows = new Map<number, StudySample[]>([
    [0, [sample(200), sample(200)]],
    [1, [sample(180, 299.9), sample(181, 250)]],
    [2, [sample(240, 300), sample(240, 300)]],
  ])
  const r = goldReport(m, rows, 'zero')
  assert.equal(r.ranked[0].paid, 1)
  assert.equal(r.states[2].stats.zero, 0)
  assert.equal(goldReport(m, rows, 'damage300').ranked[0].paid, 2)
  rows.get(2)!.pop()
  assert.throws(() => goldReport(m, rows, 'zero'), /对齐/)
})
