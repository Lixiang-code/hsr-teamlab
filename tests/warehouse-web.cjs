// 只替换浏览器收到的单关榜。顶配回放使用当前引擎的同号单场，低中高补测用界面夹具。
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
require('tsx/cjs/api').register()
const { lineupById } = require('../src/engine/lineups.ts')
const { resolve } = require('../src/engine/model.ts')
const { prepareParty } = require('../src/engine/teamBench.ts')
const { optimize, run } = require('../src/engine/rotation.ts')

const root = process.env.TEST_URL || 'http://127.0.0.1:8897'
const stage = 'as-3023-4-3'
const snapshot = structuredClone(require('../public/season/' + stage + '.json'))
const id = 'moze-ash'
const warehouse = { moon: true, wall: true, aha: 5 }
const source = snapshot.rows[2].find((r) => r.id === id)
const { roles, choice } = source
const cfg = { ...prepareParty({ ...lineupById.get(id), roles }, '极高')(stage, choice), warehouse }
const units = cfg.team.map(resolve)
const trace = run(cfg, units, optimize(cfg, units), 0)
const { stageScore: score, clearAV: bestAV } = trace.combat
const top = {
  id,
  roles,
  choice,
  warehouse,
  sample: 0,
  score,
  bestAV,
  bestTurn: null,
  candidates: 1,
  damage300: trace.damage300,
  clear: Number(bestAV != null),
  zero: 0,
  flawless: 0,
}
const high = {
  id,
  choice,
  roles: snapshot.rows[1].find((r) => r.id === id).roles,
  candidates: 1,
  sample: 0,
  score: 1499,
  bestAV: null,
  bestTurn: null,
  damage300: 100,
  clear: 0,
  zero: 0,
  flawless: 0,
}
const extras = [0, 1].map((aha) => ({
  choice: { moon: false, wall: false, aha },
  score: 3100 + aha,
  bestAV: 900 - aha,
  bestTurn: null,
  passed: 2,
  runs: 6,
  sample: 4,
}))
const optimistic = {
  ...high,
  samples: 1,
  optimisticSample: 0,
  bestAV: 800,
  score: 3200,
  clear: 1,
  trials: [[3200, null, 800, 1]],
}
snapshot.rows = [[], [{ ...high, optimistic, warehouseExtras: extras }], [top], []]

async function checkProgress(page) {
  const { highBudgetRule } = require('../src/engine/liveBoard.ts')
  const team = require('../public/team-scores.json')
  const revision = 'warehouse-web'
  let extra = 2
  const files = {
    'team-scores.json': team,
    'benchPicks.json': require('../src/engine/benchPicks.json'),
    'seasonPicks.json': {
      ...require('../src/engine/seasonPicks.json'),
      warehouse: { [stage]: { [id]: warehouse } },
    },
    [stage + '.json']: snapshot,
  }
  await page.route('**/api/boards', (r) =>
    r.fulfill({
      json: {
        active: true,
        revision,
        stamp: team.stamp,
        version: team.version,
        budgetRule: highBudgetRule,
        publishedAt: Date.now(),
        state: 'done',
        kind: 'incremental',
        completed: 1992266,
        total: 1992266,
        expected: 1,
        covered: 1,
        round: 0,
        kit: 0,
        errors: 0,
        orderDone: 45203,
        orderTotal: 45203,
        orderWins: 19066,
        tacticDone: 12026,
        tacticTotal: 12026,
        tacticWins: 2458,
        warehouseDone: 7533,
        warehouseTotal: 7533 + extra,
        warehouseStale: 1,
      },
    }),
  )
  await page.route('**/api/boards/' + revision + '/**', (r) =>
    r.fulfill({ json: files[new URL(r.request().url()).pathname.split('/').at(-1)] }),
  )
  await page.goto(root + '/?view=season&stage=' + stage + '&tier=2')
  assert.equal(await page.locator('.live-board > b').innerText(), '已出榜 · 持续探索')
  const trigger = page.getByRole('button', { name: '说明 · 榜单更新进度' })
  await trigger.click()
  const progress = page.getByRole('dialog', { name: '榜单更新进度' })
  const details = page.getByRole('dialog', { name: '榜单更新说明' })
  const show = progress.getByRole('button', { name: '更新说明' })
  assert.deepEqual(
    await progress
      .locator('progress')
      .evaluateAll((bars) => bars.map((b) => [b.getAttribute('aria-label'), b.value, b.max])),
    [
      ['正式仿真已完成', 1992266, 1992266],
      ['队伍档位覆盖', 1, 1],
    ],
  )
  const explore = progress.getByRole('region', { name: '持续探索' })
  assert.doesNotMatch(await explore.innerText(), /待办|剩余|99\.9%/)
  assert.doesNotMatch(
    await explore
      .locator('.bp-study')
      .allInnerTexts()
      .then((a) => a.join('')),
    /%/,
  )
  assert.match(await explore.innerText(), /19,066 项胜出/)
  assert.match(await explore.innerText(), /2,458 项胜出/)
  assert.match(await explore.innerText(), /计划再试 2 项/)
  const latest = files['seasonPicks.json'].findings.items
    .filter((d) => !d.alternative)
    .sort((a, b) => b.at - a.at)[0]
  const link = explore.getByRole('link')
  assert.ok((await link.innerText()).includes(latest.line.name))
  const params = new URL(await link.getAttribute('href'), root).searchParams
  assert.equal(params.get('node'), latest.node)
  assert.equal(params.get('grade'), String(latest.tier))
  assert.deepEqual(params.getAll('dmember'), latest.line.team)
  assert.ok(await progress.evaluate((d) => d.scrollWidth <= d.clientWidth))
  await show.click()
  assert.match(await details.innerText(), /1 项旧基准未能复现/)
  await page.keyboard.press('Escape')
  await details.waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.activeElement?.textContent === '更新说明')
  await show.click()
  await details.getByRole('button', { name: '返回进度' }).click()
  await progress.waitFor()
  await page.keyboard.press('Escape')
  await progress.waitFor({ state: 'hidden' })
  await page.waitForFunction(
    () => document.activeElement?.getAttribute('aria-label') === '说明 · 榜单更新进度',
  )
  extra = 0
  await page.getByRole('button', { name: '刷新榜单' }).click()
  await page.locator('.live-board [aria-label="刷新榜单"]:enabled').waitFor()
  assert.equal(await page.locator('.live-board > b').innerText(), '已出榜 · 持续探索')
  await trigger.click()
  assert.doesNotMatch(await explore.innerText(), /计划再试|待办/)
  await page.keyboard.press('Escape')
  await page.goto(
    root + '/?view=challenge&lineup=' + id + '&tier=2&target=' + stage + '&choice=' + choice,
  )
  await page.locator('.battle-card .board-warehouse').waitFor()
}

async function check(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 930 }, locale: 'zh-CN' })
  const problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.setDefaultTimeout(15000)
  await page.route('**/api/boards', (r) => r.fulfill({ json: { active: false } }))
  await page.route('**/season/' + stage + '.json*', (r) => r.fulfill({ json: snapshot }))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const detail = page.locator('.sb-detail')
  const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('hsr:last:1') || 'null'))
  async function open(tier, optimistic = 0) {
    await page.goto(
      root + '/?view=season&stage=' + stage + '&tier=' + tier + '&optimistic=' + optimistic,
    )
    await page.locator('.sb-row[data-lineup="moze-ash"] .sb-team').click()
    await detail.waitFor()
  }
  const checkWidth = async () => {
    const wide = await page
      .locator('dialog[open],.sb-overview,.sb-warehouse-list,.board-warehouse')
      .evaluateAll((el) => el.filter((x) => x.scrollWidth > x.clientWidth + 2).map((x) => x.className))
    assert.deepEqual(wide, [])
  }
  try {
    await open(1)
    assert.equal(await detail.locator('.sb-warehouse-extras,.board-warehouse').count(), 0)
    await open(1, 1)
    const extras = detail.locator('.sb-warehouse-extras')
    await extras.locator('summary').click()
    assert.match(await extras.innerText(), /阿哈无光锥/)
    assert.match(await extras.innerText(), /阿哈专锥叠影 1/)
    assert.match(await extras.innerText(), /过线 2\/6/)
    await checkWidth()
    await button('带入正式挑战').click()
    await page.locator('.battle-area').waitFor()
    assert.equal((await read()).warehouse, undefined)
    await open(2)
    const guide = detail.locator('.board-warehouse')
    assert.match(await guide.innerText(), /仓库技齐全/)
    assert.match(await guide.innerText(), /阿哈专锥叠影 5/)
    await checkWidth()
    if (width > 760) {
      await button('回放最佳场').click()
      await page.locator('.tactic-replay-modal .timeline').waitFor()
      await page
        .locator('.tactic-replay-modal')
        .getByRole('button', { name: '关闭', exact: true })
        .click()
      assert.equal((await read()).warehouse, undefined)
    }
    await button('查看配装').click()
    await page.locator('.rank-gear .board-warehouse').waitFor()
    await button('使用这套配装').click()
    await page.locator('.battle-card .board-warehouse').waitFor()
    assert.deepEqual((await read()).warehouse, warehouse)
    await button('移除仓库技').click()
    assert.equal((await read()).warehouse, undefined)
    await open(2)
    await button('带入本关挑战').click()
    await page.locator('.battle-card .board-warehouse').waitFor()
    await page.locator('.ch-stage .season-tabs').getByRole('button', { name: '混沌回忆' }).click()
    // 本期混沌也有独立胜出的仓库技，切关后使用该节点的方案。历史关没有榜单方案，必须清空。
    const next = await read()
    const { season, side } = next.encounter.moc
    const target = 'hall-' + season + '-' + side
    assert.deepEqual(next.warehouse, require('../src/engine/seasonPicks.json').warehouse[target][id])
    assert.notDeepEqual(next.warehouse, warehouse)
    await button('历史挑战').click()
    await page.locator('.battle-card .board-warehouse').waitFor({ state: 'hidden' })
    assert.equal((await read()).warehouse, undefined)
    await checkProgress(page)
    assert.deepEqual(problems, [])
    console.log(width, '仓库技补测隔离、预览和换关检查通过')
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
    for (const width of [1360, 390]) await check(browser, width)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
