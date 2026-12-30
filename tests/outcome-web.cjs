const assert = require('node:assert/strict')
const { mkdirSync } = require('node:fs')
const { join } = require('node:path')
const { chromium } = require('playwright-core')
const { manualRuns } = require('./web.cjs')
require('tsx/cjs/api').register()
const { demoBase, asConfig, preselected } = require('../src/engine/choices.ts')
const { stageSetup } = require('../src/engine/stageSetup.ts')

const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const folder = process.env.SCREENSHOTS
const moc = 'hall-1037-upper'
const king = 'king-48-plight'
const start = '.battle-start .primary'
const decimal = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const av = (value) => decimal.format(value) + ' 行动值'

// 沿用 king-timeline 中走完 500 行动值的固定银狼配置。团灭边界使用低生命手填面板，
// 两者均走浏览器存档读取、真实关卡与战斗线程，不替换推演结果。
const slow = preselected().find((item) => item.key === 'silver-clock').options[0]
const timeout = asConfig(stageSetup(demoBase(), king, 'chortle'), slow)
const fragile = demoBase()
fragile.team = fragile.team.map((m) => ({ ...m, hp: 1, def: 0, atk: 1, spd: 50, cone: '' }))
const wipe = stageSetup(fragile, moc)

async function check(browser, width) {
  const page = await browser.newPage({
    locale: 'zh-CN',
    viewport: { width, height: width < 700 ? 880 : 980 },
    colorScheme: width < 700 ? 'dark' : 'light',
  })
  page.setDefaultTimeout(30000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const { open, launch, quiet } = manualRuns(page)
  const overview = page.locator('.player-report')
  const card = overview.locator('.battle-outcome')
  const view = (name) => card.getByRole('button', { name, exact: true })
  const selected = async (name) =>
    assert.equal(await view(name).getAttribute('aria-pressed'), 'true', name + '视角')
  const stat = (label) =>
    card
      .locator('.bo-stat')
      .filter({ has: page.getByText(label, { exact: true }) })
      .locator('b')
      .innerText()
  const tab = (name) => overview.locator('.report-tabs').getByRole('button', { name, exact: true })

  async function layout(name) {
    await quiet(name)
    const overflow = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,.client-inner,.player-report,.report-tabs,.battle-outcome,.bo-tabs,.bo-health,.bo-main,.bo-line,.score-summary,.king-summary',
        ),
      ]
        .filter((x) => x.scrollWidth > x.clientWidth + 1)
        .map((x) => [x.className, x.clientWidth, x.scrollWidth]),
    )
    assert.deepEqual(overflow, [], name + ' ' + width + ' ' + JSON.stringify(overflow))
    if (folder) {
      await page.evaluate(() => document.fonts.ready.then(() => window.scrollTo(0, 0)))
      await page.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((a) => a instanceof CSSTransition)
            .map((a) => a.finished.catch(() => {})),
        ),
      )
      await page.screenshot({ path: join(folder, 'outcome-' + name + '-' + width + '.png') })
    }
  }

  async function replayBest(report, record) {
    const label = '回放最快场次 · 第 ' + (record.index + 1) + ' 场'
    const job = await launch(view(label))
    assert.deepEqual(job.replay, { index: record.index, policy: report.policy })
    assert.equal(job.query.config.samples, report.n)
    const trace = await job.json()
    assert.equal(trace.combat.clearAV, record.av)
    assert.equal(trace.combat.spentCycles, record.cycles)
    await overview.locator('.eventMain').waitFor()
    assert.equal(await tab('行动回放').getAttribute('aria-pressed'), 'true')
    assert.equal(
      await page.getByLabel('样本编号', { exact: true }).inputValue(),
      String(record.index + 1),
    )
    await tab('总览').click()
    await card.waitFor()
    await quiet('从指定场次切回总览')
  }

  async function run(stage, source, batch = false) {
    const params = new URLSearchParams({ view: 'challenge' })
    if (source.team) {
      await page.evaluate((cfg) => localStorage.setItem('hsr:last:1', JSON.stringify(cfg)), source)
    } else {
      params.set('target', stage)
      for (const [key, value] of Object.entries(source)) params.set(key, String(value))
    }
    await open(root + '/?' + params, start)
    await page.getByLabel('数值显示').selectOption('han')
    if (batch) {
      await page.locator('.ch-advanced summary').first().click()
      await page.getByLabel('推演预算', { exact: true }).selectOption('1')
    }
    await quiet('调整显示与预算')
    const response = await launch(batch ? '.ch-original' : start)
    const { encounter, team } = response.query.config
    const selectedStage = encounter.moc
      ? 'hall-' + encounter.moc.season + '-' + encounter.moc.side
      : encounter.challenge
    assert.equal(selectedStage, stage)
    if (source.team)
      assert.deepEqual(
        team.map((m) => m.id),
        source.team.map((m) => m.id),
      )
    const { report } = await response.json()
    assert.ok(batch ? report.n > 1 : report.n === 1)
    await overview.getByRole('button', { name: '总览', exact: true }).waitFor()
    if (!batch) await tab('总览').click()
    return report
  }

  async function finite(name, stage, source, batch = false) {
    const report = await run(stage, source, batch)
    const { combat, n } = report
    const outcome = combat.outcome
    assert.ok(outcome, stage)
    const { clears, wipes, timeouts, mechanicLosses, fastest, zero } = outcome
    assert.equal(outcome.samples, n)
    assert.equal(clears + wipes + timeouts + mechanicLosses, n)
    assert.equal(clears, Math.round(combat.winRate * n))
    if (!mechanicLosses) assert.equal(wipes, Math.round(combat.wipeRate * n))
    assert.equal(!!fastest, !!clears)
    if (fastest) {
      assert.ok(fastest.index >= 0 && fastest.index < n && fastest.av >= 0)
      if (!batch) assert.equal(fastest.av, report.first.combat.clearAV)
    }
    await card.waitFor()
    const supportsZero = stage === moc || stage === king
    const hasTabs = supportsZero || clears < n
    if (hasTabs) await selected(clears ? '通关' : '未通关')
    else assert.equal(await card.locator('.bo-tabs').count(), 0)
    const initial = await card.innerText()
    const main = await card.locator('.bo-main').innerText()
    assert.match(main, batch ? /通关率|清场率/ : clears ? /已通关|已清场/ : /未通关|未清场/)
    if (clears) assert.equal(await stat(batch ? '最快通关' : '通关用时'), av(fastest.av))
    if (batch && clears) {
      assert.equal(await stat('平均通关用时'), av(outcome.meanAV))
      assert.equal(await stat('通关中位数'), av(outcome.medianAV))
    }
    assert.doesNotMatch(await overview.innerText(), /≥\s*(?:21(?:\.0)?万|210,?000|210K)/)
    assert.equal(!!zero, supportsZero)
    assert.equal(await view('0T').count(), Number(supportsZero))
    assert.equal(await view('未通关').count(), Number(clears < n))
    await layout(name)
    if (zero) {
      assert.equal(zero.rule, stage === moc ? 'moc' : 'peak')
      assert.ok(zero.clears >= 0 && zero.clears <= clears)
      assert.equal(!!zero.fastest, !!zero.clears)
      if (zero.fastest) assert.equal(zero.fastest.cycles, 0)
      await view('0T').click()
      await selected('0T')
      if (zero.fastest) assert.equal(await stat(batch ? '最快 0T' : '通关用时'), av(zero.fastest.av))
      if (zero.miss) assert.match(await card.locator('.bo-hp-label').innerText(), /首轮结束时/)
      await layout(name + '-zero')
    }
    if (clears < n) {
      await view('未通关').click()
      await selected('未通关')
      if (batch) {
        for (const [key, value] of [
          ['全员阵亡', wipes],
          ['超时', timeouts],
          ['机制战败', mechanicLosses],
        ]) {
          if (value) assert.equal(await stat(key), value.toLocaleString('zh-CN') + ' 场')
          else assert.equal(await card.locator('.bo-stat').filter({ hasText: key }).count(), 0)
        }
      } else {
        assert.equal(
          await stat('未通关原因'),
          wipes ? '全员阵亡' : mechanicLosses ? '机制战败' : '超时',
        )
        assert.equal(await stat('战斗结束'), av(report.first.combat.endAV))
      }
      if (stage === king) {
        assert.equal(outcome.failure.boss, true)
        const hp = card.locator('.bo-hp-label')
        assert.match(await hp.innerText(), /首领剩余/)
        await page.getByLabel('数值显示').selectOption('detail')
        await quiet('未通关视角切换数字单位')
        await selected('未通关')
        const remaining = Math.round(outcome.failure.meanRemaining).toLocaleString('zh-CN')
        assert.ok((await hp.innerText()).includes(remaining))
        await page.getByLabel('数值显示').selectOption('han')
      }
      await layout(name + '-failed')
    }
    if (clears && hasTabs) {
      await view('通关').click()
      await selected('通关')
      await quiet('切回通关')
      assert.equal(await card.innerText(), initial)
    }
    if (clears && batch) await replayBest(report, fastest)
    console.log(width, name, { n, clears, wipes, timeouts, zero: zero?.clears })
    return outcome
  }

  try {
    // 低配银狼直播双核在固定种子的前六场中同时有通关与超时样本。
    const mixed = await finite('memory-batch', moc, { lineup: 'wolf-duo', tier: 0 }, true)
    assert.ok(mixed.clears && mixed.timeouts)
    const fast = await finite('memory-single', moc, { lineup: 'wolf-aha', tier: 2 })
    assert.equal(fast.zero.clears, 1)
    const best = await finite(
      'king-batch',
      king,
      { lineup: 'wolf-aha', tier: 1, choice: 'chortle' },
      true,
    )
    assert.ok(best.zero.clears > 0)
    assert.equal((await finite('king-timeout', king, timeout)).timeouts, 1)
    assert.equal((await finite('memory-wipe', moc, wipe)).wipes, 1)
    await finite('fiction', 'pf-2028-4-upper', { lineup: 'wolf-aha', tier: 2, choice: 'euphoria' })
    const target = await run('rating-moc', { lineup: 'wolf-aha', tier: 1 })
    await overview.locator('.score-summary').waitFor()
    assert.equal(await card.count(), 0)
    assert.equal(target.combat.outcome, undefined)
    assert.ok(target.damage300.mean > 0)
    assert.match(await overview.innerText(), /前\s*300\s*行动值/)
    await layout('locked')
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
}

;(async () => {
  if (folder) mkdirSync(folder, { recursive: true })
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
