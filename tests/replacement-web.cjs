// 换人只读取搭配记录。验证搜索、禁选、排序和实际换人。
const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { mkdirSync } = require('node:fs')
const { join } = require('node:path')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const shots = process.env.SCREENSHOTS

async function check(browser, width) {
  const page = await browser.newPage({
    viewport: { width, height: 940 },
    colorScheme: width === 390 ? 'light' : 'dark',
    locale: 'zh-CN',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('worker', (w) => errors.push(w.url()))
  page.on('request', (r) => {
    if (r.method() === 'POST') errors.push(r.url())
  })
  await page.route('**/api/boards', (r) => r.fulfill({ json: { active: false } }))
  page.setDefaultTimeout(10000)
  const dialog = page.locator('.hero-compact')
  const order = dialog.getByLabel('角色排序')
  const search = dialog.getByLabel('搜索角色')
  const names = () =>
    dialog
      .locator('.hero-pick[data-complete]')
      .evaluateAll((buttons) => buttons.map((b) => b.getAttribute('aria-label')))
  try {
    await page.goto(root + '/?view=team&lineup=wolf-aha&tier=1')
    await page.locator('.squad-member[data-member="1506"] .squad-foot button').first().click()
    await dialog.locator('.replacement-guide').waitFor()
    assert.equal(await order.inputValue(), 'relevance')
    const initial = await names()
    assert.ok(initial.includes('火花') && initial.includes('绯英'), JSON.stringify(initial))
    assert.equal(await dialog.locator('.hero-pick').first().getAttribute('aria-label'), initial[0])
    assert.deepEqual(
      await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            'html,.hero-compact,.replacement-guide,.hero-compact .hero-filter,.hero-compact .pick-order',
          ),
        ]
          .filter((e) => e.scrollWidth > e.clientWidth + 1)
          .map((e) => e.className),
      ),
      [],
    )
    if (shots) await page.screenshot({ path: join(shots, 'replacement-' + width + '.png') })
    const pager = dialog.locator('.hero-pager')
    if (width < 700) {
      assert.equal(await pager.locator('button').count(), 7)
      assert.ok((await pager.locator('button').first().boundingBox()).width >= 30)
    }
    await pager.getByLabel('下一页').click()
    assert.equal(await pager.locator('[aria-current]').textContent(), '2')
    await order.selectOption('recent')
    assert.deepEqual(await names(), [])
    await order.selectOption('relevance')
    assert.deepEqual(await names(), initial)
    await search.fill('爻光')
    assert.ok(await dialog.locator('.hero-pick').first().isDisabled())
    await search.fill('绯英')
    assert.deepEqual(await names(), ['绯英'])
    await dialog.locator('.hero-pick').first().click()
    await page.getByRole('button', { name: '更换绯英', exact: true }).waitFor()
    assert.equal(await dialog.count(), 0)
    assert.deepEqual(errors, [])
    console.log(width, '成队优先', initial, '可切换排序、搜索和换人，未触发模拟')
  } finally {
    await page.close()
  }
}
;(async () => {
  if (shots) mkdirSync(shots, { recursive: true })
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (const width of (process.env.W || '1360,390,320').split(',').map(Number))
      await check(browser, width)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
