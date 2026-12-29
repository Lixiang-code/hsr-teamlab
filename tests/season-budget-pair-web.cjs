// 只使用浏览器内的只读样本，核对分金、星魂和选队交互，不提交模拟请求。
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
require('tsx/cjs/api').register()
const { lineupById } = require('../src/engine/lineups.ts')
const { teamOutfits } = require('../src/engine/benchKits.ts')
const { benchGrades, buildParty } = require('../src/engine/teamBench.ts')
const { seasonTargets } = require('../src/engine/seasonTargets.ts')

const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const stage = seasonTargets.find((t) => t.mode === 'moc')
const snapshot = structuredClone(require('../public/season/' + stage.id + '.json'))
const main = lineupById.get('voyage-march')
const tier = 1
const outfits = teamOutfits(main, benchGrades[tier])
const roles = outfits.find((o) => o['#1510'] === '6')
assert.ok(roles)
const row = (id, av, roles = {}) => ({
  id,
  roles,
  bestAV: av,
  bestTurn: 0,
  samples: 1,
  candidates: 1,
  sample: 0,
  score: null,
  damage300: 3000000,
  clear: 1,
  flawless: 1,
  zero: 1,
  trials: [[null, 0, av, 1]],
})
const original = row(main.id, 4, outfits[0])
const win = { ...row(main.id, 1, roles), paired: { ...original, variant: 'base' }, variant: 'gold' }
const peer = row('wolf-aha', 3)
const derived = row('voyage-fire', 2)
snapshot.rows[tier] = [peer, win, derived]
const baseId = main.id + '~base'
const codes = (team) => team.map((m) => [m.id, m.eidolon ?? 0, m.cone, m.rank, m.relicFit.grade])
const expected = (roles) => codes(buildParty({ ...main, roles }, stage.id, benchGrades[tier]).team)

async function check(b, width) {
  const p = await b.newPage({ viewport: { width, height: 900 }, locale: 'zh-CN', colorScheme: 'dark' })
  p.setDefaultTimeout(8000)
  const errors = []
  p.on('worker', (w) => errors.push(w.url()))
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (r.method() !== 'GET') errors.push(r.url())
  })
  await p.route('**/api/boards', (r) => r.fulfill({ json: { active: false } }))
  await p.route('**/season/' + stage.id + '.json', (r) => r.fulfill({ json: snapshot }))
  const open = async (suffix = '') => {
    await p.goto(root + '/?view=season&tier=1&stage=' + stage.id + suffix)
    await p.locator('.sb-group').first().waitFor()
  }
  const entry = (id) => p.locator('.sb-row[data-lineup="' + id + '"]')
  const gold = entry(main.id),
    base = entry(baseId)
  const originalToggle = gold.locator('.sb-original')
  const rank = async (row) => Number(await row.locator('.rk-position').innerText())
  const selected = async (row) => row.locator('.sb-pin').getAttribute('aria-pressed')
  const button = (name) => p.getByRole('button', { name, exact: true })
  const layout = async () => {
    const overflow = await p
      .locator('.sb-row,.sb-team,.sb-score,.sb-actions,.sb-name,.rk-summary,.season-board,dialog[open]')
      .evaluateAll((nodes) =>
        nodes.filter((n) => n.scrollWidth > n.clientWidth + 2).map((n) => n.className),
      )
    assert.deepEqual(overflow, [])
  }
  const actionRow = async () => {
    const boxes = await gold.locator('.sb-actions').evaluate((bar) => {
      bar.scrollIntoView({ block: 'center', behavior: 'instant' })
      return Array.from(bar.querySelectorAll('button'), (button) => {
        const { left, right, top, height } = button.getBoundingClientRect()
        const y = top + height / 2
        return {
          left,
          right,
          y,
          clickable: button.contains(document.elementFromPoint((left + right) / 2, y)),
          clipped: button.scrollWidth > button.clientWidth + 1,
        }
      })
    })
    const message = p.viewportSize().width + 'px ' + JSON.stringify(boxes)
    const score = await gold.locator('.sb-score').boundingBox()
    const actions = await gold.locator('.sb-actions').boundingBox()
    assert.ok(score.x + score.width <= actions.x || score.y + score.height <= actions.y, message)
    assert.equal(boxes.length, 4, message)
    for (const [i, box] of boxes.entries()) {
      assert.ok(box.clickable && !box.clipped, message)
      assert.ok(Math.abs(box.y - boxes[0].y) <= 1, message)
      if (i) assert.ok(box.left >= boxes[i - 1].right - 1, message)
    }
  }
  try {
    await open()
    assert.equal(await p.locator('.sb-group').first().locator(':scope > .sb-row').count(), 1)
    assert.equal(await gold.locator('.sb-budget-kind').innerText(), '金数分配变体')
    assert.equal(await originalToggle.getAttribute('aria-label'), '查看原配 ' + main.name)
    assert.equal(await originalToggle.getAttribute('aria-expanded'), 'false')
    assert.equal(await rank(gold), 1)
    assert.equal(await rank(entry(peer.id)), 2)
    // 只在桌面用例里复用同一批数据跨断点测量，手机用例仍运行完整选队流程。
    if (width === 1360) {
      for (const w of [760, 761, 940, 941, 1000, 1001, 1080, 1081, 1179, 1180, 1280, 1920]) {
        await p.setViewportSize({ width: w, height: 900 })
        await actionRow()
      }
      await p.setViewportSize({ width, height: 900 })
    }
    await actionRow()
    await layout()
    await originalToggle.click()
    assert.equal(await originalToggle.getAttribute('aria-label'), '收起原配 ' + main.name)
    assert.equal(await originalToggle.getAttribute('aria-expanded'), 'true')
    assert.equal(await base.locator('.sb-budget-kind').innerText(), '原分配')
    assert.equal(await base.locator('.rk-position').getAttribute('data-pos'), null)
    assert.equal(await rank(entry(peer.id)), 2)
    assert.equal(await entry(derived.id).count(), 0)
    await gold.locator('.sb-expand').click()
    await actionRow()
    await p.getByRole('checkbox', { name: '绝对排名' }).check()
    assert.equal(await rank(base), 4)
    assert.equal(await rank(entry(derived.id)), 2)
    await originalToggle.click()
    assert.equal(await base.count(), 0)
    assert.equal(await rank(entry(derived.id)), 2)
    await originalToggle.click()
    await gold.locator('.sb-expand').click()
    assert.equal(await rank(base), 4)
    await layout()
    await button('中配').click()
    await button('高配').click()
    assert.equal(await originalToggle.getAttribute('aria-expanded'), 'false')
    await originalToggle.click()
    await button('下半').click()
    await button('上半').click()
    assert.equal(await originalToggle.getAttribute('aria-expanded'), 'false')
    await originalToggle.click()
    const optimistic = p.getByRole('checkbox', { name: '乐观预估' })
    await optimistic.check()
    await optimistic.uncheck()
    assert.equal(await originalToggle.getAttribute('aria-expanded'), 'false')
    await originalToggle.click()
    await gold.locator('.sb-pin').click()
    assert.equal(await selected(gold), 'true')
    await actionRow()
    await base.locator('.sb-pin').click()
    assert.equal(await selected(gold), 'false')
    assert.equal(await selected(base), 'true')
    const pinned = new URL(p.url()).searchParams.get('pick')
    assert.equal(pinned, stage.id + '~' + main.id + '~1.0.')
    await originalToggle.click()
    assert.equal(await base.count(), 0)
    await p.reload()
    await button('查看已选配装').waitFor()
    assert.equal(await base.count(), 0)
    assert.match(await p.locator('.sp-locked b').innerText(), /原分配/)
    await originalToggle.click()
    assert.equal(await selected(base), 'true')
    await originalToggle.click()
    await button('查看已选配装').click()
    await button('查看配装').click()
    await p.locator('dialog.rank-gear-view').waitFor()
    assert.equal(await p.locator('.gp-preview').getAttribute('data-eidolon'), '2')
    await layout()
    await button('使用这套配装').click()
    await p.locator('.battle-start').waitFor()
    const read = () => p.evaluate(() => JSON.parse(localStorage.getItem('hsr:last:1')).team)
    assert.deepEqual(codes(await read()), expected(outfits[0]))
    await open('&member=1510&member=1224')
    assert.equal(await rank(gold), 1)
    assert.equal(await rank(base), 2)
    assert.equal(await originalToggle.count(), 0)
    await open('&member=1510-2&member=1224')
    assert.equal(await gold.count(), 0)
    assert.equal(await rank(base), 1)
    await open('&member=1510-6&member=1224')
    assert.equal(await base.count(), 0)
    assert.equal(await rank(gold), 1)
    await gold.locator('.sb-go').click()
    await p.locator('.battle-start').waitFor()
    assert.deepEqual(codes(await read()), expected(roles))
    assert.deepEqual(errors, [])
    console.log(width, '本期攻略原配折叠、独立派生、名次、筛选、锁队与载入通过')
  } finally {
    await p.close()
  }
}
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (const w of (process.env.W || '1360,390,320').split(',').map(Number)) await check(b, w)
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
