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
    const page = await browser.newPage({
      viewport: { width: 390, height: 860 },
      locale: 'zh-CN',
      colorScheme: 'dark',
    })
    page.setDefaultTimeout(16000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (r) => {
      if (r.method() !== 'GET' && r.method() !== 'HEAD') errors.push(r.method() + ' ' + r.url())
    })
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
    await page.locator('.bpg-research .primary').click()
    assert.equal(await done('快速试算'), 2)
    assert.match(await page.locator('.bpg-team').first().innerText(), /初测/)
    await button('补满 6 场').click()
    await page.getByText(/· 6 场完成/).waitFor()
    assert.match(await page.locator('.bpg-track').innerText(), /复用 2 场/)
    assert.equal(await button('补满 6 场').count(), 0)
    await page.locator('.bpg-choices button').nth(1).click()
    await button('开始试算').click()
    const deep = await done('深入探索')
    assert(deep >= 6)
    assert.match(await page.locator('.bpg-track').innerText(), /复用 6 场/)
    await page.locator('.bpg-choices button').nth(2).click()
    await button('开始试算').click()
    const wide = await done('智能广搜')
    assert.match(await page.locator('.bpg-track').innerText(), /净省/)
    await page.reload()
    await button('我的攻略').click()
    await ready()
    await page.locator('.bpg-choices button').nth(2).click()
    await button('开始试算').click()
    assert.equal(await done('智能广搜'), wide)
    assert.ok((await page.locator('.bpg-track').innerText()).includes('复用 ' + wide + ' 场'))
    await page.locator('.bpg-choices button').last().click()
    await button('开始全量硬算').click()
    await page.locator('.bpg-team[data-source="local"]').first().waitFor()
    await button('停止计算').click()
    await page.getByText(/已停止/).waitFor()
    await page.reload()
    await page.locator('[data-owned="1506"] .bx-view-hero').click()
    await page.locator('.bpg-team[data-source="local"]').first().waitFor()
    await page.keyboard.press('Escape')
    await button('我的攻略').click()
    await ready()
    await page.locator('.bpg-choices button').last().click()
    await button('开始全量硬算').click()
    const full = await done('全量硬算')
    assert(full > deep && full > wide)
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
    console.log('BOX 快算、深入、广搜、全量、停止与续算、角色单队复测、切档及载入通过', {
      deep,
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
