const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { manualRuns } = require('./web.cjs')
const url = process.env.TEST_URL || 'http://127.0.0.1:8897'
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (const width of [1360, 390]) {
      const p = await b.newPage({ viewport: { width, height: 910 }, locale: 'zh-CN' })
      const errors = []
      p.setDefaultTimeout(12000)
      p.on('pageerror', (e) => errors.push(String(e)))
      const { open, single, quiet } = manualRuns(p)
      await open(url + '/?case=exo-break')
      const button = (name) => p.getByRole('button', { name, exact: true })
      await button('资料库').click()
      await p.getByLabel('上线版本').selectOption('2.x')
      assert.equal(await p.locator('.lib-row').count(), 20)
      await p.locator('.lib-row').filter({ hasText: '黄泉' }).first().click()
      await p.getByLabel('上线版本').selectOption('2.7')
      assert.equal(await p.locator('.lib-row').count(), 2)
      await quiet('切换资料版本与角色')
      await open(url + '/?case=exo-break')
      await single()
      await p.locator('.eventMain').waitFor()
      for (
        let i = 0;
        i < 9 && !(await p.locator('.eventMain').getByText('强化战技', { exact: true }).count());
        i++
      )
        await p.getByTitle('下一步', { exact: true }).click()
      assert.match(await p.locator('.hits-root').innerText(), /虚韧性击破/)
      assert.match(await p.locator('.hits-root').innerText(), /超击破/)
      await quiet('分段回放')
      await open(url + '/?case=shared-stage')
      await single()
      await p.locator('.foe-monitor').first().waitFor()
      assert.equal(await p.locator('.foe-monitor section').count(), 3)
      assert.match(await p.locator('.foe-monitor').innerText(), /共享生命/)
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      assert.ok(overflow <= 1, '页面横向溢出 ' + overflow)
      await quiet('共享生命回放')
      await open(url + '/?case=flying')
      await single()
      await p.locator('.eventMain').waitFor()
      await quiet('追击队')
      for (const [key, steps, check] of [
        ['crimson', 4, /雷心 6/],
        ['foxian', 1, /狐祈减防/],
      ]) {
        await open(url + '/?case=' + key)
        await single()
        await p.locator('.eventMain').waitFor()
        for (let k = 0; k < steps; k++) await p.getByTitle('下一步', { exact: true }).click()
        assert.match(await p.locator('.hits-root').innerText(), check)
        await quiet(key + ' 逐段结算')
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1))
      }
      for (const key of ['hoolay-clock', 'shadow-parts']) {
        await open(url + '/?case=' + key)
        const result = await (await single()).json()
        assert.ok(result.report.first.combat.phases.length >= 1)
        await quiet(key + ' 首领转阶段')
      }
      assert.deepEqual(errors, [])
      await p.close()
      console.log(width, '资料库筛选、手动触发、五段削韧、共享生命、追击队、雷心、狐祈、首领通过')
    }
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
