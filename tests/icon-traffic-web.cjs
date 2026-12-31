// 用配置了可选图标的生产构建运行。在真实浏览器中检查选图、滚动、热缓存和旧链接降级。
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
async function check(browser, width, dpr) {
  const page = await browser.newPage({
    locale: 'zh-CN',
    viewport: { width, height: 844 },
    deviceScaleFactor: dpr,
    isMobile: width === 390,
  })
  page.setDefaultTimeout(15000)
  const failures = []
  const resources = []
  page.on('pageerror', (e) => failures.push(e.message))
  page.on('response', (r) => {
    const url = new URL(r.url()).pathname
    if (!url.includes('/icons/')) return
    const h = r.headers()
    if (
      !url.startsWith('/assets/icons/') ||
      !url.endsWith('.webp') ||
      !r.ok() ||
      h['content-type'] !== 'image/webp' ||
      !h['cache-control']?.includes('immutable')
    )
      failures.push([url, r.status(), h['cache-control']])
    resources.push(url)
  })
  async function ready() {
    await page.locator('.hero-pick img').first().waitFor()
    await page.waitForFunction(() =>
      Array.from(document.images).every((i) => {
        const r = i.getBoundingClientRect()
        return (
          r.bottom <= 0 ||
          r.top >= innerHeight ||
          !r.width ||
          !r.height ||
          (i.complete && i.naturalWidth)
        )
      }),
    )
    await page.waitForLoadState('networkidle')
    return page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .filter((e) => e.initiatorType === 'img' && e.name.includes('/icons/') && e.transferSize > 300)
        .reduce((n, e) => n + e.encodedBodySize, 0),
    )
  }
  try {
    await page.goto(root + '/')
    const first = await ready()
    assert.ok(first > 0)
    assert.ok(resources.some((path) => path.includes('/character/')))
    const again = await page.reload().then(ready)
    assert.equal(again, 0, '重复加载英雄页不应重新传输已缓存的图标')
    await page.goto(root + '/?view=rank')
    const faces = page.locator('.rk-list .rk-identity .hsr-face img')
    await faces.first().waitFor()
    await page.waitForLoadState('networkidle')
    if (width === 390)
      assert.ok(
        await faces.evaluateAll((images) => images.some((img) => !img.getAttribute('src'))),
        '远处头像应等待滚动',
      )
    await faces.last().scrollIntoViewIfNeeded()
    await page.waitForFunction(() => {
      const img = Array.from(document.querySelectorAll('.rk-list .rk-identity .hsr-face img')).at(-1)
      return img?.complete && img.naturalWidth
    })
    const w = await faces
      .last()
      .evaluate((img) => Number(img.currentSrc.match(/-(\d+)-[a-f\d]+\.webp$/)?.[1]))
    assert.ok(dpr === 1 ? w === 64 : w >= 96)
    assert.deepEqual(failures, [])
    console.log(width, '英雄页图标字节', first, '刷新', again, '榜单头像像素', w)
  } finally {
    await page.close()
  }
}
async function fallback(browser) {
  const page = await browser.newPage()
  try {
    await page.route('**/assets/icons/character/**', (r) => r.fulfill({ status: 404 }))
    await page.goto(root + '/')
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll('.hero-art img')).some(
        (i) => i.currentSrc.includes('/icons/character/') && !i.srcset && i.complete && i.naturalWidth,
      ),
    )
    console.log('旧版缩略图缺失时原图回退通过')
  } finally {
    await page.close()
  }
}
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  try {
    await check(b, 1360, 1)
    await check(b, 390, 3)
    await fallback(b)
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
