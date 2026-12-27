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
      for (const [key, match] of [
        ['interpret', '解读 42 层'],
        ['disclosure', '学者减防'],
        ['peerage', '爵位 · 奇袭'],
        ['cipher', '清账 · 5/5'],
        ['verses', '德谬歌 · 赠诗'],
        ['memoria', '花与箭（真我）'],
        ['rainbow', '酷阳'],
        ['irontomb', '声援'],
      ]) {
        await open(root + '/?case=' + key)
        const iron = key === 'irontomb',
          boss = iron || key === 'rainbow'
        if (boss) {
          await page.locator('button.env').click()
          await page.getByLabel((iron ? '铁墓支援' : '虹彩援护') + '校准').selectOption('record')
          await page.getByLabel(iron ? '前两阶段单体冰伤' : '初始虹彩 %').fill(iron ? '25000' : '150')
          if (iron) await page.getByLabel('首次等待 AV').fill('5')
          await quiet('设置支援数值')
          assert.ok(
            await page
              .locator('.foe-option')
              .first()
              .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
          )
          await button('应用').click()
          await quiet('应用敌方记录')
        }
        const res = await single()
        const data = (await res.json()).report.first
        const raw = JSON.stringify(data)
        assert.ok(raw.includes(match), key + ' 缺 ' + match)
        if (boss) {
          const spec = res.request().postDataJSON().config.encounter.waves[0][0]
          if (iron) {
            assert.equal(spec.ironAid.single, 25000)
            assert.equal(spec.ironAid.first, 5)
            assert.ok(data.events.some((x) => x.damage > 0 && x.reason.includes('冰属性支援')))
          } else assert.equal(spec.rainbow.initial, 150)
        }
        if (key === 'memoria' || key === 'verses') {
          const gifts = data.events.filter((x) => x.action === '德谬歌 · 赠诗').map((x) => x.target)
          if (key === 'memoria') assert.deepEqual(gifts, ['遐蝶', '长夜月'])
          else assert.deepEqual(gifts.slice(0, 2), ['大黑塔', '大黑塔'])
        }
        await page.locator('.eventMain').first().waitFor()
        if (key === 'disclosure') {
          if (await page.locator('.hits-root:not([open])').count())
            await page.locator('.hits-root summary').click()
          assert.match(await page.locator('.hits-root').innerText(), /学者减防/)
        }
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1),
          key + ' 横向溢出',
        )
        await quiet(key)
      }
      assert.deepEqual(errors, [])
      console.log(width, '分段、爵位、清账、两种赠诗、周本参数与显式启动通过')
      await page.close()
    }
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
