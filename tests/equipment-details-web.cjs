const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
require('tsx/cjs/api').register()
const { buildParty } = require('../src/engine/teamBench.ts')
const { lineups } = require('../src/engine/lineups.ts')
const { eidolonData } = require('../src/engine/eidolonData.ts')
const { savedKit } = require('../src/engine/relics.ts')
const { template } = require('../src/engine/model.ts')
const { stat } = require('../src/ui/numbers.ts')
const url = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const format = (k, n) =>
  (n > 0 && n < 0.05 ? '＜0.1' : stat(n)) + (['hp', 'def', 'atk', 'spd'].includes(k) ? '' : '%')

async function check() {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    const page = await b.newPage({ viewport: { width: 1360, height: 980 }, locale: 'zh-CN' })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (r) => {
      if (r.method() === 'POST') errors.push('Unexpected POST ' + r.url())
    })
    page.on('worker', (w) => errors.push('Unexpected worker ' + w.url()))
    const cfg = buildParty(lineups.find((l) => l.id === 'wolf-aha'))
    const m = cfg.team[0]
    const { pieces } = savedKit(m)
    const board = page.locator('.relic-board')
    const slots = board.locator('.rb-slot')
    const rows = board.locator('.rb-values [data-stat]')
    const button = (s) => page.getByRole('button', { name: s, exact: true })
    const statRow = async (k, n) => {
      const row = board.locator('[data-stat=' + k + '] dd')
      assert.equal((await row.innerText()).trim(), format(k, n))
      assert.ok(Math.abs(Number(await row.getAttribute('title')) - n) < 1e-8)
    }
    await page.goto(url + '/?view=gear&lineup=wolf-aha&tier=1')
    await board.waitFor()
    assert.equal(await slots.count(), 6)
    await statRow(
      'spd',
      pieces.reduce((a, p) => a + p.subs.spd, 0),
    )
    for (const [i, piece] of pieces.entries()) {
      const slot = slots.nth(i)
      assert.equal((await slot.locator('b').innerText()).trim(), format(piece.main, piece.value))
      await slot.click()
      const subs = Object.entries(piece.subs).filter(([, v]) => v !== 0)
      assert.equal(await rows.count(), subs.length)
      for (const [key, n] of subs) await statRow(key, n)
    }
    await button('主副合计').click()
    for (const k of ['spd', 'crit', 'hp', 'atk']) await statRow(k, m[k])
    await button('六件副属性').click()
    await button('调整主属性').click()
    await page.getByRole('dialog').waitFor()
    await page.keyboard.press('Escape')
    for (const rank of [0, 1, 2, 6]) {
      await page.locator('.gp-star-row .gp-choices button').nth(rank).click()
      const li = page.locator('.gp-stars .eid-card > .eid-list li')
      const r = eidolonData[m.id][Math.max(rank - 1, 0)]
      assert.equal(await li.locator('.eid-heading strong').innerText(), r.name)
      assert.equal(
        (await li.locator('.eid-effect').innerText()).replace(/\.0%/g, '%'),
        r.summary.replace(/\.0%/g, '%'),
      )
      assert.equal(await li.locator('xpath=ancestor::details').count(), 0)
      assert.equal(await li.locator('.eid-state').innerText(), rank ? '已启用' : '未启用')
    }
    await button('六阶对照').click()
    const list = page.locator('dialog .eid-list')
    await list.waitFor()
    assert.equal(await list.locator('.eid-enabled').count(), 6)
    await page.keyboard.press('Escape')
    await button('高级编辑').click()
    await page.locator('dialog .eid-levels button').nth(4).click()
    await list.locator('li[aria-current="true"] .eid-effect').waitFor()
    assert.equal(await list.locator('.eid-enabled').count(), 4)
    await page.keyboard.press('Escape')

    await page.goto(url + '/?view=gear&lineup=rush-luna-fox&tier=1')
    const ex = page.locator('.gp-extra-effect')
    await ex.waitFor()
    const before = await ex.locator('small').innerText()
    await button('启用奇缘星魂').click()
    assert.notEqual(await ex.locator('small').innerText(), before)
    assert.ok((await ex.locator('p').innerText()).length > 5)
    for (const width of [1360, 810, 390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      const overflow = await page.evaluate(() =>
        [...document.querySelectorAll('html,.gp-root,.relic-board,.rb-slot,.eid-list,.gp-extra-effect')]
          .filter((e) => e.scrollWidth > e.clientWidth + 2)
          .map((e) => e.className),
      )
      assert.deepEqual(overflow, [], String(width))
    }
    await page.goto(url + '/?view=gear&lineup=wolf-aha&tier=1')
    await button('配装档位 · 作弊').click()
    assert.match(await board.innerText(), /满档词条/)
    await slots.first().click()
    assert.equal(await rows.count(), 4)
    const reload = async () => {
      await page.evaluate((c) => localStorage.setItem('hsr:last:1', JSON.stringify(c)), cfg)
      await page.goto(url + '/?view=gear')
      await page.locator('.gp-root').waitFor()
    }
    // 保留过期的 relicFit，用修改过的真实总量验证不会替用户反推部位。
    m.spd = 49.25
    await reload()
    assert.match(await board.innerText(), /手填合计/)
    assert.equal(await slots.count(), 0)
    await statRow('spd', 49.25)
    cfg.team[0] = template(m.id, 150)
    await reload()
    await page.locator('.gp-manual').waitFor()
    assert.equal(await board.count(), 0)
    assert.deepEqual(errors, [])
    console.log('星魂效果、奇缘、六件遗器主副属性与手填回退已核对')
  } finally {
    await b.close()
  }
}
check().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
