const { chromium } = require('playwright-core')
const { manualRuns } = require('./web.cjs')
const assert = require('node:assert/strict')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8931').replace(/\/$/, '')
;(async () => {
  const browser = await chromium.launch({
    executablePath: '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  try {
    for (const width of [1360, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 952 }, locale: 'zh-CN' })
      page.setDefaultTimeout(16000)
      const workers = [],
        errors = []
      page.on('worker', (w) => workers.push(w.url()))
      page.on('pageerror', (e) => errors.push(e.message))
      const { open, launch, quiet } = manualRuns(page)
      const button = (name) => page.getByRole('button', { name, exact: true })
      const modal = page.locator('dialog[open]')
      const details = page.locator('.relic-options')
      await open(root + '/?view=bench')
      await button('全队配装').click()
      await modal.locator('.relic-grades button').first().click()
      await button('应用全队配装').click()
      await quiet('全队一键低档')
      assert.equal(await page.locator('.members .member').filter({ hasText: '遗器 · 低' }).count(), 4)
      assert.ok(
        (await page
          .locator('.ready-stats')
          .getByText(/^\d+\.\d%$/)
          .count()) >= 8,
      )
      await page.locator('.member').nth(1).click()
      assert.match(await modal.locator('.relic-total').innerText(), /隧洞 220 · 位面 180/)
      await details.locator('summary').click()
      for (const [name, num] of [
        ['目标套装总件数', 800],
        ['自塑尘脂', 5],
        ['变量骰子', 1],
        ['干涉密钥', 2],
      ]) {
        await page.getByLabel(name, { exact: true }).fill(String(num))
      }
      assert.ok(await button('计算并填入').isDisabled())
      await page.getByLabel('干涉密钥', { exact: true }).fill('1')
      await modal.getByLabel('手动分配两个副本').check()
      await page.getByLabel('隧洞件数', { exact: true }).fill('540')
      await quiet('只编辑预算')
      assert.equal(workers.length, 0)
      await button('计算并填入').click()
      await modal.locator('.relic-pending').waitFor({ state: 'hidden' })
      assert.equal(workers.length, 1)
      assert.match(await modal.locator('.relic-total').innerText(), /隧洞 540 · 位面 260/)
      assert.ok(await modal.evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
      await button('应用配置').click()
      await open(root + '/?view=bench')
      await page.locator('.member').nth(1).click()
      assert.match(await modal.locator('.relic-total').innerText(), /隧洞 540 · 位面 260/)
      assert.equal(workers.length, 1)
      const sp = page.getByLabel('固定速度', { exact: true })
      const raw = Number(await sp.getAttribute('title'))
      assert.equal(await sp.inputValue(), raw.toFixed(1))
      await sp.focus()
      assert.equal(Number(await sp.inputValue()), raw)
      await sp.blur()
      await button('应用配置').click()
      await page.getByLabel('推演预算', { exact: true }).selectOption('single')
      const res = await launch()
      const t = res.request().postDataJSON().config.team
      assert.deepEqual(
        t.map((u) => u.relicFit.grade),
        ['低', '自定义', '低', '低'],
      )
      assert.deepEqual(t[1].relicFit.budget, { total: 800, resin: 5, dice: 1, keys: 1, outer: 540 })
      assert.equal(t[1].spd, raw)
      assert.equal(t[1].relicFit.packed.values.length, 72)
      assert.deepEqual(errors, [])
      console.log(
        width,
        '全队低档、自选两池、自塑骰子与密钥、编辑无后台计算、刷新保留原小数、手动提交通过',
      )
      await page.close()
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
