import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  compareSources,
  guideSources,
  makeQueue,
  type Input,
  type Source,
} from '../src/engine/boxGuide'
import { createBox, setHero, setConeCount } from '../src/engine/personalBox'
import { matchBoxLoadout } from '../src/engine/boxMatch'
import { configSchema } from '../src/engine/model'
import { seasonChoices, seasonTargets } from '../src/engine/seasonTargets'
import { lineupById } from '../src/engine/lineups'
import { guideSpace } from '../src/ui/boxGuideCache'
import { studyBlock } from '../src/engine/studyBudget'

const nodes = seasonTargets.filter((t) => t.mode === 'as')
const roster = ['wolf-aha', 'cast-mem', 'luna-shield'].map((id) => lineupById.get(id)!)
let box = createBox(false)
for (const { team } of roster) for (const id of team) box = setHero(box, id, 2, true)
box = setConeCount(box, '23015', 1, 1)
const scores = JSON.parse(readFileSync('public/box-cone-scores.json', 'utf8'))
const lists = nodes.map((t) =>
  guideSources(box, t, JSON.parse(readFileSync('public/season/' + t.id + '.json', 'utf8'))),
)
const input: Input = { box, scores, grade: '中', depth: 'quick', lists, known: {} }

test('榜单拟合限定全员持有，三路快算首批即可拼队，装备符合实际库存', () => {
  const bare = setHero(box, '1506', null)
  assert(guideSources(bare, nodes[0]).every((t) => !t.line.team.includes('1506')))
  const picks = makeQueue(input).flat()
  assert(picks.length <= 24 && picks.length >= 3)
  const first = picks.slice(0, 3)
  assert.deepEqual(
    first.map((t) => t.stage),
    nodes.map((n) => n.id),
  )
  const members = first.flatMap((t) => t.config.team).map((m) => ({ ...m, eidolon: m.eidolon ?? 0 }))
  assert(matchBoxLoadout(box, members).exact)
  assert(!members.some((m) => m.relicFit?.grade !== '中'))
  assert(lists.every((list) => list.some((s) => s.reference)))
  for (const t of picks) {
    assert(configSchema.safeParse(t.config).success)
    assert(!t.config.warehouse)
    assert.equal(t.config.strategy, 'auto')
  }
})

test('快速、深入、全量依次覆盖，整套任务去重并遍历正式增益，指定试装只跑一支', () => {
  const keys = new Set<string>()
  for (const depth of ['quick', 'deep', 'full'] as const) {
    const rows = makeQueue({ ...input, depth }).flat()
    const current = new Set(rows.map((x) => x.key))
    assert.equal(current.size, rows.length)
    for (const k of keys) assert(current.has(k))
    for (const k of current) keys.add(k)
    if (depth === 'full') {
      for (const list of lists)
        for (const s of list) {
          const choices = new Set(
            rows
              .filter((t) => t.line === s.line.id && t.stage === s.target.id)
              .map((t) => t.config.encounter?.challengeChoice),
          )
          assert.deepEqual(choices, new Set(seasonChoices(s.target, s.line)))
        }
    }
  }
  assert.equal(
    makeQueue({ ...input, depth: 'deep', solo: true, lists: [[lists[0][0]]] }).flat().length,
    1,
  )
})

test('即使榜单前排都是同一套四人，也为互不重叠的队伍保留快速实测位置', () => {
  const blocked = nodes.map((target) =>
    Array.from({ length: 10 }, (_, i): Source => ({ line: { ...roster[0], id: 'alias' + i }, target })),
  )
  blocked[1].push({ line: roster[1], target: nodes[1] })
  blocked[2].push({ line: roster[2], target: nodes[2] })
  const picks = makeQueue({ ...input, lists: blocked }).flat()
  assert.deepEqual(
    picks.slice(0, 3).map((t) => t.config.team.map((m) => m.id)),
    roster.map((l) => l.team),
  )
})

test('四种玩法都使用真实关卡，补号结果等于同配装一次跑完，BOX 和遗器变更隔离缓存', async () => {
  for (const mode of ['moc', 'pf', 'as', 'king']) {
    const target = seasonTargets.find((t) => t.mode === mode)!
    const config = makeQueue({ ...input, lists: [[{ line: roster[0], target }]] })[0][0].config
    const run = (start: number, count: number) =>
      studyBlock({ config, focus: 0, start, count, until: Infinity, collectOutfit: true }).rows
    assert.deepEqual(run(0, 2).concat(run(2, 1)), run(0, 3))
    if (mode === 'moc') assert(config.encounter?.moc)
    else assert.equal(config.encounter?.challenge, target.id)
  }
  const a = await guideSpace(box, '中')
  assert.notEqual(a, await guideSpace(box, '高'))
  assert.notEqual(a, await guideSpace(setHero(box, '1506', 1), '中'))
  assert.notEqual(a, await guideSpace(setConeCount(box, '23015', 1, 0), '中'))
  assert.equal(a, await guideSpace(structuredClone(box), '中'))
})

test('快算先选星魂和奇缘够用的参考，再为每路留不同主力组成的替代整套', () => {
  const ref = (gap: number, score: number) => ({
    ...lists[0][0],
    reference: { gap, score, bestAV: 4000 - score, sample: 0, bestTurn: null, tier: 0, damage300: 1 },
  })
  const sorted = [ref(150, 4000), ref(32, 3950), ref(24, 3230), ref(1, 3500)].sort(compareSources)
  assert.deepEqual(
    sorted.map((s) => s.reference.gap),
    [1, 24, 32, 150],
  )
  const lanes = nodes.map((target) => roster.map((line) => ({ target, line })))
  const picks = makeQueue({ ...input, lists: lanes })[0]
  for (let i = 0; i < 3; i++) {
    const row = picks.slice(i * 3, i * 3 + 3)
    const members = row.flatMap((t) => t.config.team).map((m) => ({ ...m, eidolon: m.eidolon ?? 0 }))
    assert(matchBoxLoadout(box, members).exact)
    assert.equal(
      new Set(picks.filter((r) => r.stage === nodes[i].id).map((r) => r.config.team[0].id)).size,
      3,
    )
  }
})
