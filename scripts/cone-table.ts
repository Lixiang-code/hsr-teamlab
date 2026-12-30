// 只处理公开参考队的完整单组结果，绝不把私人 BOX 的试穿结果写入公共评分表。
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { coneScoreKey, packConeScore, type BoxConeTable } from '../src/engine/boxConeScores'
import { character, chars, cones, version } from '../src/engine/model'
import { rolePlans } from '../src/engine/relicPlans'
import { ratingStages } from '../src/engine/stages'
import { benchSeed } from '../src/engine/teamBench'
import { rankCones } from './box-cone-ranking'
import { baseOnlyCone, conePool, referenceTeam, type Batch } from './box-cone-trials'

const conePaths = new Map(cones.map((c) => [c.id, c.path]))
type Options = { complete?: boolean }
const optionKey = (t: { cone: string; rank: number }) => t.cone + '/' + t.rank

function validateReference(batch: Batch) {
  if (batch.n !== 12 || batch.start !== 0 || batch.seed !== benchSeed)
    throw Error('完整评分需使用标准种子和 0 至 23 号样本')
  const subject = batch.team[batch.focus]
  const ref = referenceTeam(subject.id, batch.stage, subject.role)
  if (
    ref.lineup !== batch.lineup ||
    ref.focus !== batch.focus ||
    ref.config.team.some((m, i) => {
      const actual = batch.team[i]
      return (
        m.id !== actual.id ||
        (m.eidolon ?? 0) !== actual.eidolon ||
        !!m.exRank !== actual.exRank ||
        m.cone !== actual.cone ||
        m.rank !== actual.rank ||
        (m.relicRole ?? 'main') !== actual.role
      )
    })
  )
    throw Error('参考队与当前中档配置不符')
}

function packGroup(batch: Batch, complete: boolean): BoxConeTable['groups'][string] {
  const { lineup, team, focus, tests, seed, start, n } = batch
  const member = team[focus]
  if (
    typeof lineup !== 'string' ||
    !lineup ||
    !Number.isSafeInteger(seed) ||
    !Number.isSafeInteger(start) ||
    start < 0 ||
    batch.rule !== 'damage' ||
    !ratingStages.some((s) => s.id === batch.stage) ||
    team.length !== 4 ||
    !member ||
    !rolePlans[member.id]?.some((r) => r.key === member.role) ||
    batch.blocked.length
  )
    throw Error('只能收录公开参考队的评分靶成绩，需明确角色定位并解除光锥占用')
  if (batch.version !== version) throw Error('光锥试验与当前引擎版本不符')
  const dan = member.id === '1414'
  const path = character(member.id).path
  const played = new Map(tests.map((t) => [optionKey(t), t]))
  if (complete) {
    validateReference(batch)
    const expected = conePool(member.id)
    if (played.size !== expected.length || expected.some((t) => !played.has(optionKey(t))))
      throw Error('参考组光锥或叠影未覆盖当前图鉴')
  }
  const ranked = rankCones(batch)
  if (!ranked.options.some((o) => o.current)) throw Error('缺少原配光锥对照')
  const options = ranked.options.map((o) => {
    const conePath = conePaths.get(o.cone)
    const baseOnly = baseOnlyCone(member.id, o.cone)
    if (
      !conePath ||
      (conePath !== path && !baseOnly) ||
      !Number.isInteger(o.rank) ||
      o.rank < 1 ||
      o.rank > 5
    )
      throw Error('无效的命途或光锥叠影 ' + optionKey(o))
    const { atk, shield } = played.get(optionKey(o))!
    if (dan && (complete || atk !== undefined || shield !== undefined)) {
      if (![atk, shield].every((v) => Number.isSafeInteger(v) && (v ?? 0) > 0))
        throw Error('丹恒·腾荒缺少战前攻击或战技盾量 ' + optionKey(o))
      return packConeScore({ ...o, baseOnly, atk, shield })
    }
    return packConeScore({ ...o, baseOnly })
  })
  return [lineup, seed, start, 2 * n, ranked.anchor, options]
}

function collector({ complete = false }: Options) {
  const groups: BoxConeTable['groups'] = {}
  return {
    add(batch: Batch) {
      const member = batch.team[batch.focus]
      const key = coneScoreKey(member?.id, member?.role, batch.stage)
      if (Object.hasOwn(groups, key)) throw Error('重复的参考组 ' + key)
      groups[key] = packGroup(batch, complete)
    },
    finish(): BoxConeTable {
      if (!Object.keys(groups).length) throw Error('空评分表')
      if (complete)
        for (const { id } of chars)
          for (const role of rolePlans[id])
            for (const stage of ratingStages) {
              const key = coneScoreKey(id, role.key, stage.id)
              if (!Object.hasOwn(groups, key)) throw Error('缺少参考组 ' + key)
            }
      return {
        schema: 1,
        version,
        complete,
        groups: Object.fromEntries(
          Object.keys(groups)
            .sort()
            .map((key) => [key, groups[key]]),
        ),
      }
    },
  }
}

export function buildConeTable(batches: Iterable<Batch>, options: Options = {}) {
  const table = collector(options)
  for (const b of batches) table.add(b)
  return table.finish()
}

export async function readConeTableFiles(paths: string[], options: Options = {}) {
  if (!paths.length)
    throw Error('用法：node --import tsx scripts/cone-table.ts [--complete] <公开试验.jsonl ... 或 ->')
  const table = collector(options)
  for (const path of paths) {
    const input = path === '-' ? process.stdin : createReadStream(path)
    let index = 0
    for await (const row of createInterface({ input, crlfDelay: Infinity })) {
      index++
      if (!row.trim()) continue
      try {
        table.add(JSON.parse(row))
      } catch (error) {
        throw Error(path + ' 第 ' + index + ' 行 · ' + (error as Error).message)
      }
    }
  }
  return table.finish()
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { complete: { type: 'boolean' } },
  })
  readConeTableFiles(positionals, values)
    .then((table) => console.log(JSON.stringify(table)))
    .catch((error) => {
      console.error(error.message)
      process.exitCode = 1
    })
}
