const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const url = process.env.TEST_URL || 'http://127.0.0.1:8897'
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  const p = await b.newPage({ viewport: { width: 1370, height: 960 }, locale: 'zh-CN' })
  p.setDefaultTimeout(45000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text().slice(0, 120))
  })
  const shot = async (name) => {
    if (process.env.SCREENSHOTS)
      await p.screenshot({ path: process.env.SCREENSHOTS + '/' + name + '.png' })
  }
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const fit = async () =>
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '页面溢出')
  const runs = require('./battle-runs.cjs').manualRuns(p)
  await runs.ready
  const launch = async (selector, label, quick) => {
    await p.waitForTimeout(350)
    const response = await runs.launch(selector)
    assert.equal(response.precision > 0, quick, label + '后计算模式错误')
    return response
  }
  const bench = (label, quick) => launch('.config .launch', label, quick)
  const hall = (label, quick) => launch('.hall-launch', label, quick)
  const visible = (q) => p.locator(q).first().waitFor()
  try {
    await p.goto(url + '/?case=expectation&calc=fast')
    await bench('打开快速预估示例', true)
    await visible('.forecast-main')
    await p.getByText('解析期望', { exact: true }).waitFor()
    await fit()
    await shot('analytic')
    console.log('解析均值', await p.locator('.forecast-main strong').innerText())
    for (const width of [750, 390]) {
      await p.setViewportSize({ width, height: 865 })
      await fit()
      const box = await p
        .locator('.config .seg')
        .evaluateAll((es) => es.map((e) => e.getBoundingClientRect().top))
      assert.ok(Math.abs(box[1] - box[0]) >= 30, '计算方式被策略覆盖')
    }
    await p.locator('.forecast-main').scrollIntoViewIfNeeded()
    await shot('mobile-estimate')
    await btn('完整推演').click()
    await bench('切换至完整推演', false)
    await visible('.big')
    await fit()
    await btn('快速预估').click()
    const newReply = await bench('切换回快速预估', true)
    assert.equal((await newReply.json()).sides[0].runs, 1)
    await visible('.forecast-main')
    await btn('设为基准').click()
    const comparison = await bench('设为基准', true)
    assert.ok(comparison.request().postDataJSON().baseline)
    await p
      .getByText(/当前减基准/)
      .first()
      .waitFor()
    assert.equal(await p.locator('.forecast-side').count(), 2)
    await p.setViewportSize({ width: 1360, height: 1000 })
    await p.goto(url + '/?moc=1009&floor=12&calc=fast')
    await hall('打开混沌回忆预估', true)
    await visible('.forecast-rates')
    await p.locator('.forecast-rates').scrollIntoViewIfNeeded()
    await fit()
    await shot('hall-fast')
    await p.getByLabel('均值误差目标').selectOption('5')
    const changed = await hall('修改均值误差目标', true)
    const quick = await changed.json()
    assert.equal(quick.percent, 5)
    assert.ok(quick.sides.every((x) => x.mode === 'sample' && x.runs === quick.hall.n))
    await visible('.forecast-rates')
    await btn('完整推演').click()
    const rounds = p.getByLabel('推演预算', { exact: true })
    await rounds.selectOption('single')
    const original = await hall('切换混沌回忆至单场推演', false)
    const a = await original.json()
    assert.ok(a.rounds?.second)
    await visible('.hall-score')
    await p.locator('.hall-lineup button').last().click()
    await p.locator('dialog .eid-levels button').nth(1).click()
    await btn('应用配置').click()
    const req = await hall('应用下半配置', false)
    const body = req.request().postDataJSON()
    assert.equal(body.config.encounter.moc.side, 'lower')
    assert.equal(body.hall, undefined)
    await p
      .getByText(/复用上半/)
      .first()
      .waitFor()
    await rounds.selectOption('1')
    const refreshed = await hall('调整配对场数', false)
    assert.equal(refreshed.request().postDataJSON().hall.floor, 12)
    assert.deepEqual(refreshed.budget, { seconds: 1 })
    const timed = await refreshed.json()
    assert.equal(timed.rounds, undefined)
    assert.ok(timed.report.n >= 2)
    assert.equal(timed.report.n, timed.hall.lower.n)
    assert.equal(timed.report.n, timed.hall.summary.n)
    await visible('.hall-score')
    await p.setViewportSize({ width: 390, height: 840 })
    await btn('快速预估').click()
    await hall('手机切换快速预估', true)
    await visible('.forecast-rates')
    await fit()
    await p.locator('.forecast-rates').scrollIntoViewIfNeeded()
    await shot('mobile-hall')
    await runs.quiet('结束预估与配对')
    assert.deepEqual(errors, [])
    console.log('桌面、平板、手机，显式开始、解析期望、误差切换、固定配对复用、预算切换失效通过')
  } catch (e) {
    console.error(p.url(), errors)
    await shot('perf-fail')
    throw e
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
