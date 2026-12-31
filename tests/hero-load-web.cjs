// 延迟返回动态清单，确保首次点击不再同时拉取随包榜。重复打开直接用已验证的数据。
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { chromium } = require('playwright-core')
const { join } = require('node:path')
require('tsx/cjs/api').register()
const { bucket, rankPage } = require('../src/engine/boardViews.ts')
const { originalId } = require('../src/engine/boardVariants.ts')
const { budgetRule } = require('../src/engine/liveBoard.ts')
const { seasonTargets } = require('../src/engine/seasonTargets.ts')
const team = require('../public/team-scores.json')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const revision = 'recommend-web'
const prefix = '/api/boards/' + revision + '/'
const sources = {
  'team-scores.json': 'public/team-scores.json',
  'seasonPicks.json': 'src/engine/seasonPicks.json',
  'benchPicks.json': 'src/engine/benchPicks.json',
}
const nodes = seasonTargets.filter((t) => t.mode === 'as').map((t) => 'season/' + t.id + '.json')
for (const node of nodes) sources[node] = 'public/' + node
function manifest() {
  return {
    active: true,
    budgetRule,
    revision,
    version: team.version,
    stamp: team.stamp,
    publishedAt: Date.now(),
    state: 'done',
    kind: 'full',
    covered: 1,
    expected: 1,
    round: 0,
    kit: 0,
    errors: 0,
    completed: 1,
    total: 1,
  }
}
async function check(browser) {
  const page = await browser.newPage({ locale: 'zh-CN' })
  page.setDefaultTimeout(8000)
  const errors = [],
    requests = []
  page.on('worker', (w) => errors.push(w.url()))
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (/^\/(api\/boards|season\/|team-scores\.json)/.test(path)) requests.push(path)
    if (r.method() !== 'GET') errors.push(path)
  })
  await page.route('**/api/boards', async (r) => {
    await new Promise((resolve) => setTimeout(resolve, 100))
    await r.fulfill({
      json: manifest(),
    })
  })
  await page.route('**' + prefix + '**', (r) => {
    const file = sources[new URL(r.request().url()).pathname.slice(prefix.length)]
    return file ? r.fulfill({ path: join(__dirname, '..', file) }) : r.abort()
  })
  await page.goto(root + '/?hero=1506')
  const rows = page.locator('.hr-row')
  await rows.first().waitFor()
  const expected = ['/api/boards', ...Object.keys(sources).map((s) => prefix + s)].sort()
  assert.deepEqual([...requests].sort(), expected)
  await page.evaluate(() => {
    window.loadingFlashes = 0
    new MutationObserver(() => {
      if (document.querySelector('.hr-summary')?.textContent.includes('读取榜单中'))
        window.loadingFlashes++
    }).observe(document.body, { subtree: true, childList: true, characterData: true })
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  await button('6魂').click()
  await button('中配').click()
  await rows.first().waitFor()
  await button('高配').click()
  await button('输出优先').click()
  await rows.first().waitFor()
  await button('本期末日').click()
  await page.keyboard.press('Escape')
  await page.locator('.hr-modal').waitFor({ state: 'detached' })
  await button('姬子·启行').click()
  await rows.first().waitFor()
  assert.equal(await page.evaluate(() => window.loadingFlashes), 0)
  assert.deepEqual([...requests].sort(), expected)
  // 三个一级入口共享动态清单与节点，切页不能将轮询间隔重置为零。
  await page.keyboard.press('Escape')
  await page.locator('.hr-modal').waitFor({ state: 'detached' })
  for (const [tab, selector] of [
    ['队伍榜', '.rk-line[data-lineup]'],
    ['角色榜', '.rk-group[data-hero]'],
    ['攻略', '.sb-group .sb-row'],
    ['队伍榜', '.rk-line[data-lineup]'],
  ]) {
    await button(tab).click()
    await page.locator(selector).first().waitFor()
  }
  assert.deepEqual([...requests].sort(), expected)
  await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === '/api/boards'),
    button('刷新榜单').click(),
  ])
  assert.deepEqual([...requests].sort(), [...expected, '/api/boards'].sort())
  assert.deepEqual(errors, [])
  console.log('动态榜只读一个版本，切星魂、切档、换角色和返回本期均无额外下载或加载闪烁')
}
// 将目录响应压住，验证首屏所选档位已并行发出，切档和返回只下载缺失的分片。
async function checkTierViews(browser) {
  const page = await browser.newPage({ locale: 'zh-CN' })
  page.setDefaultTimeout(8000)
  const bodies = {
    'benchPicks.json': JSON.stringify(require('../src/engine/benchPicks.json')),
    'seasonPicks.json': JSON.stringify(require('../src/engine/seasonPicks.json')),
  }
  const paths = (tier) => nodes.map((node) => node.replace('season/', 'views/node-' + tier + '-'))
  for (const tier of [1, 3]) {
    paths(tier).forEach((name, i) => {
      const node = require('../' + sources[nodes[i]])
      bodies[name] = JSON.stringify({ ...node, tier, rows: node.rows[tier] })
    })
  }
  for (let i = 0; i < 4; i++)
    bodies['views/rank-3-' + i + '.json'] = JSON.stringify(rankPage(team, 3, i))
  for (let i = 0; i < 32; i++)
    bodies['views/team-' + i + '.json'] = JSON.stringify(
      team.rows.filter((row) => bucket(row.id) === i),
    )
  const files = Object.fromEntries(
    Object.entries(bodies).map(([name, body]) => [
      name,
      createHash('sha256').update(body).digest('hex'),
    ]),
  )
  const requests = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (/^\/(api\/boards\/|season\/|team-scores\.json)/.test(path)) requests.push(path)
  })
  await page.addInitScript(() => localStorage.setItem('hsr:recommend:tier:1506', '3'))
  const gate = Promise.withResolvers()
  await page.route('**/api/boards', (r) =>
    r.fulfill({ json: { ...manifest(), transfer: { v: 1, files, history: [] } } }),
  )
  await page.route('**' + prefix + '**', async (r) => {
    const name = new URL(r.request().url()).pathname.slice(prefix.length)
    if (name === 'seasonPicks.json') await gate.promise
    return bodies[name] ? r.fulfill({ body: bodies[name], contentType: 'application/json' }) : r.abort()
  })
  try {
    await Promise.all([
      ...paths(3).map((path) => page.waitForRequest('**' + prefix + path)),
      page.goto(root + '/?hero=1506', { waitUntil: 'domcontentloaded' }),
    ])
    assert.equal(await page.locator('.hr-row').count(), 0)
  } finally {
    gate.resolve()
  }
  const first = (tier) => page.locator('.hr-row[data-tier="' + tier + '"]').first()
  await first(3).waitFor()
  const expected = ['benchPicks.json', 'seasonPicks.json', ...paths(3)].map((s) => prefix + s)
  assert.deepEqual([...requests].sort(), expected.sort())
  const tiers = page.getByRole('group', { name: '队伍档位' })
  await tiers.getByRole('button', { name: '高配' }).click()
  await first(1).waitFor()
  await tiers.getByRole('button', { name: '中配' }).click()
  await first(3).waitFor()
  assert.deepEqual([...requests].sort(), [...expected, ...paths(1).map((s) => prefix + s)].sort())
  const cursor = requests.length
  await page.getByRole('button', { name: '输出优先', exact: true }).click()
  const item = first(3)
  await item.locator('.show-mark:has-text("分项")').waitFor()
  const mode = await page.getByLabel('推荐队伍排序').inputValue()
  assert.deepEqual(requests.slice(cursor), [prefix + 'views/rank-3-' + mode + '.json'])
  const id = originalId(await item.getAttribute('data-lineup'))
  await item.locator('.show-mark').click()
  await item.locator('.race-panel').waitFor()
  const details = requests.slice(cursor + 1)
  assert.ok(details.includes(prefix + 'views/team-' + bucket(id) + '.json'))
  assert.ok(details.length <= 2 && details.every((p) => p.startsWith(prefix + 'views/team-')))
  const count = requests.length
  await page.getByRole('button', { name: '速通优先', exact: true }).click()
  await item.waitFor()
  assert.equal(requests.length, count)
  await page.getByLabel('推荐队伍排序').selectOption('-1')
  await item.waitFor()
  assert.deepEqual(
    requests.slice(count).sort(),
    [0, 1, 2, 3].filter((i) => String(i) !== mode).map((i) => prefix + 'views/rank-3-' + i + '.json'),
  )
  await page.close()
  console.log('推荐按登记档位并行加载三路，校验后展示，切档仅补新档，返回复用')
}
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    await check(browser)
    await checkTierViews(browser)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
