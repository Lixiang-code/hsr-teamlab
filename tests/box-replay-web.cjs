// 从干净的本地库存开始，真实快算三路，核对同场和单路入口均只回放一场。
const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { join } = require('node:path')
const { watchBattles } = require('./battle-runs.cjs')
const demo = require('../examples/demo-box.json')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const button = (root, name) => root.getByRole('button', { name, exact: true })
async function check() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    const page = await browser.newPage({
      viewport: { width: 1360, height: 920 },
      locale: 'zh-CN',
      colorScheme: 'light',
    })
    page.setDefaultTimeout(17000)
    const errors = []
    page.on('request', (r) => {
      if (!['GET', 'HEAD'].includes(r.method())) errors.push(r.method() + ' ' + r.url())
    })
    page.on('pageerror', (e) => errors.push(e.message))
    const probe = watchBattles(page)
    await probe.ready
    await page.addInitScript(
      (box) => localStorage.setItem('hsr.teamlab.personal-box.v1', JSON.stringify(box)),
      demo,
    )
    await page.goto(root + '/?view=box')
    await button(page, '我的攻略').click()
    await button(page, '末日幻影').click()
    await page.getByLabel('挑战范围').selectOption('trio')
    await page.locator('.bpg-team').first().waitFor()
    const choices = page.locator('.bpg-choices')
    assert.equal(await choices.locator('button').count(), 3)
    assert.match(await choices.locator('button[aria-pressed=true]').innerText(), /智能广搜/)
    assert.equal(await page.locator('.bpg-play').count(), 0)
    await choices.locator('[data-depth=quick]').click()
    await button(page, '开始试算').click()
    await page.getByText('快速试算完成', { exact: true }).waitFor({ timeout: 90000 })
    const joint = page.locator('.bpg-combined .bpg-team')
    await joint.first().waitFor()
    assert.equal(await joint.count(), 3)
    assert.match(await page.locator('.bpg-combined .bpg-head').innerText(), /达标 \d\/6/)
    const draft = () => page.evaluate(() => localStorage.getItem('hsr:last:1'))
    const before = await draft()
    const dialog = page.locator('dialog.tactic-replay-modal[open]')
    const details = page.locator('dialog.sb-detail[open]')
    let expected,
      count = 0
    async function fit(label, width) {
      const issues = await page
        .locator(
          'html,.bpg-choices,.bpg-row,.bpg-ops,.sb-official-actions,dialog[open],.sb-replay-caption,.tactic-replay-modal .rp',
        )
        .evaluateAll((els) =>
          els
            .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 2)
            .map((e) => [e.className, e.clientWidth, e.scrollWidth]),
        )
      assert.deepEqual(issues, [], label + ' at ' + width)
      if (process.env.SCREENSHOTS)
        await page.screenshot({
          path: join(process.env.SCREENSHOTS, 'box-' + label + '-' + width + '.png'),
        })
    }
    async function play(card, detail, width) {
      const score = await card.locator('.bpg-score strong').innerText()
      const info = await card.locator('.bpg-info strong').innerText()
      if (detail) {
        await card.locator('.bpg-info').click()
        await details.waitFor()
        await fit('detail', width)
      }
      const from = detail ? details : card
      assert.equal(await button(from, '载入队伍').count(), 1)
      const play = button(from, '战斗回放')
      const number = Number((await play.getAttribute('title')).match(/第 (\d+) 场/)[1])
      if (!detail) {
        expected ??= number
        assert.equal(number, expected)
      }
      await play.click()
      await dialog.locator('.timeline.rp').waitFor()
      const caption = await dialog.locator('.sb-replay-caption').innerText()
      assert.ok(
        caption.includes(score) &&
          caption.includes((detail ? '单路最佳' : '整套同场') + ' · 第 ' + number + ' 场') &&
          caption.includes('成绩已核对'),
        caption,
      )
      assert.ok((await dialog.locator('h2').first().innerText()).includes(info))
      const jobs = await probe.snapshot()
      assert.equal(jobs.count, ++count)
      assert.equal(JSON.parse(jobs.last.replay).index, number - 1)
      await fit('play', width)
      await button(dialog, '下一步').first().click()
      await button(dialog, '关闭').first().click()
      await dialog.waitFor({ state: 'hidden' })
      if (detail) await button(details, '关闭').first().click()
      assert.equal(await draft(), before)
      console.log(width, info, caption.replace(/\s+/g, ' '))
    }
    for (const [i, width] of [1360, 390, 320].entries()) {
      await page.setViewportSize({ width, height: width > 500 ? 920 : 846 })
      await page.emulateMedia({ colorScheme: width === 390 ? 'dark' : 'light' })
      await page.locator('.bpg-choices').evaluate((e) => e.scrollIntoView({ block: 'start' }))
      await fit('list', width)
      await play(joint.nth(i), false, width)
      await play(page.locator('.bpg-results [data-source=local]').first(), true, width)
    }
    // 在本测试的隔离浏览器模拟升级前只保存了两场初测的任务。
    const saved = await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open('hsr.personal.guide')
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const rows = []
            const tx = open.result.transaction('results', 'readwrite')
            const cursor = tx.objectStore('results').openCursor()
            cursor.onsuccess = () => {
              const c = cursor.result
              if (!c) return
              const value = c.value
              if (value.depth === 'quick') {
                delete value.quickFinalists
                c.update(value)
              } else if (value.trials) {
                value.trials.length = value.damage.length = 2
                rows.push([value.key, value.trials, value.damage])
                c.update(value)
              }
              c.continue()
            }
            tx.oncomplete = () => {
              open.result.close()
              resolve(rows)
            }
            tx.onabort = () => reject(tx.error)
          }
        }),
    )
    assert.ok(saved.length > 0)
    await page.reload()
    await page.getByText(/已保留旧版快算成绩/).waitFor()
    assert.equal(await page.locator('.bpg-track progress').count(), 0)
    await button(page, '重算').click()
    await page.getByText('快速试算完成', { exact: true }).waitFor({ timeout: 90000 })
    // 慢网首次载入可能先用随包榜，刷新后切换到动态榜。核对每条旧记录，只有新来的候选需要从零开始。
    const rows = await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open('hsr.personal.guide')
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const get = open.result.transaction('results').objectStore('results').getAll()
            get.onsuccess = () => {
              open.result.close()
              resolve(get.result.filter((r) => r.trials).map((r) => [r.key, r.trials, r.damage]))
            }
            get.onerror = () => reject(get.error)
          }
        }),
    )
    const restored = new Map(
      rows.map(([key, trials, damage]) => [key, [trials.slice(0, 2), damage.slice(0, 2)]]),
    )
    for (const [key, trials, damage] of saved) assert.deepEqual(restored.get(key), [trials, damage])
    const total = await page.locator('.bpg-track progress').evaluate((e) => e.max)
    const reused = total + saved.length * 2 - rows.reduce((n, [, trials]) => n + trials.length, 0)
    const progress = await page.locator('.bpg-track').innerText()
    assert.equal(Number(progress.match(/复用 (\d+) 场/)?.[1] ?? 0), reused)
    assert.equal(reused, (saved.length - (rows.length - saved.length)) * 2)
    console.log(
      '旧版快算升级后保留',
      saved.length * 2,
      '场，复用',
      reused,
      '场，新候选',
      rows.length - saved.length,
      '队',
    )
    if (rows.length !== saved.length) {
      await button(page, '重算').click()
      await page.getByText('快速试算完成', { exact: true }).waitFor({ timeout: 90000 })
      assert.ok((await page.locator('.bpg-track').innerText()).includes('复用 ' + total + ' 场'))
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
check().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
