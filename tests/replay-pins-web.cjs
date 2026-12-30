// 用每个视口的一场真实单次战报检查同刻事件的独立跳转，不依赖固定的事件总数。
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const { manualRuns } = require('./battle-runs.cjs')
const base = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const url = base + '/?view=challenge&lineup=wolf-aha&tier=1&target=king-48-plight&choice=chortle'

async function check(browser, touch) {
  const width = touch ? 390 : 1360
  const page = await browser.newPage({
    viewport: { width, height: 920 },
    locale: 'zh-CN',
    hasTouch: touch,
    colorScheme: touch ? 'dark' : 'light',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const click = (button) => (touch ? button.tap() : button.click())
  const runs = manualRuns(page)
  const start = '.battle-start .primary'
  await runs.open(url, start)
  await runs.single(start)
  const events = await page.evaluate(() =>
    window.__battleProbe.value.report.first.events.map(({ av, slot, action }) => ({
      av,
      slot,
      action,
    })),
  )
  await click(page.getByRole('button', { name: '行动回放', exact: true }))
  const timeline = page.locator('.timeline')
  const slider = timeline.getByLabel('回放进度', { exact: true })
  await slider.waitFor()
  await click(timeline.getByRole('button', { name: '行动轴分析', exact: true }))
  await click(timeline.getByRole('button', { name: '行动值视图', exact: true }))

  // 同刻可以穿插其他人的行动。按真实序号选取，不能只比较显示文案或相邻两项。
  const groups = new Map()
  for (const [i, e] of events.entries()) {
    if (e.slot >= 4) continue
    const key = e.slot + '/' + e.av
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(i)
  }
  const same = [...groups.values()].find((ids) => ids.length > 1)
  assert.ok(same, '样本应包含同一行动者的同刻事件')
  const first = same[0]
  const last = same.at(-1)
  const stack = timeline.locator('.pin-stack.focused')
  const row = timeline.locator('.eventRow')
  const choices = page.locator('dialog[open] .replay-choices')
  const items = choices.locator('button[data-event-index]')
  const selected = async (index) => {
    assert.equal(await slider.inputValue(), String(index))
    assert.equal(await row.getAttribute('data-event-index'), String(index))
    assert.ok((await row.locator('.eventMain').innerText()).includes(events[index].action))
  }
  await slider.fill(String(first))
  await stack.waitFor()
  await selected(first)

  // 只检查真实点击区域，不用 force 绕过其他标记的遮挡。
  const overlaps = await timeline.locator('.lane').evaluateAll((lanes) =>
    lanes.flatMap((lane, i) => {
      const boxes = [...lane.querySelectorAll('.pin')].map((pin) => pin.getBoundingClientRect())
      return boxes.some((a, j) =>
        boxes
          .slice(j + 1)
          .some(
            (b) =>
              Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
              Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1,
          ),
      )
        ? [i]
        : []
    }),
  )
  assert.deepEqual(overlaps, [], '同一行动轴的可点击标记仍有重叠')
  const counted = await timeline
    .locator('.lane .pin')
    .evaluateAll((pins) => pins.reduce((n, p) => n + Number(p.textContent || 1), 0))
  assert.equal(counted, events.length, '本场各行标记必须覆盖全部事件')
  await click(stack)
  await choices.waitFor()
  const ids = await items.evaluateAll((buttons) => buttons.map((b) => Number(b.dataset.eventIndex)))
  assert.deepEqual(
    ids,
    [...new Set(ids)].sort((a, b) => a - b),
  )
  assert.ok(
    same.every((i) => ids.includes(i)),
    '同刻事件未完整列出',
  )
  assert.equal(await choices.evaluate((el) => el.scrollWidth > el.clientWidth + 1), false)
  await page.keyboard.press('Escape')
  await choices.waitFor({ state: 'hidden' })
  await selected(first)

  for (const i of [last, first]) {
    if (touch || i === last) await click(stack)
    else await stack.press('Enter')
    const item = choices.locator('button[data-event-index="' + i + '"]')
    await click(item)
    await choices.waitFor({ state: 'hidden' })
    await selected(i)
    assert.equal(await stack.count(), 1)
  }
  if (touch) {
    // 手机上有些相邻时刻仍放不下两层，验证按行动值筛选、多次打开以及横竖屏重排。
    const mixed = timeline.locator('.pin-stack[title*=" – "]').first()
    await click(mixed)
    const time = page.getByLabel('按行动值筛选')
    const [chosen] = await time.selectOption({ index: 1 })
    const filtered = await items.evaluateAll((buttons) =>
      buttons.map((b) => Number(b.dataset.eventIndex)),
    )
    assert.ok(filtered.length && filtered.every((i) => events[i].av === Number(chosen)))
    await click(items.first())
    await selected(filtered[0])
    const count = await timeline.locator('.pin').count()
    await page.setViewportSize({ width: 1100, height: 710 })
    await page.waitForFunction((n) => document.querySelectorAll('.timeline .pin').length > n, count)
    await selected(filtered[0])
  }
  await click(timeline.locator('.pin:not(.pin-stack)').first())
  assert.equal(await choices.count(), 0)
  assert.equal(await timeline.locator('.pin.focused:not(.pin-stack)').count(), 1)
  await runs.quiet('查看与跳转同刻事件')
  assert.deepEqual(errors, [])
  console.log(width, events.length, '个事件，鼠标或触屏选取同刻事件、键盘取消和跳转通过')
  await page.close()
}

;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    await check(browser, false)
    await check(browser, true)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
