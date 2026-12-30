const assert = require('node:assert/strict')
const { mkdirSync } = require('node:fs')
const { join } = require('node:path')
const { chromium } = require('playwright-core')
const { manualRuns } = require('./web.cjs')
require('tsx/cjs/api').register()
const { singleDamageKeys, damagePairKeys, damageTagKeys } = require('../src/engine/damageTags.ts')
const { defaultConfig, defaultEncounter, template } = require('../src/engine/model.ts')
const { numberText, stat } = require('../src/ui/numbers.ts')

const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const shots = process.env.SCREENSHOTS
const pairs = {
  basicOrSkill: ['basic', 'skill'],
  skillOrUlt: ['skill', 'ult'],
  ultOrFollow: ['ult', 'follow'],
}
const near = (a, b) => assert.ok(Math.abs(a - b) <= Math.max(1e-6, Math.abs(b) * 1e-10), a + ' / ' + b)
const share = (value, total) => {
  if (!total) return '—'
  const pct = (100 * value) / total
  return pct > 0 && pct < 0.05 ? '＜0.1%' : stat(pct) + '%'
}

// 姬子恰好在 300 行动值再动一次，娜塔莎贡献极小但非零的普攻。第二组让首次伤害晚于 300 行动值。
function boundary(late) {
  const speed = late ? [30, 1, 1, 1] : [100, 125, 1, 1]
  return {
    ...defaultConfig(),
    strategy: 'auto',
    samples: 1,
    cycles: 4,
    enemySpd: 1,
    sp: 5,
    team: ['1003', '1105', '1211', '1104'].map((id, i) => ({
      ...template(id, speed[i]),
      atk: i === 0 ? 30000 : 2,
      crit: i === 0 ? 100 : 0,
      cd: 400,
      start: 0,
      cone: '',
    })),
    encounter: { ...defaultEncounter(), hp: 1e8, toughness: 1000, rawDamage: 0, weaknesses: [] },
  }
}

async function check(browser, width) {
  const page = await browser.newPage({
    locale: 'zh-CN',
    viewport: { width, height: width < 700 ? 880 : 1000 },
    colorScheme: width < 700 ? 'dark' : 'light',
  })
  page.setDefaultTimeout(30000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const { open, launch, quiet } = manualRuns(page)
  const start = '.battle-start .primary'
  const tab = page
    .locator('.player-report .report-tabs')
    .getByRole('button', { name: '战场结算', exact: true })
  const panel = page.locator('.player-report .damage-types')
  const full = panel.getByRole('button', { name: '全程', exact: true })
  const front = panel.getByRole('button', { name: '前 300 行动值', exact: true })
  const zeros = panel.getByRole('checkbox', { name: '显示零值', exact: true })
  const combo = panel.locator('details.dt-pairs')
  const origin = page.locator('.player-report details.dt-origin')
  const display = page.getByLabel('数值显示', { exact: true })

  async function layout(name) {
    const overflow = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,.client-inner,.player-report,.enc-report,.damage-types,.damage-types [data-tag],.dt-pairs,.dt-origin,.enc-legend',
        ),
      ]
        .filter((x) => x.clientWidth && x.scrollWidth > x.clientWidth + 2)
        .map((x) => [x.className, x.scrollWidth, x.clientWidth]),
    )
    assert.deepEqual(overflow, [], name + ' ' + width + ' ' + JSON.stringify(overflow))
    if (shots) {
      await page.evaluate(() => document.fonts.ready.then(() => true))
      await panel.screenshot({
        path: join(shots, 'damage-tags-' + name + '-' + width + '.png'),
        animations: 'disabled',
      })
    }
  }

  async function verify(report, short, mode, showZero, expanded = true) {
    const tags = short ? report.combat.damageTags300 : report.combat.damageTags
    const total = short ? report.damage300.mean : report.mean
    assert.ok(total >= 0)
    assert.equal(await full.getAttribute('aria-pressed'), String(!short))
    assert.equal(await front.getAttribute('aria-pressed'), String(short))
    assert.equal(await zeros.isChecked(), showZero)
    assert.equal(await panel.locator('.dt-total b').innerText(), numberText(total, mode))
    const conversion = panel.locator('.dt-conversion')
    assert.equal(await conversion.count(), Number(tags.basicElation > 0))
    if (tags.basicElation > 0) {
      assert.equal(
        await conversion.locator('b').innerText(),
        share(tags.basic + tags.basicElation, total),
      )
    }
    const rows = await panel
      .locator('[data-tag]:visible')
      .evaluateAll((nodes) =>
        nodes.map((row) => [
          row.dataset.tag,
          row.querySelector('.dt-amount').innerText.trim(),
          row.querySelector('.dt-share').innerText.trim(),
          !!row.closest('details.dt-pairs'),
          Number(row.querySelector('.dt-amount').title),
        ]),
      )
    const keys = singleDamageKeys
      .filter((k) => showZero || tags[k] > 0)
      .sort((a, b) => tags[b] - tags[a])
    if (expanded) keys.push(...damagePairKeys)
    assert.deepEqual(
      rows.map(([key]) => key),
      keys,
    )
    for (const [key, amount, ratio, pair, raw] of rows) {
      const value = tags[key]
      assert.equal(pair, damagePairKeys.includes(key), key)
      assert.equal(raw, value, key + ' 原始值')
      assert.equal(amount, numberText(value, mode), key + ' 伤害')
      assert.equal(ratio, share(value, total), key + ' 占比')
    }
    for (const [key, [a, b]] of Object.entries(pairs)) {
      assert.ok(tags[key] + 1e-5 >= Math.max(tags[a], tags[b]), key)
      assert.ok(tags[key] <= Math.min(total, tags[a] + tags[b]) + 1e-5, key)
    }
    assert.equal((await quiet('切换伤害窗口、显示单位和零值')).count, 1)
  }

  async function scenario(name, required, batch = false) {
    const params = new URLSearchParams({ view: 'challenge' })
    if (name === 'boundary' || name === 'late') {
      await page.evaluate(
        (c) => localStorage.setItem('hsr:last:1', JSON.stringify(c)),
        boundary(name === 'late'),
      )
    } else {
      params.set('lineup', name)
      params.set('tier', '1')
      params.set('target', batch ? 'king-48-plight' : 'rating-moc')
      if (batch) params.set('choice', 'chortle')
    }
    await open(root + '/?' + params, start)
    await display.selectOption('detail')
    if (batch) {
      await page.locator('.ch-advanced summary').first().click()
      await page.getByLabel('推演预算', { exact: true }).selectOption('1')
    }
    const { report } = await (await launch(batch ? '.ch-original' : start)).json()
    assert.ok(batch ? report.n > 1 : report.n === 1)
    const c = report.combat
    const tags = c.damageTags
    for (const key of required) assert.ok(tags[key] > 0, name + ' 缺少 ' + key)
    for (const key of damageTagKeys) assert.ok(c.damageTags300[key] <= tags[key] + 1e-5, key)
    // 旧来源互斥，合计应与伤害相同。新条件允许重叠，分母始终是该窗口实际伤害。
    near(c.direct + c.follow + c.breakDamage + c.dot + c.chain + c.turbulence, report.mean)
    if (name === 'tide-forge') assert.ok(tags.ultOrFollow < tags.ult + tags.follow)
    if (name === 'late') assert.equal(report.damage300.mean, 0)
    if (name === 'boundary') {
      assert.ok(tags.basic / report.mean < 0.0005)
      assert.ok(tags.skill > c.damageTags300.skill)
      assert.ok(report.first.events.some((e) => Math.abs(e.av - 300) < 1e-8 && e.damage > 0))
      near(
        report.first.events.reduce((sum, e) => sum + (e.av < 300 - 1e-8 ? e.damage : 0), 0),
        report.damage300.mean,
      )
    }
    await tab.click()
    await panel.waitFor()
    await verify(report, false, 'detail', false, false)
    await combo.locator('summary').click()
    await verify(report, false, 'detail', false)
    await display.selectOption('han')
    await verify(report, false, 'han', false)
    await layout(name)
    await zeros.check()
    await verify(report, false, 'han', true)
    await zeros.uncheck()
    await front.click()
    await verify(report, true, 'han', false)
    await display.selectOption('latin')
    await zeros.check()
    await verify(report, true, 'latin', true)
    await layout(name + '-front')
    await zeros.uncheck()
    await full.click()
    await verify(report, false, 'latin', false)
    await origin.locator('summary').click()
    await origin.locator('.enc-legend').waitFor()
    const sources = ['direct', 'breakDamage', 'follow', 'dot', 'chain', 'turbulence'].filter(
      (k) => c[k] > 0,
    )
    const shown = await origin
      .locator('.enc-legend > div')
      .evaluateAll((rows) =>
        rows.map((r) => [r.querySelector('small').innerText, r.querySelector('b').innerText]),
      )
    assert.deepEqual(
      shown,
      sources.map((k) => [numberText(c[k], 'latin'), share(c[k], report.mean)]),
    )
    assert.equal((await quiet('查看原始结算构成')).count, 1)
    assert.deepEqual(errors, [])
    console.log(width, name, report.n + ' 场', '全程与前 300 行动值伤害、占比及组合去重通过')
  }
  try {
    await scenario('wolf-aha', ['elation', 'elationSkill', 'basicElation'], true)
    await scenario('cast-poem', ['memo', 'memoSkill'])
    await scenario('voyage-song', ['skill', 'assist'])
    await scenario('tide-forge', ['ult', 'follow'])
    await scenario('boundary', ['skill', 'basic'])
    await scenario('late', ['skill'])
  } finally {
    await page.close()
  }
}

;(async () => {
  if (shots) mkdirSync(shots, { recursive: true })
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (const width of (process.env.W || '1360,390').split(',').map(Number))
      await check(browser, width)
  } finally {
    await browser.close()
  }
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
