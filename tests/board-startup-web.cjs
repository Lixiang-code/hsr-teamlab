// 用相同的静态构建服务和冻结的动态榜单，逐页比较空缓存与同一上下文刷新。
// TEST_URL=http://127.0.0.1:8897 node tests/board-startup-web.cjs
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const base = process.env.TEST_URL || 'http://127.0.0.1:8897'
const throughput = Number(process.env.MBPS || 10) * 125000
const views = [
  ['rank', '.rk-list>.rk-group'],
  ['rank&list=heroes', '.rk-list>.rk-group[data-role]'],
  ['season', '.sb-row[data-lineup]'],
]
async function measure(browser, view, selector) {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 910 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 40,
    downloadThroughput: throughput,
    uploadThroughput: throughput,
  })
  await page.addInitScript((selector) => {
    performance.setResourceTimingBufferSize(1500)
    const state = (window.boardTiming = {})
    new MutationObserver(() => {
      const row = document.querySelector(selector)
      if (!row) return
      state.first ??= performance.now()
      if (!state.live && document.querySelector('.live-board b')) {
        state.live = performance.now()
        const ready = () => {
          if (!document.querySelector(selector)) return requestAnimationFrame(ready)
          const faces = Array.from(document.querySelectorAll(selector + ' img')).filter(
            (el) => el.getBoundingClientRect().top < innerHeight,
          )
          if (faces.every((el) => el.complete)) state.visible = performance.now()
          else requestAnimationFrame(ready)
        }
        requestAnimationFrame(ready)
      }
    }).observe(document, { childList: true, subtree: true, characterData: true })
  }, selector)
  for (const cache of ['cold', 'warm']) {
    if (cache === 'cold') await page.goto(base + '/?view=' + view, { waitUntil: 'domcontentloaded' })
    else await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => window.boardTiming.visible, null, { timeout: 45000 })
    await page.waitForTimeout(600)
    const sample = await page.evaluate(() => {
      const requests = performance
        .getEntriesByType('resource')
        .filter((e) =>
          /^(\/fallback\/|\/api\/boards($|\/)|\/(?:team-scores|outfit-scores|season\/[^/]+)\.json)/.test(
            new URL(e.name).pathname,
          ),
        )
      // Chromium 中 304 验证的 transferSize 只有 300 字节头估算，encodedBodySize 仍为缓存文件大小。
      const downloaded = requests.filter((e) => e.transferSize > 300)
      return {
        ...window.boardTiming,
        files: downloaded.map((e) => [new URL(e.name).pathname, e.encodedBodySize]),
        bytes: downloaded.reduce((n, e) => n + e.encodedBodySize, 0),
      }
    })
    assert.deepEqual(errors, [])
    console.log(JSON.stringify({ view, cache, ...sample }))
  }
  await page.close()
}
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (let i = 0; i < Number(process.env.RUNS || 3); i++)
      for (const args of views) await measure(browser, ...args)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
