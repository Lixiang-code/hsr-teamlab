// 在真实推演中选取同一出手的落点，验证合播以及独立滚动，不固定某一版的事件序号。
const { chromium } = require('playwright-core')
const { manualRuns } = require('./battle-runs.cjs')
const assert = require('node:assert/strict')
const base = process.env.TEST_URL || 'http://127.0.0.1:8897'
async function check(browser, width) {
  const mobile = width < 700
  const page = await browser.newPage({
    viewport: { width, height: mobile ? 844 : 850 },
    locale: 'zh-CN',
    hasTouch: mobile,
    colorScheme: mobile ? 'dark' : 'light',
  })
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const runs = manualRuns(page)
  const start = '.battle-start .primary'
  await runs.open(base + '/?view=challenge&lineup=cast-mem&tier=1&target=as-3023-4-1', start)
  await runs.single(start)
  const records = await page.evaluate(() =>
    window.__battleProbe.value.report.first.events.map((e) => [
      e.name,
      e.action,
      e.frame?.targetNumber,
      e.damage,
      e.total,
    ]),
  )
  const get = (name) => page.getByRole('button', { name, exact: true }).first()
  const click = (el) => (mobile ? el.tap() : el.click())
  const slider = page.getByLabel('回放进度', { exact: true })
  const row = page.locator('.eventRow')
  const list = page.locator('.ra-events')
  const speed = page.getByLabel('回放倍速')
  const shot = async (name) => {
    if (!process.env.SCREENSHOTS) return
    await page.screenshot({ path: process.env.SCREENSHOTS + '/batch-' + width + '-' + name + '.png' })
  }
  const fit = async () =>
    assert.deepEqual(
      await page.evaluate(() =>
        Array.from(
          document.querySelectorAll(
            'html,.rp,.rp-turn,.rp-context,.ra-choose,.rp-headline,.eventMain,.rp-board',
          ),
        )
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => [el.className, el.scrollWidth, el.clientWidth]),
      ),
      [],
    )
  await click(get('行动回放'))
  const opener = records.findIndex(([name, action]) => name.includes('开拓者') && action === '秘技先攻')
  assert.ok(opener >= 0)
  await slider.fill(String(opener))
  const targets = async (i) => {
    const end = Number(await row.getAttribute('data-event-last'))
    const expected = records.slice(i, end + 1)
    const ys = await page
      .locator('.rp-ray[data-kind=attack]')
      .evaluateAll((els) => els.map((el) => Number(el.dataset.to) - 3))
    assert.deepEqual(ys, Array.from(new Set(expected.map((r) => r[2]))))
    assert.ok(ys.length > 1)
    const damage = expected.reduce((v, r) => v + r[3], 0)
    assert.equal(
      await page.locator('.eventMain strong').innerText(),
      Math.round(damage).toLocaleString('zh-CN') + ' 伤害',
    )
    await fit()
    return end
  }
  const end = await targets(opener)
  await click(get('下一步'))
  assert.equal(await slider.inputValue(), String(end + 1))
  const startAt = records.findIndex(
    ([name], i) =>
      name === '小伊卡' &&
      records[i + 1]?.[1] === '机制结算' &&
      records[i + 5]?.[0] === '风堇' &&
      records[i + 5]?.[1] === '附加伤害',
  )
  assert.ok(startAt >= 0, '需要被征服者战甲结算接风堇光锥附伤样本')
  await slider.fill(String(startAt))
  assert.equal(await row.getAttribute('data-event-last'), String(startAt + 9))
  if (!(await page.locator('.rp-parts').isVisible())) await click(get('行动详情'))
  assert.match(await page.locator('.rp-parts summary').innerText(), /机制结算 4 条/)
  assert.equal(
    await page.locator('.eventMain strong').innerText(),
    Math.round(records[startAt][3]).toLocaleString('zh-CN') + ' 伤害',
  )
  await fit()
  await page.waitForTimeout(400)
  const split = await page
    .locator('.rp-foe')
    .evaluateAll((els) =>
      els.map((el) => [
        el.dataset.unit,
        ...Array.from(el.querySelectorAll('.rp-tag'), (x) => x.innerText),
      ]),
    )
  assert.equal(split.length, 5)
  for (const [unit, main, extra] of split) {
    const v = records.slice(startAt + 5, startAt + 10).find((r) => r[2] === Number(unit) - 3)
    assert.ok(main.startsWith('−'))
    assert.equal(extra, '附 ' + Math.round(v[3]).toLocaleString('zh-CN'))
  }
  assert.equal(await page.locator('.rp-ray[data-kind=attack]').count(), 5)
  assert.equal(await page.locator('.rp-ally[data-cast]').getAttribute('data-unit'), '3')
  await shot('mechanism')
  await click(get('播放'))
  await page.waitForFunction(
    (i) => Number(document.querySelector('.eventRow').dataset.eventIndex) !== i,
    startAt,
  )
  assert.equal(await slider.inputValue(), String(startAt + 10))
  await click(get('暂停'))
  await page.locator('.rp-pause-flash').waitFor()
  await page.waitForTimeout(370)
  await shot('pause')
  await page.waitForTimeout(900)
  await shot('aoe')
  await click(get('上一步'))
  assert.equal(await slider.inputValue(), String(startAt))
  await page.getByLabel('播放方式').selectOption('single')
  await click(get('下一步'))
  assert.equal(await slider.inputValue(), String(startAt + 10))
  await click(get('上一步'))
  await page.getByLabel('播放方式').selectOption('grouped')
  assert.equal(await slider.inputValue(), String(startAt))
  if (!(await list.isVisible())) await click(get('行动顺序'))
  await speed.selectOption('2')
  await click(get('播放'))
  await list.scrollIntoViewIfNeeded()
  if (mobile) {
    const cdp = await page.context().newCDPSession(page)
    const rect = await list.boundingBox()
    const touch = (type, dy) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: dy ? [{ x: rect.x + rect.width * 0.55, y: rect.y + dy }] : [],
      })
    await touch('touchStart', 96)
    for (let n = 90; n >= 20; n -= 8) {
      await touch('touchMove', n)
      await page.waitForTimeout(20)
    }
    await touch('touchEnd', 0)
  } else {
    await list.hover()
    await page.mouse.wheel(0, 100)
  }
  await get('跟随播放').waitFor()
  await page.waitForTimeout(270)
  const windowState = () =>
    list.evaluate((box) => [
      box.scrollTop,
      box.firstElementChild.dataset.index,
      box.lastElementChild.dataset.index,
    ])
  const before = await windowState()
  const prior = await slider.inputValue()
  await page.waitForTimeout(1350)
  assert.notEqual(await slider.inputValue(), prior, '滚动不能暂停')
  assert.deepEqual(await windowState(), before, '手动浏览的范围应保持不动')
  await fit()
  await click(get('跟随播放'))
  await get('暂停').waitFor()
  await click(list.locator('button[aria-current]'))
  await page.locator('.rp-pause-flash').waitFor()
  const stopped = await slider.inputValue()
  await page.waitForTimeout(750)
  assert.equal(await slider.inputValue(), stopped)
  await get('播放').waitFor()
  await click(get('行动轴分析'))
  await slider.fill(String(startAt + 2))
  assert.equal(
    await page.locator('.ra-tile[aria-current]').getAttribute('data-index'),
    String(startAt + 2),
  )
  assert.equal(await slider.getAttribute('max'), String(records.length - 1))
  const selected = page.locator('.ra-tile[aria-current]')
  assert.match(await selected.innerText(), /机制结算 ×4/)
  assert.equal(await page.locator('.ra-parts button').count(), 4)
  await slider.fill(String(startAt + 8))
  assert.equal(await selected.getAttribute('data-source'), String(startAt))
  assert.equal(await selected.locator('.ra-bonus').count(), 1)
  assert.equal(await page.locator('.ra-parts button').count(), 6)
  await click(page.locator('.ra-parts button').first())
  assert.equal(await slider.inputValue(), String(startAt))
  assert.equal(await selected.locator('.ra-choice').count(), 0)
  await slider.fill(String(startAt + 10))
  assert.equal(await selected.getAttribute('data-choice'), 'ult')
  assert.ok(await selected.locator('.ra-choice').isVisible())
  await fit()
  if (process.env.SCREENSHOTS)
    await page
      .locator('.ra-chart')
      .screenshot({ path: process.env.SCREENSHOTS + '/batch-' + width + '-axis.png' })
  const jump = page.getByLabel('跳转关键事件')
  await jump.selectOption(String(startAt - 1))
  assert.equal(await selected.getAttribute('data-choice'), 'ult')
  assert.equal(await selected.locator('.ra-choice').innerText(), '抉择点')
  assert.ok(await jump.locator('optgroup[label^=抉择点] option').count())
  await click(get('行动值视图'))
  assert.ok(await page.locator('.pin[data-choice]').count())
  await runs.quiet('合播、抉择点与滚动查看')
  assert.deepEqual(errors, [])
  console.log(
    width,
    '开拓者',
    end - opener + 1,
    '条，机制 4 条，风堇',
    5,
    '条，自动合播、滚动、暂停提示、原始轴通过',
  )
  await page.close()
}
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (const w of [1366, 390, 320]) await check(b, w)
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
