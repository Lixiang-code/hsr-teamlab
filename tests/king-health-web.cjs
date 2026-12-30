const { chromium } = require('playwright-core')
const { manualRuns, referenceSummary } = require('./battle-runs.cjs')
const assert = require('node:assert/strict')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8941').replace(/\/$/, '')
const path = require('node:path')
;(async () => {
  const b = await chromium.launch({
    executablePath: '/usr/bin/chromium-browser',
    args: ['--no-sandbox'],
  })
  try {
    for (const width of [1360, 390]) {
      const p = await b.newPage({
        viewport: { width, height: 950 },
        locale: 'zh-CN',
        colorScheme: width === 390 ? 'dark' : 'light',
      })
      const errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      const { open, quiet, launch, replay } = manualRuns(p)
      // 固定随包配装，动态榜更新后胜出的配装和同号场次可能改变。
      await p.route('**/api/boards', (r) => r.abort())
      p.setDefaultTimeout(75000)
      await open(
        root + '/?view=challenge&lineup=wolf-aha&tier=1&target=king-48-plight&choice=chortle',
        '.king-hp',
      )
      assert.equal(
        await p.locator('[data-choice][aria-pressed=true]').getAttribute('data-choice'),
        'chortle',
      )
      assert.match(await p.locator('.king-hp').innerText(), /713,827,634/)
      await p.getByLabel('数值显示').selectOption('han')
      assert.match(await p.locator('.king-hp').innerText(), /71382\.8万/)
      await quiet('打开绝境王棋与调整显示')
      await p.locator('.ch-advanced summary').first().click()
      const response = await launch('.ch-original')
      const q = response.request().postDataJSON().config
      assert.equal(q.encounter.challenge, 'king-48-plight')
      assert.ok(q.team.every((x) => x.eidolon === 2 && x.rank === 1))
      const r = (await response.json()).report
      assert.deepEqual(response.budget, { seconds: 2 })
      const expected = referenceSummary(response.query, r.n).report
      assert.deepEqual(r.combat.kingBalance, expected.combat.kingBalance)
      assert.equal(r.combat.zeroClears, expected.combat.zeroClears)
      assert.equal(r.damage300.mean, expected.damage300.mean)
      const fixed = referenceSummary(response.query, 6).report
      assert.equal(fixed.combat.zeroClears, 4)
      assert.ok(Math.abs(fixed.damage300.mean - 544153938.2970985) < 1)
      const value = (n) => Math.round(n).toLocaleString('zh-CN')
      await p.locator('.king-summary summary').click()
      assert.ok(
        (await p.locator('.summary .zero-clears').innerText()).includes(
          expected.combat.zeroClears + ' / ' + r.n,
        ),
      )
      await p.getByLabel('数值显示').selectOption('detail')
      const summary = await p.locator('.king-summary').innerText()
      assert.ok(summary.includes(value(expected.mean - expected.damage300.mean)))
      assert.ok(summary.includes(value(expected.mean)))
      assert.deepEqual(
        await p.evaluate(() =>
          ['html', '.king-summary', '.king-math'].filter((q) => {
            const el = document.querySelector(q)
            return el.scrollWidth > el.clientWidth + 1
          }),
        ),
        [],
      )
      if (process.env.SCREENSHOTS)
        await p
          .locator('.king-summary')
          .screenshot({ path: path.join(process.env.SCREENSHOTS, 'reconcile' + width + '.png') })
      await quiet('明细切换')
      assert.ok(summary.includes(value(expected.combat.kingBalance.firstHeal)))
      await p.getByRole('button', { name: '行动回放', exact: true }).click()
      const trace = await replay(r)
      assert.equal(Math.round(trace.combat.kingBalance.firstHeal), 91615107)
      assert.equal(Math.round(trace.damage300), 565118849)
      assert.equal(trace.combat.phases.length, 2)
      assert.deepEqual(errors, [])
      console.log(width, '王棋名义血量、3 阶段实际生命和前 300 行动值、0T 次数均已复核')
      await p.close()
    }
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
