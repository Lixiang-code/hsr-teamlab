// TEST_URL=http://127.0.0.1:8897 node tests/rank-member-search-web.cjs
const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')

async function check(browser, width) {
  const p = await browser.newPage({
    viewport: { width, height: 900 },
    locale: 'zh-CN',
    colorScheme: width < 768 ? 'dark' : 'light',
  })
  p.setDefaultTimeout(12000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('worker', (w) => errors.push(w.url()))
  p.on('request', (r) => {
    if (r.url().includes('/api/analyze')) errors.push(r.url())
  })
  await p.route('**/api/boards', (route) => route.fulfill({ json: { active: false } }))
  const button = (text, scope = p) => scope.getByRole('button', { name: text, exact: true })
  const chip = (id) => p.locator('.rms-chip[data-member="' + id + '"]')
  const stars = p.locator('.rms-stars')
  const level = (text) => button(text, stars)
  const active = () => stars.locator('button[aria-pressed="true"]').innerText()
  const input = p.locator('.rms input')
  const rows = p.locator('.rk-list > .rk-group > .rk-line')
  const option = (id) => p.locator('.rms-options [data-member="' + id + '"]')
  const param = (key = 'member') => new URL(p.url()).searchParams.getAll(key)
  async function layout(step) {
    const issues = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,.rms,.rms-options,.rms-filters,.rms-chip,.rms-stars,.rms-stars button',
        ),
      ]
        .filter((el) => {
          const { left, right } = el.getBoundingClientRect()
          return left < -1 || right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 1
        })
        .map((el) => [el.className, el.scrollWidth, el.clientWidth]),
    )
    assert.deepEqual(issues, [], step + ' @ ' + width + ' ' + JSON.stringify(issues))
    const stale = await p
      .locator('.rms-stars button')
      .evaluateAll((nodes) =>
        nodes.filter((node) => node.getAnimations().length).map((node) => node.textContent),
      )
    assert.deepEqual(stale, [])
    const stacked = await p
      .locator('.rk-opt-switch')
      .evaluateAll((nodes) =>
        nodes.some((node) => getComputedStyle(node).flexDirection !== 'row' || node.clientHeight > 40),
      )
    assert.equal(stacked, false)
    if (process.env.SCREENSHOTS)
      await p.screenshot({
        animations: 'disabled',
        path: process.env.SCREENSHOTS + '/rank-search-' + step + '-' + width + '.png',
      })
  }
  async function pick(term, id) {
    await input.fill(term)
    await option(id).locator('.hsr-face').waitFor()
    await option(id).click()
    assert.equal(await input.inputValue(), '')
    await chip(id).waitFor()
  }
  try {
    await p.goto(root + '/')
    await button('排行榜').click()
    await rows.first().waitFor()
    // 原有多词检索在未选中角色时仍生效。选择头像后再按角色独立筛星魂。
    await input.fill('白厄 盾丹')
    await rows.first().waitFor()
    const hits = await rows.evaluateAll((r) => r.map((el) => el.dataset.lineup))
    assert.equal(await p.locator('.rms-options').count(), 0)
    await button('清空搜索文字').click()
    assert.equal(await input.inputValue(), '')
    await input.fill('Phainon')
    await option('1408').waitFor()
    await input.press('Escape')
    assert.equal(await input.inputValue(), 'Phainon')
    await input.press('ArrowUp')
    assert.equal(await option('1408').getAttribute('aria-selected'), 'true')
    await input.press('Enter')
    assert.equal(await input.inputValue(), '')
    assert.equal(await active(), '不限')
    assert.deepEqual(await stars.getByRole('button').allTextContents(), [
      '不限',
      'E0',
      'E1',
      'E2',
      'E3',
      'E4',
      'E5',
      'E6',
    ])
    await level('不限').press('ArrowRight')
    assert.equal(await active(), 'E0')
    assert.deepEqual(param(), ['1408-0'])
    assert.equal(await rows.count(), 0)
    await level('E0').press('End')
    assert.equal(await active(), 'E6')
    await level('E6').press('Home')
    assert.equal(await active(), '不限')
    await level('E2').click()
    await rows.first().waitFor()
    assert.equal(await chip('1408').getAttribute('data-star'), '2')
    await pick('盾丹', '1414')
    assert.deepEqual(await rows.evaluateAll((r) => r.map((el) => el.dataset.lineup)), hits)
    await level('E2').click()
    await rows.first().waitFor()
    await layout('selected')
    await level('E1').click()
    assert.deepEqual(param(), ['1408-2', '1414-1'])
    assert.equal(await rows.count(), 0)
    await p.reload()
    await chip('1414').waitFor()
    assert.equal(await chip('1408').getAttribute('data-star'), '2')
    assert.equal(await chip('1414').getAttribute('data-star'), '1')
    await chip('1414').locator('.rms-edit').click()
    await level('E1').click()
    assert.equal(await active(), '不限')
    await chip('1408').locator('.rms-edit').click()
    assert.equal(await active(), 'E2')
    await level('不限').click()
    await level('不限').press('Escape')
    assert.deepEqual(param(), ['1408', '1414'])
    await input.press('Backspace')
    assert.deepEqual(param(), ['1408'])
    await pick('盾丹', '1414')
    await button('清空角色').click()
    assert.deepEqual(param(), [])

    await button('角色榜').click()
    await pick('白厄', '1408')
    await level('E2').click()
    assert.deepEqual(await rows.locator('.rk-person b').allTextContents(), ['白厄'])
    await pick('盾丹', '1414')
    assert.deepEqual(param(), ['1414'])
    await chip('1414').locator('.rms-remove').click()
    assert.equal(await p.locator('.rms-chip').count(), 0)

    await button('攻略', p.locator('.client-primary')).click()
    await p.getByLabel('筛选本期队员').waitFor()
    await input.fill('丹恒')
    await option('1414').waitFor()
    await layout('season-options')
    await option('1414').click()
    await level('E0').click()
    assert.deepEqual(param(), ['1414-0'])
    await layout('season')
    const views = p.getByRole('group', { name: '攻略视图' })
    await button('本期发现', views).click()
    await p.getByLabel('筛选发现队员').waitFor()
    await pick('白厄', '1408')
    await level('E1').click()
    assert.deepEqual(param('dmember'), ['1408-1'])
    await layout('discoveries')
    await button('单关选队', views).click()
    assert.equal(await chip('1414').getAttribute('data-star'), '0')
    assert.deepEqual(errors, [])
    console.log(width, '榜单及本期攻略角色多选、星魂过滤、键盘、刷新恢复和独立发现筛选通过')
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
    for (const width of (process.env.W || '1360,768,390,320').split(',').map(Number))
      await check(browser, width)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
