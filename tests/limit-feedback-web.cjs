const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const url = process.env.TEST_URL || 'http://127.0.0.1:8897'
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('hsr:limit-run:1')))
const button = (page, name) => page.getByRole('button', { name, exact: true })
async function history(browser) {
  const page = await browser.newPage({ viewport: { width: 1360, height: 910 }, locale: 'zh-CN' })
  const btn = (n) => button(page, n)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const advanced = (goal, min) =>
    page.waitForFunction(
      ([goal, min]) => {
        const task = JSON.parse(localStorage.getItem('hsr:limit-run:1'))
        return task?.goal === goal && task.rounds > min
      },
      [goal, min],
    )
  try {
    await page.goto(url + '/?view=challenge')
    await page.getByLabel('凹分达标目标').fill('3500')
    await btn('极限凹分').click()
    await advanced(3500, 0)
    await btn('暂停凹分').click()
    const a = await saved(page)
    await btn('新任务').click()
    await page.getByLabel('凹分达标目标').fill('3900')
    await btn('开始或续算').click()
    await advanced(3900, 0)
    await btn('暂停凹分').click()
    const b = await saved(page)
    await page.reload()
    await btn('凹分历史').click()
    const rows = page.locator('.limit-saved')
    await rows.nth(1).waitFor()
    assert.equal(await rows.count(), 2)
    if (process.env.QA_SCREEN)
      await page.locator('.limit-history').screenshot({ path: process.env.QA_SCREEN + '/history.png' })
    await rows.nth(1).getByRole('button', { name: '查看记录' }).click()
    await btn('继续凹分').waitFor()
    assert.deepEqual(await saved(page), a)
    await btn('凹分历史').click()
    await rows.nth(1).getByRole('button', { name: '续算' }).click()
    await advanced(3900, b.rounds)
    await btn('暂停凹分').click()
    assert.ok((await saved(page)).tests > b.tests)
    await btn('新任务').click()
    await page.getByLabel('凹分达标目标').fill('3500')
    await btn('开始或续算').click()
    await advanced(3500, a.rounds)
    await btn('暂停凹分').click()
    assert.ok((await saved(page)).tests > a.tests)
    await btn('凹分历史').click()
    await rows.nth(1).waitFor()
    assert.equal(await rows.count(), 2)
    assert.deepEqual(errors, [])
    console.log('两份任务切换、刷新、只读查看、指定续算、同参数自动续算通过')
  } finally {
    await page.close()
  }
}

async function effect(browser) {
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 }, locale: 'zh-CN' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  // 取真实线程的首个快照，再控制下一次成绩变化的时间，避免依赖搜索运气。
  await page.addInitScript(() => {
    window.effects = []
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (data, ...rest) {
      if (data.limit) {
        const deliver = this.onmessage
        this.onmessage = (e) => {
          if (e.data.error) {
            deliver(e)
            return
          }
          this.terminate()
          const state = structuredClone(e.data.state)
          window.advanceTestRecord = (score, clear) => {
            state.rounds++
            state.tests++
            if (score) state.routes[0].best.score += score
            if (clear) state.routes[0].best.clear -= clear
            deliver({ data: { state: structuredClone(state) } })
          }
          deliver(e)
        }
      }
      return post.call(this, data, ...rest)
    }
    new MutationObserver(() => {
      const el = document.querySelector('.limit-spotlight')
      if (el && window.effects.at(-1)?.key !== el.dataset.pulse)
        window.effects.push({ kind: el.dataset.kind, key: el.dataset.pulse, at: performance.now() })
    }).observe(document, {
      attributes: true,
      attributeFilter: ['data-pulse'],
      childList: true,
      subtree: true,
    })
  })
  const spot = page.locator('.limit-spotlight')
  async function snap(name, ms = 500) {
    await spot.evaluate((el, n) => {
      for (const a of el.getAnimations({ subtree: true })) {
        a.pause()
        a.currentTime = n
      }
    }, ms)
    if (process.env.QA_SCREEN)
      await spot.screenshot({ path: process.env.QA_SCREEN + '/' + name + '.png' })
  }
  try {
    await page.goto(url + '/?view=challenge')
    await button(page, '极限凹分').click()
    await page.locator('.limit-spotlight[data-kind=record]').waitFor()
    assert.match(await spot.innerText(), /首轮成绩/)
    const bounds = await spot.boundingBox()
    assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 900)
    await page.evaluate(() => window.advanceTestRecord(35))
    await page.getByText('+35 分', { exact: true }).waitFor()
    assert.equal(await spot.locator('.ls-sparks i').count(), 32)
    await snap('record')
    if (process.env.QA_SCREEN) await page.screenshot({ path: process.env.QA_SCREEN + '/challenge.png' })
    await page.evaluate(() => (window.ping = setInterval(() => window.advanceTestRecord(0), 250)))
    await page.locator('.limit-spotlight[data-kind=sprint]').waitFor({ timeout: 5500 })
    await snap('sprint')
    const before = await page.evaluate(() => window.effects)
    const delay = before.at(-1).at - before.at(-2).at
    assert.ok(delay >= 2940 && delay < 4000, JSON.stringify(before))
    await page.waitForFunction(
      () => window.effects.filter((v) => v.kind === 'sprint').length >= 2,
      null,
      { timeout: 5200 },
    )
    await page.evaluate(() => {
      clearInterval(window.ping)
      window.advanceTestRecord(0, 4.5)
    })
    await page.getByText('快 4.5 行动值', { exact: true }).waitFor()
    await page.setViewportSize({ width: 390, height: 860 })
    await snap('mobile')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.evaluate(() => window.advanceTestRecord(6))
    await page.getByText('+6 分', { exact: true }).waitFor()
    assert.equal(await spot.evaluate((el) => el.getAnimations({ subtree: true }).length), 0)
    await button(page, '暂停凹分').click()
    assert.equal(await spot.count(), 0)
    assert.deepEqual(errors, [])
    console.log('首轮、提升、连续无刷新、同分提速、减少动态和暂停通过，首次冲刺间隔', delay)
  } finally {
    await page.close()
  }
}
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    await effect(browser)
    await history(browser)
  } finally {
    await browser.close()
  }
})()
