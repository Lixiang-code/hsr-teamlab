// 浏览器内构造一份稀疏发布批次，强制覆盖乐观更差、有数据和未补测三类情况。
// 只拦截此页的只读请求，不修改随包成绩、正式名册或后台任务。
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const { join } = require('node:path')
const { mkdirSync } = require('node:fs')
require('tsx/cjs/api').register()
const { budgetRule } = require('../src/engine/liveBoard.ts')
const { version } = require('../src/engine/model.ts')
const { benchSamples, buildParty } = require('../src/engine/teamBench.ts')
const { lineupById } = require('../src/engine/lineups.ts')
const { seasonTargets } = require('../src/engine/seasonTargets.ts')
const index = require('../src/engine/seasonPicks.json')
const scores = require('../public/team-scores.json')
const picks = require('../src/engine/benchPicks.json')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const shots = process.env.SCREENSHOTS
const target = seasonTargets[0]
const tier = 1
const line = lineupById.get('scout-1001-1002-1003-1004') ?? {
  id: 'scout-1001-1002-1003-1004',
  name: '界面测试新队',
  team: ['1001', '1002', '1003', '1004'],
  why: '验收专用',
}
const official = (id, av, n = benchSamples) => ({
  id,
  roles: lineupById.get(id)?.roles ?? {},
  candidates: 1,
  samples: n,
  sample: n - 1,
  bestAV: av,
  bestTurn: 0,
  score: null,
  damage300: 1250000,
  clear: n,
  zero: n,
  flawless: n,
  trials: Array.from({ length: n }, (_, i) => [null, 0, av + n - 1 - i, 1]),
})
function pair(id, base, estimate) {
  const row = official(id, base)
  row.optimistic = {
    ...official(id, estimate, 1),
    optimisticSample: row.sample,
    optimisticBelow: estimate < base ? undefined : estimate > base,
  }
  return row
}
const first = pair('wolf-aha', 80, 124),
  other = pair('wolf-duo', 95, 71),
  found = pair(line.id, 101, 137)
const rev = 'optimistic-browser'
const manifest = {
  active: true,
  budgetRule,
  version,
  revision: rev,
  stamp: scores.stamp,
  publishedAt: Date.now(),
  state: 'ready',
  kind: 'incremental',
  completed: 4,
  total: 100,
  covered: 1,
  expected: 1200,
  round: 0,
  kit: 0,
  errors: 0,
}
const snapshot = structuredClone(require('../public/season/' + target.id + '.json'))
for (const rows of snapshot.rows) for (const r of rows) delete r.optimistic
for (const x of [first, other])
  snapshot.rows[tier] = [x, ...snapshot.rows[tier].filter((r) => r.id !== x.id)]
const season = {
  ...index,
  // 此夹具用单支临时队替换整份发现，不能携带原临时队的顶配仓库技。
  warehouse: undefined,
  findings: {
    checked: 10,
    runs: 100,
    verified: 1,
    updatedAt: Date.now(),
    visits: { [target.id + '/' + tier]: 1 },
    items: [
      {
        line,
        node: target.id,
        tier,
        row: found,
        at: Date.now(),
        reference: first,
        reason: '正式入选',
        why: '仅用于界面回归',
      },
    ],
  },
}
const files = {
  'seasonPicks.json': season,
  'team-scores.json': scores,
  'benchPicks.json': picks,
  ['season/' + target.id + '.json']: snapshot,
}
async function check(browser, width) {
  const p = await browser.newPage({
    viewport: { width, height: 960 },
    locale: 'zh-CN',
    colorScheme: width === 390 ? 'light' : 'dark',
  })
  p.setDefaultTimeout(14000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('worker', (w) => errors.push(w.url()))
  p.on('request', (r) => {
    if (r.method() !== 'GET' || r.url().includes('/api/analyze')) errors.push(r.url())
  })
  await p.route('**/api/boards', (r) => r.fulfill({ json: manifest }))
  await p.route('**/api/boards/' + rev + '/**', (r) => {
    const path = new URL(r.request().url()).pathname.split('/' + rev + '/')[1]
    return r.fulfill({ json: files[path] ?? require('../public/' + path) })
  })
  const btn = (name, scope = p) => scope.getByRole('button', { name, exact: true })
  const view = (name) => btn(name, p.getByRole('group', { name: '攻略视图' }))
  const checkbox = (name) => p.getByRole('checkbox', { name, exact: true })
  const opt = checkbox('乐观预估'),
    below = checkbox('仅看待复查')
  const rows = p.locator('.sb-row[data-lineup]')
  const url = () => new URL(p.url()).searchParams
  const go = async (extra) => {
    await p.goto(root + '/?view=season&stage=' + target.id + '&tier=1' + extra)
    await p.waitForLoadState('networkidle')
    await p.locator('.live-board').waitFor()
  }
  // 固定筛选项、开关和实际点击区域的视口坐标都要保持不变。
  async function toggleStable(control, checked) {
    const positions = async () => {
      await p.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      )
      const fixed = await p
        .locator(
          '.sp-navigation [role="group"], .sb-bar .sb-tabs, .sb-bar .rs-tier, .sb-bar .sb-nodes, .sb-bar .rms, .so-trigger label',
        )
        .evaluateAll((elements) =>
          elements.map((el) => {
            const { x, y, width, height } = el.getBoundingClientRect()
            return [x, y, width, height]
          }),
        )
      return { fixed, primary: await opt.boundingBox(), clicked: await control.boundingBox() }
    }
    await control.scrollIntoViewIfNeeded()
    const before = await positions()
    await control.setChecked(checked)
    assert.deepEqual(await positions(), before, '切换乐观或复查后控件移位 @ ' + width)
  }
  const checkLayout = async (section) => {
    assert.ok(
      await p.locator('.so-bar label').evaluateAll((labels) =>
        labels.every((label) => {
          const s = getComputedStyle(label)
          return s.flexDirection === 'row' && s.flexWrap === 'nowrap'
        }),
      ),
      section + ' checkbox alignment @ ' + width,
    )
    const overflow = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,.so-bar,.sb-row,.sb-name,.sb-bar,.sd-card,.sb-modal,.sp-row,dialog[open]',
        ),
      ]
        .filter((x) => x.scrollWidth > x.clientWidth + 1)
        .map((x) => [x.className, x.clientWidth, x.scrollWidth]),
    )
    assert.deepEqual(overflow, [], section + ' @ ' + width + ' ' + JSON.stringify(overflow))
    if (shots) await p.screenshot({ path: join(shots, 'optimistic-' + section + '-' + width + '.png') })
  }
  try {
    await go('&q=1506')
    assert.ok(!(await opt.isChecked()))
    await p.locator('.sb-row[data-lineup="wolf-aha"] .sb-pin').click()
    await p.locator('.sb-pins').waitFor()
    const chosen = url().getAll('pick')
    assert.equal(chosen.length, 1)
    await toggleStable(opt, true)
    await toggleStable(opt, false)
    await toggleStable(opt, true)
    assert.equal(url().get('optimistic'), '1')
    assert.equal(await p.locator('.so-count').getAttribute('data-ready'), '3')
    assert.equal(await p.locator('.sb-pin,.sb-pins,.sp-locked').count(), 0)
    assert.deepEqual(await rows.evaluateAll((ns) => ns.map((n) => n.dataset.lineup)), [
      other.id,
      first.id,
    ])
    assert.match(await rows.first().innerText(), /71\.0 行动值/)
    assert.match(await rows.first().innerText(), /正式 · 0T · 95\.0 行动值/)
    assert.doesNotMatch(await p.locator('.rk-list').innerText(), /通关率|通关 [\d.]+%/)
    await checkLayout('single')
    await toggleStable(below, true)
    assert.equal(await rows.count(), 1)
    assert.equal(await rows.first().getAttribute('data-lineup'), first.id)
    await rows.locator('.so-review').waitFor()
    await rows.locator('.sb-team').click()
    const modal = p.locator('.sb-modal')
    await modal.waitFor()
    assert.match(await modal.innerText(), /低于正式成绩/)
    assert.doesNotMatch(await modal.innerText(), /场最佳|重看最佳场|无减员通关|通关率/)
    await btn('查看配装', modal).click()
    assert.match(await p.locator('.rg-context').innerText(), /乐观试算.*正式规则/)
    await btn('返回成绩').click()
    await p.keyboard.press('Escape')
    await btn('顶配', p.getByRole('group', { name: '预设档位' })).click()
    await p.locator('.sb-waiting').waitFor()
    assert.equal(await rows.count(), 0)
    assert.equal(await p.locator('.so-count').getAttribute('data-ready'), '0')
    await btn('高配', p.getByRole('group', { name: '预设档位' })).click()
    await view('整套推荐').click()
    assert.equal(await opt.count(), 0)
    assert.ok(!url().has('optimistic') && !url().has('review'))
    assert.deepEqual(url().getAll('pick'), chosen)
    await view('单关选队').click()
    assert.ok(!(await opt.isChecked()))
    await p.locator('.sb-pins').waitFor()
    await go('&optimistic=1&review=1')
    assert.ok(await opt.isChecked())
    assert.ok(await below.isChecked())
    assert.equal(await rows.count(), 2)
    await go('&discover=all&doptimistic=1')
    assert.ok(await opt.isChecked())
    await toggleStable(opt, false)
    await toggleStable(opt, true)
    const card = p.locator('.sd-card')
    await card.locator('.so-review').waitFor()
    assert.match(await card.innerText(), /137\.0 行动值/)
    assert.match(await card.innerText(), /101\.0 行动值/)
    await toggleStable(below, true)
    assert.equal(url().get('dreview'), '1')
    await checkLayout('discover')
    await btn('成绩与配装', card).click()
    assert.match(await modal.innerText(), /乐观试算/)
    await p.keyboard.press('Escape')
    await btn('查看单关试算', card).click()
    assert.ok(await opt.isChecked())
    await rows.locator('.sb-go').click()
    await p.locator('.battle-start').waitFor()
    const actual = await p.evaluate(() => JSON.parse(localStorage.getItem('hsr:last:1')))
    const expected = buildParty(line, target.id, '高')
    const fields = (m) => [
      m.id,
      m.eidolon ?? 0,
      m.cone,
      m.rank,
      m.relicRole ?? 'main',
      m.relicFit.mains,
    ]
    assert.deepEqual(actual.team.map(fields), expected.team.map(fields))
    assert.equal(actual.seed, expected.seed)
    assert.equal(actual.encounter.challenge, expected.encounter.challenge)
    assert.doesNotMatch(JSON.stringify(actual), /optimistic|survivalDebt/)
    console.log(width, '试算单独排名、未测、待复查、正式锁队与同配装载入通过')
  } finally {
    await p.close()
    assert.deepEqual(errors, [])
  }
}
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    if (shots) mkdirSync(shots, { recursive: true })
    for (const width of (process.env.W || '1360,390,320').split(',').map(Number))
      await check(browser, width)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
