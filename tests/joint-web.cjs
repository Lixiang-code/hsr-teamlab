const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8955').replace(/\/$/, '')
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  try {
    for (const width of [1360, 390]) {
      const p = await browser.newPage({ viewport: { width, height: 940 } })
      const workers = [],
        errors = [],
        uploads = []
      p.on('worker', (w) => workers.push(w.url()))
      p.on('pageerror', (e) => errors.push(e.message))
      p.on('request', (r) => {
        if (r.method() === 'POST') uploads.push(r.url())
      })
      const button = (name) => p.getByRole('button', { name, exact: true })
      await p.goto(root + '/?view=lab&tab=gold&lineup=wolf-aha&tier=0')
      await button('+2 金').click()
      await button('增加候选，联合选人').click()
      await p.getByLabel('队伍对比设置').waitFor()
      assert.equal(await button('+2 金').getAttribute('aria-pressed'), 'true')
      for (const name of ['花火', '阮·梅']) {
        await p.locator('.pool-add').click()
        await p.getByLabel('搜索候选角色').fill(name)
        await button(name).click()
        await button('加入候选').click()
      }
      await button('可投入项目').click()
      for (const box of await p.locator('.pool-invest-pick input').all()) {
        const name = await box.getAttribute('aria-label')
        const keep = name === '花火 · 星魂' || name === '阮·梅 · 星魂'
        if ((await box.isChecked()) !== keep) await box.click()
      }
      await p.getByLabel('比较关键金前后的遗器').uncheck()
      await button('应用范围').click()
      await p.getByLabel('推演预算', { exact: true }).selectOption('2')
      assert.equal(workers.length, 0)
      await p.evaluate(() => {
        window.changes = []
        const watch = new MutationObserver(() => {
          const el = document.querySelector('.joint-live progress')
          if (!el || !el.value || window.changes.at(-1)?.percent === el.value) return
          window.changes.push({ t: performance.now(), percent: el.value })
        })
        watch.observe(document.body, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ['value'],
        })
      })
      await p.getByRole('button', { name: /开始联合求解/ }).click()
      await p.getByLabel('联合求解结果').waitFor({ timeout: 180000 })
      const changes = await p.evaluate(() => window.changes)
      for (const [j, v] of changes.entries()) {
        if (j) assert.ok(v.percent >= changes[j - 1].percent)
        if (j >= 3) assert.ok(v.t - changes[j - 3].t >= 1000)
      }
      assert.ok(workers.length)
      assert.equal(await p.locator('.joint-boards button').count(), 4)
      const download = p.waitForEvent('download')
      await button('导出报告').click()
      const report = JSON.parse(readFileSync(await (await download).path(), 'utf8'))
      assert.equal(report.teams.length, 15)
      assert.ok(report.samples >= 2)
      assert.ok(report.teams.some((g) => g.paths.length === 0))
      for (const g of report.teams) {
        for (const path of g.paths)
          for (const step of path.spend)
            assert.ok(['1306', '1303'].includes(g.input.team[step.item.slot].id))
        for (const s of g.states) assert.equal(s.stats.n, report.samples)
      }
      assert.equal(report.simulations, report.configurations * report.samples)
      const active = workers.length
      await button('查看投入明细').click()
      await button('配装与行动').click()
      await p.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
      await button('+2 金').click()
      assert.equal(workers.length, active)
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      assert.deepEqual(errors, [])
      assert.deepEqual(uploads, [])
      await p.close()
      console.log(width, '选人加金联合试跑、进度与无额外计算的费用榜')
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
