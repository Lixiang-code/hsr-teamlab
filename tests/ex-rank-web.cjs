const { chromium } = require('playwright-core')
const { manualRuns, assertSummary } = require('./battle-runs.cjs')
const assert = require('node:assert/strict')
const path = require('node:path')
const root = process.env.TEST_URL || 'http://127.0.0.1:8936'
async function check(browser, width) {
  const p = await browser.newPage({ viewport: { width, height: 990 }, locale: 'zh-CN' })
  p.setDefaultTimeout(42000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const { open, quiet, launch } = manualRuns(p)
  const dialog = p.locator('dialog[open]')
  const select = dialog.getByLabel('选择角色', { exact: true })
  const enabled = dialog.getByLabel('启用奇缘星魂', { exact: true })
  const button = (name) => p.getByRole('button', { name, exact: true })
  const member = async () => {
    await p.locator('.members .member').first().click()
    await select.waitFor()
  }
  const fit = async function () {
    const bad = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          'body,dialog[open],.extra-rank,.lab-candidate,.stage-profile,.ev-metrics',
        ),
      ]
        .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.className),
    )
    assert.deepEqual(bad, [])
  }
  const capture = async (name) => {
    if (process.env.SCREENSHOTS)
      await p.screenshot({ path: path.join(process.env.SCREENSHOTS, name + width + '.png') })
  }
  try {
    await open(root + '/?view=bench')
    await member()
    assert.equal(await enabled.count(), 0)
    for (const id of ['1204', '1308', '1213']) {
      await select.selectOption(id)
      if (id !== '1204') await button('直接替换').click()
      await enabled.waitFor()
      assert.equal(await enabled.isChecked(), false)
      await enabled.check()
      await button('E6').click()
      await button('遗器档位 · 高').click()
      assert.ok(await enabled.isChecked())
      await button('录入最终面板').click()
      await button('直接替换').click()
      assert.ok(await enabled.isChecked())
      await button('由装备计算').click()
      assert.ok(await enabled.isChecked())
      await fit()
      await quiet('换角色与奇缘后无需计算')
    }
    await enabled.scrollIntoViewIfNeeded()
    await capture('switch')
    await button('应用配置').click()
    await open(root + '/?view=bench')
    await member()
    assert.ok(await enabled.isChecked())
    assert.equal(await button('E6').getAttribute('aria-pressed'), 'true')
    await button('应用配置').click()
    await button('取舍求解').click()
    await p.getByLabel('比较方案', { exact: true }).selectOption('user')
    await p.getByLabel('调整内容').selectOption('exRank')
    await quiet('只选择奇缘对照')
    await button('开始求解').click()
    await p.locator('.lab-report').waitFor({ timeout: 70000 })
    await quiet('后台线程复核')
    await button('载入这对配置').first().click()
    await button('直接替换').click()
    await quiet('载入两侧不自动计算')
    const response = await launch()
    const data = await response.json()
    const sent = response.request().postDataJSON()
    assert.equal(sent.baseline.team[0].exRank, true)
    assert.equal(sent.config.team[0].exRank, undefined)
    assert.equal(sent.config.team[0].eidolon, 6)
    assertSummary(data.report)
    assertSummary(data.reference)
    assert.equal(data.delta.n, data.report.n)
    assert.equal(data.reference.n, data.report.n)
    // 保留多场对照的两份统计，再用相同面板与种子单独复核首场两边的追击。
    await p.getByLabel('推演预算', { exact: true }).selectOption('single')
    const single = await launch()
    assert.equal(single.query.config.samples, 1)
    assert.deepEqual(single.query.config.team, sent.config.team)
    assert.deepEqual(single.query.baseline.team, sent.baseline.team)
    assert.equal(single.query.config.seed, sent.config.seed)
    const detail = await single.json()
    assert.ok(detail.reference.first.events.some((e) => e.exRank === 'dragon'))
    assert.ok(!detail.report.first.events.some((e) => e.exRank === 'dragon'))
    await fit()
    if (!process.env.SKIP_EVIDENCE) {
      await open(root + '/?view=evidence&study=ex-acheron-10-avg-moc', '.ev-metrics')
      await p.getByText('奇缘相关攻击', { exact: true }).waitFor()
      await fit()
      await capture('ex-proof')
      const rows = p.getByRole('region', { name: '同一取舍的不同环境' }).getByRole('button')
      assert.equal(await rows.count(), 3)
      await rows.nth(1).click()
      assert.match(p.url(), /ex-acheron-10-pf-2028-4-upper/)
      assert.equal(await rows.nth(1).getAttribute('aria-pressed'), 'true')
      await fit()
      await p.locator('.ev-scenes').scrollIntoViewIfNeeded()
      await capture('environments')
      await quiet('读取和切换固定档不推演')
    }
    assert.deepEqual(errors, [])
    console.log(width, '三角色换装、独立奇缘、刷新、求解器与手动复跑一致')
  } finally {
    await p.close()
  }
}
;(async () => {
  const b = await chromium.launch({
    executablePath: '/usr/bin/chromium-browser',
    args: ['--no-sandbox'],
  })
  try {
    for (const w of [1360, 390]) await check(b, w)
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
