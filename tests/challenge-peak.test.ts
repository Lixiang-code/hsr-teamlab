import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { peakStages, peakScore } from '../src/engine/challengePeak'
import { kingStages } from '../src/engine/challengeKing'
import { healthBars, getStage, neutralSources, stageTag } from '../src/engine/stages'
import { displayTerms } from '../src/engine/displayTerms'
import { stageSetup } from '../src/engine/stageSetup'
import { assignmentGroups } from '../src/engine/assignmentGroups'
import { peakSpeed } from '../src/engine/peakRules'
import { EncounterState } from '../src/engine/encounter'
import { querySchema, resolve, configSchema } from '../src/engine/model'
import { entryPanel } from '../src/engine/entry'
import { optimize, run } from '../src/engine/rotation'
import { sampleBlock } from '../src/engine/samples'
import { analyze } from '../src/engine/analysis'
import { estimate } from '../src/engine/estimate'
import references from '../src/engine/kingReference.json'
import data from '../src/engine/peakData.json'

const base = querySchema.parse(
  JSON.parse(readFileSync(new URL('../examples/king-silver-e2.json', import.meta.url), 'utf8')),
).config
function field(id: string, choice?: string) {
  const cfg = stageSetup(base, id, choice)
  return new EncounterState(cfg, cfg.team.map(resolve), 0)
}
const close = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, actual + ' / ' + expected)

test('001 至 012 期逐一有三骑士、王棋与绝境，关卡、各期增益及 109 波敌方数据可解析', () => {
  const all = [...peakStages, ...kingStages]
  assert.equal(new Set(all.map((s) => s.peak!.gameStageId)).size, 60)
  assert.equal(all.flatMap((s) => s.waves).length, 109)
  assert.equal(
    all.reduce((sum, s) => sum + s.waves.flat().length + (s.reserves?.flat().length ?? 0), 0),
    239,
  )
  assert.equal(all.filter((s) => s.reserves).length, 10)
  for (let p = 1; p <= 12; p++) {
    const group = all.filter((x) => x.peak?.period === p)
    assert.equal(group.length, 5)
    const knights = group.filter((x) => x.peak?.role === 'knight')
    assert.deepEqual(
      knights.map((x) => x.peak?.knight),
      [1, 2, 3],
    )
    const assignment = assignmentGroups.find((g) => g.id === 'peak-' + p + '-knights')!
    assert.deepEqual(
      assignment.nodes.map((n) => n.id),
      knights.map((s) => s.id),
    )
    assert.deepEqual(assignment.starThresholds, [1, 2, 3, 4, 5, 6, 7, 8, 9])
    for (const s of group) {
      assert.equal(s.peak!.eliteGroups.length, s.waves.length)
      assert.equal(s.level, s.hard ? 120 : s.peak!.knight ? 95 : 100)
      assert.equal(s.choices?.length ?? 0, s.peak!.knight ? 0 : 3)
      assert.ok(!s.note.includes('undefined') && s.note.length > 30)
      for (const choice of s.choices ?? []) {
        assert.ok(choice.note && choice.note.length > 8)
        assert.equal(stageSetup(base, s.id, choice.key).encounter!.challengeChoice, choice.key)
      }
      const c = stageSetup(base, s.id)
      assert.equal(c.encounter?.waveRule, 'continuous')
      assert.ok(configSchema.safeParse(c).success)
      assert.equal(!!field(s.id).king, p === 12 && !s.peak!.knight)
    }
  }
})
test('与原先独立采集的十二期普通王棋首领总血量逐项核对，假想敌不混入骑士或绝境', () => {
  assert.deepEqual(
    neutralSources('king').map((s) => s.id),
    ['king-48-normal'],
  )
  assert.deepEqual(
    neutralSources('king', true).map((s) => s.id),
    ['king-48-plight'],
  )
  for (const [j, ref] of references.entries()) {
    const s = getStage('peak-' + (j + 1) + '-normal')!
    const boss = s.waves.at(-1)!.find((x) => x.autoId === ref.id)!
    assert.deepEqual(healthBars(boss), ref.hp)
    assert.equal(boss.spd, ref.spd)
    assert.equal(boss.toughness, ref.toughness)
    assert.equal(boss.effectRes, ref.effectRes)
  }
  for (const s of kingStages) {
    const w = data.stages.find((q) => q.gameStageId === s.gameStageId)!.waves[0]
    const x = Object.values(w.units).find((q) => q.autoId === '503501202')!
    assert.deepEqual(healthBars(s.waves[0][0]), 'phaseHP' in x ? x.phaseHP : null)
  }
})
test('骑士计星与 300 AV 连续时钟，死亡、超时和绝境边界独立判断', () => {
  const knight = getStage('peak-1-1')!,
    king = getStage('peak-1-normal')!,
    hard = getStage('peak-1-plight')!
  assert.deepEqual(
    [null, 299.99, 300, 499.99, 500, 699.99, 700, 899.99, 900].map((t) => peakScore(knight, t, true)),
    [0, 3, 3, 3, 2, 2, 1, 1, 0],
  )
  assert.equal(peakScore(knight, 500, false), 1)
  assert.equal(peakScore(king, 500, false), 2)
  assert.equal(peakScore(hard, 499.9, false), 1)
  assert.equal(peakScore(hard, 500, true), 0)
  const f = field('peak-5-1')
  close(f.peak!.damage(f, 100, 'direct', 399.9), 100)
  close(f.peak!.damage(f, 100, 'direct', 400), 150)
  close(f.peak!.damage(f, 100, 'direct', 600), 250)
})
test('旧快照的行动值单位在展示时转换，内部字段和无关缩写不变', () => {
  const old = '首轮 300 AV，之后每轮 100AV。500 AV 前。'
  const shown = '首轮 300 行动值，之后每轮 100 行动值。500 行动值前。'
  assert.equal(displayTerms(old), shown)
  assert.equal(displayTerms(shown), shown)
  assert.equal(displayTerms('clearAV · bestAV · AVATAR'), 'clearAV · bestAV · AVATAR')
})
test('第 005 期骑士首波只摆四名，余下十二名按原位置补位，换怪不继承旧词条计数', () => {
  const f = field('peak-5-1')
  assert.equal(f.foes.length, 4)
  assert.equal(f.reserve?.length, 12)
  const first = f.foes[0]
  first.hp = 0
  first.killed = true
  assert.ok(f.admit(0))
  assert.equal(f.foes[0].target.autoId, '5012030')
  assert.notEqual(f.foes[0].instance, first.instance)
  const c = stageSetup(base, 'peak-5-1')
  const team = c.team.map(resolve),
    result = run(c, team, optimize(c, team), 0, true)
  assert.equal(stageTag(c), '900 行动值')
  const entry = result.events.find((e) => e.action === '异相仲裁')
  assert.match(entry?.reason ?? '', /首轮 300 行动值，之后每轮 100 行动值/)
  assert.equal(result.combat!.stageScore, 3)
  assert.ok(result.combat!.kills >= 16)
})
test('独立实例的锁韧、受击次数和先后次序，鳞甲按攻击而非段数降低', () => {
  const f = field('peak-9-1'),
    p = f.peak!
  assert.ok(f.foe.gauge.locked)
  close(p.damage(f, 100, 'direct', 0), 60)
  close(p.damage(f, 100, 'breakDamage', 0), 30)
  p.after(f, 0, [0, 0, 0], false, true, false)
  close(p.damage(f, 100, 'direct', 0), 62)
  p.phase()
  close(p.damage(f, 100, 'direct', 0), 60)
  const g = field('peak-1-3')
  const normal = g.foes.find((x) => x.target.rank === 'normal')!
  assert.ok(g.peak!.protected(normal) && normal.gauge.locked)
  assert.equal(normal.target.effectRes, 130)
  const h = field('peak-2-1')
  for (let k = 0; k < 5; k++) h.peak!.after(h, 0, [0, 0], false, true, false)
  assert.ok(h.foe.gap > 0)
  h.peak!.after(h, 1, [0], false, true, true)
  assert.equal(h.foe.gap, 0)
})
test('失能与外部治疗增益按进入和离开回合计数，不能在施加当回合扣除', () => {
  const f = field('peak-3-plight'),
    p = f.peak!
  assert.equal(p.regen(1), 100)
  p.enter(1)
  assert.equal(p.regen(1), 0)
  p.leave(1)
  assert.equal(p.regen(1), 100)
  p.enter(1)
  p.leave(1)
  assert.equal(p.regen(1), 0)
  const aid = field('peak-1-normal', 'q8').peak!
  aid.enter(1)
  aid.assist(1, 1)
  assert.equal(aid.penetration(1), 0)
  aid.assist(0, 1)
  aid.leave(1)
  assert.equal(aid.mitigation(1), 25)
  aid.enter(1)
  aid.leave(1)
  assert.equal(aid.penetration(1), 20)
  aid.enter(1)
  aid.leave(1)
  assert.equal(aid.penetration(1), 0)
})
test('当期象限和词条不会外溢到其他战斗，开场速度与配速预览一致', () => {
  const f = field('peak-7-normal', 'q61')
  const swarm = f.peak!.summon(2, '8022020')!
  assert.equal(swarm.autoId, '802202006')
  const h = field('peak-8-plight', 'q66')
  assert.deepEqual(peakSpeed(h.stage!.peak!, [210, 181, 204, 203]), [-20, 15, -20, 0])
  assert.equal(h.peak!.penetration(0, 'skill'), 50)
  assert.equal(h.peak!.penetration(1, 'skill'), 0)
  h.peak!.after(h, 0, [], true, false, false)
  close(h.peak!.angry(h.foe), 0.5)
  h.beginEnemyTurn()
  assert.equal(h.peak!.angry(h.foe), 0)
  const g = field('peak-4-normal', 'q45')
  const panel = (key: string) => entryPanel(g.team, 0, true, [], g.stage!.id, key).initial
  close(panel('q45') - panel('q43'), g.team[0].c.spd * 0.4)
  assert.equal(field('peak-11-normal').target.pollution, 4)
  assert.equal(field('peak-11-normal').spawnSpec('8012040').pollution, undefined)
  assert.equal(field('peak-11-normal').peak!.choice, 95)
})
test('骑士、普通和绝境的串行、批量和预估共用相同的星数和 0T 结果，保留第 012 期独立账本', () => {
  for (const id of ['peak-12-1', 'peak-5-normal', 'peak-7-plight']) {
    const config = { ...stageSetup(base, id), samples: 2 }
    const team = config.team.map(resolve)
    const policy = optimize(config, team)
    const rows = sampleBlock(config, policy, 0, config.samples)
    const single = analyze({ config }).report
    const batch = analyze({ config }, [{ rows, policy }]).report
    const quick = estimate({ config }, 2, [{ rows, policy }], 2).sides[0]
    assert.equal(single.combat!.kingBalance, undefined)
    assert.deepEqual(single.stageScore, batch.stageScore)
    assert.deepEqual(quick.stageScore, batch.stageScore)
    assert.equal(quick.zeroClears, single.combat!.zeroClears)
    assert.equal(single.combat!.zeroClears, batch.combat!.zeroClears)
    assert.equal(single.damage300.mean, batch.damage300.mean)
  }
})

test('第 011 期骑士三的蕉研组重建共享池后五个成员仍全部锁韧', () => {
  const f = field('peak-11-3')
  for (const x of f.foes) {
    x.hp = 0
    x.killed = true
  }
  assert.ok(f.pendingWave)
  f.nextWave(80)
  assert.equal(f.foes.length, 5)
  assert.ok(f.foes.every((x) => x.gauge.locked))
  const old = f.foes[0].instance
  f.foes[0].hp = 0
  f.advancePhase(0, 100)
  assert.equal(f.bossPhase, 2)
  assert.notEqual(f.foes[0].instance, old)
  assert.ok(f.foes.every((x) => x.gauge.locked))
})

test('不屈先挡首段，后续段沿用残盾；无上喜悦每人第一次终结技前获得笑点', () => {
  const f = field('peak-10-plight')
  const p = f.peak!
  const shield = f.foe.target.hp * 0.01
  p.beforeHit(f.foe)
  close(p.damage(f, shield * 0.75, 'direct', 0), 0)
  close(p.damage(f, shield, 'direct', 0), shield * 0.75)
  p.after(f, 0, [0], false, true, false)
  close(p.damage(f, shield, 'dot', 0), shield)
  const g = field('peak-11-normal', 'q95').peak!
  assert.equal(g.firstUltimate(0), 30)
  assert.equal(g.firstUltimate(0), 0)
  assert.equal(g.firstUltimate(1), 30)
})
