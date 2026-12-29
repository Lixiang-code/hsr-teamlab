const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const path = require('node:path')
const { manualRuns, referenceSummary } = require('./battle-runs.cjs')
const base = process.env.TEST_URL || 'http://127.0.0.1:8931'
const data = require('../public/evidence.json')
;(async () => {
  const browser = await chromium.launch({
    executablePath: '/usr/bin/chromium-browser',
    args: ['--no-sandbox'],
  })
  try {
    for (const width of [1360, 390]) {
      const p = await browser.newPage({ viewport: { width, height: 980 } })
      const errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      const { open, quiet, launch } = manualRuns(p)
      const sel = p.getByLabel('数值显示', { exact: true })
      const c = data.rows.find((x) => x.key === 'silver-高-单体')
      await open(base + '/?view=evidence&study=' + encodeURIComponent(c.key), '.ev-metrics')
      const score = p.locator('.ev-outcome')
      assert.equal(await sel.inputValue(), 'detail')
      assert.ok((await score.innerText()).includes(Math.round(c.a.damage300).toLocaleString('zh-CN')))
      await sel.selectOption('han')
      await p.getByText('1240万', { exact: true }).first().waitFor({ timeout: 5000 })
      await sel.selectOption('latin')
      assert.match(await score.innerText(), /12\.4M/)
      await quiet('数值切换')
      await p.reload()
      await p.locator('.ev-metrics').waitFor()
      assert.equal(await sel.inputValue(), 'latin')
      for (const w of width === 390 ? [320, 360, 390, 768, 851, 930, 955, 1021, 1110, 390] : [1360]) {
        await p.setViewportSize({ width: w, height: 980 })
        const overflow = await p.evaluate(
          () =>
            document.documentElement.scrollWidth > innerWidth + 1 ||
            document.querySelector('.client-inner').scrollWidth > innerWidth + 1,
        )
        assert.equal(overflow, false, '导航或证据页横向溢出 ' + w)
      }
      await p.getByRole('button', { name: '载入两套配置' }).click()
      const res = await launch()
      const r = await res.json()
      const expected = referenceSummary(res.query, r.report.n)
      const current = expected.report.damage300.mean
      assert.equal(r.report.damage300.mean, current)
      assert.equal(r.reference.damage300.mean, expected.reference.damage300.mean)
      assert.equal(r.delta300.mean, expected.delta300.mean)
      const compact = (n) => n.toLocaleString('zh-CN', { maximumFractionDigits: 1, useGrouping: false })
      const metric = p.locator('.damage300-summary')
      await metric.waitFor()
      assert.ok((await metric.innerText()).includes(compact(current / 1e6) + 'M'))
      await sel.selectOption('han')
      assert.ok((await metric.innerText()).includes(compact(current / 1e4) + '万'))
      assert.match(await p.locator('.damage300-comparison').innerText(), /万/)
      if (process.env.SCREENSHOTS)
        await p.screenshot({ path: path.join(process.env.SCREENSHOTS, 'numbers' + width + '.png') })
      await sel.selectOption('detail')
      assert.ok((await metric.innerText()).includes(Math.round(current).toLocaleString('zh-CN')))
      await quiet('有报告时换显示不重跑')
      const fresh = await p.getByRole('button', { name: '快速预估' }).click()
      const e = await launch()
      const prediction = await e.json()
      assert.ok(prediction.sides[0].damage300.mean > 0)
      await p.locator('.damage300-forecast').first().waitFor()
      await sel.selectOption('han')
      assert.match(await p.locator('.damage300-forecast').first().innerText(), /万/)
      await quiet('预估数值切换')
      assert.deepEqual(errors, [])
      console.log(width, '详情、万亿、K/M/G、刷新、前300 行动值、批量配对和快速预估通过')
      await p.close()
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
