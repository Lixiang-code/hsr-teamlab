const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const path = require('node:path')
const { manualRuns, assertSummary, referenceSummary } = require('./battle-runs.cjs')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8953').replace(/\/$/, '')
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  try {
    const p = await b.newPage({ viewport: { width: 1360, height: 980 }, locale: 'zh-CN' })
    const { open, quiet, launch } = manualRuns(p)
    const failures = []
    p.on('pageerror', (e) => failures.push(e.message))
    p.on('request', (req) => {
      if (req.method() === 'POST') failures.push(req.url())
    })
    await p.addInitScript(() => {
      window.Worker = class extends Worker {
        constructor(...args) {
          super(...args)
          if (args[1]?.name === 'hsr-battle')
            this.addEventListener('message', ({ data }) => {
              if (data.type === 'result') window.elapsed = performance.now() - window.t0
            })
        }
        postMessage(...args) {
          window.t0 = performance.now()
          return super.postMessage(...args)
        }
      }
    })
    await p.route('**/api/**', (r) => r.abort())
    p.setDefaultTimeout(30000)
    const shot = async (name) => {
      await p.waitForTimeout(250)
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      if (process.env.SCREENSHOTS)
        await p.screenshot({ path: path.join(process.env.SCREENSHOTS, 'budget-' + name + '.png') })
    }
    const pick = p.getByLabel('推演预算', { exact: true })
    const options = Array.from({ length: 10 }, (_, i) => String(i + 1)).concat('1000')
    const values = () => pick.locator('option').evaluateAll((els) => els.map((e) => e.value))
    await open(
      root + '/?view=challenge&lineup=rush-luna-fox&tier=1&target=hall-1037-upper&compare=sustain',
      '.battle-start',
    )
    assert.equal(await pick.inputValue(), '2')
    assert.deepEqual(await values(), [...options, 'single'])
    await shot('desktop')
    await p.getByRole('button', { name: '说明 · 限时与补足样本' }).click()
    await p.locator('dialog[open]').last().waitFor()
    assert.match(await p.locator('dialog[open]').last().innerText(), /32 场/)
    await p.keyboard.press('Escape')
    for (const n of ['1000', '10', '1']) await pick.selectOption(n)
    await quiet('浏览预算和切换')
    const pair = await launch('.battle-start .primary')
    const elapsed = await p.evaluate(() => window.elapsed)
    const v = await pair.json()
    assert.deepEqual(pair.budget, { seconds: 1 })
    assertSummary(v.report)
    assert.equal(v.reference.n, v.report.n)
    assert.equal(v.paired.both + v.paired.neither + v.paired.nowOnly + v.paired.baseOnly, v.report.n)
    const ref = referenceSummary(pair.query, v.report.n)
    assert.deepEqual(v, JSON.parse(JSON.stringify(ref)))
    assert.ok(elapsed < 3500, '一秒预算的双方案超出共同补时上限')
    console.log(
      '双方案共用 1 秒，各',
      v.report.n,
      '场，合计',
      Math.round(elapsed),
      'ms，按实际场数复算相同',
    )
    await p.getByRole('button', { name: '调整挑战' }).first().click()
    await pick.selectOption('single')
    await quiet('临时切单场')
    await open(root + '/?view=speed&lineup=wolf-aha', '.pace-run')
    assert.equal(await pick.inputValue(), '1')
    assert.deepEqual(await values(), options)
    await pick.selectOption('10')
    await p.setViewportSize({ width: 390, height: 860 })
    await pick.scrollIntoViewIfNeeded()
    await shot('phone')
    await quiet('配速切换预算')
    await open(root + '/?case=expectation&calc=fast')
    assert.equal(await pick.inputValue(), '10')
    const instant = await launch()
    const quick = await instant.json()
    assert.equal(quick.sides[0].runs, 1)
    assert.equal(quick.sides[0].mode, 'analytic')
    const ms = await p.evaluate(() => window.elapsed)
    assert.ok(ms < 7000)
    console.log('10 秒预算的解析预估只算一次，用时', Math.round(ms), 'ms')
    await pick.selectOption('2')
    await open(root + '/?view=lab', '.laboratory')
    assert.equal(await pick.inputValue(), '2')
    assert.deepEqual(await values(), options)
    await p.getByRole('button', { name: '多队分配', exact: true }).click()
    assert.equal(await pick.inputValue(), '2')
    assert.deepEqual(await values(), options)
    await quiet('多环境与分队不自动运行')
    assert.deepEqual(failures, [])
    console.log('默认、秒数下拉、固定千场、单场隔离、跨页偏好与无上传检查通过')
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
