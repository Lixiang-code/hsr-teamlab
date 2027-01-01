const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
require('tsx/cjs/api').register()
const { builtInLineups } = require('../src/engine/lineups.ts')
const { orderToken } = require('../src/engine/boardOrderGear.ts')
const { teamOutfits } = require('../src/engine/benchKits.ts')
const { version, resolve } = require('../src/engine/model.ts')
const { benchGrades, benchModes, benchSamples, buildParty } = require('../src/engine/teamBench.ts')
const { seasonTargets } = require('../src/engine/seasonTargets.ts')
const { highBudgetRule } = require('../src/engine/liveBoard.ts')
const board = require('../public/team-scores.json')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const line = builtInLineups.find((l) => l.id === 'wolf-aha')
const ids = builtInLineups.map((l) => l.id)
const tier = 1
const grade = benchGrades[tier]
const stage = seasonTargets.find((t) => t.mode === 'moc').id
const baseCount = teamOutfits(line, grade).length

// 同一附加下标在两个批次里指向不同配速，检查详情、装配及载入始终使用打开时的版本。
function snapshot(n) {
  const stamp = String(n).padStart(12, '0')
  const roles = { $order: orderToken('1503', n === 1 ? -3.3 : -2.1) }
  const orders = [{ id: line.id, grade, roles }]
  const expected = buildParty({ ...line, roles }, benchModes[0], grade)
  const row = structuredClone(board.rows.find((r) => r.id === line.id) ?? board.rows[0])
  row.id = line.id
  for (const t of row.tiers) delete t.variants
  const current = row.tiers[tier]
  current.candidates = baseCount + 1
  current.modes[0].front = 123456789
  const selected = benchGrades.map(() => Array(10).fill(0))
  selected[tier][0] = baseCount + Number(n === 3)
  // 在本期与常规共用这个下标，其他目标没有该套试装成绩。
  const targets = benchGrades.map((_, i) =>
    ids.map((id) => [i === tier && id === line.id ? baseCount : 0, null]),
  )
  const scores = benchGrades.map(() => [])
  scores[tier][0] = Array(12).fill(123)
  scores[tier][baseCount] = Array(12).fill(null)
  scores[tier][baseCount][0] = current.modes[0].front
  const rows = benchGrades.map(() => [])
  rows[tier].push({
    id: line.id,
    roles,
    candidates: 2,
    samples: 1,
    sample: 0,
    clear: 1,
    zero: 1,
    flawless: 1,
    score: null,
    bestTurn: 0,
    bestAV: 123,
    damage300: 123456789,
    trials: [[null, 0, 123, 1]],
  })
  return {
    expected,
    manifest: {
      active: true,
      version,
      stamp,
      revision: 'order-' + n,
      budgetRule: highBudgetRule,
      state: n === 1 ? 'done' : 'running',
      kind: 'incremental',
      publishedAt: Date.now(),
      expected: 1,
      covered: 1,
      completed: n,
      total: n === 1 ? 1 : 10,
      round: 0,
      kit: 0,
      orderTotal: 4,
      orderDone: 3,
      orderWins: 1,
      errors: 0,
    },
    files: {
      'team-scores.json': { ...board, version, stamp, rows: [row] },
      'benchPicks.json': { version, stamp, builds: 1, picks: { [line.id]: selected } },
      'seasonPicks.json': { ids, orders, stamps: { [stage]: stamp }, targets: { [stage]: targets } },
      'outfit-scores.json': { stamp, scores: { [line.id]: scores } },
      ['season/' + stage + '.json']: {
        version,
        stamp,
        id: stage,
        samples: benchSamples,
        runs: 1,
        rows,
      },
    },
  }
}

async function check(browser, width) {
  const p = await browser.newPage({ viewport: { width, height: 920 }, locale: 'zh-CN' })
  const batches = [null, snapshot(1), snapshot(2), snapshot(3)]
  let current = 1
  const errors = []
  p.on('worker', (w) => errors.push(w.url()))
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (r.method() === 'POST' || r.url().includes('/api/analyze')) errors.push(r.url())
  })
  await p.route(
    (u) => u.pathname.startsWith('/api/boards'),
    (route) => {
      const path = new URL(route.request().url()).pathname
      if (path === '/api/boards') return route.fulfill({ json: batches[current].manifest })
      const [, n, file] = path.match(/^\/api\/boards\/order-(\d+)\/(.+)$/)
      const data = batches[n].files[file]
      if (!data) return route.fulfill({ status: 404, json: {} })
      return route.fulfill({ json: data })
    },
  )
  await p.addInitScript(() => {
    const begin = window.setInterval.bind(window)
    window.setInterval = (fn, ms, ...args) => {
      if (ms === 180000) window.tickBoards = fn
      return begin(fn, ms, ...args)
    }
  })
  const button = (name) => p.getByRole('button', { name, exact: true })
  const preview = p.locator('dialog.rank-gear-view[open]')
  const checkPreview = async (batch) => {
    await preview.locator('.board-order-detail button').click()
    const panel = preview.locator('.gp-preview[data-member="1503"]')
    const spd = Number(await panel.locator('.gp-stats [data-stat=spd] dd').getAttribute('title'))
    assert.equal(spd, resolve(batches[batch].expected.team[3]).spd)
    assert.ok(await preview.locator('.board-order-detail > span').count(), '调速应伴随其他属性的换算')
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2))
  }
  try {
    await p.goto(root + '/?view=rank&tier=1&mode=0')
    const tag = p.locator('.rk-list .board-order[data-order-member="1503"]').first()
    assert.match(await tag.innerText(), /真珠 -3\.3 速/)
    assert.equal(await p.locator('.live-board > b').innerText(), '已出榜 · 持续探索')
    await button('说明 · 榜单更新进度').click()
    const explore = p.getByRole('region', { name: '持续探索' })
    assert.match(await explore.innerText(), /计划再试 1 项/)
    assert.equal(await explore.getByRole('link').count(), 0)
    await p.keyboard.press('Escape')
    await p.locator('.rk-list .rk-identity').first().click()
    await p.locator('dialog .bf > button').click()
    const winner = p.locator('.bf-rows [data-kit="' + baseCount + '"]')
    await winner.waitFor()
    assert.ok(await winner.locator('.board-order').count())
    await p.getByLabel('配装对比环境').selectOption('1')
    assert.equal(await winner.count(), 0, '另一个目标不能将空列算成 0 伤')
    await p.getByLabel('配装对比环境').selectOption('0')
    await button('查看配装').click()
    await checkPreview(1)
    current = 2
    await p.evaluate(() => window.tickBoards())
    await p.waitForFunction(() => document.querySelector('.live-board progress')?.value === 2)
    await checkPreview(1)
    await button('使用这套配装').click()
    if (await button('直接替换').count()) await button('直接替换').click()
    await p.locator('.four-cards').waitFor()
    const team = await p.evaluate(() => JSON.parse(localStorage.getItem('hsr:last:1')).team)
    assert.deepEqual(team, JSON.parse(JSON.stringify(batches[1].expected.team)))
    await p.goto(root + '/?view=season&tier=1&stage=' + stage)
    const season = p.locator('.sb-row[data-lineup="wolf-aha"]')
    assert.match(await season.locator('.board-order').innerText(), /真珠 -2\.1 速/)
    await season.locator('.sb-team').click()
    await button('查看配装').click()
    await checkPreview(2)
    await button('返回成绩').click()
    await p.keyboard.press('Escape')
    current = 3
    await button('刷新榜单').click()
    await p.locator('.live-board [role=status]').waitFor()
    assert.equal(
      await p.locator('.live-board progress').evaluate((e) => e.value),
      2,
      '越界批次不得接管',
    )
    assert.deepEqual(errors, [])
    console.log(width, '榜单调速胜出、跨批次冻结与载入、无关列隐藏、攻略配装、损坏下标保护通过')
  } finally {
    await p.close()
  }
}

;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (const width of (process.env.W || '1360,390').split(',').map(Number))
      await check(browser, width)
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
