// 延迟返回动态清单，确保首次点击不再同时拉取随包榜。重复打开直接用已验证的数据。
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const { join } = require('node:path')
require('tsx/cjs/api').register()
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
      json: {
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
      },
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
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    await check(browser)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
