const assert = require('node:assert/strict')

// 在页面初始化前观察真实 Worker。只拦截战斗入口，求解和配装的 Worker 照常运行。
function watchBattles(page) {
  const uploads = []
  page.on('request', (req) => {
    if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/analyze')
      uploads.push(req.url())
  })
  const ready = page.addInitScript(() => {
    const probe = (window.__battleProbe = { jobs: [], created: 0, stopped: 0 })
    window.Worker = class extends Worker {
      constructor(url, options) {
        super(url, options)
        if (options?.name !== 'hsr-battle') return
        probe.created++
        this.battle = true
        this.addEventListener(
          'message',
          (event) => {
            const { data } = event
            if (!this.job || (data.type !== 'result' && data.type !== 'error')) return
            if (probe.delayNext) {
              // 模拟 Worker 已完成、用户先行编辑配置、主线程稍后才收到结果。
              probe.delayNext = false
              event.stopImmediatePropagation()
              probe.deliverLate = () => this.dispatchEvent(new MessageEvent('message', { data }))
              return
            }
            this.job.done = true
            if (data.type === 'error') this.job.error = data.error || '推演线程执行失败'
            else probe.value = data.value
          },
          true,
        )
        this.addEventListener('error', (e) => {
          if (this.job) Object.assign(this.job, { done: true, error: e.message || '线程未成功加载' })
        })
      }
      postMessage(task, ...rest) {
        if (this.battle) {
          const { query, precision, includeRounds, threads, replay, budget } = task
          this.job = {
            query: JSON.stringify(query),
            budget,
            precision,
            includeRounds,
            threads,
            replay: JSON.stringify(replay),
          }
          probe.jobs.push(this.job)
          probe.value = undefined
        }
        return super.postMessage(task, ...rest)
      }
      terminate() {
        if (this.battle) {
          probe.stopped++
          // 时间预算耗尽或主动取消时，线程不会再交付结果。与正常完成分别记录。
          if (this.job && !this.job.done) this.job.terminated = true
        }
        super.terminate()
      }
    }
  })
  const snapshot = async () => {
    const state = await page.evaluate(() => {
      const { jobs, created, stopped } = window.__battleProbe
      return { origin: performance.timeOrigin, count: jobs.length, created, stopped, last: jobs.at(-1) }
    })
    assert.deepEqual(uploads, [], '网页推演不应调用服务器计算接口')
    if (!state.count) assert.equal(state.created, 0, '手动启动前不应初始化战斗线程')
    return state
  }
  return { ready, snapshot }
}

function manualRuns(page) {
  const { ready, snapshot } = watchBattles(page)
  let origin,
    confirmed = 0
  const quiet = async (stage, canReuse = false) => {
    await ready
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    )
    const state = await snapshot()
    if (state.origin !== origin) {
      confirmed = 0
      origin = state.origin
    }
    if (canReuse && state.count === confirmed + 1) confirmed++
    assert.equal(state.count, confirmed, stage + '时推演任务数与手动启动次数不一致 ' + page.url())
    return state
  }
  const open = async (href, selector = '.config .launch') => {
    await ready
    await page.goto(href)
    await page.locator(selector).waitFor()
    await quiet('初次打开页面')
    assert.equal(
      await page.locator('.big, .eventMain, .pair-chart, .decision-list').count(),
      0,
      '未启动就显示计算结果 ' + href,
    )
  }
  const launch = async (selector = '.config .launch') => {
    const button = typeof selector === 'string' ? page.locator(selector) : selector
    await button.waitFor()
    await quiet('点击前')
    await button.click()
    const index = confirmed++
    // 短操作应立即派发。固定千场允许长时间结算，仍检查点击只派发一次。
    await page.waitForFunction((i) => !!window.__battleProbe.jobs[i], index, { timeout: 10000 })
    await page.waitForFunction(
      (i) => {
        const job = window.__battleProbe.jobs[i]
        return job?.done || job?.terminated
      },
      index,
      { timeout: 300000 },
    )
    const { last } = await quiet('点击后')
    assert.ok(!last.terminated, '推演线程在返回结果前被终止，预算 ' + JSON.stringify(last.budget))
    assert.ok(!last.error, last.error || '推演未完成')
    const query = JSON.parse(last.query)
    return {
      query,
      budget: last.budget,
      precision: last.precision,
      includeRounds: last.includeRounds,
      threads: last.threads,
      replay: last.replay && JSON.parse(last.replay),
      // 兼容原有测试的读取方式，参数来自 Worker 消息。只在测试需要时提取整份战报。
      request: () => ({ postDataJSON: () => query }),
      json: async () => {
        const value = await page.evaluate((i) => {
          const { jobs, value } = window.__battleProbe
          if (i !== jobs.length - 1) throw Error('本次任务结果已过期')
          return JSON.stringify(value)
        }, index)
        return JSON.parse(value)
      },
    }
  }
  // 手动生成时只计算所选样本，沿用原策略。输入框按玩家习惯从 1 开始编号。
  const replay = async (report, index = 0) => {
    assertSummary(report)
    const select = page.locator('.sample-run')
    await select.waitFor()
    assert.equal(Number(await page.getByLabel('样本编号', { exact: true }).inputValue()), index + 1)
    const task = await launch(select)
    assert.equal(task.precision, 0)
    assert.equal(task.includeRounds, false)
    assert.equal(task.threads, 1)
    assert.deepEqual(task.replay, { index, policy: report.policy })
    assert.deepEqual(Object.keys(task.query), ['config'])
    assert.equal(task.query.config.samples, report.n)
    const trace = await task.json()
    assert.ok(trace.events.length > 0 && trace.timeline.length > 0, '回放应保留行动与时序记录')
    return trace
  }
  const single = async (selector) => {
    if (selector !== '.battle-start .primary')
      await page.getByLabel('推演预算', { exact: true }).selectOption('single')
    const response = await launch(selector)
    assert.deepEqual(response.budget, { samples: 1 })
    return response
  }
  return { ready, open, launch, quiet, replay, single }
}

function assertSummary(report) {
  assert.ok(report.n > 1)
  assert.ok(!('first' in report), '批量推演不应自动生成首场事件')
  assert.equal(report.typical.length, 3)
  for (const point of report.typical) {
    assert.ok(Number.isInteger(point.index) && point.index >= 0 && point.index < report.n)
    assert.ok(!('trace' in point), '只记录分位样本号')
  }
}
// 时间模式的完成场数因设备和预热而异。使用同一配置和真实样本数另走固定场数的串行汇总。
let reference
function referenceSummary(query, n) {
  assert.ok(Number.isInteger(n) && n >= 2)
  if (!reference) {
    require('tsx/cjs/api').register()
    const { analyzeSummary } = require('../src/engine/analysis')
    const { querySchema } = require('../src/engine/model')
    reference = (q) => analyzeSummary(querySchema.parse(q))
  }
  return reference({ ...query, config: { ...query.config, samples: n } })
}

module.exports = { watchBattles, manualRuns, assertSummary, referenceSummary }
