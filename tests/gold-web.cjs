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
    for (const width of (process.env.W || '1360,390').split(',').map(Number)) {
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
      const assistant = p.getByRole('dialog', { name: '加金助手', exact: true })
      const main = p.locator('.gold-assistant')
      const here = p.url()
      await btn('加金助手').click()
      await assistant.waitFor()
      await p.getByLabel('阵容加金推荐').waitFor()
      assert.equal(p.url(), here)
      await btn('说明 · 一金怎么算').click()
      await p.getByRole('dialog', { name: '一金怎么算', exact: true }).waitFor()
      await p.keyboard.press('Escape')
      await assistant.waitFor()
      await assistant.getByRole('button', { name: '调整配装', exact: true }).click()
      await p.locator('.equipment-area').waitFor()
      await main.waitFor({ state: 'detached' })
      const equipment = p.url()
      assert.equal(new URL(equipment).searchParams.get('view'), 'gear')
      await btn('加金助手').click()
      await assistant.waitFor()
      await btn('+2 金').click()
      await btn('换关卡').click()
      const picker = p.getByRole('dialog', { name: '选择挑战关卡', exact: true })
      await picker.waitFor()
      await p.keyboard.press('Escape')
      await assistant.waitFor()
      assert.equal(await btn('+2 金').getAttribute('aria-pressed'), 'true')
      await btn('换关卡').click()
      await picker.getByRole('button', { name: '载入关卡' }).click()
      await assistant.waitFor()
      assert.equal(await btn('+2 金').getAttribute('aria-pressed'), 'true')
      assert.equal(p.url(), equipment)
      const bad = await main.evaluate((d) => {
        const nodes = [d, ...d.querySelectorAll('.gold-scroll,.gold-view,.gold-inputs,.gold-actions')]
        return nodes.filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.className)
      })
      assert.deepEqual(bad, [])
      const run = main.locator('.gold-run .primary')
      assert.ok(await run.evaluate((x) => x.getBoundingClientRect().bottom <= innerHeight))
      if (process.env.SCREENSHOTS) {
        fs.mkdirSync(process.env.SCREENSHOTS, { recursive: true })
        await p.screenshot({
          path: process.env.SCREENSHOTS + '/gold-' + width + '.png',
          animations: 'disabled',
        })
      }
      await assistant.getByRole('button', { name: '调整配装', exact: true }).click()
      await main.waitFor({ state: 'detached' })
      assert.equal(p.url(), equipment)
      assert.deepEqual(workers, [])
      if (process.env.GOLD_UI_ONLY) {
        await p.goto(base + '/?view=lab&tab=gold&lineup=wolf-aha&tier=0')
        await assistant.waitFor()
        await btn('+2 金').click()
        await btn('增加候选，联合选人').click()
        await p.getByLabel('队伍对比设置').waitFor()
        assert.equal(await btn('+2 金').getAttribute('aria-pressed'), 'true')
        assert.deepEqual(workers, [])
        assert.deepEqual(errors, [])
        assert.deepEqual(uploads, [])
        await p.close()
        console.log(width, '队伍与配装入口、切关、说明、关闭、旧链接和联合选人通过')
        continue
      }
      await btn('加金助手').click()
      await assistant.waitFor()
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
      await main.waitFor({ state: 'detached' })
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
