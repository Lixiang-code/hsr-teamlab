// 真实 Worker 与战报。切页不应启动第二份推演，也不能把用户强行带回挑战页。
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const url = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
async function check(browser, width) {
  const p = await browser.newPage({
    viewport: { width, height: 860 },
    locale: 'zh-CN',
    colorScheme: width > 600 ? 'light' : 'dark',
    hasTouch: width < 600,
  })
  p.setDefaultTimeout(18000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (r.method() === 'POST') errors.push(r.url())
  })
  const button = (name) => p.getByRole('button', { name, exact: true })
  const read = () => p.evaluate(() => localStorage.getItem('hsr:last:1'))
  const fit = async (label) => {
    const overflow = await p.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          'html,.ch-nodes,.ch-nodes button,.ch-batch,.ch-panel,.ch-running,.ch-scores,.ch-launch,.ch-gear,.gp-preview,.ch-gear .gp-card,.ch-buffs',
        ),
      )
        .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 2)
        .map((e) => e.className),
    )
    assert.deepEqual(overflow, [], label)
    if (process.env.SCREENSHOTS)
      await p.screenshot({
        path: process.env.SCREENSHOTS + '/' + label + '-' + width + '.png',
        fullPage: true,
      })
  }
  try {
    await p.goto(url + '/?view=challenge')
    const active = p.locator('.ch-nodes button[aria-pressed=true]')
    await active.waitFor()
    assert.equal(await active.getAttribute('data-stage'), 'as-3023-4-1')
    assert.equal(await p.locator('.ch-nodes button').count(), 3)
    const budget = p.getByLabel('批量推演时间')
    assert.deepEqual(
      await budget.locator('option').evaluateAll((a) => a.map((e) => +e.value)),
      [1, 2, 3, 5, 8, 15, 30, 60],
    )
    await fit('challenge')
    await p.locator('[data-stage="as-3023-4-3"]').click()
    await p.getByLabel('挑战难度').selectOption('3')
    assert.equal(await p.locator('.ch-nodes button').count(), 2)
    await button('混沌回忆').click()
    assert.equal(await p.getByLabel('挑战难度').inputValue(), '12')
    await p.getByLabel('挑战难度').selectOption({ index: 1 })
    assert.notEqual(await p.getByLabel('挑战难度').inputValue(), '12')
    await fit('floor')
    await button('异相仲裁').click()
    assert.equal(await active.getAttribute('data-stage'), 'king-48-plight')
    await fit('king')
    await button('自定义').click()
    await button('自定义实战').click()
    await button('配置目标').waitFor()
    await button('固定单靶').click()
    await fit('custom')
    await button('本期挑战').click()
    await button('末日幻影').click()
    await p.locator('[data-stage="as-3023-4-1"]').click()
    const original = await read()
    await button('立即挑战').click()
    await p.locator('.timeline.rp').waitFor()
    assert.equal(await p.locator('.sample-replay').count(), 0)
    assert.match(await p.locator('.calc-elapsed').innerText(), /立即挑战 · 1 场/)
    await button('调整挑战').click()
    await budget.selectOption('60')
    await button('批量推演').click()
    await p.locator('.ch-running').waitFor()
    await button('队伍').click()
    await p.locator('.squad-member').first().waitFor()
    await p.locator('.client-steps').getByText('挑战', { exact: true }).click()
    await p.locator('.ch-running').waitFor()
    await p.waitForFunction(() => document.querySelector('.ch-running progress')?.value > 1.5)
    await fit('running')
    await button('提前结算').click()
    await p.locator('.ch-scores').waitFor()
    await p.locator('.ch-panel h2').filter({ hasText: '提前结算' }).waitFor()
    await button('返回选关').click()
    await budget.selectOption('60')
    await button('批量推演').click()
    await button('取消计算').click()
    await budget.selectOption(width > 600 ? '8' : '2')
    await button('批量推演').click()
    await p.locator('.ch-scores').waitFor()
    assert.equal(await read(), original)
    await fit('result')
    const summary = await p.locator('.ch-changes > small').innerText()
    assert.match(summary, /共测 \d+ 套/)
    await button('查看配装').click()
    await p.locator('.ch-gear').waitFor()
    await p.locator('.ch-gear .party-tabs button').last().click()
    await fit('gear')
    const overlaps = await p.locator('.gp-preview').evaluate((e) => {
      const boxes = Array.from(
        e.querySelectorAll('.gp-person-panel,.gp-stars,.gp-tier,.relic-board,.gp-equipped'),
      ).map((e) => e.getBoundingClientRect())
      return boxes.filter((r, i) =>
        boxes
          .slice(i + 1)
          .some(
            (s) =>
              Math.min(r.right, s.right) - Math.max(r.left, s.left) > 1 &&
              Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top) > 1,
          ),
      ).length
    })
    assert.equal(overlaps, 0, '配装卡片相互遮挡')
    await p.keyboard.press('Escape')
    await button('查看战报').click()
    await p.locator('.ch-replay').click()
    await p.locator('.timeline.rp').waitFor()
    assert.equal(await read(), original)
    await button('调整挑战').click()
    await p.locator('.ch-scores').waitFor()
    await p.reload()
    await p.locator('.ch-batch').waitFor()
    assert.equal(await p.locator('.ch-scores,.ch-running').count(), 0)
    assert.deepEqual(errors, [])
    console.log(width, '选关、单次回放、切页、提前结算、取消、配装与最佳场回放通过', summary)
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
    for (const width of [1360, 390, 320]) await check(browser, width)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
