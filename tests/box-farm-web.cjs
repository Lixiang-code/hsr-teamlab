// 演示 BOX 真算一组、刷新、补齐剩余组。记录向 Worker 发送的补算请求，不能只看 UI 计数。
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const { join } = require('node:path')
const demo = require('../examples/demo-box.json')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    const p = await browser.newPage({ viewport: { width: 1360, height: 936 }, locale: 'zh-CN' })
    p.setDefaultTimeout(25000)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('request', (r) => {
      if (!['HEAD', 'GET'].includes(r.method())) errors.push(r.url())
    })
    await p.addInitScript((session) => {
      if (!localStorage.getItem('hsr.teamlab.personal-box.v1'))
        localStorage.setItem('hsr.teamlab.personal-box.v1', JSON.stringify(session))
      window.requests = []
      const post = Worker.prototype.postMessage
      Worker.prototype.postMessage = function (message, ...rest) {
        if (message?.type === 'farm' && message.input.fill)
          window.requests.push(message.input.targets.map((t) => t.id))
        return post.call(this, message, ...rest)
      }
    }, demo)
    const button = (name, area = p) => area.getByRole('button', { name, exact: true })
    const section = p.locator('.bx-farm')
    const fill = button('补算缺失挑战')
    const stop = button('停止补算')
    const modes = p.locator('.bx-farm-modes button')
    const cards = p.locator('.bx-farm-grid > .bx-farm-set')
    const requests = () => p.evaluate(() => window.requests)
    const pending = section.locator('.bx-farm-missing')
    const noResults = async () => {
      assert.equal(
        await section.locator('.bx-farm-results,.bx-farm-sources,.bx-farm-dialog').count(),
        0,
      )
      assert.equal(await cards.count(), 0)
    }
    const loaded = () => button('重新读取成绩').waitFor({ timeout: 180000 })
    const shot = async (name) => {
      await p.waitForTimeout(200)
      const problems = await p
        .locator(
          'html,.bx-switch,.bx-farm-top,.bx-farm-grid,.bx-farm-set,.bx-farm-spec,.bx-farm-modes,.bx-farm-tools,.bx-farm-subs,.bx-farm-source,.bx-farm-scroll,.bx-farm-jump,.bx-farm-effects,.bx-farm-sharing,dialog[open]',
        )
        .evaluateAll((els) =>
          els
            .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1)
            .map((e) => [e.className, e.clientWidth, e.scrollWidth]),
        )
      assert.deepEqual(problems, [], name)
      if (process.env.SCREENSHOTS)
        await p.screenshot({ path: join(process.env.SCREENSHOTS, name + '.png') })
    }
    await p.goto(root + '/?view=box')
    await button('遗器推荐').click()
    await fill.waitFor()
    assert.equal(await modes.count(), 4)
    await noResults()
    assert.match(await pending.innerText(), /还缺 6 组/)
    assert.deepEqual(await requests(), [])
    for (const name of ['异相仲裁', '混沌回忆', '虚构叙事'])
      await modes.filter({ hasText: name }).click()
    assert.match(await section.innerText(), /最多补算 84 场/)
    await fill.click()
    await stop.waitFor()
    await p.locator('.client-primary').getByText('英雄').click()
    await p.locator('.hero-index').waitFor()
    await p.locator('.client-primary').getByText('我的 BOX').click()
    await loaded()
    assert.equal((await requests()).length, 1)
    assert.ok((await cards.count()) > 0)
    assert.match(await section.locator('.bx-farm-results h2').innerText(), /末日幻影/)
    const first = await modes.first().innerText()
    const other = modes.filter({ hasText: '异相仲裁' })
    await other.click()
    await fill.waitFor()
    await noResults()
    assert.match(await pending.innerText(), /还缺 3 组.*异相仲裁/)
    await other.click()
    await loaded()
    assert.ok((await cards.count()) > 0)
    assert.equal((await requests()).length, 1)
    await p.reload()
    await fill.waitFor()
    assert.deepEqual(await requests(), [])
    assert.equal(await modes.first().innerText(), first)
    assert.match(await section.innerText(), /1 \/ 6 组已有成绩/)
    await noResults()
    assert.match(await pending.innerText(), /还缺 5 组.*异相仲裁.*混沌回忆.*虚构叙事/)
    assert.doesNotMatch(await pending.innerText(), /末日幻影/)
    for (const width of [1360, 390, 320]) {
      await p.setViewportSize({ width, height: 844 })
      await shot('missing-' + width)
    }
    await p.setViewportSize({ width: 1360, height: 936 })
    await fill.click()
    await stop.waitFor()
    await noResults()
    await p.waitForFunction(() => window.requests.length >= 2, null, { timeout: 90000 })
    await noResults()
    await loaded()
    assert.match(await section.innerText(), /6 \/ 6 组已有成绩/)
    assert.equal(await pending.count(), 0)
    assert.match(await section.locator('.bx-farm-results h2').innerText(), /4 种玩法/)
    assert.equal((await requests()).length, 5)
    assert.ok((await requests()).flat().every((id) => !id.startsWith('as-')))
    const names = await cards.locator('.bx-farm-title strong').allTextContents()
    assert.equal(names.length, new Set(names).size)
    assert(names.length >= 6)
    await shot('farm')
    const saved = await p.locator('.bx-farm-results').innerText()
    await p.reload()
    await loaded()
    assert.equal(await p.locator('.bx-farm-results').innerText(), saved)
    assert.deepEqual(await requests(), [])
    await p.locator('.bx-farm-sources summary').click()
    assert.equal(await p.locator('.bx-farm-source button').count(), 14)
    await p.locator('.bx-farm-source button').first().click()
    const detail = p.locator('dialog.sb-detail[open]')
    await button('战斗回放', detail).click()
    const replay = p.locator('dialog.tactic-replay-modal[open]')
    await replay.getByText('成绩已核对').waitFor()
    await button('关闭', replay).first().click()
    await button('关闭', detail).click()
    await p.locator('.bx-farm-sources summary').click()
    await button('隧洞遗器', section).click()
    assert.ok((await cards.count()) < names.length)
    assert.equal(await cards.locator('[data-main=bonus]').count(), 0)
    await button('全部', section).click()
    const search = p.getByRole('searchbox', { name: '筛选遗器需求' })
    await search.fill(names[0])
    assert.equal(await cards.count(), 1)
    await search.fill('')
    const compact = p.getByRole('checkbox', { name: '只看套装' })
    await compact.check()
    assert.equal(await cards.locator('.bx-farm-items').count(), 0)
    const dialog = p.locator('dialog.bx-farm-dialog[open]')
    const scroll = dialog.locator('.bx-farm-scroll')
    const firstCard = cards.first()
    await firstCard.locator('.bx-farm-title').click()
    await dialog.locator('.bx-farm-who').first().waitFor()
    assert.ok((await dialog.locator('h2').innerText()).includes(names[0]))
    await p.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await compact.uncheck()
    const nav = dialog.getByRole('navigation', { name: '按部位跳转' })
    const links = nav.locator('button')
    const active = nav.locator('button[aria-current="location"]')
    const orb = cards.filter({ hasText: '生命的翁瓦克' }).first()
    const effect = await orb.locator('.bx-farm-effects').innerText()
    assert.match(effect, /能量恢复效率.*5%.*行动提前.*40%.*120/)
    assert.doesNotMatch(effect, /4 件/)
    await orb.locator('.bx-farm-title').click()
    assert.equal(await links.count(), 2)
    assert.equal(await dialog.locator('.bx-farm-effects').innerText(), effect)
    assert.match(await dialog.locator('.bx-farm-overview').innerText(), /建议留.*件/)
    await links.last().click()
    assert.match(await active.innerText(), /连结绳/)
    assert.equal(await scroll.locator('section[data-slot]').count(), 2)
    await shot('farm-rope')
    await links.first().click()
    assert.match(await active.innerText(), /位面球/)
    assert.equal(await scroll.evaluate((e) => e.scrollTop), 0)
    await button('关闭', dialog).click()
    await button('隧洞遗器', section).click()
    const card = cards.filter({ hasText: '查看头部、手部与角色明细' }).first()
    const trigger = card.locator('.bx-farm-expand')
    for (const width of [1360, 970, 768, 390, 320]) {
      await p.setViewportSize({ width, height: 860 })
      await p.emulateMedia({ colorScheme: width === 390 ? 'dark' : 'light' })
      await p.evaluate(() => window.scrollTo(0, 0))
      await shot('farm-' + width)
      await trigger.evaluate((e) => e.scrollIntoView({ block: 'center' }))
      const before = await card.evaluate((e) => [window.scrollY, e.offsetHeight])
      await trigger.click()
      await dialog.locator('.bx-farm-who').first().waitFor()
      assert.equal(await cards.locator('.bx-farm-who').count(), 0)
      const summaries = dialog.locator('.bx-farm-summary')
      assert.equal(await summaries.count(), await dialog.locator('.bx-farm-who').count())
      assert.ok(
        await summaries.evaluateAll((rows) =>
          rows.every(
            (row) =>
              row.textContent.includes('汇总') &&
              getComputedStyle(row).borderBottomWidth !== '0px' &&
              row.nextElementSibling.classList.contains('bx-farm-who'),
          ),
        ),
      )
      assert.ok(
        (await dialog.locator('h2').innerText()).includes(
          await card.locator('strong').first().innerText(),
        ),
      )
      for (const slot of ['头部', '手部', '躯干', '脚部'])
        assert.ok((await dialog.innerText()).includes(slot))
      assert.equal(await scroll.evaluate((e) => e.scrollTop), 0)
      await shot('farm-detail-' + width)
      const close = button('关闭', dialog)
      const top = (await close.boundingBox()).y
      const fixed = (await nav.boundingBox()).y
      assert.equal(await links.count(), 4)
      assert.equal(await dialog.locator('.bx-farm-effects p').count(), 2)
      for (const index of [3, 2, 1, 0]) {
        const link = links.nth(index)
        await link.click()
        const dest = await link.getAttribute('aria-controls')
        assert.equal(await active.getAttribute('aria-controls'), dest)
        assert.ok(
          await scroll.evaluate((pane, id) => {
            const bounds = pane.getBoundingClientRect()
            const heading = document.getElementById(id).querySelector('h3').getBoundingClientRect()
            return heading.top >= bounds.top && heading.bottom <= bounds.bottom
          }, dest),
        )
        assert.equal((await nav.boundingBox()).y, fixed)
      }
      assert.equal(await scroll.evaluate((e) => e.scrollTop), 0)
      await scroll.evaluate((e) => {
        e.scrollTop = e.scrollHeight
      })
      if (await scroll.evaluate((e) => e.scrollHeight - e.clientHeight > 1)) {
        await active.filter({ hasText: '脚部' }).waitFor()
        await scroll.evaluate((e) => {
          e.scrollTop = 0
        })
        await active.filter({ hasText: '头部' }).waitFor()
      }
      assert.equal((await nav.boundingBox()).y, fixed)
      assert.equal((await close.boundingBox()).y, top)
      if (width === 768) await p.keyboard.press('Escape')
      else await close.click()
      await dialog.waitFor({ state: 'hidden' })
      assert.deepEqual(await card.evaluate((e) => [window.scrollY, e.offsetHeight]), before)
      assert.equal(await button('隧洞遗器', section).getAttribute('aria-pressed'), 'true')
    }
    await cards.first().locator('.bx-farm-title').click()
    await dialog.locator('.bx-farm-who').first().waitFor()
    await p.mouse.click(1, 1)
    await dialog.waitFor({ state: 'hidden' })
    assert.deepEqual(await requests(), [])
    await p.getByLabel('刷取推荐挑战范围').selectOption('solo')
    await loaded()
    assert.match(await section.innerText(), /14 \/ 14 组已有成绩/)
    await p.getByLabel('刷取推荐遗器档').selectOption('低')
    await fill.waitFor()
    assert.equal(await cards.count(), 0)
    assert.deepEqual(await requests(), [])
    await fill.click()
    await p.waitForFunction(() => window.requests.length >= 2, null, { timeout: 90000 })
    await stop.click()
    await p.getByText(/已停止/).waitFor()
    await noResults()
    await fill.waitFor()
    assert.match(await pending.innerText(), /还缺/)
    await button('我的攻略').click()
    await p.locator('.bpg-combined .bpg-team').first().waitFor()
    assert.deepEqual(errors, [])
    console.log(
      '四玩法、14 节点、跨页、补算复用、角色配装回放、留件明细、档位隔离、停止、回写通过',
      names.length,
      '套',
    )
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
