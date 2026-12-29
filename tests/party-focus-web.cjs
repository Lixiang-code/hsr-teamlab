// 直接核对相同成员在队伍卡片和配装页的展示。读取当前面板，无需运行模拟。
const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { mkdirSync } = require('node:fs')
const { join } = require('node:path')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const shots = process.env.SCREENSHOTS
const fields = (locator) =>
  locator.evaluateAll((rows) =>
    rows.map((row) => ({
      key: row.dataset.stat,
      highlight: row.dataset.emphasis,
      label: row.querySelector('dt').textContent.trim(),
      value: row.querySelector('dd').textContent.trim(),
    })),
  )

async function check(browser, width) {
  const page = await browser.newPage({
    viewport: { width, height: 940 },
    colorScheme: width > 500 ? 'light' : 'dark',
    locale: 'zh-CN',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('worker', (w) => errors.push(w.url()))
  page.on('request', (r) => {
    if (r.method() === 'POST') errors.push(r.url())
  })
  await page.route('**/api/boards', (r) => r.fulfill({ json: { active: false } }))
  page.setDefaultTimeout(12000)
  const cards = page.locator('.four-cards .squad-member')
  let forceSpeed = 0
  const distinct = new Set()
  try {
    for (const [line, tier] of [
      ['cast-poem', 1],
      ['cast-mem', 3],
      ['wolf-aha', 3],
      ['rush-luna-astra', 0],
    ]) {
      await page.goto(root + '/?view=team&lineup=' + line + '&tier=' + tier)
      await cards.nth(3).waitFor()
      const bad = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            'html,.squad-member,.stat-pairs,.stat-pairs > div,.stat-pairs dt,.stat-pairs dd',
          ),
        ]
          .filter((e) => !e.offsetHeight || e.scrollWidth > e.clientWidth + 1)
          .map((e) => [e.className, e.textContent.slice(0, 32)]),
      )
      assert.deepEqual(bad, [], '重点属性应完整可读')
      if (shots && line === 'cast-poem')
        await page.screenshot({
          path: join(shots, 'party-focus-' + width + '.png'),
          animations: 'disabled',
        })
      for (let i = 0; i < 4; i++) {
        const member = cards.nth(i)
        const shown = await fields(member.locator('.stat-pairs > [data-stat]'))
        assert.equal(shown[0].key, 'spd')
        assert.equal(shown.filter((v) => v.key === 'spd').length, 1)
        assert.ok(shown.length >= 4)
        assert.equal(new Set(shown.map((v) => v.key)).size, shown.length)
        if (line === 'cast-mem' && i === 2)
          assert.deepEqual(
            shown.map((v) => v.key),
            ['spd', 'err', 'cd', 'hp'],
          )
        if (shown[0].highlight !== 'high') forceSpeed++
        distinct.add(shown.map((v) => v.key).join('/'))
        if (line === 'cast-poem' && i === 0) assert.ok(shown.some((v) => v.key === 'hp'))
        await member.locator('.squad-top').click()
        const panel = page.locator('.gp-person-panel > .gp-stats')
        await panel.waitFor()
        const expected = await fields(panel.locator('[data-stat]'))
        const visible = expected
          .filter((v) => v.key === 'spd' || v.highlight === 'high')
          .sort((a, b) => Number(b.key === 'spd') - Number(a.key === 'spd'))
        assert.deepEqual(shown.slice(0, visible.length), visible, line + ' 第 ' + (i + 1) + ' 位')
        assert.equal(shown.length, Math.max(4, visible.length))
        for (const item of shown.slice(visible.length))
          assert.deepEqual(
            item,
            expected.find((v) => v.key === item.key),
          )
        await page.locator('.squad-nav .link').click()
        await cards.nth(3).waitFor()
      }
    }
    assert.ok(distinct.size >= 3)
    assert.ok(forceSpeed > 0, '非速度重点配装也必须展示一次速度')
    assert.deepEqual(errors, [])
    console.log(width, '十六名队员的速度、重点属性和补齐项与配装面板逐项一致，未启动推演')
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
