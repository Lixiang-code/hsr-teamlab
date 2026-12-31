// 四位实装和一个单节点即可覆盖全部计算档，验证本地存档、续算和角色推荐回读。
const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const url = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const session = {
  box: {
    version: 1,
    full: false,
    heroes: Object.fromEntries(
      ['1506', '1502', '1511', '1503'].map((id) => [id, { eidolon: 1, exRank: false }]),
    ),
    cones: {},
  },
  tab: 'hero',
  hero: { index: 0, checked: [], mode: 'manual' },
  cone: { index: 0, checked: [] },
  finished: false,
}

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 860 },
      locale: 'zh-CN',
      colorScheme: 'dark',
    })
    context.setDefaultTimeout(18000)
    const errors = []
    context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)))
    context.on('request', (r) => {
      if (r.method() !== 'GET' && r.method() !== 'HEAD') errors.push(r.method() + ' ' + r.url())
    })
    let page = await context.newPage()
    await page.addInitScript(
      (s) => localStorage.setItem('hsr.teamlab.personal-box.v1', JSON.stringify(s)),
      session,
    )
    const button = (s) => page.getByRole('button', { name: s, exact: true }).first()
    const ready = () => page.locator('.bpg-team').first().waitFor()
    const done = async (label) => {
      await page.getByText(label + '完成', { exact: true }).waitFor({ timeout: 60000 })
      const progress = page.locator('.bpg-track progress')
      const [n, d] = await progress.evaluate((e) => [e.value, e.max])
      assert(n > 0 && n === d)
      assert.match(await page.locator('.bpg-track').innerText(), /100%/)
      return n
    }
    await page.goto(url + '/?view=box')
    await button('我的攻略').click()
    await button('末日幻影').click()
    const scope = page.getByLabel('挑战范围')
    const shortage = page.locator('.bpg-panel .bpg-note')
    assert.match(await shortage.innerText(), /12 名不同角色，当前可用 4 名，还差 8 名/)
    await scope.selectOption('pair')
    assert.match(await shortage.innerText(), /8 名不同角色，当前可用 4 名，还差 4 名/)
    await scope.selectOption({ label: '节点一' })
    assert.equal(await shortage.count(), 0)
    await ready()
    assert.equal(await page.locator('[data-source="local"]').count(), 0)
    const choices = page.locator('.bpg-choices button')
    assert.equal(await choices.count(), 3)
    assert.match(await page.locator('.bpg-choices button[aria-pressed=true]').innerText(), /智能广搜/)
    await choices.filter({ hasText: '快速试算' }).click()
    await page.locator('.bpg-research .primary').click()
    const quick = await done('快速试算')
    assert.equal(quick, 6)
    assert.match(await page.locator('.bpg-team').first().innerText(), /实测/)
    assert.equal(await button('补满 6 场').count(), 0)
    await choices.filter({ hasText: '智能广搜' }).click()
    await button('重算').click()
    const wide = await done('智能广搜')
    assert.match(await page.locator('.bpg-track').innerText(), /净省/)
    // 公开配装仍在下载时，应先能浏览同档的本机实测，不能提前启动新一轮试算。
    const gate = Promise.withResolvers()
    await page.route(
      '**/box-cone-scores.json*',
      async (route) => {
        await gate.promise
        await route.continue()
      },
      { times: 1 },
    )
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await page.locator('.bpg-team[data-source="local"]').first().waitFor()
      assert.ok(await page.locator('.bpg-research .primary').isDisabled())
      assert.equal(await choices.first().getAttribute('aria-pressed'), 'true')
      await choices.filter({ hasText: '快速试算' }).click()
    } finally {
      gate.resolve()
    }
    await page.locator('.bpg-research .primary:enabled').waitFor()
    assert.match(await page.locator('.bpg-choices button[aria-pressed=true]').innerText(), /快速试算/)
    await choices.filter({ hasText: '智能广搜' }).click()
    assert.equal(await done('智能广搜'), wide)
    await button('异相仲裁').click()
    await scope.selectOption({ label: '绝境' })
    await ready()
    await choices.filter({ hasText: '快速试算' }).click()
    await button('开始试算').click()
    await done('快速试算')
    await page.reload()
    await ready()
    assert.equal(await scope.locator('option:checked').innerText(), '绝境')
    assert.ok(await page.locator('[data-source="local"]').count())
    await done('快速试算')
    await button('末日幻影').click()
    await ready()
    assert.equal(await scope.locator('option:checked').innerText(), '节点一')
    assert.equal(await done('智能广搜'), wide)
    await button('重算').click()
    assert.equal(await done('智能广搜'), wide)
    assert.ok((await page.locator('.bpg-track').innerText()).includes('复用 ' + wide + ' 场'))
    await page.locator('.bpg-choices button').last().click()
    await button('重算').click()
    const active = page.locator('.client-primary .spin')
    await active.waitFor()
    await page.locator('.client-primary').getByText('英雄').click()
    await page.locator('.hero-index').waitFor()
    await page.waitForTimeout(500)
    assert.ok(await active.isVisible())
    await page.locator('.client-primary').getByText('我的 BOX').click()
    await button('停止计算').waitFor()
    await page.locator('.bpg-track progress[value]').waitFor()
    // 真正关闭标签页，在同一浏览器创建新页。此时没有初始化脚本，库存和进度都靠本机恢复。
    await page.close()
    page = await context.newPage()
    await page.goto(url + '/?view=box')
    await ready()
    await button('续跑').waitFor()
    assert.equal(await page.locator('.client-primary .spin').count(), 0)
    assert.equal(await page.locator('.bpg-choices button').last().getAttribute('aria-pressed'), 'true')
    const checkpoint = await page.locator('.bpg-track progress').evaluate((e) => e.value)
    assert.ok(checkpoint > 0)
    await button('续跑').click()
    await button('停止计算').click()
    await page.getByText(/已停止/).waitFor()
    await page.reload()
    await button('续跑').waitFor()
    await button('角色').click()
    await page.locator('[data-owned="1506"] .bx-view-hero').click()
    await page.locator('.bpg-team[data-source="local"]').first().waitFor()
    await page.keyboard.press('Escape')
    await button('我的攻略').click()
    await ready()
    await page.locator('.bpg-choices button').last().click()
    await button('续跑').click()
    const full = await done('全量硬算')
    assert.ok(
      Number(
        (await page.locator('.bpg-track').innerText())
          .match(/复用 ([\d,]+) 场/)?.[1]
          .replaceAll(',', ''),
      ) >= checkpoint,
    )
    assert(full > quick && full > wide)
    await page.getByLabel('遗器期望').selectOption('低')
    await ready()
    assert.equal(await page.locator('[data-source="local"]').count(), 0)
    await button('角色').click()
    await page.locator('[data-owned="1506"] .bx-name').click()
    await button('试 6 场').click()
    await page.locator('.bpg-team[data-source="local"]').first().waitFor()
    assert.match(await page.locator('.bpg-team').first().innerText(), /通关 \d+\/6/)
    await button('载入队伍').click()
    await page.locator('.party-heading').waitFor()
    assert.deepEqual(errors, [])
    console.log('BOX 快算、广搜、全量、停止与续算、角色单队复测、切档及载入通过', {
      quick,
      wide,
      full,
    })
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
