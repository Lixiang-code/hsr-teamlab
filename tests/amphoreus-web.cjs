const { chromium } = require('playwright-core')
const { manualRuns } = require('./web.cjs')
const assert = require('node:assert/strict')
const path = require('node:path')
const root = process.env.TEST_URL || 'http://127.0.0.1:8897'
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (const width of [1360, 390]) {
      const page = await b.newPage({ viewport: { width, height: 900 }, locale: 'zh-CN' })
      const errors = []
      page.setDefaultTimeout(16000)
      page.on('pageerror', (e) => errors.push(e.message))
      const { open, single, quiet } = manualRuns(page)
      const button = (name) => page.getByRole('button', { name, exact: true })
      const check = async (key) => {
        const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
        assert.ok(extra <= 1, key + ' 横向溢出 ' + extra)
        if (process.env.SCREENSHOTS)
          await page
            .locator('.enc-frame')
            .first()
            .screenshot({ path: path.join(process.env.SCREENSHOTS, key + '-' + width + '.png') })
      }
      await open(root + '/?case=garment')
      await button('资料库').click()
      const versions = page.getByLabel('上线版本')
      await versions.selectOption('3.x')
      for (const [index, count] of [18, 35, 12].entries()) {
        await page.locator('.lib-tabs button').nth(index).click()
        assert.equal(await page.locator('.lib-row').count(), count)
      }
      await page.locator('.lib-tabs button').first().click()
      await versions.selectOption('3.3')
      assert.equal(await page.locator('.lib-row').count(), 2)
      await page.locator('.lib-row').filter({ hasText: '风堇' }).first().click()
      await page.getByText('忆灵 · 小伊卡', { exact: true }).waitFor()
      await quiet('三个版本范围与忆灵条目无计算')
      await open(root + '/?case=garment')
      await page.locator('.members .member').first().click()
      await page.getByLabel('选择角色').selectOption('1413')
      await page.locator('dialog .eid-levels button').last().click()
      await button('应用配置').click()
      await quiet('修改记忆角色与星魂')
      for (const [key, needle] of [
        ['garment', '衣匠'],
        ['netherwing', '死龙'],
        ['memoria', '小伊卡'],
        ['evernight', '长夜'],
        ['irontomb', ''],
      ]) {
        await open(root + '/?case=' + key)
        const resp = await single()
        const report = (await resp.json()).report
        await page.locator('.eventMain').first().waitFor()
        if (needle) {
          const sprite = page.getByLabel(needle + '的忆灵状态', { exact: true })
          await sprite.waitFor()
          assert.match(await sprite.innerText(), /生命/)
        }
        if (key === 'garment')
          assert.match(await page.locator('.eventMain').first().innerText(), /连携/)
        if (key === 'memoria') assert.ok(report.first.events.some((e) => e.frame?.memos?.length === 4))
        if (key === 'irontomb') assert.equal(report.first.combat.phases?.length, 2)
        await check(key)
        await page.getByTitle('下一步', { exact: true }).click()
        await quiet('忆灵回放 ' + key)
      }
      assert.deepEqual(errors, [])
      console.log(width, '目录筛选、记忆角色编辑、独立行动与受击区域、铁墓三阶段、显式启动均通过')
      await page.close()
    }
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
