const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { join } = require('node:path')
require('tsx/cjs/api').register()
const { restoreCatalog } = require('../src/engine/boardCatalogPatch.ts')
const { isRetired } = require('../src/engine/seasonLife.ts')
const { lineupById, installDiscoveries } = require('../src/engine/lineups.ts')
const { identity } = require('../src/engine/model.ts')
const { boardTiers } = require('../src/engine/teamBench.ts')
const root = process.env.TEST_URL || 'http://127.0.0.1:8897'
const folder = process.env.SCREENSHOTS

// 随包成绩不一定有调速或操作优化。临时副本保留真实的四档队伍、金数和列宽。
async function soloLayout(page, width) {
  const errors = await page.locator('.sp-cols-1').evaluate((sheet) => {
    const copy = sheet.cloneNode(true)
    sheet.replaceWith(copy)
    try {
      const errors = []
      const teams = [...copy.querySelectorAll('.sp-team')]
      const orders = ['藿藿 -0.9 速', '瓦尔特 +1.2 速', '开拓者·记忆 +0.3 速']
      for (const [i, team] of teams.entries()) {
        team.querySelectorAll('.board-order,.board-tactic').forEach((tag) => tag.remove())
        const tags = team.querySelector('.tb-tag').parentElement
        if (orders[i])
          tags.insertAdjacentHTML(
            'beforeend',
            '<span class="board-order"><svg width="13" height="13"></svg>' + orders[i] + '</span>',
          )
        if (i === 2)
          tags.insertAdjacentHTML(
            'beforeend',
            '<span class="board-tactic"><svg width="13" height="13"></svg>操作优化</span>',
          )
      }
      const rect = (el) => el.getBoundingClientRect()
      const first = [...teams[0].querySelectorAll('.hsr-face')].map(rect)
      for (const team of teams) {
        const label = team.getAttribute('aria-label')
        const slots = team.querySelectorAll('.sp-faces > span')
        if (team.scrollWidth > team.clientWidth + 1) errors.push([label, '横向溢出'])
        if (slots.length !== 4) errors.push([label, '头像数', slots.length])
        for (const [i, slot] of slots.entries()) {
          const face = rect(slot.querySelector('.hsr-face'))
          const mark = rect(slot.querySelector('.tb-member'))
          if (Math.abs(face.x - first[i].x) > 1) errors.push([label, '头像错列', i, face.x, first[i].x])
          if (mark.top < face.bottom || Math.abs(mark.left + mark.right - face.left - face.right) > 2)
            errors.push([label, '星魂光锥错位', i])
        }
        const cells = [
          ...team.querySelectorAll(
            '.hsr-face,.tb-member,.sp-points,.tb-tag strong,.board-order,.board-tactic',
          ),
        ]
        const bounds = rect(team)
        for (const [i, el] of cells.entries()) {
          const a = rect(el)
          if (
            !a.width ||
            !a.height ||
            a.left < bounds.left - 1 ||
            a.right > bounds.right + 1 ||
            a.top < bounds.top - 1 ||
            a.bottom > bounds.bottom + 1
          )
            errors.push([label, '标签越界', el.className])
          for (const other of cells.slice(i + 1)) {
            const b = rect(other)
            if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)
              errors.push([label, '重叠', el.className, other.className])
          }
        }
      }
      return errors
    } finally {
      copy.replaceWith(sheet)
    }
  })
  assert.deepEqual(errors, [], '单队头像或标签布局异常 ' + width + 'px')
}

async function check(browser, width) {
  const page = await browser.newPage({
    viewport: { width, height: 1080 },
    locale: 'zh-CN',
    colorScheme: width === 390 ? 'light' : 'dark',
  })
  const errors = [],
    workers = []
  const bundled = require('../src/engine/seasonPicks.json')
  let monthly = Promise.resolve(bundled)
  page.on('response', (r) => {
    const path = new URL(r.url()).pathname
    if (!path.startsWith('/api/') || !r.ok()) return
    if (path.endsWith('/seasonPicks.json')) monthly = r.json()
    if (path.endsWith('/views/catalog.json'))
      monthly = r.json().then(({ patch }) => restoreCatalog(bundled, patch))
  })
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
    const index = await monthly
    installDiscoveries(index.discoveries ?? [], index.defense, index.findings)
    for (const teams of ids) {
      const roster = teams.flatMap((id) => lineupById.get(id).team.map(identity))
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
  await page.waitForLoadState('networkidle')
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
  const locked = await ready(3)
  const index = await monthly
  for (const [i, row] of locked.entries()) {
    const tier = boardTiers[i]
    query.getAll('pick').forEach((v, position) => {
      const [node, id] = v.split('~')
      const paused = index.lifecycle?.some(
        (e) => e.id === id && e.mode === 'as' && e.tier === tier && isRetired(e),
      )
      const available =
        (index.ids.includes(id) && !paused) ||
        index.findings?.items.some((d) => d.node === node && d.tier === tier && d.line.id === id)
      if (available) assert.equal(row[position], id)
      else assert.notEqual(row[position], id)
    })
  }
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
  } else {
    await btn('异相仲裁').click()
    await ready(3)
  }
  for (const name of ['王棋', '绝境']) {
    await btn(name).click()
    await page
      .locator('.sp-team[aria-label*=" ' + name + ' "]')
      .first()
      .waitFor()
    await ready(1)
    await soloLayout(page, width)
  }
  await snap('king')
  assert.deepEqual(workers, [])
  if (width === 1360 && process.env.UI_ONLY !== '1') {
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
