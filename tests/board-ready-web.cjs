// 使用带动态榜单的生产构建。只在浏览器内延迟响应，保留真实 HTTP 缓存。
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const root = process.env.TEST_URL || 'http://127.0.0.1:8897'

async function check(browser, forceFull) {
  const page = await browser.newPage({ locale: 'zh-CN' })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript((full) => {
    const native = window.fetch.bind(window)
    const gate = new Promise((resolve) => (window.resumeBoard = resolve))
    window.requests = []
    const first = !sessionStorage.getItem('reopen')
    window.fetch = async (url, options) => {
      const path = new URL(url, location.href).pathname
      if (options?.cache !== 'only-if-cached') window.requests.push(path)
      if (path === '/api/boards') {
        if (!first) await gate
        const response = await native(url, options)
        if (!full) return response
        const info = await response.json()
        delete info.transfer.files['views/catalog.json']
        delete info.fileSet
        return Response.json(info)
      }
      if (first && /\/(views\/catalog|seasonPicks)\.json$/.test(path)) {
        window.paused = true
        await gate
      }
      return native(url, options)
    }
  }, forceFull)
  const ranks = page.locator('.rk-list > .rk-group').first()
  const live = page.locator('.live-board b')
  try {
    await page.goto(root + '/?view=rank&tier=1&mode=2', { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => window.paused)
    await ranks.waitFor({ timeout: 6000 })
    assert.match(await page.locator('.live-board').innerText(), /随包成绩/)
    const paths = await page.evaluate(() => window.requests)
    assert.ok(paths.some((p) => /^\/fallback\/[^/]+\/views\/rank-1-2\.json$/.test(p)))
    assert.ok(!paths.includes('/team-scores.json'))
    await page.evaluate(() => window.resumeBoard())
    await live.waitFor()
    await ranks.waitFor()
    const first = await ranks.innerText()
    await page.evaluate(() => sessionStorage.setItem('reopen', '1'))
    await page.reload({ waitUntil: 'domcontentloaded' })
    // 故意不放行在线清单。此时应由上一份清单和浏览器缓存恢复真实成绩。
    await live.waitFor()
    await ranks.waitFor()
    assert.equal(await ranks.innerText(), first)
    assert.deepEqual(await page.evaluate(() => window.requests), ['/api/boards'])
    await page.evaluate(() => window.resumeBoard())
    await page.locator('.live-board button[aria-label="刷新榜单"]:enabled').waitFor()
    assert.deepEqual(errors, [])
    console.log(forceFull ? '完整目录' : '发布目录', '超时按档回退、更新接管、重开离线恢复通过')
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
