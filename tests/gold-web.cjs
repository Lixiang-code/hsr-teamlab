// 必须由维护者在允许执行浏览器负载时显式运行。
const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const base = (process.env.TEST_URL || 'http://127.0.0.1:8955').replace(/\/$/, '')
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  try {
    for (const width of [1360, 390]) {
      const p = await browser.newPage({
        viewport: { width, height: 940 },
        colorScheme: width === 390 ? 'dark' : 'light',
      })
      p.setDefaultTimeout(30000)
      const workers = [],
        errors = [],
        uploads = []
      p.on('worker', (w) => workers.push(w.url()))
      p.on('pageerror', (e) => errors.push(e.message))
      p.on('request', (r) => {
        if (r.method() === 'POST') uploads.push(r.url())
      })
      const btn = (name) => p.getByRole('button', { name, exact: true })
      const download = async (name) => {
        const file = p.waitForEvent('download')
        await btn(name).click()
        return JSON.parse(fs.readFileSync(await (await file).path(), 'utf8'))
      }
      await p.goto(base + '/?view=team&lineup=rush-luna-astra&tier=0')
      await btn('加金推荐').click()
      await p.getByLabel('阵容加金推荐').waitFor()
      await btn('+2 金').click()
      await btn('+1 金').click()
      await btn('+2 金').click()
      await p.getByLabel('允许光锥升叠影').uncheck()
      await p.getByLabel('推演预算', { exact: true }).selectOption('5')
      // 固定饮月 E0→E2，确认费用终点而非依赖一金的排名。
      const options = p.locator('.gold-picks button')
      for (const choice of await options.all()) {
        const active = (await choice.getAttribute('aria-pressed')) === 'true'
        const wanted = (await choice.getAttribute('aria-label')).includes('饮月 · 星魂')
        if (active !== wanted) await choice.click()
      }
      await p.waitForTimeout(200)
      assert.equal(workers.length, 0)
      await p.getByRole('button', { name: /开始试跑 · 1 种分配/ }).click()
      await p.getByLabel('阵容加金报告').waitFor()
      assert.ok(workers.length)
      const report = await download('导出报告')
      assert.equal(report.request.coins, 2)
      assert.equal(report.ranked.length, 1)
      const best = report.ranked[0]
      assert.ok(report.samples >= 2)
      assert.equal(report.states[best.paid].team[0].eidolon, 2)
      assert.equal(report.states[best.paid].team[0].cone, report.request.input.team[0].cone)
      assert.ok(best.rules.some((r) => r.id === '1213'))
      assert.ok(report.states.every((s) => s.stats.n === report.samples && s.units.length === 4))
      assert.ok(best.pairs.length >= 2)
      await btn('看配装与试跑明细').click()
      await btn('前后试跑').click()
      assert.match(await p.locator('.gold-detail').innerText(), /仅换同款遗器/)
      await btn('关键金依据').click()
      assert.match(await p.locator('.gold-detail').innerText(), /逆鳞/)
      await btn('配装变化').click()
      const q = await download('导出这组配置')
      assert.equal(q.config.team[0].eidolon, 2)
      assert.equal(q.baseline.team[0].eidolon ?? 0, 0)
      assert.equal(q.config.samples, report.samples)
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      await btn('带到挑战对照').click()
      await p.locator('.battle-start').waitFor()
      assert.deepEqual(uploads, [])
      assert.deepEqual(errors, [])
      console.log(width, '两金终点、换装对照、导出与载入，未点击不派发')
      await p.close()
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
