// 实际推演后，在有无段数据的行动之间来回切换，测量播放区和分析窗的外框。
const { chromium } = require('playwright-core')
const { manualRuns } = require('./battle-runs.cjs')
const assert = require('node:assert/strict')
const base = process.env.TEST_URL || 'http://127.0.0.1:8897'
async function run(browser, width, height) {
  const mobile = width < 700
  const page = await browser.newPage({
    viewport: { width, height },
    locale: 'zh-CN',
    hasTouch: mobile,
    colorScheme: mobile || width === 1536 ? 'dark' : 'light',
  })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const runs = manualRuns(page)
  const start = '.battle-start .primary'
  await runs.open(base + '/?view=challenge&lineup=cast-mem&tier=1&target=as-3023-4-1', start)
  await runs.single(start)
  const [hit, empty, aoe] = await page.evaluate(() => {
    const ev = window.__battleProbe.value.report.first.events
    return [
      ev.findIndex((e) => e.segments?.length >= 2),
      ev.findIndex((e) => !e.segments?.length),
      ev.findIndex(
        (e, i) => e.name === '小伊卡' && ev[i + 5]?.name === '风堇' && ev[i + 5].action === '附加伤害',
      ),
    ]
  })
  assert.ok(Math.min(hit, empty, aoe) >= 0)
  const btn = (name) => page.getByRole('button', { name, exact: true }).first()
  const click = (name) => (mobile ? btn(name).tap() : btn(name).click())
  const ui = page.locator('.timeline.rp')
  const slider = page.getByLabel('回放进度', { exact: true })
  const windowFor = (name) => page.locator('.rd-window[data-panel=' + name + ']')
  const shot = async (name) => {
    if (!process.env.SCREENSHOTS) return
    await page.mouse.move(1, 1)
    await page.waitForTimeout(510)
    const path = process.env.SCREENSHOTS + '/desk-' + width + '-' + name + '.png'
    if (await ui.getAttribute('data-full')) await page.screenshot({ path })
    else await ui.screenshot({ path })
  }
  const geometry = () =>
    ui.evaluate((root) => {
      const base = root.getBoundingClientRect()
      return ['.rp-board', '.roundPlay', '.rd-tools', '.rd-window[data-panel=hits]'].map((s) => {
        const { x, y, width, height } = root.querySelector(s).getBoundingClientRect()
        return [x - base.x, y - base.y, width, height].map(Math.round)
      })
    })
  const fit = async () =>
    assert.deepEqual(
      await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            'html,.rp-top,.rd,.rd-tools,.rd-handle,.rd-body,.rp-board,.rp-life,.rp-energy,.rp-context,.ra-choose,.rp .controls',
          ),
        ]
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => [el.className, el.scrollWidth, el.clientWidth]),
      ),
      [],
    )
  await click('行动回放')
  await slider.waitFor()
  await page.evaluate(() => document.fonts.ready)
  await slider.fill(String(aoe))
  await fit()
  await shot('normal')
  await click('全屏播放')
  assert.deepEqual(await ui.boundingBox(), { x: 0, y: 0, width, height })
  await fit()
  if (await windowFor('action').isVisible())
    assert.equal(await windowFor('action').locator('.rd-meters strong').count(), 5)
  await shot('full')
  await click('分段结算')
  await slider.fill(String(hit))
  await windowFor('hits').locator('.hits-inside').waitFor()
  await fit()
  await shot('hits')
  const baseline = await geometry()
  await slider.fill(String(empty))
  await windowFor('hits').locator('.rd-empty').waitFor()
  assert.deepEqual(await geometry(), baseline)
  await page.getByLabel('回放倍速').selectOption('4')
  await click('播放')
  await page.waitForFunction(
    (i) => Number(document.querySelector('.eventRow').dataset.eventIndex) > i,
    empty,
  )
  assert.deepEqual(await geometry(), baseline)
  await click('暂停')
  if (!mobile) {
    const win = windowFor('hits')
    if ((await win.getAttribute('data-place')) !== 'float') await click('分段结算移为浮窗')
    const before = await win.boundingBox()
    const h = await win.locator('.rd-handle').boundingBox()
    await page.mouse.move(h.x + 40, h.y + 16)
    await page.mouse.down()
    await page.mouse.move(h.x + 40 + (before.x > width / 3 ? -196 : 196), h.y + 36, { steps: 10 })
    await page.mouse.up()
    assert.ok(Math.abs((await win.boundingBox()).x - before.x) > 120)
    await click('分段结算停靠右侧')
    assert.equal(await win.getAttribute('data-place'), 'right')
    if ((await page.locator('.rd').getAttribute('data-size')) === 'wide') {
      await click('分段结算停靠左侧')
      assert.equal(await win.getAttribute('data-place'), 'left')
    }
    await click('收起分段结算')
  }
  await click('重置布局')
  await slider.fill(String(aoe))
  for (const [id, name] of [
    ['state', '全场状态'],
    ['phases', '回合与时点'],
    ['summary', '本场汇总'],
  ]) {
    await click(name)
    await windowFor(id).waitFor()
    await fit()
    if (id === 'state') {
      const damage = await windowFor('state')
        .locator('.foe-monitor .touched .row small')
        .allInnerTexts()
      assert.equal(damage.length, 5)
      await shot(id)
      // 同一次合播在单敌详情和全场状态要保留相同落点。
      await page.locator('.rp-foe').first().click()
      const popup = page.locator('dialog[open] .foe-monitor .touched .row small')
      assert.equal(await popup.innerText(), damage[0])
      await page.keyboard.press('Escape')
      await btn('退出全屏').waitFor()
    }
    await click('收起' + name)
  }
  await click('重置布局')
  await page.keyboard.press('Escape')
  assert.equal(await ui.getAttribute('data-full'), null)
  assert.equal(await slider.inputValue(), String(aoe))
  await fit()
  await runs.quiet('分析窗与全屏')
  assert.deepEqual(errors, [])
  console.log(width, '分析窗、播放定位、全屏、无分段占位与尺寸稳定性通过')
  await page.close()
}
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (const w of [
      [1536, 864],
      [1024, 768],
      [390, 844],
      [320, 740],
    ])
      await run(browser, ...w)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
