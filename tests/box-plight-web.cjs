const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const url = process.env.TEST_URL || 'http://127.0.0.1:8897'
const key = 'hsr.teamlab.personal-box.v1'
const session = {
  box: {
    version: 1,
    full: false,
    heroes: Object.fromEntries(
      ['1514', '1515', '1512', '1217'].map((id) => [id, { eidolon: 0, exRank: false }]),
    ),
    cones: { 23066: { 1: 1 } },
  },
  tab: 'hero',
  hero: { index: 0, checked: [], mode: 'manual' },
  cone: { index: 0, checked: [] },
  finished: true,
}

async function test(browser) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 900 },
    locale: 'zh-CN',
    hasTouch: true,
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => page.getByRole('button', { name, exact: true }).first()
  const include = page.getByRole('checkbox', { name: '含绝境', exact: true })
  const only = page.getByRole('checkbox', { name: '仅算抽后 BOX', exact: true })
  await page.clock.setFixedTime(new Date('2026-12-31T10:00:00+08:00'))
  await page.addInitScript(
    ({ key, session }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(session))
      window.jobs = []
      const post = Worker.prototype.postMessage
      Worker.prototype.postMessage = function (data, ...args) {
        if (data.type === 'run') window.jobs.push(data.input.lists.map((l) => l[0]?.target.id))
        if (data.type === 'warp')
          window.jobs.push([
            data.input.nodes.map((t) => t.id).join('/'),
            data.input.plightAfterOnly,
            data.input.beforeLists.length,
          ])
        return post.call(this, data, ...args)
      }
    },
    { key, session },
  )
  const jobs = () => page.evaluate(() => window.jobs)
  const fit = async () =>
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  try {
    await page.goto(url + '/?view=box')
    await btn('我的攻略').click()
    await btn('异相仲裁').click()
    const scope = page.getByLabel('挑战范围')
    await scope.selectOption({ label: '王棋' })
    assert.equal(await include.isChecked(), false)
    await include.check()
    await page.locator('.bpg-choices button[data-depth="quick"]').click()
    await page.locator('.bpg-research .primary').click()
    await page.getByText(/绝境 · 快速试算完成/).waitFor({ timeout: 80000 })
    assert.deepEqual(await jobs(), [['king-48-normal'], ['king-48-plight']])
    await page.locator('.bpg-results').getByRole('button', { name: '绝境', exact: true }).click()
    await page.locator('.bpg-team[data-source="local"]').first().waitFor()
    await fit()
    await include.uncheck()
    assert.equal(
      await page.locator('.bpg-results').getByRole('button', { name: '绝境', exact: true }).count(),
      0,
    )
    await btn('虚空抽卡').click()
    assert.equal(await include.isChecked(), false)
    const mode = page.getByLabel('比较玩法')
    await mode.selectOption('king')
    assert.equal(await only.count(), 0)
    await include.check()
    assert.equal(await only.isChecked(), false)
    await only.check()
    await btn('艾莲').click()
    await fit()
    await include.uncheck()
    await page.getByLabel('比较范围').selectOption('trio')
    await btn('计算收益').click()
    await btn('重新比较').waitFor({ timeout: 150000 })
    assert.deepEqual((await jobs()).slice(2), [
      ['peak-12-1/peak-12-2/peak-12-3', false, 3],
      ['king-48-normal', false, 1],
    ])
    await include.check()
    await only.check()
    await btn('重新比较').click()
    await page
      .locator('.warp-result')
      .filter({ hasText: '仅抽后' })
      .first()
      .waitFor({ timeout: 120000 })
    await btn('重新比较').waitFor()
    const all = await jobs()
    assert.deepEqual(all.slice(-3), [
      ['peak-12-1/peak-12-2/peak-12-3', false, 3],
      ['king-48-normal', false, 1],
      ['king-48-plight', true, 0],
    ])
    const plight = page.locator('.warp-result').last()
    assert.match(await plight.innerText(), /未试算/)
    await plight.locator('summary').click()
    assert.equal(await plight.locator('.warp-node').count(), 1)
    assert.doesNotMatch(await plight.innerText(), /新凑齐|整套同号对照/)
    await fit()
    await page.reload()
    await page.getByText(/已恢复上次比较/).waitFor()
    assert.ok((await include.isChecked()) && (await only.isChecked()))
    assert.deepEqual(await jobs(), [])
    await mode.selectOption('plight')
    // 绝境与全模式中的这一组相同，切换范围可直接恢复。
    await btn('重新比较').waitFor()
    assert.deepEqual(await jobs(), [])
    await btn('重新比较').click()
    await btn('重新比较').waitFor({ timeout: 60000 })
    assert.deepEqual(await jobs(), [['king-48-plight', true, 0]])
    await only.uncheck()
    await btn('计算收益').click()
    await btn('重新比较').waitFor({ timeout: 60000 })
    assert.deepEqual((await jobs()).at(-1), ['king-48-plight', false, 1])
    assert.doesNotMatch(await plight.innerText(), /未试算/)
    await page.setViewportSize({ width: 320, height: 800 })
    await fit()
    await page.setViewportSize({ width: 1360, height: 960 })
    await fit()
    assert.deepEqual(errors, [])
    console.log('绝境独立排队、三骑士分组、抽后单算、仅绝境、双向、重开和布局均通过')
  } catch (e) {
    console.log(errors, await jobs(), (await page.locator('body').innerText()).slice(-610))
    throw e
  } finally {
    await page.close()
  }
}
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    await test(b)
  } finally {
    await b.close()
  }
})()
