import test from 'node:test'
import assert from 'node:assert/strict'
import { stageConfig } from '../src/engine/hall'
import { defaultConfig, defaultEncounter, template, resolve, configSchema } from '../src/engine/model'
import { type MocSeasonId } from '../src/engine/moc'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

/** 只更改紊流，使用无抗性干扰、无法提前死亡的自定义精英隔离伤害来源。 */
function flow(season: MocSeasonId, hero = '1002', enabled = true) {
  const c = stageConfig(
    {
      ...defaultConfig(),
      samples: 1,
      strategy: 'auto',
      team: [hero, '1105', '1110', '1211'].map((id, i) => ({
        ...template(id, i ? 1 : 100),
        cone: '',
        hp: 4000,
        atk: 2000,
        crit: 0,
        bonus: 0,
        cd: 0,
        err: 100,
      })),
      encounter: { ...defaultEncounter(), techniques: hero === '1402' ? ['1402'] : [] },
    },
    'upper',
    { season, floor: 12, enabled, fixed: 2200 },
  )
  c.cycles = 2
  if (season === '1024') c.team[0].start = 100
  c.encounter!.waves = [
    [
      {
        hp: 10000000,
        toughness: 300,
        spd: 30,
        rawDamage: 0,
        weaknesses: ['风', '冰', '火'],
        rank: 'elite',
      },
    ],
  ]
  const cfg = configSchema.parse(c)
  const team = cfg.team.map(resolve),
    p = candidates(team, false)[0]
  const out = run(cfg, team, p, 1, true)
  assert.deepEqual({ ...out, events: [], timeline: [] }, run(cfg, team, p, 1, false))
  return { events: out.events, team, weather: out.combat!.turbulence }
}
function near(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-6, a + ' 和 ' + b + ' 不符')
}
test('创世纷争的忆灵在开场连续行动两次，主人单次额外获得 20% 上限能量', () => {
  const memo = (enabled: boolean) =>
    flow('1021', '1402', enabled).events.filter((e) => e.name === '衣匠' && e.av === 0)
  const on = memo(true),
    off = memo(false)
  assert.equal(on.length, 2)
  assert.equal(off.length, 1)
  near(on[0].energy - off[0].energy, 350 * 0.2)
})
test('出故乡记阿兰出手先耗上限 15%，再回 10%，两段在下轮按精英每段 1% 结算', () => {
  const on = flow('1022', '1008'),
    off = flow('1022', '1008', false)
  const max = 4000 + 0.3 * on.team[0].baseHp
  near(on.events[0].frame!.maxHP[0], max)
  near(on.events[0].frame!.hp[0], max * 0.95)
  near(off.events[0].frame!.hp[0], 4000 * 0.85)
  assert.equal(on.weather, 200000)
  assert.equal(off.weather, 0)
})
test('彼岸之息提高丹恒战技等级，轮初按三个弱点一段、第二轮四个弱点两段结算', () => {
  const on = flow('1023'),
    off = flow('1023', '1002', false)
  const total = (r: typeof on) =>
    r.events.find((e) => e.slot === 0 && e.action === '战技')!.segments!.reduce((s, x) => s + x.mult, 0)
  near(total(off), 260)
  near(total(on), 299)
  assert.equal(on.weather, 6600)
  assert.equal(off.weather, 0)
})
test('赤月吞狼首号位入场满能先开终结技，印记在首个完整回合结束后消失', () => {
  const on = flow('1024')
  const used = on.events.filter((e) => e.slot === 0 && e.segments?.length)
  assert.deepEqual(
    used.slice(0, 3).map((e) => e.segments![0].bonus),
    [0, 40, 0],
  )
  assert.equal(on.weather, 2 * 100000)
})
test('博徒困境战技触发附伤。创世之柱按独立忆灵攻击计段，范畴错误不重复计算主人和忆灵的增伤', () => {
  const burn = flow('1025')
  assert.ok(burn.weather > 0)
  const memo = flow('1026', '1402')
  assert.equal(memo.events.filter((e) => e.name === '衣匠' && e.av < 150).length, 2)
  assert.equal(memo.weather, 300000)
  const on = flow('1027', '1402'),
    off = flow('1027', '1402', false)
  for (const name of ['阿格莱雅', '衣匠']) {
    const first = (r: typeof on) =>
      r.events.find((e) => e.name === name && e.segments?.length)!.segments![0]
    near(first(on).bonus - first(off).bonus, 40)
  }
  assert.equal(on.weather, 2200 * 2 * 2)
})
test('猴子把戏与堤溃蚁穴分别按命中属性与施放实耗叠层，开场点数上限不溢出', () => {
  assert.equal(flow('1028').weather, 250000)
  const sp = flow('1029')
  assert.equal(sp.events[0].decision!.beforeSP, 5)
  assert.equal(sp.events[0].sp, 4)
  assert.equal(sp.weather, 150000)
})
