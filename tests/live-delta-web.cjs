// 每个场景使用独立浏览器上下文。所有动态快照和补丁都在内存里生成，不向服务写数据。
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { chromium } = require('playwright-core')
require('tsx/cjs/api').register()
const { diffBoard } = require('../src/engine/boardPatch.ts')
const { builtInLineups } = require('../src/engine/lineups.ts')
const { highBudgetRule } = require('../src/engine/liveBoard.ts')
const { version } = require('../src/engine/model.ts')
const { benchGrades, benchSamples, pressureStages } = require('../src/engine/teamBench.ts')

const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const team = 'team-scores.json'
const bench = 'benchPicks.json'
const picks = 'seasonPicks.json'
const fits = 'outfit-scores.json'
const [upper, lower] = pressureStages
const stageFile = (id) => 'season/' + id + '.json'
const stage = stageFile(upper)
const sha = (text) => createHash('sha256').update(text).digest('hex')
const tag = (n) => String(n).padStart(12, '0')
const id = 'wolf-aha'

function fixture() {
  const board = require('../public/team-scores.json')
  const ids = builtInLineups.map((l) => l.id)
  const row = structuredClone(board.rows.find((r) => r.id === id))
  for (const t of row.tiers) delete t.variants
  const index = { ids, stamps: {}, targets: {} }
  const common = { version, stamp: tag(1) }
  const data = {
    [team]: { ...board, ...common, rows: [row] },
    [bench]: { ...common, builds: 1, picks: { [id]: benchGrades.map(() => Array(10).fill(0)) } },
    [fits]: { ...common, scores: { [id]: benchGrades.map(() => [Array(12).fill(null)]) } },
    [picks]: index,
  }
  for (const node of [upper, lower]) {
    index.targets[node] = benchGrades.map(() => ids.map(() => [0, null]))
    index.stamps[node] = tag(101)
    const rows = benchGrades.map(() => [])
    rows[1].push({
      id,
      roles: {},
      sample: 0,
      samples: 1,
      candidates: 1,
      score: null,
      bestAV: 94.5,
      bestTurn: 0,
      damage300: 100000000,
      zero: 1,
      clear: 1,
      flawless: 1,
    })
    data[stageFile(node)] = { version, id: node, stamp: tag(101), samples: benchSamples, runs: 1, rows }
  }
  return data
}

// 新旧清单的 stamp 与文件内容签名各自独立。进度批次可以没有任何文件变化。
function publish(prev, change) {
  const n = (prev?.manifest.completed ?? 0) + 1
  const revision = 'browser-delta-' + n
  const data = prev ? structuredClone(prev.data) : fixture()
  if (change === team || !prev) {
    Object.assign(data[team].rows[0].tiers[1].modes[0].sprint, { bestAV: 152.5 - n, meanAV: 152.5 - n })
    for (const file of [team, bench, fits]) data[file].stamp = tag(n)
  } else if (change) {
    const node = data[stageFile(change)]
    node.stamp = data[picks].stamps[change] = tag(100 + n)
    node.rows[1][0].bestAV = 95.5 - n
  }
  const files = {},
    changes = {},
    bodies = {}
  for (const [key, value] of Object.entries(data)) {
    bodies[key] = JSON.stringify(value) + '\n'
    files[key] = sha(bodies[key])
    const old = prev?.manifest.transfer.files[key]
    if (old && old !== files[key]) {
      const delta = JSON.stringify(diffBoard(prev.data[key], value))
      bodies['delta/' + key] = delta
      changes[key] = [old, files[key], sha(delta)]
    }
  }
  const history = [...(prev?.manifest.transfer.history ?? [])]
  if (prev) history.unshift({ revision, changes })
  const manifest = {
    active: true,
    version,
    budgetRule: highBudgetRule,
    revision,
    stamp: data[team].stamp,
    publishedAt: Date.now(),
    state: 'running',
    kind: 'incremental',
    completed: n,
    total: 100,
    covered: 1,
    expected: 1,
    round: 0,
    kit: 0,
    errors: 0,
    fileSet: sha(JSON.stringify(files)),
    transfer: { v: 1, files, history: history.slice(0, 5) },
  }
  return { manifest, data, bodies }
}

async function check(browser, guide) {
  const page = await browser.newPage({ locale: 'zh-CN' })
  page.setDefaultTimeout(12000)
  const errors = [],
    requests = [],
    bodies = new Map(),
    broken = new Set()
  let current,
    brief = 0
  function next(change) {
    current = publish(current, change)
    bodies.set(current.manifest.revision, current.bodies)
  }
  function downloaded(...expected) {
    assert.deepEqual(requests.splice(0).sort(), expected.sort())
  }
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route(
    (u) => u.pathname.startsWith('/api/boards'),
    async (route) => {
      const path = new URL(route.request().url()).pathname
      if (path === '/api/boards') {
        const json = { ...current.manifest }
        if (route.request().headers()['x-board-files'] === json.fileSet) {
          delete json.transfer
          brief++
        }
        return route.fulfill({ json })
      }
      const [, revision, key] = path.match(/^\/api\/boards\/([^/]+)\/(.+)$/)
      requests.push(key)
      const body = bodies.get(revision)?.[key]
      if (!body) {
        errors.push(path)
        return route.fulfill({ status: 404 })
      }
      // 合法 JSON 但内容与 SHA 不符。只有当前资源应该回退到完整下载。
      return route.fulfill({
        contentType: 'application/json',
        body: broken.has(key) ? ' ' + body : body,
      })
    },
  )
  const complete = () =>
    page.waitForFunction(
      (value) =>
        document.querySelector('.live-board progress')?.value === value &&
        !document.querySelector('.live-board button[disabled]'),
      current.manifest.completed,
    )
  async function score(av) {
    if (guide) {
      await page.locator('.sb-coverage[data-stamp="' + current.data[stage].stamp + '"]').waitFor()
      assert.ok((await page.locator('.sb-row .sb-score').first().innerText()).includes(String(av)))
    } else
      await page
        .locator('.rk-list .rk-time[data-av="' + av + '"]')
        .first()
        .waitFor()
  }
  async function refresh(fail = false) {
    const manifest = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/boards')
    await page.getByRole('button', { name: '刷新榜单' }).click()
    await manifest
    if (fail) await page.locator('.live-board [role=status]').waitFor()
    else await complete()
  }
  try {
    next()
    await page.goto(
      root + (guide ? '/?view=season&tier=1&stage=' + upper : '/?view=rank&kind=sprint&mode=0&tier=1'),
    )
    await complete()
    await score(guide ? 94.5 : 151.5)
    downloaded(bench, picks, guide ? stage : team)
    await refresh()
    downloaded()
    next() // 只有进度变化
    await refresh()
    downloaded()
    assert.equal(brief, 2, '同版和仅进度更新都应复用资源索引')
    if (guide) {
      next(lower)
      await refresh()
      await score(94.5)
      downloaded('delta/' + picks)
      next(upper)
      await refresh()
      await score(91.5)
      downloaded('delta/' + picks, 'delta/' + stage)
      next(upper)
      broken.add('delta/' + stage)
      await refresh()
      await score(90.5)
      downloaded('delta/' + picks, 'delta/' + stage, stage)
      next(upper)
      broken.add(stage)
      await refresh()
      const alert = page.locator('.sb-error[role=alert]')
      await alert.waitFor()
      assert.equal(await page.locator('.sb-coverage').getAttribute('data-stamp'), tag(105))
      broken.clear()
      await alert.getByRole('button', { name: '重试' }).click()
      await score(89.5)
      assert.ok(!requests.includes(team))
    } else {
      next(team)
      await refresh()
      await score(149.5)
      downloaded('delta/' + bench, 'delta/' + team)
      next(team)
      next(team) // 跨过一次发布，按顺序衔接两次变化
      await refresh()
      await score(147.5)
      downloaded('delta/' + bench, 'delta/' + team, 'delta/' + bench, 'delta/' + team)
      next(team)
      broken.add('delta/' + team)
      await refresh()
      await score(146.5)
      downloaded('delta/' + bench, 'delta/' + team, team)
      next(team)
      broken.add(team)
      await refresh(true)
      await score(146.5)
      assert.equal(await page.locator('.live-board progress').getAttribute('value'), '6')
      assert.ok(requests.includes(team))
      broken.clear()
      await refresh()
      await score(145.5)
    }
    assert.deepEqual(errors, [])
    console.log(guide ? '本期攻略按节点更新与回退通过' : '常规榜同版、进度、跨版、校验失败与恢复通过')
  } finally {
    await page.close()
  }
}
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    await check(browser, false)
    await check(browser, true)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
