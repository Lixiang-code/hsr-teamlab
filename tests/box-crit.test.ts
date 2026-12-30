import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { adjustBoxCrit } from '../src/engine/boxCrit'
import { guideBuilds } from '../src/engine/boxGuide'
import { lineupById } from '../src/engine/lineups'
import { configSchema, defaultConfig, memberSchema, resolve, type Member } from '../src/engine/model'
import { createBox, setConeCount, setHero } from '../src/engine/personalBox'
import { gearCritCap, maxRoll, subKeys, subRules } from '../src/engine/relicTypes'
import { newMember, savedKit } from '../src/engine/relics'
import { seasonTargets } from '../src/engine/seasonTargets'
import { studyBlock } from '../src/engine/studyBudget'
import { recoverConfig, reviewSwitch } from '../src/ui/manualChanges'

const cast = { ...newMember('1407', '中', undefined, 2), cone: '21052', rank: 5 }

function check(m: Member) {
  const before = structuredClone(m)
  const result = adjustBoxCrit(m)
  assert.deepEqual(m, before)
  assert.notEqual(result, m)
  assert.equal(adjustBoxCrit(result), result)
  assert.deepEqual(memberSchema.parse(JSON.parse(JSON.stringify(result))), result)
  const a = savedKit(m)!,
    b = savedKit(result)!
  const u = resolve(result)
  assert(u.crit >= 100 && u.crit <= gearCritCap)
  assert.equal(u.spd, resolve(m).spd)
  assert.deepEqual(a.budget, b.budget)
  for (const [i, piece] of b.pieces.entries()) {
    const old = a.pieces[i]
    assert.equal(piece.subs.spd, old.subs.spd)
    assert.deepEqual(piece.spend, old.spend)
    assert.equal(piece.chance, old.chance)
    let paid = 0,
      upgrades = 0,
      lines = 0
    for (const k of subKeys) {
      const n = piece.subs[k]!
      if (k === piece.main) assert.equal(n, 0)
      assert(n >= 0 && n <= maxRoll(k) * 6 + 1e-8)
      upgrades += Math.max(0, n / maxRoll(k) - 1)
      lines += Math.min(1, n / subRules[k][1])
      paid += (n - old.subs[k]!) / maxRoll(k)
    }
    assert(upgrades <= 5 + 1e-8)
    assert(lines >= 4 - 1e-8)
    assert(Math.abs(paid) < 1e-8)
  }
  return result
}

test('个人 BOX 中配遐蝶换叠五多流汗，暴伤衣不换，暴击副词条等预算转暴伤', () => {
  const before = resolve(cast)
  assert.equal(before.crit.toFixed(1), '108.7')
  const after = resolve(check(cast))
  assert.equal(after.crit.toFixed(1), '100.3')
  assert.equal(after.cd.toFixed(1), '227.2')
  assert(Math.abs((before.crit - after.crit) * 2 - (after.cd - before.cd)) < 1e-8)
  assert.equal(after.hp, before.hp)
})

test('选定光锥后调整，载入配装与 JSON 恢复均保留六件实装', () => {
  const line = lineupById.get('cast-mem')!
  const target = seasonTargets.find((t) => t.mode === 'as')!
  const box = line.team.reduce((b, id) => setHero(b, id, 2), createBox(false))
  const scores = JSON.parse(readFileSync('public/box-cone-scores.json', 'utf8'))
  const [config] = guideBuilds({ line, target }, setConeCount(box, '21052', 5, 1), '中', scores, 1)
  const loaded = recoverConfig(configSchema.parse(JSON.parse(JSON.stringify(config))))
  const replaced = reviewSwitch([defaultConfig()], [loaded]).replace[0]
  const adjusted = adjustBoxCrit(cast)
  for (const c of [config, loaded, replaced]) {
    const m = c.team[0]
    assert.equal(m.cone, '21052')
    assert.equal(m.rank, 5)
    assert.equal(m.eidolon, 2)
    assert.deepEqual(savedKit(m)!.pieces, savedKit(adjusted)!.pieces)
    assert.equal(resolve(m).crit, resolve(adjusted).crit)
  }
  const trial = (c: typeof config) =>
    studyBlock({ config: c, start: 0, count: 1, focus: 0, until: Infinity, collectOutfit: true })
      .rows[0]
  const battle = trial(config)
  assert.deepEqual(trial(replaced), battle)
  assert.notEqual(
    trial({ ...config, team: [cast, ...config.team.slice(1)] }).damage300,
    battle.damage300,
  )
})

test('只差一个档差时等价补足，100.8% 内允许小幅溢出，超过才调', () => {
  const short = { ...newMember('1008', '中'), cone: '21058', rank: 1 }
  assert.equal(resolve(short).crit.toFixed(1), '99.8')
  assert.equal(resolve(check(short)).crit.toFixed(1), '100.2')
  const inside = { ...newMember('1013', '中', 'active-energy'), cone: '23028', rank: 5 }
  assert(resolve(inside).crit > 100.75 && resolve(inside).crit <= gearCritCap)
  assert.equal(adjustBoxCrit(inside), inside)
  const above = { ...newMember('1013', '低', 'active'), cone: '23061', rank: 5 }
  assert(resolve(above).crit > gearCritCap && resolve(above).crit < 100.85)
  check(above)
})

test('爻光即使移除全部暴击副词条仍溢出时，同概率换衣，不动速度与每件预算', () => {
  const m = { ...newMember('1502', '低'), cone: '23064', rank: 5 }
  const old = savedKit(m)!
  assert.equal(old.pieces[2].main, 'crit')
  assert(resolve(m).crit - old.pieces.reduce((sum, p) => sum + p.subs.crit!, 0) > gearCritCap)
  const result = check(m)
  assert.equal(result.relicFit?.mains[0], 'cd')
  assert(resolve(result).cd > resolve(m).cd)
})

test('保留手改、旧档与条件暴击，星期日六魂的溢出转化不被提前扣减', () => {
  const conditional = { ...newMember('1220', '低'), cone: '21003', rank: 5 }
  assert(resolve(conditional).crit > gearCritCap)
  const held: Member[] = [
    conditional,
    { ...cast, manualFields: ['crit'] },
    { ...cast, relicFit: { ...cast.relicFit!, manualMains: true } },
    { ...cast, crit: cast.crit + 1 },
    { ...cast, mode: 'panel' },
    newMember('1407', '作弊'),
  ]
  for (const m of held) assert.equal(adjustBoxCrit(m), m)
  const sunday = newMember('1313', '极高')
  assert.equal(adjustBoxCrit(cast, [sunday]), cast)
  assert.notEqual(adjustBoxCrit(cast, [{ ...sunday, eidolon: 5 }]), cast)
})
