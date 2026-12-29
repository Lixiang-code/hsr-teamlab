// 只读实际个人贡献，不发起战斗。另有合成边界用例覆盖未测和四靶情况。
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
async function check(browser, width) {
  const p = await browser.newPage({
    viewport: { width, height: 940 },
    locale: 'zh-CN',
    colorScheme: width === 390 ? 'light' : 'dark',
  })
  p.setDefaultTimeout(9000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (r.method() !== 'GET') errors.push(r.url())
  })
  p.on('worker', (w) => errors.push(w.url()))
  const button = (name) => p.getByRole('button', { name, exact: true })
  const rows = p.locator('.rk-list > .rk-group[data-role]')
  const layout = async () => {
    const bad = await p
      .locator('html,.rk-line,.rk-summary,.rk-role-tabs,.rk-role-team,.rk-usage,.rk-proof,.rk-person')
      .evaluateAll((xs) => xs.filter((x) => x.scrollWidth > x.clientWidth + 2).map((x) => x.className))
    assert.deepEqual(bad, [])
  }
  try {
    await p.goto(root + '/?view=rank&list=heroes&tier=1&mode=2')
    await rows.first().waitFor()
    assert.match(await rows.first().locator('.rk-proof').innerText(), /个人占比/)
    await layout()
    for (const [role, title] of [
      ['support', '辅助榜'],
      ['sustain', '盾奶榜'],
    ]) {
      await button(title).click()
      await p
        .locator('[data-role="' + role + '"]')
        .first()
        .waitFor()
      const votes = await rows
        .locator('.rk-usage')
        .evaluateAll((xs) => xs.map((x) => [+x.dataset.uses, +x.dataset.pool]))
      assert.ok(
        votes.length > 1 &&
          votes.every(
            ([a, n], i) => n > 0 && n <= 100 && a <= n && a >= 1 && (!i || votes[i - 1][0] >= a),
          ),
      )
      assert.equal(await p.getByLabel('角色排序').count(), 0)
      if (role === 'sustain') assert.match(await rows.first().locator('.rk-proof').innerText(), /保护/)
      const name = await rows.first().locator('.rk-person b').innerText()
      await layout()
      if (width > 1100) {
        // 不依赖某一队恰好同时有配速和分金变体。保留真实头像、说明与表格宽度。
        const bounds = await rows
          .first()
          .locator('.rk-role-team')
          .evaluate((cell) => {
            const heading = cell.querySelector('.rk-names > span')
            const sample = heading.cloneNode(false)
            sample.style.maxWidth = '204px'
            sample.innerHTML = `<b>格调 · 升格晴歌</b>
            <span class="board-order">砂金·戏浪 +3.6 速</span>
            <span class="rk-allocation" data-kind="gold">金数分配变体</span>`
            heading.replaceWith(sample)
            try {
              const proof = cell.querySelector('.rk-proof').getBoundingClientRect()
              const tags = Array.from(sample.children, (el) => el.getBoundingClientRect())
              return {
                visible: proof.height > 0 && tags.every((box) => box.height > 0),
                wrapped: tags.at(-1).top >= tags[0].bottom,
                gap: proof.top - Math.max(...tags.map((box) => box.bottom)),
              }
            } finally {
              sample.replaceWith(heading)
            }
          })
        assert.ok(bounds.visible && bounds.wrapped, title + ' 应能展示换行标签和角色作用')
        assert.ok(bounds.gap >= 0, title + ' 标签与角色作用重叠 ' + -bounds.gap + 'px')
      }
      await rows.first().locator('.rk-person').click()
      await rows.first().locator('.rk-combos').waitFor()
      await layout()
      await rows.first().locator('.rk-person').click()
      const input = p.getByLabel('搜索榜单角色')
      await input.fill(name)
      assert.equal(
        await rows.first().locator('.rk-usage').getAttribute('data-pool'),
        String(votes[0][1]),
      )
      await input.fill('')
      await p.reload()
      await rows.first().waitFor()
      assert.equal(await button(title).getAttribute('aria-pressed'), 'true')
      console.log(width, title, name, votes[0].join('/'))
    }
    await button('输出榜').click()
    await button('速通').click()
    const fastest = rows.locator('.rk-hero > .rk-usage.rk-time')
    await fastest.first().waitFor()
    const times = await fastest.evaluateAll((els) => els.map((el) => Number(el.dataset.av)))
    assert.ok(times.length > 1 && times.every((t, i) => t >= 0 && (!i || times[i - 1] <= t)))
    assert.match(await fastest.first().innerText(), /行动值/)
    assert.match(await rows.first().locator('.rk-value.rk-individual').innerText(), /个人占比/)
    await layout()
    await rows.first().locator('.rk-person').click()
    const lead = rows.first().locator('.rk-combos .rk-time').first()
    assert.equal(Number(await lead.getAttribute('data-av')), times[0])
    await layout()
    await button('输出分').click()
    await rows.first().locator('.rk-identity').click()
    await button('查看配装').click()
    await p.locator('.rank-gear-view').waitFor()
    assert.deepEqual(errors, [])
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
    for (const w of (process.env.W || '1360,390,320').split(',').map(Number)) await check(b, w)
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
