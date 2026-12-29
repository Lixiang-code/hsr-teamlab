// 仅替换浏览器读取的分数，保留随包正式配置和配装下标。无需实际推演。
const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const url = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const data = require('../public/team-scores.json')
const ids = ['wolf-aha', 'phainon-poem', 'phainon-song', 'phainon-sunday', 'ellen-concert']
data.rows = ids.map((id) => data.rows.find((row) => row.id === id))
for (const [n, row] of data.rows.entries()) {
  for (const tier of row.tiers) delete tier.optimistic
  // 常规队首是一支缺试算的队伍。试算队首、派生、缺速通和未排期各有样例。
  const official = row.tiers[1]
  for (const [i, m] of official.modes.entries()) {
    m.front = data.anchors[i] * ([0.65, 0.55, 0.25, 0.9, 2][n] + Number(n === 2 && i === 1))
    m.samples = 6
    Object.assign(m.sprint, { samples: 6, bestAV: n === 1 && i === 2 ? 10 : 237, clear: 3 })
  }
  if (n === 4) continue
  const estimate = structuredClone(official)
  estimate.optimisticBelow = [[], ['sprint-as'], ['rating-pf'], []][n]
  for (const [i, m] of estimate.modes.entries()) {
    m.front = data.anchors[i] * [1.4, 1, 0.6, 2][n]
    m.samples = 1
    Object.assign(m.sprint, { clear: 1, samples: 1, bestAV: [113, 79, 91, 42][n] + i })
  }
  if (n === 3) delete estimate.modes[2].sprint
  // 人工成绩只让主攻达到个人伤害门槛，验证乐观角色榜不会把整队都列作输出。
  estimate.roles = Array.from({ length: 8 }, () => ({
    samples: 1,
    total: 1000,
    damage: [900, 40, 30, 30],
    protect: [0, 0, 0, 0],
    kit: Array(4).fill('2/main'),
    best: true,
  }))
  official.optimistic = estimate
}
async function check(browser, width) {
  const p = await browser.newPage({
    viewport: { width, height: 900 },
    locale: 'zh-CN',
    colorScheme: width > 500 ? 'light' : 'dark',
  })
  p.setDefaultTimeout(12000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('worker', (w) => errors.push(w.url()))
  p.on('request', (r) => {
    if (/api\/analyze|outfit-scores\.json/.test(r.url())) errors.push(r.url())
  })
  await p.route('**/api/boards', (r) => r.fulfill({ json: { active: false } }))
  await p.route('**/team-scores.json*', (r) => r.fulfill({ json: data }))
  const button = (name, scope = p) => scope.getByRole('button', { name, exact: true })
  const toggle = (name) => p.getByRole('checkbox', { name, exact: true })
  const rows = p.locator('.rk-list > .rk-group > .rk-line')
  const visible = () => rows.evaluateAll((r) => r.map((x) => x.dataset.lineup))
  const mode = p.getByLabel('排行环境')
  const options = toggle('乐观预估')
  const review = toggle('仅看待复查')
  const absolute = toggle('绝对排名')
  // 固定筛选项、开关和实际点击区域的视口坐标都要保持不变。
  async function toggleStable(control, checked) {
    const positions = async () => {
      await p.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      )
      const fixed = await p
        .locator(
          '.rk-filters .season-tabs, .rk-filters .rs-tier, .rk-filters .rms, .rk-opt-controls label:first-child',
        )
        .evaluateAll((elements) =>
          elements.map((el) => {
            const { x, y, width, height } = el.getBoundingClientRect()
            return [x, y, width, height]
          }),
        )
      return { fixed, primary: await options.boundingBox(), clicked: await control.boundingBox() }
    }
    await control.scrollIntoViewIfNeeded()
    const before = await positions()
    await control.setChecked(checked)
    assert.deepEqual(await positions(), before, '切换乐观或复查后控件移位 @ ' + width)
  }
  async function layout() {
    const bad = await p.evaluate(() =>
      [...document.querySelectorAll('html,.rk-summary,.rk-line,.rk-opt-fit,.rk-opt-table,.tb-strip')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className),
    )
    assert.deepEqual(bad, [])
  }
  try {
    await p.goto(url + '/?view=rank&mode=-1')
    await rows.first().waitFor()
    assert.equal(await options.isChecked(), false)
    assert.equal((await visible())[0], ids[4])
    await toggleStable(options, true)
    await toggleStable(options, false)
    await toggleStable(options, true)
    assert.match(await p.locator('.rk-opt-coverage').innerText(), /3\/5/)
    assert.deepEqual(await visible(), ids.slice(0, 2))
    // 试算均伤恰好等于四个正式标尺，应为 85 分。
    assert.equal(parseFloat(await rows.nth(1).locator('.rk-value strong').innerText()), 85)
    await absolute.check()
    await rows.nth(1).locator('.rk-expand').click()
    const variant = p.locator('.rk-derived .rk-line')
    assert.equal(await variant.getAttribute('data-lineup'), ids[2])
    assert.equal(await variant.locator('.rk-position').innerText(), '3')
    assert.match(await variant.locator('.rk-opt-note').innerText(), /待复查/)
    await layout()
    await toggleStable(review, true)
    assert.deepEqual(await visible(), [ids[2]])
    assert.equal(await rows.first().locator('.rk-position').innerText(), '3')
    await absolute.uncheck()
    assert.equal(await rows.first().locator('.rk-position').innerText(), '1')
    await mode.locator('[data-mode=moc]').click()
    assert.deepEqual(await visible(), [])
    await mode.locator('[data-mode=pf]').click()
    await p.waitForURL(
      (u) => u.searchParams.get('optimistic') === '1' && u.searchParams.get('review') === '1',
    )
    await p.reload()
    await rows.first().waitFor()
    assert.deepEqual(await visible(), [ids[2]])
    assert.equal(await review.isChecked(), true)
    await mode.locator('[data-mode=all]').click()
    await button('速通').click()
    assert.deepEqual(await visible(), [ids[1]])
    await rows.first().locator('.rk-identity').click()
    const detail = p.locator('.rk-opt-fit')
    await detail.waitFor()
    assert.equal(await p.locator('dialog .bf').count(), 0)
    const as = detail.locator('[data-stage="sprint-as"]')
    assert.match(await as.innerText(), /待复查/)
    assert.equal(parseFloat(await as.locator('span').nth(1).innerText()), 10)
    assert.equal(parseFloat(await as.locator('span').nth(2).innerText()), 81)
    await as.click()
    await layout()
    await button('查看配装', detail).click()
    const gear = p.locator('.rank-gear-view')
    await gear.waitFor()
    assert.equal(await gear.getByLabel('查看配装环境').inputValue(), 'sprint-as')
    assert.match(await gear.locator('.rg-context').innerText(), /正式/)
    await button('返回成绩', gear).click()
    await button('前 300 行动值输出', detail).click()
    assert.equal(await detail.locator('[data-stage]').count(), 4)
    await p.keyboard.press('Escape')
    await button('角色榜').click()
    assert.equal(await rows.count(), 1)
    await toggleStable(review, false)
    const input = p.getByLabel('搜索榜单角色')
    await input.fill('白厄')
    await input.press('Enter')
    await button('E2', p.locator('.rms-stars')).click()
    assert.deepEqual(await rows.locator('.rk-person b').allTextContents(), ['白厄'])
    assert.match(await rows.first().locator('.rk-time strong').innerText(), /79/)
    await button('队伍榜').click()
    await button('低配').click()
    assert.deepEqual(await visible(), [])
    await button('查看正式榜').click()
    assert.equal(await options.isChecked(), false)
    assert.equal(new URL(p.url()).searchParams.has('optimistic'), false)
    await button('高配').click()
    await button('输出分').click()
    assert.equal((await visible())[0], ids[4])
    await options.check()
    await rows.first().locator('.rk-identity').click()
    await button('载入正式配装').click()
    await p.locator('.four-cards').waitFor()
    assert.deepEqual(errors, [])
    console.log(width, '乐观覆盖度、正式标尺、待复查、角色派生、详情与载入通过')
  } finally {
    await p.close()
  }
}
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (const width of (process.env.W || '1360,390,320').split(',').map(Number))
      await check(browser, width)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
