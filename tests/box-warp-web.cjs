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
async function check(browser, width) {
  const page = await browser.newPage({
    viewport: { width, height: 920 },
    locale: 'zh-CN',
    hasTouch: width < 600,
    colorScheme: width < 600 ? 'dark' : 'light',
  })
  const errors = []
  page.setDefaultTimeout(30000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (!['GET', 'HEAD'].includes(r.method())) errors.push(r.url())
  })
  const btn = (name) => page.getByRole('button', { name, exact: true }).first()
  const fit = async () => {
    const overflow = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,.bx-switch,.warp,.warp-card,.warp-panel,.warp-ranks,.warp-node,.warp-result summary,.warp-node button,.warp-foot,.warp-actions,.warp-relics,.warp-relics .bx-farm-set',
        ),
      ]
        .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 2)
        .map((e) => [e.className, e.clientWidth, e.scrollWidth]),
    )
    assert.deepEqual(overflow, [])
  }
  const jobs = () => page.evaluate(() => window.jobs.slice())
  const guideData = () =>
    page.evaluate(async () => {
      const db = await new Promise((res, rej) => {
        const r = indexedDB.open('hsr.personal.guide')
        r.onsuccess = () => res(r.result)
        r.onerror = () => rej(r.error)
      })
      const data = await new Promise((res, rej) => {
        const r = db.transaction('results').objectStore('results').getAll()
        r.onsuccess = () => res(r.result)
        r.onerror = () => rej(r.error)
      })
      db.close()
      return data.filter((r) => r.trials || r.depth)
    })
  const read = () => page.evaluate((k) => localStorage.getItem(k), key)
  try {
    await page.clock.setFixedTime(new Date('2026-12-31T10:00:00+08:00'))
    await page.addInitScript(
      ({ k, s }) => {
        if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify(s))
        window.jobs = []
        const post = Worker.prototype.postMessage
        Worker.prototype.postMessage = function (d, ...rest) {
          if (d.type === 'warp') window.jobs.push(d.restoreOnly ? 'restore' : 'warp')
          return post.call(this, d, ...rest)
        }
      },
      { k: key, s: session },
    )
    await page.goto(url + '/?view=box')
    const initial = await read()
    await btn('我的攻略').click()
    await btn('末日幻影').click()
    await page.getByLabel('挑战范围').selectOption({ label: '节点一' })
    await page.locator('.bpg-choices button').filter({ hasText: '快速试算' }).click()
    await page.locator('.bpg-research .primary').click()
    await page.getByText('快速试算完成', { exact: true }).waitFor()
    const before = await guideData()
    const actual = await page.locator('.bpg-team').first().innerText()
    await btn('虚空抽卡').click()
    await page.getByText('计算抽卡的收益', { exact: true }).waitFor()
    const options = page.locator('.warp-foot .bx-plight')
    const inline = async (n) => {
      const rects = await options.locator('label').evaluateAll((labels) =>
        labels.map((label) => {
          const c = label.querySelector('input').getBoundingClientRect()
          const range = document.createRange()
          range.selectNodeContents(label.lastChild)
          const r = range.getBoundingClientRect()
          return [
            Math.abs(r.y + r.height / 2 - c.y - c.height / 2),
            r.left - c.right,
            range.getClientRects().length,
          ]
        }),
      )
      assert.equal(rects.length, n)
      assert.ok(
        rects.every(([dy, dx, count]) => dy < 3 && dx >= 0 && count === 1),
        JSON.stringify(rects),
      )
    }
    await inline(1)
    await options.getByRole('checkbox', { name: '含绝境' }).check()
    await inline(2)
    await fit()
    await options.getByRole('checkbox', { name: '含绝境' }).uncheck()
    await page.getByLabel('比较玩法').selectOption('as')
    await btn('艾莲').click()
    await btn('雨天请勿排班').click()
    await page.getByLabel('雨天请勿排班操作').selectOption('1')
    await fit()
    await btn('计算收益').click()
    await btn('重新比较').waitFor({ timeout: 100000 })
    const summary = page.locator('.warp-result summary').first()
    await summary.click()
    await fit()
    const relics = page.getByRole('region', { name: '所选角色遗器推荐' })
    await page.locator('.warp-report-head').getByRole('button', { name: '遗器推荐' }).click()
    const cards = relics.locator('.bx-farm-set')
    await cards.first().waitFor()
    const afterIds = await page.evaluate(() =>
      [
        ...new Set(
          JSON.parse(localStorage.getItem('hsr.personal.warp.last')).reports.flatMap(
            (r) =>
              r.after?.rows.flatMap((row) =>
                row.config.team
                  .filter((m) => m.id === '1514')
                  .flatMap((m) => [m.set1, m.set2, m.planar]),
              ) ?? [],
          ),
        ),
      ].sort(),
    )
    assert.deepEqual(await cards.evaluateAll((list) => list.map((e) => e.dataset.set).sort()), afterIds)
    // 没有本地图标时，头像里会显示缩写。只核对头像旁的完整角色名。
    const names = await relics.locator('.bx-farm-heroes > span').evaluateAll((heroes) =>
      heroes.map((hero) => {
        const label = hero.cloneNode(true)
        label.querySelector('[aria-hidden="true"]')?.remove()
        return label.textContent
      }),
    )
    assert.ok(names.length > 0 && names.every((n) => n.trim() === '艾莲'))
    await relics.getByLabel('只看套装').check()
    assert.equal(await relics.locator('.bx-farm-items').count(), 0)
    await cards.first().locator('.bx-farm-title').click()
    await page.locator('dialog.bx-farm-dialog[open] .bx-farm-who').first().waitFor()
    await page.keyboard.press('Escape')
    await relics.getByLabel('只看套装').uncheck()
    const panel = page.locator('.warp-panel').last()
    assert.match(await panel.innerText(), /复用攻略 [1-9]/)
    console.log(width, (await panel.innerText()).slice(0, 315))
    if (process.env.QA_SCREEN)
      await page
        .locator('.bx-page')
        .screenshot({ path: process.env.QA_SCREEN + '/box-' + width + '.png' })
    if (width === 390) {
      await page.setViewportSize({ width: 320, height: 850 })
      await fit()
      await page.setViewportSize({ width, height: 920 })
    }
    await page.locator('.warp-node button').nth(1).click()
    await page.locator('dialog .sb-allocation').waitFor()
    assert.match(await page.locator('dialog').innerText(), /虚空抽卡模拟/)
    await btn('战斗回放').click()
    await page.locator('.tactic-replay-modal .timeline.rp').waitFor()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    const displayed = await summary.innerText()
    const history = await guideData()
    assert.deepEqual(
      history.filter((r) => r.depth),
      before.filter((r) => r.depth),
    )
    assert.ok(history.length > before.length)
    for (const r of history.filter((r) => r.trials)) {
      const el = r.config.team.find((m) => m.id === '1514')
      assert.equal(el.eidolon, 0)
      assert.ok(r.config.team.every((m) => m.cone !== '23066' || m.rank === 1))
    }
    assert.ok(history.some((r) => r.stage === 'as-3023-4-3' && r.trials.length === 6))
    const previous = await jobs()
    await btn('艾莲').click()
    assert.equal(await summary.count(), 0)
    await btn('艾莲').click()
    await summary.waitFor()
    assert.equal(await summary.innerText(), displayed)
    await btn('雨天请勿排班').click()
    assert.equal(await summary.count(), 0)
    await btn('雨天请勿排班').click()
    assert.equal(await page.getByLabel('雨天请勿排班操作').inputValue(), '1')
    await summary.waitFor()
    assert.equal(await summary.innerText(), displayed)
    assert.deepEqual(await jobs(), previous)
    await btn('艾莲').click()
    await page.reload()
    await btn('艾莲').click()
    await summary.waitFor()
    assert.equal(await summary.innerText(), displayed)
    assert.deepEqual(await jobs(), [])
    console.log('toggle, reload, reverse order, no new runs, valid history', history.length)

    await page.reload()
    await page.getByText(/已恢复上次比较/).waitFor()
    assert.equal(await summary.innerText(), displayed)
    await cards.first().waitFor()
    assert.deepEqual(await cards.evaluateAll((list) => list.map((e) => e.dataset.set).sort()), afterIds)
    assert.equal(await page.getByLabel('比较玩法').inputValue(), 'as')
    assert.equal(await page.getByLabel('雨天请勿排班操作').inputValue(), '1')
    await btn('重新比较').click()
    await page
      .getByText(/抽后新增 0 场/)
      .first()
      .waitFor()
    await btn('艾莲').click()
    assert.equal(await relics.count(), 0)
    await btn('我的攻略').click()
    await page.locator('.bpg-team').first().waitFor()
    assert.ok((await page.locator('.bpg-team').first().innerText()).includes('实测'))
    const now = await guideData()
    for (const r of before.filter((r) => r.trials))
      assert.deepEqual(now.find((v) => v.key === r.key).trials.slice(0, r.trials.length), r.trials)
    assert.ok(actual.includes('实测'))
    assert.equal(await read(), initial)
    if (width === 1360) {
      // 模拟只有逐场数据的旧版本。仅清理本测试临时浏览器中的完整报告。
      await btn('虚空抽卡').click()
      await page.evaluate(async () => {
        const db = await new Promise((res, rej) => {
          const r = indexedDB.open('hsr.personal.warp.reports')
          r.onsuccess = () => res(r.result)
          r.onerror = () => rej(r.error)
        })
        const tx = db.transaction('reports', 'readwrite')
        tx.objectStore('reports').clear()
        await new Promise((res, rej) => {
          tx.oncomplete = res
          tx.onabort = rej
        })
        db.close()
      })
      await page.reload()
      await btn('艾莲').click()
      await btn('从已有样本恢复').click()
      await page.getByText(/未启动新战斗/).waitFor()
      assert.ok((await jobs()).every((kind) => kind === 'restore'))
      assert.equal(await page.locator('.warp-result').count(), 3)
      assert.equal(await read(), initial)
    }
    assert.deepEqual(errors, [])
  } catch (e) {
    console.log('errors', errors, (await page.locator('body').innerText()).slice(-850))
    throw e
  } finally {
    await page.close()
  }
}
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--renderer-process-limit=2'],
  })
  try {
    for (const width of [1360, 390]) await check(b, width)
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
