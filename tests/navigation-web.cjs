const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const url = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
async function check(browser, width) {
  const p = await browser.newPage({
    viewport: { width, height: 870 },
    locale: 'zh-CN',
    colorScheme: 'dark',
  })
  const errors = []
  p.on('worker', (w) => errors.push(w.url()))
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (r.method() === 'POST') errors.push(r.url())
  })
  p.setDefaultTimeout(13000)
  await p.route('**/api/boards', (r) => r.fulfill({ json: { active: false } }))
  const primary = p.getByRole('navigation', { name: '主导航' })
  const steps = p.getByRole('navigation', { name: '英雄流程' })
  const button = (name, root = p) => root.getByRole('button', { name, exact: true })
  const jump = (name) => button(name, primary).click()
  const params = () => new URL(p.url()).searchParams
  const layout = async () => {
    const bad = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,.client-primary,.client-inner,.hero-rail-inner,.client-steps,.hero-title,.roster-tools,.hero-filter,.directory-ui,.party-heading,.party-buttons,.rk-title,.live-board,.rk-filters,.sb-bar',
        ),
      ]
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => [e.className, e.scrollWidth, e.clientWidth]),
    )
    assert.deepEqual(bad, [])
  }
  try {
    await p.goto(url)
    await p.locator('.hero-pick').first().waitFor()
    assert.deepEqual(await primary.getByRole('button').allTextContents(), [
      '英雄',
      '队伍榜',
      '角色榜',
      '攻略',
      '我的 BOX',
    ])
    assert.deepEqual(await steps.getByRole('button').allTextContents(), [
      '角色',
      '队伍',
      '配装',
      '挑战',
      '战报',
    ])
    await layout()
    assert.equal(await button('队伍榜').count(), 1)
    await p.getByLabel('搜索角色', { exact: true }).fill('盾丹')
    await button('丹恒·腾荒').first().waitFor()
    await button('配装', steps).click()
    await p.locator('.equipment-area').waitFor()
    await layout()
    const members = p.locator('.party-tabs button')
    await members.nth(2).click()
    const memberName = await members.nth(2).innerText()
    await jump('队伍榜')
    await p.locator('.rk-list').waitFor()
    assert.equal(await steps.count(), 0)
    await button('中配').click()
    await jump('角色榜')
    await p.locator('.rk-role-tabs').waitFor()
    assert.equal(params().get('tier'), '3')
    assert.equal(params().get('list'), 'heroes')
    assert.equal(await button('角色榜', primary).getAttribute('aria-current'), 'page')
    await button('盾奶榜').click()
    await button('顶配').click()
    await jump('队伍榜')
    assert.equal(params().get('tier'), '3')
    assert.equal(params().get('list'), null)
    await p.goBack()
    await p.locator('.rk-role-tabs').waitFor()
    assert.equal(params().get('role'), 'sustain')
    assert.equal(params().get('tier'), '2')
    await p.goForward()
    await p.locator('.rk-absolute').waitFor()
    assert.equal(params().get('tier'), '3')
    await layout()
    await jump('攻略')
    await p.locator('.sb-bar').waitFor()
    assert.equal(await steps.count(), 0)
    await button('说明 · 本期榜如何排名').click()
    await p.locator('dialog[open] .hsr-help p').filter({ hasText: '个人遗器升一档' }).waitFor()
    await p.keyboard.press('Escape')
    await button('末日幻影').click()
    await p.locator('.sb-row[data-lineup]').first().waitFor()
    const stage = params().get('stage')
    assert.ok(stage?.startsWith('as-'))
    await layout()
    await p.goBack()
    await p.locator('.rk-list').waitFor()
    assert.equal(params().get('tier'), '3')
    await jump('攻略')
    await p.locator('.sb-bar').waitFor()
    assert.equal(params().get('stage'), stage)
    await jump('我的 BOX')
    await button('引导我录入').waitFor()
    assert.equal(params().toString(), 'view=box')
    assert.equal(await button('我的 BOX', primary).getAttribute('aria-current'), 'page')
    assert.equal(await steps.count(), 0)
    await layout()
    await p.goBack()
    await p.locator('.sb-bar').waitFor()
    assert.equal(params().get('stage'), stage)
    await p.goForward()
    await button('我自己录入').waitFor()
    await jump('英雄')
    await p.locator('.equipment-area').waitFor()
    assert.equal(await button('配装', steps).getAttribute('aria-current'), 'page')
    assert.equal(await members.nth(2).innerText(), memberName)
    assert.equal(await members.nth(2).getAttribute('aria-pressed'), 'true')
    await button('星轨推演室').click()
    assert.equal(await p.getByLabel('搜索角色', { exact: true }).inputValue(), '盾丹')
    await layout()
    await button('重置角色筛选').click()
    assert.equal(await p.getByLabel('搜索角色', { exact: true }).inputValue(), '')
    await button('工具').click()
    await p
      .locator('.tools-grid')
      .getByRole('button', { name: /^加金助手/ })
      .click()
    await p.getByRole('dialog', { name: '加金助手', exact: true }).waitFor()
    await p.keyboard.press('Escape')
    await p.locator('.gold-assistant').waitFor({ state: 'detached' })
    await button('日间模式').click()
    assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), 'light')
    await p.reload()
    await button('夜间模式').waitFor()
    await layout()
    await jump('我的 BOX')
    await p.reload()
    await button('引导我录入').waitFor()
    assert.equal(await button('我的 BOX', primary).getAttribute('aria-current'), 'page')
    await layout()
    assert.deepEqual(errors, [])
    console.log(width, '主导航、子页、浏览器历史、筛选保留、加金弹窗和主题切换通过')
  } finally {
    await p.close()
  }
}
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (const width of (process.env.W || '1360,1024,768,390,320').split(',').map(Number))
      await check(b, width)
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
