const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { join } = require('node:path')
const root = process.env.TEST_URL || 'http://127.0.0.1:8897'
const folder = process.env.SCREENSHOTS
const order = ['as', 'king', 'moc', 'pf']
const code = ['2', '3', '0', '1']
async function check(browser, width) {
  const p = await browser.newPage({
    viewport: { width, height: 880 },
    colorScheme: width === 390 || width === 1024 ? 'light' : 'dark',
    locale: 'zh-CN',
  })
  p.setDefaultTimeout(16000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('worker', (w) => errors.push(w.url()))
  p.on('request', (r) => {
    if (r.method() !== 'GET') errors.push(r.url())
  })
  await p.route('**/api/boards', (r) => r.fulfill({ json: { active: false } }))
  const tabs = p.locator('.season-tabs')
  async function checkOrder() {
    const labels = await tabs.locator('[data-mode]').evaluateAll((bs) => bs.map((b) => b.dataset.mode))
    assert.deepEqual(labels.slice(0, 4), order)
    assert.equal(await tabs.locator('.season-new').count(), 1)
    assert.equal(await tabs.locator('button').first().locator('.season-new').textContent(), '新')
    assert.equal(await tabs.locator('button').first().getAttribute('aria-pressed'), 'true')
  }
  const shot = async (name) => {
    if (folder)
      await p.screenshot({ path: join(folder, name + '-' + width + '.png'), animations: 'disabled' })
    const issues = await p.evaluate(() => {
      const bad = []
      for (const x of document.querySelectorAll(
        'html,.season-tabs,.season-tabs button,.rk-filters,.rk-line,.sb-row,.sp-team,.tb-member,.sb-score,.rk-value',
      )) {
        if (x.scrollWidth > x.clientWidth + 1) bad.push([x.className, x.scrollWidth, x.clientWidth])
      }
      for (const row of document.querySelectorAll('.tb-slots,.sp-faces')) {
        const badges = [...row.querySelectorAll('.tb-member')]
        if (!row.offsetWidth || badges.length === 0) continue
        if (badges.length !== 4) bad.push('标记数量')
        let prev = 0
        for (const badge of badges) {
          const b = badge.getBoundingClientRect()
          const a = badge.parentElement.querySelector('.hsr-face').getBoundingClientRect()
          if (
            Math.abs((a.left + a.right - b.left - b.right) / 2) > 1 ||
            b.left < prev + 1 ||
            b.top < a.bottom - 1
          )
            bad.push([badge.textContent, '未对齐或重叠', b.left, prev])
          if (!/^\d\+\d$/.test(badge.textContent) || !parseFloat(getComputedStyle(badge).borderRadius))
            bad.push('缺少独立底框')
          prev = b.right
        }
      }
      if (/\bAV\b|E\d\s*S\d/.test(document.body.innerText)) bad.push('旧单位')
      return bad
    })
    assert.deepEqual(issues, [], width + ' ' + name + ' ' + JSON.stringify(issues.slice(0, 4)))
  }
  try {
    await p.goto(root + '/?view=rank&tier=3')
    await p.locator('.rk-list .tb-member').first().waitFor()
    await checkOrder()
    await shot('rank')
    for (const [i, key] of order.entries()) {
      await tabs.locator('[data-mode="' + key + '"]').click()
      assert.equal(new URL(p.url()).searchParams.get('mode'), code[i])
    }
    await tabs.locator('[data-mode=all]').click()
    await p.reload()
    await tabs.locator('[data-mode=all][aria-pressed=true]').waitFor()
    await p.goto(root + '/?view=season&tier=3')
    await p.locator('.sb-group .tb-member').first().waitFor()
    await checkOrder()
    assert.equal(new URL(p.url()).searchParams.get('stage'), 'as-3023-4-1')
    await shot('season')
    await tabs.locator('[data-mode=moc]').click()
    await p.locator('.sb-group .tb-member').first().waitFor()
    await shot('moc')
    await p.getByRole('button', { name: '整套推荐', exact: true }).click()
    await p.locator('.sp-team .tb-member').first().waitFor()
    assert.equal(await tabs.locator('[data-mode=moc]').getAttribute('aria-pressed'), 'true')
    await shot('plan')
    assert.deepEqual(errors, [])
    console.log(width, '标签顺序、默认页、模式编号、综合链接和四人标注通过')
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
    for (const w of (process.env.W || '1360,390,320').split(',').map(Number)) await check(browser, w)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
