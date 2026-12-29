// 对内置服务的生产构建做冷启动和长列表复核。记录实测耗时，避免用固定毫秒数判定不同设备。
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const url = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')

async function check(browser) {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1520, height: 1000 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('worker', (w) => errors.push(w.url()))
  page.on('request', (r) => {
    if (r.method() !== 'GET') errors.push(r.url())
  })
  await page.goto(url + '/')
  await page.locator('.roster-grid').first().waitFor()
  const assets = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter((r) => /\.(js|css)$/.test(r.name))
      .map((r) => ({
        path: new URL(r.name).pathname,
        raw: r.decodedBodySize,
        sent: r.encodedBodySize,
      })),
  )
  assert.ok(
    assets.some((a) => a.path.startsWith('/assets/index-')),
    '请使用生产构建',
  )
  const pending =
    /\/(Library|PoolView|GoldView|Hall|Results|Sweep|Laboratory|Editors|presets|.*Worker)-/
  assert.deepEqual(
    assets.filter((a) => pending.test(a.path)),
    [],
  )
  const sum = (key) => assets.reduce((n, a) => n + a[key], 0)
  console.log('首页脚本及样式', { files: assets.length, raw: sum('raw'), sent: sum('sent') })
  assert.ok(sum('sent') > 0 && sum('sent') < sum('raw'))

  const client = await page.context().newCDPSession(page)
  await client.send('Performance.enable')
  const work = async () =>
    (await client.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value
  await page.goto(url + '/?view=library')
  await page.locator('.lib-list').first().waitFor()
  await page.locator('.lib-tabs button').nth(1).click()
  const rows = page.locator('.lib-row')
  const total = await rows.count()
  const input = page.locator('.lib-search input')
  const first = await rows.first().elementHandle()
  const start = await work()
  await input.fill('星')
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))))
  console.log('资料库筛选浏览器任务用时', Math.round(((await work()) - start) * 1000), '毫秒')
  // 每个光锥的星级都能匹配“星”，保留原有节点，再缩小到四星。
  assert.equal(await rows.count(), total)
  assert.ok(await first.evaluate((el) => el.isConnected))
  await input.fill('4星')
  const matches = await rows.count()
  assert.ok(matches > 0 && matches < total)
  await input.clear()
  assert.equal(await rows.count(), total)
  assert.deepEqual(errors, [])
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
