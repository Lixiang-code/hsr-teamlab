import before from './fixtures/pre-role-meter.json'
import { checkBoardReplay } from './fixtures/checkBoardReplay'
import { battleSchema } from '../scripts/boardRound'
import { RoleMeter } from '../src/engine/roleMeter'
import { EncounterState } from '../src/engine/encounter'
import { ratingStages, neutralStages, battleLimit } from '../src/engine/stages'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import test from 'node:test'
import { chars, cones, sets, configSchema, version, identity, resolve } from '../src/engine/model'
import {
  standardIds,
  shopIds,
  inviteIds,
  starGroup,
  gradeStars,
  alignStars,
} from '../src/engine/gradeStars'
import { newMember, equipRecommended } from '../src/engine/relics'
import { grades } from '../src/engine/relicTypes'
import { rankedParty } from '../src/engine/benchWinners'
import { lineups } from '../src/engine/lineups'
import {
  scoreTeams,
  outputMark,
  sprintModes,
  groupTeams,
  benchModes,
  benchGrades,
  benchSamples,
  benchSeed,
  buildParty,
  specialties,
  type BenchData,
} from '../src/engine/teamBench'
import { run, optimize } from '../src/engine/rotation'
const data: BenchData = JSON.parse(
  readFileSync(new URL('../public/team-scores.json', import.meta.url), 'utf8'),
)
test('96 形态五档普通星魂按获取方式固定，换档不改变独立奇缘与手动固定项', () => {
  const defaults = {
    开拓者及四星: [6, 6, 6, 6, 6],
    常驻五星: [2, 4, 6, 6, 6],
    相邀或兑换限定: [1, 2, 2, 6, 6],
    其他限定五星: [0, 1, 2, 6, 6],
  }
  assert.deepEqual(
    Object.keys(defaults).map((k) => chars.filter((c) => starGroup(c.id) === k).length),
    [28, 7, 12, 49],
  )
  assert.equal(new Set([...standardIds, ...shopIds, ...inviteIds]).size, 19)
  for (const k of ['1006', '1309', '1205']) assert.equal(gradeStars(k, '低'), 1)
  for (const k of ['1506', '1512', '1507']) assert.equal(gradeStars(k, '低'), 0)
  for (const c of chars)
    for (const [i, g] of grades.entries()) {
      const v = defaults[starGroup(c.id)][i],
        member = newMember(c.id, g)
      assert.equal(member.eidolon ?? 0, v)
      assert.equal(alignStars({ ...member, eidolon: 3 }, g).eidolon, v)
      assert.equal(alignStars({ ...member, eidolon: 3, eidolonPinned: true }, g).eidolon, 3)
    }
  const sample = { ...newMember('1308'), exRank: true }
  assert.equal(equipRecommended(alignStars(sample, '极高'), '极高').exRank, true)
})
test('推荐队伍覆盖全部入口，变体只合并共享成员，二级列表无重复或丢失', () => {
  assert.equal(new Set(lineups.map((l) => [...l.team].sort().join('/'))).size, lineups.length)
  assert.equal(lineups.filter((l) => !l.id.startsWith('scout-')).length, 304)
  for (const c of chars) {
    const choices = lineups.filter((l) => (l.focus ?? l.team).includes(c.id))
    assert.ok(choices.length, c.name)
    const groups = groupTeams(c.id, choices)
    assert.deepEqual(
      groups.flatMap((v) => v.options.map((x) => x.id)).sort(),
      choices.map((x) => x.id).sort(),
    )
    for (const g of groups) {
      assert.ok(g.fixed.includes(c.id) && g.fixed.length >= 2)
      assert.ok(g.options.every((v) => g.fixed.every((id) => v.team.includes(id))))
    }
  }
  for (const l of lineups) {
    assert.equal(new Set(l.team.map(identity)).size, 4)
    assert.ok(
      [...(l.focus ?? []), ...(l.ex ?? []), ...Object.keys(l.roles ?? {})].every((k) =>
        l.team.includes(k),
      ),
    )
    for (const g of benchGrades) {
      const c = buildParty(l, 'rating-moc', g)
      assert.equal(configSchema.parse(c).samples, benchSamples)
      assert.deepEqual(
        c.team.map((x) => x.eidolon ?? 0),
        l.team.map((id) => gradeStars(id, g)),
      )
      assert.ok(c.team.every((m) => Boolean(m.exRank) === !!l.ex?.includes(m.id)))
    }
  }
})
test('四档仅按前 300 AV 输出评分，弱项相对领先不能获得专精', () => {
  const mark = (a: number, b: number) => ({ marks: [a, b, b, b], score: 0, modes: [] })
  assert.deepEqual(specialties([mark(70, 50), mark(70, 50), mark(61, 50)]), [])
  assert.deepEqual(specialties([mark(80, 50), mark(68, 66), mark(80, 79)]), [])
  assert.deepEqual(specialties([mark(80, 50), mark(68, 64), mark(80, 79)]), [0])
  assert.equal(data.version, version)
  assert.equal(data.samples, benchSamples)
  assert.equal(data.seed, benchSeed)
  assert.deepEqual(
    data.rows.map((r) => r.id),
    lineups.map((l) => l.id),
  )
  const recomputed = scoreTeams(
    data.rows.map((r) => ({
      id: r.id,
      results: r.tiers.map((t) => t.modes),
      pressure: r.tiers.map((t) => t.pressure),
    })),
  )
  assert.deepEqual(recomputed.anchors, data.anchors)
  assert.equal(recomputed.rows.length, data.rows.length)
  for (const [i, row] of recomputed.rows.entries()) {
    const saved = data.rows[i]
    const tiers = saved.tiers.map(
      ({ optimistic, pending, tested, candidates, screened, roles, variants, ...tier }) => {
        if (variants) {
          for (const { mark, picks } of [variants.base, variants.gold]) {
            const exact = mark.modes.map((m, i) => outputMark(m.front, data.anchors[i]))
            assert.deepEqual(mark.marks, exact.map(Math.round))
            assert.equal(mark.score, Math.round(exact.reduce((a, b) => a + b, 0) / 4))
            assert.equal(picks.length, 10)
          }
        }
        if (roles) {
          assert.equal(roles.length, 8)
          for (const stat of roles)
            if (stat) {
              assert.equal(stat.kit?.length, 4)
              assert.equal(stat.damage.length, 4)
              assert.equal(stat.protect.length, 4)
              assert.ok(stat.samples > 0 && stat.samples <= benchSamples)
            }
        }
        if (optimistic) {
          const marks = optimistic.modes.map((m, i) => outputMark(m.front, data.anchors[i]))
          assert.deepEqual(optimistic.marks, marks.map(Math.round))
          assert.equal(optimistic.score, Math.round(marks.reduce((a, b) => a + b, 0) / 4))
          assert.ok(optimistic.modes.every((m) => m.samples === 1 && m.sprint.samples === 1))
          assert.deepEqual(optimistic.optimisticBelow, [
            ...benchModes.filter((_, i) => optimistic.modes[i].front < tier.modes[i].front),
            ...sprintModes.filter((_, i) => {
              const a = tier.modes[i].sprint
              const b = optimistic.modes[i].sprint
              if (a.bestAV == null && b.bestAV == null)
                return !!a.limit && a.limit === b.limit && (b.progress ?? 0) < (a.progress ?? 0)
              return (b.bestAV ?? Infinity) > (a.bestAV ?? Infinity)
            }),
          ])
        }
        if (pending) {
          assert.ok(
            Number.isInteger(tested) &&
              Number.isInteger(candidates) &&
              tested! > 0 &&
              tested! <= candidates!,
          )
        } else {
          assert.equal(tested, undefined)
          assert.equal(candidates, undefined)
        }
        return tier
      },
    )
    assert.deepEqual(row, { ...saved, tiers }, row.id)
  }
  for (const row of data.rows) {
    assert.equal(row.tiers.length, benchGrades.length)
    for (const tier of row.tiers) {
      assert.ok([tier.score, ...tier.marks].every((x) => Number.isInteger(x) && x >= 0 && x <= 100))
      assert.equal(tier.modes.length, 4)
      assert.ok(
        tier.modes.every(
          (m) =>
            m.front > 0 &&
            m.front >= m.low - 1e-4 &&
            m.front <= m.high + 1e-4 &&
            m.kills >= 0 &&
            m.alive <= (m.samples ?? benchSamples) &&
            (tier.pending || !m.samples) &&
            (m.samples ?? benchSamples) <= benchSamples,
        ),
      )
    }
  }
})
test('四档从推荐载入同号样本，核对随包成绩和对应引擎的前 300 行动值回放', () => {
  for (const [j, key] of ['wolf-aha', 'red-forge', 'ellen-breeze', 'wolf-aha'].entries()) {
    const c = rankedParty(
      lineups.find((v) => v.id === key)!,
      j,
      benchModes[j],
    )
    const t = c.team.map(resolve),
      p = optimize(c, t)
    const a = data.rows.find((v) => v.id === key)!.tiers[j].modes[j]
    const n = a.samples ?? benchSamples
    assert.ok(n > 0 && n <= benchSamples)
    const r = Array.from({ length: n }, (_, i) =>
      run(c, t, p, i, true, false, undefined, undefined, new RoleMeter()),
    )
    // 旧快照保留历史成绩及修正前的回放值。84a9600 后晴歌首次战技不再直接充满。
    const { front, kills, low, high } = a
    let expected = { front, kills, low, high }
    if (data.stamp === before.stamp && battleSchema === before.engine && j === before.tier) {
      assert.deepEqual([key, benchModes[j], n], [before.key, before.stage, before.samples])
      assert.deepEqual(expected, before.record)
      const opening = r[0].events.filter((e) => e.name === '知更鸟·晴歌')
      assert.equal(opening[0].action, '战技')
      assert.equal(opening[0].energy.toFixed(2), '132.22')
      assert.equal(opening.find((e) => e.action === '终结技')?.av.toFixed(2), '45.04')
      expected = before.afterOpeningFix
    }
    const actual = {
      front: r.reduce((s, v) => s + v.damage300, 0) / n,
      kills: r.reduce((s, v) => s + v.combat!.kills, 0) / n,
      low: Math.min(...r.map((v) => v.total)),
      high: Math.max(...r.map((v) => v.total)),
    }
    checkBoardReplay(data.stamp, `team/${key}/${j}/${benchModes[j]}/${n}`, expected, actual)
    assert.equal(actual.front, r.reduce((s, v) => s + v.total, 0) / n)
    assert.ok(r.every((x) => x.combat?.clearAV === null && x.events.every((e) => e.av < 300)))
  }
})
test('头像、光锥和套装逐个登记，不请求第三方图片', () => {
  const list = readFileSync(new URL('../scripts/icons.sha256', import.meta.url), 'utf8')
  const paths = new Set(
    list
      .trim()
      .split(/\r?\n/)
      .map((line) => line.slice(66)),
  )
  const localArt = existsSync(new URL('../public/icons/', import.meta.url))
  const check = (p: string) => {
    assert.ok(paths.has(p), p)
    if (localArt) assert.ok(existsSync(new URL('../public/icons/' + p, import.meta.url)), p)
  }
  for (const { id } of chars) {
    check('character/' + id + '.png')
    check('face/' + id + '.webp')
  }
  for (const { id } of cones) check('cone/' + id + (['23066', '23067'].includes(id) ? '.webp' : '.png'))
  for (const { id } of sets) check('set/' + id + '.png')
})

test('评分靶锁血逐个命中判断，前波、末波其余敌人和后备都能被击杀，普通假想敌不锁血', () => {
  for (const [i, s] of ratingStages.entries()) {
    assert.deepEqual(s.waves, neutralStages[i].waves)
    assert.deepEqual(s.reserves, neutralStages[i].reserves)
    for (const locked of [false, true]) {
      const cfg = buildParty(lineups[0], locked ? s.id : neutralStages[i].id)
      const e = new EncounterState(cfg, cfg.team.map(resolve), 0)
      if (locked) assert.equal(battleLimit(cfg), 300)
      let expectedKills = 0
      let iterations = 0
      while (++iterations < 250) {
        if (e.pendingWave) e.nextWave(iterations)
        const index = e.livingEnemies().at(-1)
        assert.notEqual(index, undefined)
        e.select(index!)
        const last = !e.moreWaves && !e.hasReserve && e.aliveCount === 1
        const cap = e.target.hp
        const hit = e.deal('direct', cap * 3, iterations)
        if (locked && last) {
          const guard = s.calibrated && s.mode === 'as' ? 0.5 : 1
          assert.equal(e.hp, 1)
          assert.equal(hit, cap * 3 * guard)
          assert.equal(e.target.hp, cap)
          assert.equal(e.deal('dot', 10000, iterations), 10000 * guard)
          assert.equal(e.hp, 1)
          assert.equal(e.result().kills, expectedKills)
          assert.equal(e.result().clearAV, null)
          assert.equal(e.foe.killAV, null)
          break
        }
        assert.equal(hit, cap)
        assert.equal(e.hp, 0)
        expectedKills++
        e.foe.killed = true
        if (e.hasReserve) assert.equal(e.admit(index!), true)
        if (last) {
          assert.ok(e.result().clearAV !== null)
          break
        }
      }
      assert.ok(iterations < 250)
      assert.equal(
        expectedKills,
        s.waves.flat().length + (s.reserves?.flat().length ?? 0) - Number(locked),
      )
    }
  }
})
test('仅输出参与百分制，存活与击杀只作旁证', () => {
  const a = {
    front: 123,
    sprint: { clear: 0, flawless: 0, wipe: 0, meanAV: null, zero: 0, bestAV: null },
    low: 78,
    high: 240,
    kills: 6,
    alive: 6,
  }
  const sample = (id: string, m: typeof a) => ({
    id,
    results: benchGrades.map(() => benchModes.map(() => m)),
  })
  const out = scoreTeams([sample('a', a), sample('b', { ...a, kills: 0, alive: 0 })])
  for (const v of out.rows) assert.ok(v.tiers.every((x) => x.score === 85))
})
test('工具中新建队伍沿用五档普通星魂，旧版固定对照仍能按原配置载入', async () => {
  const { gradedPresets, preselected } = await import('../src/engine/choices')
  const live = gradedPresets()
  for (const d of live)
    for (const o of d.options)
      for (const m of o.team) {
        const g = m.relicFit!.grade
        if (g !== '自定义') assert.equal(m.eidolon ?? 0, gradeStars(m.id, g))
      }
  assert.ok(preselected().every((d) => d.options.every((o) => o.team.every((m) => !m.eidolon))))
})
