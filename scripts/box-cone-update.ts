// 只维护个人 BOX 的公开样本和静态表，独立于实时榜单。
import {
  createReadStream,
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  renameSync,
  unlinkSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync, gunzipSync } from 'node:zlib'
import { parseArgs, isDeepStrictEqual } from 'node:util'
import { createInterface } from 'node:readline'
import { character } from '../src/engine/model'
import { boxPaths } from '../src/engine/personalBox'
import { coneScoreKey } from '../src/engine/boxConeScores'
import { buildConeTable } from './cone-table'
import { claim } from './boardLock'
import {
  computePatch,
  currentRows,
  locations,
  missingJob,
  samples,
  scoreBatch,
  scoringGroup,
  verifyPatch,
  type Group,
  type RowCache,
  type Patch,
  type PatchJob,
} from './box-cone-cache'
const root = 'scripts/data/box-cones'
const output = 'public/box-cone-scores.json'
const cacheName = (dir: string, path: string) => join(dir, path + '.json.gz')

function atomic(file: string, value: string | Buffer) {
  mkdirSync(resolve(file, '..'), { recursive: true })
  const temp = file + '.' + process.pid + '.tmp'
  writeFileSync(temp, value)
  renameSync(temp, file)
}
function shard(file: string): RowCache {
  if (!existsSync(file)) return {}
  const v = JSON.parse(gunzipSync(readFileSync(file)).toString('utf8'))
  if (v.schema !== 1 || !v.groups) throw Error('原始数据格式不支持 ' + file)
  return v.groups
}
export function readCache(dir: string) {
  const store: RowCache = {}
  for (const path of boxPaths) Object.assign(store, shard(cacheName(dir, path)))
  return store
}
export function writeCache(dir: string, store: RowCache) {
  const parts = new Map(boxPaths.map((path) => [String(path), {} as RowCache]))
  for (const key of Object.keys(store).sort()) {
    const path = character(key.split('/')[0]).path
    parts.get(path)![key] = Object.fromEntries(
      Object.entries(store[key]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    )
  }
  for (const [path, groups] of parts) {
    const file = cacheName(dir, path)
    if (!isDeepStrictEqual(shard(file), groups))
      atomic(file, gzipSync(JSON.stringify({ schema: 1, groups }), { level: 7 }))
  }
}
const scan = (dir: string, pending: boolean) => {
  const old = readCache(dir),
    groups = new Map<string, Group>(),
    store: RowCache = {},
    jobs: PatchJob[] = []
  let count = 0
  for (const loc of locations()) {
    const g = scoringGroup(loc)
    groups.set(g.key, g)
    const partial = join(dir, '.running', g.key + '.json')
    const checkpoint =
      pending && existsSync(partial) ? JSON.parse(readFileSync(partial, 'utf8')) : undefined
    const saved = (store[g.key] = currentRows(g, old[g.key], checkpoint))
    count += g.stamps.size
    const job = missingJob(g, saved)
    if (job) jobs.push(job)
  }
  return { store, groups, jobs, count }
}
function compile(ctx: ReturnType<typeof scan>) {
  function* batches() {
    for (const g of ctx.groups.values()) yield scoreBatch(g, ctx.store[g.key])
  }
  return JSON.stringify(buildConeTable(batches(), { complete: true })) + '\n'
}
async function main() {
  const { values: v } = parseArgs({
    options: {
      plan: { type: 'boolean' },
      check: { type: 'boolean' },
      jobs: { type: 'string' },
      merge: { type: 'string', multiple: true },
      limit: { type: 'string' },
      data: { type: 'string', default: root },
      output: { type: 'string' },
    },
  })
  if ([v.plan, v.check, v.jobs, v.merge, v.limit].filter((x) => x != null).length > 1)
    throw Error('请选择一种运行方式')
  const limit = v.limit === undefined ? Infinity : Number(v.limit)
  if (v.limit !== undefined && (!Number.isSafeInteger(limit) || limit <= 0))
    throw Error('每次至少完成一组')
  const dir = resolve(v.data),
    file = resolve(v.output ?? (v.data === root ? output : join(v.data, 'box-cone-scores.json')))
  const writing = !(v.check || v.plan || v.jobs)
  if (writing) mkdirSync(dir, { recursive: true })
  const release = writing ? claim(dir, 'score.lock') : undefined
  try {
    const ctx = scan(dir, !v.check)
    const missing = ctx.jobs.reduce((s, j) => s + j.only.length, 0)
    const total = {
      groups: ctx.groups.size,
      panels: ctx.count,
      pendingGroups: ctx.jobs.length,
      pendingPanels: missing,
      battles: missing * samples,
    }
    if (v.plan || v.jobs) {
      if (v.jobs) atomic(v.jobs, JSON.stringify(ctx.jobs) + '\n')
      const needsPublish = !!missing || !existsSync(file) || readFileSync(file, 'utf8') !== compile(ctx)
      console.log(JSON.stringify({ ...total, needsPublish }))
      return
    }
    if (v.check) {
      if (missing) throw Error('缺少光锥评分 ' + JSON.stringify(total))
      if (!existsSync(file) || readFileSync(file, 'utf8') !== compile(ctx))
        throw Error('静态评分与样本不一致')
      console.log(JSON.stringify(total))
      return
    }
    let completed = 0
    function apply(p: Patch) {
      const key = coneScoreKey(p.id, p.role, p.stage)
      const group = ctx.groups.get(key)
      if (!group) throw Error('未知评分组 ' + key)
      verifyPatch(group, p)
      const saved = ctx.store[key]
      let added = 0
      for (const [panel, result] of Object.entries(p.data)) {
        if (saved[panel]) {
          if (!isDeepStrictEqual(saved[panel], result))
            throw Error('同一候选收到不一致的样本 ' + key + ' ' + panel)
        } else {
          saved[panel] = result
          added++
        }
      }
      if (added) {
        atomic(join(dir, '.running', key + '.json'), JSON.stringify(saved))
        completed += added
        if (!v.merge) console.error(key, '已补测', completed, '/', missing)
      }
    }
    if (v.merge) {
      for (const input of v.merge) {
        const lines = createInterface({ input: createReadStream(input), crlfDelay: Infinity })
        for await (const line of lines) if (line.trim()) apply(JSON.parse(line))
      }
    } else {
      for (const job of ctx.jobs.slice(0, limit)) apply(computePatch(job))
    }
    if (completed === missing) {
      const text = compile(ctx)
      writeCache(dir, ctx.store)
      if (!existsSync(file) || readFileSync(file, 'utf8') !== text) atomic(file, text)
      for (const key of ctx.groups.keys()) {
        const path = join(dir, '.running', key + '.json')
        if (existsSync(path)) unlinkSync(path)
      }
    }
    console.log(
      JSON.stringify({
        ...total,
        added: completed,
        remaining: missing - completed,
        complete: missing === completed,
      }),
    )
  } finally {
    release?.()
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  main().catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
