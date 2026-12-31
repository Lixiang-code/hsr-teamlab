// 成绩卡、四人配装和只读面板来自同一行。浏览期间不应触发模拟。
const assert = require('node:assert/strict')
const { mkdirSync } = require('node:fs')
const { join } = require('node:path')
const { chromium } = require('playwright-core')
const url = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const shots = process.env.SCREENSHOTS
async function check(browser, width, height, dark) {
  const mobile = width <= 430
  const p = await browser.newPage({
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
    locale: 'zh-CN',
    colorScheme: dark ? 'dark' : 'light',
  })
  const problems = []
  p.on('pageerror', (e) => problems.push(e.message))
  p.on('worker', (w) => problems.push(w.url()))
  p.on('request', (r) => {
    if (r.method() === 'POST') problems.push(r.url())
  })
  p.setDefaultTimeout(16000)
  try {
    await p.goto(url + '/?view=season&stage=as-3023-4-1&tier=1&q=' + encodeURIComponent('火花 四欢愉'))
    await p.locator('.sb-row[data-lineup="sparxie-aha"] .sb-team').first().click()
    const detail = p.locator('dialog.sb-detail[open]')
    await detail.waitFor()
    const reason = detail.locator('.sb-rationale')
    assert.match(await reason.innerText(), /配队思路/)
    assert.ok(await reason.locator('p').isVisible())
    assert.equal(await reason.locator('details,summary,button').count(), 0)
    const people = detail.locator('.sb-inspect')
    assert.equal(await people.count(), 4)
    await p.mouse.move(0, 0)
    await p.evaluate(() => document.fonts.ready)
    // 窄屏会隐藏属性小图标，浏览器会将其延迟到再次可见时才解码。
    await people.locator('img:visible').evaluateAll((icons) =>
      Promise.all(
        icons.map((icon) =>
          icon.decode().catch(() => {
            throw new Error('配装图标加载失败 ' + icon.src)
          }),
        ),
      ),
    )
    const bad = await detail.evaluate((el) =>
      [
        el,
        ...el.querySelectorAll(
          '.sb-panels,.sb-inspect,.mc-person,.mc-gear,.mc-name,.mc-role,.mc-cone,.stat-pairs,.stat-pairs > div,.sb-preview-actions',
        ),
      ]
        .filter((n) => !n.clientWidth || n.scrollWidth > n.clientWidth + 1)
        .map((n) => [n.className, n.scrollWidth, n.clientWidth]),
    )
    assert.deepEqual(bad, [], width + 'px 详情横向溢出 ' + JSON.stringify(bad))
    const shown = await people.evaluateAll((els) =>
      els.map((el) => {
        const cone = el.querySelector('.mc-cover').dataset
        const icons = el.querySelector('.mc-portrait .mc-traits')
        return {
          id: el.dataset.member,
          rank: cone.rank,
          items: [cone.cone, ...Array.from(el.querySelectorAll('.mc-set'), (s) => s.dataset.set)],
          pieces: Array.from(el.querySelectorAll('.mc-set small'), (s) => Number(s.textContent)),
          traits: icons.textContent.trim(),
          icons: Array.from(icons.querySelectorAll('img,svg'), (i) => i.clientWidth),
          role: el.querySelector('.mc-person .mc-role').innerText,
          top: el.querySelector('.stat-pairs').getBoundingClientRect().top,
          stats: Array.from(el.querySelectorAll('.stat-pairs > div'), (r) => [
            r.dataset.stat,
            r.querySelector('dd').title,
          ]),
        }
      }),
    )
    assert.equal(new Set(shown.map((n) => n.top)).size, width > 910 ? 1 : 2)
    if (shots)
      await p.screenshot({ path: join(shots, 'squad-' + width + '.png'), animations: 'disabled' })
    for (const [i, card] of shown.entries()) {
      assert.equal(card.traits, '')
      assert.equal(card.icons.length, 2)
      assert.ok(card.icons.every((w) => w >= 14))
      assert.ok(card.role.length)
      assert.equal(
        card.pieces.reduce((a, b) => a + b, 0),
        6,
      )
      assert.equal(card.stats[0][0], 'spd')
      assert.ok(card.stats.length >= 4)
      // 头像、装备、属性和键盘入口都应打开所点成员。
      const member = people.nth(i)
      if (i === 3) await member.locator('.squad-top').press('Enter')
      else if (i === 2) {
        // 按钮的扩展点击区覆盖属性表，按卡片坐标点中表格。
        const position = await member.evaluate((el) => {
          const stats = el.querySelector('.stat-pairs').getBoundingClientRect()
          const origin = el.getBoundingClientRect()
          return {
            x: stats.left - origin.left + stats.width / 2,
            y: stats.top - origin.top + stats.height / 2,
          }
        })
        await member.click({ position })
      } else await member.locator(i === 0 ? '.mc-portrait' : '.mc-cover').click()
      const gear = p.locator('dialog.rank-gear-view[open]')
      const preview = gear.locator('.gp-preview')
      const actual = await preview.evaluate((el) => ({
        id: el.dataset.member,
        rank: el.dataset.rank,
        items: Array.from(el.querySelectorAll('[data-gear] [data-item]'), (n) => n.dataset.item),
        stats: Object.fromEntries(
          Array.from(el.querySelectorAll('.gp-stats [data-stat]'), (r) => [
            r.dataset.stat,
            r.querySelector('dd').title,
          ]),
        ),
      }))
      assert.equal(actual.id, card.id)
      assert.equal(actual.rank, card.rank)
      assert.deepEqual(actual.items, card.items)
      for (const [k, value] of card.stats) assert.equal(actual.stats[k], value, card.id + ' / ' + k)
      await gear.locator('.rg-back').click()
      await gear.waitFor({ state: 'hidden' })
    }
    await detail.locator('.sb-samples summary').click()
    await detail.locator('.sb-samples details[open] .sb-attempts [data-best]').waitFor()
    await p.keyboard.press('Escape')
    await detail.waitFor({ state: 'hidden' })
    assert.deepEqual(problems, [])
    console.log(width, '攻略四人卡、头像图标、配队思路、装备与属性逐人核对通过')
  } finally {
    await p.close()
  }
}
;(async () => {
  if (shots) mkdirSync(shots, { recursive: true })
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (const dimensions of [
      [1280, 664, false],
      [960, 800, true],
      [768, 1024, false],
      [390, 844, false],
      [320, 740, true],
    ])
      await check(b, ...dimensions)
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
