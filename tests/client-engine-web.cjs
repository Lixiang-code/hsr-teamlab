// 实际加载生产 Worker。页面上阻断分析接口，按完整序列与本地旧格式核对结果。
const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
require('tsx/cjs/api').register()
const { analyze } = require('../src/engine/analysis')
const { resolve, querySchema } = require('../src/engine/model')
const { run } = require('../src/engine/rotation')
const { watchBattles } = require('./battle-runs.cjs')
const base = (process.env.TEST_URL || 'http://127.0.0.1:8947').replace(/\/$/, '')
const url = base + '/?view=challenge&lineup=wolf-aha&tier=1&target=king-48-plight&choice=chortle'
const thousand = process.env.FULL === '1'
function same(a, b, label) {
  // 按 JSON 接口语义核对，避免在报错时打印整份事件树。
  assert.ok(JSON.stringify(a) === JSON.stringify(b), label)
}
async function scenario(browser, profile) {
  const desktop = profile === 'desktop'
  const p = await browser.newPage({
    locale: 'zh-CN',
    viewport: desktop ? { width: 1280, height: 920 } : { width: 390, height: 860 },
    colorScheme: desktop ? 'light' : 'dark',
  })
  p.setDefaultTimeout(200000)
  const issues = [],
    posts = []
  p.on('pageerror', (e) => issues.push(e.message))
  p.on('request', (r) => {
    if (r.method() === 'POST') posts.push(r.url())
  })
  const { ready, snapshot } = watchBattles(p)
  await ready
  await p.clock.install()
  await p.addInitScript((profile) => {
    const cores = profile === 'single' ? 1 : profile === 'desktop' ? 12 : 8
    Object.defineProperty(navigator, 'hardwareConcurrency', { value: cores })
    Object.defineProperty(navigator, 'deviceMemory', { value: profile === 'single' ? 2 : 8 })
    const state = (window.statusLog = [])
    window.Worker = class extends Worker {
      constructor(url, options) {
        super(url, options)
        if (options.name === 'hsr-battle')
          this.addEventListener('message', ({ data }) => {
            if (data.type === 'progress') state.push(data)
          })
      }
    }
  }, profile)
  let requests = 0
  await p.route('**/api/**', (r) => r.abort())
  if (profile === 'restricted')
    await p
      .context()
      .route('**/assets/battleWorker*.js', (r) => (++requests > 1 ? r.abort() : r.continue()))
  const start = p.locator('.ch-original')
  const count = p.getByLabel('推演预算', { exact: true })
  const state = async () =>
    p.evaluate(() => ({ progress: window.statusLog, log: window.__battleProbe.jobs }))
  const value = () => p.evaluate(() => JSON.stringify(window.__battleProbe.value))
  const complete = async () => {
    await p.waitForFunction(() => window.__battleProbe.jobs.at(-1)?.done)
    const info = await snapshot()
    assert.equal(info.last.error, undefined, info.last.error)
    return info
  }
  const shot = async (key) => {
    if (process.env.SCREENSHOTS)
      await p.screenshot({ path: path.join(process.env.SCREENSHOTS, profile + '-' + key + '.png') })
  }
  try {
    await p.goto(url)
    await p.locator('.ch-advanced summary').first().click()
    await start.waitFor()
    const fixed = desktop && thousand
    assert.equal(await count.inputValue(), '2')
    const seconds = profile === 'restricted' ? 3 : 2
    if (fixed) await count.selectOption('1000')
    else if (seconds !== 2) await count.selectOption(String(seconds))
    assert.equal((await snapshot()).created, 0)
    const begin = performance.now()
    await start.click()
    await p.waitForFunction(
      () =>
        window.statusLog.some((v) => v.stage === '推演' && v.done > 0) ||
        window.__battleProbe.jobs.at(-1)?.done,
    )
    await shot('progress')
    const response = await complete(),
      elapsed = Math.round(performance.now() - begin)
    const data = await value(),
      result = JSON.parse(data)
    const n = result.report.n
    assert.deepEqual(response.last.budget, fixed ? { samples: 1000 } : { seconds })
    assert.ok(Number.isInteger(n) && n >= 2)
    if (fixed) assert.equal(n, 1000)
    assert.equal(result.report.typical.length, 3)
    assert.ok(
      !/"(events|timeline|trace|first|totals|outcomes|rounds)":/.test(data),
      '统计模式不应保留轨迹或整批原始结果',
    )
    const raw = JSON.parse(response.last.query)
    const q = querySchema.parse({ ...raw, config: { ...raw.config, samples: n } })
    const { progress } = await state()
    const totals = progress.filter((v) => v.total > 1)
    assert.ok(totals.length > 0)
    if (fixed) {
      assert.ok(totals.some((v) => v.done > 0 && v.done < n && v.total === 1000))
      assert.ok(totals.some((v) => v.threads === 6))
    } else {
      // 冷启动时间较短时，直接在调度 Worker 中计算；更长预算允许嵌套工作线程。
      assert.ok(
        totals.some((v) => v.stage === '推演' && v.total >= 32),
        '推演进度应显示 32 场的最低目标',
      )
      if (profile === 'restricted') {
        assert.ok(requests > 1)
        assert.equal(totals.at(-1).threads, 1)
      } else assert.ok(totals.every((v) => v.threads === 1))
    }
    await p.locator('.player-report .big').waitFor()
    console.log(
      profile,
      n + ' 场',
      elapsed + ' ms',
      Buffer.byteLength(data) + ' 字节',
      totals.at(-1).threads + ' 个计算线程',
    )
    if (desktop) {
      const reference =
        fixed && process.env.REFERENCE
          ? JSON.parse(fs.readFileSync(process.env.REFERENCE, 'utf8'))
          : analyze(q)
      const oldSize = Buffer.byteLength(JSON.stringify(reference))
      delete reference.report.first
      for (const item of reference.report.typical) delete item.trace
      same(data, JSON.stringify(reference), '全部统计值与旧版原始战报不一致')
      console.log('完整记录', oldSize, '字节，去掉轨迹后与本机全部统计一致')
    }
    await p.getByRole('button', { name: '行动回放', exact: true }).click()
    const number = p.locator('.sample-replay input[aria-label="样本编号"]').first()
    await number.fill(String(n))
    assert.equal((await snapshot()).count, 1)
    await shot('summary')
    await p.locator('.sample-run').first().click()
    const next = await complete()
    assert.equal(next.count, 2)
    assert.equal(next.created, 1)
    const trace = JSON.parse(await value())
    const team = q.config.team.map(resolve)
    same(trace, run(q.config, team, result.report.policy, n - 1, true), '指定样本重放有偏差')
    await p.locator('.timeline .eventMain').first().waitFor()
    await shot('replayed')
    if (desktop) {
      // 极短预算可能只有两个样本，中位与上一场相同则改用另一个分位。
      const choice =
        result.report.typical[1].index !== n - 1
          ? result.report.typical[1]
          : result.report.typical.find((x) => x.index !== n - 1)
      assert.ok(choice)
      await p.getByRole('button', { name: choice.label, exact: true }).first().click()
      assert.equal((await snapshot()).count, 2)
      await p.locator('.sample-run').first().click()
      assert.equal((await complete()).count, 3)
      same(
        JSON.parse(await value()),
        run(q.config, team, result.report.policy, choice.index, true),
        '分位样本重放有偏差',
      )
      await p.clock.fastForward(61000)
      assert.equal((await snapshot()).stopped, 1)
      await p.getByRole('button', { name: '调整挑战' }).first().click()
      await p.locator('.ch-advanced summary').first().click()
      await count.selectOption('10')
      await p.evaluate(() => (window.statusLog.length = 0))
      await start.click()
      await p.waitForFunction(() => window.statusLog.some((v) => v.done > 0))
      await p.getByRole('button', { name: '取消计算', exact: true }).click()
      assert.equal((await snapshot()).stopped, 2)
      assert.deepEqual((await snapshot()).last.budget, { seconds: 10 })
      await start.waitFor()
      await p.locator('.battle-start .primary').click()
      const last = await complete()
      assert.equal(last.count, 5)
      assert.equal(last.created, 3)
      const one = JSON.parse(await value())
      assert.ok(one.report.first.events.length > 0)
      assert.equal(one.report.n, 1)
      assert.ok(one.report.typical.length === 0)
    }
    assert.deepEqual(issues, [])
    assert.deepEqual(posts, [])
    console.log(profile, '重放一致，页面没有发出 POST')
  } finally {
    await p.close()
  }
}
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  try {
    for (const profile of (process.env.PROFILES || 'desktop,single,restricted').split(','))
      await scenario(b, profile)
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
