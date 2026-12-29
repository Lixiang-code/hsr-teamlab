// 0.29 的通用靶已校准。仅当旧装备面板完全匹配才复用逐场记录。
// 此脚本要求旧版按当时的原始顺序生成的逐套队员指纹。
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { version } from '../src/engine/model'
import { benchGrades, benchSamples, buildParty } from '../src/engine/teamBench'
import { loadLog, rollSchema, specs, storeLog, type Log } from './boardRound'

const [source, destination, fingerprints] = process.argv.slice(2)
assert.equal(version, '0.30.0')
assert.equal(rollSchema, 'board-1-0.30.0', '本迁移只适用于旧战斗规则。新规则请使用空目录全量计算。')
assert.ok(source && destination && fingerprints)
const status = JSON.parse(readFileSync(join(source, 'status.json'), 'utf8'))
assert.equal(status.state, 'done')
assert.equal(status.schema, 'board-1-0.29.0')
const hashes = JSON.parse(readFileSync(fingerprints, 'utf8')) as Record<string, string[]>
mkdirSync(destination, { recursive: true })
assert.equal(readdirSync(destination).length, 0)
let reused = 0,
  generated = 0,
  rebuild = 0
for (const s of specs()) {
  const old = loadLog(source, s)
  const previous = hashes[s.line.id + '-' + s.g] ?? []
  const match = s.options.map((roles) => {
    const party = buildParty({ ...s.line, roles }, undefined, benchGrades[s.g])
    // 旧引擎只记录了一份菇菇易伤。相同面板也必须复算。
    if (party.team.filter((m) => m.cone === '21064').length > 1) return -1
    const team = party.team
    const hash = createHash('sha256').update(JSON.stringify(team)).digest('hex')
    return previous.indexOf(hash)
  })
  const log: Log = { id: s.line.id, tier: s.g, core: [], ready: {}, nodes: {} }
  for (const [k, index] of match.entries()) {
    if (index < 0) {
      generated++
      continue
    }
    const data = old.core[index]
    assert.equal(data?.length, benchSamples)
    log.core[k] = data
    reused++
  }
  if (previous.length === match.length && match.every((value, i) => value === i)) {
    log.nodes = old.nodes
  } else {
    rebuild++
    // 新候选可能改变首选增益，保留每套原增益的前两场重新竞争。
    for (const [id, node] of Object.entries(old.nodes)) {
      if (!node.complete && node.sets.length)
        log.nodes[id] = { sets: match.map((i) => node.sets[i]?.slice(0, 2) ?? []), extras: [] }
    }
  }
  storeLog(destination, log)
}
writeFileSync(
  join(destination, 'control.json'),
  JSON.stringify({
    kind: 'full',
    selector: {},
    schema: rollSchema,
    startedAt: Date.now(),
    jobId: randomUUID(),
  }),
)
console.log({ reused, generated, rebuild })
