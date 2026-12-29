// 默认只用确定性夹具验证界面与取消。REAL_ORDER=1 可用本地真实 Worker 跑同样的接入检查。
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const base = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const real = process.env.REAL_ORDER === '1'
const saved = process.env.ORDER_REPORT
  ? JSON.parse(require('node:fs').readFileSync(process.env.ORDER_REPORT, 'utf8'))
  : undefined

async function inspect(browser, width) {
  const page = await browser.newPage({
    viewport: { width, height: 900 },
    colorScheme: width > 500 ? 'light' : 'dark',
    locale: 'zh-CN',
  })
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (r.url().includes('/api/analyze')) errors.push('应在客户端运行')
  })
  await page.addInitScript(
    ({ real, saved }) => {
      const probe = (window.orderProbe = { jobs: [], created: 0, cancelled: 0 })
      window.Worker = class extends Worker {
        constructor(...args) {
          super(...args)
          probe.created++
          this.addEventListener('message', (event) => {
            if (event.data.order) probe.report = event.data.order
          })
        }
        terminate() {
          if (this.hold) probe.cancelled++
          super.terminate()
        }
        postMessage(task, ...rest) {
          if (!task.order) return super.postMessage(task, ...rest)
          const { slot, scope, config } = task.order
          probe.jobs.push({ slot, scope, budget: task.budget })
          if (probe.jobs.length === 1) {
            this.hold = true
            return
          }
          if (real) return super.postMessage(task, ...rest)
          const sample = {
            damage300: 71200000,
            clearRate: 1,
            meanAV: 148.3,
            bestAV: 144.2,
            bestTurn: 0,
            bestScore: null,
            meanRemaining: 0,
          }
          const option = (index) => {
            const m = config.team[index]
            return {
              slot: index,
              before: 205.456,
              after: 204.256,
              member: { ...m, spd: m.spd - 1.2, cd: m.cd + 2.99 },
              costs: [{ key: 'cd', value: 2.99 }],
              kind: index === 0 ? 'ally' : 'enemy',
              wave: 1,
              first: index === 0 ? '银狼LV.999' : '爻光',
              second: index === 0 ? '爻光' : '敌方 · 兵戈扰攘的常胜军',
              firstTurn: 2,
              secondTurn: 3,
              firstAV: 40,
              secondAV: 42,
              witness: {
                sample: 2,
                originalFirst: 48.2,
                originalSecond: 48.3,
                earlier: 48.3,
                later: 48.5,
              },
              flips: 6,
              comparable: 8,
              optimistic: { ...sample, bestAV: 107.4 },
              confirmed: { ...sample, bestAV: index === 0 ? 133.1 : 179.4 },
              improves: index === 0,
            }
          }
          const order =
            saved && scope !== 'ally'
              ? saved
              : {
                  baseline: sample,
                  optimistic: sample,
                  metric: 'clear',
                  candidates: 4,
                  probes: 3,
                  checked: 2,
                  samples: 8,
                  elapsedMs: 650,
                  options: scope === 'ally' ? [] : [option(0), option(1)],
                }
          queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data: { order } })))
        }
      }
    },
    { real, saved },
  )
  const dialog = page.getByRole('dialog', { name: '顺序优化' })
  const button = (name, root = dialog) => root.getByRole('button', { name, exact: true })
  const probe = () => page.evaluate(() => window.orderProbe)
  const checkWidth = async () => {
    const bad = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,.pace-heading,.order-speed,.os-control,.os-control fieldset,.os-detail,.os-lane,.os-stats,.os-footer',
        ),
      ]
        .filter((n) => n.scrollWidth > n.clientWidth + 1)
        .map((n) => n.className + ' ' + n.scrollWidth + '/' + n.clientWidth),
    )
    assert.deepEqual(bad, [])
  }
  try {
    await page.goto(base + '/?view=speed&lineup=' + (process.env.LINEUP || 'wolf-aha'))
    await button('顺序优化', page).click()
    const hero = dialog.getByLabel('允许调速的队员')
    const budget = dialog.getByLabel('推演预算', { exact: true })
    assert.equal(await hero.inputValue(), '')
    assert.equal(await budget.inputValue(), '2')
    await button('队内先后').click()
    await hero.selectOption('1')
    await budget.selectOption('1')
    await checkWidth()
    assert.equal((await probe()).created, 0)
    await button('开始优化').click()
    await button('停止优化').click()
    assert.equal((await probe()).cancelled, 1)
    assert.deepEqual((await probe()).jobs, [{ scope: 'ally', slot: 1, budget: { seconds: 1 } }])
    if (!real) {
      await button('开始优化').click()
      await dialog.getByText('建议保留原配').waitFor()
      assert.equal(await button('带去对照').count(), 0)
    }
    await hero.selectOption('')
    if (await button('敌我先后').isEnabled()) await button('敌我先后').click()
    await button('全部').click()
    await budget.selectOption('2')
    assert.equal((await probe()).jobs.length, real ? 1 : 2)
    await button('开始优化').click()
    await dialog.locator('.os-report, [role=alert]').first().waitFor()
    const { report, jobs } = await probe()
    assert.ok(report?.options.length, await dialog.innerText())
    assert.equal(jobs.length, real ? 2 : 3)
    assert.equal(jobs.at(-1).scope, 'all')
    assert.equal(jobs.at(-1).slot, undefined)
    const first = report.options[0]
    const evidence = dialog.locator('.os-evidence')
    assert.match(await evidence.innerText(), new RegExp('第 ' + (first.witness.sample + 1) + ' 场'))
    const lane = dialog.locator('.os-lane')
    assert.deepEqual(await lane.nth(0).locator('b').allTextContents(), [first.first, first.second])
    assert.deepEqual(await lane.nth(1).locator('b').allTextContents(), [first.second, first.first])
    assert.ok(await dialog.locator('.os-trade span').count())
    await checkWidth()
    if (!real && !saved) {
      assert.match(await lane.nth(0).innerText(), /48\.2/)
      assert.match(await dialog.locator('.os-stats').innerText(), /133\.1/)
      assert.doesNotMatch(await dialog.locator('.os-stats').innerText(), /107\.4/)
      await dialog.locator('.os-list button').last().click()
      assert.match(await dialog.locator('.os-speed').innerText(), /未超过原配/)
      await checkWidth()
      await dialog.locator('.os-list button').first().click()
    }
    if (process.env.SCREENSHOTS)
      await page.screenshot({
        path: require('node:path').join(process.env.SCREENSHOTS, 'order-speed-' + width + '.png'),
      })
    await button('带去对照').click()
    await page.locator('.battle-start').waitFor()
    assert.match(await page.locator('.battle-area').innerText(), /调速前/)
    assert.equal((await probe()).jobs.length, jobs.length)
    assert.deepEqual(errors, [])
    console.log(
      width,
      real ? '实测' : '夹具',
      report.options.length,
      '套，手动运行、取消、正式复核、同号换序与带去对照通过',
    )
  } finally {
    await page.close()
  }
}

;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--disable-dev-shm-usage', '--no-sandbox', '--disable-gpu'],
  })
  try {
    for (const w of (process.env.W || '1360,390,320').split(',').map(Number)) await inspect(browser, w)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
