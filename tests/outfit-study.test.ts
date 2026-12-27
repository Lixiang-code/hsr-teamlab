import test from 'node:test'
import assert from 'node:assert/strict'
import { configSchema, defaultConfig, type Config } from '../src/engine/model'
import { newMember } from '../src/engine/relics'
import { buildParty } from '../src/engine/teamBench'
import { stageSetup } from '../src/engine/stageSetup'
import { stageConfig } from '../src/engine/hall'
import { studyBlock, type StudySample } from '../src/engine/studyBudget'
import { previewInterval } from '../src/engine/jointRanking'
import {
  outfitConfigs,
  outfitGoals,
  outfitOrder,
  outfitPlan,
  outfitRule,
  outfitStats,
  searchOutfits,
} from '../src/engine/outfitStudy'

function party(): Config {
  return buildParty(
    {
      id: 'test',
      name: '按本关选装',
      why: '',
      team: ['1513', '1504', '1511', '1414'],
    },
    'rating-king',
    '高',
  )
}

test('在当前关卡按人保留档位、手动星魂、光锥、开局与设定，原配及有联动的两人分支都参与', () => {
  const c = stageSetup(party(), 'king-48-plight', 'chortle')
  c.sp = 2
  c.seed = 826
  c.team[0] = {
    ...newMember('1513', '极高'),
    start: 73,
    eidolonPinned: true,
    cone: '21065',
    rank: 4,
    conePinned: true,
    manualFields: ['cone', 'eidolon', 'start'],
  }
  c.team[1] = newMember('1504', '中')
  const original = structuredClone(c)
  const configs = outfitConfigs(c, [])
  assert.ok(configs.some((x) => x.team[0].relicRole === 'diviner' && x.team[1].relicRole === 'support'))
  assert.deepEqual(configs[0], c)
  const signature = (x: Config) => x.team.map((m) => m.relicRole ?? 'main').join('/')
  assert.equal(new Set(configs.map(signature)).size, configs.length)
  for (const next of configs) {
    assert.deepEqual({ ...next, team: c.team }, c)
    assert.ok(configSchema.safeParse(next).success)
    for (const [i, m] of next.team.entries()) {
      assert.equal(m.relicFit?.grade, c.team[i].relicFit?.grade)
      for (const key of [
        'id',
        'start',
        'cone',
        'rank',
        'eidolon',
        'exRank',
        'conePinned',
        'eidolonPinned',
        'manualFields',
      ] as const)
        assert.deepEqual(m[key], c.team[i][key])
    }
  }
  assert.deepEqual(c, original)
})

test('手填面板、自定义属性、遗器手改与主动固定的队员都不会参与替换', () => {
  const c = party()
  c.team[0].spd += 1
  c.team[1].manualFields = ['hpPct']
  c.team[2] = defaultConfig().team[2]
  c.team[3].relicFit!.manualMains = true
  assert.ok(outfitPlan(c, []).locks.every(Boolean))
  assert.deepEqual(outfitConfigs(c, []), [c])
  const current = party()
  const limit = outfitConfigs(current, ['1504'])
  assert.ok(limit.length > 1)
  assert.ok(limit.every((x) => x.team[1] === current.team[1]))
  const blocked = party()
  blocked.team[0].set1 = ''
  blocked.team[1].relicFit = undefined
  assert.ok(outfitPlan(blocked, []).locks.slice(0, 2).every(Boolean))
})

test('星魂分支按玩家输入选择，手动选择过的一魂不因遗器档位而改变', () => {
  const c = party()
  c.team[0] = newMember('1402', '低', 'main', 0)
  const attack = () => outfitPlan(c, []).roles.some((r) => r[0] === 'e1-attack')
  assert.equal(attack(), false)
  c.team[0].eidolon = 1
  assert.ok(attack())
})

const sample = (
  clear: number | null,
  damage: number,
  score: number,
  spentCycles?: number,
): StudySample => ({
  clear,
  damage300: damage,
  score,
  spentCycles,
  total: damage,
  personal: 0,
  turns: 1,
  ults: 0,
  alive: 1,
  kills: 0,
  sp: 0,
  breakAV: null,
})

test('混沌按消耗轮次判 0T，普通速通不含 300 AV；同一批成绩按目标重排，同分保留原配', () => {
  assert.equal(outfitStats([sample(151, 200, 1, 1)]).zero, 0)
  assert.equal(outfitStats([sample(240, 200, 1, 0)]).zero, 1)
  assert.equal(outfitStats([sample(null, 200, 1, 0)]).zero, 0)
  const c = party()
  const rows = [sample(300, 500, 1), sample(250, 350, 2), sample(370, 280, 3)].map((r, index) => ({
    team: c.team,
    index,
    stats: outfitStats([r]),
  }))
  assert.equal(rows[0].stats.zero, 0)
  assert.equal(outfitOrder(rows, 'damage300')[0].index, 0)
  assert.equal(outfitOrder(rows, 'best')[0].index, 1)
  assert.equal(outfitOrder([{ ...rows[0], index: 1 }, rows[0]], 'best')[0].index, 0)
  assert.equal(outfitGoals(defaultConfig())[0], 'damage300')
  assert.equal(outfitGoals(c)[0], 'damage300')
  assert.equal(outfitGoals(stageSetup(c, 'king-48-plight', 'chortle'))[0], 'best')
  const hall = stageConfig(c, 'upper', { season: '1037', floor: 12 })
  assert.equal(outfitGoals(hall)[0], 'best')
  assert.equal(outfitRule(hall), 'clear')
  const part = { config: hall, focus: 0, start: 0, count: 1, until: Infinity }
  const first = studyBlock({ ...part, collectOutfit: true })
  assert.equal(typeof first.rows[0].spentCycles, 'number')
  assert.equal(typeof first.rows[0].remainingHP, 'number')
  const plain = studyBlock(part)
  assert.ok(!('spentCycles' in plain.rows[0]) && !('remainingHP' in plain.rows[0]))
})

test('最佳成绩取同一场的耗轮和 AV，通关率与 0T 率不破同分', () => {
  const team = party().team
  const one = outfitStats([sample(170, 300, 0, 1), sample(240, 400, 0, 0), sample(null, 700, 0)])
  assert.equal(one.sample, 1)
  assert.equal(one.best.clear, 240)
  assert.equal(one.best.spentCycles, 0)
  const stable = outfitStats([sample(248, 800, 0, 0), sample(241, 800, 0, 0), sample(256, 800, 0, 0)])
  const entries = [
    { team, index: 0, stats: stable },
    { team, index: 1, stats: one },
  ]
  assert.equal(outfitOrder(entries, 'best')[0].index, 1)
  assert.equal(outfitOrder(entries, 'damage300')[0].index, 0)
  const sameBest = outfitStats([sample(240, 200, 0, 0), sample(260, 300, 0, 0)])
  assert.equal(
    outfitOrder(
      [
        { team, index: 1, stats: sameBest },
        { team, index: 0, stats: one },
      ],
      'best',
    )[0].index,
    0,
  )
})

test('积分关取最高分，王棋取最快 AV，未通关比较剩余敌人生命，锁血靶可查峰值', () => {
  const row = (index: number, stats: ReturnType<typeof outfitStats>) => ({ team: [], index, stats })
  const r = [sample(250, 100, 100), sample(200, 200, 200), sample(null, 70, 300)]
  const peak = outfitStats(r, 'points')
  assert.equal(peak.sample, 2)
  assert.equal(peak.best.score, 300)
  const faster = outfitStats(r, 'clear')
  assert.equal(faster.sample, 1)
  assert.equal(faster.best.clear, 200)
  const a = outfitStats([{ ...sample(null, 200, 0), remainingHP: 1600 }])
  const b = outfitStats([{ ...sample(null, 150, 0), remainingHP: 500 }])
  assert.equal(outfitOrder([row(0, a), row(1, b)], 'best')[0].index, 1)
  const locked = outfitStats(r, 'damage')
  assert.equal(locked.best.damage300, 200)
  assert.equal(locked.sample, 1)
})

test('每套从同号两场起步，限时只给完整轮次排位，最多每秒三次预览', async () => {
  const input = party()
  const fixed = ['1504', '1511', '1414']
  const count = outfitConfigs(input, fixed).length
  const seen: number[] = []
  const updates: number[] = []
  let elapsed = 0
  const report = await searchOutfits(
    { input, fixed, goal: 'damage300' },
    { seconds: 1 },
    {
      now: () => elapsed,
      startTime: 0,
      preview: (update) => {
        updates.push(elapsed)
        assert.ok(update.percent >= 0 && update.percent <= 99)
        assert.equal(update.best?.stats.n ?? 0, update.samples)
      },
      execute: async (part) => {
        if (part.start === 0) seen.push(part.count)
        const simulated = studyBlock({ ...part, count: 1 }, () => performance.timeOrigin + elapsed)
        elapsed += part.count * 120
        return { ...simulated, rows: Array(part.count).fill(simulated.rows[0]) }
      },
    },
  )
  assert.deepEqual(seen, Array(count).fill(2))
  assert.ok(report.samples >= 2)
  assert.equal(report.states.length, count)
  assert.ok(report.states.every((s) => s.stats.n === report.samples))
  assert.ok(updates.length > 0)
  assert.ok(updates.every((t, i) => !i || t - updates[i - 1] >= previewInterval))
})
