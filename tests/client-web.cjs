const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const path = require('node:path')
const scores = require('../public/team-scores.json')
require('tsx/cjs/api').register()
const { memberCode } = require('../src/ui/investment.ts')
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
  const soul = (n) =>
    p.getByRole('group', { name: '登记星魂' }).getByRole('button', { name: n + '魂', exact: true })
  const line = p.locator('.recommend-row').first()
  const roster = async () => {
    const slots = line.locator('.choose-line .tb-member')
    await slots.nth(3).waitFor()
    const members = await slots.evaluateAll((items) =>
      items.map((m) => [m.dataset.id, m.textContent.replaceAll(/\s/g, ''), m.dataset.relicGrade]),
    )
    assert.equal(members.length, 4)
    return members
  }
  const actual = (team) => team.map((m) => [m.id, memberCode(m), m.relicFit.grade])
  const output = async (n) => {
    await btn('输出优先').click()
    await soul(n).click()
    assert.equal(await soul(n).getAttribute('aria-pressed'), 'true')
    await p.getByLabel('推荐队伍排序').selectOption('1')
    await line.locator('.show-mark').waitFor()
  }
  const shot = async (name) => {
    await p.waitForTimeout(180)
    const bad = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,dialog[open],.recommend-row,.tb-member,.choose-line,.bench-details,.client-inner,.squad-member,.gp-root,.ch-nodes,.hero-index',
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
    await p.route('**/api/boards', (r) => r.fulfill({ json: { active: false } }))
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
    assert.equal(await soul(2).getAttribute('aria-pressed'), 'true')
    assert.equal(await p.getByRole('button', { name: /本期末日/ }).getAttribute('aria-pressed'), 'true')
    const live = await roster()
    assert.ok(live.some(([id, code]) => id === '1308' && code.startsWith('2+')))
    await shot('recommend')
    await line.getByRole('button', { name: '查看配装', exact: true }).click()
    const preview = p.locator('dialog.rank-gear-view')
    await preview.waitFor()
    assert.equal(await preview.locator('.party-tabs button').count(), 4)
    await p.keyboard.press('Escape')
    await preview.waitFor({ state: 'detached' })
    await p
      .getByRole('group', { name: '队伍档位' })
      .getByRole('button', { name: '低配', exact: true })
      .click()
    await output(0)
    await p.getByLabel('队伍类型').selectOption('safe')
    await line.locator('.show-mark').click()
    await line.locator('.bench-details').waitFor()
    await shot('score')
    const family = p
      .locator('.recommend-family')
      .filter({ has: p.locator('.expand-variants') })
      .first()
    await family.locator('.expand-variants').click()
    assert.ok((await family.locator('.choose-line').count()) > 1)
    const displayed = await roster()
    assert.ok(displayed.some(([id, code]) => id === '1308' && code.startsWith('0+')))
    await line.locator('.choose-line').click()
    await p.locator('.four-cards').waitFor()
    const base = await store()
    assert.equal(base.team[0].id, '1308')
    assert.ok(base.team[0].exRank)
    assert.deepEqual(actual(base.team), displayed)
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
    await btn('本期挑战').click()
    for (const n of ['末日幻影', '异相仲裁', '混沌回忆', '虚构叙事']) {
      await p.locator('.ch-stage .season-tabs').getByRole('button', { name: n }).click()
      await shot('stage' + n)
    }
    await btn('自定义').click()
    await p.getByLabel('通用假想敌', { exact: true }).selectOption('rating-moc')
    await shot('stage通用假想敌')
    await shot('start')
    await quiet('浏览、换装与选择关卡')
    assert.deepEqual(workers, [])
    const reply = await launch(btn('立即挑战'))
    assert.equal(reply.query.config.samples, 1)
    const result = await reply.json()
    await p.locator('.timeline.rp').waitFor()
    await btn('总览').click()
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
    await p
      .getByRole('group', { name: '队伍档位' })
      .getByRole('button', { name: '顶配', exact: true })
      .click()
    await output(6)
    const selected = await roster()
    assert.ok(selected.some(([id, code]) => id === '1401' && code.startsWith('6+')))
    await shot('spec')
    await line.locator('.choose-line').click()
    await btn('直接替换').click()
    await p.locator('.four-cards').waitFor()
    const top = await store()
    assert.deepEqual(actual(top.team), selected)
    assert.equal(top.encounter.challenge, 'rating-pf')
    const { count } = await quiet('返回推荐并切换登记星魂')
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
