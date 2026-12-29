const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const path = require('node:path')
const scores = require('../public/team-scores.json')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8938').replace(/\/$/, '')
async function check(browser, width) {
  const p = await browser.newPage({
    viewport: { width, height: width > 720 ? 940 : 844 },
    locale: 'zh-CN',
    colorScheme: 'light',
  })
  const errors = [],
    workers = []
  p.setDefaultTimeout(20000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('worker', (w) => workers.push(w.url()))
  const { ready, quiet, launch } = require('./battle-runs.cjs').manualRuns(p)
  await ready
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
  })
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const shot = async (name) => {
    await p.waitForTimeout(180)
    const bad = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,dialog[open],.recommend-row,.rs-triplet,.bench-details,.client-inner,.squad-member,.gp-root,.mode-tiles,.hero-index',
        ),
      ]
        .filter((e) => e.scrollWidth > e.clientWidth + 2)
        .map((x) => [x.className, x.scrollWidth, x.clientWidth]),
    )
    assert.deepEqual(bad, [], name + ' 横向布局')
    if (process.env.SCREENSHOTS)
      await p.screenshot({ path: path.join(process.env.SCREENSHOTS, name + width + '.png') })
  }
  const store = () => p.evaluate(() => JSON.parse(localStorage.getItem('hsr:last:1')))
  try {
    await p.goto(root + '/')
    await p.locator('.hero-pick').first().waitFor()
    await shot('heroes')
    await btn('夜间模式').click()
    await p.reload()
    await btn('日间模式').waitFor()
    await shot('night')
    if (width > 500) await btn('日间模式').click()
    await btn('量子').click()
    assert.ok((await p.locator('.hero-pick').count()) >= 1)
    await btn('全部属性').click()
    await p.getByLabel('搜索角色').fill('黄泉')
    await btn('收藏黄泉').click()
    await btn('清空搜索').click()
    await btn('仅看收藏').click()
    assert.equal(await p.locator('.hero-pick').count(), 1)
    await btn('黄泉').click()
    await p.locator('.show-mark').first().waitFor()
    const line = p.locator('.recommend-row').first()
    assert.equal(await line.locator('.rs-triplet b').count(), 3)
    await shot('recommend')
    await line.locator('.show-mark').click()
    await line.locator('.bench-details').waitFor()
    await shot('score')
    await p.getByLabel('队伍类型').selectOption('safe')
    await p.locator('.expand-variants').first().click()
    assert.ok((await p.locator('.recommend-family').first().locator('.choose-line').count()) > 1)
    await p.getByLabel('推荐队伍排序').selectOption('1')
    await btn('基础').click()
    const displayed = await p
      .locator('.choose-line')
      .first()
      .locator('.tb-member')
      .evaluateAll((nodes) => nodes.map((n) => [n.dataset.id, Number(n.dataset.stars), n.dataset.relicGrade]))
    await p.locator('.choose-line').first().click()
    await p.locator('.four-cards').waitFor()
    const base = await store()
    assert.equal(base.team[0].id, '1308')
    assert.ok(base.team[0].exRank)
    assert.deepEqual(
      base.team.map((m) => [m.id, m.eidolon ?? 0, m.relicFit.grade]),
      displayed,
    )
    assert.ok(base.team.every((m) => (m.buildGrade ?? m.relicFit.grade) === '低'))
    assert.equal(base.encounter.challenge, 'rating-pf')
    await shot('party')
    await btn('全队配装').click()
    await p.locator('.relic-grades button').nth(3).click()
    await btn('应用全队配装').click()
    assert.ok((await store()).team.every((m) => m.eidolon === 6 && m.rank === 5))
    await btn('配装').click()
    await p.locator('.gp-root').waitFor()
    await shot('equip')
    await btn('配装档位 · 高').click()
    assert.equal((await store()).team[0].eidolon, 2)
    await btn('E3').click()
    await btn('配装档位 · 低').click()
    assert.equal((await store()).team[0].eidolon, 3)
    await btn('固定星魂').click()
    assert.equal((await store()).team[0].eidolon ?? 0, 0)
    for (const k of ['光锥', '隧洞遗器', '位面饰品']) {
      await btn(k).click()
      const n = await p.locator('.gp-recs .gp-option').count()
      assert.ok(n > 0 && n <= (k === '光锥' ? 5 : 3), k + n)
      await btn('全部' + k).click()
      await p.locator('dialog[open]').last().waitFor()
      await shot('all' + k)
      await p.keyboard.press('Escape')
    }
    await btn('挑战').click()
    for (const n of ['末日幻影', '异相仲裁', '混沌回忆', '虚构叙事', '通用假想敌']) {
      await p.locator('.mode-tiles').getByRole('button', { name: n }).click()
      await shot('stage' + n)
    }
    await p.getByLabel('挑战关卡').selectOption('rating-moc')
    await p.getByLabel('推演预算', { exact: true }).selectOption('single')
    await shot('start')
    await quiet('浏览、换装与选择关卡')
    assert.deepEqual(workers, [])
    const reply = await launch(btn('开始单次推演'))
    assert.equal(reply.query.config.samples, 1)
    const result = await reply.json()
    await p.locator('.dmg-row').first().waitFor()
    assert.equal((await quiet('生成战报')).count, 1)
    assert.ok(result.report.damage300.mean > 0)
    await shot('report')
    for (const k of ['行动回放', '伤害与日志', '战场结算']) {
      await btn(k).click()
      await shot(k)
    }
    await btn('角色').click()
    assert.equal(await btn('仅看收藏').getAttribute('aria-pressed'), 'true')
    await btn('仅看收藏').click()
    await p.getByLabel('搜索角色').fill('大黑塔')
    await btn('大黑塔').click()
    await p.locator('.show-mark').first().waitFor()
    await p.getByLabel('推荐队伍排序').selectOption('1')
    await btn('顶配').click()
    if (await p.locator('.expand-variants').count()) await p.locator('.expand-variants').first().click()
    await shot('spec')
    await p.locator('.choose-line').first().click()
    await btn('直接替换').click()
    const top = await store()
    assert.ok(top.team.every((m) => m.eidolon === 6 && m.rank === 5))
    const { count } = await quiet('返回推荐并切换档位')
    assert.equal(count, 1)
    assert.deepEqual(errors, [])
    console.log(width, '首页、评分、星魂、配装、全部自选、五类环境与分栏战报通过，本机推演次数', count)
  } finally {
    await p.close()
  }
}
;(async () => {
  assert.deepEqual(
    scores.rows.map((r) => r.id).sort(),
    [...require('../src/engine/seasonPicks.json').ids].sort(),
  )
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  try {
    for (const width of (process.env.W || '1360,390').split(',').map(Number)) await check(b, width)
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
