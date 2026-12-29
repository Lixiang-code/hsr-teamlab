// 只从页面操作公开实战对照，逐次比对手动启动请求、事件序号、行动人和实际行动值。
const { chromium } = require('playwright-core')
const { manualRuns } = require('./web.cjs')
const assert = require('node:assert/strict')
const path = require('node:path')

const root = (process.env.TEST_URL || 'http://127.0.0.1:8931').replace(/\/$/, '')
const charges = (config) => config.encounter.techniques.filter((id) => id === '1202').length
const firstChoice = (events) => events.find((e) => e.decision)
const opensWithTingyun = (event) =>
  event.av === 0 && event.name === '停云' && event.decision.kind === 'ult'

function checkTrace(key, config, events) {
  if (key === 'field-light') {
    assert.ok(config.encounter.techniques.includes('1106'))
    assert.ok(
      events.some((e) => e.av === 0 && e.name === '佩拉' && e.action === '秘技先攻'),
      '缺少佩拉秘技',
    )
  } else if (key === 'field-saber') {
    const skills = events.filter((e) => e.name === 'Saber' && e.decision?.kind === 'skill')
    assert.ok(skills.length >= 2, 'Saber 缺少前两次战技')
    assert.ok(skills[0].av < skills[1].av)
  } else {
    assert.equal(charges(config), 2, key + ' 应有两次停云秘技')
    const first = firstChoice(events)
    assert.ok(first && opensWithTingyun(first), key + ' 首次主动决策应为停云终结技')
    assert.equal(first.target, key === 'field-ratio' ? '真理医生' : '丹恒·饮月')
  }
}

async function verify(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 910 }, locale: 'zh-CN' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(25000)
  const { open, single, quiet } = manualRuns(page)
  const panel = page.locator('.field-compare').first()
  const slider = page.getByLabel('回放进度', { exact: true })
  const checkLayout = async (label) => {
    await quiet(label)
    const bad = await page.evaluate(() => {
      const failures = []
      if (document.documentElement.scrollWidth > innerWidth + 1) failures.push('整页')
      for (const item of document.querySelectorAll('.field-compare,.eventMain,.tech-charge')) {
        if (!item.getClientRects().length) continue
        const box = item.getBoundingClientRect()
        if (box.left < -1 || box.right > innerWidth + 1 || item.scrollWidth > item.clientWidth + 1)
          failures.push(item.className + ' ' + item.scrollWidth + '/' + item.clientWidth)
      }
      return failures
    })
    assert.deepEqual(bad, [], width + 'px ' + label + ' 溢出 ' + bad.join('、'))
  }
  const run = async () => {
    const response = await single()
    const { events } = (await response.json()).report.first
    assert.ok(events.length > 1, '缺少回放数据')
    await slider.waitFor()
    return { config: response.request().postDataJSON().config, events }
  }
  const checkPanel = async (key, events) => {
    await panel.waitFor()
    if (await panel.evaluate((p) => p.tagName === 'DETAILS' && !p.open))
      await panel.locator('summary').first().click()
    const sources = await panel
      .locator('a[href]')
      .evaluateAll((links) => links.filter((a) => a.getClientRects().length).map((a) => a.href))
    assert.ok(
      sources.some((href) =>
        key === 'field-light' || key === 'field-ratio'
          ? href.startsWith('https://www.youtube.com/watch?v=Ifx_1saI7nc&t=')
          : /^https:\/\/(?:[\w.-]+\.)?bilibili\.com\/video\/(?:BV|av)[\w-]+|^https:\/\/b23\.tv\/[\w-]+/i.test(
              href,
            ),
      ),
      key + ' 缺少可见的原片链接 ' + sources.join(' '),
    )
    const buttons = panel.locator('button[data-event]:visible:enabled')
    await buttons.first().waitFor()
    const indices = await buttons.evaluateAll((nodes) => nodes.map((n) => n.dataset.event))
    assert.ok(indices.length > 0, key + ' 没有可跳转的实战记录')
    for (const raw of new Set(indices)) {
      assert.match(raw, /^\d+$/)
      const n = Number(raw)
      assert.ok(n < events.length, key + ' 回放序号越界 ' + raw)
      // 若初次载入已选中这条记录，先移开，防止无效跳转也能通过断言。
      if ((await slider.inputValue()) === raw) {
        const other = n === 0 ? 1 : 0
        await slider.fill(String(other))
        await quiet(key + ' 移开默认帧')
        assert.equal(await slider.inputValue(), String(other))
      }
      await panel
        .locator('button[data-event="' + raw + '"]:visible:enabled')
        .first()
        .click()
      const { name, action, target, av } = events[n]
      const display = av.toLocaleString('zh-CN', { maximumFractionDigits: 3 }) + ' 行动值'
      await page.waitForFunction(
        ({ raw, name, action, target, display }) => {
          const header = document.querySelector('.eventMain')
          const labels = header?.querySelectorAll(':scope > b ~ span')
          const foot = document.querySelector('.controls + .footline')
          return (
            document.querySelector('[aria-label="回放进度"]')?.value === raw &&
            header?.querySelector('b')?.innerText === name &&
            labels?.[0]?.innerText === action &&
            labels?.[1]?.innerText === target &&
            foot?.innerText.split('·')[1]?.trim() === display
          )
        },
        { raw, name, action, target, display },
      )
      await checkLayout(key + ' 跳转至 ' + raw + ' ' + display)
    }
    if (process.env.SCREENSHOTS)
      await panel.screenshot({ path: path.join(process.env.SCREENSHOTS, key + '-' + width + '.png') })
  }
  const singleTechnique = async () => {
    await page.locator('.env').click()
    const dialog = page.locator('dialog[open]')
    const techniques = dialog.locator('.tech-root')
    await techniques.waitFor()
    if (!(await techniques.evaluate((t) => t.open))) await techniques.locator('summary').click()
    const count = techniques.getByLabel('停云秘技次数', { exact: true })
    assert.equal(await count.inputValue(), '2')
    await count.selectOption('1')
    assert.equal(await count.inputValue(), '1')
    await checkLayout('停云秘技次数改为一次')
    await dialog.locator('.primary').last().click()
    await dialog.waitFor({ state: 'hidden' })
    await quiet('应用秘技次数，等待再次手动启动')
    const { config, events } = await run()
    assert.equal(charges(config), 1)
    const first = firstChoice(events)
    assert.ok(first && !opensWithTingyun(first), '减少一次秘技后仍由停云开场插大')
    assert.ok(!events.some((e) => e.name === '停云' && e.av === 0 && e.action === '终结技'))
    await checkLayout('一次停云秘技重新推演')
  }
  try {
    for (const key of ['field-light', 'field-ratio', 'field-luna', 'field-saber']) {
      await open(root + '/?case=' + key)
      await checkLayout(key + ' 加载')
      const { config, events } = await run()
      checkTrace(key, config, events)
      await checkPanel(key, events)
      if (key === 'field-ratio') await singleTechnique()
    }
    await quiet('全部四组实战对照')
    assert.deepEqual(errors, [])
    console.log(width, '四组实战对照、原片链接、逐条定位、停云双秘技与单秘技、显式启动通过')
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
    for (const width of [1360, 390]) await verify(browser, width)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
