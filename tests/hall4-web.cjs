const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { manualRuns } = require('./web.cjs')
const root = process.env.TEST_URL || 'http://127.0.0.1:8897'
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (const width of [1360, 390]) {
      const p = await browser.newPage({ viewport: { width, height: 920 }, locale: 'zh-CN' })
      const errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      p.setDefaultTimeout(90000)
      const { open, quiet, launch } = manualRuns(p)
      const button = (name) => p.getByRole('button', { name, exact: true })
      const season = p.getByLabel('混沌期数')
      const fit = async (label) =>
        assert.ok(
          await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
          label + '出现横向溢出',
        )
      await open(root + '/?moc=1037&floor=12&starward=1', '.hall-launch')
      assert.equal(await p.locator('.hall-side').count(), 3)
      assert.match(await p.locator('.hall-period').innerText(), /45 轮/)
      assert.match(await p.locator('.hall-side').last().innerText(), /污染 3/)
      await p.getByLabel('推演预算', { exact: true }).selectOption('single')
      await button('常规双队').click()
      assert.equal(await p.locator('.hall-side').count(), 2)
      assert.match(await p.locator('.hall-period').innerText(), /30 轮/)
      await button('星启三队').click()
      await button('3.x 示例队伍').click()
      assert.ok(await p.locator('.hall-launch').isEnabled())
      await button('4.x 示例队伍').click()
      await fit('星启第三队')
      await quiet('切换星启、载入示例与预算')
      const downloaded = p.waitForEvent('download')
      await button('导出').click()
      const file = await downloaded
      await season.selectOption('1030')
      assert.equal(await p.locator('.hall-side').count(), 2)
      assert.equal(await button('星启三队').count(), 0)
      await p.locator('.hall-controls input[type=file]').setInputFiles(await file.path())
      await p.waitForFunction(() => document.querySelectorAll('.hall-side').length === 3)
      await quiet('导入星启三队')
      const result = await launch('.hall-launch')
      const body = await result.json()
      assert.ok(body.report && body.hall.lower && body.hall.third)
      assert.equal(body.hall.summary.n, 1)
      assert.equal(body.rounds.third.length, 1)
      await p.locator('.hall-score').waitFor()
      assert.match(await p.locator('.hall-evidence').innerText(), /棱彩星率/)
      await p.locator('.hall-replay .seg button').nth(2).click()
      await p.locator('.eventMain').first().waitFor()
      await fit('第三队回放')
      if (width === 1360) {
        await button('快速预估').click()
        await p.getByLabel('均值误差目标').selectOption('5')
        const r = await launch('.hall-launch')
        const report = await r.json()
        assert.equal(report.sides.length, 3)
        assert.equal(report.hall.rainbow.n, report.hall.n)
        await p.locator('.forecast-rates').waitFor()
        assert.match(await p.locator('.forecast-rates').innerText(), /同场棱彩星率/)
      }
      await button('第 11 层').click()
      assert.equal(await p.locator('.hall-side').count(), 2)
      await quiet('切层收起星启第三队')
      await fit('切换常规')
      assert.deepEqual(errors, [])
      console.log(width, '星启三队、显式启动、导入导出、污染标记、独立回放与计分通过')
      await p.close()
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
