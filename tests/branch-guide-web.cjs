const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const url = process.env.TEST_URL || 'http://127.0.0.1:8955'
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-gpu'],
  })
  try {
    for (const width of [1360, 390]) {
      const p = await b.newPage({
        viewport: { width, height: 950 },
        colorScheme: width === 390 ? 'dark' : 'light',
      })
      const errors = [],
        worker = []
      p.on('pageerror', (e) => errors.push(e.message))
      p.on('worker', (w) => worker.push(w.url()))
      p.setDefaultTimeout(15000)
      const btn = (name) => p.getByRole('button', { name, exact: true })
      await p.goto(url + '/?view=gear&lineup=cast-poem&tier=1')
      const choices = p.getByRole('group', { name: '配装定位', exact: true })
      await choices.waitFor()
      assert.equal(await choices.locator('button').count(), 5)
      const feet = p.locator('.relic-board .rb-slot').nth(3)
      await btn('救世主 · 速度鞋').click()
      assert.match(await feet.innerText(), /速度/)
      await btn('救世主 · 超月配速').click()
      assert.match(await feet.innerText(), /生命/)
      await btn('救世主 · 翁瓦克').click()
      assert.match(await feet.innerText(), /速度/)
      await p.locator('.party-tabs button').nth(1).click()
      await btn('忆灵辅助 · 速度鞋').click()
      assert.match(await feet.innerText(), /速度/)
      await btn('主攻 · 翁瓦克').click()
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      await p.goto(url + '/?view=challenge&lineup=cast-poem')
      for (const [name, count, old] of [
        ['虚构叙事', 28, '2003'],
        ['末日幻影', 23, '3002'],
        ['混沌回忆', 46, '117'],
      ]) {
        await btn(name).click()
        await btn('历期资料').click()
        const season = p.getByLabel('资料赛期')
        await season.waitFor()
        assert.equal(await season.locator('option').count(), count)
        await season.selectOption(old)
        const info = await p.locator('.season-info').innerText()
        assert.match(info, name === '混沌回忆' ? /可推演/ : /仅资料/)
        assert.ok(!info.includes('undefined'))
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
        await p.keyboard.press('Escape')
      }
      assert.deepEqual(errors, [])
      assert.deepEqual(worker, [])
      await p.close()
      console.log(width, '遐蝶、长夜月换鞋、翁瓦克、历史资料 97 期与被动加载检查通过')
    }
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
