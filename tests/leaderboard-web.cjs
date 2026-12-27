const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const url = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const scores = require('../public/team-scores.json')

async function check(browser, width) {
  const p = await browser.newPage({
    viewport: { width, height: 900 },
    locale: 'zh-CN',
    colorScheme: 'light',
  })
  p.setDefaultTimeout(12000)
  const errors = [],
    runs = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (r.url().includes('/api/analyze')) runs.push('api')
  })
  p.on('worker', (w) => runs.push(w.url()))
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
  })
  const button = (name) => p.getByRole('button', { name, exact: true })
  const group = p.locator('.rk-list > .rk-group').first()
  async function layout(name) {
    const overflow = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,.rk-line,.rk-list,.rk-filters,.rk-summary,.rk-title,dialog[open],.rs-triplet,.hero-title,.client-inner,.team-rating',
        ),
      ]
        .filter((x) => x.scrollWidth > x.clientWidth + 1)
        .map((x) => [x.className, x.scrollWidth, x.clientWidth]),
    )
    assert.deepEqual(overflow, [], name + ' ' + width + ' ' + JSON.stringify(overflow))
    if (process.env.SCREENSHOTS) {
      await p.waitForTimeout(200)
      await p.screenshot({ path: process.env.SCREENSHOTS + '/' + name + width + '.png' })
    }
  }
  try {
    await p.goto(url + '/')
    await button('排行榜').click()
    await group.waitFor()
    await layout('team')
    assert.ok((await p.locator('.rk-summary').innerText()).includes(String(scores.rows.length)))
    assert.equal(await p.locator('.rk-derived').count(), 0)
    const toggle = group.locator('.rk-expand')
    await toggle.click()
    const n = Number((await toggle.innerText()).match(/\d+/)[0])
    assert.ok(n > 0)
    assert.equal(await group.locator('.rk-derived .rk-line').count(), n)
    await layout('derived')
    await group.locator('.rk-derived .rk-identity').first().click()
    await p.locator('dialog .race-table').waitFor()
    assert.equal(await p.locator('.rs-triplet b').count(), 4)
    await layout('details')
    await p.keyboard.press('Escape')
    await button('下一页').click()
    assert.equal(await group.locator('.rk-position').first().innerText(), '11')
    for (const [label, index] of [
      ['低配', 0],
      ['顶配', 2],
      ['高配', 1],
      ['中配', 3],
    ]) {
      await button(label).click()
      await p.getByLabel('排行环境').selectOption('3')
      const max = Math.max(...scores.rows.map((row) => row.tiers[index].modes[3].front))
      const shown = (await group.locator('.rk-value > span').innerText()).replace(/^300 AV\s*/, '')
      assert.equal(shown, Math.round(max).toLocaleString('en-US'))
    }
    await p.getByLabel('数值显示').selectOption('han')
    assert.match(await group.locator('.rk-value > span').innerText(), /[万亿]/)
    await p.getByLabel('队伍类型').selectOption('rush')
    assert.equal(await group.locator('.race-tag').innerText(), '三拐一')
    await button('速通').click()
    assert.match(await group.locator('.rk-value strong').innerText(), /\/ 6/)
    await button('混沌实关').click()
    assert.match(await group.locator('.rk-value strong').innerText(), /\/ 12/)
    await p.getByLabel('排行环境').selectOption('1')
    await layout('live')
    await button('输出分').click()
    await p.getByLabel('队伍类型').selectOption('all')
    await p.getByLabel('搜索阵容或队员').fill('查无此队')
    await button('清除筛选').click()
    await button('角色榜').click()
    await button('夜间模式').click()
    await p.getByLabel('角色排序').selectOption('breadth')
    await layout('heroes')
    await p.getByLabel('命途或属性').selectOption('欢愉')
    await p.getByLabel('搜索榜单角色').fill('银狼999')
    await p.reload()
    await group.waitFor()
    assert.equal(await p.getByLabel('角色排序').inputValue(), 'breadth')
    assert.equal(await p.getByLabel('命途或属性').inputValue(), '欢愉')
    assert.equal(await button('中配').getAttribute('aria-pressed'), 'true')
    assert.equal(await p.locator('.rk-person').count(), 1)
    await group.locator('.rk-person').click()
    await p.locator('.rk-combos .rk-expand').first().click()
    await layout('combos')
    await p.getByLabel('排行环境').selectOption('2')
    await group.locator('.rk-person').click()
    await group.locator('.rk-load').first().click()
    await p.locator('.four-cards').waitFor()
    const config = await p.evaluate(() => JSON.parse(localStorage.getItem('hsr:last:1')))
    assert.equal(config.encounter.challenge, 'rating-as')
    assert.ok(config.team.every((m) => m.relicFit.grade === '中'))
    assert.ok(config.team.some((m) => m.id === '1506' && m.eidolon === 1))
    await layout('party')
    await p.goBack()
    await group.waitFor()
    assert.equal(await p.getByLabel('排行环境').inputValue(), '2')
    await button('队伍榜').click()
    await group.locator('.rk-expand').first().click()
    const row = group.locator('.rk-derived .rk-line').first()
    const expected = await row.locator('.rk-names b').innerText()
    await row.locator('.rk-load').click()
    await p.locator('.four-cards').waitFor()
    assert.equal(await p.locator('.party-heading h1').innerText(), expected)
    assert.deepEqual(errors, [])
    assert.deepEqual(runs, [])
    console.log(width, '四档双榜、筛选、展开、载入与返回通过，无自动推演')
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
    for (const width of (process.env.W || '1360,390').split(',').map(Number)) await check(b, width)
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
