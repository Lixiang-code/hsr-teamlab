// 用浏览器本机推演出的实际轨迹检查指向、回放稳定性、同刻分组与日志往返。
const { chromium } = require('playwright-core')
const { manualRuns } = require('./battle-runs.cjs')
const assert = require('node:assert/strict')
const base = process.env.TEST_URL || 'http://127.0.0.1:8897'
const cases = [
  ['wolf-aha', 'king-48-plight&choice=chortle'],
  ['luna-shield', 'as-3023-4-3'],
  ['luna-spark', 'hall-1037-upper'],
  ['cast-mem', 'pf-2028-4-upper'],
]
async function run(browser, width, [line, stage]) {
  const mobile = width < 700
  const page = await browser.newPage({
    viewport: { width, height: mobile ? 844 : 768 },
    locale: 'zh-CN',
    hasTouch: mobile,
    colorScheme: mobile ? 'dark' : 'light',
  })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const runs = manualRuns(page)
  const button = (name) => page.getByRole('button', { name, exact: true }).first()
  const click = (loc) => (mobile ? loc.tap() : loc.click())
  const slider = page.getByLabel('回放进度', { exact: true })
  const seek = (i) => slider.fill(String(i))
  const ui = page.locator('.timeline.rp')
  const shot = async (name, loc) => {
    if (!process.env.SCREENSHOTS) return
    await page.mouse.move(1, 1)
    await page.waitForTimeout(430)
    const path = process.env.SCREENSHOTS + '/' + line + '-' + width + '-' + name + '.png'
    if (loc) await loc.screenshot({ path })
    else await page.screenshot({ path })
  }
  const start = '.battle-start .primary'
  await runs.open(base + '/?view=challenge&lineup=' + line + '&tier=1&target=' + stage, start)
  await runs.single(start)
  const events = await page.evaluate(() =>
    window.__battleProbe.value.report.first.events.map((e, i, list) => ({
      action: e.action,
      av: e.av,
      slot: e.slot,
      damage: e.damage,
      target: e.target,
      victim: e.frame?.victims?.find((v) => v.absorbed > 0 && !v.damage)?.target,
      heal: e.frame?.healing,
      shield: e.frame?.shield.some((v, j) => v > list[i - 1]?.frame?.shield[j]),
      advance: e.reason.includes('拉条'),
      wave: e.frame?.wave,
    })),
  )
  await click(button('行动回放'))
  await slider.waitFor()
  await page.evaluate(() => document.fonts.ready)
  const geometry = () =>
    page.evaluate(() =>
      ['.rp-headline', '.rp-board', '.roundPlay', '.rp .controls input'].map((s) => {
        const { x, y, width, height } = document.querySelector(s).getBoundingClientRect()
        return [x, y, width, height].map(Math.round)
      }),
    )
  const baseline = await geometry()
  assert.ok(
    baseline[0][1] > 0 && baseline[2][1] + baseline[2][3] <= (mobile ? 844 : 768),
    '首屏同时可见当前行动及播放键',
  )
  const fit = async () =>
    assert.deepEqual(
      await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            'html,.rp-top,.rp-modes,.rp-board,.rp-life,.ra-chart,.ra-vertical,.rp .controls,.ra-row,.ra-strip,.ra-tiles,.ra-moment',
          ),
        ]
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => [el.className, el.scrollWidth, el.clientWidth]),
      ),
      [],
    )
  const rays = async (kind, from) => {
    const groups = ui.locator('.rp-ray[data-kind="' + kind + '"][data-from="' + from + '"]')
    assert.ok(await groups.count(), line + ' ' + kind + ' #' + (Number(await slider.inputValue()) + 1))
    const ok = await groups.evaluateAll((gs) =>
      gs.every((g) => {
        const p = g.querySelector('.rp-beam')
        const a = p.getPointAtLength(0).matrixTransform(p.getScreenCTM())
        const b = p.getPointAtLength(p.getTotalLength()).matrixTransform(p.getScreenCTM())
        const unit = (n) =>
          document.querySelector('.rp-unit[data-unit="' + n + '"]').getBoundingClientRect()
        const src = unit(g.dataset.from),
          dst = unit(g.dataset.to)
        return (
          Math.abs(a.x - src.x - src.width / 2) < 2 &&
          Math.abs(b.x - dst.x - dst.width / 2) < 2 &&
          (Number(g.dataset.to) < 4 ? b.y < dst.top : b.y > dst.bottom) &&
          p.hasAttribute('marker-end')
        )
      }),
    )
    assert.ok(ok, '指向必须对齐出手者和目标')
  }
  await fit()
  if (line === 'wolf-aha') {
    for (const rate of ['1', '4']) {
      await seek(0)
      await page.getByLabel('回放倍速').selectOption(rate)
      await click(button('播放'))
      for (const i of rate === '1' ? [1, 2] : [2, 4, 6, 8, 12]) {
        await page.waitForFunction(
          (i) => +document.querySelector('.eventRow').dataset.eventIndex >= i,
          i,
        )
        assert.deepEqual(await geometry(), baseline, '自动播放不能挤动控件')
      }
      await click(button('暂停'))
    }
    const n = events.findIndex((e) => e.action.includes('百段') && e.target.includes('、'))
    assert.ok(n >= 0)
    await seek(n)
    await rays('attack', events[n].slot)
    assert.ok((await ui.locator('.rp-ray').count()) >= 2)
    await shot('play')
    await click(ui.locator('.rp-ally').first())
    await page.locator('dialog[open] .enc-ally').first().waitFor()
    await page.keyboard.press('Escape')
    const groups = new Map()
    events.forEach(({ av }, i) => {
      if (!groups.has(av)) groups.set(av, [])
      groups.get(av).push(i)
    })
    const dense = [...groups.values()].sort((a, b) => b.length - a.length)[0]
    await seek(dense[0])
    await click(button('行动轴分析'))
    const chart = ui.locator('.ra-chart')
    await chart.waitFor()
    await ui.evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await shot('events')
    await shot('blocks', chart)
    await fit()
    await click(button('设为起点'))
    const verify = async (i) => {
      const current = chart.locator('.ra-tile[aria-current]')
      assert.equal(await current.getAttribute('data-index'), String(i))
      assert.equal(await slider.inputValue(), String(i))
      assert.ok(
        await current.evaluate((el) => {
          const a = el.getBoundingClientRect(),
            b = el.closest('.ra-chart').getBoundingClientRect()
          return a.top >= b.top - 1 && a.bottom <= b.bottom + 1
        }),
      )
    }
    await verify(dense[0])
    // 只创建键盘事件，逐条检验同一 AV 横跨多个回合时的正反向寻址。
    await slider.focus()
    for (const i of dense.slice(1)) {
      await page.keyboard.press('ArrowRight')
      await verify(i)
    }
    for (const i of dense.slice(0, -1).reverse()) {
      await page.keyboard.press('ArrowLeft')
      await verify(i)
    }
    await click(button('下个时刻'))
    await verify(dense.at(-1) + 1)
    await click(button('回到 #' + (dense[0] + 1)))
    await verify(dense[0])
    await click(button('行动值视图'))
    await fit()
    await shot('av', ui.locator('.rp-time'))
    await seek(25)
    await click(button('查看日志'))
    const log = page.locator('.rp-table tr[aria-current] button')
    assert.equal(await log.innerText(), '#26')
    await click(log)
    assert.equal(await slider.inputValue(), '25')
    await ui.locator('.ra-vertical').waitFor()
    await click(button('战斗播放'))
    await seek(events.length - 1)
    assert.deepEqual(
      (await geometry()).map((a) => a.slice(2)),
      baseline.map((a) => a.slice(2)),
    )
    console.log(width, '同刻', dense.length, '条正反向、1× / 4× 连播、弹窗与日志往返通过')
  } else if (line === 'luna-shield') {
    const ix = events.findIndex((e) => e.victim != null)
    assert.ok(ix > 0)
    await seek(ix)
    await rays('attack', 4)
    assert.match(await ui.locator('.rp-ally').nth(events[ix].victim).innerText(), /盾挡/)
    await shot('block')
    for (const kind of ['shield', 'advance']) {
      const i = events.findIndex((e) => e[kind] && e.slot < 4 && !e.damage)
      assert.ok(i >= 0)
      await seek(i)
      await rays(kind, events[i].slot)
      await fit()
      await shot(kind)
    }
    const score = events.findIndex((e) => e.av >= 300)
    assert.ok(score > 0)
    await seek(score)
    await click(button('行动轴分析'))
    const boundary = ui
      .locator('.ra-tile[aria-current]')
      .locator('xpath=ancestor::div[contains(@class,"ra-row")]')
      .locator('.ra-moment[data-boundary]')
    assert.match(await boundary.innerText(), /300 AV/)
    await shot('boundary', ui.locator('.ra-chart'))
    await click(button('行动值视图'))
    await ui.locator('.ra-fence[data-score]').first().waitFor({ state: 'attached' })
    await shot('score', ui.locator('.rp-time'))
  } else if (line === 'luna-spark') {
    const i = events.findIndex((e) => e.heal > 0 && e.action === '终结技')
    assert.ok(i > 0)
    await seek(i)
    await rays('heal', events[i].slot)
    await shot('heal')
    await click(button('行动轴分析'))
    const attack = events.findIndex((e) => e.slot >= 4 && e.target.includes('、'))
    assert.ok(attack >= 0)
    await seek(attack)
    const enemy = ui.locator('.ra-tile[data-type=enemy][aria-current]')
    assert.ok(
      await enemy.evaluate((el) => {
        const [r, g, b] = getComputedStyle(el).borderTopColor.match(/\d+/g).map(Number)
        return r > g + 60 && r > b + 60
      }),
    )
    await shot('enemy', ui.locator('.ra-chart'))
  } else {
    const wave = events.findIndex((e) => e.wave === 2)
    assert.ok(wave > 0)
    for (const i of [wave - 1, wave, wave + 1, events.length - 1]) {
      await seek(i)
      await fit()
      assert.deepEqual(await geometry(), baseline, '换波补怪不能改变战场布局')
    }
  }
  await runs.quiet('已有战报内的播放、选事件与模式切换')
  assert.deepEqual(errors, [])
  console.log(line, width, events.length, '通过')
  await page.close()
}
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (const c of cases) for (const w of [1366, 390, 320]) await run(browser, w, c)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
