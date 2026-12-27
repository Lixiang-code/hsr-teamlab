const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { join } = require('node:path')
require('tsx/cjs/api').register()
const { lineups } = require('../src/engine/lineups.ts')
const { identity } = require('../src/engine/model.ts')
const map = new Map(lineups.map((l) => [l.id, l.team.map(identity)]))
const root = process.env.TEST_URL || 'http://127.0.0.1:8897'
const folder = process.env.SCREENSHOTS
async function check(browser, width) {
  const page = await browser.newPage({
    viewport: { width, height: 1080 },
    locale: 'zh-CN',
    colorScheme: width === 390 ? 'light' : 'dark',
  })
  const errors = [],
    workers = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (r.method() !== 'GET') errors.push(r.method())
  })
  page.on('worker', (w) => workers.push(w.url()))
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const snap = async (key) => {
    if (folder)
      await page.screenshot({
        path: join(folder, 'sets-' + key + '-' + width + '.png'),
        fullPage: true,
      })
  }
  const ready = async (count) => {
    await page.waitForFunction((n) => document.querySelectorAll('.sp-team').length === n * 4, count, {
      timeout: 12000,
    })
    const ids = await page
      .locator('.sp-row')
      .evaluateAll((rows) =>
        rows.map((row) => [...row.querySelectorAll('.sp-team')].map((el) => el.dataset.lineup)),
      )
    assert.equal(ids.length, 4)
    for (const teams of ids) {
      const roster = teams.flatMap((id) => map.get(id))
      assert.equal(new Set(roster).size, count * 4)
    }
    const overflow = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,.sp-action-bar,.sp-row,.sp-sheet,.sp-team,.sp-total,.sp-scope,.sp-navigation,.sp-result,.sb-bar,.sb-tabs',
        ),
      ]
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => [e.className, e.scrollWidth, e.clientWidth]),
    )
    assert.deepEqual(overflow, [], 'overflow at ' + width + ' ' + JSON.stringify(overflow))
    return ids
  }
  await page.goto(root + '/?view=season&stage=as-3023-4-1&tier=1')
  await page.locator('.sb-row[data-lineup]').first().waitFor()
  await btn('整套推荐').click()
  await ready(3)
  await btn('稳定通关').click()
  const teams = await ready(3)
  console.log(
    width,
    (await page.locator('.sp-total').allInnerTexts()).map((t) => t.replaceAll('\n', ' ')),
  )
  const selected = btn('稳定通关')
  await selected.hover()
  await page.waitForTimeout(240)
  assert.ok(
    await selected.evaluate((b) => getComputedStyle(b).color !== getComputedStyle(b).backgroundColor),
  )
  await page.mouse.move(0, 0)
  await snap('as')
  await page.locator('.sp-row.is-active .sp-team').nth(1).click()
  assert.match(await page.locator('.sb-modal').innerText(), /节点二/)
  await page.keyboard.press('Escape')
  await btn('选定整套').click()
  await page.locator('.sb-pins').waitFor()
  assert.equal(await page.locator('.sb-pins > span').count(), 3)
  const query = new URL(page.url()).searchParams
  assert.deepEqual(
    query.getAll('pick').map((v) => v.split('~')[1]),
    teams[2],
  )
  await btn('查看已选配装').click()
  await page.locator('.sb-modal').waitFor()
  await page.keyboard.press('Escape')
  await btn('整套推荐').click()
  for (const r of await ready(3)) assert.deepEqual(r, teams[2])
  await page.getByRole('checkbox', { name: /保留已选/ }).uncheck()
  await btn('常规双队').click()
  await ready(2)
  if (width === 1360 || width === 390) {
    for (const [name, n] of [
      ['虚构叙事', 2],
      ['混沌回忆', 2],
      ['异相仲裁', 3],
    ]) {
      await btn(name).click()
      await ready(n)
      await snap(name)
      if (n === 2) {
        await btn('星启三队').click()
        await ready(3)
        await btn('冲分').click()
        await ready(3)
        await btn('常规双队').click()
        await ready(2)
      }
    }
    for (const name of ['王棋', '绝境']) {
      await btn(name).click()
      await ready(1)
    }
    await snap('king')
  }
  assert.deepEqual(workers, [])
  if (width === 1360) {
    await btn('末日幻影').click()
    await btn('星启三队').click()
    await ready(3)
    await btn('稳定通关').click()
    await page.getByLabel('推演预算', { exact: true }).selectOption('4')
    await btn('复核本档').click()
    await page.locator('.sp-result,.sp-err').waitFor({ timeout: 10000 })
    console.log('review', await page.locator('.sp-result,.sp-err').innerText())
    await snap('result')
    assert.equal(await page.locator('.sp-err').count(), 0)
    assert.ok(workers.length > 0)
    await btn('冲分').click()
    assert.equal(await page.locator('.sp-result').count(), 0)
    await btn('复核本档').click()
    await btn('停止复核').click()
    await btn('复核本档').waitFor()
  }
  assert.deepEqual(errors, [])
  await page.close()
}
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (const width of (process.env.W || '1360,390,820,320').split(',').map(Number))
      await check(browser, width)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
