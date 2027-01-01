// 使用真实求解线程、浏览器存储和战报线程，两个尺寸顺序执行。
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const url = process.env.TEST_URL || 'http://127.0.0.1:8897'
async function check(browser, width) {
  const page = await browser.newPage({
    viewport: { width, height: 880 },
    hasTouch: width < 600,
    colorScheme: width < 600 ? 'dark' : 'light',
    locale: 'zh-CN',
  })
  page.setDefaultTimeout(30000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (req) => {
    if (req.method() === 'POST') errors.push(req.url())
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('hsr:limit-run:1')))
  const live = page.locator('.limit-live')
  const fit = async () => {
    const excess = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,.limit-card,.limit-line,.limit-live,.limit-buttons,dialog[open],.limit-actions,.limit-instructions',
        ),
      ]
        .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 2)
        .map((e) => [e.className, e.clientWidth, e.scrollWidth]),
    )
    assert.deepEqual(excess, [])
  }
  const more = async (n) =>
    page.waitForFunction((n) => JSON.parse(localStorage.getItem('hsr:limit-run:1'))?.rounds > n, n)
  try {
    await page.goto(url + '/?view=challenge')
    await button('极限凹分').waitFor()
    await fit()
    await page.getByLabel('凹分达标目标').fill('0')
    await button('极限凹分').click()
    await more(0)
    const first = await saved()
    assert.equal(first.goal, 0)
    await button('队伍').click()
    await more(first.rounds)
    await page.locator('.client-steps').getByText('挑战', { exact: true }).click()
    await button('暂停凹分').click()
    await fit()
    const paused = await saved()
    await page.waitForTimeout(500)
    assert.equal((await saved()).tests, paused.tests)
    console.log(width, await live.innerText())
    if (process.env.QA_SCREEN)
      await live.screenshot({ path: process.env.QA_SCREEN + '/limit-' + width + '.png' })
    await button('打法与配装').first().click()
    await page.locator('dialog .gp-preview').waitFor()
    await fit()
    await button('关闭').last().click()
    await button('战斗回放').first().click()
    await page.locator('.tactic-replay-modal .timeline.rp').waitFor()
    await page.locator('summary').filter({ hasText: '本场操作顺序' }).click()
    assert.ok(await page.locator('.limit-actions li').count())
    await fit()
    await page.keyboard.press('Escape')
    await page.reload()
    await button('继续凹分').waitFor()
    assert.equal((await saved()).tests, paused.tests)
    await button('继续凹分').click()
    await more(paused.rounds)
    await button('战斗回放').first().click()
    await page.locator('.tactic-replay-modal .timeline.rp').waitFor()
    const frozenTitle = await page.locator('.tactic-replay-modal h2').first().innerText()
    await more((await saved()).rounds)
    assert.equal(await page.locator('.tactic-replay-modal h2').first().innerText(), frozenTitle)
    await page.reload()
    await button('继续凹分').waitFor()
    assert.ok((await saved()).tests > paused.tests)
    await button('新任务').click()
    await button('保留原任务').click()
    await button('继续凹分').waitFor()
    await page.goto(url + '/?view=challenge&lineup=wolf-aha&tier=1&target=as-3023-4-2')
    await button('战前秘技').click()
    await page.locator('dialog .tech-root summary').click()
    await page.getByLabel('开怪角色').selectOption('1502')
    assert.equal(
      await page.locator('.tech-option').filter({ hasText: '银狼' }).getAttribute('aria-pressed'),
      'false',
    )
    await button('应用').click()
    await page.locator('.tactic-bar').getByText(/爻光开怪/).waitFor()
    await fit()
    assert.deepEqual(errors, [])
  } catch (e) {
    console.log('页面问题', errors, (await page.locator('body').innerText()).slice(-720))
    throw e
  } finally {
    await page.close()
  }
}
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--renderer-process-limit=2'],
  })
  try {
    for (const width of [1360, 390]) await check(browser, width)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
