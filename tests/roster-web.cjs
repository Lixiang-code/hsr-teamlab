const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const host = process.env.TEST_URL || 'http://127.0.0.1:8897'
const fs = require('node:fs')
const read = (id) => JSON.parse(fs.readFileSync('public/season/' + id + '.json', 'utf8'))
// 在真实快照中找两支没有重复角色、原配抢同一件限量光锥的队伍。
function conflictingPair() {
  require('tsx/cjs/api').register()
  const { lineupById } = require('../src/engine/lineups.ts')
  const { limitedCones } = require('../src/engine/stock.ts')
  const { identity } = require('../src/engine/model.ts')
  const { seasonTargets } = require('../src/engine/seasonTargets.ts')
  const { recommendSeason } = require('../src/engine/seasonPlans.ts')
  const targets = seasonTargets.filter((t) => t.mode === 'as').slice(0, 2)
  const data = targets.map((t) => read(t.id))
  const tier = 3
  const rows = data.map((s) => s.rows[tier].flatMap((r) => {
    const line = lineupById.get(r.id)
    const limited = limitedCones(line, tier, r.roles)
    return limited.length ? [{ id: r.id, team: line.team.map(identity), limited }] : []
  }))
  for (const a of rows[0]) for (const b of rows[1]) {
    if (a.team.some((id) => b.team.includes(id)) || !a.limited.some((id) => b.limited.includes(id))) continue
    const ids = [a.id, b.id]
    const picks = Object.fromEntries(targets.map((t, i) => [t.id, ids[i]]))
    const plan = recommendSeason(targets, data, tier, 'rush', picks)
    if (!plan) continue
    const index = plan.picks.findIndex((p) => p.alternate)
    assert.notEqual(index, -1)
    const url = new URL(host + '/?view=season&plan=rush&tier=3&scope=pair&stage=' + targets[0].id)
    for (const [t, id] of Object.entries(picks)) url.searchParams.append('pick', t + '~' + id)
    return { url: url.href, index, id: targets[index].id }
  }
  throw Error('当前快照未找到可互换单份光锥的两队')
}

async function test(browser, width) {
  const page = await browser.newPage({
    viewport: { width, height: 990 },
    locale: 'zh-CN',
    colorScheme: 'dark',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('worker', (w) => errors.push('浏览启动工作线程 ' + w.url()))
  page.setDefaultTimeout(18000)
  await page.goto(
    host + '/?view=season&stage=hall-1037-lower&tier=3&q=' + encodeURIComponent('拓星 晴歌声援'),
  )
  const button = (name) => page.getByRole('button', { name, exact: true })
  const one = page.locator('.sb-row[data-lineup="rush-voyage-mem"]')
  await one.waitFor()
  const selected = read('hall-1037-lower').rows[3].find((r) => r.id === 'rush-voyage-mem')
  if (selected.roles.$survival) {
    await one.locator('.sb-team').click()
    const panel = page.locator('.sb-modal')
    const text = await panel.innerText()
    assert.match(text, /攻击 [\d,.]+ → [\d,.]+/)
    assert.match(text, /防御 [\d,.]+ → [\d,.]+/)
    await panel.locator('.sb-inspect').first().click()
    await page.locator('[data-member="1510"]').first().waitFor()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
  }
  await page.locator('.life-open').click()
  await page.locator('.life-list').waitFor()
  const life = page.locator('.life-list')
  assert.match(await life.innerText(), /6T 以内通关/)
  assert.match(await life.innerText(), /连续 2 期未达标/)
  await life.locator('summary').click()
  assert.match(await life.innerText(), /虚构不足 20,000\s*分、末日未通关或不足 2,600\s*分/)
  assert.match(await life.innerText(), /同步到所有更低档位/)
  assert.doesNotMatch(await life.innerText(), /连续 0 期/)
  await page.keyboard.press('Escape')
  await page.getByLabel('筛选本期队员').fill('姬子 三月七')
  const found = page.locator('.sb-row[data-lineup="scout-1510-1224-1512-1414"]')
  await found.waitFor()
  assert.match(await found.innerText(), /探索/)
  await found.locator('.sb-pin').click()
  await button('查看已选配装').click()
  assert.equal(await page.locator('.sb-modal .sb-inspect').count(), 4)
  if (width === 1360) {
    const pair = conflictingPair()
    await page.goto(pair.url)
    const backup = page.locator('.sp-row[data-tier="3"] .sp-team').nth(pair.index)
    await backup.waitFor()
    assert.match(await backup.innerText(), /备选光锥/)
    await backup.click()
    const summary = page.locator('.sb-modal')
    const before = await summary.innerText()
    await page.keyboard.press('Escape')
    await button('选定整套').click()
    await page.locator('.sb-pins').waitFor()
    const url = new URL(page.url())
    assert.ok(url.searchParams.getAll('pick').some((p) => p.startsWith(pair.id+'~') && p.split('~').length === 3))
    url.searchParams.set('stage', pair.id)
    await page.goto(url.href)
    await button('查看已选配装').click()
    assert.equal(await summary.innerText(), before, '光锥让装方案在刷新后须保留实际成绩和四人装备')
    console.log('实测冲突配装选定整套后刷新，光锥和成绩一致')
  }
  assert.deepEqual(errors, [])
  console.log(width, '探索队、退役入口、配装只读查看通过，复测保命分支', !!selected.roles.$survival)
  await page.close()
}
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (const width of [1360, 390]) await test(browser, width)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
