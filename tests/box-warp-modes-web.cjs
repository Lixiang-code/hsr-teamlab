const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const url = process.env.TEST_URL || 'http://127.0.0.1:8897'
const key = 'hsr.teamlab.personal-box.v1'
const session = {
  box: {
    version: 1,
    full: false,
    heroes: Object.fromEntries(
      ['1514', '1515', '1512', '1217'].map((id) => [id, { eidolon: 0, exRank: false }]),
    ),
    cones: { 23066: { 1: 1 } },
  },
  tab: 'hero',
  hero: { index: 0, checked: [], mode: 'manual' },
  cone: { index: 0, checked: [] },
  finished: true,
}

async function check(browser) {
  const page = await browser.newPage({ viewport: { width: 1360, height: 920 }, locale: 'zh-CN' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => page.getByRole('button', { name, exact: true }).first()
  const quick = btn('快速模式'),
    strict = btn('严格模式')
  const summaries = page.locator('.warp-result summary'),
    warning = page.locator('.warp-depth-warning')
  await page.clock.setFixedTime(new Date('2026-12-31T10:00:00+08:00'))
  await page.addInitScript(
    ({ key, session }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(session))
      window.runs = []
      const post = Worker.prototype.postMessage
      Worker.prototype.postMessage = function (d, ...args) {
        if (d.type === 'warp') {
          const entry = { depth: d.input.depth, stages: d.input.nodes.map((t) => t.id) }
          window.runs.push(entry)
          const end = ({ data: m }) => {
            if (m.type === 'result') {
              entry.stats = m.result.stats
              entry.prior = m.result.baselineDepth
              this.removeEventListener('message', end)
            }
          }
          this.addEventListener('message', end)
        }
        return post.call(this, d, ...args)
      }
    },
    { key, session },
  )
  const jobs = () => page.evaluate(() => window.runs)
  async function finish() {
    await page.locator('.warp-progress').waitFor({ state: 'hidden', timeout: 180000 })
    await btn('重新比较').waitFor()
    assert.equal(await summaries.count(), 3)
  }
  try {
    await page.goto(url + '/?view=box')
    await btn('我的攻略').click()
    await btn('末日幻影').click()
    await page.getByLabel('挑战范围').selectOption({ label: '节点一' })
    await page.locator('.bpg-choices [data-depth="wide"]').click()
    await page.locator('.bpg-research .primary').click()
    await page.getByText('智能广搜完成', { exact: true }).waitFor({ timeout: 90000 })
    await btn('虚空抽卡').click()
    assert.equal(await strict.getAttribute('aria-pressed'), 'true')
    await page.getByLabel('比较玩法').selectOption('as')
    await page.getByLabel('比较范围').selectOption('solo')
    await btn('艾莲').click()
    await quick.click()
    await btn('计算收益').click()
    await page.locator('.warp-progress').waitFor()
    assert.ok(await strict.isDisabled())
    await finish()
    const first = await jobs()
    assert.deepEqual(
      first.map((r) => r.depth),
      ['quick', 'quick', 'quick'],
    )
    assert.equal(first[0].prior, 'wide')
    assert.equal(first[0].stats.baseline, 0)
    assert.ok(first.slice(1).every((r) => !r.prior && r.stats.baseline > 0))
    assert.match(await warning.innerText(), /1 组.*智能广搜.*可能遗漏/s)
    const old = await summaries.allInnerTexts()
    assert.match(old[0], /抽前沿用智能广搜/)
    for (const width of [1360, 390, 320]) {
      await page.setViewportSize({ width, height: 885 })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      if (process.env.QA_SCREEN)
        await page
          .locator('.warp')
          .screenshot({ path: process.env.QA_SCREEN + '/depth-' + width + '.png' })
    }
    await warning.getByRole('button', { name: '严格模式重算' }).click()
    await page.locator('.warp-progress').waitFor()
    assert.equal(await strict.getAttribute('aria-pressed'), 'true')
    assert.equal(await quick.isDisabled(), true)
    assert.equal(await page.getByLabel('比较玩法').inputValue(), 'as')
    assert.equal(await page.getByLabel('比较范围').inputValue(), 'solo')
    assert.equal(await page.getByLabel('艾莲目标星魂').inputValue(), '1')
    await finish()
    assert.equal((await jobs()).length, 6)
    assert.ok((await jobs()).slice(3).every((r) => r.depth === 'wide' && !r.prior))
    assert.equal(await warning.count(), 0)
    await quick.click()
    assert.deepEqual(await summaries.allInnerTexts(), old)
    assert.equal((await jobs()).length, 6)
    await btn('重新比较').click()
    await finish()
    assert.ok((await jobs()).slice(-3).every((r) => r.prior === 'wide' && r.stats.baseline === 0))
    await page.reload()
    await page.getByText(/已恢复上次比较/).waitFor()
    assert.equal(await quick.getAttribute('aria-pressed'), 'true')
    await strict.click()
    await summaries.nth(2).waitFor()
    assert.deepEqual(await jobs(), [])
    assert.equal(await warning.count(), 0)
    await quick.click()
    await btn('严格模式重算').click()
    await finish()
    const retry = await jobs()
    assert.equal(retry.length, 3)
    assert.ok(
      retry.every((r) => r.depth === 'wide' && !r.prior && !r.stats.baseline && !r.stats.changed),
    )
    await quick.click()
    await warning.waitFor()
    assert.deepEqual(errors, [])
    console.log('快速、严格、分组沿用广搜、范围提示、模式恢复、报告隔离通过', first)
  } catch (e) {
    console.log(errors, await jobs(), (await page.locator('body').innerText()).slice(0, 850))
    throw e
  } finally {
    await page.close()
  }
}
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    await check(browser)
  } finally {
    await browser.close()
  }
})()
