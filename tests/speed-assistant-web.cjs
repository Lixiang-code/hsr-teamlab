const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const { manualRuns } = require('./web.cjs')
const path = require('node:path')
const url = (process.env.TEST_URL || 'http://127.0.0.1:8940').replace(/\/$/, '')
async function test(b, width) {
  const page = await b.newPage({
    viewport: { width, height: 900 },
    colorScheme: width < 500 ? 'dark' : 'light',
    locale: 'zh-CN',
  })
  await page.route('**/api/boards', (r) => r.abort())
  page.setDefaultTimeout(45000)
  const issues = []
  page.on('pageerror', (e) => issues.push(String(e)))
  const { open, quiet, launch } = manualRuns(page)
  const loc = (s) => page.locator(s),
    button = (name) => page.getByRole('button', { name, exact: true })
  const snap = async (k) => {
    await page.waitForTimeout(150)
    const bad = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,.pace-layout,.pace-preview,.pace-heroes,.pace-card,.pace-reorder,.pair-results,.pace-data,.pace-heading,.pace-limits',
        ),
      ]
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.className + ' ' + e.scrollWidth + '/' + e.clientWidth),
    )
    assert.deepEqual(bad, [], k)
    if (process.env.SCREENSHOTS)
      await page.screenshot({
        path: path.join(process.env.SCREENSHOTS, k + width + '.png'),
        fullPage: true,
      })
  }
  try {
    await open(url + '/?view=speed&lineup=wolf-aha', '.pace-run')
    assert.equal(await loc('.pace-run').count(), 1)
    assert.equal(await loc('.classic-nav,.config,.members,.roster-note').count(), 0)
    assert.match(await loc('.pace-limits').innerText(), /195.5.*215.5/)
    await snap('before')
    await button('真珠').click()
    assert.match(await loc('.pace-limits').innerText(), /162.4.*182.4/)
    await button('银狼LV.999').click()
    if (width <= 870) await button('展开行动轴').click()
    const slider = page.getByRole('slider', { name: '预览银狼LV.999速度' })
    await slider.press('Home')
    assert.match(await loc('.pace-callout').innerText(), /195.5/)
    await slider.press('End')
    await loc('.pace-preview-note .link').click()
    if (width <= 870) await button('展开行动轴').click()
    assert.match(await loc('.pace-callout').innerText(), /多行动 1 次/)
    await snap('threshold')
    await button('±20 速').click()
    await button('自定义').click()
    await page.getByLabel('起始速度').fill('260')
    assert.ok(await loc('.pace-run').isDisabled())
    await page.getByLabel('起始速度').fill('202')
    await page.getByLabel('结束速度').fill('207')
    await page.getByLabel('每档速度差').fill('0.05')
    assert.match(await loc('.pace-run').innerText(), /101/)
    await button('±10 速').click()
    await quiet('换角色、拖动预览及自定义档位')
    if (width === 320 || width === 850 || width === 1024) return
    const r = await launch('.pace-run')
    const v = await r.json()
    assert.equal(v.points.length, 21)
    assert.deepEqual(r.budget, { seconds: 2 })
    assert.ok(v.scanSamples >= 2)
    assert.equal(v.scanCurrent.spd, v.points[10].spd)
    assert.equal(v.scanCurrent.firstRate[1], 0)
    await loc('.pace-verdict').waitFor()
    await snap('result')
    await button('比队友先动').click()
    assert.match(await loc('.pace-verdict h2').innerText(), /没有抢到先手/)
    await page.getByLabel('希望抢先的队友').selectOption('3')
    await button('增加行动次数').click()
    await button('全队伤害更高').click()
    await loc('.pace-chart input').press('Home')
    await loc('.pace-data summary').click()
    assert.equal(await loc('.pace-data tbody tr').count(), 21)
    await quiet('单人结果改目标与选点')
    await button('带去对照').click()
    await loc('.battle-start').waitFor()
    assert.match(await loc('.battle-area').innerText(), /调速前/)
    const result = await launch('.ch-original')
    const q = result.request().postDataJSON()
    assert.equal(q.baseline.team[0].spd, v.scanCurrent.raw)
    assert.equal(q.config.team[0].spd, v.points[0].raw)
    assert.deepEqual(result.budget, { seconds: 2 })
    const compared = await result.json()
    assert.equal(compared.report.n, compared.reference.n)
    assert.ok(compared.report.n >= 2)
    await loc('.player-report .big').first().waitFor()
    await open(url + '/?view=speed&lineup=wolf-aha', '.pace-run')
    await button('双人配速').click()
    await button('比队友先动').click()
    await page.getByLabel('各自上下浮动').selectOption('2')
    await snap('dual')
    const dr = await launch('.pace-run')
    const { pair } = await dr.json()
    assert.deepEqual(dr.budget, { seconds: 2 })
    assert.equal(pair.cells.length, 25)
    assert.ok(pair.samples >= 2)
    await loc('.pair-chart').waitFor()
    assert.equal(await loc('.pair-chart button').count(), 25)
    await button('全队伤害更高').click()
    await loc('.pair-chart button').first().click()
    await snap('grid')
    await quiet('双人热力图切指标与选中')
    await button('带回批量对照').click()
    await loc('.battle-start').waitFor()
    const dq = (await launch('.ch-original')).request().postDataJSON()
    assert.ok(
      dq.baseline &&
        dq.config.team[0].spd !== dq.baseline.team[0].spd &&
        dq.config.team[1].spd !== dq.baseline.team[1].spd,
    )
    await loc('.player-report .big').first().waitFor()
    assert.deepEqual(issues, [])
    console.log(
      width,
      '银狼原速',
      v.scanCurrent.spd,
      '前 300 行动值',
      v.scanCurrent.damage300,
      '单/双人比较和带回两次复核通过',
    )
  } finally {
    await page.close()
  }
}
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  try {
    for (const w of (process.env.W || '1280,390,320,850,1024').split(',').map(Number)) await test(b, w)
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
