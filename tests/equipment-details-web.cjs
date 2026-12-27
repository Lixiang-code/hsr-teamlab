const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { mkdirSync } = require('node:fs')
const { join } = require('node:path')
require('tsx/cjs/api').register()
const { rankedParty } = require('../src/engine/benchWinners.ts')
const { lineups } = require('../src/engine/lineups.ts')
const { eidolonData } = require('../src/engine/eidolonData.ts')
const { equipGrade, savedKit, newMember } = require('../src/engine/relics.ts')
const { slots: names, subKeys, grades } = require('../src/engine/relicTypes.ts')
const { itemName } = require('../src/engine/gearChoices.ts')
const { resolve, template } = require('../src/engine/model.ts')
const { stat } = require('../src/ui/numbers.ts')
const { gearFocus } = require('../src/ui/gearFocus.ts')
const { rolePlans, planFor } = require('../src/engine/relicPlans.ts')
const { startingSkills } = require('../src/engine/teamBench.ts')

function focusChecks() {
  let checked = 0
  for (const [id, options] of Object.entries(rolePlans))
    for (const option of options)
      for (const grade of grades) {
        const plan = planFor(id, option.key, grade)
        const before = JSON.stringify(plan)
        const focus = gearFocus(plan)
        assert.ok(focus.high.size >= 2 && focus.high.size <= 4, [id, option.key, grade].join('/'))
        const max = Math.max(...Object.values(plan.weights))
        for (const k of subKeys) {
          if (plan.weights[k] === max) assert.equal(focus.attrs(k)['data-core'], true)
          if (['atk', 'def', 'hp'].includes(k)) {
            assert.deepEqual(focus.attrs(k, true), focus.attrs(k + 'Pct'))
            assert.equal(focus.high.has(k), false)
          }
        }
        const subs = gearFocus(plan, true)
        assert.ok([...subs.high].every((k) => subKeys.includes(k) && plan.weights[k] >= 4))
        assert.equal(JSON.stringify(plan), before)
        checked++
      }
  console.log(checked, '个方案档位重点、固值与百分比独立、评分不变通过')
}
const url = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const shots = process.env.SCREENSHOTS
const format = (k, n) =>
  (n > 0 && n < 0.05 ? '＜0.1' : stat(n)) + (['hp', 'def', 'atk', 'spd'].includes(k) ? '' : '%')

async function check() {
  focusChecks()
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    const page = await b.newPage({ viewport: { width: 1360, height: 980 }, locale: 'zh-CN' })
    page.setDefaultTimeout(30000)
    if (shots) mkdirSync(shots, { recursive: true })
    // 与随包的榜单索引配对，测试运行时生产站点的新一轮发布不应影响基准值。
    await page.route(
      (u) => u.pathname === '/api/boards',
      (route) => route.fulfill({ json: { active: false } }),
    )
    const errors = [],
      workers = []
    let editingMain = false
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (r) => {
      if (r.method() === 'POST') errors.push('Unexpected POST ' + r.url())
    })
    page.on('worker', (w) => {
      workers.push(w.url())
      if (!editingMain || !w.url().includes('relicWorker')) errors.push('Unexpected worker ' + w.url())
    })
    const cfg = rankedParty(
      lineups.find((l) => l.id === 'wolf-aha'),
      1,
      'rating-moc',
    )
    const m = cfg.team[0]
    const { pieces } = savedKit(m)
    const board = page.locator('.relic-board')
    const slots = board.locator('.rb-slot')
    const totals = board.locator('.rb-values')
    const subOnly = page.getByLabel('仅显示副属性合计', { exact: true })
    const main = (i) => page.getByLabel('主属性 · ' + names[i], { exact: true })
    const button = (s) => page.getByRole('button', { name: s, exact: true })
    const pieceButton = (i) => button('查看' + names[i] + '副属性')
    const stars = page.locator('.gp-star-row .gp-choices button')
    const cones = page.locator('.gp-cone-option')
    const equipped = page.locator('.gp-cone-option.is-on')
    const speed = page.locator('.gp-stats [data-stat="spd"] dd').first()
    const statRow = async (k, n) => {
      const row = totals.locator('[data-stat="' + k + '"] dd')
      assert.equal((await row.innerText()).trim(), format(k, n))
      assert.ok(Math.abs(Number(await row.getAttribute('title')) - n) < 1e-8)
    }
    async function open() {
      await page.goto(url + '/?view=gear&lineup=wolf-aha&tier=1')
      await board.waitFor()
    }
    async function layout(name) {
      const overflow = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            'html,.gp-root,.relic-board,.rb-slot,.rb-piece,.rb-values,.eid-list,.gp-extra-effect,.gp-stats,.gp-cone-option,.gp-cone-ranks',
          ),
        ]
          .filter((e) => e.scrollWidth > e.clientWidth + 2)
          .map((e) => [e.className, e.scrollWidth, e.clientWidth]),
      )
      assert.deepEqual(overflow, [], name + ' ' + JSON.stringify(overflow))
      if (shots) await page.screenshot({ path: join(shots, 'gear-' + name + '.png') })
    }
    async function assertStars(rank) {
      assert.equal(await stars.count(), 7)
      assert.equal(await stars.nth(rank).getAttribute('aria-pressed'), 'true')
      const flags = await stars.evaluateAll((items) =>
        items.slice(1).map((el) => el.hasAttribute('data-filled')),
      )
      assert.deepEqual(
        flags,
        eidolonData[m.id].map((_, i) => i < rank),
      )
      const li = page.locator('.gp-stars .eid-card > .eid-list li')
      assert.equal(await li.count(), rank)
      assert.equal(await li.locator('xpath=ancestor::details').count(), 0)
      if (!rank) {
        await page.locator('.gp-stars .eid-empty').waitFor()
        return
      }
      assert.equal(await li.last().getAttribute('aria-current'), 'true')
      assert.equal(await page.locator('.gp-stars .eid-card > .eid-list .eid-enabled').count(), rank)
      for (const [i, r] of eidolonData[m.id].slice(0, rank).entries()) {
        assert.equal(await li.nth(i).locator('.eid-heading strong').innerText(), r.name)
        assert.equal(
          (await li.nth(i).locator('.eid-effect').innerText()).replace(/\.0%/g, '%'),
          r.summary.replace(/\.0%/g, '%'),
        )
      }
    }
    async function assertCones(rank) {
      const all = await cones.evaluateAll((items) =>
        items.map((item) => ({
          on: item.classList.contains('is-on'),
          ranks: [...item.querySelectorAll('.gp-cone-ranks button')].map((btn) => [
            btn.hasAttribute('data-filled'),
            btn.getAttribute('aria-pressed') === 'true',
          ]),
        })),
      )
      assert.ok(all.length >= 2)
      assert.equal(all.filter((x) => x.on).length, 1)
      for (const row of all) {
        assert.deepEqual(
          row.ranks,
          [1, 2, 3, 4, 5].map((i) => [row.on && i <= rank, row.on && i === rank]),
        )
      }
    }

    await open()
    assert.equal(await slots.count(), 6)
    assert.equal(await subOnly.isChecked(), false)
    assert.equal(await board.locator('select[aria-label^="主属性 · "]').count(), 4)
    for (const key of ['spd', 'crit', 'hp', 'atk']) await statRow(key, m[key])
    for (const [i, piece] of pieces.entries()) {
      const slot = board.locator('.rb-slot[data-index="' + i + '"]')
      assert.equal(await slot.getAttribute('data-main'), piece.main)
      assert.equal((await slot.locator('b').innerText()).trim(), format(piece.main, piece.value))
      if (i >= 2) assert.equal(await main(i).inputValue(), piece.main)
      await pieceButton(i).click()
      const subs = Object.entries(piece.subs).filter(([, v]) => v !== 0)
      const details = page.locator('.rb-piece dd')
      assert.equal(await details.count(), subs.length)
      const rendered = await details.evaluateAll((rows) =>
        rows.map((row) => [row.textContent.trim(), Number(row.title)]),
      )
      for (const [key, n] of subs) {
        const j = rendered.findIndex(
          ([value, raw]) => value === format(key, n) && Math.abs(raw - n) < 1e-8,
        )
        assert.ok(j >= 0, names[i] + ' ' + key + ' ' + n)
        rendered.splice(j, 1)
      }
      await statRow('spd', m.spd)
      await pieceButton(i).click()
      assert.equal(await details.count(), 0)
    }
    await subOnly.check()
    for (const k of subKeys) {
      const v = pieces.reduce((sum, piece) => sum + (piece.subs[k] ?? 0), 0)
      if (v) await statRow(k, v)
    }
    await subOnly.uncheck()
    await statRow('spd', m.spd)
    const emphases = await page
      .locator('.gp-stats [data-stat][data-emphasis]')
      .evaluateAll((rows) => rows.map((row) => [row.dataset.stat, row.dataset.emphasis]))
    assert.ok(emphases.some(([key, level]) => key === 'spd' && level === 'high'))
    assert.ok(emphases.every(([, level]) => ['high', 'medium'].includes(level)))
    await assertStars(m.eidolon ?? 0)
    await assertCones(m.rank)
    await layout('default')
    assert.equal(workers.length, 0)

    for (const rank of [0, 1, 2, 6]) {
      await stars.nth(rank).click()
      await assertStars(rank)
    }
    await button('六阶对照').click()
    const list = page.locator('dialog .eid-list')
    await list.waitFor()
    assert.equal(await list.locator('.eid-enabled').count(), 6)
    assert.equal(await list.locator('.eid-state').count(), 6)
    await page.keyboard.press('Escape')
    await button('高级编辑').click()
    await page.locator('dialog .eid-levels button').nth(4).click()
    await list.locator('li[aria-current="true"] .eid-effect').waitFor()
    assert.equal(await list.locator('.eid-enabled').count(), 4)
    assert.equal(await list.locator('li').last().locator('.eid-state').innerText(), '未启用')
    await page.keyboard.press('Escape')

    await open()
    for (const rank of [4, 2]) {
      await equipped
        .locator('.gp-cone-ranks button')
        .nth(rank - 1)
        .click()
      await assertCones(rank)
    }
    const other = page.locator('.gp-cone-option:not(.is-on)').first()
    const otherName = await other.locator('.gp-line b').innerText()
    await other.locator('.gp-cone-ranks button').nth(2).click()
    await assertCones(3)
    assert.equal(await equipped.locator('.gp-line b').innerText(), otherName)

    // 只换遗器时保留光锥和星魂。用实际数值升降检查标识，等待其自行消失。
    await open()
    const low = equipGrade(m, '低', true)
    const lowSpeed = resolve(low).spd,
      highSpeed = resolve(m).spd
    assert.ok(lowSpeed < highSpeed)
    for (const [grade, value, dir] of [
      ['低', lowSpeed, 'down'],
      ['高', highSpeed, 'up'],
    ]) {
      await button('遗器档位 · ' + grade).click()
      await page
        .locator('.gp-stats [data-stat=spd] dd[data-change=' + dir + ']')
        .first()
        .waitFor()
      assert.equal((await speed.innerText()).trim(), stat(value))
      await assertStars(m.eidolon ?? 0)
      await assertCones(m.rank)
      assert.equal(await equipped.locator('.gp-line b').innerText(), itemName(m.cone))
    }
    await page.locator('.gp-stats dd[data-change]').first().waitFor({ state: 'detached' })
    await open()
    await button('配装档位 · 作弊').click()
    assert.match(await board.innerText(), /满档词条/)
    await assertStars(6)
    await assertCones(5)
    await pieceButton(0).click()
    assert.equal(await page.locator('.rb-piece dd').count(), 4)
    await pieceButton(0).click()
    await button('配装档位 · 高').click()
    await assertStars(m.eidolon ?? 0)
    await assertCones(m.rank)

    await page.goto(url + '/?view=gear&lineup=rush-luna-fox&tier=1')
    const ex = page.locator('.gp-extra-effect')
    await ex.waitFor()
    const before = await ex.locator('small').innerText()
    await button('启用奇缘星魂').click()
    assert.notEqual(await ex.locator('small').innerText(), before)
    assert.ok((await ex.locator('p').innerText()).length > 5)
    await stars.nth(6).click()
    assert.equal(await page.locator('.gp-stars .eid-card > .eid-list li').count(), 6)
    assert.notEqual(await ex.locator('small').innerText(), before)
    for (const width of [1360, 810, 390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      if (width === 390) await button('夜间模式').click()
      await layout('ex-' + width)
    }
    const ids = ['1510', '1004', '1512', '1507']
    const voyage = {
      ...cfg,
      team: ids.map((id) => ({
        ...newMember(id, '高', undefined, id === '1004' ? 6 : 0),
        eidolonPinned: true,
      })),
      encounter: { ...cfg.encounter, techniques: startingSkills(ids) },
    }
    await page.evaluate((c) => localStorage.setItem('hsr:last:1', JSON.stringify(c)), voyage)
    await page.goto(url + '/?view=gear')
    await button('刷新助战 · 速度鞋').click()
    const stats = page.locator('.gp-person-panel>.gp-stats')
    const prominent = (scope) =>
      scope
        .locator('[data-emphasis=high]')
        .evaluateAll((nodes) => nodes.map((e) => e.dataset.stat).sort())
    assert.deepEqual(await prominent(stats), ['atk', 'cd', 'crit', 'spd'])
    assert.deepEqual(await prominent(totals), ['atkPct', 'cd', 'crit', 'spd'])
    assert.equal(await stats.locator('[data-core]').getAttribute('data-stat'), 'crit')
    assert.equal(await stats.locator('[data-priority]:visible').count(), 4)
    await page.locator('.gp-root dd[data-change]').first().waitFor({ state: 'detached' })
    await layout('focus-mobile')
    await page.setViewportSize({ width: 1360, height: 1060 })
    await page.locator('.gp-root dd[data-change]').first().waitFor({ state: 'detached' })
    const colors = await stats.evaluate((node) => {
      const value = (key, selector) =>
        getComputedStyle(node.querySelector('[data-stat=' + key + '] ' + selector))
      return ['hp', 'bonus', 'spd', 'crit'].map((key) => [
        value(key, 'dd').color,
        value(key, 'dd').fontWeight,
        value(key, 'dt>:first-child').opacity,
      ])
    })
    assert.equal(new Set(colors.map(([color]) => color)).size, 3)
    assert.ok(
      Number(colors[0][1]) < Number(colors[1][1]) && Number(colors[0][2]) < Number(colors[2][2]),
    )
    await layout('focus-night')
    await button('日间模式').click()
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a instanceof CSSTransition)
          .map((a) => a.finished.catch(() => {})),
      ),
    )
    await layout('focus-day')
    await button('拓星助战输出').click()
    assert.deepEqual(await prominent(stats), ['atk', 'cd', 'crit'])
    await button('拓星助战 · 充能绳').click()
    assert.deepEqual(await prominent(stats), ['atk', 'cd', 'crit', 'err'])
    await subOnly.check()
    assert.deepEqual(await prominent(totals), ['atkPct', 'cd', 'crit'])
    await page.setViewportSize({ width: 1360, height: 980 })
    await open()
    assert.deepEqual(workers, [])
    // 只有本次显式自选主属性可创建遗器计算线程。等待对应位置的实际结果，不按固定时间断言。
    const boots = main(3)
    assert.equal(await boots.inputValue(), 'spd')
    editingMain = true
    // 同一帧连续三次改鞋，避免依赖机器速度和 Worker 消息先后。
    await boots.evaluate((select) => {
      for (const value of ['atkPct', 'defPct', 'atkPct']) {
        select.value = value
        select.dispatchEvent(new Event('change', { bubbles: true }))
      }
    })
    await board.locator('.rb-slot[data-index="3"][data-main="atkPct"]').waitFor()
    await page.locator('.gp-stats [data-stat=spd] dd[data-change=down]').first().waitFor()
    editingMain = false
    assert.equal(await boots.inputValue(), 'atkPct')
    assert.equal(await page.locator('dialog[open]').count(), 0)
    assert.ok(workers.every((w) => w.includes('relicWorker')))
    await layout('main')
    const initialCount = workers.length
    await boots.selectOption('spd')
    await board.locator('.rb-slot[data-index="3"][data-main="spd"]').waitFor()
    await boots.selectOption('atkPct')
    await board.locator('.rb-slot[data-index="3"][data-main="atkPct"]').waitFor()
    assert.equal(workers.length, initialCount, '切回已经算过的组合不启动新线程')
    editingMain = true
    // 在同一任务内切走，确保 Worker 尚未返回，不能让速度更快的机器先算完再切换。
    await boots.evaluate((select) => {
      select.value = 'defPct'
      select.dispatchEvent(new Event('change', { bubbles: true }))
      document.querySelectorAll('.party-tabs button')[1].click()
    })
    await page.locator('.party-tabs button[aria-pressed=true]').filter({ hasText: '爻光' }).waitFor()
    await page.locator('.party-tabs button').nth(0).click()
    await board.locator('.rb-slot[data-index="3"][data-main="atkPct"]').waitFor()
    editingMain = false
    const reload = async () => {
      await page.evaluate((c) => localStorage.setItem('hsr:last:1', JSON.stringify(c)), cfg)
      await page.goto(url + '/?view=gear')
      await page.locator('.gp-root').waitFor()
    }
    // 保留过期的 relicFit，用修改过的真实总量验证不会替用户反推部位。
    m.spd = 49.25
    await reload()
    assert.match(await board.innerText(), /手填合计/)
    assert.equal(await slots.count(), 0)
    await statRow('spd', 49.25)
    cfg.team[0] = template(m.id, 150)
    await reload()
    await page.locator('.gp-manual').waitFor()
    assert.equal(await board.count(), 0)
    assert.deepEqual(errors, [])
    console.log('上榜配装、星魂与叠影高亮、六件遗器、面板变化、奇缘和手填回退通过，无自动战斗推演')
  } finally {
    await b.close()
  }
}
check().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
