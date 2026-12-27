// 复核自动选择、助战和校准。复用分析请求计数，编辑、跳帧与展开明细都不能发起推演。
const { chromium } = require('playwright-core')
const { manualRuns } = require('./web.cjs')
const assert = require('node:assert/strict')
const path = require('node:path')

const root = (process.env.TEST_URL || 'http://127.0.0.1:8931').replace(/\/$/, '')
const normalize = (text) => text.replace(/\s+/g, ' ').trim()

async function verify(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 910 }, locale: 'zh-CN' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(25000)
  const { open, single, quiet } = manualRuns(page)
  const heading = page.locator('.eventMain').first()
  const support = page.locator('.nav-report').first()
  const slider = page.getByLabel('回放进度')
  const dialog = page.locator('dialog[open]')
  const check = async (label) => {
    await quiet(label)
    const issues = await page.evaluate(() => {
      const bad = []
      if (document.documentElement.scrollWidth > innerWidth + 1)
        bad.push('整页滚动宽度 ' + document.documentElement.scrollWidth)
      for (const el of document.querySelectorAll(
        '.nav-report,.eventMain,.assumption-editor,.foe-option',
      )) {
        if (!el.getClientRects().length) continue
        const r = el.getBoundingClientRect()
        if (r.left < -1 || r.right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 1)
          bad.push(el.className + ' ' + Math.round(r.width) + ' / ' + el.scrollWidth)
      }
      return bad
    })
    assert.deepEqual(issues, [], width + 'px ' + label + ' 溢出 ' + issues.join('、'))
  }
  const visit = async (key) => {
    await open(root + '/?case=' + key)
    await check(key + ' 仅载入')
  }
  const run = async () => {
    const response = await single()
    const { events } = (await response.json()).report.first
    assert.ok(events.length > 0, '未返回回放')
    await heading.waitFor()
    return { events, config: response.request().postDataJSON().config }
  }
  const jump = async (events, n) => {
    assert.ok(n >= 0 && n < events.length, '缺少预期事件 ' + page.url())
    const { name, action } = events[n]
    await slider.fill(String(n))
    await page.waitForFunction(
      ({ n, name, action }) => {
        const e = document.querySelector('.eventMain')
        return (
          document.querySelector('[aria-label="回放进度"]')?.value === String(n) &&
          e?.querySelector('b')?.innerText === name &&
          e.querySelector(':scope > b + span')?.innerText === action
        )
      },
      { n, name, action },
    )
    await check(name + ' ' + action)
  }
  const checkNav = async (event) => {
    const nav = event.frame.navigator
    await support.waitFor()
    const title = support.locator('.aha-heading')
    assert.equal(
      normalize(await title.locator('b').innerText()),
      '拓星者 · ' + (nav.mode ?? '待启动协议'),
    )
    const head = normalize(await title.innerText())
    assert.ok(head.includes('共享助战 ' + nav.charges + '/' + nav.max), head)
    assert.ok(head.includes('剩余额外助战 ' + nav.remaining + '/' + nav.extraMax), head)
    assert.deepEqual(await support.locator('.nav-progress b').allTextContents(), [
      nav.verdict + '/' + nav.ultThreshold,
      nav.decimation + '/' + nav.hitThreshold,
      nav.source + '/' + nav.cap,
    ])
  }
  const shot = async (key, locator) => {
    if (process.env.SCREENSHOTS)
      await locator.screenshot({ path: path.join(process.env.SCREENSHOTS, key + '-' + width + '.png') })
  }
  const edit = async () => {
    await page.locator('.env').click()
    await dialog.waitFor()
  }
  const apply = async (label) => {
    await check(label + ' 应用前')
    await dialog.locator('.primary').last().click()
    await dialog.waitFor({ state: 'hidden' })
    await quiet(label + ' 已应用')
  }
  try {
    for (const [key, mode] of [
      ['decimation', '歼破'],
      ['verdict', '裁决'],
    ]) {
      await visit(key)
      const { events } = await run()
      const request = events.findIndex(
        (e) => e.decision?.kind === 'assist' && e.frame?.navigator?.mode === mode,
      )
      await jump(events, request)
      assert.equal(events[request].decision.method, 'auto')
      await checkNav(events[request])
      const next = events.findIndex(
        (e, j) => j > request && e.action.includes('拓星者') && e.action.includes('助战'),
      )
      await jump(events, next)
      assert.equal(events[next].av, events[request].av)
      assert.equal(events[next].name, '姬子·启行')
      await checkNav(events[next])
      const extra = events.findIndex(
        (e, j) => j > next && e.action.includes('助战') && e.action.includes(mode),
      )
      await jump(events, extra)
      await checkNav(events[extra])
      const actor = events[extra].slot
      assert.equal(events[extra].energyTeam[actor] - events[extra - 1].energyTeam[actor], 18)
      if (key === 'verdict') {
        assert.equal(events[extra - 1].action, '终结技')
        assert.equal(events[extra].av, events[request].av)
      }
      await shot(key, support)
    }

    await visit('orbit6')
    {
      const { events } = await run()
      const index = events.findIndex((e) => e.segments?.some((s) => s.step?.includes('六魂')))
      await jump(events, index)
      const segments = events[index].segments
      await checkNav(events[index])
      assert.equal(events[index].frame.navigator.cap, 6)
      const detail = page.locator('.hits-root')
      if (!(await detail.evaluate((e) => e.open))) await detail.locator('summary').click()
      const rows = detail.locator('tbody tr')
      assert.equal(await rows.count(), segments.length)
      const labels = await rows.locator('th').allInnerTexts()
      for (const token of ['光束 1', '光束 6', '六魂', '最后一击']) {
        const k = segments.findIndex((s) => s.step?.includes(token))
        assert.ok(k >= 0, '缺少分段 ' + token)
        assert.ok(normalize(labels[k]).includes(segments[k].step), '回放分段与响应不符 ' + token)
      }
      await check('六魂分段')
      await shot('orbit6', support)
      await edit()
      const limits = dialog.locator('.assumption-editor')
      if (!(await limits.evaluate((e) => e.open))) await limits.locator('summary').click()
      await limits
        .locator('label')
        .filter({ hasText: '首次轨道脉冲' })
        .locator('select')
        .selectOption('1')
      await apply('六魂首次开炮')
      const early = await run()
      assert.equal(early.config.encounter.rules.pulseFirst, true)
      assert.match(early.events[0].segments[0].step, /脉冲 · 3 源能/)
    }

    await visit('pearl4')
    {
      const baseline = await run()
      const firstTwo = (events) =>
        events
          .filter((e) => e.decision)
          .slice(0, 2)
          .map((e) => [e.name, e.decision.kind])
      assert.deepEqual(firstTwo(baseline.events), [
        ['大黑塔', 'skill'],
        ['真珠', 'basic'],
      ])
      await edit()
      const limits = dialog.locator('.assumption-editor')
      if (!(await limits.evaluate((e) => e.open))) await limits.locator('summary').click()
      const threshold = limits.locator('label').filter({ hasText: '真珠' }).locator('select')
      assert.equal(await threshold.inputValue(), '0')
      await threshold.selectOption('1')
      assert.match(await threshold.locator('option:checked').innerText(), /60%/)
      await apply('真珠血线')
      const { config, events } = await run()
      assert.equal(config.encounter.rules.pearl60, true)
      assert.deepEqual(firstTwo(events), [
        ['大黑塔', 'basic'],
        ['真珠', 'skill'],
      ])
      const idx = events.findIndex((e) => e.name === '真珠' && e.decision?.kind === 'skill')
      await jump(events, idx)
      assert.match(await heading.innerText(), /真珠/)
    }

    await visit('aid4')
    {
      await edit()
      await dialog.getByLabel('合金保姆校准', { exact: true }).selectOption('record')
      const basic = dialog.getByLabel('普攻每目标伤害', { exact: true })
      await basic.fill('12345')
      await basic.press('Tab')
      assert.equal(Number(await basic.inputValue()), 12345)
      await apply('合金保姆校准')
      const { config } = await run()
      const enemies = config.encounter.enemies ?? config.encounter.waves.flat()
      const boss = enemies.find((x) => x.enemyId === '5014020')
      assert.equal(boss?.support4?.basic, 12345)
      await check('合金保姆校准已提交')
    }

    await visit('encore')
    {
      const { events } = await run()
      const n = events.findIndex((e) => e.name === '开拓者·欢愉' && e.decision?.kind === 'ult')
      await jump(events, n)
      assert.equal(events[n].decision.method, 'auto')
      assert.equal(events[n].target, '星神★阿哈')
      assert.equal(events[n + 1].name, '星神★阿哈')
      assert.match(events[n + 1].action, /欢愉技/)
      assert.equal(events[n + 1].av, events[n].av)
      assert.match(await heading.innerText(), /星神★阿哈/)
      await shot('encore', page.locator('.eventRow').first())
    }
    await quiet('全部六组示例')
    assert.deepEqual(errors, [])
    console.log(width, '歼破、裁决、六魂轨道脉冲、真珠血线、合金保姆、欢愉主自动选择及显式启动通过')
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
