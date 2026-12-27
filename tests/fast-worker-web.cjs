const assert = require('node:assert/strict')
const fs = require('node:fs')
const { chromium } = require('playwright-core')
const { manualRuns, referenceSummary } = require('./battle-runs.cjs')
const url = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')

;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  try {
    const p = await browser.newPage({ locale: 'zh-CN' })
    p.setDefaultTimeout(65000)
    await p.clock.install()
    const { open, quiet } = manualRuns(p)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    // 只统计真实线程的生命周期与投递次数，照常由浏览器加载代码并完成战斗。
    await p.addInitScript(() => {
      const calls = (window.studyCalls = [])
      window.Worker = class extends Worker {
        constructor(url, options) {
          super(url, options)
          if (String(url).includes('studyWorker')) {
            this.index = calls.length
            calls.push({ jobs: 0, stops: 0 })
          }
        }
        postMessage(...args) {
          if (this.index !== undefined) calls[this.index].jobs++
          return super.postMessage(...args)
        }
        terminate() {
          if (this.index !== undefined) calls[this.index].stops++
          super.terminate()
        }
      }
    })
    const btn = (name) => p.getByRole('button', { name, exact: true })
    const check = async (jobs, live = false) => {
      await quiet('浏览器内求解')
      assert.deepEqual(
        await p.evaluate(() => window.studyCalls),
        jobs.map((n, i) => ({ jobs: n, stops: Number(!live || i !== jobs.length - 1) })),
      )
    }
    const run = async (assignment = false) => {
      const launch = btn(assignment ? '开始分队' : '开始求解')
      await launch.click()
      await launch.waitFor()
      await p.getByLabel(assignment ? '分队结果' : '求解结果').waitFor()
      const file = p.waitForEvent('download')
      await btn(assignment ? '导出分队' : '导出全部结果').click()
      return JSON.parse(fs.readFileSync(await (await file).path(), 'utf8'))
    }
    // 时间预算下，已预热的线程可能多跑几轮。逐个检查同一候选的配置与真实场数复算值，
    // 分队则检查每次选中的队伍、节点与得分，允许初筛排名随实际样本数改变。
    const candidates = (data) =>
      data.results.map((group) =>
        group.rows
          .map((row) => ({ index: row.index, config: { ...row.config, samples: undefined } }))
          .sort((a, b) => a.index - b.index),
      )
    const validate = (data) => {
      assert.deepEqual(data.budget, { seconds: 1 })
      if (data.assignment) {
        const n = data.verificationSamples || data.pilotSamples
        assert.ok(n >= 2)
        assert.equal(n, data.totals.samples.length)
        for (const row of data.assignment) {
          assert.equal(row.config.samples, n)
          const value = referenceSummary({ config: row.config }, n).report
          assert.equal(row.meanScore, value.stageScore.mean)
          assert.equal(row.damage300, value.damage300.mean)
        }
      } else
        for (const group of data.results)
          for (const row of group.rows) {
            assert.equal(row.config.samples, row.n)
            const value = referenceSummary({ config: row.config }, row.n).report
            assert.equal(row.damage300, value.damage300.mean)
            assert.equal(row.total, value.mean)
          }
    }
    const repeat = async (first) => {
      const data = await run(!!first.assignment)
      if (first.assignment) {
        assert.deepEqual(data.group, first.group)
        assert.equal(data.seed, first.seed)
        assert.equal(data.matrix.length, first.matrix.length)
        assert.deepEqual(
          data.assignment.map((row) => row.nodeId),
          first.assignment.map((row) => row.nodeId),
        )
      } else assert.deepEqual(candidates(data), candidates(first))
      validate(data)
    }
    // 在同一主线程任务中点击停止，避免高性能机器在两次浏览器请求之间完成预热后的短任务。
    const interrupt = async (start, next) => {
      await p.evaluate(
        async ([start, next]) => {
          const click = (name) =>
            [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === name).click()
          click(start)
          await Promise.resolve()
          click(next)
        },
        [start, next],
      )
    }
    await open(url + '/?view=lab&decision=ex-luna&stage=rating-moc&lineup=wolf-aha', '.laboratory')
    await check([])
    const budget = p.getByLabel('推演预算', { exact: true })
    assert.equal(await budget.inputValue(), '2')
    await budget.selectOption('1')
    await check([])
    const first = await run()
    validate(first)
    await check([1], true)
    await p.getByLabel('比较方案').selectOption('ex-yuan')
    await check([1], true)
    const other = await run()
    assert.notEqual(
      first.results[0].rows[0].config.team[0].id,
      other.results[0].rows[0].config.team[0].id,
    )
    await p.getByLabel('比较方案').selectOption('ex-luna')
    await repeat(first)
    await check([3], true)
    await interrupt('开始求解', '停止')
    await check([4])
    assert.equal(await p.locator('.lab-report').count(), 0)
    await repeat(first)
    await check([4, 1], true)
    await btn('多队分配').click()
    await p.getByLabel('挑战赛期').selectOption('pf-2001-4')
    const teams = p.locator('.team-choice input')
    await teams.nth(2).uncheck()
    await check([4, 1])
    assert.equal(await budget.inputValue(), '1')
    const assignment = await run(true)
    validate(assignment)
    await repeat(assignment)
    await check([4, 1, 2], true)
    // 当前队与第一个示例都包括银狼，互斥失败后应释放线程，下一次从干净状态开始。
    await teams.nth(3).uncheck()
    await teams.nth(0).check()
    await btn('开始分队').click()
    await p.getByText(/候选队伍之间的角色重复/).waitFor()
    await check([4, 1, 3])
    await teams.nth(0).uncheck()
    await teams.nth(3).check()
    await repeat(assignment)
    await check([4, 1, 3, 1], true)
    await p.clock.fastForward(61000)
    await check([4, 1, 3, 1])
    assert.equal(await p.getByLabel('分队结果').count(), 1)
    await interrupt('开始分队', '单队多环境')
    await btn('开始求解').waitFor()
    await check([4, 1, 3, 1, 1])
    assert.equal(await p.locator('.lab-report').count(), 0)
    assert.deepEqual(errors, [])
    console.log('单队与分队线程复用、跨配置复算、手动停止、出错恢复、空闲释放与切页通过')
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
